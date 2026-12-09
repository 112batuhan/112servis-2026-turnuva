use serde::Deserialize;

use crate::error::AppError;

// Trimmed shape of osu!'s GET /api/v2/me response, and of GET /users/{id}. Only these
// single profiles carry badges.
#[derive(Debug, Deserialize)]
pub struct OsuProfile {
    pub id: i64,
    pub username: String,
    pub avatar_url: String,
    pub country_code: Option<String>,
    #[serde(default)]
    pub statistics: OsuStatistics,
    // None when osu! left them out, so a stored count isn't wiped by mistake.
    badges: Option<Vec<OsuBadge>>,
}

#[derive(Debug, Deserialize)]
struct OsuBadge {
    #[serde(default)]
    description: String,
}

impl OsuProfile {
    // How many of the profile's badges count for BWS.
    pub fn tournament_badges(&self) -> Option<i32> {
        let badges = self.badges.as_ref()?;
        let count = badges
            .iter()
            .filter(|b| is_tournament_badge(&b.description))
            .count();
        Some(i32::try_from(count).unwrap_or(i32::MAX))
    }
}

// Words in the descriptions of badges that aren't won in a tournament: staff teams,
// contributions, mapping, art and skinning contests. A badge says nothing more about
// itself than its description, so this is a list of what to leave out; everything else
// counts.
const NOT_TOURNAMENT: &[&str] = &[
    "contribut",
    "nominat",
    "assessment",
    "moderat",
    "support team",
    "alumni",
    "spotlight",
    "mapping",
    "mapper",
    "beatmap",
    "storyboard",
    "contest",
    "fanart",
    "fan art",
    "skin",
    "artist",
    "community choice",
    "aspire",
    "playtest",
    "translat",
    "wiki",
];

pub fn is_tournament_badge(description: &str) -> bool {
    let description = description.to_lowercase();
    !NOT_TOURNAMENT.iter().any(|word| description.contains(word))
}

#[derive(Debug, Default, Deserialize)]
pub struct OsuStatistics {
    pub global_rank: Option<i64>,
    pub country_rank: Option<i64>,
}

// GET /me/osu — the authenticated user's own profile, with osu!standard stats
// whatever their default mode is.
pub async fn fetch_current(
    http: &reqwest::Client,
    access_token: &str,
) -> Result<OsuProfile, AppError> {
    http.get(format!("{}/me/osu", super::API_BASE))
        .bearer_auth(access_token)
        .send()
        .await
        .map_err(AppError::OsuProfileRequest)?
        .json()
        .await
        .map_err(AppError::OsuProfileDecode)
}

// GET /users/{id}/osu — one user's profile, badges included. None when osu! doesn't
// know them (restricted or deleted).
pub async fn fetch_one(
    http: &reqwest::Client,
    access_token: &str,
    osu_id: i64,
) -> Result<Option<OsuProfile>, AppError> {
    let response = http
        .get(format!("{}/users/{osu_id}/osu", super::API_BASE))
        .bearer_auth(access_token)
        .query(&[("key", "id")])
        .send()
        .await
        .map_err(AppError::OsuApiRequest)?;
    if response.status() == reqwest::StatusCode::NOT_FOUND {
        return Ok(None);
    }
    let profile = response
        .error_for_status()
        .map_err(AppError::OsuApiRequest)?
        .json()
        .await
        .map_err(AppError::OsuApiDecode)?;
    Ok(Some(profile))
}

// The most ids GET /users accepts per request.
pub const USERS_PER_REQUEST: usize = 50;

#[derive(Debug, Deserialize)]
struct UsersResponse {
    users: Vec<OsuUserCompact>,
}

// Trimmed shape of a user from GET /users. Its stats come per ruleset, and it has
// no country rank.
#[derive(Debug, Deserialize)]
pub struct OsuUserCompact {
    pub id: i64,
    pub username: String,
    pub avatar_url: String,
    pub country_code: Option<String>,
    #[serde(default)]
    statistics_rulesets: StatisticsRulesets,
}

#[derive(Debug, Default, Deserialize)]
struct StatisticsRulesets {
    #[serde(default)]
    osu: OsuStatistics,
}

impl OsuUserCompact {
    pub fn global_rank(&self) -> Option<i64> {
        self.statistics_rulesets.osu.global_rank
    }
}

// GET /users?ids[]= — up to USERS_PER_REQUEST users at once. Missing (restricted
// or deleted) users are left out of the response.
pub async fn fetch_many(
    http: &reqwest::Client,
    access_token: &str,
    ids: &[i64],
) -> Result<Vec<OsuUserCompact>, AppError> {
    let query: Vec<_> = ids.iter().map(|id| ("ids[]", id)).collect();
    let response: UsersResponse = http
        .get(format!("{}/users", super::API_BASE))
        .bearer_auth(access_token)
        .query(&query)
        .send()
        .await
        .and_then(reqwest::Response::error_for_status)
        .map_err(AppError::OsuApiRequest)?
        .json()
        .await
        .map_err(AppError::OsuApiDecode)?;
    Ok(response.users)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_tournament_badges_count() {
        for won in [
            "osu! World Cup 2023 Winner",
            "Turkish osu! Tournament 2024 Winner",
            "Corsace Open 2023 2nd place",
        ] {
            assert!(is_tournament_badge(won), "{won}");
        }
        for other in [
            "Beatmap Nominator",
            "Nomination Assessment Team",
            "Global Moderation Team",
            "Outstanding contribution to the osu! wiki",
            "Mapping Contest #5 winner",
            "Beatmap Spotlights: Winter 2023",
            "osu! Skinning Contest 2022 Winner",
            "Elite Nominator",
        ] {
            assert!(!is_tournament_badge(other), "{other}");
        }
    }

    #[test]
    fn missing_badges_are_unknown() {
        let profile: OsuProfile = serde_json::from_str(
            r#"{"id": 1, "username": "a", "avatar_url": "", "country_code": "TR"}"#,
        )
        .unwrap();
        assert_eq!(profile.tournament_badges(), None);
        let profile: OsuProfile = serde_json::from_str(
            r#"{"id": 1, "username": "a", "avatar_url": "", "country_code": "TR",
                "badges": [{"description": "Some Cup 2024 Winner"}, {"description": "Beatmap Nominator"}]}"#,
        )
        .unwrap();
        assert_eq!(profile.tournament_badges(), Some(1));
    }
}
