import { useEffect, useRef, useState, type CSSProperties } from "react";
import { errorMessage } from "../../api/client";
import { fetchSchedule, setPrePhases, setStageSchedule } from "../../api/mappool";
import type { PhaseSchedule, PrePhases, Stage } from "../../api/types";
import { IconButton } from "../../components/IconButton";
import { defaultPhaseColor, inPlayOrder, PHASE_SLOT } from "../../lib/schedule";
import "./ScheduleEditor.css";

interface Props {
  stages: Stage[];
  /** Puts the stage's new days and colour in the page's list once they're saved. */
  onStageSchedule: (stageId: string, schedule: PhaseSchedule) => void;
  onError: (message: string) => void;
}

/**
 * The tournament's calendar, for the landing page's calendar and the top bar's phase strip:
 * registration and screening (which aren't stages), then each stage in play order, each with its
 * first and last day and its colour. A change saves at once (a colour once its picker closes); a
 * phase can't end before it starts (the server checks it too). A phase with no colour of its own
 * takes its place's on the calendar's ramp, and the reset button gives that back.
 */
export function ScheduleEditor({ stages, onStageSchedule, onError }: Props) {
  const [pre, setPre] = useState<PrePhases | null>(null);

  useEffect(() => {
    fetchSchedule()
      .then(setPre)
      .catch((e) => onError(errorMessage(e)));
  }, [onError]);

  function savePre(key: keyof PrePhases, schedule: PhaseSchedule) {
    if (!pre) return;
    const next = { ...pre, [key]: schedule };
    const before = pre;
    setPre(next);
    setPrePhases(next).catch((e) => {
      setPre(before);
      onError(errorMessage(e));
    });
  }

  function saveStage(stage: Stage, schedule: PhaseSchedule) {
    setStageSchedule(stage.id, schedule)
      .then(() => onStageSchedule(stage.id, schedule))
      .catch((e) => onError(errorMessage(e)));
  }

  return (
    <section className="schedule-editor" aria-labelledby="schedule-editor-title">
      <h2 id="schedule-editor-title">Takvim</h2>
      <p className="schedule-editor-hint">
        Ana sayfadaki takvim ve üst çubuktaki aşama şeridi bu tarih ve renklerden çizilir. Tarihi
        olmayan aşama takvimde görünmez.
      </p>
      <table className="schedule-table">
        <thead>
          <tr>
            <th scope="col">Aşama</th>
            <th scope="col">Renk</th>
            <th scope="col">Başlangıç</th>
            <th scope="col">Bitiş</th>
          </tr>
        </thead>
        <tbody>
          {pre && (
            <>
              <PhaseRow
                name="Kayıtlar"
                schedule={pre.registration}
                slot={PHASE_SLOT.registration}
                onSave={(d) => savePre("registration", d)}
              />
              <PhaseRow
                name="Screening"
                schedule={pre.screening}
                slot={PHASE_SLOT.screening}
                onSave={(d) => savePre("screening", d)}
              />
            </>
          )}
          {inPlayOrder(stages).map((s, i) => (
            <PhaseRow
              key={s.id}
              name={s.name}
              schedule={{ starts_on: s.starts_on, ends_on: s.ends_on, color: s.calendar_color }}
              slot={PHASE_SLOT.firstStage + i}
              onSave={(d) => saveStage(s, d)}
            />
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** A `var(--phase-N)` as the hex the colour picker needs, read from tokens.css. */
function tokenHex(color: string): string {
  const token = /^var\((--[\w-]+)\)$/.exec(color)?.[1];
  if (!token) return color;
  return getComputedStyle(document.documentElement).getPropertyValue(token).trim() || "#ffffff";
}

function PhaseRow({
  name,
  schedule,
  slot,
  onSave,
}: {
  name: string;
  schedule: PhaseSchedule;
  /** Its place on the calendar's ramp, which picks its default colour. */
  slot: number;
  onSave: (schedule: PhaseSchedule) => void;
}) {
  const fallback = tokenHex(defaultPhaseColor(slot));
  // The colour being picked, shown at once and saved when the picker closes: React's onChange
  // follows every step of the picker, the native change event only its close.
  const [picking, setPicking] = useState<string | null>(null);
  const shown = picking ?? schedule.color ?? fallback;
  const swatch = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const input = swatch.current;
    if (!input) return;
    const commit = () => {
      setPicking(null);
      const color = input.value.toLowerCase();
      if (color !== (schedule.color ?? fallback)) onSave({ ...schedule, color });
    };
    input.addEventListener("change", commit);
    return () => input.removeEventListener("change", commit);
  });

  const field = (key: "starts_on" | "ends_on", label: string) => (
    <input
      type="date"
      className="input input-sm"
      aria-label={`${name}: ${label}`}
      value={schedule[key] ?? ""}
      min={key === "ends_on" ? (schedule.starts_on ?? undefined) : undefined}
      max={key === "starts_on" ? (schedule.ends_on ?? undefined) : undefined}
      onChange={(e) => onSave({ ...schedule, [key]: e.target.value || null })}
    />
  );

  return (
    <tr>
      <th scope="row">{name}</th>
      <td>
        <span className="schedule-color">
          <input
            ref={swatch}
            type="color"
            className="schedule-swatch"
            style={{ "--swatch": shown } as CSSProperties}
            value={shown}
            aria-label={`${name}: renk`}
            title={schedule.color ? "Aşamanın rengi" : "Aşamanın rengi (varsayılan)"}
            onChange={(e) => setPicking(e.target.value)}
          />
          <IconButton
            icon="undo"
            iconSize={14}
            label={`${name}: varsayılan renge dön`}
            className={schedule.color ? undefined : "is-hidden"}
            disabled={!schedule.color}
            onClick={() => {
              setPicking(null);
              onSave({ ...schedule, color: null });
            }}
          />
        </span>
      </td>
      <td>{field("starts_on", "başlangıç")}</td>
      <td>{field("ends_on", "bitiş")}</td>
    </tr>
  );
}
