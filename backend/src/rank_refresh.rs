// Keeps stored ranks in step with osu!, through the bulk users endpoint, and badge
// counts through single profiles (the bulk endpoint has no badges).
use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    time::Duration as StdDuration,
};

use serde::Serialize;
use time::{Duration, OffsetDateTime};
use uuid::Uuid;

use crate::{
    db::{self, ranks::RankChange, user::OsuUser},
    discord::jobs::Job,
    error::{AppError, TeamError},
    osu_api::{
        self,
        user::{OsuProfile, USERS_PER_REQUEST},
    },
    team_rank::{self, Standing},
    AppState,
};

// Ranks pulled more recently than this are trusted as they are.
const FRESH_FOR: Duration = Duration::minutes(10);
// How often team members are refreshed, and how often the task checks for it.
const FULL_REFRESH_EVERY: Duration = Duration::days(1);
const CHECK_INTERVAL: StdDuration = StdDuration::from_secs(60 * 60);

async fn refresh(state: &AppState, osu_ids: &[i64]) -> Result<u64, AppError> {
    if osu_ids.is_empty() {
        return Ok(0);
    }
    let token =
        osu_api::token::app_token(&state.osu_client, &state.oauth_http, &state.osu_app_token)
            .await?;
    let mut changes = Vec::new();
    for chunk in osu_ids.chunks(USERS_PER_REQUEST) {
        let users = osu_api::user::fetch_many(&state.http_client, &token, chunk).await?;
        changes.extend(db::ranks::update_from_osu(&state.db, &users).await?);
    }
    notify_over_limit(state, &changes).await;
    Ok(changes.len() as u64)
}

// Saves a single profile from osu! (signing in, the badge check), badges included, and
// tells the team if it took them over the limit.
pub async fn save_profile(state: &AppState, profile: &OsuProfile) -> Result<OsuUser, AppError> {
    let before = db::ranks::find_by_osu_id(&state.db, profile.id).await?;
    let user = db::user::upsert_osu_user(&state.db, profile).await?;
    if let Some((user_id, old_rank, old_badges)) = before {
        let change = RankChange {
            user_id,
            old_rank,
            new_rank: user.global_rank,
            old_badges,
            new_badges: user.badge_count,
        };
        notify_over_limit(state, &[change]).await;
    }
    Ok(user)
}

// Saves a profile read for another reason (the /oyuncu command) only for someone who
// already has an account, so looking a player up doesn't sign them up. A failure is only
// logged.
pub async fn save_if_known(state: &AppState, profile: &OsuProfile) {
    let result = async {
        if db::ranks::find_by_osu_id(&state.db, profile.id)
            .await?
            .is_some()
        {
            save_profile(state, profile).await?;
        }
        Ok::<_, AppError>(())
    }
    .await;
    if let Err(err) = result {
        tracing::warn!(error = ?err, osu_id = profile.id, "could not save a looked-up profile");
    }
}

// Tells a team's players and the hosts when rank or badge changes take the team over
// the limit. Only a team that was within it before counts, so a team over the limit
// isn't told again on every refresh. The member whose value rose the most is named as
// the cause. A failure is only logged: the ranks are already saved.
pub async fn notify_over_limit(state: &AppState, changes: &[RankChange]) {
    let changed: HashMap<Uuid, RankChange> = changes
        .iter()
        .filter(|c| c.old_rank != c.new_rank || c.old_badges != c.new_badges)
        .map(|c| (c.user_id, *c))
        .collect();
    if changed.is_empty() {
        return;
    }
    let result = async {
        let ids: Vec<Uuid> = changed.keys().copied().collect();
        let rows = db::ranks::team_ranks_of(&state.db, &ids).await?;
        for team in rows.chunk_by(|a, b| a.team_id == b.team_id) {
            let [a, b] = team else { continue };
            let now = |m: &db::ranks::TeamRankRow| Standing::of(m.global_rank, m.badge_count);
            let standings = |m: &db::ranks::TeamRankRow| match changed.get(&m.user_id) {
                Some(c) => (Standing::of(c.old_rank, c.old_badges), now(m)),
                None => (now(m), now(m)),
            };
            let Some(i) = over_limit_cause([standings(a), standings(b)]) else {
                continue;
            };
            let cause = [a, b][i];
            let old_rank = changed
                .get(&cause.user_id)
                .map_or(cause.global_rank, |c| c.old_rank);
            let new_rank = cause.global_rank;
            let (Some(sa), Some(sb)) = (now(a), now(b)) else {
                continue;
            };
            let team_value = team_rank::team_value(sa, sb);
            let notified = db::notifications::notify_over_limit(
                &state.db,
                a.team_id,
                cause.user_id,
                old_rank,
                new_rank,
                team_value,
            )
            .await?;
            state
                .discord
                .enqueue(
                    &state.db,
                    &[Job::RankOverLimit {
                        team_id: a.team_id,
                        user_id: cause.user_id,
                        old_rank,
                        new_rank,
                        team_value,
                    }],
                )
                .await?;
            state.live.notifications_changed(notified);
        }
        Ok::<_, sqlx::Error>(())
    }
    .await;
    if let Err(err) = result {
        tracing::error!(error = ?err, "could not send rank limit notifications");
    }
}

