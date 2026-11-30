//! Each referee's own connection to Bancho's IRC server, beside the site's bots and
//! behind the relay socket in handlers/irc.rs: browsers can't open raw TCP connections,
//! so the page talks JSON over a WebSocket and this module holds the IRC connection for
//! it. Each user has at most one Bancho connection (a Session), shared by all of their
//! tabs: a referee running two matches side by side is still one account to Bancho,
//! sending at one account's pace. It logs in with the referee's own IRC credentials,
//! which live only in memory until they're sent. It answers PINGs and paces outgoing
//! lines.
//!
//! The referees run the rooms through it: the room manager (manager/) has it send
//! `!mp make` and every command the referee page gives, and the referee talks in the
//! room from it. The site's bots only follow the rooms: one is added as a referee of
//! each room once it's made, logs it and reads it, and adds another referee when
//! Bancho won't let one into the room's channel. Room lines aren't passed on to the
//! tabs (they have the bot's log); private messages are. What BanchoBot tells the
//! connection that the manager needs (a room made, a referee added, a channel refused)
//! goes to the manager too.

use std::{
    collections::{BTreeSet, HashMap, VecDeque},
    sync::{Arc, Mutex},
    time::{Duration, SystemTime, UNIX_EPOCH},
};

use serde::Serialize;
use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader},
    net::tcp::OwnedWriteHalf,
    sync::{broadcast, mpsc},
    time::{sleep_until, Instant},
};
use uuid::Uuid;

use super::{
    connection::irc::{
        connect, parse, privmsg_text, room_id, valid_name, Line, BANCHO_BOT, LINE_MAX,
        LOGIN_TIMEOUT,
    },
    Bancho,
};
use crate::AppState;

// Bancho mutes accounts that send too fast, so at most SEND_LIMIT lines go out in any
// SEND_WINDOW. The rest wait their turn in order.
const SEND_LIMIT: usize = 8;
const SEND_WINDOW: Duration = Duration::from_secs(5);
// Every referee's connection comes from this server's address, so one person mistyping
// their IRC password over and over could get it throttled by Bancho for everyone. After
// FAILED_LOGIN_LIMIT failed logins a user waits LOGIN_COOLDOWN from the last one.
const FAILED_LOGIN_LIMIT: u32 = 3;
const LOGIN_COOLDOWN: Duration = Duration::from_secs(5 * 60);
// How long a session outlives its last tab, so a reload or a page reopened soon after
// finds it still connected (`resume`) rather than having to log in again.
const TAB_GRACE: Duration = Duration::from_secs(2 * 60);
// Messages a tab can fall behind by before it's dropped.
const TAB_BUFFER: usize = 1024;
// Private messages a session keeps for tabs that join later. Only in memory, for as
// long as the session lasts; unlike room chat they're never saved.
const PRIVATE_HISTORY: usize = 500;

// What the page receives.
#[derive(Debug, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ServerMsg {
    // Bancho accepted the login. `session` tells connections apart, for `seq`.
    Connected {
        nick: String,
        session: u32,
    },
    // Bancho rejected the username or IRC password.
    LoginFailed,
    // Too many failed logins; the user may try again in `retry_after` seconds.
    LoginBlocked {
        retry_after: u64,
    },
    // `Resume` found no connection to join.
    NoSession,
    // A private message, including the ones we send (IRC doesn't echo those back).
    Message {
        from: String,
        target: String,
        text: String,
        action: bool,
        // Its number in the session, counting from 1.
        #[serde(skip_serializing_if = "Option::is_none")]
        seq: Option<u64>,
    },
    // A private message from before this tab joined; `at` is in unix ms. A tab that
    // rejoins the same session skips the ones it already has by `seq`.
    PastMessage {
        from: String,
        target: String,
        text: String,
        action: bool,
        at: i64,
        seq: u64,
    },
    Joined {
        channel: String,
    },
    Parted {
        channel: String,
    },
    // A tab closed this private conversation; a new message opens it again.
    ConversationClosed {
        name: String,
    },
    // A command Bancho refused, e.g. joining a channel that doesn't exist.
    Error {
        message: String,
    },
    // The IRC connection is gone; the socket closes after this.
    Closed {
        reason: CloseReason,
    },
}

