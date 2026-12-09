use serde::{Deserialize, Serialize};
use sqlx::{PgConnection, PgExecutor, PgPool};
use uuid::Uuid;

use super::stages::Stage;
use crate::category::CategoryKind;

// Where a pool map comes from, shown as its tag on the public pool and the statistics. A map
// with neither (None) is taken from the osu! catalogue as it is and carries no tag.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, sqlx::Type)]
#[sqlx(type_name = "map_origin", rename_all = "snake_case")]
#[serde(rename_all = "snake_case")]
pub enum MapOrigin {
    // Mapped for the tournament.
    Custom,
    // An original song, made for the tournament.
    Original,
}

// ---------- rows ----------

// A category of a stage's pool: its name, its short name (its slots' labels: "NM1",
// "TB") and its kind (the rules its maps follow; category.rs). Mods live on the maps.
// Its size is the number of slots it has (see Slot). `color` colour-codes it in the pool.
#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct Category {
    pub id: Uuid,
    pub stage_id: Uuid,
    pub name: String,
    pub abbreviation: String,
    pub kind: CategoryKind,
    pub position: i32,
    pub color: String,
}

// A slot in a category, with editor-only planning notes. Grouped by category_id on
// the frontend.
#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct Slot {
    pub id: Uuid,
    pub category_id: Uuid,
    pub position: i32,
    pub editor_notes: String,
}

// Public view of a slot — the same, minus the editor notes.
#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct PublicSlot {
    pub id: Uuid,
    pub category_id: Uuid,
    pub position: i32,
}

// A map in the pool: a beatmap locked to a mod combination with the stats it had when
// added. `slot_id` NULL means it's in the (global) generic pool; otherwise it fills
// that slot. Metadata (title, artist, ...) is joined from the cached beatmap.
#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct PoolMap {
    pub id: Uuid,
    pub slot_id: Option<Uuid>,
    pub position: i32,
    pub mods: String,
    pub beatmap_id: i64,
    pub beatmapset_id: i64,
    pub artist: String,
    pub title: String,
    pub version: String,
    pub creator: Option<String>,
    pub star_rating: f64,
    pub bpm: f64,
    pub total_length: i32,
    pub cs: f64,
    pub ar: f64,
    pub od: f64,
    // The map under HR (nomod maps only), for freemod picks.
    pub hr_star_rating: Option<f64>,
    pub hr_cs: Option<f64>,
    pub hr_ar: Option<f64>,
    pub hr_od: Option<f64>,
    pub mode: String,
    pub cover_url: Option<String>,
    pub public_notes: String,
    pub editor_notes: String,
    // Its CUSTOM / ORIGINAL tag; None for a map from the osu! catalogue as it is.
    pub origin: Option<MapOrigin>,
}

// Public view of a pool map — the same, minus the editor notes.
#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct PublicPoolMap {
    pub id: Uuid,
    pub slot_id: Option<Uuid>,
    pub position: i32,
    pub mods: String,
    pub beatmap_id: i64,
    pub beatmapset_id: i64,
    pub artist: String,
    pub title: String,
    pub version: String,
    pub creator: Option<String>,
    pub star_rating: f64,
    pub bpm: f64,
    pub total_length: i32,
    pub cs: f64,
    pub ar: f64,
    pub od: f64,
    // The map under HR (nomod maps only), for freemod picks.
    pub hr_star_rating: Option<f64>,
    pub hr_cs: Option<f64>,
    pub hr_ar: Option<f64>,
    pub hr_od: Option<f64>,
    pub mode: String,
    pub cover_url: Option<String>,
    pub public_notes: String,
    // Its CUSTOM / ORIGINAL tag; None for a map from the osu! catalogue as it is.
    pub origin: Option<MapOrigin>,
}

// The mod-adjusted stats locked onto a map when it's added to the pool.
pub struct ModStats {
    pub star_rating: f64,
    pub ar: f64,
    pub od: f64,
    pub cs: f64,
    pub bpm: f64,
    pub total_length: i32,
    // Only for a nomod map: the same map under HR.
    pub hr: Option<HrStats>,
}

