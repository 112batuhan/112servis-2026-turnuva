import type { CSSProperties, ReactNode } from "react";
import type { Lobby } from "../api/types";
import { isLobbyLive, matchPagePath } from "../lib/bracket";
import { Link } from "react-router-dom";
import { Countdown } from "./Countdown";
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

/**
 * A qualifier lobby as the designs draw it: its letter on a green pill with the day above and the
 * time below, its teams on a two-row grid of a navy capsule (the viewer's in blue) and the referee's
 * cell last, the room's links and the round join button at its end.
 */
export function LobbyCapsule({ lobby, capacity, myTeamId, onStart, action }: Props) {
  const live = isLobbyLive(lobby);
  const at = new Date(lobby.starts_at);
  const cells = capacity + 1;
  const columns = Math.ceil(cells / 2);
  const room = lobby.rooms[lobby.rooms.length - 1];
  const state = lobby.concluded_at ? "done" : live ? "live" : lobby.open ? "open" : "due";

  return (
    <article className={`lobby-capsule is-${state}`} aria-label={`Lobi ${lobby.name}`}>
      <div className="lobby-capsule-head">
        <span className="lobby-capsule-tab num">{at.toLocaleDateString("tr-TR")}</span>
        <span className="pill pill-lg lobby-capsule-name">
          <span className="sr-only">Lobi </span>
          {lobby.name}
        </span>
        <span className="lobby-capsule-tab num">
          {at.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" })}
        </span>
      </div>
      <div className="lobby-capsule-body">
        <ol className="lobby-capsule-grid" style={{ "--cols": columns } as CSSProperties}>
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
            <span>{lobby.referee?.username ?? "Hakem yok"}</span>
            <span className="lobby-capsule-whistle" aria-hidden="true">
              <Icon name="whistle" size={13} />
            </span>
          </li>
        </ol>
        <div className="lobby-capsule-end">
          {lobby.open && !live && (
            <Countdown
              to={lobby.starts_at}
              suffix="kaldı"
              className="lobby-capsule-countdown"
              onElapsed={onStart}
            />
          )}
          {lobby.concluded_at && <span className="lobby-capsule-state">Tamamlandı</span>}
          {!lobby.open && !lobby.concluded_at && !live && (
            <span className="lobby-capsule-state">Başladı</span>
          )}
          <span className="lobby-capsule-links">
            <Link
              to={matchPagePath(lobby.id)}
              className="pill pill-sm pill-primary"
              title={live ? "Canlı takip et" : "Maç sayfası"}
            >
              MP
            </Link>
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
            {live && (
              <Link
                to={matchPagePath(lobby.id)}
                className="pill pill-sm lobby-capsule-live"
                aria-label="Canlı: maçı takip et"
              >
                <span className="lobby-capsule-live-dot" />
              </Link>
            )}
          </span>
        </div>
      </div>
      {action && <div className="lobby-capsule-action">{action}</div>}
    </article>
  );
}
