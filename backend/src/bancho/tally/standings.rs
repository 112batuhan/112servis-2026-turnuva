//! Where a match stands: who's ahead and whose turn it is.

use uuid::Uuid;

use crate::{
    db::bracket::{BanRow, PickRow},
    draft::{next_turn, DraftOrder, Turn},
};

// Where a bracket match stands against its best of.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Standing {
    Open,
    MatchPoint,
    // Both teams are a map away, so the tiebreaker is played.
    Tiebreaker,
    Won,
    Over,
}

pub fn standing_of(best_of: i32, team1: i32, team2: i32) -> Standing {
    let need = (best_of + 1) / 2;
    if team1 > need || team2 > need || (team1 >= need && team2 >= need) {
        return Standing::Over;
    }
    if team1 == need || team2 == need {
        return Standing::Won;
    }
    if need > 1 && team1 == need - 1 && team2 == need - 1 {
        return Standing::Tiebreaker;
    }
    if team1 == need - 1 || team2 == need - 1 {
        Standing::MatchPoint
    } else {
        Standing::Open
    }
}

// Whose turn it is to ban or pick, and which: the stage's order read against the bans
// and picks so far, in the order they were marked (draft::next_turn).
pub fn turn_of(
    order: &DraftOrder,
    bans: &[BanRow],
    picks: &[PickRow],
    teams: [Uuid; 2],
    chosen: Option<Uuid>,
) -> Option<Turn> {
    let mut marks: Vec<_> = bans
        .iter()
        .map(|b| (b.created_at, b.team_id))
        .chain(picks.iter().map(|p| (p.created_at, p.team_id)))
        .collect();
    marks.sort_by_key(|m| m.0);
    let marks: Vec<Uuid> = marks.into_iter().map(|(_, team)| team).collect();
    next_turn(order, &marks, teams, chosen)
}
