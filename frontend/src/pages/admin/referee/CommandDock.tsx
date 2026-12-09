import { useEffect, useState } from "react";
import { Icon } from "../../../components/Icon";
import { IconButton } from "../../../components/IconButton";
import { isChannel } from "../../../irc/IrcContext";
import { nextLine, type CommandClipboard } from "./useCommandClipboard";
import "./CommandDock.css";

/** A batch whose lines are all copied leaves this long after, unless the pointer or focus is on it. */
const LINGER_MS = 6000;

/**
 * The referee's clipboard while their Bancho connection can't reach the room: the lines a command
 * wrote, to paste into their osu! client one by one. It floats at the foot of the cockpit so it
 * stays in reach from every tab (the pool, the match, the chat), numbered in the order to paste;
 * the next one is lit and a click on any line copies it again.
 */
export function CommandDock({ clipboard }: { clipboard: CommandClipboard }) {
  const { batch, copyLine, dismiss } = clipboard;
  const [held, setHeld] = useState(false);

  const next = batch ? nextLine(batch) : null;
  const done = batch !== null && next === null;

  // Done and left alone, it goes.
  useEffect(() => {
    if (!done || held) return;
    const timer = setTimeout(dismiss, LINGER_MS);
    return () => clearTimeout(timer);
  }, [done, held, dismiss, batch?.id]);

  if (!batch) return null;
  const many = batch.lines.length > 1;
  const where = isChannel(batch.where)
    ? `osu!'da ${batch.where} sohbetine yapıştır`
    : `osu!'da ${batch.where}'a özelden yapıştır`;
  const copiedCount = batch.copied.size;
  const status = batch.failed
    ? "Tarayıcı panoya izin vermedi: satırı seçip kendin kopyala"
    : batch.at < 0
      ? "Kopyalamaya hazır"
      : done
        ? many
          ? "Hepsi kopyalandı"
          : "Panoya kopyalandı"
        : `Panoya kopyalandı · ${copiedCount}/${batch.lines.length}`;

  return (
    <section
      className={`command-dock${done ? " is-done" : ""}`}
      aria-labelledby="command-dock-title"
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setHeld(false);
      }}
    >
      <header className="command-dock-head">
        <span className="command-dock-mark" aria-hidden="true">
          <Icon name={done ? "check" : "copy"} size={16} />
        </span>
        <div className="command-dock-heading">
          <h2 id="command-dock-title" className="command-dock-title">
            {batch.title}
          </h2>
          <p className="command-dock-where">{where}</p>
        </div>
        <IconButton icon="close" iconSize={14} label="Kopyalananları kapat" onClick={dismiss} />
      </header>

      <ol className="command-dock-lines">
        {batch.lines.map((line, i) => {
          const copied = batch.copied.has(i);
          const isNext = i === next && batch.at >= 0 && !batch.failed;
          const failed = batch.failed && i === batch.at;
          return (
            <li key={`${batch.id}:${i}`}>
              <button
                type="button"
                className={`command-dock-line${copied ? " is-copied" : ""}${isNext ? " is-next" : ""}${failed ? " is-failed" : ""}`}
                title={copied ? "Tekrar kopyala" : "Kopyala"}
                onClick={() => copyLine(i)}
              >
                {many && <span className="command-dock-index num">{i + 1}</span>}
                <code className="command-dock-code">{line}</code>
                <span className="command-dock-state">
                  {copied ? (
                    <>
                      <Icon name="check" size={14} />
                      <span className="sr-only">kopyalandı</span>
                    </>
                  ) : isNext ? (
                    "sıradaki"
                  ) : null}
                </span>
              </button>
            </li>
          );
        })}
      </ol>

      <footer className="command-dock-foot">
        <p className="command-dock-status" role="status">
          {status}
        </p>
        {next !== null && (many || batch.at < 0 || batch.failed) && (
          <button
            type="button"
            className="btn btn-primary btn-sm command-dock-next"
            onClick={() => copyLine()}
          >
            <Icon name="copy" size={14} />
            {batch.at < 0 || batch.failed ? "Kopyala" : "Sıradakini kopyala"}
            {many && (
              <span className="command-dock-next-count num">
                {next + 1}/{batch.lines.length}
              </span>
            )}
          </button>
        )}
      </footer>
      {batch.note && <p className="command-dock-note">{batch.note}</p>}
    </section>
  );
}
