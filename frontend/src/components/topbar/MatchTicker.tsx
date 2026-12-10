import { useEffect, useState } from "react";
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

/** How long each live match stays in the top bar when several are being played. */
const CYCLE_MS = 6000;

/**
 * The matches the top bar shows: all those being played (it cycles through them), else the next
 * with both teams, else the latest result.
 */
function pick(matches: BracketMatch[]): BracketMatch[] {
  const live = matches.filter((m) => isLive(m)).sort(compareByTime);
  if (live.length) return live;
  const next = matches
    .filter((m) => !m.concluded_at && m.starts_at && m.team1_id && m.team2_id)
    .sort(compareByTime);
  if (next.length) return [next[0]];
  const last = matches
    .filter((m) => m.concluded_at)
    .sort((a, b) => (b.concluded_at ?? "").localeCompare(a.concluded_at ?? ""))[0];
  return last ? [last] : [];
}

/**
 * One match under the top bar's right rule, in the designs' compact form: its code, the two teams
 * in their sides' colours around the score, then the way to its page and to its osu! room. With
 * several matches live it shows each in turn (held while hovered or focused), and a counter that
 * also steps to the next one.
 */
export function MatchTicker({ bracket }: { bracket: PublicBracket | null }) {
  const matches = bracket ? pick(bracket.matches) : [];
  const count = matches.length;
  const [index, setIndex] = useState(0);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const held = hovered || focused;

  useEffect(() => {
    if (count < 2 || held) return;
    const timer = window.setInterval(() => setIndex((i) => (i + 1) % count), CYCLE_MS);
    return () => window.clearInterval(timer);
  }, [count, held]);

  const match = count ? matches[index % count] : undefined;
  if (!bracket || !match) return null;
  const team = (id: string | null) => (id ? bracket.teams.find((t) => t.id === id) : undefined);
  const live = isLive(match);
  const scored = match.team1_score !== null && match.team2_score !== null;
  const room = match.rooms[match.rooms.length - 1];

  return (
    <div
      className={live ? "match-ticker is-live" : "match-ticker"}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setFocused(false);
      }}
    >
      {count > 1 && (
        <button
          type="button"
          className="match-ticker-count num"
          title="Sonraki canlı maç"
          aria-label={`Canlı maç ${(index % count) + 1}/${count}, sonrakine geç`}
          onClick={() => setIndex((i) => (i + 1) % count)}
        >
          {(index % count) + 1}/{count}
        </button>
      )}
      <div
        key={match.id}
        className={count > 1 ? "match-ticker-slide is-cycling" : "match-ticker-slide"}
      >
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
    </div>
  );
}
