import { useMemo, useState, type CSSProperties, type FormEvent } from "react";
import { codeOf, errorText } from "../../../api/errors";
import type { ImportEntry, ImportResult, PoolMap, StageDetail } from "../../../api/types";
import { Icon } from "../../../components/Icon";
import { IconButton } from "../../../components/IconButton";
import { slotLabel } from "../../../lib/category";
import { issueText, MAX_ENTRIES, planImport, type ImportLine } from "../../../lib/poolImport";
import "./BulkImport.css";

interface Props {
  detail: StageDetail;
  busy: boolean;
  onImport: (entries: ImportEntry[]) => Promise<ImportResult | null>;
  onClose: () => void;
}

/** A line the server couldn't place (osu! didn't give the map): kept in the box with why. */
interface Failure {
  text: string;
  message: string;
}

const PLACEHOLDER = `123456 nm1
234567 hd1
https://osu.ppy.sh/beatmapsets/1#osu/345678 dt2
456789 tb`;

/**
 * Many maps into the stage's slots at once: one line each, a beatmap and its slot's label. The
 * preview beside the box says what every line will do before anything is sent; lines osu! can't
 * give stay in the box afterwards with the reason.
 */
export function BulkImport({ detail, busy, onImport, onClose }: Props) {
  const [text, setText] = useState("");
  const [failures, setFailures] = useState<Failure[]>([]);
  const [outcome, setOutcome] = useState<{ placed: number; failed: number } | null>(null);
  const plan = useMemo(() => planImport(text, detail), [text, detail]);
  const issues = plan.lines.filter((l) => l.issue).length;

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    if (!plan.ready || busy) return;
    const lines = plan.lines;
    const result = await onImport(plan.entries);
    if (!result) return;
    const failed: Failure[] = [];
    result.results.forEach((r, i) => {
      if (!r) return;
      const code = codeOf(r.group, r.code);
      failed.push({ text: lines[i].text, message: code ? errorText(code) : "Eklenemedi." });
    });
    setFailures(failed);
    setText(failed.map((f) => f.text).join("\n"));
    setOutcome({ placed: result.results.length - failed.length, failed: failed.length });
  }

  const failureOf = (line: ImportLine) => failures.find((f) => f.text === line.text)?.message;

  return (
    <section className="panel bulk-import" aria-labelledby="bulk-import-title">
      <div className="bulk-import-head">
        <h2 id="bulk-import-title" className="bulk-import-title">
          Toplu ekle
        </h2>
        <p className="bulk-import-lead">
          Her satıra bir map: beatmap id'si ya da linki, yanına slotu. Mod kategoriden gelir.
        </p>
        <IconButton icon="close" label="Toplu eklemeyi kapat" onClick={onClose} />
      </div>

      <form className="bulk-import-body" onSubmit={submit}>
        <div className="bulk-import-input">
          <label className="sr-only" htmlFor="bulk-import-text">
            Mapler, satır satır
          </label>
          <textarea
            id="bulk-import-text"
            className="input bulk-import-text"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setOutcome(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) submit();
            }}
            placeholder={PLACEHOLDER}
            spellCheck={false}
            autoComplete="off"
            rows={12}
            aria-describedby="bulk-import-rules"
          />
          <p className="bulk-import-rules" id="bulk-import-rules">
            Slot, kategori kısaltması ve numarasıdır: <span className="num">NM1</span>,{" "}
            <span className="num">HD2</span>, tek slotluysa <span className="num">TB</span>.
            Kısaltması mod olmayan kategoride modları sona yaz:{" "}
            <span className="num">123 ex1 hdhr</span>. Olmayan kategori ve slotlar açılır; dolu
            slotun map'i ortak havuza döner. # ile başlayan satır atlanır.
          </p>
        </div>

        <div className="bulk-import-preview">
          {plan.lines.length === 0 ? (
            <p className="bulk-import-empty">
              {outcome
                ? `${outcome.placed} map yerine kondu.`
                : "Yazdıkça her satırın nereye gideceği burada görünür."}
            </p>
          ) : (
            <ol className="bulk-lines" aria-label="Önizleme">
              {plan.lines.map((line) => (
                <PreviewRow key={line.line} line={line} detail={detail} failure={failureOf(line)} />
              ))}
            </ol>
          )}
        </div>

        <div className="bulk-import-foot">
          <p className="bulk-import-summary" role="status">
            {outcome && outcome.failed > 0 ? (
              <span className="is-warning">
                {outcome.placed} map yerine kondu; {outcome.failed} satır eklenemedi ve kutuda
                kaldı.
              </span>
            ) : plan.lines.length > 0 ? (
              <Summary
                maps={plan.entries.length}
                categories={plan.newCategories}
                slots={plan.newSlots}
                bumped={plan.bumped}
                issues={issues}
                tooMany={plan.tooMany}
              />
            ) : null}
          </p>
          <button type="submit" className="btn btn-primary" disabled={busy || !plan.ready}>
            <Icon name="plus" />
            {busy
              ? "Yerleştiriliyor…"
              : plan.entries.length > 0
                ? `${plan.entries.length} map'i yerleştir`
                : "Yerleştir"}
          </button>
        </div>
      </form>
    </section>
  );
}

