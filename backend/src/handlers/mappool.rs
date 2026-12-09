use axum::{
    extract::{Path, State},
    http::StatusCode,
    response::IntoResponse,
    routing::{delete, get, patch, post, put},
    Json, Router,
};
use serde::Deserialize;
use uuid::Uuid;

use super::ReorderBody;
use crate::{
    auth::AuthUser,
    category::{self, CategoryKind},
    db::{self, mappool::MapOrigin},
    error::{AppError, AuthError, GeneralError, PoolError},
    osu_api, pool_import,
    role::Role,
    services, AppState,
};

// Routes under the `/api` nest: the stages' map pools, all under `/mappool` (and
// `/public/mappool`). The authed endpoints require map_pooler+, except that pool testers
// and custom mappers can also read a stage's pool (`view_guard`) but change nothing. The
// stages themselves (creating, renaming, ordering, listing them) are in
// handlers/stages.rs. The `/public/mappool/*` one takes no AuthUser and only exposes
// published stages.
pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/mappool/stages/{id}", get(get_stage))
        .route("/mappool/stages/{id}/published", put(set_stage_published))
        .route("/mappool/stages/{id}/pack", put(set_stage_pack_url))
        .route("/mappool/stages/{id}/categories", post(create_category))
        .route("/mappool/categories/reorder", post(reorder_categories))
        .route(
            "/mappool/categories/{id}",
            delete(delete_category).patch(update_category),
        )
        .route("/mappool/categories/{id}/slots", post(add_slot))
        .route(
            "/mappool/slots/{id}",
            patch(update_slot).delete(delete_slot),
        )
        .route("/mappool/stages/{id}/import", post(import_maps))
        .route("/mappool/maps", post(add_map))
        .route("/mappool/maps/{id}", patch(move_map).delete(delete_map))
        .route("/mappool/maps/{id}/notes", patch(update_map_notes))
        .route("/mappool/maps/{id}/origin", put(set_map_origin))
        .route("/mappool/maps/{id}/stats", post(recompute_map_stats))
        .route("/public/mappool/stages/{id}", get(get_public_stage))
}

// Every authed map pool endpoint that changes something requires the map_pooler role
// (host qualifies too).
fn guard(user: &AuthUser) -> Result<(), AppError> {
    user.require_role(Role::MapPooler)
}

// Reading the editor's view (unpublished stages, editor notes) is also open to pool
// testers and custom mappers; handlers/stages.rs lists the stages behind it too.
pub(super) fn view_guard(user: &AuthUser) -> Result<(), AppError> {
    if user.roles.can_view_pool() {
        Ok(())
    } else {
        Err(AuthError::Forbidden.into())
    }
}

// ---------- stages ----------

