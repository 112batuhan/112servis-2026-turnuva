//! Pool maps from osu!: a beatmap fetched and its mod stats resolved, for one map ("Map ekle",
//! a refresh) or many placed in a stage's slots at once (the import, crate::pool_import).

use std::{collections::HashSet, sync::Arc};

use serde::Serialize;
use tokio::{sync::Semaphore, task::JoinSet};
use uuid::Uuid;

use crate::{
    category,
    db::{self, mappool::NewPoolMap},
    error::{AppError, ErrorCode, GeneralError},
    osu_api,
    pool_import::{self, Entry, Planned},
    AppState,
};

// osu! requests one import keeps open at once.
const FETCHES_AT_ONCE: usize = 4;

// Resolves a beatmap's firm mod stats: the star rating from the osu! API's difficulty
// attributes (skipped for nomod), and CS / AR / OD / BPM / length computed deterministically.
// Locked onto the map when it's added, never recomputed on their own.
pub async fn resolve_stats(
    state: &AppState,
    bm: &osu_api::beatmap::Beatmap,
    mods: &str,
) -> Result<db::mappool::ModStats, AppError> {
    use crate::mods::{modded_ar, modded_cs, modded_od};

    // An FM or TB map is the beatmap without mods.
    let parsed = crate::mods::parse(category::playable_mods(mods));
    let rate = crate::mods::rate(&parsed);

    // Only the star rating needs osu!'s difficulty calculation (nomod uses the value on
    // the beatmap response). A nomod map also gets its HR stats, for freemod picks.
    // osu! names OD `accuracy`.
    let token =
        osu_api::token::app_token(&state.osu_client, &state.oauth_http, &state.osu_app_token)
            .await?;
    let star_rating = if parsed.is_empty() {
        bm.difficulty_rating
    } else {
        osu_api::attributes::fetch(&state.http_client, &token, bm.id, &parsed)
            .await?
            .star_rating
    };
    let hr = if parsed.is_empty() {
        let hr = vec!["HR".to_string()];
        let attr = osu_api::attributes::fetch(&state.http_client, &token, bm.id, &hr).await?;
        Some(db::mappool::HrStats {
            star_rating: attr.star_rating,
            cs: modded_cs(bm.cs, &hr),
            ar: modded_ar(bm.ar, &hr),
            od: modded_od(bm.accuracy, &hr),
        })
    } else {
        None
    };

    Ok(db::mappool::ModStats {
        star_rating,
        ar: modded_ar(bm.ar, &parsed),
        od: modded_od(bm.accuracy, &parsed),
        cs: modded_cs(bm.cs, &parsed),
        bpm: bm.bpm.unwrap_or(0.0) * rate,
        total_length: (bm.total_length as f64 / rate).round() as i32,
        hr,
    })
}

// A beatmap from osu! as a pool map with these (checked) mods: its metadata and locked stats.
pub async fn fetch_map(
    state: &AppState,
    beatmap_id: i64,
    mods: String,
) -> Result<NewPoolMap, AppError> {
    let token =
        osu_api::token::app_token(&state.osu_client, &state.oauth_http, &state.osu_app_token)
            .await?;
    let bm = osu_api::beatmap::fetch(&state.http_client, &token, beatmap_id).await?;
    let stats = resolve_stats(state, &bm, &mods).await?;
    let set = bm.beatmapset.as_ref();
    Ok(NewPoolMap {
        beatmap_id: bm.id,
        beatmapset_id: bm.beatmapset_id,
        artist: set.map(|s| s.artist.clone()).unwrap_or_default(),
        title: set.map(|s| s.title.clone()).unwrap_or_default(),
        version: bm.version.clone(),
        creator: set.map(|s| s.creator.clone()),
        mode: bm.mode.clone(),
        cover_url: set.and_then(|s| s.covers.cover.clone()),
        mods,
        stats,
    })
}

// What became of each entry, in order: null when it's in its slot, else why it isn't.
#[derive(Debug, Serialize)]
pub struct ImportResult {
    pub results: Vec<Option<ErrorCode>>,
}

// Where an entry's map comes from.
enum Source {
    // A map the editor already shows (the shared pool or this stage's slots), same beatmap
    // and mods: it's moved, not fetched again.
    Existing(Uuid),
    New(Box<NewPoolMap>),
}

