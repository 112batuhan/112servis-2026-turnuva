//! Everything that speaks to Bancho: the site's own osu! accounts (the bots), which
//! follow the multiplayer rooms, and each referee's own connection (relay.rs), which runs
//! them. A referee makes a room from the referee page through their connection; the
//! least busy bot is then added as one of its referees, joins it, logs every line said
//! in it, reads it into the room's state and counts and saves the score. There is one
//! copy of every room, here, and every page reads it (view::LiveRoom over the live
//! socket). Every command the referee page gives goes out from the referee's own
//! connection; a bot only ever sends `!mp addref`, to let another referee in when
//! Bancho won't (one who took over after the room's referee dropped). Bancho keeps every
//! connection of an account apart, so a bot's owner connects with the bot's account like
//! any referee while the bot stays on.
//!
//! Hosts add the bot accounts on /admin/bancho; every active one stays connected
//! (connection/bot.rs), and the rooms are spread across them (manager/): each account
//! can follow ROOM_LIMIT rooms at once.

pub mod connection;
pub mod context;
mod manager;
pub mod names;
pub mod relay;
pub mod room;
pub mod tally;
pub mod view;

use std::collections::HashMap;

use serde::{Deserialize, Serialize};
use time::OffsetDateTime;
use tokio::sync::{mpsc, oneshot};
use uuid::Uuid;

use crate::{
    error::{AppError, BanchoError},
    osu_api::matches::MatchGame,
    AppState,
};

use self::{relay::SessionLink, room::SlotTeam, view::LiveRoom};

// How many rooms a bot follows at once: Bancho counts the rooms an account was made a
// referee of against how many it can have.
pub const ROOM_LIMIT: usize = 4;

// What a referee page sends to the match's latest room
// (POST /api/matches/:id/room/command), from the referee's own connection.
#[derive(Debug, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum RoomCommand {
    // Joins the room's channel; when Bancho won't let them in, the room's bot makes them
    // one of its referees first (a referee taking over a room someone else made).
    Enter,
    // The bot tries the room's channel again (once it was added as a referee).
    Rejoin,
    // Team mode, score mode, size and lock again, then invites everyone.
    SetUp,
    // !mp settings: reads the room anew.
    Settings,
    Invite {
        osu_id: i64,
    },
    InviteAll,
    // Moves whoever is in `slot` to slot `to` and onto `team` (either left out to keep it).
    Move {
        slot: i32,
        to: Option<i32>,
        team: Option<SlotTeam>,
    },
    // Puts every bracket player in their slot and their team's colour.
    PlaceAll,
    Kick {
        slot: i32,
    },
    // Kicks everyone who isn't a player of the match, a host, a referee or a streamer.
    KickOutsiders,
    Lock {
        locked: bool,
    },
    Timer {
        seconds: u32,
    },
    AbortTimer,
    Start {
        seconds: u32,
    },
    Abort,
    Close,
    // Sets a pool map and its mods.
    Map {
        map_id: Uuid,
    },
    // Tells the room the score and whose pick is next.
    AnnounceScore,
    // Makes a referee or streamer one of the room's referees, or takes it back. The room's
    // own bot can be added too (it then joins), but never another bot.
    AddRef {
        username: String,
    },
    RemoveRef {
        username: String,
    },
}

// A bot as the bots page shows it, beside its account.
#[derive(Debug, Clone, Serialize)]
pub struct BotStatus {
    pub id: Uuid,
    pub state: BotState,
    // Why it's offline, when it isn't by choice.
    pub error: Option<String>,
    #[serde(with = "time::serde::rfc3339::option")]
    pub online_since: Option<OffsetDateTime>,
    // The rooms that count against its limit: the ones it follows, and the ones its account
    // is a referee of otherwise.
    pub rooms: Vec<BotRoom>,
    // Lines waiting to go out, and sent in the last window.
    pub queued: usize,
    pub recent: usize,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum BotState {
    Online,
    Connecting,
    // Turned off on the bots page.
    Off,
    // Bancho refused its IRC password.
    LoginFailed,
}

#[derive(Debug, Clone, Serialize)]
pub struct BotRoom {
    pub mp_id: i64,
    pub match_id: Uuid,
    // "W3", "Lobi B"; None for a match that's over.
    pub label: Option<String>,
    // The bot follows it; otherwise its account is only one of the room's referees (its
    // owner, connected with it, made the room or was let in), which Bancho counts too.
    pub follows: bool,
    pub access: view::RoomAccess,
}

// The pace the bots keep, for the bots page.
#[derive(Debug, Clone, Copy, Serialize)]
pub struct BotLimits {
    pub rooms: usize,
    pub lines: usize,
    pub window_secs: u64,
}

pub const LIMITS: BotLimits = BotLimits {
    rooms: ROOM_LIMIT,
    lines: connection::bot::SEND_LIMIT,
    window_secs: connection::bot::SEND_WINDOW.as_secs(),
};

enum Request {
    View {
        match_id: Uuid,
        reply: oneshot::Sender<Option<LiveRoom>>,
    },
    CreateRoom {
        match_id: Uuid,
        session: SessionLink,
        reply: oneshot::Sender<Result<i64, AppError>>,
    },
    AssignBot {
        reply: oneshot::Sender<Option<Uuid>>,
    },
    Command {
        match_id: Uuid,
        command: RoomCommand,
        session: Option<SessionLink>,
        reply: oneshot::Sender<Result<(), AppError>>,
    },
    SaveScore {
        match_id: Uuid,
        reply: oneshot::Sender<Result<(), AppError>>,
    },
    OsuGames {
        match_id: Uuid,
        at: OffsetDateTime,
        games: HashMap<i64, Vec<MatchGame>>,
        // The referee asked for it: saved even if it's the first reading.
        force: bool,
    },
    // Reading osu!'s record of the match's rooms failed: it's tried again.
    OsuFailed {
        match_id: Uuid,
    },
    BotsChanged,
    Resync,
    Status {
        reply: oneshot::Sender<Vec<BotStatus>>,
    },
    // BanchoBot answered a referee's connection in private (`!mp make`'s reply).
    SessionBancho {
        session: u32,
        text: String,
    },
    // A referee's connection saw BanchoBot add someone as a referee of a room.
    SessionAdded {
        mp_id: i64,
        name: String,
    },
    // Bancho wouldn't let a referee's connection into a room's channel.
    SessionRefused {
        session: u32,
        mp_id: i64,
    },
    SessionEnded {
        session: u32,
    },
}

// The handle every handler holds. Cheap to clone.
#[derive(Clone)]
pub struct Bancho {
    tx: mpsc::UnboundedSender<Request>,
}

const GONE: BanchoError = BanchoError::Restarting;

impl Bancho {
    // The handle, and what `spawn` starts the manager with.
    pub fn new() -> (Self, BanchoInbox) {
        let (tx, rx) = mpsc::unbounded_channel();
        (Bancho { tx }, BanchoInbox(rx))
    }

