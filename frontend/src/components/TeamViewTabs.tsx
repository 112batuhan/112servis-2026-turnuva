import { useState } from "react";
import { readString, writeString } from "../lib/storage";
import { Icon, type IconName } from "./Icon";
import "./bracket/BracketViewTabs.css";

export type TeamView = "cards" | "rows";

const VIEWS: { view: TeamView; label: string; icon: IconName }[] = [
  { view: "cards", label: "Kartlar", icon: "cards" },
  { view: "rows", label: "Satırlar", icon: "rows" },
];

/** The last team view picked under `key`, remembered per browser. */
export function useTeamView(key: string) {
  const storageKey = `team-view:${key}`;
  const [view, setView] = useState<TeamView>(() => {
    const saved = readString(storageKey);
    if (VIEWS.some((v) => v.view === saved)) return saved as TeamView;
    // Phones open on the rows: a card is a whole screen there.
    return window.matchMedia("(max-width: 720px)").matches ? "rows" : "cards";
  });
  const select = (next: TeamView) => {
    setView(next);
    writeString(storageKey, next);
  };
  return [view, select] as const;
}

/**
 * The public page's switch, as the designs draw it (and the bracket's BracketViewCycler): the
 * current view's name on a glass pill between a chevron back and a chevron on.
 */
export function TeamViewCycler({
  view,
  onChange,
}: {
  view: TeamView;
  onChange: (view: TeamView) => void;
}) {
  const i = VIEWS.findIndex((v) => v.view === view);
  const other = VIEWS[(i + 1) % VIEWS.length];
  return (
    <div className="view-cycler" role="group" aria-label="Görünüm">
      {(["chevronLeft", null, "chevronRight"] as const).map((icon) =>
        icon ? (
          <button
            key={icon}
            type="button"
            className="view-cycler-arrow"
            aria-label={`${other.label} görünümüne geç`}
            title={other.label}
            onClick={() => onChange(other.view)}
          >
            <Icon name={icon} size={18} />
          </button>
        ) : (
          <span key="current" className="pill view-cycler-current" aria-live="polite">
            {VIEWS[i]?.label}
          </span>
        ),
      )}
    </div>
  );
}

/** Switches a team list between cards and rows; styled like the bracket's view tabs. */
export function TeamViewTabs({
  view,
  onChange,
}: {
  view: TeamView;
  onChange: (view: TeamView) => void;
}) {
  return (
    <div className="bracket-view-tabs" role="group" aria-label="Görünüm">
      {VIEWS.map((v) => (
        <button
          key={v.view}
          type="button"
          className="bracket-view-tab"
          aria-pressed={view === v.view}
          onClick={() => onChange(v.view)}
        >
          <Icon name={v.icon} />
          {v.label}
        </button>
      ))}
    </div>
  );
}