// Why a tab's relay socket closed, as the page is told it (snake_case); the referee page
// shows each in Turkish (`CLOSE_REASON_TEXT` in irc/IrcContext.tsx).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum CloseReason {
    // A tab asked to resume, and the user has no connection.
    NoSession,
    // The login it sent can't be an osu! account's.
    InvalidLogin,
    TooManyFailedLogins,
    // A tab's first message has to be a login or a resume.
    LoginExpected,
    // Their roles changed, or their session ended.
    NoLongerReferee,
    // The tab couldn't keep up with its events.
    FellBehind,
    BanchoUnreachable,
    // Bancho didn't answer the login in time.
    LoginTimedOut,
    // Bancho refused the login.
    LoginFailed,
    BanchoClosed,
    InvalidLine,
    // No tab came back within TAB_GRACE of the last one closing.
    EveryTabClosed,
    QuitInAnotherTab,
}

pub enum Outgoing {
    Privmsg { target: String, text: String },
    Raw(String),
}

// What tabs ask of the session.
pub enum Command {
    Send(Outgoing),
    Close(String),
    Quit,
}

// A session as the room manager holds it: it sends the referee's commands to their
// rooms, and joins a room's channel for them.
#[derive(Clone)]
pub struct SessionLink(Arc<Session>);

// What the room manager asks of a session.
pub enum SessionRequest {
    Join(String),
    // A line to a room's channel or to BanchoBot, in the order asked, at the session's
    // pace.
    Say { target: String, text: String },
}

impl SessionLink {
    pub fn id(&self) -> u32 {
        self.0.id
    }

    // As it logged in to Bancho.
    pub fn nick(&self) -> &str {
        &self.0.nick
    }

    pub(super) fn send(&self, request: SessionRequest) {
        let _ = self.0.requests.send(request);
    }

    pub(super) fn say(&self, target: String, text: String) {
        self.send(SessionRequest::Say { target, text });
    }

    // Whether the connection is in the channel (Bancho has confirmed the JOIN).
    pub(super) fn in_channel(&self, channel: &str) -> bool {
        let state = self.0.state.lock().unwrap();
        state
            .channels
            .iter()
            .any(|c| c.eq_ignore_ascii_case(channel))
    }
}

// A user's Bancho connection, shared by their tabs.
pub struct Session {
    id: u32,
    nick: String,
    // Only tabs hold strong senders (each also for TAB_GRACE after it goes), so the
    // session ends TAB_GRACE after the last tab went away.
    commands: mpsc::WeakUnboundedSender<Command>,
    // What the room manager asks of it (joining a room's channel, sending its commands).
    requests: mpsc::UnboundedSender<SessionRequest>,
    state: Mutex<SessionState>,
}

struct SessionState {
    events: broadcast::Sender<Arc<String>>,
    // What a tab that joins later needs to catch up.
    registered: bool,
    channels: BTreeSet<String>,
    // Oldest first, at most PRIVATE_HISTORY.
    private: VecDeque<PrivateLine>,
    private_count: u64,
}

struct PrivateLine {
    from: String,
    target: String,
    text: String,
    action: bool,
    at: i64,
    seq: u64,
}

fn unix_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as i64)
}

// A tab's handle on its session.
pub struct Attached {
    pub session: Arc<Session>,
    pub commands: mpsc::UnboundedSender<Command>,
    pub events: broadcast::Receiver<Arc<String>>,
    // Sent before anything from `events`.
    pub backlog: Vec<ServerMsg>,
}