// Given both members' (old, new) standings, which one took the team over the limit, if
// the change did: the team must be within the limit before (or unranked) and over it
// after. Of two members who changed, it's the one whose value rose the most; one who
// gets a rank after being unranked counts as the biggest rise.
fn over_limit_cause(members: [(Option<Standing>, Option<Standing>); 2]) -> Option<usize> {
    let [(old_a, new_a), (old_b, new_b)] = members;
    let was_over = matches!((old_a, old_b), (Some(x), Some(y)) if !team_rank::is_allowed(x, y));
    let now_over = matches!((new_a, new_b), (Some(x), Some(y)) if !team_rank::is_allowed(x, y));
    if was_over || !now_over {
        return None;
    }
    let rise = |(old, new): (Option<Standing>, Option<Standing>)| match (old, new) {
        _ if old == new => f64::NEG_INFINITY,
        (Some(old), Some(new)) => team_rank::player_value(new) - team_rank::player_value(old),
        (None, Some(_)) => f64::INFINITY,
        _ => f64::NEG_INFINITY,
    };
    Some(usize::from(rise(members[1]) > rise(members[0])))
}

// Refreshes whichever of the users have a rank older than FRESH_FOR and returns
// how many changed. A failure is only logged, so callers carry on with the stored
// ranks. Frozen teams keep the ranks they were frozen with.
pub async fn refresh_stale(state: &AppState, user_ids: &[Uuid]) -> u64 {
    let result = async {
        if db::settings::teams_frozen(&state.db).await? {
            return Ok(0);
        }
        let cutoff = OffsetDateTime::now_utc() - FRESH_FOR;
        let ids = db::ranks::stale_osu_ids(&state.db, user_ids, cutoff).await?;
        refresh(state, &ids).await
    }
    .await;
    result.unwrap_or_else(|err| {
        tracing::warn!(error = ?err, "rank refresh failed, using stored ranks");
        0
    })
}

pub struct FullRefresh {
    pub updated: u64,
    pub at: OffsetDateTime,
}

// Refreshes every team member. Runs daily and from the admin panel; only one runs
// at a time.
pub async fn refresh_team_members(state: &AppState) -> Result<FullRefresh, AppError> {
    let _running = state
        .rank_refresh_lock
        .try_lock()
        .map_err(|_| TeamError::RankUpdateRunning)?;
    if db::settings::teams_frozen(&state.db).await? {
        return Err(TeamError::Frozen.into());
    }
    let ids = db::ranks::team_member_osu_ids(&state.db).await?;
    let updated = refresh(state, &ids).await?;
    let at = db::settings::touch_ranks_updated_at(&state.db).await?;
    tracing::info!("refreshed ranks of {updated} team members");
    Ok(FullRefresh { updated, at })
}

// Checks hourly whether the last full refresh is a day old, so restarts neither
// skip nor repeat it. Nothing runs while teams are frozen.
pub fn spawn_daily_refresh(state: AppState) {
    crate::supervise::spawn("daily rank refresh", move || daily_refresh(state.clone()));
}

async fn daily_refresh(state: AppState) {
    {
        let mut interval = tokio::time::interval(CHECK_INTERVAL);
        interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        loop {
            interval.tick().await;
            let due = async {
                if db::settings::teams_frozen(&state.db).await? {
                    return Ok(false);
                }
                let last = db::settings::ranks_updated_at(&state.db).await?;
                Ok::<_, sqlx::Error>(
                    last.is_none_or(|at| OffsetDateTime::now_utc() - at >= FULL_REFRESH_EVERY),
                )
            };
            let due = match due.await {
                Ok(due) => due,
                Err(err) => {
                    tracing::error!(error = ?err, "could not read the last rank refresh");
                    continue;
                }
            };
            if due {
                if let Err(err) = refresh_team_members(&state).await {
                    tracing::error!(error = ?err, "daily rank refresh failed");
                }
            }
        }
    }
}

// ---------- the badge check ----------

// The pause between two profiles, under osu!'s 60 requests a minute.
const PROFILE_GAP: StdDuration = StdDuration::from_millis(1100);

// How the hosts' badge check is going, kept in memory: a restart forgets it, but every
// player's badges_updated_at says when they were last read.
#[derive(Debug, Clone, Default, Serialize)]
pub struct BadgeCheck {
    pub running: bool,
    pub total: usize,
    pub checked: usize,
    // osu! doesn't know them any more (restricted or deleted): left as they were.
    pub missing: usize,
    // The request or the save failed: left as they were.
    pub failed: usize,
    #[serde(with = "time::serde::rfc3339::option")]
    pub started_at: Option<OffsetDateTime>,
    #[serde(with = "time::serde::rfc3339::option")]
    pub finished_at: Option<OffsetDateTime>,
}

