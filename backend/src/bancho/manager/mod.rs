//! The one task that follows every room. It owns the bots' connections, every room's
//! state and every running match, and takes everything in order: what the bots hear,
//! what the referees' connections tell it, what the pages ask, and the site's changes
//! (over the live hub). So there is no race for who follows a room or saves a score: it
//! does, once.

mod bots;
mod events;
mod making;
mod offline;
mod requests;
mod runs;
mod saving;
mod tick;

pub use offline::{backfill_lobbies, read_osu_games, static_view, OsuRecords};

use std::collections::{HashMap, HashSet};

use time::{Duration as TimeDuration, OffsetDateTime};
use tokio::{
    sync::{broadcast, mpsc, oneshot},
    time::{interval, Duration, Instant, MissedTickBehavior},
};
use uuid::Uuid;

use super::{
    connection::{
        bot::{BotConn, BotEvent},
        irc::BANCHO_BOT,
    },
    context::MatchContext,
    relay::SessionLink,
    room::RoomState,
    Request,
};
use crate::{
    db::{self, bancho::BotLogin, stats::QualifierMapRow, user::StaffMember},
    error::AppError,
    live::Change,
    osu_api::matches::MatchGame,
    supervise::SharedReceiver,
    AppState,
};

use self::saving::{spawn_chat_writer, spawn_saver};

// How often timers are checked and changed rooms pushed to the pages.
const TICK: Duration = Duration::from_millis(200);
// Every running match is read again this often, in case a change didn't say so.
const RESYNC_EVERY: Duration = Duration::from_secs(60);
// osu!'s record of a room is read this long after BanchoBot says its map finished, and
// again after each of OSU_RETRY while it's short of the maps the chat saw finish (osu!
// can take a moment to record a game) or the read failed; then it's left until the next
// map, or a referee's "Maç linkinden eşitle".
const OSU_READ_DELAY: Duration = Duration::from_secs(3);
const OSU_RETRY: [Duration; 5] = [
    Duration::from_secs(3),
    Duration::from_secs(5),
    Duration::from_secs(10),
    Duration::from_secs(20),
    Duration::from_secs(30),
];
// How long BanchoBot gets to answer a referee's !mp make.
const MAKE_TIMEOUT: Duration = Duration::from_secs(20);
// How long a referee asking into a room's channel waits for Bancho's refusal, and then
// for the bot to add them.
const ENTER_TIMEOUT: Duration = Duration::from_secs(60);
// A concluded match's room is left by its bot this long after, so the last lines (a
// result, a "gg") are still logged and a conclusion clicked by mistake can be undone; it
// then stops counting against the bot. Closing the room is the referee's.
const LEAVE_AFTER_CONCLUDED: TimeDuration = TimeDuration::seconds(30);
// A room replaced by a newer one is left this long after, while players move over.
const LEAVE_AFTER_REPLACED: TimeDuration = TimeDuration::minutes(15);

struct Bot {
    login: BotLogin,
    conn: Option<(u64, BotConn)>,
    online: bool,
    online_since: Option<OffsetDateTime>,
    error: Option<String>,
    // The password Bancho refused; it's only tried again once it changes or the bot is
    // switched off and on.
    refused_password: Option<String>,
}

// A room a referee's connection is making: its !mp make waits for BanchoBot's answer.
struct Making {
    match_id: Uuid,
    // The bot that will follow it.
    bot: Uuid,
    session: SessionLink,
    reply: oneshot::Sender<Result<i64, AppError>>,
    deadline: Instant,
}

struct Room {
    mp_id: i64,
    match_id: Uuid,
    bot: Option<Uuid>,
    // The bot made it (rooms from before the referees made them).
    bot_made: bool,
    added_at: OffsetDateTime,
    closed: bool,
    // The bot is in its channel.
    joined: bool,
    // Bancho wouldn't let the bot in: it hasn't been added as a referee yet.
    refused: bool,
    state: RoomState,
    // When the bot leaves it.
    leave_at: Option<OffsetDateTime>,
    // The referee's connection that made it: it sets the room up once the bot is in.
    setup_by: Option<SessionLink>,
    // The account that made it, as it logged in (`match_rooms.maker`): a referee of the
    // room without being listed in `state.refs`. None for a room made elsewhere.
    maker: Option<String>,
}

