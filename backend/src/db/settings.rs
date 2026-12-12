use serde::{Deserialize, Serialize};
use sqlx::{PgExecutor, PgPool};
use time::OffsetDateTime;

// A public page whose top bar link the hosts open when the tournament gets there; until
// then the link is greyed out. Named as the frontend's routes are.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, sqlx::Type)]
#[sqlx(type_name = "public_page", rename_all = "snake_case")]
#[serde(rename_all = "snake_case")]
pub enum PublicPage {
    Mappool,
    Qualifiers,
    Bracket,
    Stats,
    Pickem,
}

pub async fn open_pages(pool: &PgPool) -> sqlx::Result<Vec<PublicPage>> {
    sqlx::query_scalar("SELECT open_pages FROM app_settings")
        .fetch_one(pool)
        .await
}

// Opens or locks one page; returns the open pages after it.
pub async fn set_page_open(
    pool: &PgPool,
    page: PublicPage,
    open: bool,
) -> sqlx::Result<Vec<PublicPage>> {
    sqlx::query_scalar(
        r#"
        UPDATE app_settings
        SET open_pages = CASE
            WHEN $2 THEN array_append(array_remove(open_pages, $1), $1)
            ELSE array_remove(open_pages, $1)
        END
        RETURNING open_pages
        "#,
    )
    .bind(page)
    .bind(open)
    .fetch_one(pool)
    .await
}

pub async fn ranks_updated_at(pool: &PgPool) -> sqlx::Result<Option<OffsetDateTime>> {
    sqlx::query_scalar("SELECT ranks_updated_at FROM app_settings")
        .fetch_one(pool)
        .await
}

pub async fn touch_ranks_updated_at(pool: &PgPool) -> sqlx::Result<OffsetDateTime> {
    sqlx::query_scalar(
        "UPDATE app_settings SET ranks_updated_at = now() RETURNING ranks_updated_at",
    )
    .fetch_one(pool)
    .await
}

// FOR SHARE makes a concurrent freeze wait for a transaction that read the flag,
// so no team can form after the freeze commits.
pub async fn teams_frozen(ex: impl PgExecutor<'_>) -> sqlx::Result<bool> {
    sqlx::query_scalar("SELECT teams_frozen FROM app_settings FOR SHARE")
        .fetch_one(ex)
        .await
}

pub async fn set_teams_frozen(pool: &PgPool, frozen: bool) -> sqlx::Result<()> {
    sqlx::query("UPDATE app_settings SET teams_frozen = $1")
        .bind(frozen)
        .execute(pool)
        .await?;
    Ok(())
}