function Summary({
  maps,
  categories,
  slots,
  bumped,
  issues,
  tooMany,
}: {
  maps: number;
  categories: number;
  slots: number;
  bumped: number;
  issues: number;
  tooMany: boolean;
}) {
  if (tooMany) return <span className="is-danger">Tek seferde en fazla {MAX_ENTRIES} map.</span>;
  if (issues > 0)
    return <span className="is-danger">{issues} satırı düzelt ya da sil, sonra yerleştir.</span>;
  const parts = [
    `${maps} map`,
    categories > 0 && `${categories} yeni kategori`,
    slots > 0 && `${slots} yeni slot`,
    bumped > 0 && `${bumped} map ortak havuza döner`,
  ].filter(Boolean);
  return <>{parts.join(" · ")}</>;
}

function PreviewRow({
  line,
  detail,
  failure,
}: {
  line: ImportLine;
  detail: StageDetail;
  failure: string | undefined;
}) {
  const problem = line.issue ? issueText(line.issue) : failure;
  if (problem) {
    return (
      <li className="bulk-line is-error">
        <span className="bulk-line-no num">{line.line}</span>
        <span className="bulk-line-body">
          <span className="bulk-line-problem">{problem}</span>
          <span className="bulk-line-raw num">{line.text}</span>
        </span>
      </li>
    );
  }

  const color = line.category?.color;
  const notes = [
    !line.reuses && "osu!'dan alınacak",
    line.newCategory && `Yeni kategori: ${line.newCategory.name}`,
    line.newSlot && !line.newCategory && "Yeni slot",
    line.reuses &&
      (line.reuses.slot_id === null
        ? "Ortak havuzdan"
        : line.reuses.slot_id === line.slotId
          ? "Zaten bu slotta"
          : `${labelOf(line.reuses.slot_id, detail)} slotundan taşınır`),
    line.bumps && `Yerindeki ${mapName(line.bumps)} ortak havuza döner`,
  ].filter(Boolean);

  return (
    <li className="bulk-line">
      <span className="bulk-line-no num">{line.line}</span>
      <span
        className={`bulk-line-label num${color ? "" : " is-new"}`}
        style={color ? ({ "--category-color": color } as CSSProperties) : undefined}
      >
        {line.label}
      </span>
      <span className="bulk-line-body">
        <span className="bulk-line-map">
          {line.reuses ? (
            <span className="bulk-line-title">{mapName(line.reuses)}</span>
          ) : (
            <span className="bulk-line-id num">{line.beatmapId}</span>
          )}
          <span className="bulk-line-mods num">{line.mods || "NM"}</span>
        </span>
        {notes.length > 0 && <span className="bulk-line-notes">{notes.join(" · ")}</span>}
      </span>
    </li>
  );
}

const mapName = (map: PoolMap) => `${map.artist} — ${map.title} [${map.version}]`;

/** The label a slot goes by now ("NM2"). */
function labelOf(slotId: string, detail: StageDetail): string {
  const slot = detail.slots.find((s) => s.id === slotId);
  const category = slot && detail.categories.find((c) => c.id === slot.category_id);
  if (!slot || !category) return "Başka bir";
  const own = detail.slots.filter((s) => s.category_id === category.id);
  return slotLabel(category, own.indexOf(slot), own.length);
}
