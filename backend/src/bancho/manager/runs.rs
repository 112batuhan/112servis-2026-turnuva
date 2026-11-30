//! The rooms and the matches running in them: loading a match, counting its score and
//! building the view every page reads.

use std::collections::{HashMap, HashSet};

use time::OffsetDateTime;
use tokio::time::Instant;
use uuid::Uuid;

use crate::bancho::{
    connection::{bot::BotCmd, irc::room_channel},
    context::{self, MatchContext},
    room::read_lobby,
    tally::{lobby_key, lobby_rows, osu_results, score_key, tally, TallyInput},
    view::{self, finished_of, LiveRoom, RoomAccess, ViewRoom},
    Request,
};
use crate::db::{self, matches::MatchKind};

use super::read_osu_games;
use super::{
    is_bancho_bot, run_dirty, Manager, Room, Run, Save, SaveJob, LEAVE_AFTER_CONCLUDED,
    LEAVE_AFTER_REPLACED, OSU_READ_DELAY, OSU_RETRY,
};

impl Manager {
    pub(super) async fn resync(&mut self) {
        match db::user::list_staff(&self.app.db).await {
            Ok(staff) => {
                self.staff = staff;
                self.staff_loaded = true;
            }
            Err(err) => tracing::error!(error = ?err, "could not read the staff"),
        }
        let tracked = match db::bancho::list_tracked_rooms(&self.app.db).await {
            Ok(rooms) => rooms,
            Err(err) => {
                tracing::error!(error = ?err, "could not read the rooms");
                return;
            }
        };
        let ids: HashSet<i64> = tracked.iter().map(|r| r.mp_id).collect();
        for mp_id in self.rooms.keys().copied().collect::<Vec<_>>() {
            if !ids.contains(&mp_id) {
                self.forget_room(mp_id);
            }
        }
        for t in &tracked {
            if let Some(room) = self.rooms.get_mut(&t.mp_id) {
                room.match_id = t.match_id;
                room.added_at = t.added_at;
                if room.bot != t.bot_id {
                    room.bot = t.bot_id;
                    room.joined = false;
                }
                room.closed |= t.closed_at.is_some();
                if room.maker.is_none() {
                    room.maker = t.maker.clone();
                }
                continue;
            }
            let lines = db::chat::list_messages(&self.app.db, t.mp_id)
                .await
                .unwrap_or_else(|err| {
                    tracing::error!(error = ?err, mp_id = t.mp_id, "could not read a room's chat");
                    Vec::new()
                });
            let state = read_lobby(
                lines
                    .iter()
                    .filter(|l| is_bancho_bot(&l.sender) && !l.action)
                    .map(|l| (l.text.as_str(), l.sent_at)),
            );
            let closed = t.closed_at.is_some() || state.closed;
            self.rooms.insert(
                t.mp_id,
                Room {
                    mp_id: t.mp_id,
                    match_id: t.match_id,
                    bot: t.bot_id,
                    bot_made: t.bot_made,
                    added_at: t.added_at,
                    closed,
                    joined: false,
                    refused: false,
                    state,
                    leave_at: None,
                    setup_by: None,
                    maker: t.maker.clone(),
                },
            );
            // A bot that isn't connected yet joins its rooms once it is.
            if let (Some(bot), false) = (t.bot_id, closed) {
                if self.bot_online(Some(bot)) {
                    self.bot_raw(bot, BotCmd::Join(room_channel(t.mp_id)));
                }
            }
        }
        // A concluded match's room, and one replaced by a newer room, is left a while after.
        let mut by_match: HashMap<Uuid, Vec<&db::bancho::RoomOwner>> = HashMap::new();
        for t in &tracked {
            by_match.entry(t.match_id).or_default().push(t);
        }
        for rooms in by_match.values() {
            for (i, t) in rooms.iter().enumerate() {
                let Some(room) = self.rooms.get_mut(&t.mp_id) else {
                    continue;
                };
                let open = !room.closed && room.bot.is_some();
                room.leave_at = match (t.concluded_at, rooms.get(i + 1)) {
                    (Some(at), _) => open.then_some(at + LEAVE_AFTER_CONCLUDED),
                    (None, Some(next)) => open.then_some(next.added_at + LEAVE_AFTER_REPLACED),
                    // Not over (or reopened).
                    (None, None) => None,
                };
            }
        }

        let running: Vec<Uuid> = match db::bancho::list_running_matches(&self.app.db).await {
            Ok(ids) => ids,
            Err(err) => {
                tracing::error!(error = ?err, "could not read the running matches");
                return;
            }
        };
        let running_set: HashSet<Uuid> = running.iter().copied().collect();
        // A match whose room is being made (or waits for a bot) has none yet, but keeps its
        // run: the room is put on it once BanchoBot answers.
        for id in self.runs.keys().copied().collect::<Vec<_>>() {
            if !running_set.contains(&id) && !self.making_for(id) {
                self.end_run(id);
            }
        }
        for id in running {
            self.reload(id).await;
        }
        self.status_changed = true;
    }

