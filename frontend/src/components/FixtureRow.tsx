import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import type { BracketMatch, Team } from "../api/types";
import { stageLabel } from "../lib/bestOf";
import {
  hasMatchPage,
  isLive,
  matchCode,
  matchPagePath,
  scoreHalves,
  sourceLabel,
  winningSlot,
  type Source,
} from "../lib/bracket";
import { Icon } from "./Icon";
import "./FixtureRow.css";

interface Props {
  match: BracketMatch;
  /** Where the teams and score lead, usually the match's page or its place on the bracket. */
  to: string;
  team1: Team | undefined;
  team2: Team | undefined;
  /** What feeds each empty slot ("W3 kazananı"). */
  sources?: [Source | null, Source | null];
  /** Marks the viewer's own team in the row. */
  ownTeamId?: string | null;
  /** Shows the stage and its best of ("Son 32 - Bo9"), where the list isn't already one stage's. */
  showStage?: boolean;
  /** At the row's end, e.g. the Discord bell on the matches page. */
  actions?: ReactNode;
  /** Marks the row a search found or a link pointed at. */
  highlight?: boolean;
  id?: string;
}

function dayAndTime(iso: string): [string, string] {
  const at = new Date(iso);
  return [
    at.toLocaleDateString("tr-TR"),
    at.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" }),
  ];
}

/**
 * One match as the designs' capsule: its code as a pill, the day and time, the two teams in their
 * sides' colours (team 1 green, team 2 purple, as the osu! room seats them) around the score and
 * the crossed blades, who referees and streams it, then the way to its page ("MP"), its osu! room
 * and, while it's played, the live dot. The code pill and the live pill hang on the capsule's two
 * ends, half outside it, as the designs draw them. A potential match (`potential_of`) reads as one that may
 * never be played: "olası" by its code and its capsule on a dashed edge.
 */
export function FixtureRow({
  match,
  to,
  team1,
  team2,
  sources,
  ownTeamId,
  showStage,
  actions,
  highlight,
  id,
}: Props) {
  const winner = winningSlot(match);
  const live = isLive(match);
  const halves = match.concluded_at || live ? scoreHalves(match) : null;
  const potential = match.potential_of !== undefined;
  const room = match.rooms[match.rooms.length - 1];
  const when = match.starts_at ? dayAndTime(match.starts_at) : null;

  const side = (slot: 1 | 2) => {
    const team = slot === 1 ? team1 : team2;
    const source = sources?.[slot - 1] ?? null;
    const classes = [
      "fixture-team",
      `is-slot-${slot}`,
      winner !== null && winner !== slot ? "is-loser" : "",
      team && team.id === ownTeamId ? "is-own" : "",
      team ? "" : "is-empty",
    ]
      .filter(Boolean)
      .join(" ");
    return (
      <span className={classes}>
        {team ? team.name : source ? sourceLabel(source) : "Belirlenmedi"}
      </span>
    );
  };

  return (
    <div
      id={id}
      className={[
        "fixture-row",
        live && "is-live",
        potential && "is-potential",
        actions && "has-actions",
        highlight && "is-highlighted",
      ]
        .filter(Boolean)
        .join(" ")}
      title={potential ? "İki takım da bu maça gelirse oynanır" : undefined}
    >
      <span className="fixture-code-cell">
        <span className={`pill pill-sm pill-code fixture-edge is-${match.side}`}>
          {matchCode(match)}
        </span>
        {potential && <span className="fixture-potential">olası</span>}
      </span>
      <span className="fixture-when num">
        {when ? (
          <>
            <span>{when[0]}</span>
            <span>{when[1]}</span>
          </>
        ) : (
          <span className="fixture-no-time">Saat yok</span>
        )}
      </span>
      <Link to={to} className="fixture-versus">
        {side(1)}
        <span
          className="fixture-score"
          aria-label={
            halves
              ? match.forfeit_slot && match.concluded_at
                ? "Hükmen sonuç"
                : live
                  ? "Canlı skor"
                  : "Skor"
              : "Oynanmadı"
          }
        >
          {halves ? (
            <>
              {/* Keyed by the figure, so a half that changes while live is new and flashes once. */}
              <span key={`1:${halves[0]}`} className="num">
                {halves[0]}
              </span>
              <Icon name="vs" size={13} className="fixture-vs" />
              <span key={`2:${halves[1]}`} className="num">
                {halves[1]}
              </span>
            </>
          ) : (
            <Icon name="vs" size={13} className="fixture-vs" />
          )}
        </span>
        {side(2)}
      </Link>
      <span className="fixture-staff">
        <span className={match.referee ? "fixture-person" : "fixture-person is-none"}>
          <span className="fixture-person-badge is-referee" title="Hakem">
            <Icon name="whistle" size={16} />
          </span>
          <span className="fixture-person-name">{match.referee?.username ?? "Hakem yok"}</span>
        </span>
        <span className={match.streamer ? "fixture-person" : "fixture-person is-none"}>
          <span className="fixture-person-badge is-streamer" title="Yayıncı">
            <Icon name="headset" size={16} />
          </span>
          <span className="fixture-person-name">{match.streamer?.username ?? "Yayın yok"}</span>
        </span>
      </span>
      {showStage && match.stage && (
        <span className="fixture-stage">{stageLabel(match.stage).replace(" · ", " - ")}</span>
      )}
      <span className="fixture-links">
        {hasMatchPage(match) ? (
          <Link
            to={matchPagePath(match.id)}
            className="pill pill-sm pill-primary"
            title={live ? "Canlı takip et" : "Maç sayfası"}
          >
            MP
          </Link>
        ) : (
          <span className="fixture-link-gap" />
        )}
        {room ? (
          <a
            className="pill pill-sm pill-osu num fixture-room"
            href={room.url}
            target="_blank"
            rel="noreferrer"
            title="osu!'daki maç odası"
          >
            {room.mp_id}
          </a>
        ) : (
          <span className="fixture-room-gap" />
        )}
        {live && (
          <Link
            to={matchPagePath(match.id)}
            className="pill pill-sm fixture-edge fixture-live"
            aria-label="Canlı: maçı takip et"
            title="Canlı takip et"
          >
            <span className="fixture-live-dot" />
          </Link>
        )}
      </span>
      {actions && <span className="fixture-actions">{actions}</span>}
    </div>
  );
}
