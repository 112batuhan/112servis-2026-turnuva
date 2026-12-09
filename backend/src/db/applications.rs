//! Staff applications (`staff_applications`, migration 0074) and the notifications about
//! them. Every write that adds or drops notifications returns their recipients, for
//! `Live::notifications_changed`.

use serde::{Deserialize, Serialize};
use sqlx::{PgConnection, PgExecutor, PgPool};
use time::OffsetDateTime;
use uuid::Uuid;

use crate::role::Role;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, sqlx::Type)]
#[sqlx(type_name = "application_status", rename_all = "snake_case")]
#[serde(rename_all = "snake_case")]
pub enum ApplicationStatus {
    Pending,
    Accepted,
    Rejected,
}

// The team a user plays in, and whether it's out of the tournament.
#[derive(Debug, sqlx::FromRow)]
pub struct TeamStanding {
    pub team_name: String,
    pub eliminated: bool,
}

pub async fn team_standing(
    ex: impl PgExecutor<'_>,
    user_id: Uuid,
) -> sqlx::Result<Option<TeamStanding>> {
    sqlx::query_as::<_, TeamStanding>(
        r#"
        SELECT t.name AS team_name, team_eliminated(t.id) AS eliminated
        FROM team_members tm
        JOIN teams t ON t.id = tm.team_id
        WHERE tm.user_id = $1
        "#,
    )
    .bind(user_id)
    .fetch_optional(ex)
    .await
}

// One of the applicant's own applications.
#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct OwnApplication {
    pub id: Uuid,
    pub role: Role,
    pub message: String,
    pub status: ApplicationStatus,
    #[serde(with = "time::serde::rfc3339")]
    pub created_at: OffsetDateTime,
    #[serde(with = "time::serde::rfc3339::option")]
    pub decided_at: Option<OffsetDateTime>,
}

// A user's applications, newest first.
pub async fn list_own(pool: &PgPool, user_id: Uuid) -> sqlx::Result<Vec<OwnApplication>> {
    sqlx::query_as::<_, OwnApplication>(
        r#"
        SELECT id, role, message, status, created_at, decided_at
        FROM staff_applications
        WHERE user_id = $1
        ORDER BY created_at DESC, id
        "#,
    )
    .bind(user_id)
    .fetch_all(pool)
    .await
}

// Fails on `staff_applications_pending_key` when they already have one pending for the role.
pub async fn create(
    conn: &mut PgConnection,
    user_id: Uuid,
    role: Role,
    message: &str,
) -> sqlx::Result<OwnApplication> {
    sqlx::query_as::<_, OwnApplication>(
        r#"
        INSERT INTO staff_applications (user_id, role, message)
        VALUES ($1, $2, $3)
        RETURNING id, role, message, status, created_at, decided_at
        "#,
    )
    .bind(user_id)
    .bind(role)
    .bind(message)
    .fetch_one(conn)
    .await
}

// Tells every host that the applicant (the actor) applied.
pub async fn notify_applied(
    conn: &mut PgConnection,
    application_id: Uuid,
    applicant_id: Uuid,
) -> sqlx::Result<Vec<Uuid>> {
    sqlx::query_scalar(
        r#"
        INSERT INTO notifications (user_id, kind, application_id, actor_id)
        SELECT h.id, 'staff_application'::notification_kind, $1, $2
        FROM osu_users h
        WHERE 'host' = ANY(h.roles) AND h.id <> $2
        RETURNING user_id
        "#,
    )
    .bind(application_id)
    .bind(applicant_id)
    .fetch_all(conn)
    .await
}

// An application as deciding or withdrawing it reads it, under a row lock.
#[derive(Debug, sqlx::FromRow)]
pub struct ApplicationLock {
    pub user_id: Uuid,
    pub role: Role,
    pub status: ApplicationStatus,
}

pub async fn lock(conn: &mut PgConnection, id: Uuid) -> sqlx::Result<Option<ApplicationLock>> {
    sqlx::query_as::<_, ApplicationLock>(
        "SELECT user_id, role, status FROM staff_applications WHERE id = $1 FOR UPDATE",
    )
    .bind(id)
    .fetch_optional(conn)
    .await
}

// Deletes a pending application and the hosts' notices of it, returning those hosts.
pub async fn withdraw(conn: &mut PgConnection, id: Uuid) -> sqlx::Result<Vec<Uuid>> {
    let notified =
        sqlx::query_scalar("DELETE FROM notifications WHERE application_id = $1 RETURNING user_id")
            .bind(id)
            .fetch_all(&mut *conn)
            .await?;
    sqlx::query("DELETE FROM staff_applications WHERE id = $1 AND status = 'pending'")
        .bind(id)
        .execute(conn)
        .await?;
    Ok(notified)
}