impl Drop for Attached {
    // The tab is gone (closed, reloaded, its socket dropped): its hold on the session lasts
    // TAB_GRACE longer, so a tab that comes back within it resumes the same connection.
    fn drop(&mut self) {
        let Ok(runtime) = tokio::runtime::Handle::try_current() else {
            return;
        };
        let hold = self.commands.clone();
        runtime.spawn(async move {
            tokio::time::sleep(TAB_GRACE).await;
            drop(hold);
        });
    }
}

impl Session {
    fn attach(self: &Arc<Self>) -> Option<Attached> {
        let commands = self.commands.upgrade()?;
        let state = self.state.lock().unwrap();
        let mut backlog = Vec::new();
        if state.registered {
            backlog.push(ServerMsg::Connected {
                nick: self.nick.clone(),
                session: self.id,
            });
            backlog.extend(state.channels.iter().map(|channel| ServerMsg::Joined {
                channel: channel.clone(),
            }));
            backlog.extend(state.private.iter().map(|l| ServerMsg::PastMessage {
                from: l.from.clone(),
                target: l.target.clone(),
                text: l.text.clone(),
                action: l.action,
                at: l.at,
                seq: l.seq,
            }));
        }
        Some(Attached {
            session: self.clone(),
            commands,
            events: state.events.subscribe(),
            backlog,
        })
    }

    // Forgets a private conversation (by the other person's nick) and tells every tab.
    fn close_conversation(&self, name: &str) {
        let mut state = self.state.lock().unwrap();
        let nick = &self.nick;
        state.private.retain(|l| {
            let other = if l.from.eq_ignore_ascii_case(nick) {
                &l.target
            } else {
                &l.from
            };
            !other.eq_ignore_ascii_case(name)
        });
        let msg = ServerMsg::ConversationClosed {
            name: name.to_string(),
        };
        if let Ok(json) = serde_json::to_string(&msg) {
            let _ = state.events.send(Arc::new(json));
        }
    }

    // Sends a message to every tab. Under the same lock as `attach`, so a tab joining
    // meanwhile gets each change either in its backlog or as an event.
    fn emit(&self, msg: &ServerMsg) {
        let mut state = self.state.lock().unwrap();
        match msg {
            ServerMsg::Connected { .. } => state.registered = true,
            ServerMsg::Joined { channel } => {
                state.channels.insert(channel.clone());
            }
            ServerMsg::Parted { channel } => {
                state.channels.remove(channel);
            }
            ServerMsg::Message {
                from,
                target,
                text,
                action,
                ..
            } if !target.starts_with('#') => {
                state.private_count += 1;
                let seq = state.private_count;
                if state.private.len() == PRIVATE_HISTORY {
                    state.private.pop_front();
                }
                state.private.push_back(PrivateLine {
                    from: from.clone(),
                    target: target.clone(),
                    text: text.clone(),
                    action: *action,
                    at: unix_ms(),
                    seq,
                });
                let numbered = ServerMsg::Message {
                    from: from.clone(),
                    target: target.clone(),
                    text: text.clone(),
                    action: *action,
                    seq: Some(seq),
                };
                if let Ok(json) = serde_json::to_string(&numbered) {
                    let _ = state.events.send(Arc::new(json));
                }
                return;
            }
            _ => {}
        }
        if let Ok(json) = serde_json::to_string(msg) {
            let _ = state.events.send(Arc::new(json));
        }
    }
}

// Each user's session and recent failed logins.
#[derive(Clone, Default)]
pub struct IrcUsers(Arc<Mutex<IrcUsersInner>>);

#[derive(Default)]
struct IrcUsersInner {
    sessions: HashMap<Uuid, Arc<Session>>,
    failures: HashMap<Uuid, FailedLogins>,
}

struct FailedLogins {
    count: u32,
    last: Instant,
}

