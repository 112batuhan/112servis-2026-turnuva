//! What the pages ask: a bot for a new room, saving the score now, the room's bot back
//! in or letting a referee in, the bots' status. And what the referees' connections
//! tell.

use tokio::sync::oneshot;
use uuid::Uuid;

use crate::bancho::{
    connection::{bot::BotCmd, irc::room_channel},
    relay::SessionLink,
    tally::{tally, TallyInput},
    view::{finished_of, RoomAccess, ViewRoom},
    BotRoom, BotState, BotStatus, Request, RoomCommand,
};
use crate::error::{AppError, MatchError, RoomError};

use super::{run_dirty, Manager, Room, Save, SaveJob};

impl Manager {
    pub(super) async fn request(&mut self, request: Request) {
        match request {
            Request::View { match_id, reply } => {
                let _ = reply.send(self.view_of(match_id));
            }
            Request::AssignBot { maker, reply } => {
                let _ = reply.send(self.assign_bot(maker.as_deref()));
            }
            Request::Command {
                match_id,
                command,
                session,
                username,
                reply,
            } => {
                let _ = reply.send(self.command(match_id, command, session, &username));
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

    // Asks the bot of the match's latest room: back in (`Rejoin`), or to let the referee
    // in (`Enter`).
    fn command(
        &mut self,
        match_id: Uuid,
        command: RoomCommand,
        session: Option<SessionLink>,
        username: &str,
    ) -> Result<(), AppError> {
        let mp_id = self.latest_room(match_id).ok_or(MatchError::NeedsRoom)?;
        let room = &self.rooms[&mp_id];
        if room.closed {
            return Err(RoomError::Closed.into());
        }
        match command {
            RoomCommand::Rejoin => {
                let bot = room.bot.ok_or(RoomError::WithoutBot)?;
                if !self.bot_online(Some(bot)) {
                    return Err(RoomError::BotOffline.into());
                }
                if let Some(room) = self.rooms.get_mut(&mp_id) {
                    room.refused = false;
                }
                self.bot_raw(bot, BotCmd::Join(room_channel(mp_id)));
                run_dirty(&mut self.runs, match_id);
                Ok(())
            }
            RoomCommand::Enter => self.enter(mp_id, session, username),
        }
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
