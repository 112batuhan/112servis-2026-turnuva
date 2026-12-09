//! Adding many maps to a stage's slots at once (`POST /api/mappool/stages/:id/import`): each
//! entry is a beatmap and the label of the slot it goes in ("HD2", "TB"), with its mods when
//! the category's short name doesn't say them. This module reads the entries against the
//! stage's categories (pure, unit-tested); `services::mappool::import` fetches the maps and
//! stores them. Mirrored in `frontend/src/lib/poolImport.ts`, which previews it line by line.

use std::collections::HashSet;

use serde::Deserialize;

use crate::{
    category::{self, CategoryKind},
    error::PoolError,
};

/// The most entries one import takes: a stage's pool with room to spare.
pub const MAX_ENTRIES: usize = 40;
/// The highest slot number a label may name; a typo can't make hundreds of slots.
pub const MAX_SLOT: usize = 20;

#[derive(Debug, Clone, Deserialize)]
pub struct Entry {
    pub beatmap_id: i64,
    /// The slot's label: the category's short name and the slot's number ("HD2"), or the short
    /// name alone for its first slot ("TB").
    pub slot: String,
    /// The map's mods ("HDHR", "NM" for none); absent to take them from the category.
    #[serde(default)]
    pub mods: Option<String>,
}

/// Where an entry goes and what it's added with.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Planned {
    pub beatmap_id: i64,
    pub abbreviation: String,
    /// From 1.
    pub number: usize,
    pub mods: String,
    /// The category isn't on the stage yet: the import makes it.
    pub new_category: bool,
}

/// A slot label read: the category's short name and the slot's number, from 1.
pub fn parse_label(typed: &str) -> Option<(String, usize)> {
    let typed = typed.trim();
    let split = typed
        .find(|c: char| c.is_ascii_digit())
        .unwrap_or(typed.len());
    let (letters, digits) = typed.split_at(split);
    let abbr = category::abbreviation(letters)?;
    let number = if digits.is_empty() {
        1
    } else if digits.bytes().all(|b| b.is_ascii_digit()) && digits.len() <= 2 {
        digits.parse().ok()?
    } else {
        return None;
    };
    (1..=MAX_SLOT).contains(&number).then_some((abbr, number))
}

/// The kind a new category's short name means: NM, FM and TB theirs, any other a mod.
pub fn kind_for(abbr: &str) -> CategoryKind {
    match abbr {
        "NM" => CategoryKind::Nomod,
        "FM" => CategoryKind::Freemod,
        "TB" => CategoryKind::Tiebreaker,
        _ => CategoryKind::Modded,
    }
}

/// A new category's name: the mod spelled out where the short name is one, else the short name.
pub fn name_for(abbr: &str) -> String {
    match abbr {
        "NM" => "NoMod",
        "HD" => "Hidden",
        "HR" => "HardRock",
        "DT" => "DoubleTime",
        "FM" => "FreeMod",
        "TB" => "Tiebreaker",
        other => other,
    }
    .to_string()
}

/// The mods a map is added with: the ones given ("NM" for none), else what its category says
/// (nothing for NoMod, the FM / TB mark for freemod and tiebreaker, the short name of a modded
/// category when that names mods).
pub fn mods_for(given: Option<&str>, abbr: &str, kind: CategoryKind) -> Result<String, PoolError> {
    if let Some(given) = given.map(|m| m.trim().to_uppercase()) {
        let mods = if given == "NM" { String::new() } else { given };
        return if category::is_known_mods(&mods) {
            Ok(mods)
        } else {
            Err(PoolError::BadMods)
        };
    }
    match kind {
        CategoryKind::Nomod => Ok(String::new()),
        CategoryKind::Freemod => Ok(category::FREEMOD_MAP.to_string()),
        CategoryKind::Tiebreaker => Ok(category::TIEBREAKER_MAP.to_string()),
        CategoryKind::Modded if category::is_known_mods(abbr) && !category::is_kind_mark(abbr) => {
            Ok(abbr.to_string())
        }
        CategoryKind::Modded => Err(PoolError::ImportNeedsMods),
    }
}

