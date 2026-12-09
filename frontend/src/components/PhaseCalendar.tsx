import { Fragment } from "react";
import { calendarMonths, dayKey, phaseOn, todayKey, type Phase } from "../lib/schedule";
import "./PhaseCalendar.css";

const WEEKDAYS = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];

/** The weeks of a month, Monday first; days outside it are null. */
function weeksOf(month: Date): (Date | null)[][] {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const lead = (first.getDay() + 6) % 7;
  const cells: (Date | null)[] = Array.from({ length: lead }, () => null);
  for (let d = 1; d <= days; d++) cells.push(new Date(month.getFullYear(), month.getMonth(), d));
  while (cells.length % 7) cells.push(null);
  const weeks: (Date | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

/**
 * The tournament's calendar, as the designs draw it: a frosted card per month, each phase's days
 * banded in its colour, the year written up the side of a year's first month, and under each
 * month the phases that start in it as pills of the same colours. Today is ringed.
 */
export function PhaseCalendar({ phases }: { phases: Phase[] }) {
  const months = calendarMonths(phases);
  if (months.length === 0) return null;
  const today = todayKey();

  return (
    <div className="phase-calendar">
      {months.map((month, mi) => {
        const name = month.toLocaleDateString("tr-TR", { month: "long" });
        const showYear = mi === 0 || month.getMonth() === 0;
        const monthKey = dayKey(month).slice(0, 7);
        const starting = phases.filter((p) => p.startsOn?.startsWith(monthKey));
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
                {weeksOf(month).map((week, wi) => (
                  <div key={wi} className="phase-week" role="row">
                    {week.map((day, di) => {
                      if (!day)
                        return <span key={di} className="phase-day is-blank" role="gridcell" />;
                      const key = dayKey(day);
                      const phase = phaseOn(phases, key);
                      const prev = week[di - 1];
                      const next = week[di + 1];
                      const same = (d: Date | null | undefined) =>
                        !!d && !!phase && phaseOn(phases, dayKey(d))?.key === phase.key;
                      const classes = [
                        "phase-day",
                        phase && "has-phase",
                        phase && !same(prev) && "is-run-start",
                        phase && !same(next) && "is-run-end",
                        key === today && "is-today",
                      ]
                        .filter(Boolean)
                        .join(" ");
                      return (
                        <span
                          key={di}
                          className={classes}
                          role="gridcell"
                          style={phase ? { background: phase.color } : undefined}
                          title={phase?.name}
                          aria-label={`${day.getDate()} ${name}${phase ? `, ${phase.name}` : ""}${key === today ? ", bugün" : ""}`}
                        >
                          {day.getDate()}
                        </span>
                      );
                    })}
                  </div>
                ))}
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