// The stats HR changes; BPM and length stay the map's own.
pub struct HrStats {
    pub star_rating: f64,
    pub cs: f64,
    pub ar: f64,
    pub od: f64,
}

// A new map to store in the pool: osu! metadata (from the API) + its locked mod stats.
pub struct NewPoolMap {
    pub beatmap_id: i64,
    pub beatmapset_id: i64,
    pub artist: String,
    pub title: String,
    pub version: String,
    pub creator: Option<String>,
    pub mode: String,
    pub cover_url: Option<String>,
    pub mods: String,
    pub stats: ModStats,
}

// Everything the editor needs for one stage: its categories, plus every relevant map
// (the global generic pool + this stage's categorised maps).
#[derive(Debug, Serialize)]
pub struct StageDetail {
    #[serde(flatten)]
    pub stage: Stage,
    pub categories: Vec<Category>,
    pub slots: Vec<Slot>,
    pub maps: Vec<PoolMap>,
}

// Read-only view of a published stage for the public page: categories + their slots
// (no editor notes) + their maps (no editor notes), no generic pool.
#[derive(Debug, Serialize)]
pub struct PublicStageDetail {
    #[serde(flatten)]
    pub stage: Stage,
    pub categories: Vec<Category>,
    pub slots: Vec<PublicSlot>,
    pub maps: Vec<PublicPoolMap>,
}

// Holds the stage while an import places maps in it, so two imports don't both add the
// same missing category or slot.
pub async fn lock_stage(conn: &mut PgConnection, id: Uuid) -> sqlx::Result<Option<Uuid>> {
    sqlx::query_scalar::<_, Uuid>("SELECT id FROM stages WHERE id = $1 FOR UPDATE")
        .bind(id)
        .fetch_optional(conn)
        .await
}

// ---------- categories ----------

pub async fn list_categories(
    db: impl PgExecutor<'_>,
    stage_id: Uuid,
) -> sqlx::Result<Vec<Category>> {
    sqlx::query_as::<_, Category>(
        "SELECT id, stage_id, name, abbreviation, kind, position, color FROM stage_categories \
         WHERE stage_id = $1 ORDER BY position, created_at",
    )
    .bind(stage_id)
    .fetch_all(db)
    .await
}

pub async fn create_category(
    db: impl PgExecutor<'_>,
    stage_id: Uuid,
    name: &str,
    abbreviation: &str,
    kind: CategoryKind,
) -> sqlx::Result<Category> {
    sqlx::query_as::<_, Category>(
        r#"
        INSERT INTO stage_categories (stage_id, name, abbreviation, kind, position)
        VALUES ($1, $2, $3, $4, (SELECT COALESCE(MAX(position), -1) + 1 FROM stage_categories WHERE stage_id = $1))
        RETURNING id, stage_id, name, abbreviation, kind, position, color
        "#,
    )
    .bind(stage_id)
    .bind(name)
    .bind(abbreviation)
    .bind(kind)
    .fetch_one(db)
    .await
}

// What a category edit changes; each field only when Some(..).
pub struct CategoryEdit<'a> {
    pub name: Option<&'a str>,
    pub abbreviation: Option<&'a str>,
    pub kind: Option<CategoryKind>,
    pub color: Option<&'a str>,
}

pub async fn update_category(
    pool: &PgPool,
    id: Uuid,
    edit: &CategoryEdit<'_>,
) -> sqlx::Result<Category> {
    sqlx::query_as::<_, Category>(
        "UPDATE stage_categories SET name = COALESCE($2, name), \
         abbreviation = COALESCE($3, abbreviation), kind = COALESCE($4, kind), \
         color = COALESCE($5, color), updated_at = now() WHERE id = $1 \
         RETURNING id, stage_id, name, abbreviation, kind, position, color",
    )
    .bind(id)
    .bind(edit.name)
    .bind(edit.abbreviation)
    .bind(edit.kind)
    .bind(edit.color)
    .fetch_one(pool)
    .await
}