    // A room the site no longer has (taken off its match, or the match deleted): its bot
    // leaves it.
    fn forget_room(&mut self, mp_id: i64) {
        let Some(room) = self.rooms.remove(&mp_id) else {
            return;
        };
        let Some(bot) = room.bot.filter(|_| !room.closed) else {
            return;
        };
        self.bot_raw(bot, BotCmd::Part(room_channel(mp_id)));
        self.status_changed = true;
    }

    // The match is over or gone: nothing is run for it any more.
    fn end_run(&mut self, id: Uuid) {
        self.runs.remove(&id);
    }

    // Reads the match from the database again, and counts it anew.
    pub(super) async fn reload(&mut self, id: Uuid) {
        let ctx = match context::load(&self.app.db, id).await {
            Ok(Some(ctx)) => ctx,
            Ok(None) => return self.end_run(id),
            Err(err) => {
                tracing::error!(error = ?err, match_id = %id, "could not read a match");
                return;
            }
        };
        if ctx.concluded() {
            self.end_run(id);
            return;
        }
        if !self.runs.contains_key(&id) {
            let run = self.new_run(ctx.clone());
            self.runs.insert(id, run);
        }
        let Some(run) = self.runs.get_mut(&id) else {
            return;
        };
        run.ctx = ctx;
        run.dirty = true;
        self.count(id);
    }

    // A match the bots start following; osu!'s record of its rooms is read at once.
    pub(super) fn new_run(&self, ctx: MatchContext) -> Run {
        Run {
            ctx,
            osu: None,
            osu_read_at: Some(Instant::now()),
            osu_reading: false,
            osu_tries: 0,
            last_key: None,
            force_save: false,
            dirty: true,
        }
    }

    // The match's rooms, oldest first.
    pub(super) fn match_rooms(&self, id: Uuid) -> Vec<&Room> {
        let mut rooms: Vec<&Room> = self.rooms.values().filter(|r| r.match_id == id).collect();
        rooms.sort_by_key(|r| (r.added_at, r.mp_id));
        rooms
    }

    pub(super) fn latest_room(&self, id: Uuid) -> Option<i64> {
        self.match_rooms(id).last().map(|r| r.mp_id)
    }

    pub(super) fn access(&self, room: &Room) -> RoomAccess {
        if room.closed {
            RoomAccess::Closed
        } else if room.bot.is_none() {
            RoomAccess::NoBot
        } else if !self.bot_online(room.bot) {
            RoomAccess::Offline
        } else if room.joined {
            RoomAccess::In
        } else if room.refused {
            RoomAccess::Refused
        } else {
            RoomAccess::Joining
        }
    }

    pub(super) fn bot_name(&self, bot: Option<Uuid>) -> Option<String> {
        bot.and_then(|b| self.bots.get(&b))
            .map(|b| b.login.username.clone())
    }

    pub(super) fn view_of(&self, id: Uuid) -> Option<LiveRoom> {
        let run = self.runs.get(&id)?;
        let rooms: Vec<ViewRoom> = self
            .match_rooms(id)
            .into_iter()
            .map(|r| ViewRoom {
                mp_id: r.mp_id,
                state: &r.state,
                bot: self.bot_name(r.bot),
                maker: r.maker.clone(),
                access: self.access(r),
            })
            .collect();
        Some(view::build(
            &run.ctx,
            &rooms,
            run.osu.as_ref().map(|(_, g)| g),
        ))
    }