impl IrcUsersInner {
    // Counts a login attempt as failed until Bancho accepts it, so attempts made in
    // parallel can't get past the limit. Err holds how long the user has to wait.
    fn begin_login(&mut self, user_id: Uuid) -> Result<(), Duration> {
        let now = Instant::now();
        self.failures
            .retain(|_, f| now.duration_since(f.last) < LOGIN_COOLDOWN);
        let failures = self.failures.entry(user_id).or_insert(FailedLogins {
            count: 0,
            last: now,
        });
        if failures.count >= FAILED_LOGIN_LIMIT {
            return Err(LOGIN_COOLDOWN - now.duration_since(failures.last));
        }
        failures.count += 1;
        failures.last = now;
        Ok(())
    }
}

impl IrcUsers {
    pub fn attach(&self, user_id: Uuid) -> Option<Attached> {
        self.0.lock().unwrap().sessions.get(&user_id)?.attach()
    }

    // The user's connection, once Bancho has taken its login.
    pub fn link(&self, user_id: Uuid) -> Option<SessionLink> {
        let inner = self.0.lock().unwrap();
        let session = inner.sessions.get(&user_id)?;
        let registered = session.state.lock().unwrap().registered;
        registered.then(|| SessionLink(session.clone()))
    }

    // Joins the user's session, or starts one with these credentials. A tab that logs
    // in while another one is connected just joins it, whatever it typed.
    pub fn login(
        &self,
        state: &AppState,
        user_id: Uuid,
        nick: String,
        password: String,
    ) -> Result<Attached, Duration> {
        let mut inner = self.0.lock().unwrap();
        if let Some(attached) = inner.sessions.get(&user_id).and_then(|s| s.attach()) {
            return Ok(attached);
        }
        inner.begin_login(user_id)?;

        let (commands, rx) = mpsc::unbounded_channel();
        let (requests, requests_rx) = mpsc::unbounded_channel();
        let (events, _) = broadcast::channel(TAB_BUFFER);
        let session = Arc::new(Session {
            id: rand::random(),
            nick,
            commands: commands.downgrade(),
            requests,
            state: Mutex::new(SessionState {
                events,
                registered: false,
                channels: BTreeSet::new(),
                private: VecDeque::new(),
                private_count: 0,
            }),
        });
        let attached = session.attach().expect("the sender is alive");
        drop(commands);
        inner.sessions.insert(user_id, session.clone());

        let addr = state.config.bancho_irc_addr.clone();
        tokio::spawn(run_session(
            self.clone(),
            state.bancho.clone(),
            user_id,
            session,
            password,
            addr,
            rx,
            requests_rx,
        ));
        Ok(attached)
    }

    // The credentials never reached Bancho, so the attempt doesn't count.
    fn refund_login(&self, user_id: Uuid) {
        let mut inner = self.0.lock().unwrap();
        if let Some(failures) = inner.failures.get_mut(&user_id) {
            failures.count = failures.count.saturating_sub(1);
        }
    }

    fn logged_in(&self, user_id: Uuid) {
        self.0.lock().unwrap().failures.remove(&user_id);
    }

    fn end(&self, user_id: Uuid, session: &Arc<Session>) {
        let mut inner = self.0.lock().unwrap();
        if inner
            .sessions
            .get(&user_id)
            .is_some_and(|s| Arc::ptr_eq(s, session))
        {
            inner.sessions.remove(&user_id);
        }
    }
}

#[allow(clippy::too_many_arguments)]
async fn run_session(
    users: IrcUsers,
    rooms: Bancho,
    user_id: Uuid,
    session: Arc<Session>,
    password: String,
    addr: String,
    mut commands: mpsc::UnboundedReceiver<Command>,
    mut requests: mpsc::UnboundedReceiver<SessionRequest>,
) {
    let reason = bancho(
        &users,
        &rooms,
        user_id,
        &session,
        password,
        &addr,
        &mut commands,
        &mut requests,
    )
    .await;
    // No tab can join from here on; the ones still here get the reason and are closed.
    users.end(user_id, &session);
    rooms.session_ended(session.id);
    session.emit(&ServerMsg::Closed { reason });
}

