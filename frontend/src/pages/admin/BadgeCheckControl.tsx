import { useCallback, useEffect, useRef, useState } from "react";
import { errorMessage } from "../../api/client";
import { fetchBadgeCheck, startBadgeCheck } from "../../api/teams";
import type { BadgeCheck } from "../../api/types";
import { formatDateTime } from "../../lib/format";

// How often the progress is read while the check runs.
const POLL_MS = 2000;
// The server reads about one profile a second.
const SECONDS_PER_PLAYER = 1.1;

/** What the check says right now, in one line. */
function summary(check: BadgeCheck): string {
  if (check.running) {
    const done = check.checked + check.missing + check.failed;
    return `Badge'ler okunuyor: ${done} / ${check.total}`;
  }
  const parts: string[] = [];
  if (check.finished_at) {
    const skipped = check.missing + check.failed;
    parts.push(
      skipped > 0
        ? `Son kontrol ${formatDateTime(check.finished_at)}: ${skipped} oyuncu okunamadı`
        : `Son kontrol ${formatDateTime(check.finished_at)}`,
    );
  }
  if (check.unchecked > 0) {
    parts.push(`${check.unchecked} oyuncunun badge'leri hiç okunmadı`);
  } else if (check.oldest_badges_at) {
    parts.push(`En eski badge bilgisi: ${formatDateTime(check.oldest_badges_at)}`);
  }
  return parts.join(" · ") || "Badge'ler henüz okunmadı";
}

/**
 * The hosts' badge check: reads every team member's own osu! profile, slowly, for their tournament
 * badge count (the daily rank refresh can't see badges). Meant for the end of registration, before
 * teams are frozen. `onDone` runs when a check finishes, so the page shows the new team values;
 * failures go to the page's `onError`.
 */
export function BadgeCheckControl({
  frozen,
  onDone,
  onError,
}: {
  frozen: boolean;
  onDone: () => unknown;
  onError: (message: string) => void;
}) {
  const [check, setCheck] = useState<BadgeCheck | null>(null);
  const [starting, setStarting] = useState(false);
  const running = check?.running ?? false;

  const load = useCallback(() => fetchBadgeCheck().then(setCheck), []);

  useEffect(() => {
    load().catch((e) => onError(errorMessage(e)));
  }, [load, onError]);

  // Reads the progress again while the check runs.
  useEffect(() => {
    if (!running) return;
    const timer = window.setTimeout(() => {
      load().catch((e) => onError(errorMessage(e)));
    }, POLL_MS);
    return () => window.clearTimeout(timer);
  }, [running, check, load, onError]);

  // A check that was running and stopped has changed the team values.
  const wasRunning = useRef(false);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;
  useEffect(() => {
    if (wasRunning.current && !running) onDoneRef.current();
    wasRunning.current = running;
  }, [running]);

  async function start() {
    const minutes = Math.max(1, Math.ceil(((check?.members ?? 0) * SECONDS_PER_PLAYER) / 60));
    const message =
      "Her takım oyuncusunun osu! profili tek tek okunup turnuva badge'leri (ve rank'ı) güncellensin mi? " +
      `Yaklaşık ${minutes} dakika sürer; bu sırada rank güncellemesi çalışmaz.`;
    if (!window.confirm(message)) return;
    setStarting(true);
    try {
      setCheck(await startBadgeCheck());
    } catch (e) {
      onError(errorMessage(e));
    } finally {
      setStarting(false);
    }
  }

  return (
    <>
      {check && <span className="muted">{summary(check)}</span>}
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        disabled={starting || running || frozen}
        title={frozen ? "Takımlar donduruluyken badge'ler güncellenmez" : undefined}
        onClick={start}
      >
        {running ? "Badge'ler okunuyor…" : "Badge'leri kontrol et"}
      </button>
    </>
  );
}
