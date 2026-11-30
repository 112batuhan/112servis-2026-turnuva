//! A match's rooms read without the manager (a match the bots don't follow, or a
//! lobby's results saved late): their state from their saved chat, their finished maps
//! and scores from osu!'s record of them.

use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

use uuid::Uuid;

use crate::bancho::{
    context,
    room::{read_lobby, RoomState},
    tally::lobby_rows,
    view::{self, finished_of, LiveRoom, RoomAccess, ViewRoom},
};
use crate::{
    db::{self, matches::MatchKind},
    error::AppError,
    osu_api,
    osu_api::matches::MatchGame,
    AppState,
};

use super::is_bancho_bot;
use super::saving::save_lobby;

// Saves the results of the concluded lobbies that have none, read from osu!'s record of
// their rooms: the bots only save a lobby's maps while they follow it. Run at startup and
// after a dev reseed. A lobby osu! can't be read for is left for the next time.
pub async fn backfill_lobbies(app: &AppState) -> Result<(), AppError> {
    for id in db::stats::lobbies_without_results(&app.db).await? {
        let Some(ctx) = context::load(&app.db, id).await? else {
            continue;
        };
        let Some(m) = db::matches::find_match(&app.db, id).await? else {
            continue;
        };
        let games = match read_osu_games(app, &m.mp_ids).await {
            Ok(games) => games,
            Err(err) => {
                tracing::warn!(error = ?err, match_id = %id, "could not read osu!'s record of a lobby");
                continue;
            }
        };
        let states = chat_states(app, &m.mp_ids).await?;
        let rooms: Vec<ViewRoom> = states
            .iter()
            .map(|(mp_id, state)| ViewRoom {
                mp_id: *mp_id,
                state,
                bot: None,
                maker: None,
                access: RoomAccess::Closed,
            })
            .collect();
        let rows = lobby_rows(
            &finished_of(&rooms, Some(&games)),
            &ctx.entries,
            &ctx.roster,
            &ctx.ignored,
        );
        if !rows.is_empty() {
            save_lobby(app, id, &rows).await?;
        }
    }
    Ok(())
}

// Each room as its saved chat describes it.
async fn chat_states(app: &AppState, mp_ids: &[i64]) -> Result<Vec<(i64, RoomState)>, AppError> {
    let mut states = Vec::new();
    for &mp_id in mp_ids {
        let lines = db::chat::list_messages(&app.db, mp_id).await?;
        let state = read_lobby(
            lines
                .iter()
                .filter(|l| is_bancho_bot(&l.sender) && !l.action)
                .map(|l| (l.text.as_str(), l.sent_at)),
        );
        states.push((mp_id, state));
    }
    Ok(states)
}

// osu!'s record of each of the rooms; a room osu! has no record of is left out.
pub async fn read_osu_games(
    app: &AppState,
    rooms: &[i64],
) -> Result<HashMap<i64, Vec<MatchGame>>, AppError> {
    let token =
        osu_api::token::app_token(&app.osu_client, &app.oauth_http, &app.osu_app_token).await?;
    let mut games = HashMap::new();
    for &mp_id in rooms {
        match osu_api::matches::fetch_games(&app.http_client, &token, mp_id).await {
            Ok(g) => {
                games.insert(mp_id, g);
            }
            Err(AppError::OsuApiRequest(err)) if osu_api::matches::refused(&err) => {
                tracing::warn!(error = %err, mp_id, "osu! has no readable record of the room");
            }
            Err(err) => return Err(err),
        }
    }
    Ok(games)
}

// How long osu!'s record of a room the bots don't follow is kept for the pages: a finished
// match's record doesn't change, and many may be reading it.
const RECORD_TTL: Duration = Duration::from_secs(5 * 60);

// osu!'s record of one room, with when it was read.
type Record = (Instant, Vec<MatchGame>);

// osu!'s record of the rooms the pages read without the manager, by room.
#[derive(Clone, Default)]
pub struct OsuRecords(Arc<Mutex<HashMap<i64, Record>>>);

// osu!'s record of the rooms, from OsuRecords while it's fresh, read otherwise.
async fn cached_osu_games(
    app: &AppState,
    rooms: &[i64],
) -> Result<HashMap<i64, Vec<MatchGame>>, AppError> {
    let mut games = HashMap::new();
    let mut missing = Vec::new();
    {
        let records = app.osu_records.0.lock().unwrap();
        for &mp_id in rooms {
            match records.get(&mp_id) {
                Some((at, g)) if at.elapsed() < RECORD_TTL => {
                    games.insert(mp_id, g.clone());
                }
                _ => missing.push(mp_id),
            }
        }
    }
    if !missing.is_empty() {
        let read = read_osu_games(app, &missing).await?;
        let mut records = app.osu_records.0.lock().unwrap();
        let now = Instant::now();
        records.retain(|_, (at, _)| at.elapsed() < RECORD_TTL);
        for (mp_id, g) in read {
            records.insert(mp_id, (now, g.clone()));
            games.insert(mp_id, g);
        }
    }
    Ok(games)
}

// A match the bots don't follow (it's over, or it has no room yet) for the pages: its
// rooms from their saved chat, its finished maps from osu!'s record (none if osu! can't
// be read right now).
pub async fn static_view(app: &AppState, match_id: Uuid) -> Result<Option<LiveRoom>, AppError> {
    let Some(ctx) = context::load(&app.db, match_id).await? else {
        return Ok(None);
    };
    let Some(m) = db::matches::find_match(&app.db, match_id).await? else {
        return Ok(None);
    };
    if m.mp_ids.is_empty() {
        return Ok(None);
    }
    let states = chat_states(app, &m.mp_ids).await?;
    let rooms: Vec<ViewRoom> = states
        .iter()
        .map(|(mp_id, state)| ViewRoom {
            mp_id: *mp_id,
            state,
            bot: None,
            maker: None,
            access: if ctx.kind == MatchKind::Qualifier || ctx.concluded() {
                RoomAccess::Closed
            } else {
                RoomAccess::NoBot
            },
        })
        .collect();
    let games = cached_osu_games(app, &m.mp_ids)
        .await
        .map_err(|err| {
            tracing::warn!(error = ?err, match_id = %match_id, "could not read osu!'s record of a match for its page");
        })
        .ok();
    Ok(Some(view::build(&ctx, &rooms, games.as_ref())))
}