#[allow(clippy::too_many_arguments)]
async fn bancho(
    users: &IrcUsers,
    rooms: &Bancho,
    user_id: Uuid,
    session: &Session,
    password: String,
    addr: &str,
    commands: &mut mpsc::UnboundedReceiver<Command>,
    requests: &mut mpsc::UnboundedReceiver<SessionRequest>,
) -> CloseReason {
    let connected = connect(addr, &session.nick, &password).await;
    drop(password);
    let Ok((mut reader, mut writer)) = connected else {
        users.refund_login(user_id);
        return CloseReason::BanchoUnreachable;
    };

    let reason = run(
        users,
        rooms,
        user_id,
        session,
        &mut reader,
        &mut writer,
        commands,
        requests,
    )
    .await;
    let _ = writer.write_all(b"QUIT\r\n").await;
    reason
}

// Relays until Bancho goes away or the tabs are done with it, returning why.
#[allow(clippy::too_many_arguments)]
async fn run(
    users: &IrcUsers,
    rooms: &Bancho,
    user_id: Uuid,
    session: &Session,
    reader: &mut BufReader<tokio::net::tcp::OwnedReadHalf>,
    writer: &mut OwnedWriteHalf,
    commands: &mut mpsc::UnboundedReceiver<Command>,
    requests: &mut mpsc::UnboundedReceiver<SessionRequest>,
) -> CloseReason {
    let nick = session.nick.as_str();
    let login_deadline = Instant::now() + LOGIN_TIMEOUT;
    let mut registered = false;
    let mut queue: VecDeque<Outgoing> = VecDeque::new();
    let mut sent: VecDeque<Instant> = VecDeque::new();
    // read_until keeps a partly read line in `buf` when another branch wins the
    // select, so the next call picks up where it left off.
    let mut buf = Vec::new();

    loop {
        let now = Instant::now();
        while sent
            .front()
            .is_some_and(|&t| now.duration_since(t) >= SEND_WINDOW)
        {
            sent.pop_front();
        }
        let next_send = if sent.len() < SEND_LIMIT {
            now
        } else {
            sent[0] + SEND_WINDOW
        };

        tokio::select! {
            read = reader.read_until(b'\n', &mut buf) => {
                match read {
                    // A bad login gets a MOTD saying so, then Bancho hangs up.
                    Ok(0) | Err(_) if !registered => {
                        session.emit(&ServerMsg::LoginFailed);
                        return CloseReason::LoginFailed;
                    }
                    Ok(0) | Err(_) => return CloseReason::BanchoClosed,
                    Ok(_) if !buf.ends_with(b"\n") => {
                        if buf.len() > LINE_MAX {
                            return CloseReason::InvalidLine;
                        }
                        continue;
                    }
                    Ok(_) => {}
                }
                let line = String::from_utf8_lossy(&buf).trim_end_matches(['\r', '\n']).to_string();
                buf.clear();
                let Some(line) = parse(&line) else { continue };
                match line.command {
                    "PING" => {
                        let token = line.params.first().copied().unwrap_or_default();
                        if writer.write_all(format!("PONG :{token}\r\n").as_bytes()).await.is_err() {
                            return CloseReason::BanchoClosed;
                        }
                    }
                    "001" => {
                        registered = true;
                        users.logged_in(user_id);
                        session.emit(&ServerMsg::Connected { nick: nick.to_string(), session: session.id });
                    }
                    "464" => {
                        session.emit(&ServerMsg::LoginFailed);
                        return CloseReason::LoginFailed;
                    }
                    "ERROR" => return CloseReason::BanchoClosed,
                    _ => {
                        tell_manager(rooms, session.id, &line);
                        if let Some(msg) = to_server_msg(&line, nick) {
                            session.emit(&msg);
                        }
                    }
                }
            }
            command = commands.recv() => match command {
                None => return CloseReason::EveryTabClosed,
                Some(Command::Quit) => return CloseReason::QuitInAnotherTab,
                Some(Command::Close(name)) => session.close_conversation(&name),
                // Bancho ignores everything before the login goes through.
                Some(Command::Send(out)) if registered => queue.push_back(out),
                Some(Command::Send(_)) => {}
            },
            Some(request) = requests.recv() => match request {
                SessionRequest::Join(channel) if registered && valid_name(&channel) => {
                    queue.push_back(Outgoing::Raw(format!("JOIN {channel}")));
                }
                SessionRequest::Say { target, text } if registered && valid_name(&target) => {
                    queue.push_back(Outgoing::Privmsg { target, text });
                }
                _ => {}
            },
            _ = sleep_until(next_send), if !queue.is_empty() => {
                let Some(out) = queue.pop_front() else { continue };
                sent.push_back(Instant::now());
                let line = match &out {
                    Outgoing::Privmsg { target, text } => format!("PRIVMSG {target} :{text}\r\n"),
                    Outgoing::Raw(raw) => format!("{raw}\r\n"),
                };
                if writer.write_all(line.as_bytes()).await.is_err() {
                    return CloseReason::BanchoClosed;
                }
                // The room's bot logs what's said in rooms; private messages are echoed here.
                if let Outgoing::Privmsg { target, text } = out {
                    if !target.starts_with('#') {
                        session.emit(&ServerMsg::Message { from: nick.to_string(), target, text, action: false, seq: None });
                    }
                }
            }
            _ = sleep_until(login_deadline), if !registered => return CloseReason::LoginTimedOut,
        }
    }
}

