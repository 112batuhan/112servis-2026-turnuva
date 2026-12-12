import { Fragment } from "react";
import { calendarMonths, dayKey, phaseOn, todayKey, type Phase } from "../lib/schedule";
import "./PhaseCalendar.css";

const WEEKDAYS = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];

/**
 * The weeks of a month, Monday first; days outside it are null. Padded with empty weeks to `rows`,
 * so a short month (a February that starts on a Monday fills only four) stands as tall as the
 * others.
 */
function weeksOf(month: Date, rows = 0): (Date | null)[][] {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const lead = (first.getDay() + 6) % 7;
  const cells: (Date | null)[] = Array.from({ length: lead }, () => null);
  for (let d = 1; d <= days; d++) cells.push(new Date(month.getFullYear(), month.getMonth(), d));
  while (cells.length % 7) cells.push(null);
  const weeks: (Date | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  while (weeks.length < rows) weeks.push(Array.from({ length: 7 }, () => null));
  return weeks;
}

/** A week's runs of days in one phase, by column, each drawn as one band behind its days. */
function runsOf(phases: Phase[], week: (Date | null)[]) {
  const runs: { phase: Phase; from: number; to: number }[] = [];
  week.forEach((day, i) => {
    const phase = day ? phaseOn(phases, dayKey(day)) : undefined;
    const last = runs[runs.length - 1];
    if (!phase) return;
    if (last && last.phase.key === phase.key && last.to === i - 1) last.to = i;
    else runs.push({ phase, from: i, to: i });
  });
  return runs;
}

/**
 * The tournament's calendar, as the designs draw it: a frosted card per month, each phase's days
 * banded in its colour, the year written up the side of a year's first month, and under each
 * month the phases that start in it as pills of the same colours. Grid lines run under the
 * see-through bands, as in the designs; today is ringed over its band without breaking it.
 */
export function PhaseCalendar({ phases }: { phases: Phase[] }) {
  const months = calendarMonths(phases);
  if (months.length === 0) return null;
  const today = todayKey();
  const rows = Math.max(...months.map((m) => weeksOf(m).length));

  return (
    <div className="phase-calendar">
      {months.map((month, mi) => {
        const name = month.toLocaleDateString("tr-TR", { month: "long" });
        const showYear = mi === 0 || month.getMonth() === 0;
        const monthKey = dayKey(month).slice(0, 7);
        const starting = phases.filter((p) => p.startsOn?.startsWith(monthKey));
        const weeks = weeksOf(month, rows);
        return (
          <figure key={monthKey} className="phase-month">
            <div className="phase-month-card">
              {showYear && (
                <span className="phase-month-year" aria-hidden="true">
                  {month.getFullYear()}
                </span>
              )}
              <figcaption className="phase-month-name">
                {name[0].toLocaleUpperCase("tr-TR") + name.slice(1)}
                <span className="sr-only"> {month.getFullYear()}</span>
              </figcaption>
              <div
                className="phase-month-grid"
                role="grid"
                aria-label={`${name} ${month.getFullYear()}`}
              >
                <div className="phase-week is-head" role="row">
                  {WEEKDAYS.map((d) => (
                    <span key={d} className="phase-weekday" role="columnheader">
                      {d}
                    </span>
                  ))}
                </div>
                <div
                  className="phase-weeks"
                  role="rowgroup"
                  style={{ "--weeks": weeks.length } as React.CSSProperties}
                >
                  {weeks.map((week, wi) => (
                    <div key={wi} className={`phase-week${wi % 2 ? " is-alt" : ""}`} role="row">
                      {runsOf(phases, week).map((run) => (
                        <span
                          key={`band-${run.from}`}
                          className="phase-band"
                          aria-hidden="true"
                          style={
                            {
                              gridColumn: `${run.from + 1} / ${run.to + 2}`,
                              "--band": run.phase.color,
                            } as React.CSSProperties
                          }
                        />
                      ))}
                      {week.map((day, di) => {
                        const style = { gridColumn: di + 1 };
                        if (!day)
                          return (
                            <span
                              key={di}
                              className="phase-day is-blank"
                              role="gridcell"
                              style={style}
                            />
                          );
                        const key = dayKey(day);
                        const phase = phaseOn(phases, key);
                        return (
                          <span
                            key={di}
                            className={`phase-day${key === today ? " is-today" : ""}`}
                            role="gridcell"
                            style={style}
                            title={phase?.name}
                            aria-label={`${day.getDate()} ${name}${phase ? `, ${phase.name}` : ""}${key === today ? ", bugün" : ""}`}
                          >
                            {day.getDate()}
                          </span>
                        );
                      })}
                    </div>
                  ))}
                  <span className="phase-lines" aria-hidden="true">
                    {[1, 2, 3, 4, 5, 6].map((c) => (
                      <i key={`c${c}`} className="is-col" style={{ gridColumn: c }} />
                    ))}
                    {weeks.slice(1).map((_, r) => (
                      <i key={`r${r}`} className="is-row" style={{ gridRow: r + 1 }} />
                    ))}
                  </span>
                </div>
              </div>
            </div>
            {starting.length > 0 && (
              <ul className="phase-legend">
                {starting.map((p) => (
                  <Fragment key={p.key}>
                    <li
                      className="pill phase-legend-pill"
                      style={{ "--pill": p.color } as React.CSSProperties}
                      data-state={p.state}
                    >
                      {p.name}
                    </li>
                  </Fragment>
                ))}
              </ul>
            )}
          </figure>
        );
      })}
    </div>
  );
}
