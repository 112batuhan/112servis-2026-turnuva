use axum::{
    extract::{Path, State},
    http::StatusCode,
    response::IntoResponse,
    routing::{get, patch, post, put},
    Json, Router,
};
use serde::Deserialize;
use uuid::Uuid;

use super::ReorderBody;
use crate::{
    auth::AuthUser,
    db::{self, settings::PublicPage},
    discord::jobs::Job,
    draft::DraftOrder,
    error::{AppError, GeneralError, PoolError},
    role::Role,
    schedule::{PhaseSchedule, PrePhases},
    services, stage_track, AppState,
};

// Routes under the `/api` nest. Stages are the tournament's rounds, which bracket matches
// also point at, so only hosts create, rename, reorder and delete them and say how their
// matches are played (the qualifier stage, best of, ban and pick order). Map poolers
// publish them and fill their pools (handlers/mappool.rs, under `/mappool`); the
// pick'em's window per stage is in handlers/pickem.rs.
pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/stages", get(list_stages).post(create_stage))
        .route("/stages/reorder", post(reorder_stages))
        .route("/stages/qualifier", put(set_qualifier_stage))
        .route("/stages/{id}", patch(rename_stage).delete(delete_stage))
        .route("/stages/{id}/abbreviation", put(set_stage_abbreviation))
        .route("/stages/{id}/best-of", put(set_stage_best_of))
        .route("/stages/{id}/draft-order", put(set_stage_draft_order))
        .route("/stages/{id}/schedule", put(set_stage_schedule))
        .route("/schedule", put(set_pre_phases))
        .route("/public/stages", get(list_public_stages))
        .route("/public/schedule", get(public_schedule))
        .route("/public/pages", get(open_pages))
        .route("/settings/pages", put(set_page_open))
}

// GET /api/stages — every stage, published or not; readable by whoever may view the
// map pool editor (`mappool::view_guard`).
async fn list_stages(
    State(state): State<AppState>,
    user: AuthUser,
) -> Result<impl IntoResponse, AppError> {
    super::mappool::view_guard(&user)?;
    Ok(Json(db::stages::list_stages(&state.db).await?))
}

// GET /api/public/stages — every stage, published or not, no auth: the tournament's track
// (crate::stage_track), with how many of each stage's matches are played and being played.
// The pages that open a stage's pool or statistics offer only the published ones.
async fn list_public_stages(State(state): State<AppState>) -> Result<impl IntoResponse, AppError> {
    let rows = db::stages::list_public_stages(&state.db).await?;
    let progress = db::stages::tournament_progress(&state.db).await?;
    Ok(Json(stage_track::track(rows, &progress)))
}

#[derive(Debug, Deserialize)]
pub struct CreateStageBody {
    name: String,
}

// POST /api/stages — host-only.
async fn create_stage(
    State(state): State<AppState>,
    user: AuthUser,
    Json(body): Json<CreateStageBody>,
) -> Result<impl IntoResponse, AppError> {
    user.require_role(Role::Host)?;
    let name = body.name.trim();
    if name.is_empty() {
        return Err(PoolError::NameRequired.into());
    }
    Ok(Json(db::stages::create_stage(&state.db, name).await?))
}

// DELETE /api/stages/:id — host-only. Its maps go back to the generic pool and its
// bracket matches are left without a stage, so without potential matches.
async fn delete_stage(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> Result<impl IntoResponse, AppError> {
    user.require_role(Role::Host)?;
    db::stages::delete_stage(&state.db, id).await?;
    services::bracket::resync_potentials(&state).await?;
    state.live.bracket_changed();
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Debug, Deserialize)]
pub struct RenameStageBody {
    name: String,
}

// PATCH /api/stages/:id — host-only. Renames a stage. Publishing its pool is
// `PUT /api/mappool/stages/:id/published`.
async fn rename_stage(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(body): Json<RenameStageBody>,
) -> Result<impl IntoResponse, AppError> {
    user.require_role(Role::Host)?;
    let name = body.name.trim();
    if name.is_empty() {
        return Err(PoolError::NameRequired.into());
    }
    Ok(Json(
        db::stages::rename_stage(&state.db, id, name)
            .await?
            .ok_or(GeneralError::NotFound)?,
    ))
}

// POST /api/stages/reorder — host-only. Persists a new stage order.
async fn reorder_stages(
    State(state): State<AppState>,
    user: AuthUser,
    Json(body): Json<ReorderBody>,
) -> Result<impl IntoResponse, AppError> {
    user.require_role(Role::Host)?;
    db::stages::reorder_stages(&state.db, &body.ids).await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Debug, Deserialize)]
pub struct QualifierStageBody {
    stage_id: Option<Uuid>,
}

// PUT /api/stages/qualifier — host-only. Picks the stage whose pool the qualifier
// lobbies play, or none.
async fn set_qualifier_stage(
    State(state): State<AppState>,
    user: AuthUser,
    Json(body): Json<QualifierStageBody>,
) -> Result<impl IntoResponse, AppError> {
    user.require_role(Role::Host)?;
    match db::stages::set_qualifier_stage(&state.db, body.stage_id).await {
        Ok(true) => Ok(StatusCode::NO_CONTENT),
        Ok(false) => Err(GeneralError::NotFound.into()),
        // Another host picked one at the same moment.
        Err(sqlx::Error::Database(e)) if e.constraint() == Some("stages_qualifier_key") => {
            Err(PoolError::QualifierStageChanged.into())
        }
        Err(err) => Err(err.into()),
    }
}

