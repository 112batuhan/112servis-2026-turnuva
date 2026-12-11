import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import type { Lobby } from "../api/types";
import { isLobbyLive, matchPagePath } from "../lib/bracket";
import { Link } from "react-router-dom";
import { Icon } from "./Icon";
import { TeamPopover } from "./TeamPopover";
import "./LobbyCapsule.css";

interface Props {
  lobby: Lobby;
  capacity: number;
  /** The viewer's team, marked in its cell. */
  myTeamId?: string | null;
  /** Called when the lobby's start time arrives, so the page can reload it as started. */
  onStart?: () => void;
  /** The round button at the capsule's end (join, or the check of the viewer's own lobby). */
  action?: ReactNode;
}

// Qual.svg's lobby body in its own pixels: the space before the first rule, a team's column, the
// end column after the last rule, the body's height, how far the rules stop short of its edges and
// where the middle rule starts and ends. LobbyCapsule.css lays the rest out with the same figures.
const LEAD = 68.4;
const COLUMN = 121.25;
const TAIL = 59.66;
const HEIGHT = 82.39;
const RULE_INSET = 6.06;
const MIDDLE_START = 43.06;
const MIDDLE_END_INSET = 8.71;
// setTimeout's longest wait; a later start re-arms.
const LONGEST_WAIT = 2 ** 31 - 1;

/**
 * A qualifier lobby as Qual.svg draws it: its letter on a pill (green upcoming, grey done, red live)
 * with the day on a navy tab above it and the time on one below, before a navy capsule that fades in
 * from the left; the teams on its two-row grid of frost rules (the viewer's in blue), the referee's
 * cell last with the whistle on the capsule's bottom edge, and in the end column the round join
 * button on the top row and the match page's pill under it.
 */
export function LobbyCapsule({ lobby, capacity, myTeamId, onStart, action }: Props) {
  const live = isLobbyLive(lobby);
  const at = new Date(lobby.starts_at);
  const columns = Math.ceil((capacity + 1) / 2);
  const width = LEAD + columns * COLUMN + TAIL;
  const state = lobby.concluded_at ? "done" : live ? "live" : lobby.open ? "open" : "due";
  useStartTimer(lobby.open ? lobby.starts_at : null, onStart);

  return (
    <article
      className={`lobby-capsule is-${state}`}
      aria-label={`Lobi ${lobby.name}`}
      style={{ "--cols": columns } as CSSProperties}
    >
      <div className="lobby-capsule-frame">
        <div className="lobby-capsule-body">
          <svg
            className="lobby-capsule-rules"
            width={width}
            height={HEIGHT}
            viewBox={`0 0 ${width} ${HEIGHT}`}
            aria-hidden="true"
          >
            <line x1={MIDDLE_START} y1={HEIGHT / 2} x2={width - MIDDLE_END_INSET} y2={HEIGHT / 2} />
            {Array.from({ length: columns + 1 }, (_, i) => (
              <line
                key={i}
                x1={LEAD + i * COLUMN}
                y1={RULE_INSET}
                x2={LEAD + i * COLUMN}
                y2={HEIGHT - RULE_INSET}
              />
            ))}
          </svg>
          <ol className="lobby-capsule-grid">
            {Array.from({ length: capacity }, (_, i) => {
              const team = lobby.teams[i];
              if (!team)
                return <li key={i} className="lobby-capsule-cell is-free" aria-label="Boş yer" />;
              return (
                <li
                  key={team.id}
                  className={
                    team.id === myTeamId ? "lobby-capsule-cell is-mine" : "lobby-capsule-cell"
                  }
                >
                  <TeamPopover team={team} className="lobby-capsule-team">
                    {team.name}
                  </TeamPopover>
                </li>
              );
            })}
            <li className="lobby-capsule-cell is-referee" title="Hakem">
              <span className="lobby-capsule-referee">
                {lobby.referee?.username ?? "Hakem yok"}
              </span>
              <span className="lobby-capsule-whistle" aria-hidden="true">
                <Icon name="whistle" size={16} />
              </span>
            </li>
          </ol>
          <div className="lobby-capsule-end">
            {live ? (
              <Link
                to={matchPagePath(lobby.id)}
                className="pill pill-sm lobby-capsule-live"
                aria-label="Canlı: maçı takip et"
                title="Canlı takip et"
              >
                <span className="lobby-capsule-live-dot" />
              </Link>
            ) : (
              <Link
                to={matchPagePath(lobby.id)}
                className="pill pill-sm pill-primary"
                title={lobby.concluded_at ? "Sonuçlar" : "Maç sayfası"}
              >
                MP
              </Link>
            )}
          </div>
        </div>
        <span className="lobby-capsule-tab is-day num">{at.toLocaleDateString("tr-TR")}</span>
        <span className="pill lobby-capsule-name">
          <span className="sr-only">Lobi </span>
          {lobby.name}
        </span>
        <span className="lobby-capsule-tab is-time num">
          {at.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" })}
        </span>
        {action && <div className="lobby-capsule-action">{action}</div>}
      </div>
    </article>
  );
}

/** Calls `onStart` when `startsAt` arrives, if it was still ahead when the lobby was shown. */
function useStartTimer(startsAt: string | null, onStart: (() => void) | undefined) {
  const onStartRef = useRef(onStart);
  useEffect(() => {
    onStartRef.current = onStart;
  });
  useEffect(() => {
    if (!startsAt) return;
    const target = Date.parse(startsAt);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const arm = () => {
      const left = target - Date.now();
      if (left <= 0) return;
      timer = setTimeout(
        () => (Date.now() >= target ? onStartRef.current?.() : arm()),
        Math.min(left, LONGEST_WAIT),
      );
    };
    arm();
    return () => clearTimeout(timer);
  }, [startsAt]);
}