// Whether another category of the stage already has this short name: two would give
// their slots the same labels.
pub async fn abbreviation_taken(
    pool: &PgPool,
    stage_id: Uuid,
    abbreviation: &str,
    except: Option<Uuid>,
) -> sqlx::Result<bool> {
    sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM stage_categories WHERE stage_id = $1 \
         AND abbreviation = $2 AND id IS DISTINCT FROM $3)",
    )
    .bind(stage_id)
    .bind(abbreviation)
    .bind(except)
    .fetch_one(pool)
    .await
}

// The stage a category belongs to.
pub async fn category_stage(pool: &PgPool, id: Uuid) -> sqlx::Result<Option<Uuid>> {
    sqlx::query_scalar("SELECT stage_id FROM stage_categories WHERE id = $1")
        .bind(id)
        .fetch_optional(pool)
        .await
}

// Sets each category's position to its index in `ids` (see reorder_stages).
pub async fn reorder_categories(pool: &PgPool, ids: &[Uuid]) -> sqlx::Result<()> {
    sqlx::query(
        "UPDATE stage_categories c SET position = v.ord - 1, updated_at = now() \
         FROM unnest($1::uuid[]) WITH ORDINALITY AS v(id, ord) WHERE c.id = v.id",
    )
    .bind(ids)
    .execute(pool)
    .await?;
    Ok(())
}

// Deletes a category. Its maps fall back to the generic pool via the ON DELETE SET
// NULL foreign key, and its slots are removed via ON DELETE CASCADE.
pub async fn delete_category(pool: &PgPool, id: Uuid) -> sqlx::Result<()> {
    sqlx::query("DELETE FROM stage_categories WHERE id = $1")
        .bind(id)
        .execute(pool)
        .await?;
    Ok(())
}

// ---------- category slots ----------

// Slots for every category in a stage (editors — includes notes).
pub async fn list_slots(db: impl PgExecutor<'_>, stage_id: Uuid) -> sqlx::Result<Vec<Slot>> {
    sqlx::query_as::<_, Slot>(
        "SELECT s.id, s.category_id, s.position, s.editor_notes FROM category_slots s \
         JOIN stage_categories c ON c.id = s.category_id \
         WHERE c.stage_id = $1 ORDER BY s.position, s.created_at",
    )
    .bind(stage_id)
    .fetch_all(db)
    .await
}

// Slots for every category in a stage (public — no notes).
pub async fn list_public_slots(pool: &PgPool, stage_id: Uuid) -> sqlx::Result<Vec<PublicSlot>> {
    sqlx::query_as::<_, PublicSlot>(
        "SELECT s.id, s.category_id, s.position FROM category_slots s \
         JOIN stage_categories c ON c.id = s.category_id \
         WHERE c.stage_id = $1 ORDER BY s.position, s.created_at",
    )
    .bind(stage_id)
    .fetch_all(pool)
    .await
}

pub async fn add_slot(db: impl PgExecutor<'_>, category_id: Uuid) -> sqlx::Result<Slot> {
    sqlx::query_as::<_, Slot>(
        r#"
        INSERT INTO category_slots (category_id, position)
        VALUES ($1, (SELECT COALESCE(MAX(position), -1) + 1 FROM category_slots WHERE category_id = $1))
        RETURNING id, category_id, position, editor_notes
        "#,
    )
    .bind(category_id)
    .fetch_one(db)
    .await
}

pub async fn update_slot_notes(pool: &PgPool, id: Uuid, notes: &str) -> sqlx::Result<Slot> {
    sqlx::query_as::<_, Slot>(
        "UPDATE category_slots SET editor_notes = $2, updated_at = now() \
         WHERE id = $1 RETURNING id, category_id, position, editor_notes",
    )
    .bind(id)
    .bind(notes)
    .fetch_one(pool)
    .await
}

pub async fn delete_slot(pool: &PgPool, id: Uuid) -> sqlx::Result<()> {
    sqlx::query("DELETE FROM category_slots WHERE id = $1")
        .bind(id)
        .execute(pool)
        .await?;
    Ok(())
}

// ---------- pool maps ----------