    // Counts the match's score again from osu!'s record: saves it when it changed (not on
    // the first reading, which would overwrite a score entered by hand). Nothing is
    // counted before osu!'s record has been read.
    pub(super) fn count(&mut self, id: Uuid) {
        run_dirty(&mut self.runs, id);
        let Some(run) = self.runs.get(&id) else {
            return;
        };
        if run.osu.is_none() {
            return;
        }
        let ctx = &run.ctx;
        if ctx.kind == MatchKind::Qualifier {
            return self.count_lobby(id);
        }
        let Some([a, b]) = ctx
            .sides
            .clone()
            .filter(|_| ctx.is_bracket() && !ctx.forfeit)
        else {
            return;
        };
        let rooms: Vec<ViewRoom> = self
            .match_rooms(id)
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
            entries: &ctx.entries,
            picks: &ctx.picks,
            roster: &ctx.roster,
            ignored: &ctx.ignored,
            manual: &ctx.manual,
            team1_id: a.id,
            team2_id: b.id,
        });
        let key = score_key(Some(t.team1), Some(t.team2), &t.maps);
        let first = run.last_key.is_none();
        let changed = run.last_key.as_deref() != Some(key.as_str());
        let save = key != ctx.saved_key && (run.force_save || (!first && changed));
        let Some(run) = self.runs.get_mut(&id) else {
            return;
        };
        run.last_key = Some(key);
        run.force_save = false;
        if save {
            let _ = self.saver.send(SaveJob {
                match_id: id,
                save: Save::Score {
                    team1: t.team1,
                    team2: t.team2,
                    maps: t.maps,
                },
                reply: None,
            });
        }
    }

    // A lobby's finished pool maps are saved whenever they differ from the site's, the
    // first reading of osu!'s record included: nobody enters them by hand.
    fn count_lobby(&mut self, id: Uuid) {
        let Some(run) = self.runs.get(&id) else {
            return;
        };
        let rooms: Vec<ViewRoom> = self
            .match_rooms(id)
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
        let rows = lobby_rows(
            &finished,
            &run.ctx.entries,
            &run.ctx.roster,
            &run.ctx.ignored,
        );
        let key = lobby_key(&rows);
        let save = key != run.ctx.saved_key && run.last_key.as_deref() != Some(key.as_str());
        let Some(run) = self.runs.get_mut(&id) else {
            return;
        };
        run.last_key = Some(key);
        if save {
            let _ = self.saver.send(SaveJob {
                match_id: id,
                save: Save::Lobby(rows),
                reply: None,
            });
        }
    }
}

impl Manager {
    // Reads osu!'s record of the match's rooms off the manager's loop; the answer comes
    // back as Request::OsuGames (or OsuFailed).
    pub(super) fn read_osu(&mut self, id: Uuid) {
        let Some(run) = self.runs.get_mut(&id) else {
            return;
        };
        run.osu_read_at = None;
        run.osu_reading = true;
        let rooms: Vec<i64> = self.match_rooms(id).iter().map(|r| r.mp_id).collect();
        let app = self.app.clone();
        let inbox = self.inbox.clone();
        tokio::spawn(async move {
            let at = OffsetDateTime::now_utc();
            let request = match read_osu_games(&app, &rooms).await {
                Ok(games) => Request::OsuGames {
                    match_id: id,
                    at,
                    games,
                    force: false,
                },
                Err(err) => {
                    tracing::warn!(error = ?err, match_id = %id, "could not read osu!'s record of a match");
                    Request::OsuFailed { match_id: id }
                }
            };
            let _ = inbox.send(request);
        });
    }

    // A map finished in one of the match's rooms: osu!'s record is read OSU_READ_DELAY
    // later, with fresh tries.
    pub(super) fn map_finished(&mut self, id: Uuid) {
        if let Some(run) = self.runs.get_mut(&id) {
            run.osu_read_at = Some(Instant::now() + OSU_READ_DELAY);
            run.osu_tries = 0;
        }
    }

    // Whether osu!'s record, as read, has fewer finished maps in a room than the chat saw
    // finish there: osu! hasn't recorded the latest yet.
    pub(super) fn osu_behind(&self, id: Uuid) -> bool {
        let Some((_, games)) = self.runs.get(&id).and_then(|r| r.osu.as_ref()) else {
            return true;
        };
        self.match_rooms(id).iter().any(|room| {
            let recorded = games.get(&room.mp_id).map_or(0, |g| osu_results(g).len());
            recorded < room.state.results.len()
        })
    }

    // The read came back short or failed: tried again after the next of OSU_RETRY, until
    // they run out.
    pub(super) fn retry_osu(&mut self, id: Uuid) {
        let Some(run) = self.runs.get_mut(&id) else {
            return;
        };
        match OSU_RETRY.get(run.osu_tries) {
            Some(wait) => {
                run.osu_tries += 1;
                run.osu_read_at = Some(Instant::now() + *wait);
            }
            None => {
                tracing::warn!(match_id = %id, "osu!'s record of a match stayed behind its chat");
                run.osu_tries = 0;
            }
        }
    }
}
