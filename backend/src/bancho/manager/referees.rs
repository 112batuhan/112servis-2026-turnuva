//! Who referees a room: the room's bot joining once it's added, and letting a referee in
//! when Bancho won't, the one line a bot ever sends (`!mp addref`).

use tokio::time::Instant;

use crate::bancho::{
    connection::{bot::BotCmd, bot::Priority, irc::room_channel},
    names::{irc_name, normalize_name, same_name},
    relay::{SessionLink, SessionRequest},
};
use crate::error::{AppError, RoomError};

use super::{run_dirty, Entering, Manager, ENTER_TIMEOUT};

impl Manager {
    // BanchoBot added someone as a referee of a room: its bot, which then joins it (seen
    // by a referee's connection, since the bot isn't in yet), or a referee asking in,
    // whose connection then joins it.
    pub(super) fn referee_added(&mut self, mp_id: i64, name: &str) {
        let Some(bot) = self.rooms.get(&mp_id).map(|r| r.bot) else {
            return;
        };
        let is_bot = self.bot_name(bot).is_some_and(|b| same_name(&b, name));
        let Some(room) = self.rooms.get_mut(&mp_id) else {
            return;
        };
        if is_bot {
            if !room.joined && !room.closed {
                room.refused = false;
                let match_id = room.match_id;
                if let Some(bot) = bot {
                    self.bot_raw(bot, BotCmd::Join(room_channel(mp_id)));
                }
                run_dirty(&mut self.runs, match_id);
            }
            return;
        }
        if let Some(entering) = self.entering.remove(&(mp_id, normalize_name(name))) {
            entering
                .session
                .send(SessionRequest::Join(room_channel(mp_id)));
        }
    }

    // A referee asks into the room. With a connection on the site, it tries the room's
    // channel and the bot adds them only if Bancho refuses it; without one (they run the
    // room from their osu! client) the bot adds `username` straight away.
    pub(super) fn enter(
        &mut self,
        mp_id: i64,
        session: Option<SessionLink>,
        username: &str,
    ) -> Result<(), AppError> {
        let Some(session) = session else {
            let bot = self.room_bot(mp_id)?;
            self.add_ref(bot, mp_id, username);
            return Ok(());
        };
        let channel = room_channel(mp_id);
        if session.in_channel(&channel) {
            return Ok(());
        }
        session.send(SessionRequest::Join(channel));
        self.entering.insert(
            (mp_id, normalize_name(session.nick())),
            Entering {
                session,
                added: false,
                until: Instant::now() + ENTER_TIMEOUT,
            },
        );
        Ok(())
    }

    // The room's bot, when it's in the room and can speak there.
    fn room_bot(&self, mp_id: i64) -> Result<uuid::Uuid, AppError> {
        let room = self.rooms.get(&mp_id).ok_or(RoomError::WithoutBot)?;
        if room.closed {
            return Err(RoomError::Closed.into());
        }
        let bot = room.bot.ok_or(RoomError::WithoutBot)?;
        if !self.bot_online(Some(bot)) {
            return Err(RoomError::BotOffline.into());
        }
        if !room.joined {
            return Err(RoomError::BotNotInRoom.into());
        }
        Ok(bot)
    }

    fn add_ref(&self, bot: uuid::Uuid, mp_id: i64, username: &str) {
        self.bot_send(
            bot,
            room_channel(mp_id),
            format!("!mp addref {}", irc_name(username)),
            Some(mp_id),
            Priority::High,
        );
    }

    // Bancho wouldn't let a referee's connection into a room's channel: if they asked
    // in, the room's bot makes them one of its referees.
    pub(super) fn session_refused(&mut self, session: u32, mp_id: i64) {
        let Some((key, entering)) = self
            .entering
            .iter_mut()
            .find(|((id, _), e)| *id == mp_id && e.session.id() == session)
        else {
            return;
        };
        if entering.added {
            return;
        }
        let nick = entering.session.nick().to_string();
        let key = key.clone();
        let Ok(bot) = self.room_bot(mp_id) else {
            self.entering.remove(&key);
            return;
        };
        if let Some(e) = self.entering.get_mut(&key) {
            e.added = true;
            e.until = Instant::now() + ENTER_TIMEOUT;
        }
        self.add_ref(bot, mp_id, &nick);
    }

    // A referee's connection is gone: it isn't asking into anything any more.
    pub(super) fn session_ended(&mut self, session: u32) {
        self.entering.retain(|_, e| e.session.id() != session);
    }
}
