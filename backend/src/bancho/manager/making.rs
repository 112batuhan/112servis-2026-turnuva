//! Making a room: the referee's own connection sends !mp make, adds the room's bot as a
//! referee once BanchoBot answers, and sets the room up once the bot is in. Letting
//! another referee into a room's channel.

use time::OffsetDateTime;
use tokio::{sync::oneshot, time::Instant};
use uuid::Uuid;

use crate::bancho::{
    connection::{
        bot::{BotCmd, Priority},
        irc::{room_channel, BANCHO_BOT},
    },
    context,
    names::{irc_name, normalize_name, same_name},
    relay::{SessionLink, SessionRequest},
    room::commands::{add_ref_command, player_ref, HEAD_TO_HEAD, TEAM_VS},
    room::{parse_created, RoomState},
    ROOM_LIMIT,
};
use crate::{
    error::{AppError, BanchoError, GeneralError, MatchError, RoomError},
    services,
};

use super::{run_dirty, Entering, Making, Manager, Room, ENTER_TIMEOUT, MAKE_TIMEOUT};

impl Manager {
    pub(super) async fn create_room(
        &mut self,
        match_id: Uuid,
        session: SessionLink,
        reply: oneshot::Sender<Result<i64, AppError>>,
    ) {
        let result = self.start_making(match_id, &session).await;
        match result {
            Ok(bot) => {
                self.making.insert(
                    session.id(),
                    Making {
                        match_id,
                        bot,
                        session,
                        reply,
                        deadline: Instant::now() + MAKE_TIMEOUT,
                    },
                );
                self.status_changed = true;
            }
            Err(err) => {
                let _ = reply.send(Err(err));
            }
        }
    }

    // Sends !mp make from the referee's connection; the bot that will follow the room.
    async fn start_making(
        &mut self,
        match_id: Uuid,
        session: &SessionLink,
    ) -> Result<Uuid, AppError> {
        if self.making.contains_key(&session.id()) || self.making_for(match_id) {
            return Err(RoomError::MakingRoom.into());
        }
        if !self.runs.contains_key(&match_id) {
            match context::load(&self.app.db, match_id).await? {
                Some(ctx) if !ctx.concluded() => {
                    let run = self.new_run(ctx);
                    self.runs.insert(match_id, run);
                }
                Some(_) => return Err(MatchError::Concluded.into()),
                None => return Err(GeneralError::NotFound.into()),
            }
        }
        // A bot's owner, connected with the bot's account: the room counts against that
        // account whoever follows it, so the bot follows it itself when it can.
        let bot = match self.bot_named(session.nick()) {
            Some(own) if self.load_of(own) >= ROOM_LIMIT => {
                return Err(RoomError::AccountFull.into())
            }
            Some(own) if self.bot_online(Some(own)) => own,
            _ => self.pick_bot()?,
        };
        let name = self.runs[&match_id].ctx.room_name.clone();
        session.say(BANCHO_BOT.into(), format!("!mp make {name}"));
        Ok(bot)
    }

    // A room is being made for the match.
    pub(super) fn making_for(&self, match_id: Uuid) -> bool {
        self.making.values().any(|m| m.match_id == match_id)
    }

    // BanchoBot answering a referee's connection in private: !mp make's reply, or its
    // refusal.
    pub(super) async fn session_bancho(&mut self, session: u32, text: &str) {
        if let Some(mp_id) = parse_created(text) {
            let Some(making) = self.making.remove(&session) else {
                return;
            };
            self.status_changed = true;
            let result = self.room_made(&making, mp_id).await;
            let _ = making.reply.send(result.map(|()| mp_id));
        } else if text.to_lowercase().contains("cannot create") {
            if let Some(making) = self.making.remove(&session) {
                tracing::warn!(text, "Bancho says a referee can't open more rooms");
                let _ = making.reply.send(Err(BanchoError::RefereeCantMake.into()));
                self.status_changed = true;
            }
        }
    }

