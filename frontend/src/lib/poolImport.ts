import type { Category, CategoryKind, ImportEntry, PoolMap, StageDetail } from "../api/types";
import { FREEMOD_MAP, TIEBREAKER_MAP, kindOf } from "./category";

// Many maps put in a stage's slots at once: one line each, a beatmap (its id or link) and the
// label of the slot it goes in ("123456 hd1"), with its mods when the category's short name
// doesn't say them ("123456 ex1 hdhr"). Mirrors backend/src/pool_import.rs, which reads the same
// entries again; this one previews what each line will do.

export const MAX_ENTRIES = 40;
export const MAX_SLOT = 20;

const MODS = ["HD", "HR", "DT"];

/** What a pool map can be added with: FM, TB, or HD / HR / DT alone or together (none: NoMod). */
export function isKnownMods(mods: string): boolean {
  if (mods === FREEMOD_MAP || mods === TIEBREAKER_MAP) return true;
  return mods.length % 2 === 0 && (mods.match(/../g) ?? []).every((m) => MODS.includes(m));
}

/** A slot label read: the category's short name and the slot's number, from 1. */
export function parseLabel(typed: string): { abbreviation: string; number: number } | null {
  const m = /^([a-z]{1,6})(\d{0,2})$/i.exec(typed.trim());
  if (!m) return null;
  const number = m[2] ? Number(m[2]) : 1;
  if (number < 1 || number > MAX_SLOT) return null;
  return { abbreviation: m[1].toUpperCase(), number };
}

/** A beatmap id, typed or in an osu! link (`/beatmaps/123`, `#osu/123`, `/b/123`). */
export function parseBeatmap(token: string): number | null {
  if (/^\d{1,10}$/.test(token)) return Number(token) || null;
  const m = /(?:\/beatmaps\/|#(?:osu|taiko|fruits|mania)\/|\/b\/)(\d{1,10})(?:\D|$)/.exec(token);
  return m ? Number(m[1]) || null : null;
}

/** The kind a new category's short name means: NM, FM and TB theirs, any other a mod. */
export const kindFor = (abbr: string): CategoryKind => kindOf(abbr) ?? "modded";

const NAMES: Record<string, string> = {
  NM: "NoMod",
  HD: "Hidden",
  HR: "HardRock",
  DT: "DoubleTime",
  FM: "FreeMod",
  TB: "Tiebreaker",
};

/** A new category's name: the mod spelled out where the short name is one, else the short name. */
export const nameFor = (abbr: string) => NAMES[abbr] ?? abbr;

/** What can stop a line, with the parts the text names. */
export type LineIssue =
  | { kind: "no_beatmap" }
  | { kind: "no_slot" }
  | { kind: "bad_slot"; token: string }
  | { kind: "bad_mods"; token: string }
  | { kind: "needs_mods"; abbreviation: string }
  | { kind: "slot_twice"; label: string; line: number }
  | { kind: "extra"; token: string };

export function issueText(issue: LineIssue): string {
  switch (issue.kind) {
    case "no_beatmap":
      return "Beatmap id'si ya da linki yok.";
    case "no_slot":
      return "Slot yok: id'nin yanına kategori kısaltması ve numarası (ör. HD1).";
    case "bad_slot":
      return `“${issue.token}” bir slot değil: kısaltma ve 1-${MAX_SLOT} arası numara (ör. HD2).`;
    case "bad_mods":
      return `“${issue.token}” eklenebilecek bir mod değil: NM, HD, HR, DT, FM, TB.`;
    case "needs_mods":
      return `${issue.abbreviation} bir mod değil; modları satırın sonuna yaz (ör. 123 ${issue.abbreviation.toLowerCase()}1 hdhr).`;
    case "slot_twice":
      return `${issue.label} zaten ${issue.line}. satırda.`;
    case "extra":
      return `Fazladan: “${issue.token}”.`;
  }
}

/** One line of the paste and what it will do. */
export interface ImportLine {
  /** From 1, as the text area counts. */
  line: number;
  text: string;
  beatmapId: number | null;
  abbreviation: string;
  number: number;
  mods: string;
  /** The stage's category, or null when the import makes it. */
  category: Category | null;
  /** The new category's name and kind when `category` is null. */
  newCategory: { name: string; kind: CategoryKind } | null;
  /** The label the slot will have once the import is in ("HD2", or "TB" when alone). */
  label: string;
  /** The slot doesn't exist yet. */
  newSlot: boolean;
  /** The slot when it exists. */
  slotId: string | null;
  /** A map the editor already shows, same beatmap and mods: moved here, not fetched. */
  reuses: PoolMap | null;
  /** The slot's map now, which goes back to the shared pool. */
  bumps: PoolMap | null;
  issue: LineIssue | null;
}

export interface ImportPlan {
  lines: ImportLine[];
  /** The lines without an issue, as the server takes them. */
  entries: ImportEntry[];
  /** Every line can go and there's at least one. */
  ready: boolean;
  tooMany: boolean;
  newCategories: number;
  newSlots: number;
  bumped: number;
}

/** Reads the paste against the stage: blank lines and ones starting with # or // are skipped. */
export function planImport(text: string, detail: StageDetail): ImportPlan {
  const read: Omit<ImportLine, "label" | "newSlot" | "slotId" | "reuses" | "bumps">[] = [];
  text.split("\n").forEach((raw, i) => {
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith("//")) return;
    read.push(readLine(trimmed, i + 1, detail.categories));
  });

  // Two lines for one slot: the later one is marked.
  const seen = new Map<string, number>();
  for (const l of read) {
    if (l.issue || !l.abbreviation) continue;
    const key = `${l.abbreviation}${l.number}`;
    const first = seen.get(key);
    if (first !== undefined) l.issue = { kind: "slot_twice", label: key, line: first };
    else seen.set(key, l.line);
  }
  const good = read.filter((l) => !l.issue);

  // Each category's slots once the import is in, and which slot is which now.
  const slotsOf = (categoryId: string) => detail.slots.filter((s) => s.category_id === categoryId);
  const finalCount = new Map<string, number>();
  for (const l of good) {
    const now = l.category ? slotsOf(l.category.id).length : 0;
    finalCount.set(l.abbreviation, Math.max(finalCount.get(l.abbreviation) ?? now, now, l.number));
  }

  // Maps on hand go to the first line that names them, as the server gives them.
  const claimed = new Set<string>();
  const reuses = new Map<number, PoolMap>();
  for (const l of good) {
    const map = detail.maps.find(
      (m) => m.beatmap_id === l.beatmapId && m.mods === l.mods && !claimed.has(m.id),
    );
    if (map) {
      claimed.add(map.id);
      reuses.set(l.line, map);
    }
  }

  const lines: ImportLine[] = read.map((l) => {
    const ok = !l.issue;
    const slot = ok && l.category ? slotsOf(l.category.id)[l.number - 1] : undefined;
    const occupant = slot ? detail.maps.find((m) => m.slot_id === slot.id) : undefined;
    const count = finalCount.get(l.abbreviation) ?? 1;
    return {
      ...l,
      label: count > 1 ? `${l.abbreviation}${l.number}` : l.abbreviation,
      newSlot: ok && !slot,
      slotId: slot?.id ?? null,
      reuses: reuses.get(l.line) ?? null,
      // A map that another line moves isn't left in the shared pool.
      bumps: occupant && !claimed.has(occupant.id) ? occupant : null,
    };
  });

  const newSlots = [...finalCount].reduce((sum, [abbr, count]) => {
    const category = detail.categories.find((c) => c.abbreviation === abbr);
    return sum + count - (category ? slotsOf(category.id).length : 0);
  }, 0);
  const tooMany = lines.length > MAX_ENTRIES;
  return {
    lines,
    entries: good.map((l) => ({
      beatmap_id: l.beatmapId!,
      slot: `${l.abbreviation}${l.number}`,
      mods: l.mods,
    })),
    ready: lines.length > 0 && good.length === lines.length && !tooMany,
    tooMany,
    newCategories: new Set(good.filter((l) => !l.category).map((l) => l.abbreviation)).size,
    newSlots,
    bumped: lines.filter((l) => l.bumps).length,
  };
}

