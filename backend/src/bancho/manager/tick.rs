//! What the manager does on its clock: giving up on referees asking in, letting kept-out
//! bots try their rooms again, leaving
//! finished rooms, reading changed matches again and pushing changed rooms.

use time::OffsetDateTime;
use tokio::time::Instant;
use uuid::Uuid;

use crate::bancho::connection::{bot::BotCmd, irc::room_channel};

use super::{Manager, REJOIN_EVERY};

impl Manager {
    pub(super) async fn tick(&mut self) {
        if std::mem::take(&mut self.pending_all) {
            self.pending.clear();
            self.resync().await;
        }
        for id in std::mem::take(&mut self.pending) {
            if self.runs.contains_key(&id) {
                self.reload(id).await;
            } else {
                // A match that got its first room, or was reopened.
                self.pending_all = true;
            }
        }
        let now = Instant::now();

        // Referees asking in whom Bancho never refused, or the bot never added.
        self.entering.retain(|_, e| e.until > now);

        // Bots kept out of a running match's room try again, in case someone added them.
        if now.duration_since(self.rejoined_at) >= REJOIN_EVERY {
            self.rejoined_at = now;
            let refused: Vec<(i64, Uuid)> = self
                .rooms
                .values()
                .filter(|r| r.refused && !r.closed && self.runs.contains_key(&r.match_id))
                .filter_map(|r| {
                    r.bot
                        .filter(|&b| self.bot_online(Some(b)))
                        .map(|b| (r.mp_id, b))
                })
                .collect();
            for (mp_id, bot) in refused {
                self.bot_raw(bot, BotCmd::Join(room_channel(mp_id)));
            }
        }

        // osu!'s record of the rooms whose read is due.
        let reads: Vec<Uuid> = self
            .runs
            .iter()
            .filter(|(_, r)| !r.osu_reading && r.osu_read_at.is_some_and(|t| t <= now))
            .map(|(&id, _)| id)
            .collect();
        for id in reads {
            self.read_osu(id);
        }

        // Rooms whose match is over (or that were replaced) are left by their bot; the
        // site is done with them.
        let wall = OffsetDateTime::now_utc();
        let due: Vec<(i64, Option<Uuid>)> = self
            .rooms
            .values()
            .filter(|r| r.leave_at.is_some_and(|at| at <= wall) && !r.closed)
            .map(|r| (r.mp_id, r.bot))
            .collect();
        for (mp_id, bot) in due {
            if let Some(bot) = bot {
                self.bot_raw(bot, BotCmd::Part(room_channel(mp_id)));
            }
            self.room_closed(mp_id);
        }

        // The pages see every change at most a tick late.
        let dirty: Vec<Uuid> = self
            .runs
            .iter_mut()
            .filter_map(|(id, r)| std::mem::take(&mut r.dirty).then_some(*id))
            .collect();
        for id in dirty {
            if let Some(view) = self.view_of(id) {
                self.app.live.room(id, &view);
            }
        }
        if std::mem::take(&mut self.status_changed) {
            self.app.live.bancho_changed();
        }
    }
}