    // BanchoBot made the room: it goes on the site as the match's, then its bot is added
    // as a referee. Bancho has the maker in the room's channel already. A room the site
    // won't take (linked to another match) is left to its maker.
    async fn room_made(&mut self, making: &Making, mp_id: i64) -> Result<(), AppError> {
        let Making {
            match_id,
            bot,
            session,
            ..
        } = making;
        let concluded = self.runs.get(match_id).is_none_or(|r| r.ctx.concluded());
        services::matches::link_room(
            &self.app,
            *match_id,
            mp_id,
            Some(*bot),
            false,
            concluded,
            Some(session.nick()),
        )
        .await?;
        self.rooms.insert(
            mp_id,
            Room {
                mp_id,
                match_id: *match_id,
                bot: Some(*bot),
                bot_made: false,
                added_at: OffsetDateTime::now_utc(),
                closed: false,
                joined: false,
                refused: false,
                state: RoomState::default(),
                leave_at: None,
                setup_by: Some(session.clone()),
                maker: Some(session.nick().to_string()),
            },
        );
        match self.bot_name(Some(*bot)) {
            // The maker is the bot's own account (its owner, connected like any referee): it's
            // a referee of the room already, so the bot just joins.
            Some(name) if same_name(&name, session.nick()) => {
                self.bot_raw(*bot, BotCmd::Join(room_channel(mp_id)));
            }
            Some(name) => session.say(room_channel(mp_id), add_ref_command(&name)),
            None => {}
        }
        Ok(())
    }

    // Team mode, score mode and size; locks the slots, then invites everyone. From the
    // referee's connection.
    pub(super) fn set_up(&self, match_id: Uuid, mp_id: i64, session: &SessionLink) {
        let Some(run) = self.runs.get(&match_id) else {
            return;
        };
        let ctx = &run.ctx;
        let mode = if ctx.is_bracket() {
            TEAM_VS
        } else {
            HEAD_TO_HEAD
        };
        let size = ctx.roster.len().clamp(2, 16);
        let channel = room_channel(mp_id);
        let mut lines = vec![
            format!("!mp set {mode} {} {size}", ctx.settings.score_mode),
            "!mp lock".to_string(),
        ];
        lines.extend(
            ctx.roster
                .iter()
                .map(|p| format!("!mp invite {}", player_ref(p.osu_id))),
        );
        lines.push("!mp settings".into());
        for line in lines {
            session.say(channel.clone(), line);
        }
    }

    // BanchoBot added someone as a referee of a room: its bot, which then joins it (seen
    // by the maker's connection, since the bot isn't in yet), or a referee asking in,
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

    // A referee asks into the room's channel: their connection tries it, and if Bancho
    // refuses, the room's bot adds them as a referee first.
    pub(super) fn enter(&mut self, mp_id: i64, session: SessionLink) {
        session.send(SessionRequest::Join(room_channel(mp_id)));
        self.entering.insert(
            (mp_id, normalize_name(session.nick())),
            Entering {
                session,
                added: false,
                until: Instant::now() + ENTER_TIMEOUT,
            },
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
        let nick = irc_name(entering.session.nick());
        let key = key.clone();
        let bot = self
            .rooms
            .get(&mp_id)
            .filter(|r| r.joined && !r.closed)
            .and_then(|r| r.bot)
            .filter(|&b| self.bot_online(Some(b)));
        let Some(bot) = bot else {
            self.entering.remove(&key);
            return;
        };
        if let Some(e) = self.entering.get_mut(&key) {
            e.added = true;
            e.until = Instant::now() + ENTER_TIMEOUT;
        }
        self.bot_send(
            bot,
            room_channel(mp_id),
            add_ref_command(&nick),
            Some(mp_id),
            Priority::High,
        );
    }

    // A referee's connection is gone: the room it was making won't be answered, and it
    // isn't asking into anything any more.
    pub(super) fn session_ended(&mut self, session: u32) {
        if let Some(making) = self.making.remove(&session) {
            let _ = making.reply.send(Err(RoomError::NoIrcSession.into()));
            self.status_changed = true;
        }
        self.entering.retain(|_, e| e.session.id() != session);
    }
}