// Adds a map (osu! metadata + mods with locked stats) to the generic pool. Returns its id.
pub async fn add_pool_map(
    db: impl PgExecutor<'_>,
    m: &NewPoolMap,
    added_by: Uuid,
) -> sqlx::Result<Uuid> {
    let hr = m.stats.hr.as_ref();
    sqlx::query_scalar::<_, Uuid>(
        r#"
        INSERT INTO pool_maps
            (beatmap_id, beatmapset_id, artist, title, version, creator, mode, cover_url,
             mods, added_by, position,
             star_rating, ar, od, cs, bpm, total_length,
             hr_star_rating, hr_cs, hr_ar, hr_od)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
                (SELECT COALESCE(MAX(position), -1) + 1 FROM pool_maps WHERE slot_id IS NULL),
                $11, $12, $13, $14, $15, $16, $17, $18, $19, $20)
        RETURNING id
        "#,
    )
    .bind(m.beatmap_id)
    .bind(m.beatmapset_id)
    .bind(&m.artist)
    .bind(&m.title)
    .bind(&m.version)
    .bind(&m.creator)
    .bind(&m.mode)
    .bind(&m.cover_url)
    .bind(&m.mods)
    .bind(added_by)
    .bind(m.stats.star_rating)
    .bind(m.stats.ar)
    .bind(m.stats.od)
    .bind(m.stats.cs)
    .bind(m.stats.bpm)
    .bind(m.stats.total_length)
    .bind(hr.map(|h| h.star_rating))
    .bind(hr.map(|h| h.cs))
    .bind(hr.map(|h| h.ar))
    .bind(hr.map(|h| h.od))
    .fetch_one(db)
    .await
}

// Replaces a map's locked stats with freshly resolved ones (the editor's "recompute").
pub async fn update_pool_map_stats(pool: &PgPool, id: Uuid, stats: &ModStats) -> sqlx::Result<()> {
    let hr = stats.hr.as_ref();
    sqlx::query(
        r#"
        UPDATE pool_maps
        SET star_rating = $2, ar = $3, od = $4, cs = $5, bpm = $6, total_length = $7,
            hr_star_rating = $8, hr_cs = $9, hr_ar = $10, hr_od = $11
        WHERE id = $1
        "#,
    )
    .bind(id)
    .bind(stats.star_rating)
    .bind(stats.ar)
    .bind(stats.od)
    .bind(stats.cs)
    .bind(stats.bpm)
    .bind(stats.total_length)
    .bind(hr.map(|h| h.star_rating))
    .bind(hr.map(|h| h.cs))
    .bind(hr.map(|h| h.ar))
    .bind(hr.map(|h| h.od))
    .execute(pool)
    .await?;
    Ok(())
}

pub async fn get_pool_map(pool: &PgPool, id: Uuid) -> sqlx::Result<Option<PoolMap>> {
    sqlx::query_as::<_, PoolMap>(
        r#"
        SELECT pm.id, pm.slot_id, pm.position, pm.mods,
               pm.beatmap_id, pm.beatmapset_id, pm.artist, pm.title, pm.version, pm.creator,
               pm.mode, pm.cover_url,
               pm.star_rating, pm.bpm, pm.total_length, pm.cs, pm.ar, pm.od,
               pm.hr_star_rating, pm.hr_cs, pm.hr_ar, pm.hr_od,
               pm.public_notes, pm.editor_notes, pm.origin
        FROM pool_maps pm
        WHERE pm.id = $1
        "#,
    )
    .bind(id)
    .fetch_optional(pool)
    .await
}

// Maps the editor shows for a stage: the global generic pool (slot_id NULL) plus the
// maps assigned to this stage's slots.
pub async fn list_stage_maps(pool: &PgPool, stage_id: Uuid) -> sqlx::Result<Vec<PoolMap>> {
    sqlx::query_as::<_, PoolMap>(
        r#"
        SELECT pm.id, pm.slot_id, pm.position, pm.mods,
               pm.beatmap_id, pm.beatmapset_id, pm.artist, pm.title, pm.version, pm.creator,
               pm.mode, pm.cover_url,
               pm.star_rating, pm.bpm, pm.total_length, pm.cs, pm.ar, pm.od,
               pm.hr_star_rating, pm.hr_cs, pm.hr_ar, pm.hr_od,
               pm.public_notes, pm.editor_notes, pm.origin
        FROM pool_maps pm
        WHERE pm.slot_id IS NULL OR pm.slot_id IN (
            SELECT s.id FROM category_slots s JOIN stage_categories c ON c.id = s.category_id
            WHERE c.stage_id = $1)
        ORDER BY pm.slot_id NULLS FIRST, pm.position, pm.created_at
        "#,
    )
    .bind(stage_id)
    .fetch_all(pool)
    .await
}

