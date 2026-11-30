//! What the pages ask: making a room, saving the score now, the referee page's room
//! commands (sent from the referee's own connection), the bots' status. And what the
//! referees' connections tell.

use tokio::sync::oneshot;
use uuid::Uuid;

use crate::bancho::{
    connection::{bot::BotCmd, irc::room_channel},
    context::MatchContext,
    names::same_name,
    relay::SessionLink,
    room::commands::{
        add_ref_command, kick_command, map_command, match_slots, mods_command, move_commands,
        place_commands, player_ref, remove_ref_command, Placement,
    },
    room::RoomSlot,
    tally::{score_message, tally, TallyInput},
    view::{finished_of, RoomAccess, ViewRoom},
    BotRoom, BotState, BotStatus, Request, RoomCommand, ROOM_LIMIT,
};
use crate::{
    db::user::StaffMember,
    error::{AppError, GeneralError, MatchError, RoomError},
    role::Role,
};

use super::{run_dirty, Manager, Room, Save, SaveJob};

impl Manager {
    pub(super) async fn request(&mut self, request: Request) {
        match request {
            Request::View { match_id, reply } => {
                let _ = reply.send(self.view_of(match_id));
            }
            Request::CreateRoom {
                match_id,
                session,
                reply,
            } => self.create_room(match_id, session, reply).await,
            Request::AssignBot { reply } => {
                let _ = reply.send(self.pick_bot().ok());
            }
            Request::Command {
                match_id,
                command,
                session,
                reply,
            } => {
                let _ = reply.send(self.command(match_id, command, session));
            }
            Request::SaveScore { match_id, reply } => self.save_now(match_id, reply),
            Request::OsuGames {
                match_id,
                at,
                games,
                force,
            } => {
                if let Some(run) = self.runs.get_mut(&match_id) {
                    if !force {
                        run.osu_reading = false;
                    }
                    run.osu = Some((at, games));
                    run.force_save |= force;
                    // Short of what the chat saw finish: osu! hasn't recorded it yet.
                    if !force {
                        if self.osu_behind(match_id) {
                            self.retry_osu(match_id);
                        } else if let Some(run) = self.runs.get_mut(&match_id) {
                            run.osu_tries = 0;
                        }
                    }
                    self.count(match_id);
                }
            }
            Request::OsuFailed { match_id } => {
                if let Some(run) = self.runs.get_mut(&match_id) {
                    run.osu_reading = false;
                }
                self.retry_osu(match_id);
            }
            Request::BotsChanged => self.reload_bots().await,
            Request::Resync => self.pending_all = true,
            Request::Status { reply } => {
                let _ = reply.send(self.status());
            }
            Request::SessionBancho { session, text } => self.session_bancho(session, &text).await,
            Request::SessionAdded { mp_id, name } => self.referee_added(mp_id, &name),
            Request::SessionRefused { session, mp_id } => self.session_refused(session, mp_id),
            Request::SessionEnded { session } => self.session_ended(session),
        }
    }

    fn save_now(&mut self, match_id: Uuid, reply: oneshot::Sender<Result<(), AppError>>) {
        let Some(run) = self.runs.get(&match_id) else {
            let _ = reply.send(Err(RoomError::MatchNotRun.into()));
            return;
        };
        if run.osu.is_none() {
            let _ = reply.send(Err(RoomError::ResultsNotRead.into()));
            return;
        }
        let Some([a, b]) = run.ctx.sides.clone() else {
            let _ = reply.send(Err(MatchError::NeedsBothTeams.into()));
            return;
        };
        let rooms: Vec<ViewRoom> = self
            .match_rooms(match_id)
            .into_iter()
            .map(|r| ViewRoom {
                mp_id: r.mp_id,
                state: &r.state,
                bot: None,
                maker: None,
                access: RoomAccess::In,
            })
            .collect();
        let finished = finished_of(&rooms, run.osu.as_ref().map(|(_, g)| g));
        let t = tally(&TallyInput {
            finished: &finished,
            entries: &run.ctx.entries,
            picks: &run.ctx.picks,
            roster: &run.ctx.roster,
            ignored: &run.ctx.ignored,
            manual: &run.ctx.manual,
            team1_id: a.id,
            team2_id: b.id,
        });
        let _ = self.saver.send(SaveJob {
            match_id,
            save: Save::Score {
                team1: t.team1,
                team2: t.team2,
                maps: t.maps,
            },
            reply: Some(reply),
        });
    }

