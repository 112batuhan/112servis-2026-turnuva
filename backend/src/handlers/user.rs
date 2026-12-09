use axum::{extract::State, response::IntoResponse, routing::get, Json, Router};
use serde::Serialize;

use crate::{
    application::{self, Standing},
    auth::AuthUser,
    db::{self, user::UserProfile},
    error::{AppError, AuthError},
    AppState,
};

// Routes under the `/api` nest.
pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/me", get(me))
        .route("/public/staff", get(list_public_staff))
}

#[derive(Debug, Serialize)]
struct Me {
    #[serde(flatten)]
    profile: UserProfile,
    // Whether the rules leave them a staff role to apply for (application.rs), which puts
    // the application page in the top bar.
    can_apply: bool,
}

// GET /api/me — returns the caller's profile.
async fn me(State(state): State<AppState>, user: AuthUser) -> Result<impl IntoResponse, AppError> {
    let profile = db::user::find_user(&state.db, user.id)
        .await?
        .ok_or(AuthError::Unauthenticated)?;
    let standing = match db::applications::team_standing(&state.db, user.id).await? {
        Some(team) => Standing::of(true, team.eliminated),
        None => Standing::NoTeam,
    };
    let can_apply = application::can_apply(&profile.osu.roles, profile.ban.is_some(), standing);
    Ok(Json(Me { profile, can_apply }))
}

// GET /api/public/staff — everyone holding a staff role, with their Discord.
async fn list_public_staff(State(state): State<AppState>) -> Result<impl IntoResponse, AppError> {
    Ok(Json(db::user::list_staff(&state.db).await?))
}
