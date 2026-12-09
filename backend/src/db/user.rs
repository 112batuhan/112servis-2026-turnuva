use serde::Serialize;
use sqlx::PgPool;
use time::OffsetDateTime;
use uuid::Uuid;

use super::ban::Ban;
use crate::{discord_api::user::DiscordProfile, osu_api::user::OsuProfile, role::Role};

// A row in the osu_users table.
#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct OsuUser {
    pub id: Uuid,
    pub osu_id: i64,
    pub username: String,
    pub avatar_url: String,
    pub country_code: Option<String>,
    pub global_rank: Option<i64>,
    pub country_rank: Option<i64>,
    pub badge_count: i32,
    pub roles: Vec<Role>,
    #[serde(with = "time::serde::rfc3339")]
    pub created_at: OffsetDateTime,
    #[serde(with = "time::serde::rfc3339")]
    pub updated_at: OffsetDateTime,
}

// A row in the discord_accounts table, linked to an osu_users row.
#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct DiscordAccount {
    pub id: Uuid,
    pub osu_user_id: Uuid,
    pub discord_id: String,
    pub username: String,
    pub avatar: Option<String>,
    // Whether the account is in the tournament's Discord server; null until the bot
    // has checked.
    pub in_guild: Option<bool>,
    #[serde(with = "time::serde::rfc3339")]
    pub created_at: OffsetDateTime,
    #[serde(with = "time::serde::rfc3339")]
    pub updated_at: OffsetDateTime,
}

// What find_user sends back to the frontend: the osu! profile plus an optional linked
// Discord account, and their ban if the hosts banned them.
#[derive(Debug, Serialize)]
pub struct UserProfile {
    #[serde(flatten)]
    pub osu: OsuUser,
    pub discord: Option<DiscordAccount>,
    pub ban: Option<Ban>,
}

// Creates a user on first osu! login, or refreshes their profile on later logins (and
// from the hosts' badge check). While teams are frozen an existing user's rank and badges
// are kept; badges osu! left out of the profile keep the stored count.
pub async fn upsert_osu_user(pool: &PgPool, profile: &OsuProfile) -> sqlx::Result<OsuUser> {
    sqlx::query_as::<_, OsuUser>(
        r#"
        INSERT INTO osu_users (osu_id, username, avatar_url, country_code, global_rank, country_rank,
                               rank_updated_at, badge_count, badges_updated_at)
        VALUES ($1, $2, $3, $4, $5, $6, now(), COALESCE($7, 0),
                CASE WHEN $7 IS NULL THEN NULL ELSE now() END)
        ON CONFLICT (osu_id) DO UPDATE
        SET username = EXCLUDED.username,
            avatar_url = EXCLUDED.avatar_url,
            country_code = EXCLUDED.country_code,
            global_rank = CASE WHEN (SELECT teams_frozen FROM app_settings)
                THEN osu_users.global_rank ELSE EXCLUDED.global_rank END,
            country_rank = EXCLUDED.country_rank,
            rank_updated_at = CASE WHEN (SELECT teams_frozen FROM app_settings)
                THEN osu_users.rank_updated_at ELSE now() END,
            badge_count = CASE WHEN (SELECT teams_frozen FROM app_settings) OR $7 IS NULL
                THEN osu_users.badge_count ELSE $7 END,
            badges_updated_at = CASE WHEN (SELECT teams_frozen FROM app_settings) OR $7 IS NULL
                THEN osu_users.badges_updated_at ELSE now() END,
            updated_at = now()
        RETURNING *
        "#,
    )
    .bind(profile.id)
    .bind(&profile.username)
    .bind(&profile.avatar_url)
    .bind(&profile.country_code)
    .bind(profile.statistics.global_rank)
    .bind(profile.statistics.country_rank)
    .bind(profile.tournament_badges())
    .fetch_one(pool)
    .await
}

// Attaches a Discord profile to an already-existing osu! user, replacing any previous link.
pub async fn link_discord(
    pool: &PgPool,
    osu_user_id: Uuid,
    profile: &DiscordProfile,
) -> sqlx::Result<DiscordAccount> {
    sqlx::query_as::<_, DiscordAccount>(
        r#"
        INSERT INTO discord_accounts (osu_user_id, discord_id, username, avatar)
        VALUES ($1, $2, $3, $4)
        ON CONFLICT (osu_user_id) DO UPDATE
        SET discord_id = EXCLUDED.discord_id,
            username = EXCLUDED.username,
            avatar = EXCLUDED.avatar,
            updated_at = now()
        RETURNING *
        "#,
    )
    .bind(osu_user_id)
    .bind(&profile.id)
    .bind(&profile.username)
    .bind(&profile.avatar)
    .fetch_one(pool)
    .await
}

// Looks up a user by internal id, joining in their linked Discord account if any.
pub async fn find_user(pool: &PgPool, user_id: Uuid) -> sqlx::Result<Option<UserProfile>> {
    let Some(osu) = sqlx::query_as::<_, OsuUser>("SELECT * FROM osu_users WHERE id = $1")
        .bind(user_id)
        .fetch_optional(pool)
        .await?
    else {
        return Ok(None);
    };

    let discord = sqlx::query_as::<_, DiscordAccount>(
        "SELECT * FROM discord_accounts WHERE osu_user_id = $1",
    )
    .bind(user_id)
    .fetch_optional(pool)
    .await?;
    let ban = super::ban::find(pool, user_id).await?;

    Ok(Some(UserProfile { osu, discord, ban }))
}

// A user's osu! username.
pub async fn find_username(pool: &PgPool, user_id: Uuid) -> sqlx::Result<Option<String>> {
    sqlx::query_scalar::<_, String>("SELECT username FROM osu_users WHERE id = $1")
        .bind(user_id)
        .fetch_optional(pool)
        .await
}

// One person on the public staff page: everyone holding at least one role, with their linked
// Discord. Staff Discord accounts are public on purpose (players contact staff there); players'
// accounts stay staff-only.
#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct StaffMember {
    pub id: Uuid,
    pub osu_id: i64,
    pub username: String,
    pub avatar_url: String,
    pub country_code: Option<String>,
    pub roles: Vec<Role>,
    pub discord_id: Option<String>,
    pub discord_username: Option<String>,
}

pub async fn list_staff(pool: &PgPool) -> sqlx::Result<Vec<StaffMember>> {
    sqlx::query_as::<_, StaffMember>(
        r#"
        SELECT o.id, o.osu_id, o.username, o.avatar_url, o.country_code, o.roles,
               d.discord_id, d.username AS discord_username
        FROM osu_users o
        LEFT JOIN discord_accounts d ON d.osu_user_id = o.id
        WHERE cardinality(o.roles) > 0
        ORDER BY lower(o.username)
        "#,
    )
    .fetch_all(pool)
    .await
}
