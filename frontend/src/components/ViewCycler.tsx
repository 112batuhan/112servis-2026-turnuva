import { Icon } from "./Icon";
import "./bracket/BracketViewTabs.css";

/**
 * The public pages' way to switch the view, as the designs draw it: the current view's name on a
 * glass pill between a chevron back and a chevron on. The pill itself steps on too, round to the
 * first after the last, so a click anywhere on the switch moves it.
 */
export function ViewCycler<V extends string>({
  views,
  view,
  onChange,
}: {
  views: readonly { view: V; label: string }[];
  view: V;
  onChange: (view: V) => void;
}) {
  const i = Math.max(
    0,
    views.findIndex((v) => v.view === view),
  );
  const prev = views[(i + views.length - 1) % views.length];
  const next = views[(i + 1) % views.length];
  const arrow = (to: typeof next, icon: "chevronLeft" | "chevronRight") => (
    <button
      type="button"
      className="view-cycler-arrow"
      aria-label={`${to.label} görünümüne geç`}
      title={to.label}
      onClick={() => onChange(to.view)}
    >
      <Icon name={icon} size={18} />
    </button>
  );
  return (
    <div className="view-cycler" role="group" aria-label="Görünüm">
      {arrow(prev, "chevronLeft")}
      {/* Named by the view it shows (what the eye reads); the title says where a click goes. */}
      <button
        type="button"
        className="pill view-cycler-current"
        aria-live="polite"
        title={`${next.label} görünümüne geç`}
        onClick={() => onChange(next.view)}
      >
        {views[i].label}
      </button>
      {arrow(next, "chevronRight")}
    </div>
  );
}
