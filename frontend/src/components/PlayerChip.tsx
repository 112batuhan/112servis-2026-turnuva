import type { Player } from "../api/types";
import { formatBadges, formatRank } from "../lib/format";
import "./PlayerChip.css";

export function PlayerChip({ player }: { player: Player }) {
  return (
    <div className="player-chip">
      {player.avatar_url && (
        <img className="player-chip-avatar" src={player.avatar_url} alt="" loading="lazy" />
      )}
      <div className="player-chip-text">
        <a
          className="player-chip-name"
          href={`https://osu.ppy.sh/users/${player.osu_id}`}
          target="_blank"
          rel="noopener noreferrer"
        >
          {player.username}
        </a>
        <span className="player-chip-meta">
          {formatRank(player.global_rank)}
          {formatBadges(player.badge_count)}
          {/* Every player is assumed Turkish; only the exceptions are worth naming. */}
          {player.country_code && player.country_code !== "TR" && <> · {player.country_code}</>}
        </span>
      </div>
    </div>
  );
}
