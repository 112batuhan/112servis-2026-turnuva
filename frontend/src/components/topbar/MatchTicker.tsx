import { Link } from "react-router-dom";
import type { BracketMatch, PublicBracket } from "../../api/types";
import {
  compareByTime,
  fixturePath,
  hasMatchPage,
  isLive,
  matchCode,
  matchPagePath,
} from "../../lib/bracket";
import { Icon } from "../Icon";
import "./MatchTicker.css";

/** The match the top bar shows: one being played, else the next with both teams, else the latest result. */
function pick(matches: BracketMatch[]): BracketMatch | undefined {
  const live = matches.filter((m) => isLive(m)).sort(compareByTime);
  if (live.length) return live[0];
  const next = matches
    .filter((m) => !m.concluded_at && m.starts_at && m.team1_id && m.team2_id)
    .sort(compareByTime);
  if (next.length) return next[0];
  return matches
    .filter((m) => m.concluded_at)
    .sort((a, b) => (b.concluded_at ?? "").localeCompare(a.concluded_at ?? ""))[0];
}

/**
 * One match under the top bar's right rule, in the designs' compact form: its code, the two teams
 * in their sides' colours around the score, then the way to its page and to its osu! room.
 */
export function MatchTicker({ bracket }: { bracket: PublicBracket | null }) {
  const match = bracket ? pick(bracket.matches) : undefined;
  if (!bracket || !match) return null;
  const team = (id: string | null) => (id ? bracket.teams.find((t) => t.id === id) : undefined);
  const live = isLive(match);
  const scored = match.team1_score !== null && match.team2_score !== null;
  const room = match.rooms[match.rooms.length - 1];

  return (
    <div className={live ? "match-ticker is-live" : "match-ticker"}>
      <Link to={fixturePath(match)} className="match-ticker-main">
        <span className={`pill pill-sm pill-code is-${match.side}`}>{matchCode(match)}</span>
        <span className="match-ticker-team is-slot-1">{team(match.team1_id)?.name ?? "?"}</span>
        <span className="match-ticker-score" aria-label={scored ? "Skor" : undefined}>
          {scored ? (
            <>
              <span className="num">{match.team1_score}</span>
              <Icon name="vs" size={12} className="match-ticker-vs" />
              <span className="num">{match.team2_score}</span>
            </>
          ) : (
            <Icon name="vs" size={12} className="match-ticker-vs" />
          )}
        </span>
        <span className="match-ticker-team is-slot-2">{team(match.team2_id)?.name ?? "?"}</span>
      </Link>
      {hasMatchPage(match) && (
        <Link
          to={matchPagePath(match.id)}
          className="pill pill-sm pill-primary"
          title={live ? "Canlı takip et" : "Maç sayfası"}
        >
          MP
        </Link>
      )}
      {room && (
        <a
          className="pill pill-sm pill-osu num"
          href={room.url}
          target="_blank"
          rel="noreferrer"
          title="osu!'daki maç odası"
        >
          {room.mp_id}
        </a>
      )}
    </div>
  );
}