    fn command(
        &mut self,
        match_id: Uuid,
        command: RoomCommand,
        session: Option<SessionLink>,
    ) -> Result<(), AppError> {
        let run = self.runs.get(&match_id).ok_or(MatchError::NeedsRoom)?;
        let ctx = run.ctx.clone();
        let mp_id = self.latest_room(match_id).ok_or(MatchError::NeedsRoom)?;
        let room = &self.rooms[&mp_id];
        if room.closed {
            return Err(RoomError::Closed.into());
        }
        if let RoomCommand::Rejoin = command {
            let bot = room.bot.ok_or(RoomError::WithoutBot)?;
            if !self.bot_online(Some(bot)) {
                return Err(RoomError::BotOffline.into());
            }
            if let Some(room) = self.rooms.get_mut(&mp_id) {
                room.refused = false;
            }
            self.bot_raw(bot, BotCmd::Join(room_channel(mp_id)));
            run_dirty(&mut self.runs, match_id);
            return Ok(());
        }
        let session = session.ok_or(RoomError::NoIrcSession)?;
        let channel = room_channel(mp_id);
        if let RoomCommand::Enter = command {
            if session.in_channel(&channel) {
                return Ok(());
            }
            // A bot's account becoming one of this room's referees takes one of that
            // bot's rooms on Bancho.
            if let Some(own) = self.bot_named(session.nick()) {
                if !self.holds(own, room) && self.load_of(own) >= ROOM_LIMIT {
                    return Err(RoomError::AccountFull.into());
                }
            }
            self.enter(mp_id, session);
            return Ok(());
        }
        if !session.in_channel(&channel) {
            return Err(RoomError::NotInChannel.into());
        }
        let state = &room.state;
        let slot_at = |n: i32| {
            state
                .slots
                .iter()
                .find(|s| s.slot == n)
                .cloned()
                .ok_or(RoomError::SlotEmpty)
        };
        let with_id = |slot: RoomSlot| match ctx
            .roster
            .iter()
            .find(|r| Some(r.osu_id) == slot.user_id || same_name(&r.username, &slot.username))
        {
            Some(r) => RoomSlot {
                user_id: Some(r.osu_id),
                ..slot
            },
            None => slot,
        };
        let refresh = || "!mp settings".to_string();
        let lines: Vec<String> = match command {
            RoomCommand::SetUp => {
                self.set_up(match_id, mp_id, &session);
                return Ok(());
            }
            RoomCommand::Settings => vec![refresh()],
            RoomCommand::Invite { osu_id } => {
                if !ctx.roster.iter().any(|r| r.osu_id == osu_id) {
                    return Err(MatchError::PlayerNotInMatch.into());
                }
                vec![format!("!mp invite {}", player_ref(osu_id))]
            }
            RoomCommand::InviteAll => ctx
                .roster
                .iter()
                .map(|r| format!("!mp invite {}", player_ref(r.osu_id)))
                .collect(),
            RoomCommand::Move { slot, to, team } => {
                let mover = with_id(slot_at(slot)?);
                if to.is_some_and(|t| !(1..=16).contains(&t)) {
                    return Err(RoomError::BadSlot.into());
                }
                let mut lines = move_commands(state, &mover, to, team, None);
                if !lines.is_empty() {
                    lines.push(refresh());
                }
                lines
            }
            RoomCommand::PlaceAll => {
                let placements = Self::placements(&ctx);
                let mut lines = place_commands(state, &placements, Some(&match_slots(&placements)));
                if !lines.is_empty() {
                    lines.push(refresh());
                }
                lines
            }
            RoomCommand::Kick { slot } => vec![kick_command(&slot_at(slot)?)],
            RoomCommand::KickOutsiders => {
                if !self.staff_loaded {
                    return Err(RoomError::StaffNotLoaded.into());
                }
                state
                    .slots
                    .iter()
                    .filter(|s| !self.is_member(&ctx, s))
                    .map(kick_command)
                    .collect()
            }
            RoomCommand::Lock { locked } => {
                vec![if locked { "!mp lock" } else { "!mp unlock" }.into()]
            }
            RoomCommand::Timer { seconds } => vec![format!("!mp timer {}", seconds.clamp(1, 600))],
            RoomCommand::AbortTimer => vec!["!mp aborttimer".into()],
            RoomCommand::Start { seconds } => vec![match seconds.min(600) {
                0 => "!mp start".to_string(),
                s => format!("!mp start {s}"),
            }],
            RoomCommand::Abort => vec!["!mp abort".into()],
            RoomCommand::Close => vec!["!mp close".into()],
            RoomCommand::Map { map_id } => {
                let entry = ctx
                    .entries
                    .iter()
                    .find(|e| e.map_id == map_id)
                    .ok_or(MatchError::MapNotInPool)?;
                vec![
                    map_command(entry.beatmap_id, &entry.mode),
                    mods_command(&entry.mods, entry.freemod, ctx.settings.no_fail),
                ]
            }
            RoomCommand::AnnounceScore => {
                let view = self.view_of(match_id).ok_or(GeneralError::NotFound)?;
                let (Some([a, b]), Some(t)) = (&ctx.sides, view.tally) else {
                    return Err(MatchError::NeedsBothTeams.into());
                };
                let next = view.next_turn.and_then(|turn| {
                    [a, b]
                        .into_iter()
                        .find(|t| Some(t.id) == turn.team_id)
                        .map(|t| (turn.kind, t.name.as_str()))
                });
                vec![score_message([&a.name, &b.name], [t.team1, t.team2], next)]
            }
            // The room's own bot, which joins once it's added (a room made elsewhere, or one
            // whose maker's `!mp addref` didn't go through).
            RoomCommand::AddRef { username }
                if self
                    .bot_name(room.bot)
                    .is_some_and(|b| same_name(&b, &username)) =>
            {
                vec![add_ref_command(&username)]
            }
            RoomCommand::AddRef { username } => {
                let member = self
                    .staff
                    .iter()
                    .find(|s| same_name(&s.username, &username))
                    .filter(|s| {
                        [Role::Referee, Role::Streamer, Role::Commentator]
                            .iter()
                            .any(|r| s.roles.contains(r))
                    })
                    .ok_or(RoomError::CantBeReferee)?;
                if self.is_bot_name(&member.username) {
                    return Err(RoomError::BotInBotRoom.into());
                }
                // Streamers and commentators can play; a referee of the room could run it.
                if ctx.roster.iter().any(|p| p.osu_id == member.osu_id) {
                    return Err(RoomError::PlayerCantReferee.into());
                }
                vec![add_ref_command(&member.username)]
            }
            RoomCommand::RemoveRef { username } => {
                if !state.is_ref(&username) {
                    return Err(RoomError::NotReferee.into());
                }
                // The room's bot stays: it's what follows the room.
                if self
                    .bot_name(room.bot)
                    .is_some_and(|b| same_name(&b, &username))
                {
                    return Err(RoomError::BotInBotRoom.into());
                }
                vec![remove_ref_command(&username)]
            }
            // Handled above.
            RoomCommand::Rejoin | RoomCommand::Enter => return Ok(()),
        };
        for line in lines {
            session.say(channel.clone(), line);
        }
        Ok(())
    }

