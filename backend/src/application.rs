//! Who may apply for which staff role (`/apply`), by the badged tournament rules:
//!
//! - Streamers, commentators and graphics designers may play in the tournament.
//! - Eliminated players may be enlisted as referees, mappool playtesters and/or replay
//!   creators.
//! - Staff with any other role may not play.
//!
//! So of the roles open to applications, Streamer and Commentator are open to anyone,
//! Referee and Pool Tester to anyone not playing (no team, or a team that's out), and
//! Custom Mapper only to someone who isn't in a team at all: it isn't a role an eliminated
//! player may take. The same check runs again when a host accepts, since a team may have
//! formed or gone out in between.

use serde::Serialize;

use crate::{error::ApplicationError, role::Role};

// The roles users can apply for, in the order the pages list them.
pub const APPLICABLE: [Role; 5] = [
    Role::Referee,
    Role::Streamer,
    Role::PoolTester,
    Role::CustomMapper,
    Role::Commentator,
];

// Where a user stands as a player.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Standing {
    // Not in a team.
    NoTeam,
    // In a team that's still in the tournament (or hasn't played yet).
    Playing,
    // In a team that's out of the tournament (`team_eliminated` in migration 0074).
    Eliminated,
}

impl Standing {
    pub fn of(in_team: bool, eliminated: bool) -> Self {
        match (in_team, eliminated) {
            (false, _) => Self::NoTeam,
            (true, false) => Self::Playing,
            (true, true) => Self::Eliminated,
        }
    }
}

// Why someone standing where they do can't hold the role, if they can't.
pub fn blocker(role: Role, standing: Standing) -> Option<ApplicationError> {
    match role {
        Role::Streamer | Role::Commentator => None,
        Role::Referee | Role::PoolTester => {
            (standing == Standing::Playing).then_some(ApplicationError::StillPlaying)
        }
        Role::CustomMapper => (standing != Standing::NoTeam).then_some(ApplicationError::InTeam),
        Role::Host | Role::MapPooler | Role::GraphicsDesigner => {
            Some(ApplicationError::NotApplicable)
        }
    }
}

// Whether the user has a role left to apply for: hosts give themselves roles, banned users
// take no part, and the rest need a role they don't hold that's open to them.
pub fn can_apply(roles: &[Role], banned: bool, standing: Standing) -> bool {
    !banned
        && !roles.contains(&Role::Host)
        && APPLICABLE
            .iter()
            .any(|&role| !roles.contains(&role) && blocker(role, standing).is_none())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn players_can_stream_and_commentate() {
        for role in [Role::Streamer, Role::Commentator] {
            for standing in [Standing::NoTeam, Standing::Playing, Standing::Eliminated] {
                assert_eq!(blocker(role, standing), None);
            }
        }
    }

    #[test]
    fn referees_and_testers_wait_until_their_team_is_out() {
        for role in [Role::Referee, Role::PoolTester] {
            assert_eq!(blocker(role, Standing::NoTeam), None);
            assert_eq!(
                blocker(role, Standing::Playing),
                Some(ApplicationError::StillPlaying)
            );
            assert_eq!(blocker(role, Standing::Eliminated), None);
        }
    }

    #[test]
    fn custom_mappers_are_never_in_a_team() {
        assert_eq!(blocker(Role::CustomMapper, Standing::NoTeam), None);
        for standing in [Standing::Playing, Standing::Eliminated] {
            assert_eq!(
                blocker(Role::CustomMapper, standing),
                Some(ApplicationError::InTeam)
            );
        }
    }

    #[test]
    fn other_roles_are_not_applied_for() {
        for role in [Role::Host, Role::MapPooler, Role::GraphicsDesigner] {
            assert!(!APPLICABLE.contains(&role));
            assert_eq!(
                blocker(role, Standing::NoTeam),
                Some(ApplicationError::NotApplicable)
            );
        }
    }

    #[test]
    fn who_sees_the_page() {
        assert!(can_apply(&[], false, Standing::Playing));
        assert!(!can_apply(&[], true, Standing::NoTeam));
        assert!(!can_apply(&[Role::Host], false, Standing::NoTeam));
        // A playing streamer and commentator has nothing left a player may take.
        assert!(!can_apply(
            &[Role::Streamer, Role::Commentator],
            false,
            Standing::Playing
        ));
        // Out of the tournament, they can referee.
        assert!(can_apply(
            &[Role::Streamer, Role::Commentator],
            false,
            Standing::Eliminated
        ));
        assert!(!can_apply(&APPLICABLE, false, Standing::NoTeam));
    }
}