// Maps the public page shows for a (published) stage: only the ones assigned to slots,
// and without editor notes.
pub async fn list_public_maps(pool: &PgPool, stage_id: Uuid) -> sqlx::Result<Vec<PublicPoolMap>> {
    sqlx::query_as::<_, PublicPoolMap>(
        r#"
        SELECT pm.id, pm.slot_id, pm.position, pm.mods,
               pm.beatmap_id, pm.beatmapset_id, pm.artist, pm.title, pm.version, pm.creator,
               pm.mode, pm.cover_url,
               pm.star_rating, pm.bpm, pm.total_length, pm.cs, pm.ar, pm.od,
               pm.hr_star_rating, pm.hr_cs, pm.hr_ar, pm.hr_od,
               pm.public_notes, pm.origin
        FROM pool_maps pm
        WHERE pm.slot_id IN (
            SELECT s.id FROM category_slots s JOIN stage_categories c ON c.id = s.category_id
            WHERE c.stage_id = $1)
        ORDER BY pm.position, pm.created_at
        "#,
    )
    .bind(stage_id)
    .fetch_all(pool)
    .await
}

// Updates a map's notes; each field is only changed when Some(..) is passed.
pub async fn update_map_notes(
    pool: &PgPool,
    id: Uuid,
    public_notes: Option<&str>,
    editor_notes: Option<&str>,
) -> sqlx::Result<PoolMap> {
    sqlx::query("UPDATE pool_maps SET public_notes = COALESCE($2, public_notes), editor_notes = COALESCE($3, editor_notes) WHERE id = $1")
        .bind(id)
        .bind(public_notes)
        .bind(editor_notes)
        .execute(pool)
        .await?;
    get_pool_map(pool, id)
        .await?
        .ok_or(sqlx::Error::RowNotFound)
}

// Sets a map's tag (custom, original or neither); None when there's no such map.
pub async fn set_map_origin(
    pool: &PgPool,
    id: Uuid,
    origin: Option<MapOrigin>,
) -> sqlx::Result<Option<PoolMap>> {
    let result = sqlx::query("UPDATE pool_maps SET origin = $2 WHERE id = $1")
        .bind(id)
        .bind(origin)
        .execute(pool)
        .await?;
    if result.rows_affected() == 0 {
        return Ok(None);
    }
    get_pool_map(pool, id).await
}

// Assigns a map to a slot, or back to the generic pool (None). Since a slot holds at
// most one map, assigning first evicts whatever occupied the target slot back to the
// generic pool.
pub async fn move_pool_map(
    conn: &mut PgConnection,
    id: Uuid,
    slot_id: Option<Uuid>,
) -> sqlx::Result<()> {
    if let Some(target) = slot_id {
        sqlx::query("UPDATE pool_maps SET slot_id = NULL WHERE slot_id = $1 AND id <> $2")
            .bind(target)
            .bind(id)
            .execute(&mut *conn)
            .await?;
    }
    sqlx::query(
        r#"
        UPDATE pool_maps
        SET slot_id = $2,
            position = COALESCE((SELECT MAX(position) + 1 FROM pool_maps WHERE slot_id IS NULL), 0)
        WHERE id = $1
        "#,
    )
    .bind(id)
    .bind(slot_id)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

pub async fn delete_pool_map(pool: &PgPool, id: Uuid) -> sqlx::Result<()> {
    sqlx::query("DELETE FROM pool_maps WHERE id = $1")
        .bind(id)
        .execute(pool)
        .await?;
    Ok(())
}