struct Run {
    ctx: MatchContext,
    // osu!'s record of the rooms as last read, by room: the only source of finished maps
    // and their scores. None until the first read, and nothing is counted or saved till
    // then.
    osu: Option<(OffsetDateTime, HashMap<i64, Vec<MatchGame>>)>,
    // When osu!'s record is read next (the run starting, or OSU_READ_DELAY after BanchoBot
    // said a map finished), whether a read is out, and how many came back short of the
    // maps the chat saw finish (or failed) in a row.
    osu_read_at: Option<Instant>,
    osu_reading: bool,
    osu_tries: usize,
    // The score last counted, None until the first reading.
    last_key: Option<String>,
    force_save: bool,
    dirty: bool,
}

// A referee's connection asking into a room's channel: it tried to JOIN, and once Bancho
// refuses, the room's bot adds it as a referee and it tries again.
struct Entering {
    session: SessionLink,
    // The bot was asked to add them.
    added: bool,
    until: Instant,
}

struct Manager {
    app: AppState,
    inbox: mpsc::UnboundedSender<Request>,
    events: mpsc::UnboundedSender<BotEvent>,
    bots: HashMap<Uuid, Bot>,
    conns: HashMap<u64, Uuid>,
    next_conn: u64,
    rooms: HashMap<i64, Room>,
    runs: HashMap<Uuid, Run>,
    staff: Vec<StaffMember>,
    staff_loaded: bool,
    // Changes to read again on the next tick.
    pending: HashSet<Uuid>,
    pending_all: bool,
    status_changed: bool,
    chat: mpsc::UnboundedSender<ChatWrite>,
    saver: mpsc::UnboundedSender<SaveJob>,
    // Rooms being made, by the referee's connection: one at a time each, since
    // BanchoBot's answer doesn't say which request it's for.
    making: HashMap<u32, Making>,
    // Referees' connections asking into a room's channel, by room and normalize_name.
    entering: HashMap<(i64, String), Entering>,
}

struct ChatWrite {
    mp_id: i64,
    from: String,
    text: String,
    action: bool,
    bot: Uuid,
    at: OffsetDateTime,
}

struct SaveJob {
    match_id: Uuid,
    save: Save,
    reply: Option<oneshot::Sender<Result<(), AppError>>>,
}

enum Save {
    // A bracket match's score and the maps it was counted from.
    Score {
        team1: i32,
        team2: i32,
        maps: Vec<db::bracket::MapResultRow>,
    },
    // A qualifier lobby's finished pool maps.
    Lobby(Vec<QualifierMapRow>),
}

// Supervised (crate::supervise): after a panic a new manager takes over the same inbox
// and rebuilds the rooms from their saved chat, as at startup.
pub(super) async fn run(app: AppState, inbox: SharedReceiver<Request>) {
    let mut inbox = inbox.lock().await;
    let (events_tx, mut events) = mpsc::unbounded_channel();
    let mut changes = app.live.changes();
    let mut manager = Manager {
        inbox: app.bancho.tx.clone(),
        events: events_tx,
        bots: HashMap::new(),
        conns: HashMap::new(),
        next_conn: 1,
        rooms: HashMap::new(),
        runs: HashMap::new(),
        staff: Vec::new(),
        staff_loaded: false,
        pending: HashSet::new(),
        pending_all: false,
        status_changed: false,
        chat: spawn_chat_writer(app.clone()),
        saver: spawn_saver(app.clone()),
        making: HashMap::new(),
        entering: HashMap::new(),
        app,
    };
    manager.reload_bots().await;
    manager.resync().await;
    let app = manager.app.clone();
    tokio::spawn(async move {
        if let Err(err) = backfill_lobbies(&app).await {
            tracing::error!(error = ?err, "could not save the concluded lobbies' results");
        }
    });

    let mut tick = interval(TICK);
    tick.set_missed_tick_behavior(MissedTickBehavior::Delay);
    let mut resync = interval(RESYNC_EVERY);
    resync.tick().await;
    loop {
        tokio::select! {
            Some(request) = inbox.recv() => manager.request(request).await,
            Some(event) = events.recv() => manager.event(event).await,
            change = changes.recv() => match change {
                Ok(Change::Match(id)) => { manager.pending.insert(id); }
                Ok(Change::All) | Err(broadcast::error::RecvError::Lagged(_)) => manager.pending_all = true,
                Err(broadcast::error::RecvError::Closed) => {}
            },
            _ = tick.tick() => manager.tick().await,
            _ = resync.tick() => manager.pending_all = true,
        }
    }
}

fn is_bancho_bot(name: &str) -> bool {
    name.eq_ignore_ascii_case(BANCHO_BOT)
}

fn run_dirty(runs: &mut HashMap<Uuid, Run>, id: Uuid) {
    if let Some(run) = runs.get_mut(&id) {
        run.dirty = true;
    }
}
