import { Icon } from "./Icon";
import "./BannerEmblem.css";

/**
 * The top bar's trophy in its halo, in a team banner's place while the team has none. It sits
 * centred in the nearest positioned box, its trophy a share of that box's height (`--emblem-size`),
 * with the halo laid out round it exactly as in the top bar; the box clips the halo's spill. The
 * halo is a background, not an <img>, so the banner boxes' own `img` rules leave it alone.
 */
export function BannerEmblem({ className = "" }: { className?: string }) {
  return (
    <span className={`banner-emblem ${className}`} aria-hidden="true">
      <span className="banner-emblem-halo" />
      <Icon name="trophy" size={84} className="banner-emblem-trophy" />
    </span>
  );
}
