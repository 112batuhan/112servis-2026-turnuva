//! The tournament's calendar: the days each stage is played and its colour there (on
//! `stages`), and the same for the two phases before the first stage, registration and
//! screening (on `app_settings`). The landing page's calendar and the top bar's phase strip
//! read it (`GET /api/public/schedule`, handlers/stages.rs).
//!
//! Days travel as "YYYY-MM-DD" strings: they're calendar days, not instants, so no time
//! zone is attached to them. Colours travel as "#rrggbb"; a phase without one takes the
//! calendar's default for its place, which the frontend owns (`--phase-N`).

use serde::{Deserialize, Serialize};
use time::{Date, Month};

use crate::error::PoolError;

/// A phase on the calendar: its days, both optional (when both are set the end isn't
/// before the start), and its colour, null for the default.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct PhaseSchedule {
    #[serde(with = "opt_day")]
    pub starts_on: Option<Date>,
    #[serde(with = "opt_day")]
    pub ends_on: Option<Date>,
    #[serde(default)]
    pub color: Option<String>,
}

impl PhaseSchedule {
    pub fn in_order(&self) -> bool {
        match (self.starts_on, self.ends_on) {
            (Some(start), Some(end)) => end >= start,
            _ => true,
        }
    }

    /// The schedule as it's stored: its days in order, its colour as "#rrggbb" in lower
    /// case (an empty one is the default).
    pub fn checked(self) -> Result<Self, PoolError> {
        if !self.in_order() {
            return Err(PoolError::DatesOutOfOrder);
        }
        let color = match self.color.as_deref().map(str::trim) {
            None | Some("") => None,
            Some(text) => Some(parse_color(text).ok_or(PoolError::BadPhaseColor)?),
        };
        Ok(Self { color, ..self })
    }
}

/// "#rrggbb" in either case, as lower case; anything else is None.
pub fn parse_color(text: &str) -> Option<String> {
    let hex = text.strip_prefix('#')?;
    (hex.len() == 6 && hex.bytes().all(|b| b.is_ascii_hexdigit()))
        .then(|| format!("#{}", hex.to_ascii_lowercase()))
}

/// The phases before the first stage.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct PrePhases {
    pub registration: PhaseSchedule,
    pub screening: PhaseSchedule,
}

impl PrePhases {
    pub fn checked(self) -> Result<Self, PoolError> {
        Ok(Self {
            registration: self.registration.checked()?,
            screening: self.screening.checked()?,
        })
    }
}

pub fn format_day(day: Date) -> String {
    format!(
        "{:04}-{:02}-{:02}",
        day.year(),
        u8::from(day.month()),
        day.day()
    )
}

pub fn parse_day(text: &str) -> Option<Date> {
    let mut parts = text.splitn(3, '-');
    let year: i32 = parts.next()?.parse().ok()?;
    let month: u8 = parts.next()?.parse().ok()?;
    let day: u8 = parts.next()?.parse().ok()?;
    Date::from_calendar_date(year, Month::try_from(month).ok()?, day).ok()
}

/// `Option<Date>` as "YYYY-MM-DD" or null; an empty string reads as null.
pub mod opt_day {
    use serde::{de::Error, Deserialize, Deserializer, Serializer};
    use time::Date;

    pub fn serialize<S: Serializer>(day: &Option<Date>, s: S) -> Result<S::Ok, S::Error> {
        match day {
            Some(day) => s.serialize_str(&super::format_day(*day)),
            None => s.serialize_none(),
        }
    }

    pub fn deserialize<'de, D: Deserializer<'de>>(d: D) -> Result<Option<Date>, D::Error> {
        match Option::<String>::deserialize(d)?.as_deref().map(str::trim) {
            None | Some("") => Ok(None),
            Some(text) => super::parse_day(text)
                .map(Some)
                .ok_or_else(|| D::Error::custom("a day is written YYYY-MM-DD")),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn days_round_trip() {
        let day = parse_day("2027-01-09").unwrap();
        assert_eq!(format_day(day), "2027-01-09");
        assert_eq!(parse_day("2027-02-30"), None);
        assert_eq!(parse_day("27-1"), None);
    }

    fn phase(starts_on: Option<Date>, ends_on: Option<Date>) -> PhaseSchedule {
        PhaseSchedule {
            starts_on,
            ends_on,
            color: None,
        }
    }

    #[test]
    fn ranges_keep_their_order() {
        let a = parse_day("2027-01-09");
        let b = parse_day("2027-01-12");
        assert!(phase(a, b).in_order());
        assert!(!phase(b, a).in_order());
        assert!(phase(None, a).in_order());
        assert_eq!(phase(b, a).checked(), Err(PoolError::DatesOutOfOrder));
    }

    #[test]
    fn empty_strings_read_as_none() {
        let range: PhaseSchedule =
            serde_json::from_str(r#"{"starts_on":"","ends_on":"2027-01-12"}"#).unwrap();
        assert_eq!(range.starts_on, None);
        assert_eq!(
            serde_json::to_string(&range).unwrap(),
            r#"{"starts_on":null,"ends_on":"2027-01-12","color":null}"#
        );
    }

    #[test]
    fn colours_are_stored_as_lower_case_hex() {
        let with = |color: &str| PhaseSchedule {
            color: Some(color.into()),
            ..PhaseSchedule::default()
        };
        assert_eq!(
            with("#C7FFF9").checked().unwrap().color.as_deref(),
            Some("#c7fff9")
        );
        assert_eq!(with("  ").checked().unwrap().color, None);
        assert_eq!(with("#c7fff").checked(), Err(PoolError::BadPhaseColor));
        assert_eq!(with("c7fff9").checked(), Err(PoolError::BadPhaseColor));
        assert_eq!(with("#gggggg").checked(), Err(PoolError::BadPhaseColor));
    }
}