// Puts each entry's map in its slot on the stage: the same beatmap with the same mods is taken
// from the shared pool or another of the stage's slots, any other is fetched from osu! and
// added. Missing categories (named and kinded from their short name) and slots are made; a map
// already in a slot goes back to the shared pool. Entries osu! can't give are skipped and
// reported; everything else is stored in one transaction.
pub async fn import(
    state: &AppState,
    user_id: Uuid,
    stage_id: Uuid,
    entries: &[Entry],
) -> Result<ImportResult, AppError> {
    db::stages::get_stage(&state.db, stage_id)
        .await?
        .ok_or(GeneralError::NotFound)?;
    let categories: Vec<_> = db::mappool::list_categories(&state.db, stage_id)
        .await?
        .into_iter()
        .map(|c| (c.abbreviation, c.kind))
        .collect();
    let planned = pool_import::plan(entries, &categories)?;

    // Maps on hand, each given to one entry at most.
    let on_hand = db::mappool::list_stage_maps(&state.db, stage_id).await?;
    let mut claimed = HashSet::new();
    let mut sources: Vec<Option<Result<Source, ErrorCode>>> = planned
        .iter()
        .map(|p| {
            on_hand
                .iter()
                .find(|m| {
                    m.beatmap_id == p.beatmap_id && m.mods == p.mods && !claimed.contains(&m.id)
                })
                .map(|m| {
                    claimed.insert(m.id);
                    Ok(Source::Existing(m.id))
                })
        })
        .collect();

    // The rest from osu!, a few at a time.
    let gate = Arc::new(Semaphore::new(FETCHES_AT_ONCE));
    let mut fetches = JoinSet::new();
    for (i, p) in planned.iter().enumerate() {
        if sources[i].is_some() {
            continue;
        }
        let (state, gate, id, mods) = (state.clone(), gate.clone(), p.beatmap_id, p.mods.clone());
        fetches.spawn(async move {
            let _permit = gate.acquire_owned().await;
            (i, fetch_map(&state, id, mods).await)
        });
    }
    while let Some(done) = fetches.join_next().await {
        let (i, fetched) = done.map_err(|_| GeneralError::Internal)?;
        sources[i] = Some(match fetched {
            Ok(map) => Ok(Source::New(Box::new(map))),
            Err(e) => {
                let code = e.code();
                if code.status().is_server_error() {
                    tracing::error!(error = ?e, beatmap_id = planned[i].beatmap_id, "pool import: {e}");
                }
                Err(code)
            }
        });
    }

    let mut tx = state.db.begin().await?;
    db::mappool::lock_stage(&mut tx, stage_id)
        .await?
        .ok_or(GeneralError::NotFound)?;
    // Read again under the lock: another import may have just made a category or slot.
    let mut categories = db::mappool::list_categories(&mut *tx, stage_id).await?;
    let mut slots = db::mappool::list_slots(&mut *tx, stage_id).await?;
    let mut made_category = false;
    let mut results = Vec::with_capacity(planned.len());
    for (p, source) in planned.iter().zip(sources) {
        let source = match source.expect("every entry has a source") {
            Ok(source) => source,
            Err(code) => {
                results.push(Some(code));
                continue;
            }
        };
        let category_id = match categories.iter().find(|c| c.abbreviation == p.abbreviation) {
            Some(c) => c.id,
            None => {
                let kind = pool_import::kind_for(&p.abbreviation);
                let name = pool_import::name_for(&p.abbreviation);
                let c =
                    db::mappool::create_category(&mut *tx, stage_id, &name, &p.abbreviation, kind)
                        .await?;
                made_category = true;
                let id = c.id;
                categories.push(c);
                id
            }
        };
        let slot_id = slot_for(&mut tx, &mut slots, category_id, p).await?;
        let map_id = match source {
            Source::Existing(id) => id,
            Source::New(map) => db::mappool::add_pool_map(&mut *tx, &map, user_id).await?,
        };
        db::mappool::move_pool_map(&mut tx, map_id, Some(slot_id)).await?;
        results.push(None);
    }
    tx.commit().await?;
    // The bots read the pool's labels and rules.
    if made_category {
        state.live.bracket_changed();
    }
    Ok(ImportResult { results })
}

// The slot an entry names, adding the category's missing slots up to it.
async fn slot_for(
    tx: &mut sqlx::PgConnection,
    slots: &mut Vec<db::mappool::Slot>,
    category_id: Uuid,
    p: &Planned,
) -> Result<Uuid, AppError> {
    loop {
        let mut own = slots.iter().filter(|s| s.category_id == category_id);
        if let Some(slot) = own.nth(p.number - 1) {
            return Ok(slot.id);
        }
        slots.push(db::mappool::add_slot(&mut *tx, category_id).await?);
    }
}