function readLine(text: string, line: number, categories: Category[]) {
  const base = {
    line,
    text,
    beatmapId: null as number | null,
    abbreviation: "",
    number: 0,
    mods: "",
    category: null as Category | null,
    newCategory: null as { name: string; kind: CategoryKind } | null,
    issue: null as LineIssue | null,
  };
  const fail = (issue: LineIssue) => ({ ...base, issue });

  const tokens = text.split(/[\s,;]+/).filter(Boolean);
  const at = tokens.findIndex((t) => parseBeatmap(t) !== null);
  if (at < 0) return fail({ kind: "no_beatmap" });
  base.beatmapId = parseBeatmap(tokens[at]);
  const [slotToken, modsToken, extra] = tokens.filter((_, i) => i !== at);
  if (!slotToken) return fail({ kind: "no_slot" });
  if (extra) return fail({ kind: "extra", token: extra });

  const label = parseLabel(slotToken);
  if (!label) return fail({ kind: "bad_slot", token: slotToken });
  base.abbreviation = label.abbreviation;
  base.number = label.number;
  base.category = categories.find((c) => c.abbreviation === label.abbreviation) ?? null;
  const kind = base.category?.kind ?? kindFor(label.abbreviation);
  if (!base.category) base.newCategory = { name: nameFor(label.abbreviation), kind };

  if (modsToken) {
    const given = modsToken.toUpperCase();
    const mods = given === "NM" ? "" : given;
    if (!isKnownMods(mods)) return fail({ kind: "bad_mods", token: modsToken });
    base.mods = mods;
  } else if (kind === "freemod") base.mods = FREEMOD_MAP;
  else if (kind === "tiebreaker") base.mods = TIEBREAKER_MAP;
  else if (kind === "modded") {
    const abbr = label.abbreviation;
    if (abbr === FREEMOD_MAP || abbr === TIEBREAKER_MAP || !isKnownMods(abbr))
      return fail({ kind: "needs_mods", abbreviation: abbr });
    base.mods = abbr;
  }
  return base;
}