// What the room manager hears from the connection: BanchoBot's private answers (to
// `!mp make`), BanchoBot adding a referee in a room's channel, and Bancho refusing a
// room's channel.
fn tell_manager(rooms: &Bancho, session: u32, line: &Line) {
    let from_bancho = line
        .nick
        .is_some_and(|n| n.eq_ignore_ascii_case(BANCHO_BOT));
    match (line.command, line.params.as_slice()) {
        ("PRIVMSG", [target, text]) if from_bancho => match room_id(target) {
            Some(mp_id) => {
                let added = text
                    .strip_prefix("Added ")
                    .and_then(|t| t.strip_suffix(" to the match referees"));
                if let Some(name) = added {
                    rooms.session_added(mp_id, name.to_string());
                }
            }
            None if !target.starts_with('#') => {
                rooms.session_bancho(session, privmsg_text(text).0.to_string());
            }
            None => {}
        },
        ("403", [_, channel, ..]) => {
            if let Some(mp_id) = room_id(channel) {
                rooms.session_refused(session, mp_id);
            }
        }
        _ => {}
    }
}

// The lines the page cares about: private messages, our own joins and parts, and
// refusals. Room lines are the bots' to log, and Bancho also sends a lot of
// JOIN/PART/QUIT noise about other users; both are dropped.
fn to_server_msg(line: &Line, nick: &str) -> Option<ServerMsg> {
    let from_me = line.nick.is_some_and(|n| n.eq_ignore_ascii_case(nick));
    match (line.command, line.params.as_slice()) {
        ("PRIVMSG", [target, _]) if target.starts_with('#') => None,
        ("PRIVMSG", [target, text]) => {
            let (text, action) = privmsg_text(text);
            Some(ServerMsg::Message {
                from: line.nick?.to_string(),
                target: target.to_string(),
                text: text.to_string(),
                action,
                seq: None,
            })
        }
        ("JOIN", [channel, ..]) if from_me => Some(ServerMsg::Joined {
            channel: channel.to_string(),
        }),
        ("PART", [channel, ..]) if from_me => Some(ServerMsg::Parted {
            channel: channel.to_string(),
        }),
        // No such nick / channel, can't send to channel, too many channels.
        ("401" | "403" | "404" | "405", [_, subject, message]) => Some(ServerMsg::Error {
            message: format!("{subject}: {message}"),
        }),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn limits_failed_logins() {
        let users = IrcUsers::default();
        let user = Uuid::from_u128(rand::random());
        let begin = |user| users.0.lock().unwrap().begin_login(user);
        for _ in 0..FAILED_LOGIN_LIMIT {
            assert!(begin(user).is_ok());
        }
        assert!(begin(user).is_err());
        // One that never reached Bancho gives its attempt back.
        users.refund_login(user);
        assert!(begin(user).is_ok());
        // Logging in forgets the failures, and other users aren't affected.
        assert!(begin(Uuid::from_u128(rand::random())).is_ok());
        users.logged_in(user);
        assert!(begin(user).is_ok());
    }

    #[test]
    fn later_tabs_catch_up() {
        let (commands, _rx) = mpsc::unbounded_channel();
        let session = Arc::new(Session {
            id: 1,
            nick: "Ref".into(),
            commands: commands.downgrade(),
            requests: mpsc::unbounded_channel().0,
            state: Mutex::new(SessionState {
                events: broadcast::channel(TAB_BUFFER).0,
                registered: false,
                channels: BTreeSet::new(),
                private: VecDeque::new(),
                private_count: 0,
            }),
        });
        let mut first = session.attach().unwrap();
        session.emit(&ServerMsg::Connected {
            nick: "Ref".into(),
            session: 1,
        });
        for channel in ["#mp_1", "#mp_2"] {
            session.emit(&ServerMsg::Joined {
                channel: channel.into(),
            });
        }
        session.emit(&ServerMsg::Parted {
            channel: "#mp_1".into(),
        });
        let message = |target: &str| ServerMsg::Message {
            from: "BanchoBot".into(),
            target: target.into(),
            text: "hi".into(),
            action: false,
            seq: None,
        };
        // Private messages are kept for later tabs.
        session.emit(&message("Ref"));
        assert!(first.events.try_recv().unwrap().contains("connected"));

        let later = session.attach().unwrap();
        let backlog: Vec<_> = later
            .backlog
            .iter()
            .map(|m| serde_json::to_string(m).unwrap())
            .collect();
        assert_eq!(backlog.len(), 3);
        assert!(backlog[0].contains("connected"));
        assert!(backlog[1].contains("#mp_2"));
        assert!(backlog[2].contains("past_message") && backlog[2].contains(r#""seq":1"#));

        // Closing the conversation drops it from the history and tells the tabs.
        session.close_conversation("banchobot");
        let mut last = String::new();
        while let Ok(event) = first.events.try_recv() {
            last = event.to_string();
        }
        assert_eq!(last, r#"{"type":"conversation_closed","name":"banchobot"}"#);
        assert_eq!(session.attach().unwrap().backlog.len(), 2);

        // Once every tab is gone, nothing can join.
        drop((commands, first, later));
        assert!(session.attach().is_none());
    }

    #[tokio::test(start_paused = true)]
    async fn outlives_its_last_tab_for_a_while() {
        let (commands, mut rx) = mpsc::unbounded_channel();
        let session = Arc::new(Session {
            id: 1,
            nick: "Ref".into(),
            commands: commands.downgrade(),
            requests: mpsc::unbounded_channel().0,
            state: Mutex::new(SessionState {
                events: broadcast::channel(TAB_BUFFER).0,
                registered: false,
                channels: BTreeSet::new(),
                private: VecDeque::new(),
                private_count: 0,
            }),
        });
        let tab = session.attach().unwrap();
        drop(commands);
        // A reload: the tab goes, and a new one comes back within the grace.
        drop(tab);
        tokio::time::sleep(TAB_GRACE / 2).await;
        let again = session.attach().expect("still there after a reload");
        drop(again);
        // Then nobody comes back: the session ends once the grace runs out.
        tokio::time::sleep(TAB_GRACE + Duration::from_secs(1)).await;
        assert!(session.attach().is_none());
        assert!(rx.recv().await.is_none(), "every sender is gone");
    }
}