    pub(super) fn placements(ctx: &MatchContext) -> Vec<Placement> {
        ctx.roster
            .iter()
            .filter(|r| r.color.is_some())
            .map(|r| Placement {
                osu_id: r.osu_id,
                username: r.username.clone(),
                slot: r.home,
                team: r.color,
            })
            .collect()
    }

    // Staff who may be in a room without playing.
    fn staff_of(&self, slot: &RoomSlot) -> Option<&StaffMember> {
        self.staff.iter().find(|s| {
            [Role::Host, Role::Referee, Role::Streamer]
                .iter()
                .any(|r| s.roles.contains(r))
                && match slot.user_id {
                    Some(id) => s.osu_id == id,
                    None => same_name(&s.username, &slot.username),
                }
        })
    }

    fn is_member(&self, ctx: &MatchContext, slot: &RoomSlot) -> bool {
        ctx.roster.iter().any(|p| match slot.user_id {
            Some(id) => p.osu_id == id,
            None => same_name(&p.username, &slot.username),
        }) || self.staff_of(slot).is_some()
    }

    fn status(&self) -> Vec<BotStatus> {
        self.bots
            .values()
            .map(|b| {
                let id = b.login.id;
                let stats = b
                    .conn
                    .as_ref()
                    .map(|(_, c)| c.stats.lock().unwrap().clone())
                    .unwrap_or_default();
                let state = if !b.login.active {
                    BotState::Off
                } else if b.refused_password.is_some() {
                    BotState::LoginFailed
                } else if !b.online {
                    BotState::Connecting
                } else {
                    BotState::Online
                };
                let mut rooms: Vec<&Room> =
                    self.rooms.values().filter(|r| self.holds(id, r)).collect();
                rooms.sort_by_key(|r| (r.added_at, r.mp_id));
                BotStatus {
                    id,
                    state,
                    error: b
                        .error
                        .clone()
                        .filter(|_| state != BotState::Online && state != BotState::Off),
                    online_since: b.online_since,
                    rooms: rooms
                        .into_iter()
                        .map(|r| BotRoom {
                            mp_id: r.mp_id,
                            match_id: r.match_id,
                            label: self.runs.get(&r.match_id).map(|run| run.ctx.label.clone()),
                            follows: r.bot == Some(id),
                            access: self.access(r),
                        })
                        .collect(),
                    queued: stats.queued,
                    recent: stats.recent,
                }
            })
            .collect()
    }
}
