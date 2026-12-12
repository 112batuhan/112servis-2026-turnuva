import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { BracketMatch, Team } from "../../api/types";
import {
  compareByCode,
  compareByTime,
  groupByStage,
  hasMatchPage,
  isLive,
  matchCode,
  rowMatchId,
  scoreHalves,
  winningSlot,
  withPotentials,
} from "../../lib/bracket";
import { LiveMark } from "../LiveMark";
import { stageLabel } from "../../lib/bestOf";
import { formatClock, formatDay, formatMonth } from "../../lib/format";
import { IconButton } from "../IconButton";
import { TeamPopover } from "../TeamPopover";
import { MatchPageLink } from "../MatchPageLink";
import { RefereeRoomLink } from "./RefereeRoomLink";
import { TeamBanner } from "./TeamBanner";
import "./BracketCalendar.css";

interface Props {
  matches: BracketMatch[];
  teams: Map<string, Team>;
  myTeamId?: string | null;
  viewerId?: string;
  selectedId?: string | null;
  /** Called with null when the selected match is clicked again. */
  onSelect?: (id: string | null) => void;
  /** A match to open on: its day's timeline, scrolled to it. Read when the calendar mounts. */
  focusId?: string | null;
  /** Adds a link to each match's referee room. */
  showRefereeRoom?: boolean;
  /** Lists the matches that have no time yet below the calendar; otherwise they're left out. */
  showUnscheduled?: boolean;
  /** The ids of the matches the search finds, or null when not searching; only they are shown. */
  hits?: Set<string> | null;
  /** A picked stage: the days and matches outside it are greyed out. */
  stageId?: string | null;
}

const WEEKDAYS = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];

/** Pixels per hour on the day view's timeline; an hour-long match fits its header and both teams. */
const HOUR_H = 64;
/** How long a match is drawn on the timeline, in minutes; they have no end time. */
const MATCH_MINUTES = 60;

/** Local "YYYY-MM-DD", the key matches are grouped by. */
function dayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function minutesIntoDay(d: Date): number {
  return d.getHours() * 60 + d.getMinutes();
}

