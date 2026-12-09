import { Icon } from "./Icon";
import "./LocalTimeNote.css";

interface Props {
  /** What the times are of: "maç saatleri" (the default), "lobi saatleri", or just "saatler". */
  subject?: string;
  className?: string;
}

/**
 * Says that the times around it are in the viewer's own time zone, which every date on the site is
 * (format.ts formats in the browser's zone), with that zone's offset so a player abroad can tell. In
 * a .page-header it takes a row of its own under the title, above the rule.
 */
export function LocalTimeNote({ subject = "maç saatleri", className }: Props) {
  const { offset, zone } = localZone();
  return (
    <p className={className ? `local-time-note ${className}` : "local-time-note"} title={zone}>
      <Icon name="clock" size={14} className="local-time-note-icon" />
      <span>
        Bütün {subject} yerel saat diliminde gösteriliyor
        {offset && <span className="local-time-note-zone num">{offset}</span>}
      </span>
    </p>
  );
}

/** "GMT+3" and "Europe/Istanbul", as the browser knows them; either may be missing. */
function localZone(): { offset: string | null; zone: string | undefined } {
  try {
    const offset =
      new Intl.DateTimeFormat("tr-TR", { timeZoneName: "shortOffset" })
        .formatToParts(new Date())
        .find((p) => p.type === "timeZoneName")?.value ?? null;
    return { offset, zone: Intl.DateTimeFormat().resolvedOptions().timeZone };
  } catch {
    return { offset: null, zone: undefined };
  }
}
