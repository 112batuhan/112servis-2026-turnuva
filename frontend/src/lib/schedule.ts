import type { PrePhases, PublicStage, StageState } from "../api/types";

/**
 * The tournament's phases in play order, for the landing page's calendar and the top bar's phase
 * strip: registration and screening (which aren't stages, backend `schedule.rs`), then every
 * stage. Each is drawn in the colour the hosts gave it, or else its place's on the calendar's
 * ramp (`defaultPhaseColor`).
 */
export interface Phase {
  key: string;
  name: string;
  /** "YYYY-MM-DD", or null while its days aren't set. */
  startsOn: string | null;
  endsOn: string | null;
  state: StageState;
  /** Its colour on the calendar's days and its pill, "#rrggbb" or `var(--phase-N)`: the designs'
   *  full fill, which the band's and the pill's fades let the ground through. */
  color: string;
  /** The stage, for the phases that are one. */
  stage?: PublicStage;
}

const PHASE_COLORS = 10;

/**
 * Each phase's place on the calendar's ramp, which picks its default colour: registration first,
 * screening second, then the stages in play order (the qualifier first). The places are fixed, so
 * a phase keeps its colour whether or not the ones before it have their days yet.
 */
export const PHASE_SLOT = { registration: 0, screening: 1, firstStage: 2 } as const;

/** The default colour of the phase at `slot` (PHASE_SLOT): its step of the `--phase-N` ramp. */
export function defaultPhaseColor(slot: number): string {
  return `var(--phase-${(slot % PHASE_COLORS) + 1})`;
}

/** The stages in play order, as the public list and the calendar have them: the qualifier first. */
export function inPlayOrder<S extends { is_qualifier: boolean }>(stages: S[]): S[] {
  return [...stages].sort((a, b) => Number(b.is_qualifier) - Number(a.is_qualifier));
}

/** Today as "YYYY-MM-DD" in the viewer's own time zone. */
export function todayKey(now = new Date()): string {
  return dayKey(now);
}

export function dayKey(day: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
}

/** Where a phase that isn't a stage stands today, from its days alone. */
function stateByDays(startsOn: string | null, endsOn: string | null, today: string): StageState {
  if (endsOn && endsOn < today) return "done";
  if (startsOn && startsOn <= today) return "current";
  return "upcoming";
}

export function buildPhases(
  stages: PublicStage[],
  pre: PrePhases | null,
  today = todayKey(),
): Phase[] {
  const phases: Phase[] = [];
  // Once any stage is under way or over, the phases before it are over whatever their days say.
  const stagesStarted = stages.some((s) => s.state !== "upcoming");
  const prePhase = (key: keyof PrePhases, name: string) => {
    const range = pre?.[key];
    if (!range || (!range.starts_on && !range.ends_on)) return;
    phases.push({
      key,
      name,
      startsOn: range.starts_on,
      endsOn: range.ends_on,
      state: stagesStarted ? "done" : stateByDays(range.starts_on, range.ends_on, today),
      color: range.color ?? defaultPhaseColor(PHASE_SLOT[key]),
    });
  };
  prePhase("registration", "Kayıtlar");
  prePhase("screening", "Screening");
  // Two phases can't both be current: the later one wins, as the tournament has moved on to it.
  const lastCurrent = phases.map((p) => p.state).lastIndexOf("current");
  phases.forEach((p, i) => {
    if (p.state === "current" && i < lastCurrent) p.state = "done";
  });
  stages.forEach((stage, i) => {
    phases.push({
      key: stage.id,
      name: stage.name,
      startsOn: stage.starts_on,
      endsOn: stage.ends_on,
      state: stage.state,
      color: stage.calendar_color ?? defaultPhaseColor(PHASE_SLOT.firstStage + i),
      stage,
    });
  });
  return phases;
}

/** The phase whose days hold `day` ("YYYY-MM-DD"); the later one when two overlap. */
export function phaseOn(phases: Phase[], day: string): Phase | undefined {
  let found: Phase | undefined;
  for (const p of phases) {
    if (!p.startsOn) continue;
    const end = p.endsOn ?? p.startsOn;
    if (p.startsOn <= day && day <= end) found = p;
  }
  return found;
}

/** The first of each month the dated phases touch, in order; at most `limit` months. */
export function calendarMonths(phases: Phase[], limit = 4): Date[] {
  const days = phases.flatMap((p) => [p.startsOn, p.endsOn]).filter((d): d is string => !!d);
  if (days.length === 0) return [];
  days.sort();
  const [fy, fm] = days[0].split("-").map(Number);
  const [ly, lm] = days[days.length - 1].split("-").map(Number);
  const months: Date[] = [];
  for (let y = fy, m = fm; (y < ly || (y === ly && m <= lm)) && months.length < limit;) {
    months.push(new Date(y, m - 1, 1));
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return months;
}
