//! Applying to join the staff (`/apply`) and the hosts' verdicts (`/admin/applications`).
//! Who may hold which role is `application.rs`.

use axum::{
    extract::{Path, State},
    http::StatusCode,
    response::IntoResponse,
    routing::{delete, get, post},
    Json, Router,
};
use serde::{Deserialize, Serialize};
use time::OffsetDateTime;
use uuid::Uuid;

use super::require_in_server;
use crate::{
    application::{self, Standing, APPLICABLE},
    auth::AuthUser,
    db::{
        self,
        applications::{AdminApplicationRow, ApplicationStatus, OwnApplication},
    },
    error::{AppError, ApplicationError, GeneralError},
    role::{self, Role},
    AppState,
};

// Routes under the `/api` nest.
pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/applications", get(list_all).post(apply))
        .route("/applications/mine", get(mine))
        .route("/applications/{id}", delete(withdraw))
        .route("/applications/{id}/accept", post(accept))
        .route("/applications/{id}/reject", post(reject))
}

const MESSAGE_MAX: usize = 1000;

// Where the caller stands on one role.
#[derive(Debug, Serialize)]
#[serde(rename_all = "snake_case")]
enum RoleState {
    // They can apply for it.
    Open,
    // They hold it already.
    Held,
    // Their application for it is waiting for the hosts.
    Pending,
    // The rules keep them from it now (`blocked` says why).
    Blocked,
}

#[derive(Debug, Serialize)]
struct RoleOption {
    role: Role,
    state: RoleState,
    blocked: Option<ApplicationError>,
}

#[derive(Debug, Serialize)]
struct Mine {
    standing: Standing,
    team_name: Option<String>,
    roles: Vec<RoleOption>,
    // Newest first.
    applications: Vec<OwnApplication>,
}

async fn standing_of(
    ex: impl sqlx::PgExecutor<'_>,
    user_id: Uuid,
) -> Result<(Standing, Option<String>), AppError> {
    Ok(match db::applications::team_standing(ex, user_id).await? {
        Some(team) => (Standing::of(true, team.eliminated), Some(team.team_name)),
        None => (Standing::NoTeam, None),
    })
}

// GET /api/applications/mine — the roles the caller can apply for, and their applications.
async fn mine(
    State(state): State<AppState>,
    user: AuthUser,
) -> Result<impl IntoResponse, AppError> {
    let (standing, team_name) = standing_of(&state.db, user.id).await?;
    let applications = db::applications::list_own(&state.db, user.id).await?;
    let roles = APPLICABLE
        .iter()
        .map(|&role| {
            let blocked = application::blocker(role, standing);
            let state = if user.roles.has(role) {
                RoleState::Held
            } else if applications
                .iter()
                .any(|a| a.role == role && a.status == ApplicationStatus::Pending)
            {
                RoleState::Pending
            } else if blocked.is_some() {
                RoleState::Blocked
            } else {
                RoleState::Open
            };
            RoleOption {
                role,
                state,
                blocked,
            }
        })
        .collect();
    Ok(Json(Mine {
        standing,
        team_name,
        roles,
        applications,
    }))
}

#[derive(Debug, Deserialize)]
struct ApplyBody {
    role: Role,
    message: String,
}

// POST /api/applications — applies for one role with a message to the hosts, who are told.
// Needs a linked Discord account that's still in the server.
async fn apply(
    State(state): State<AppState>,
    user: AuthUser,
    Json(body): Json<ApplyBody>,
) -> Result<impl IntoResponse, AppError> {
    user.require_not_banned()?;
    user.require_discord_verified()?;
    require_in_server(&state, user.id).await?;
    if user.roles.has(Role::Host) {
        return Err(ApplicationError::HostsDontApply.into());
    }
    if !APPLICABLE.contains(&body.role) {
        return Err(ApplicationError::NotApplicable.into());
    }
    if user.roles.has(body.role) {
        return Err(ApplicationError::AlreadyHeld.into());
    }
    let message = body.message.trim();
    if message.is_empty() || message.chars().count() > MESSAGE_MAX {
        return Err(ApplicationError::MessageLength.into());
    }

    let mut tx = state.db.begin().await?;
    let (standing, _) = standing_of(&mut *tx, user.id).await?;
    if let Some(err) = application::blocker(body.role, standing) {
        return Err(err.into());
    }
    let created = match db::applications::create(&mut tx, user.id, body.role, message).await {
        Ok(created) => created,
        Err(sqlx::Error::Database(err))
            if err.constraint() == Some("staff_applications_pending_key") =>
        {
            return Err(ApplicationError::AlreadyPending.into())
        }
        Err(err) => return Err(err.into()),
    };
    let notified = db::applications::notify_applied(&mut tx, created.id, user.id).await?;
    tx.commit().await?;
    state.live.notifications_changed(notified);
    Ok((StatusCode::CREATED, Json(created)))
}