// Opens on the month of the next match still to be played, or of the last one.
function initialMonth(matches: BracketMatch[]): Date {
  const now = new Date().toISOString();
  const scheduled = matches.flatMap((m) => (m.starts_at ? [m.starts_at] : [])).sort();
  const pick = scheduled.find((at) => at >= now) ?? scheduled[scheduled.length - 1];
  const d = pick ? new Date(pick) : new Date();
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

/** The current time, updated every 30 seconds. */
function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

interface Placed {
  match: BracketMatch;
  start: number;
  column: number;
  columns: number;
}

// Side by side columns for matches whose hours overlap, like a calendar app: each
// group of overlapping matches splits the width between as many columns as it needs.
function layoutDay(matches: BracketMatch[]): Placed[] {
  const placed: Placed[] = [];
  let group: Placed[] = [];
  let columnEnds: number[] = [];
  let groupEnd = -Infinity;
  const closeGroup = () => {
    for (const p of group) p.columns = columnEnds.length;
    group = [];
    columnEnds = [];
  };
  for (const match of matches) {
    const start = minutesIntoDay(new Date(match.starts_at!));
    if (start >= groupEnd) closeGroup();
    let column = columnEnds.findIndex((end) => end <= start);
    if (column === -1) column = columnEnds.length;
    columnEnds[column] = start + MATCH_MINUTES;
    groupEnd = Math.max(groupEnd, start + MATCH_MINUTES);
    const p = { match, start, column, columns: 1 };
    group.push(p);
    placed.push(p);
  }
  closeGroup();
  return placed;
}

/** A month at a time, Monday first, or one day's timeline; plus, when asked, the matches
    that have no time yet. A match still waiting on its week's results is drawn as its
    potential matches, each at its own time. */
export function BracketCalendar({
  matches: allMatches,
  teams,
  myTeamId,
  viewerId,
  selectedId,
  onSelect,
  focusId,
  showRefereeRoom,
  showUnscheduled,
  hits,
  stageId,
}: Props) {
  const matches = useMemo(() => {
    const rows = withPotentials(allMatches);
    return hits ? rows.filter((m) => hits.has(m.id)) : rows;
  }, [allMatches, hits]);
  const [focusAt] = useState(() => {
    const at = matches.find((m) => m.id === focusId)?.starts_at;
    return at ? new Date(at) : null;
  });
  const [month, setMonth] = useState(() =>
    focusAt ? new Date(focusAt.getFullYear(), focusAt.getMonth(), 1) : initialMonth(matches),
  );
  // The day shown on its own, or null for the month.
  const [day, setDay] = useState<Date | null>(() => (focusAt ? startOfDay(focusAt) : null));
  const now = useNow();
  const today = dayKey(now);

  // A search with no hits in the month or day on screen moves to the month of its next hit.
  useEffect(() => {
    if (!hits || hits.size === 0) return;
    const shown = (at: Date) =>
      day
        ? dayKey(at) === dayKey(day)
        : at.getFullYear() === month.getFullYear() && at.getMonth() === month.getMonth();
    if (matches.some((m) => m.starts_at && shown(new Date(m.starts_at)))) return;
    if (!matches.some((m) => m.starts_at)) return;
    setDay(null);
    setMonth(initialMonth(matches));
    // Only when the search changes, not when the user pages through months.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hits]);

  // Picking a stage keeps an open day only if one of its matches is played that day; otherwise the
  // calendar goes back to the month, the day's own if the stage plays in it, else the stage's first.
  useEffect(() => {
    if (!stageId) return;
    const starts = matches
      .filter((m) => m.stage?.id === stageId && m.starts_at)
      .map((m) => new Date(m.starts_at!))
      .sort((a, b) => a.getTime() - b.getTime());
    if (day && starts.some((at) => dayKey(at) === dayKey(day))) return;
    const shown = day ? new Date(day.getFullYear(), day.getMonth(), 1) : month;
    const inShown = starts.some(
      (at) => at.getFullYear() === shown.getFullYear() && at.getMonth() === shown.getMonth(),
    );
    setDay(null);
    setMonth(
      inShown || starts.length === 0
        ? shown
        : new Date(starts[0].getFullYear(), starts[0].getMonth(), 1),
    );
    // Only when a stage is picked, not when the user pages through days or months.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stageId]);
  const offStage = (m: BracketMatch) => stageId != null && m.stage?.id !== stageId;

  const byDay = useMemo(() => {
    const map = new Map<string, BracketMatch[]>();
    for (const m of [...matches].sort(compareByTime)) {
      if (!m.starts_at) continue;
      const key = dayKey(new Date(m.starts_at));
      map.set(key, [...(map.get(key) ?? []), m]);
    }
    return map;
  }, [matches]);
  const unscheduled = showUnscheduled
    ? matches.filter((m) => !m.starts_at).sort(compareByCode)
    : [];

  const isMine = (m: BracketMatch) =>
    (viewerId !== undefined && (m.referee?.id === viewerId || m.streamer?.id === viewerId)) ||
    (myTeamId != null && (m.team1_id === myTeamId || m.team2_id === myTeamId));

  const shiftMonth = (by: number) =>
    setMonth((m) => new Date(m.getFullYear(), m.getMonth() + by, 1));
  const shiftDay = (by: number) =>
    setDay((d) => d && new Date(d.getFullYear(), d.getMonth(), d.getDate() + by));
  const backToMonth = () => {
    if (day) setMonth(new Date(day.getFullYear(), day.getMonth(), 1));
    setDay(null);
  };
  const goToday = () =>
    day
      ? setDay(startOfDay(new Date()))
      : setMonth(new Date(new Date().getFullYear(), new Date().getMonth(), 1));

  function chip(m: BracketMatch, style?: CSSProperties) {
    const winner = winningSlot(m);
    const halves = scoreHalves(m);
    // The score column only takes space once a score is entered (or the match was forfeited).
    const scored = halves !== null || m.team1_score !== null || m.team2_score !== null;
    const slots = [
      { id: m.team1_id, score: halves?.[0] ?? m.team1_score },
      { id: m.team2_id, score: halves?.[1] ?? m.team2_score },
    ];
    const potential = m.potential_of !== undefined;
    const classes = [
      "cal-match",
      `is-${m.side}`,
      m.concluded_at && "is-done",
      isMine(m) && "is-mine",
      rowMatchId(m) === selectedId && "is-selected",
      potential && "is-potential",
      offStage(m) && "is-off-stage",
    ]
      .filter(Boolean)
      .join(" ");
    const content = (
      <>
        <span className="cal-match-head">
          {m.starts_at && <span className="cal-match-time">{formatClock(m.starts_at)}</span>}
          <strong>{matchCode(m)}</strong>
          {potential && <span className="cal-match-potential">olası</span>}
          {isLive(m) && <LiveMark compact />}
          {m.stage && <span className="cal-match-stage">{stageLabel(m.stage)}</span>}
          {hasMatchPage(m) && <MatchPageLink matchId={m.id} live={isLive(m)} variant="card" />}
          {showRefereeRoom && !potential && <RefereeRoomLink matchId={m.id} variant="card" />}
        </span>
        {slots.map((slot, i) => {
          const team = slot.id ? teams.get(slot.id) : undefined;
          const result = winner === null ? "" : winner === i + 1 ? " is-winner" : " is-loser";
          return (
            <span key={i} className={`cal-match-team${result}`}>
              {scored && <span className="cal-match-score">{slot.score ?? ""}</span>}
              {team ? (
                <TeamPopover team={team}>
                  <TeamBanner team={team} />
                  <span className="cal-match-name">{team.name}</span>
                </TeamPopover>
              ) : (
                <>
                  <TeamBanner />
                  <span className="cal-match-name">?</span>
                </>
              )}
            </span>
          );
        })}
      </>
    );
    // Clicking the selected match again deselects it.
    const select = () => onSelect?.(rowMatchId(m) === selectedId ? null : rowMatchId(m));
    // A div acting as a button rather than a <button>, since it can hold the referee room link.
    return onSelect ? (
      <div
        key={m.id}
        role="button"
        tabIndex={0}
        aria-pressed={rowMatchId(m) === selectedId}
        className={classes}
        style={style}
        title={
          potential ? `${matchCode(m)} bu eşleşme olursa: iki takım da gelirse oynanır` : undefined
        }
        onClick={select}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return;
          e.preventDefault();
          select();
        }}
      >
        {content}
      </div>
    ) : (
      <div
        key={m.id}
        className={classes}
        style={style}
        title={
          potential ? `${matchCode(m)} bu eşleşme olursa: iki takım da gelirse oynanır` : undefined
        }
      >
        {content}
      </div>
    );
  }

  return (
    <div className="bracket-calendar">
      <div className="cal-toolbar">
        {day ? (
          <>
            <IconButton
              icon="chevronLeft"
              label="Önceki gün"
              variant="outlined"
              onClick={() => shiftDay(-1)}
            />
            <h2 className="cal-title">{formatDay(day, true)}</h2>
            <IconButton
              icon="chevronRight"
              label="Sonraki gün"
              variant="outlined"
              onClick={() => shiftDay(1)}
            />
          </>
        ) : (
          <>
            <IconButton
              icon="chevronLeft"
              label="Önceki ay"
              variant="outlined"
              onClick={() => shiftMonth(-1)}
            />
            <h2 className="cal-title">{formatMonth(month)}</h2>
            <IconButton
              icon="chevronRight"
              label="Sonraki ay"
              variant="outlined"
              onClick={() => shiftMonth(1)}
            />
          </>
        )}
        <div className="cal-toolbar-end">
          {day && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={backToMonth}>
              Aya dön
            </button>
          )}
          <button type="button" className="btn btn-secondary btn-sm" onClick={goToday}>
            Bugün
          </button>
        </div>
      </div>

      {day ? (
        <DayTimeline
          day={day}
          now={now}
          placed={layoutDay(byDay.get(dayKey(day)) ?? [])}
          focusStart={
            focusAt && dayKey(focusAt) === dayKey(day) ? minutesIntoDay(focusAt) : undefined
          }
          chip={chip}
        />
      ) : (
        <MonthGrid
          month={month}
          today={today}
          byDay={byDay}
          isMine={isMine}
          stageId={stageId ?? null}
          onOpenDay={setDay}
        />
      )}

      {unscheduled.length > 0 && (
        <div className="cal-unscheduled">
          <h3>Zamanı belirlenmemiş maçlar</h3>
          <div className="cal-unscheduled-list">{unscheduled.map((m) => chip(m))}</div>
        </div>
      )}
    </div>
  );
}

interface MonthGridProps {
  month: Date;
  today: string;
  byDay: Map<string, BracketMatch[]>;
  isMine: (m: BracketMatch) => boolean;
  /** A picked stage: the days it isn't played on are greyed out and its name is lit on the rest. */
  stageId: string | null;
  onOpenDay: (day: Date) => void;
}

/** Six weeks (or five) with each day's match count and stages; a day opens its timeline. */
function MonthGrid({ month, today, byDay, isMine, stageId, onOpenDay }: MonthGridProps) {
  // Six weeks from the Monday on or before the 1st.
  const start = new Date(month);
  start.setDate(1 - ((month.getDay() + 6) % 7));
  const days = Array.from(
    { length: 42 },
    (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i),
  );
  // Drop a trailing week that's entirely in the next month.
  const shown = days[35].getMonth() !== month.getMonth() ? days.slice(0, 35) : days;

  return (
    <div className="cal-frame">
      <div className="cal-grid">
        {WEEKDAYS.map((d) => (
          <div key={d} className="cal-weekday">
            {d}
          </div>
        ))}
        {shown.map((d) => {
          const key = dayKey(d);
          const dayMatches = byDay.get(key) ?? [];
          const count = dayMatches.length;
          const stages = groupByStage(dayMatches).flatMap((g) => (g.stage ? [g.stage] : []));
          const classes = [
            "cal-day",
            stageId && !stages.some((s) => s.id === stageId) && "is-off-stage",
            d.getMonth() !== month.getMonth() && "is-outside",
            key === today && "is-today",
            count > 0 && "has-matches",
          ]
            .filter(Boolean)
            .join(" ");
          const date = formatDay(d);
          const live = dayMatches.some((m) => isLive(m));
          const summary =
            count > 0
              ? [
                  `${count} maç`,
                  ...(live ? ["şu an oynanan maç var"] : []),
                  ...stages.map((s) => s.name),
                ].join(", ")
              : "maç yok";
          return (
            <button
              key={key}
              type="button"
              className={classes}
              aria-label={`${date}, ${summary}`}
              onClick={() => onOpenDay(d)}
            >
              <span className="cal-day-number">{d.getDate()}</span>
              {stages.length > 0 && (
                <span className="cal-day-stages" aria-hidden="true">
                  {stages.map((s) => (
                    <span key={s.id} className={s.id === stageId ? "is-picked" : undefined}>
                      {s.name}
                    </span>
                  ))}
                </span>
              )}
              {count > 0 && (
                <span
                  className={dayMatches.some(isMine) ? "cal-day-count is-mine" : "cal-day-count"}
                >
                  {count}
                  <span className="cal-day-count-label"> maç</span>
                  {live && <LiveMark compact />}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

interface DayTimelineProps {
  day: Date;
  now: Date;
  placed: Placed[];
  /** Minutes into the day of the match the calendar was opened on, when it's on this day. */
  focusStart?: number;
  chip: (m: BracketMatch, style?: CSSProperties) => ReactNode;
}

/** The day's 24 hours, matches placed at their start time, and a line at the current
    time when it's today. */
function DayTimeline({ day, now, placed, focusStart, chip }: DayTimelineProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const isToday = dayKey(day) === dayKey(now);
  const nowTop = (minutesIntoDay(now) / 60) * HOUR_H;

  // On opening a day, scroll to the match it was opened on, else to the current time on today,
  // else to the first match, with an hour above it for context.
  const key = dayKey(day);
  const firstStart = placed[0]?.start;
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const minutes = focusStart ?? (isToday ? minutesIntoDay(new Date()) : (firstStart ?? 8 * 60));
    el.scrollTop = Math.max(0, ((minutes - 60) / 60) * HOUR_H);
    // Keyed on the day alone so the clock ticking doesn't scroll it back.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return (
    <div className="cal-frame">
      <div className="cal-day-summary">
        {placed.length > 0 ? `${placed.length} maç` : "Bu gün maç yok"}
      </div>
      <div className="cal-timeline-scroll" ref={scrollRef}>
        <div className="cal-timeline" style={{ height: 24 * HOUR_H }}>
          {Array.from({ length: 24 }, (_, h) => (
            <div key={h} className="cal-hour" style={{ top: h * HOUR_H, height: HOUR_H }}>
              <span className="cal-hour-label">{`${String(h).padStart(2, "0")}:00`}</span>
            </div>
          ))}
          <div className="cal-timeline-matches">
            {placed.map((p) =>
              chip(p.match, {
                top: (p.start / 60) * HOUR_H + 1,
                // A match late in the evening stops at midnight.
                height: (Math.min(MATCH_MINUTES, 24 * 60 - p.start) / 60) * HOUR_H - 3,
                left: `calc(${(p.column / p.columns) * 100}% + 2px)`,
                width: `calc(${100 / p.columns}% - 4px)`,
              }),
            )}
          </div>
          {isToday && (
            <div className="cal-now" style={{ top: nowTop }} role="presentation">
              <span className="cal-now-label">{formatClock(now.toISOString())}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
