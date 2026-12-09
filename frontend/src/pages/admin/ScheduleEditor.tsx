import { useEffect, useState } from "react";
import { errorMessage } from "../../api/client";
import { fetchSchedule, setPrePhases, setStageDates } from "../../api/mappool";
import type { DateRange, PrePhases, Stage } from "../../api/types";
import "./ScheduleEditor.css";

interface Props {
  stages: Stage[];
  /** Puts the stage's new days in the page's list once they're saved. */
  onStageDates: (stageId: string, dates: DateRange) => void;
  onError: (message: string) => void;
}

/**
 * The tournament's calendar, for the landing page's calendar and the top bar's phase strip:
 * registration and screening (which aren't stages), then each stage, each with its first and last
 * day. A change saves at once; a phase can't end before it starts (the server checks it too).
 */
export function ScheduleEditor({ stages, onStageDates, onError }: Props) {
  const [pre, setPre] = useState<PrePhases | null>(null);

  useEffect(() => {
    fetchSchedule()
      .then(setPre)
      .catch((e) => onError(errorMessage(e)));
  }, [onError]);

  function savePre(key: keyof PrePhases, dates: DateRange) {
    if (!pre) return;
    const next = { ...pre, [key]: dates };
    const before = pre;
    setPre(next);
    setPrePhases(next).catch((e) => {
      setPre(before);
      onError(errorMessage(e));
    });
  }

  function saveStage(stage: Stage, dates: DateRange) {
    setStageDates(stage.id, dates)
      .then(() => onStageDates(stage.id, dates))
      .catch((e) => onError(errorMessage(e)));
  }

  return (
    <section className="schedule-editor" aria-labelledby="schedule-editor-title">
      <h2 id="schedule-editor-title">Takvim</h2>
      <p className="schedule-editor-hint">
        Ana sayfadaki takvim ve üst çubuktaki aşama şeridi bu tarihlerden çizilir. Tarihi olmayan
        aşama takvimde görünmez.
      </p>
      <table className="schedule-table">
        <thead>
          <tr>
            <th scope="col">Aşama</th>
            <th scope="col">Başlangıç</th>
            <th scope="col">Bitiş</th>
          </tr>
        </thead>
        <tbody>
          {pre && (
            <>
              <PhaseRow
                name="Kayıtlar"
                dates={pre.registration}
                onSave={(d) => savePre("registration", d)}
              />
              <PhaseRow
                name="Screening"
                dates={pre.screening}
                onSave={(d) => savePre("screening", d)}
              />
            </>
          )}
          {stages.map((s) => (
            <PhaseRow
              key={s.id}
              name={s.name}
              dates={{ starts_on: s.starts_on, ends_on: s.ends_on }}
              onSave={(d) => saveStage(s, d)}
            />
          ))}
        </tbody>
      </table>
    </section>
  );
}

function PhaseRow({
  name,
  dates,
  onSave,
}: {
  name: string;
  dates: DateRange;
  onSave: (dates: DateRange) => void;
}) {
  const field = (key: keyof DateRange, label: string) => (
    <input
      type="date"
      className="input input-sm"
      aria-label={`${name}: ${label}`}
      value={dates[key] ?? ""}
      min={key === "ends_on" ? (dates.starts_on ?? undefined) : undefined}
      max={key === "starts_on" ? (dates.ends_on ?? undefined) : undefined}
      onChange={(e) => onSave({ ...dates, [key]: e.target.value || null })}
    />
  );
  return (
    <tr>
      <th scope="row">{name}</th>
      <td>{field("starts_on", "başlangıç")}</td>
      <td>{field("ends_on", "bitiş")}</td>
    </tr>
  );
}