pub type BadgeCheckState = Arc<Mutex<BadgeCheck>>;

fn update(state: &AppState, f: impl FnOnce(&mut BadgeCheck)) {
    f(&mut state.badge_check.lock().unwrap_or_else(|e| e.into_inner()));
}

pub fn badge_check(state: &AppState) -> BadgeCheck {
    state
        .badge_check
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clone()
}

// Starts reading every team member's own profile from osu!, one at a time, to bring
// their badge count (and rank) up to date; the bulk refresh can't see badges. Meant for
// the end of registration, before teams are frozen. It shares the lock of the full
// rank refresh, so only one of them runs at a time.
pub async fn start_badge_check(state: &AppState) -> Result<BadgeCheck, AppError> {
    let running = state
        .rank_refresh_lock
        .clone()
        .try_lock_owned()
        .map_err(|_| TeamError::RankUpdateRunning)?;
    if db::settings::teams_frozen(&state.db).await? {
        return Err(TeamError::Frozen.into());
    }
    let ids = db::ranks::team_member_osu_ids(&state.db).await?;
    update(state, |c| {
        *c = BadgeCheck {
            running: true,
            total: ids.len(),
            started_at: Some(OffsetDateTime::now_utc()),
            ..BadgeCheck::default()
        }
    });
    let started = badge_check(state);
    let state = state.clone();
    tokio::spawn(async move {
        // Marks the check finished even if it panics.
        struct Finish(AppState);
        impl Drop for Finish {
            fn drop(&mut self) {
                update(&self.0, |c| {
                    c.running = false;
                    c.finished_at = Some(OffsetDateTime::now_utc());
                });
            }
        }
        let _finish = Finish(state.clone());
        let _running = running;
        let mut first = true;
        for osu_id in ids {
            if !first {
                tokio::time::sleep(PROFILE_GAP).await;
            }
            first = false;
            match check_one(&state, osu_id).await {
                Ok(true) => update(&state, |c| c.checked += 1),
                Ok(false) => update(&state, |c| c.missing += 1),
                Err(err) => {
                    tracing::warn!(error = ?err, osu_id, "could not check a player's badges");
                    update(&state, |c| c.failed += 1);
                }
            }
        }
        let c = badge_check(&state);
        tracing::info!(
            checked = c.checked,
            missing = c.missing,
            failed = c.failed,
            "badge check finished"
        );
    });
    Ok(started)
}

// Reads one player's profile and saves it; false when osu! doesn't know them.
async fn check_one(state: &AppState, osu_id: i64) -> Result<bool, AppError> {
    let token =
        osu_api::token::app_token(&state.osu_client, &state.oauth_http, &state.osu_app_token)
            .await?;
    let lookup = osu_api::user::UserLookup::Id(osu_id);
    let Some(profile) = osu_api::user::fetch_one(&state.http_client, &token, &lookup).await? else {
        return Ok(false);
    };
    save_profile(state, &profile).await?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    // A pair right at the limit: `edge` with the best partner rank it may have.
    const EDGE: i64 = 6400;

    fn s(rank: i64) -> Option<Standing> {
        Some(Standing { rank, badges: 0 })
    }

    fn edge_min() -> i64 {
        team_rank::min_partner_rank(Standing {
            rank: EDGE,
            badges: 0,
        })
    }

    #[test]
    fn going_over_names_the_player_who_improved() {
        let min = edge_min();
        let before = [(s(EDGE), s(EDGE)), (s(min), s(min - 50))];
        assert_eq!(over_limit_cause(before), Some(1));
        let swapped = [(s(min), s(min - 50)), (s(EDGE), s(EDGE))];
        assert_eq!(over_limit_cause(swapped), Some(0));
    }

    #[test]
    fn staying_within_or_staying_over_is_quiet() {
        let min = edge_min();
        assert_eq!(
            over_limit_cause([(s(EDGE), s(EDGE)), (s(min + 50), s(min))]),
            None
        );
        assert_eq!(
            over_limit_cause([(s(EDGE), s(EDGE)), (s(min - 10), s(min - 60))]),
            None
        );
    }

    #[test]
    fn both_changing_names_the_bigger_rise() {
        let min = edge_min();
        let members = [(s(EDGE), s(EDGE - 5)), (s(min), s(min - 500))];
        assert_eq!(over_limit_cause(members), Some(1));
    }

    #[test]
    fn gaining_badges_counts() {
        let min = edge_min();
        let badged = Some(Standing {
            rank: min,
            badges: 5,
        });
        assert_eq!(
            over_limit_cause([(s(EDGE), s(EDGE)), (s(min), badged)]),
            Some(1)
        );
    }

    #[test]
    fn getting_a_rank_counts() {
        assert_eq!(
            over_limit_cause([(s(100), s(100)), (None, s(100))]),
            Some(1)
        );
        assert_eq!(over_limit_cause([(s(100), None), (s(100), s(100))]), None);
    }
}
