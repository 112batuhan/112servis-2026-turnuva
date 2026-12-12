import { useEffect, useRef, useState, type ReactNode } from "react";
import { API_URL } from "../api/client";
import { BannerEmblem } from "./BannerEmblem";
import type { Player, QualifierPlace, Team } from "../api/types";
import { RANK_WARNING_LABELS } from "../lib/eligibility";
import { formatBadges, formatRank, formatTeamValue } from "../lib/format";
import { teamAnchorId } from "../lib/teamLink";
import { Icon } from "./Icon";
import { IconButton } from "./IconButton";
import { TeamMatches } from "./TeamMatches";
import "./TeamPlate.css";

interface Props {
  team: Team<Player>;
  /** lg: the player's own team on /team, twice the size. */
  size?: "md" | "lg";
  /** Its place in the qualifier; left out, none is shown. */
  qualifier?: QualifierPlace | null;
  /** The value pill's text; defaults to the team value. */
  value?: ReactNode;
  /** Adds a button that shows the team's matches over the plate. */
  showMatches?: boolean;
  /** Marks the team someone was linked to. */
  highlight?: boolean;
  /** Under the name pill (the owner's banner upload on /team). */
  children?: ReactNode;
  /** In place of the name pill's text (an editable name on /team). */
  name?: ReactNode;
  /** A player's state where the plate is shown live (the match page): `away` dims one not in the room. */
  playerState?: (player: Player) => PlayerState | undefined;
}

export interface PlayerState {
  away?: boolean;
  /** Why they're dimmed, read out and in the tooltip. */
  awayLabel?: string;
}

/**
 * A team as Takımlar.svg draws it: its banner on a capsule, its value on a mint pill on the
 * banner's top edge and its name on one on the bottom edge, each player's avatar in a pill frame
 * on a side edge with their name and rank under it. A team over the rank limit wears its value in
 * red.
 */
export function TeamPlate({
  team,
  size = "md",
  qualifier,
  value,
  showMatches,
  highlight,
  children,
  name,
  playerState,
}: Props) {
  const [matchesOpen, setMatchesOpen] = useState(false);
  const overlayRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (matchesOpen) overlayRef.current?.focus({ preventScroll: true });
  }, [matchesOpen]);
  const close = () => {
    setMatchesOpen(false);
    toggleRef.current?.focus({ preventScroll: true });
  };
  const [left, right] = team.players;
  const classes = [
    "team-plate",
    `is-${size}`,
    team.rank_warning && "is-warning",
    highlight && "is-target",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <article id={teamAnchorId(team.id)} className={classes} aria-label={team.name}>
      <div className="team-plate-banner" aria-hidden="true">
        {team.banner_url ? (
          <img src={`${API_URL}${team.banner_url}`} alt="" loading="lazy" />
        ) : (
          <span className="team-plate-empty">
            <BannerEmblem />
          </span>
        )}
      </div>
      <span
        className="pill team-plate-value num"
        title={team.rank_warning ? RANK_WARNING_LABELS[team.rank_warning] : "Takım değeri"}
      >
        {value ?? formatTeamValue(team.team_value)}
        {qualifier && <QualifierPlace place={qualifier} />}
      </span>
      {[left, right].map((p, i) =>
        p ? (
          <PlayerCorner
            key={p.id}
            player={p}
            side={i === 0 ? "left" : "right"}
            state={playerState?.(p)}
          />
        ) : (
          <span key={i} className={`team-plate-player is-${i === 0 ? "left" : "right"} is-empty`}>
            <span className="team-plate-avatar" />
            <span className="team-plate-player-name">Boş</span>
          </span>
        ),
      )}
      <div className="team-plate-foot">
        <h3 className="pill team-plate-name">{name ?? team.name}</h3>
        {children}
      </div>
      {showMatches && (
        <button
          ref={toggleRef}
          type="button"
          className="team-plate-matches-toggle"
          aria-expanded={matchesOpen}
          aria-label={`${team.name} maçları`}
          title="Maçlar"
          onClick={() => setMatchesOpen(true)}
        >
          <Icon name="bracket" size={14} />
        </button>
      )}
      {matchesOpen && (
        <div
          ref={overlayRef}
          className="team-plate-matches"
          role="region"
          aria-label={`${team.name} maçları`}
          tabIndex={-1}
          onKeyDown={(e) => {
            if (e.key !== "Escape") return;
            e.stopPropagation();
            close();
          }}
        >
          <div className="team-plate-matches-head">
            <h3>{team.name}</h3>
            <IconButton icon="close" label="Maçları kapat" onClick={close} />
          </div>
          <TeamMatches teamId={team.id} />
        </div>
      )}
    </article>
  );
}

/** The team's qualifier place, beside its value in the same pill: "21.365 | #7". */
function QualifierPlace({ place }: { place: QualifierPlace }) {
  const note = place.eliminated ? "bracket'e giremedi" : place.pending ? "lobisi sürüyor" : null;
  const classes = ["team-plate-seed", place.eliminated && "is-out", place.pending && "is-pending"]
    .filter(Boolean)
    .join(" ");
  return (
    <span className={classes} title={`Eleme sıralaması${note ? `: ${note}` : ""}`}>
      <span className="sr-only">, eleme sıralaması </span>#{place.rank}
      {note && <span className="sr-only"> ({note})</span>}
    </span>
  );
}

function PlayerCorner({
  player,
  side,
  state,
}: {
  player: Player;
  side: "left" | "right";
  state?: PlayerState;
}) {
  return (
    <a
      className={`team-plate-player is-${side}${state?.away ? " is-away" : ""}`}
      href={`https://osu.ppy.sh/users/${player.osu_id}`}
      target="_blank"
      rel="noopener noreferrer"
      title={state?.away ? state.awayLabel : undefined}
    >
      <span className="team-plate-avatar">
        {player.avatar_url && <img src={player.avatar_url} alt="" loading="lazy" />}
      </span>
      <span className="team-plate-player-name">{player.username}</span>
      <span className="team-plate-rank num">
        {formatRank(player.global_rank)}
        {formatBadges(player.badge_count)}
        {player.country_code && player.country_code !== "TR" && ` · ${player.country_code}`}
      </span>
      {state?.away && state.awayLabel && <span className="sr-only">, {state.awayLabel}</span>}
    </a>
  );
}