// GET /api/mappool/stages/:id — a stage with its categories and every relevant map (the
// global generic pool plus this stage's categorised maps).
async fn get_stage(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> Result<impl IntoResponse, AppError> {
    view_guard(&user)?;
    let stage = db::stages::get_stage(&state.db, id)
        .await?
        .ok_or(GeneralError::NotFound)?;
    let categories = db::mappool::list_categories(&state.db, id).await?;
    let slots = db::mappool::list_slots(&state.db, id).await?;
    let maps = db::mappool::list_stage_maps(&state.db, id).await?;
    Ok(Json(db::mappool::StageDetail {
        stage,
        categories,
        slots,
        maps,
    }))
}

#[derive(Debug, Deserialize)]
pub struct PackUrlBody {
    pack_url: Option<String>,
}

// The longest pack link kept; the column allows the same.
const MAX_PACK_URL: usize = 2048;

#[derive(Debug, Deserialize)]
pub struct PublishedBody {
    published: bool,
}

// PUT /api/mappool/stages/:id/published — map poolers. Publishes or unpublishes the
// stage's pool, which the public mappool page and the stage lists then show.
async fn set_stage_published(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(body): Json<PublishedBody>,
) -> Result<impl IntoResponse, AppError> {
    guard(&user)?;
    Ok(Json(
        db::stages::set_stage_published(&state.db, id, body.published)
            .await?
            .ok_or(GeneralError::NotFound)?,
    ))
}

// PUT /api/mappool/stages/:id/pack — map poolers. The link to the stage's beatmap pack, hosted
// elsewhere; empty or null takes it off. The public mappool page offers it.
async fn set_stage_pack_url(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(body): Json<PackUrlBody>,
) -> Result<impl IntoResponse, AppError> {
    guard(&user)?;
    let url = match body.pack_url.as_deref().map(str::trim) {
        None | Some("") => None,
        Some(text) => {
            let parsed = reqwest::Url::parse(text).map_err(|_| PoolError::BadPackLink)?;
            if !matches!(parsed.scheme(), "http" | "https") || parsed.host_str().is_none() {
                return Err(PoolError::PackLinkScheme.into());
            }
            if text.len() > MAX_PACK_URL {
                return Err(PoolError::PackLinkTooLong.into());
            }
            Some(text)
        }
    };
    if !db::stages::set_stage_pack_url(&state.db, id, url).await? {
        return Err(GeneralError::NotFound.into());
    }
    Ok(StatusCode::NO_CONTENT)
}

// ---------- categories ----------

#[derive(Debug, Deserialize)]
pub struct CreateCategoryBody {
    name: String,
    abbreviation: String,
    kind: CategoryKind,
}

// The short name a category is given: 1-6 letters, and no other category of the stage's.
async fn checked_abbreviation(
    state: &AppState,
    stage_id: Uuid,
    typed: &str,
    except: Option<Uuid>,
) -> Result<String, AppError> {
    let abbr = category::abbreviation(typed).ok_or(PoolError::BadCategoryAbbreviation)?;
    if db::mappool::abbreviation_taken(&state.db, stage_id, &abbr, except).await? {
        return Err(PoolError::CategoryAbbreviationTaken.into());
    }
    Ok(abbr)
}

async fn create_category(
    State(state): State<AppState>,
    user: AuthUser,
    Path(stage_id): Path<Uuid>,
    Json(body): Json<CreateCategoryBody>,
) -> Result<impl IntoResponse, AppError> {
    guard(&user)?;
    let name = body.name.trim();
    if name.is_empty() {
        return Err(PoolError::NameRequired.into());
    }
    let abbr = checked_abbreviation(&state, stage_id, &body.abbreviation, None).await?;
    let category =
        db::mappool::create_category(&state.db, stage_id, name, &abbr, body.kind).await?;
    // The bots read the pool's labels and rules from here.
    state.live.bracket_changed();
    Ok(Json(category))
}

#[derive(Debug, Deserialize)]
pub struct UpdateCategoryBody {
    // Each field is optional — only the ones present are changed.
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    abbreviation: Option<String>,
    #[serde(default)]
    kind: Option<CategoryKind>,
    #[serde(default)]
    color: Option<String>,
}

// POST /api/mappool/categories/reorder — persist a new category order.
async fn reorder_categories(
    State(state): State<AppState>,
    user: AuthUser,
    Json(body): Json<ReorderBody>,
) -> Result<impl IntoResponse, AppError> {
    guard(&user)?;
    db::mappool::reorder_categories(&state.db, &body.ids).await?;
    Ok(StatusCode::NO_CONTENT)
}

// PATCH /api/mappool/categories/:id — rename, recolour, or change a category's short name
// or kind.
async fn update_category(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(body): Json<UpdateCategoryBody>,
) -> Result<impl IntoResponse, AppError> {
    guard(&user)?;
    let name = body.name.as_deref().map(str::trim);
    if let Some(n) = name {
        if n.is_empty() {
            return Err(PoolError::NameRequired.into());
        }
    }
    let abbr = match body.abbreviation.as_deref() {
        Some(typed) => {
            let stage_id = db::mappool::category_stage(&state.db, id)
                .await?
                .ok_or(GeneralError::NotFound)?;
            Some(checked_abbreviation(&state, stage_id, typed, Some(id)).await?)
        }
        None => None,
    };
    let edit = db::mappool::CategoryEdit {
        name,
        abbreviation: abbr.as_deref(),
        kind: body.kind,
        color: body.color.as_deref(),
    };
    let category = db::mappool::update_category(&state.db, id, &edit).await?;
    // Labels and rules: the bots and the match pages read them.
    if edit.abbreviation.is_some() || edit.kind.is_some() {
        state.live.bracket_changed();
    }
    Ok(Json(category))
}

async fn delete_category(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> Result<impl IntoResponse, AppError> {
    guard(&user)?;
    db::mappool::delete_category(&state.db, id).await?;
    Ok(StatusCode::NO_CONTENT)
}

// ---------- category slots ----------

// POST /api/mappool/categories/:id/slots — add a slot to a category.
async fn add_slot(
    State(state): State<AppState>,
    user: AuthUser,
    Path(category_id): Path<Uuid>,
) -> Result<impl IntoResponse, AppError> {
    guard(&user)?;
    Ok(Json(db::mappool::add_slot(&state.db, category_id).await?))
}

#[derive(Debug, Deserialize)]
pub struct UpdateSlotBody {
    editor_notes: String,
}

// PATCH /api/mappool/slots/:id — update a slot's editor notes.
async fn update_slot(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(body): Json<UpdateSlotBody>,
) -> Result<impl IntoResponse, AppError> {
    guard(&user)?;
    Ok(Json(
        db::mappool::update_slot_notes(&state.db, id, &body.editor_notes).await?,
    ))
}

// DELETE /api/mappool/slots/:id — remove a slot.
async fn delete_slot(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> Result<impl IntoResponse, AppError> {
    guard(&user)?;
    db::mappool::delete_slot(&state.db, id).await?;
    Ok(StatusCode::NO_CONTENT)
}

// ---------- pool maps ----------

#[derive(Debug, Deserialize)]
pub struct AddMapBody {
    beatmap_id: i64,
    #[serde(default)]
    mods: String,
}

// POST /api/mappool/maps — add a map (beatmap id + mods) to the generic pool. The beatmap is
// fetched from the osu! API, its mod stats are resolved, and the whole thing (metadata +
// locked stats) is stored self-contained in one pool_maps row.
async fn add_map(
    State(state): State<AppState>,
    user: AuthUser,
    Json(body): Json<AddMapBody>,
) -> Result<impl IntoResponse, AppError> {
    guard(&user)?;
    let mods = body.mods.trim().to_uppercase();
    if !category::is_known_mods(&mods) {
        return Err(PoolError::BadMods.into());
    }
    let new = services::mappool::fetch_map(&state, body.beatmap_id, mods).await?;
    let id = db::mappool::add_pool_map(&state.db, &new, user.id).await?;
    let map = db::mappool::get_pool_map(&state.db, id)
        .await?
        .ok_or(GeneralError::NotFound)?;
    Ok(Json(map))
}

#[derive(Debug, Deserialize)]
pub struct ImportBody {
    entries: Vec<pool_import::Entry>,
}

// POST /api/mappool/stages/:id/import — map poolers. Many maps put in the stage's slots at once,
// each named by its slot's label ("HD2"); missing categories and slots are made, and a slot's
// map goes back to the shared pool (crate::pool_import, services::mappool::import). Answers
// with what became of each entry: null once it's in its slot, else the error osu! gave.
async fn import_maps(
    State(state): State<AppState>,
    user: AuthUser,
    Path(stage_id): Path<Uuid>,
    Json(body): Json<ImportBody>,
) -> Result<impl IntoResponse, AppError> {
    guard(&user)?;
    Ok(Json(
        services::mappool::import(&state, user.id, stage_id, &body.entries).await?,
    ))
}

#[derive(Debug, Deserialize)]
pub struct MoveMapBody {
    // Target slot, or null/absent for the generic pool.
    #[serde(default)]
    slot_id: Option<Uuid>,
}

// PATCH /api/mappool/maps/:id — assign a map to a slot or back to the generic pool. Stats and
// mods are locked, so nothing about them changes.
async fn move_map(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(body): Json<MoveMapBody>,
) -> Result<impl IntoResponse, AppError> {
    guard(&user)?;
    let mut tx = state.db.begin().await?;
    db::mappool::move_pool_map(&mut tx, id, body.slot_id).await?;
    tx.commit().await?;
    let map = db::mappool::get_pool_map(&state.db, id)
        .await?
        .ok_or(GeneralError::NotFound)?;
    Ok(Json(map))
}

// POST /api/mappool/maps/:id/stats — resolve the map's stats again from osu! and lock them in
// anew: for maps added while AR/OD missed their mods or before HR stats were stored, or
// a beatmap osu! has since changed. Mods, metadata, slot and notes stay.
async fn recompute_map_stats(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> Result<impl IntoResponse, AppError> {
    guard(&user)?;
    let map = db::mappool::get_pool_map(&state.db, id)
        .await?
        .ok_or(GeneralError::NotFound)?;
    let token =
        osu_api::token::app_token(&state.osu_client, &state.oauth_http, &state.osu_app_token)
            .await?;
    let bm = osu_api::beatmap::fetch(&state.http_client, &token, map.beatmap_id).await?;
    let stats = services::mappool::resolve_stats(&state, &bm, &map.mods).await?;
    db::mappool::update_pool_map_stats(&state.db, id, &stats).await?;
    let map = db::mappool::get_pool_map(&state.db, id)
        .await?
        .ok_or(GeneralError::NotFound)?;
    Ok(Json(map))
}

// DELETE /api/mappool/maps/:id — remove a map from the pool entirely.
async fn delete_map(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> Result<impl IntoResponse, AppError> {
    guard(&user)?;
    db::mappool::delete_pool_map(&state.db, id).await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Debug, Deserialize)]
pub struct UpdateMapNotesBody {
    // Each is optional — only the fields present are changed.
    #[serde(default)]
    public_notes: Option<String>,
    #[serde(default)]
    editor_notes: Option<String>,
}

// PATCH /api/mappool/maps/:id/notes — update a map's public and/or editor notes.
async fn update_map_notes(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(body): Json<UpdateMapNotesBody>,
) -> Result<impl IntoResponse, AppError> {
    guard(&user)?;
    let map = db::mappool::update_map_notes(
        &state.db,
        id,
        body.public_notes.as_deref(),
        body.editor_notes.as_deref(),
    )
    .await?;
    Ok(Json(map))
}

#[derive(Debug, Deserialize)]
pub struct MapOriginBody {
    // null clears the tag.
    origin: Option<MapOrigin>,
}

// PUT /api/mappool/maps/:id/origin — map poolers. The map's CUSTOM / ORIGINAL tag on the
// public pool and the statistics, or none.
async fn set_map_origin(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(body): Json<MapOriginBody>,
) -> Result<impl IntoResponse, AppError> {
    guard(&user)?;
    let map = db::mappool::set_map_origin(&state.db, id, body.origin)
        .await?
        .ok_or(GeneralError::NotFound)?;
    Ok(Json(map))
}

// ---------- public (unauthenticated) — published stages only ----------

// GET /api/public/mappool/stages/:id
async fn get_public_stage(
    State(state): State<AppState>,
    Path(id): Path<Uuid>,
) -> Result<impl IntoResponse, AppError> {
    let stage = db::stages::get_published_stage(&state.db, id)
        .await?
        .ok_or(GeneralError::NotFound)?;
    let categories = db::mappool::list_categories(&state.db, id).await?;
    let slots = db::mappool::list_public_slots(&state.db, id).await?;
    let maps = db::mappool::list_public_maps(&state.db, id).await?;
    Ok(Json(db::mappool::PublicStageDetail {
        stage,
        categories,
        slots,
        maps,
    }))
}