/// Reads the entries against the stage's categories (short name and kind). Refuses the whole
/// import for an entry the editor's preview would have marked: a label that isn't one, mods
/// it can't have, or two maps for one slot.
pub fn plan(
    entries: &[Entry],
    categories: &[(String, CategoryKind)],
) -> Result<Vec<Planned>, PoolError> {
    if entries.is_empty() {
        return Err(PoolError::ImportEmpty);
    }
    if entries.len() > MAX_ENTRIES {
        return Err(PoolError::ImportTooLong);
    }
    let mut taken = HashSet::new();
    entries
        .iter()
        .map(|entry| {
            let (abbr, number) = parse_label(&entry.slot).ok_or(PoolError::BadSlotLabel)?;
            let existing = categories.iter().find(|(a, _)| *a == abbr).map(|(_, k)| *k);
            let kind = existing.unwrap_or_else(|| kind_for(&abbr));
            let mods = mods_for(entry.mods.as_deref(), &abbr, kind)?;
            if !taken.insert((abbr.clone(), number)) {
                return Err(PoolError::ImportSlotTwice);
            }
            Ok(Planned {
                beatmap_id: entry.beatmap_id,
                abbreviation: abbr,
                number,
                mods,
                new_category: existing.is_none(),
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(id: i64, slot: &str, mods: Option<&str>) -> Entry {
        Entry {
            beatmap_id: id,
            slot: slot.to_string(),
            mods: mods.map(str::to_string),
        }
    }

    #[test]
    fn labels_are_a_short_name_and_a_number() {
        assert_eq!(parse_label("hd1"), Some(("HD".into(), 1)));
        assert_eq!(parse_label(" NM12 "), Some(("NM".into(), 12)));
        assert_eq!(parse_label("TB"), Some(("TB".into(), 1)));
        assert_eq!(parse_label("HDHR2"), Some(("HDHR".into(), 2)));
        assert_eq!(parse_label("hd0"), None);
        assert_eq!(parse_label("hd21"), None);
        assert_eq!(parse_label("hd1x"), None);
        assert_eq!(parse_label("1hd"), None);
        assert_eq!(parse_label("123"), None);
        assert_eq!(parse_label(""), None);
    }

    #[test]
    fn mods_come_from_the_category_unless_given() {
        use CategoryKind::*;
        assert_eq!(mods_for(None, "NM", Nomod), Ok(String::new()));
        assert_eq!(mods_for(None, "HD", Modded), Ok("HD".into()));
        assert_eq!(mods_for(None, "HDHR", Modded), Ok("HDHR".into()));
        assert_eq!(mods_for(None, "FM", Freemod), Ok("FM".into()));
        assert_eq!(mods_for(None, "TB", Tiebreaker), Ok("TB".into()));
        assert_eq!(
            mods_for(None, "EX", Modded),
            Err(PoolError::ImportNeedsMods)
        );
        assert_eq!(mods_for(Some("hddt"), "EX", Modded), Ok("HDDT".into()));
        assert_eq!(mods_for(Some("nm"), "EX", Modded), Ok(String::new()));
        assert_eq!(mods_for(Some("XX"), "HD", Modded), Err(PoolError::BadMods));
        assert_eq!(mods_for(Some("EZ"), "EZ", Modded), Err(PoolError::BadMods));
        assert_eq!(
            mods_for(None, "FL", Modded),
            Err(PoolError::ImportNeedsMods)
        );
    }

    #[test]
    fn new_categories_take_their_kind_from_the_short_name() {
        let cats = vec![("NM".to_string(), CategoryKind::Nomod)];
        let planned = plan(
            &[
                entry(1, "nm1", None),
                entry(2, "dt2", None),
                entry(3, "tb", None),
            ],
            &cats,
        )
        .unwrap();
        assert!(!planned[0].new_category);
        assert_eq!(planned[1].mods, "DT");
        assert!(planned[1].new_category);
        assert_eq!(planned[1].number, 2);
        assert_eq!(planned[2].mods, "TB");
        assert_eq!(kind_for("TB"), CategoryKind::Tiebreaker);
        assert_eq!(name_for("DT"), "DoubleTime");
        assert_eq!(name_for("EX"), "EX");
    }

    #[test]
    fn an_existing_category_keeps_its_kind() {
        // The kind set on the stage wins over what the short name suggests.
        let cats = vec![("HD".to_string(), CategoryKind::Freemod)];
        let planned = plan(&[entry(1, "HD1", None)], &cats).unwrap();
        assert_eq!(planned[0].mods, "FM");
    }

    #[test]
    fn whole_imports_are_refused() {
        assert_eq!(plan(&[], &[]), Err(PoolError::ImportEmpty));
        let many: Vec<_> = (0..=MAX_ENTRIES as i64)
            .map(|i| entry(i, "NM1", None))
            .collect();
        assert_eq!(plan(&many, &[]), Err(PoolError::ImportTooLong));
        assert_eq!(
            plan(&[entry(1, "hd1", None), entry(2, "HD1", None)], &[]),
            Err(PoolError::ImportSlotTwice)
        );
        // "TB" and "TB1" are the same slot.
        assert_eq!(
            plan(&[entry(1, "TB", None), entry(2, "TB1", None)], &[]),
            Err(PoolError::ImportSlotTwice)
        );
        assert_eq!(
            plan(&[entry(1, "H D1", None)], &[]),
            Err(PoolError::BadSlotLabel)
        );
        assert_eq!(
            plan(&[entry(1, "EX1", None)], &[]),
            Err(PoolError::ImportNeedsMods)
        );
    }
}