// A user's roles, locked so an accepted role can't race another change to them.
pub async fn lock_roles(conn: &mut PgConnection, user_id: Uuid) -> sqlx::Result<Option<Vec<Role>>> {
    sqlx::query_scalar("SELECT roles FROM osu_users WHERE id = $1 FOR UPDATE")
        .bind(user_id)
        .fetch_optional(conn)
        .await
}

// Replaces a user's roles (already normalized).
pub async fn set_roles(conn: &mut PgConnection, user_id: Uuid, roles: &[Role]) -> sqlx::Result<()> {
    sqlx::query("UPDATE osu_users SET roles = $2, updated_at = now() WHERE id = $1")
        .bind(user_id)
        .bind(roles)
        .execute(conn)
        .await?;
    Ok(())
}

// Records the verdict and tells the applicant.
pub async fn decide(
    conn: &mut PgConnection,
    id: Uuid,
    status: ApplicationStatus,
    host_id: Uuid,
) -> sqlx::Result<Vec<Uuid>> {
    sqlx::query(
        r#"
        UPDATE staff_applications
        SET status = $2, decided_by = $3, decided_at = now()
        WHERE id = $1
        "#,
    )
    .bind(id)
    .bind(status)
    .bind(host_id)
    .execute(&mut *conn)
    .await?;
    sqlx::query_scalar(
        r#"
        INSERT INTO notifications (user_id, kind, application_id, actor_id)
        SELECT a.user_id,
               CASE $2 WHEN 'accepted'::application_status THEN 'application_accepted'
                       ELSE 'application_rejected' END::notification_kind,
               a.id, $3
        FROM staff_applications a
        WHERE a.id = $1
        RETURNING user_id
        "#,
    )
    .bind(id)
    .bind(status)
    .bind(host_id)
    .fetch_all(conn)
    .await
}

// An application for the hosts' list, with what they need to judge it: the applicant's
// osu! and Discord accounts, their team and whether it's out, their current roles and ban.
#[derive(Debug, sqlx::FromRow)]
pub struct AdminApplicationRow {
    pub id: Uuid,
    pub role: Role,
    pub message: String,
    pub status: ApplicationStatus,
    pub created_at: OffsetDateTime,
    pub decided_at: Option<OffsetDateTime>,
    pub decided_by_username: Option<String>,
    pub user_id: Uuid,
    pub osu_id: i64,
    pub username: String,
    pub avatar_url: String,
    pub country_code: Option<String>,
    pub global_rank: Option<i64>,
    pub roles: Vec<Role>,
    pub discord_id: Option<String>,
    pub discord_username: Option<String>,
    pub in_guild: Option<bool>,
    pub team_id: Option<Uuid>,
    pub team_name: Option<String>,
    pub eliminated: bool,
    pub banned: bool,
}

// Pending ones first, oldest first (in the order they came); then the decided ones, the
// latest verdict first.
pub async fn list_all(pool: &PgPool) -> sqlx::Result<Vec<AdminApplicationRow>> {
    sqlx::query_as::<_, AdminApplicationRow>(
        r#"
        SELECT a.id, a.role, a.message, a.status, a.created_at, a.decided_at,
               h.username AS decided_by_username,
               u.id AS user_id, u.osu_id, u.username, u.avatar_url, u.country_code,
               u.global_rank, u.roles,
               d.discord_id, d.username AS discord_username, d.in_guild,
               t.id AS team_id, t.name AS team_name,
               (t.id IS NOT NULL AND team_eliminated(t.id)) AS eliminated,
               (b.user_id IS NOT NULL) AS banned
        FROM staff_applications a
        JOIN osu_users u ON u.id = a.user_id
        LEFT JOIN discord_accounts d ON d.osu_user_id = u.id
        LEFT JOIN team_members tm ON tm.user_id = u.id
        LEFT JOIN teams t ON t.id = tm.team_id
        LEFT JOIN user_bans b ON b.user_id = u.id
        LEFT JOIN osu_users h ON h.id = a.decided_by
        ORDER BY (a.status = 'pending') DESC,
                 CASE WHEN a.status = 'pending' THEN a.created_at END ASC,
                 a.decided_at DESC, a.id
        "#,
    )
    .fetch_all(pool)
    .await
}
