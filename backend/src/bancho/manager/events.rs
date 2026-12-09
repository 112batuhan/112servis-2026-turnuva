//! What the bots hear: Bancho's events and each line said in a room.

use time::OffsetDateTime;
use uuid::Uuid;

use crate::bancho::connection::{
    bot::{BotCmd, BotEvent},
    irc::{room_channel, room_id},
};
use crate::db;

use super::{is_bancho_bot, run_dirty, ChatWrite, Manager};

impl Manager {
    pub(super) async fn event(&mut self, event: BotEvent) {
        let conn = match &event {
            BotEvent::Online { conn }
            | BotEvent::Offline { conn, .. }
            | BotEvent::Line { conn, .. }
            | BotEvent::Joined { conn, .. }
            | BotEvent::Parted { conn, .. }
            | BotEvent::Refused { conn, .. } => *conn,
        };
        // An earlier connection's last words.
        let Some(&bot_id) = self.conns.get(&conn) else {
            return;
        };
        match event {
            BotEvent::Online { .. } => {
                if let Some(bot) = self.bots.get_mut(&bot_id) {
                    bot.online = true;
                    bot.online_since = Some(OffsetDateTime::now_utc());
                    bot.error = None;
                }
                let channels: Vec<i64> = self
                    .rooms
                    .values()
                    .filter(|r| r.bot == Some(bot_id) && !r.closed)
                    .map(|r| r.mp_id)
                    .collect();
                for mp_id in channels {
                    self.bot_raw(bot_id, BotCmd::Join(room_channel(mp_id)));
                }
                self.mark_bot_rooms(bot_id);
                self.status_changed = true;
            }
            BotEvent::Offline {
                reason,
                login_failed,
                ..
            } => {
                if let Some(bot) = self.bots.get_mut(&bot_id) {
                    bot.online = false;
                    bot.online_since = None;
                    bot.error = Some(reason);
                    if login_failed {
                        bot.refused_password = Some(bot.login.irc_password.clone());
                        bot.conn = None;
                        self.conns.remove(&conn);
                    }
                }
                self.bot_offline(bot_id);
            }
            BotEvent::Joined { channel, .. } => {
                let Some(mp_id) = room_id(&channel) else {
                    return;
                };
                match self.rooms.get_mut(&mp_id) {
                    Some(room) if room.bot == Some(bot_id) => {
                        room.joined = true;
                        room.refused = false;
                        let match_id = room.match_id;
                        run_dirty(&mut self.runs, match_id);
                    }
                    // Not ours to be in.
                    _ => self.bot_raw(bot_id, BotCmd::Part(channel)),
                }
                self.status_changed = true;
            }
            BotEvent::Parted { channel, .. } => {
                if let Some(room) = room_id(&channel).and_then(|id| self.rooms.get_mut(&id)) {
                    if room.bot == Some(bot_id) {
                        room.joined = false;
                        let match_id = room.match_id;
                        run_dirty(&mut self.runs, match_id);
                    }
                }
            }
            BotEvent::Refused {
                code,
                subject,
                message,
                ..
            } => {
                // A room's channel refused is expected while the bot waits to be added (it
                // tries again every REJOIN_EVERY), so it isn't worth a warning.
                if code == "403" {
                    tracing::debug!(bot = %bot_id, subject, "Bancho kept a bot out of a room");
                } else {
                    tracing::warn!(bot = %bot_id, code, subject, message, "Bancho refused a bot's command");
                }
                let Some(mp_id) = room_id(&subject) else {
                    return;
                };
                let Some(room) = self.rooms.get_mut(&mp_id).filter(|r| r.bot == Some(bot_id))
                else {
                    return;
                };
                // A room the bot made that it can't get into is gone; any other hasn't
                // had the bot added as a referee yet, unless its match is over.
                if code == "403" {
                    room.joined = false;
                    let over = !self.runs.contains_key(&room.match_id);
                    if room.bot_made || over {
                        self.room_closed(mp_id);
                    } else {
                        room.refused = true;
                        let match_id = room.match_id;
                        run_dirty(&mut self.runs, match_id);
                    }
                    self.status_changed = true;
                }
            }
            BotEvent::Line {
                from,
                target,
                text,
                action,
                at,
                ..
            } => {
                // Private messages to the bots go unanswered: they only follow rooms.
                if target.starts_with('#') {
                    self.room_line(bot_id, from, target, text, action, at);
                }
            }
        }
    }

    pub(super) fn room_closed(&mut self, mp_id: i64) {
        let Some(room) = self.rooms.get_mut(&mp_id) else {
            return;
        };
        room.closed = true;
        room.joined = false;
        room.leave_at = None;
        let match_id = room.match_id;
        run_dirty(&mut self.runs, match_id);
        let db = self.app.db.clone();
        tokio::spawn(async move {
            if let Err(err) = db::bancho::mark_closed(&db, mp_id).await {
                tracing::error!(error = ?err, mp_id, "could not mark a room closed");
            }
        });
        self.status_changed = true;
    }

    fn room_line(
        &mut self,
        bot_id: Uuid,
        from: String,
        target: String,
        text: String,
        action: bool,
        at: OffsetDateTime,
    ) {
        let Some(mp_id) = room_id(&target) else {
            return;
        };
        let Some(room) = self.rooms.get_mut(&mp_id) else {
            return;
        };
        if room.bot != Some(bot_id) {
            return;
        }
        let _ = self.chat.send(ChatWrite {
            mp_id,
            from: from.clone(),
            text: text.clone(),
            action,
            bot: bot_id,
            at,
        });
        let match_id = room.match_id;
        if action || !is_bancho_bot(&from) {
            return;
        }
        let finished = room.state.finished;
        room.state.apply(&text, at);
        let finished = room.state.finished != finished;
        if text == "Closed the match" {
            self.room_closed(mp_id);
        }
        if let Some(name) = text
            .strip_prefix("Added ")
            .and_then(|t| t.strip_suffix(" to the match referees"))
        {
            self.referee_added(mp_id, name);
        }
        // The chat only says a map finished; its scores come from osu!'s record, read a
        // moment later.
        if finished {
            self.map_finished(match_id);
        }
        run_dirty(&mut self.runs, match_id);
    }
}
