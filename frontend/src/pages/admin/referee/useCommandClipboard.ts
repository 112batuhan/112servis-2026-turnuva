import { useCallback, useMemo, useState } from "react";
import { copyText } from "../../../lib/clipboard";

/**
 * A run of !mp lines the referee pastes into their osu! client one by one, when their own Bancho
 * connection can't send them to the room (offline, or not in its channel). Clicking a command's
 * button copies its first line; each "next" copies the one after.
 */
export interface CommandBatch {
  /** Grows with every batch, so the dock can tell a new one from the same one moving on. */
  id: number;
  /** What the lines do ("Başlat", "Odayı kur"). */
  title: string;
  lines: string[];
  /** Where to paste them: the room's channel, or BanchoBot's private messages for !mp make. */
  where: string;
  /** What comes after them, said under the lines. */
  note?: string;
  /** The lines copied so far, by index. */
  copied: ReadonlySet<number>;
  /** The line copied last (or offered first); -1 before any. */
  at: number;
  /** The browser refused the clipboard: the line is shown to select and copy by hand. */
  failed: boolean;
}

export interface CopyOptions {
  note?: string;
  /**
   * False to show the lines without touching the clipboard, for lines that come by themselves (the
   * room's setup once its bot is in), so nothing the referee copied is overwritten under them.
   */
  copyNow?: boolean;
}

export interface CommandClipboard {
  batch: CommandBatch | null;
  /** Starts a batch and copies its first line. */
  copy: (title: string, lines: string[], where: string, options?: CopyOptions) => void;
  /** Copies one of the batch's lines (the next one by default). */
  copyLine: (index?: number) => void;
  dismiss: () => void;
}

let nextBatch = 1;

/** The line "next" copies: the first not copied after the last one copied. */
export function nextLine(batch: Pick<CommandBatch, "lines" | "copied" | "at">): number | null {
  for (let i = Math.max(0, batch.at); i < batch.lines.length; i++) {
    if (!batch.copied.has(i)) return i;
  }
  return null;
}

export function useCommandClipboard(): CommandClipboard {
  const [batch, setBatch] = useState<CommandBatch | null>(null);

  const put = useCallback(async (b: CommandBatch, index: number) => {
    const ok = await copyText(b.lines[index]);
    const copied = new Set(b.copied);
    if (ok) copied.add(index);
    // A batch replaced while the browser was copying stays replaced.
    setBatch((now) => (now && now.id !== b.id ? now : { ...b, copied, at: index, failed: !ok }));
  }, []);

  const copy = useCallback(
    (title: string, lines: string[], where: string, options: CopyOptions = {}) => {
      if (lines.length === 0) return;
      const b: CommandBatch = {
        id: nextBatch++,
        title,
        lines,
        where,
        note: options.note,
        copied: new Set(),
        at: -1,
        failed: false,
      };
      setBatch(b);
      if (options.copyNow !== false) void put(b, 0);
    },
    [put],
  );

  const copyLine = useCallback(
    (index?: number) => {
      if (!batch) return;
      const i = index ?? nextLine(batch);
      if (i !== null) void put(batch, i);
    },
    [batch, put],
  );

  const dismiss = useCallback(() => setBatch(null), []);

  return useMemo(() => ({ batch, copy, copyLine, dismiss }), [batch, copy, copyLine, dismiss]);
}