    fn send(&self, request: Request) {
        let _ = self.tx.send(request);
    }

    async fn ask<T>(&self, request: impl FnOnce(oneshot::Sender<T>) -> Request) -> Option<T> {
        let (reply, rx) = oneshot::channel();
        self.send(request(reply));
        rx.await.ok()
    }

    // The match's room as the bots follow it; None for a match they don't (it has no room,
    // or it's over).
    pub async fn view(&self, match_id: Uuid) -> Option<LiveRoom> {
        self.ask(|reply| Request::View { match_id, reply })
            .await
            .flatten()
    }

    // Has the referee's connection make a room for the match, adds the least busy bot
    // with room for it as one of its referees and puts the room on the match; once the
    // bot is in, the connection sets the room up. Returns its id.
    pub async fn create_room(&self, match_id: Uuid, session: SessionLink) -> Result<i64, AppError> {
        self.ask(|reply| Request::CreateRoom {
            match_id,
            session,
            reply,
        })
        .await
        .unwrap_or(Err(GONE.into()))
    }

    // The bot a room made elsewhere is handed to: the least busy one with room for it.
    pub async fn assign_bot(&self) -> Option<Uuid> {
        self.ask(|reply| Request::AssignBot { reply })
            .await
            .flatten()
    }

    // A command to the match's latest room, from the referee's connection (None: they
    // have none).
    pub async fn command(
        &self,
        match_id: Uuid,
        command: RoomCommand,
        session: Option<SessionLink>,
    ) -> Result<(), AppError> {
        self.ask(|reply| Request::Command {
            match_id,
            command,
            session,
            reply,
        })
        .await
        .unwrap_or(Err(GONE.into()))
    }

    // Saves the score as the bots count it, now; returns once it's saved.
    pub async fn save_score(&self, match_id: Uuid) -> Result<(), AppError> {
        self.ask(|reply| Request::SaveScore { match_id, reply })
            .await
            .unwrap_or(Err(GONE.into()))
    }

    // osu!'s record of the match's rooms, read as of `at`: it takes the place of the
    // chat's maps.
    pub fn osu_games(
        &self,
        match_id: Uuid,
        at: OffsetDateTime,
        games: HashMap<i64, Vec<MatchGame>>,
    ) {
        self.send(Request::OsuGames {
            match_id,
            at,
            games,
            force: true,
        });
    }

    // A bot account was added, changed, switched or deleted.
    pub fn bots_changed(&self) {
        self.send(Request::BotsChanged);
    }

    // Reads every running match again (the staff changed, say).
    pub fn resync(&self) {
        self.send(Request::Resync);
    }

    pub async fn status(&self) -> Vec<BotStatus> {
        self.ask(|reply| Request::Status { reply })
            .await
            .unwrap_or_default()
    }

    pub(crate) fn session_bancho(&self, session: u32, text: String) {
        self.send(Request::SessionBancho { session, text });
    }

    pub(crate) fn session_added(&self, mp_id: i64, name: String) {
        self.send(Request::SessionAdded { mp_id, name });
    }

    pub(crate) fn session_refused(&self, session: u32, mp_id: i64) {
        self.send(Request::SessionRefused { session, mp_id });
    }

    pub(crate) fn session_ended(&self, session: u32) {
        self.send(Request::SessionEnded { session });
    }
}

pub use manager::{backfill_lobbies, read_osu_games, static_view, OsuRecords};

pub struct BanchoInbox(mpsc::UnboundedReceiver<Request>);

// Starts the manager and the active bots.
pub fn spawn(state: &AppState, inbox: BanchoInbox) {
    let state = state.clone();
    let inbox = crate::supervise::shared(inbox.0);
    crate::supervise::spawn("bancho manager", move || {
        manager::run(state.clone(), inbox.clone())
    });
}