// DELETE /api/applications/{id} — the applicant takes back a pending application; the
// hosts' notices of it go with it.
async fn withdraw(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> Result<impl IntoResponse, AppError> {
    let mut tx = state.db.begin().await?;
    let app = db::applications::lock(&mut tx, id)
        .await?
        .filter(|a| a.user_id == user.id)
        .ok_or(GeneralError::NotFound)?;
    if app.status != ApplicationStatus::Pending {
        return Err(ApplicationError::Decided.into());
    }
    let notified = db::applications::withdraw(&mut tx, id).await?;
    tx.commit().await?;
    state.live.notifications_changed(notified);
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Debug, Serialize)]
struct AdminApplication {
    id: Uuid,
    role: Role,
    message: String,
    status: ApplicationStatus,
    #[serde(with = "time::serde::rfc3339")]
    created_at: OffsetDateTime,
    #[serde(with = "time::serde::rfc3339::option")]
    decided_at: Option<OffsetDateTime>,
    decided_by_username: Option<String>,
    user_id: Uuid,
    osu_id: i64,
    username: String,
    avatar_url: String,
    country_code: Option<String>,
    global_rank: Option<i64>,
    // What they hold now.
    roles: Vec<Role>,
    discord_id: Option<String>,
    discord_username: Option<String>,
    // Null until the bot has checked, or while it's off.
    in_guild: Option<bool>,
    team_id: Option<Uuid>,
    team_name: Option<String>,
    standing: Standing,
    banned: bool,
    // While pending: what keeps accepting it from going through now.
    blocked: Option<ApplicationError>,
}

impl AdminApplication {
    fn from_row(row: AdminApplicationRow) -> Self {
        let standing = Standing::of(row.team_id.is_some(), row.eliminated);
        let blocked = (row.status == ApplicationStatus::Pending)
            .then(|| application::blocker(row.role, standing))
            .flatten();
        Self {
            id: row.id,
            role: row.role,
            message: row.message,
            status: row.status,
            created_at: row.created_at,
            decided_at: row.decided_at,
            decided_by_username: row.decided_by_username,
            user_id: row.user_id,
            osu_id: row.osu_id,
            username: row.username,
            avatar_url: row.avatar_url,
            country_code: row.country_code,
            global_rank: row.global_rank,
            roles: row.roles,
            discord_id: row.discord_id,
            discord_username: row.discord_username,
            in_guild: row.in_guild,
            team_id: row.team_id,
            team_name: row.team_name,
            standing,
            banned: row.banned,
            blocked,
        }
    }
}

// GET /api/applications — host-only. Every application: the pending ones first, in the
// order they came, then the answered ones.
async fn list_all(
    State(state): State<AppState>,
    user: AuthUser,
) -> Result<impl IntoResponse, AppError> {
    user.require_role(Role::Host)?;
    let rows = db::applications::list_all(&state.db).await?;
    Ok(Json(
        rows.into_iter()
            .map(AdminApplication::from_row)
            .collect::<Vec<_>>(),
    ))
}

// POST /api/applications/{id}/accept — host-only. Gives the applicant the role and tells
// them, provided the rules still let them hold it (their team may have formed or gone out
// since they applied).
async fn accept(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> Result<impl IntoResponse, AppError> {
    user.require_role(Role::Host)?;
    let mut tx = state.db.begin().await?;
    let app = db::applications::lock(&mut tx, id)
        .await?
        .ok_or(GeneralError::NotFound)?;
    if app.status != ApplicationStatus::Pending {
        return Err(ApplicationError::Decided.into());
    }
    let mut roles = db::applications::lock_roles(&mut tx, app.user_id)
        .await?
        .ok_or(GeneralError::NotFound)?;
    let (standing, _) = standing_of(&mut *tx, app.user_id).await?;
    if let Some(err) = application::blocker(app.role, standing) {
        return Err(err.into());
    }
    roles.push(app.role);
    let roles = role::normalize(roles);
    db::applications::set_roles(&mut tx, app.user_id, &roles).await?;
    let notified =
        db::applications::decide(&mut tx, id, ApplicationStatus::Accepted, user.id).await?;
    tx.commit().await?;
    // As after any role change (admin.rs's set_roles): the bots go by roles, and the user's
    // open sockets check what they may hear again.
    state.bancho.resync();
    state.live.user_changed(app.user_id);
    state.live.notifications_changed(notified);
    Ok(StatusCode::NO_CONTENT)
}

// POST /api/applications/{id}/reject — host-only. Turns it down and tells the applicant.
async fn reject(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> Result<impl IntoResponse, AppError> {
    user.require_role(Role::Host)?;
    let mut tx = state.db.begin().await?;
    let app = db::applications::lock(&mut tx, id)
        .await?
        .ok_or(GeneralError::NotFound)?;
    if app.status != ApplicationStatus::Pending {
        return Err(ApplicationError::Decided.into());
    }
    let notified =
        db::applications::decide(&mut tx, id, ApplicationStatus::Rejected, user.id).await?;
    tx.commit().await?;
    state.live.notifications_changed(notified);
    Ok(StatusCode::NO_CONTENT)
}
