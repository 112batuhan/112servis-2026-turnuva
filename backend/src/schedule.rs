//! The tournament's calendar: the days each stage is played (on `stages`) and the two
//! phases before the first stage, registration and screening (on `app_settings`). The
//! landing page's calendar and the top bar's phase strip read it
//! (`GET /api/public/schedule`, handlers/stages.rs).
//!
//! Days travel as "YYYY-MM-DD" strings: they're calendar days, not instants, so no time
//! zone is attached to them.

use serde::{Deserialize, Serialize};
use time::{Date, Month};

/// A phase's days: both optional, and when both are set the end isn't before the start.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, sqlx::FromRow)]
pub struct DateRange {
    #[serde(with = "opt_day")]
    pub starts_on: Option<Date>,
    #[serde(with = "opt_day")]
    pub ends_on: Option<Date>,
}

impl DateRange {
    pub fn in_order(&self) -> bool {
        match (self.starts_on, self.ends_on) {
            (Some(start), Some(end)) => end >= start,
            _ => true,
        }
    }
}

/// The phases before the first stage.
#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize)]
pub struct PrePhases {
    pub registration: DateRange,
    pub screening: DateRange,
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

    #[test]
    fn ranges_keep_their_order() {
        let a = parse_day("2027-01-09");
        let b = parse_day("2027-01-12");
        assert!(DateRange {
            starts_on: a,
            ends_on: b
        }
        .in_order());
        assert!(!DateRange {
            starts_on: b,
            ends_on: a
        }
        .in_order());
        assert!(DateRange {
            starts_on: None,
            ends_on: a
        }
        .in_order());
    }

    #[test]
    fn empty_strings_read_as_none() {
        let range: DateRange =
            serde_json::from_str(r#"{"starts_on":"","ends_on":"2027-01-12"}"#).unwrap();
        assert_eq!(range.starts_on, None);
        assert_eq!(
            serde_json::to_string(&range).unwrap(),
            r#"{"starts_on":null,"ends_on":"2027-01-12"}"#
        );
    }
}
