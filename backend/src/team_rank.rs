// Team eligibility formula, from the "2026 Son Kis rank hesaplamasi" Desmos sheet
// (https://www.desmos.com/calculator/lwq3p1vq22). Each player's rank, weighted by their
// tournament badges (BWS), maps to a pp-like value, and a curve flattens the top of it;
// a team is allowed while the sum of both values stays at or below LIMIT.
//
// The constants are the least-squares fit of pp against ln(rank) over the sheet's linked
// spreadsheet of 1000 Turkish players: pp = 27035 − 1892·ln(rank). The sheet itself writes
// P_bws = 27035 + 1892·ln(27035/R_bws), which only reproduces pp for the made-up rank of its
// display formula R = 27035·exp((27035 − P)/1892); fed a real rank it is 1892·ln(27035)
// (about 19 300) too high.

// Highest allowed team value.
pub const LIMIT: f64 = 20500.0;

// BWS, the osu! tournaments' usual badge-weighted seeding: rank ^ (BADGE_BASE^(badges²)).
// (The sheet writes rank · BADGE_BASE^(badges²); the power is the standard formula.)
const BADGE_BASE: f64 = 0.9937;
// The rank → pp fit: FIT_PP − FIT_SLOPE · ln(rank).
const FIT_PP: f64 = 27035.0;
const FIT_SLOPE: f64 = 1892.0;
// The curve over the fitted pp: from about TURN on, a value rises only SLOPE as fast as
// the pp does; WIDTH is how gradually it bends there.
const TURN: f64 = 13700.0;
const WIDTH: f64 = 1290.0;
const SLOPE: f64 = 0.1;

// What a player's value is made from: their global rank and tournament badge count.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Standing {
    pub rank: i64,
    pub badges: i32,
}

impl Standing {
    // None for an unranked player, who has no value.
    pub fn of(rank: Option<i64>, badges: i32) -> Option<Self> {
        rank.map(|rank| Self { rank, badges })
    }
}

// The badge-weighted rank (the sheet's R_bws): #61 with 9 badges is #12.
pub fn bws_rank(s: Standing) -> f64 {
    let badges = f64::from(s.badges.max(0));
    (s.rank as f64).powf(BADGE_BASE.powf(badges * badges))
}

// ln(1 + e^x) without overflowing for large x.
fn softplus(x: f64) -> f64 {
    x.max(0.0) + (-x.abs()).exp().ln_1p()
}

// The pp the fit gives the badge-weighted rank (the sheet's P_bws): about the pp a
// Turkish player at that rank has.
pub fn fitted_pp(s: Standing) -> f64 {
    FIT_PP - FIT_SLOPE * bws_rank(s).ln()
}

// The player's value, their effective pp: the fitted pp with its top flattened.
pub fn player_value(s: Standing) -> f64 {
    let pp = fitted_pp(s);
    pp - (1.0 - SLOPE) * WIDTH * softplus((pp - TURN) / WIDTH)
}

pub fn team_value(a: Standing, b: Standing) -> f64 {
    player_value(a) + player_value(b)
}

pub fn is_allowed(a: Standing, b: Standing) -> bool {
    team_value(a, b) <= LIMIT
}

// The worst rank the search looks at; every player has a partner by then.
const MAX_RANK: i64 = 100_000_000;

// The best (lowest) rank a partner without badges may have; a partner with badges needs
// a worse one. player_value falls as the rank grows, so a binary search finds the edge.
pub fn min_partner_rank(me: Standing) -> i64 {
    let (mut lo, mut hi) = (1_i64, MAX_RANK);
    while lo < hi {
        let mid = lo + (hi - lo) / 2;
        if is_allowed(
            me,
            Standing {
                rank: mid,
                badges: 0,
            },
        ) {
            hi = mid;
        } else {
            lo = mid + 1;
        }
    }
    lo
}

#[cfg(test)]
mod tests {
    use super::*;

    fn s(rank: i64, badges: i32) -> Standing {
        Standing { rank, badges }
    }

    #[test]
    fn matches_the_sheet() {
        // Below the turn the curve barely bends: the value is the fitted pp.
        let pp = FIT_PP - FIT_SLOPE * 300_000_f64.ln();
        assert!((player_value(s(300_000, 0)) - pp).abs() < 1.0);
        // Far above it, a value rises a tenth as fast as the pp.
        let top = player_value(s(1, 0));
        assert!((top - 15_033.0).abs() < 1.0, "{top}");
        assert!((player_value(s(10_000, 0)) - 9_561.0).abs() < 1.0);
    }

    #[test]
    fn badges_lower_the_rank() {
        assert_eq!(bws_rank(s(5000, 0)), 5000.0);
        assert!((bws_rank(s(5000, 2)) - 5000_f64.powf(0.9937_f64.powi(4))).abs() < 1e-6);
        assert_eq!(bws_rank(s(61, 9)).round(), 12.0);
        assert_eq!(bws_rank(s(1, 20)), 1.0);
        assert!(player_value(s(5000, 3)) > player_value(s(5000, 0)));
        assert!(min_partner_rank(s(5000, 3)) > min_partner_rank(s(5000, 0)));
    }

    #[test]
    fn min_partner_rank_is_the_boundary() {
        for me in [s(1, 0), s(6400, 0), s(6400, 4), s(200_000, 0)] {
            let min = min_partner_rank(me);
            assert!(is_allowed(me, s(min, 0)));
            if min > 1 {
                assert!(!is_allowed(me, s(min - 1, 0)));
            }
        }
    }
}