#[derive(Debug, Deserialize)]
pub struct AbbreviationBody {
    abbreviation: Option<String>,
}

// The longest short name, in characters; the column allows the same.
const MAX_ABBREVIATION: usize = 6;

// PUT /api/stages/:id/abbreviation — host-only. The stage's short name ("QF"), which the
// bracket board writes on each of its matches' cards; empty or null takes it off.
async fn set_stage_abbreviation(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(body): Json<AbbreviationBody>,
) -> Result<impl IntoResponse, AppError> {
    user.require_role(Role::Host)?;
    let abbreviation = body
        .abbreviation
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    if abbreviation.is_some_and(|s| s.chars().count() > MAX_ABBREVIATION) {
        return Err(PoolError::AbbreviationTooLong.into());
    }
    if !db::stages::set_stage_abbreviation(&state.db, id, abbreviation).await? {
        return Err(GeneralError::NotFound.into());
    }
    state.live.bracket_changed();
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Debug, Deserialize)]
pub struct BestOfBody {
    best_of: Option<i32>,
}

// The most maps a match may be played to; the column allows the same.
const MAX_BEST_OF: i32 = 25;

// PUT /api/stages/:id/best-of — host-only. How many maps the stage's bracket matches
// are played to (odd), or none. The referee page, the match pages and Discord show it.
async fn set_stage_best_of(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(body): Json<BestOfBody>,
) -> Result<impl IntoResponse, AppError> {
    user.require_role(Role::Host)?;
    if let Some(n) = body.best_of {
        if !(1..=MAX_BEST_OF).contains(&n) || n % 2 == 0 {
            return Err(PoolError::BadBestOf.into());
        }
    }
    let mut tx = state.db.begin().await?;
    let matches = db::stages::set_stage_best_of(&mut tx, id, body.best_of)
        .await?
        .ok_or(GeneralError::NotFound)?;
    let jobs = Job::sync_matches(matches);
    state.discord.enqueue(&mut *tx, &jobs).await?;
    tx.commit().await?;
    state.live.bracket_changed();
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Debug, Deserialize)]
pub struct DraftOrderBody {
    draft_order: Option<String>,
}

// PUT /api/stages/:id/draft-order — host-only. The order the stage's bracket matches
// ban and pick in ("p1-p2-b2-b1-p1-*", crate::draft), stored as it reads; empty or
// null goes back to the default. The referee page, the match page and the room's bot
// follow it.
async fn set_stage_draft_order(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(body): Json<DraftOrderBody>,
) -> Result<impl IntoResponse, AppError> {
    user.require_role(Role::Host)?;
    let order = match body.draft_order.as_deref().map(str::trim) {
        None | Some("") => None,
        Some(text) => Some(DraftOrder::parse(text)?.format()),
    };
    if !db::stages::set_stage_draft_order(&state.db, id, order.as_deref()).await? {
        return Err(GeneralError::NotFound.into());
    }
    state.live.bracket_changed();
    Ok(StatusCode::NO_CONTENT)
}

// PUT /api/stages/:id/schedule — host-only. The days the stage is played and its colour,
// for the tournament's calendar (crate::schedule); any may be null.
async fn set_stage_schedule(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(body): Json<PhaseSchedule>,
) -> Result<impl IntoResponse, AppError> {
    user.require_role(Role::Host)?;
    let schedule = body.checked()?;
    if !db::stages::set_stage_schedule(&state.db, id, &schedule).await? {
        return Err(GeneralError::NotFound.into());
    }
    state.live.bracket_changed();
    Ok(StatusCode::NO_CONTENT)
}

// GET /api/public/schedule — no auth. The phases before the first stage (registration and
// screening); the stages' own days come with `/public/stages`.
async fn public_schedule(State(state): State<AppState>) -> Result<impl IntoResponse, AppError> {
    Ok(Json(db::stages::pre_phases(&state.db).await?))
}

// GET /api/public/pages — no auth. The public pages the hosts have opened; the top bar
// greys out the links to the others.
async fn open_pages(State(state): State<AppState>) -> Result<impl IntoResponse, AppError> {
    Ok(Json(db::settings::open_pages(&state.db).await?))
}

#[derive(Debug, Deserialize)]
pub struct PageOpenBody {
    page: PublicPage,
    open: bool,
}

// PUT /api/settings/pages — host-only. Opens or locks one public page's top bar link;
// answers with the open pages after it.
async fn set_page_open(
    State(state): State<AppState>,
    user: AuthUser,
    Json(body): Json<PageOpenBody>,
) -> Result<impl IntoResponse, AppError> {
    user.require_role(Role::Host)?;
    let open = db::settings::set_page_open(&state.db, body.page, body.open).await?;
    state.live.pages_changed();
    Ok(Json(open))
}

// PUT /api/schedule — host-only. The days and colours of registration and screening.
async fn set_pre_phases(
    State(state): State<AppState>,
    user: AuthUser,
    Json(body): Json<PrePhases>,
) -> Result<impl IntoResponse, AppError> {
    user.require_role(Role::Host)?;
    let phases = body.checked()?;
    db::stages::set_pre_phases(&state.db, &phases).await?;
    state.live.bracket_changed();
    Ok(StatusCode::NO_CONTENT)
}
