import type { CSSProperties } from "react";
import { Icon } from "../../../components/Icon";
import { MapOrigin } from "../../../components/MapCapsule";
import { bestOfLabel, type Standing } from "../../../lib/bestOf";
import { formatLength } from "../../../lib/format";
import {
  matchTeams,
  poolEntries,
  type DraftTurn,
  type MatchData,
  type MatchTeam,
  type PoolEntry,
} from "../../../lib/matchPool";
import "./MatchPool.css";

/**
 * A pool slot's label as the designs set it, the category and its number apart ("NM 1"); a
 * category with one slot is just its name ("TB").
 */
export function SlotLabel({ entry }: { entry: PoolEntry }) {
  const n = entry.label.slice(entry.abbreviation.length);
  return (
    <>
      {entry.abbreviation}
      {n && <span className="slot-label-n">{n}</span>}
    </>
  );
}

/** The mark a map carries once a team has banned or picked it: Maçlar3.svg's own glyphs. */
export function DraftMark({
  kind,
  team,
  size = 22,
  className,
}: {
  kind: "ban" | "pick";
  team: MatchTeam | null;
  size?: number;
  className?: string;
}) {
  const label = team
    ? `${team.name} ${kind === "ban" ? "banladı" : "seçti"}`
    : kind === "ban"
      ? "Ban"
      : "Pick";
  return (
    <span
      className={[
        "draft-mark",
        `is-${kind}`,
        team ? `is-team-${team.color}` : "is-team-none",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      title={label}
    >
      <Icon name={kind === "ban" ? "banMark" : "pickMark"} size={size} />
      <span className="sr-only">{label}</span>
    </span>
  );
}

interface Props {
  room: MatchData;
  /** The map the room has on, while the match is played. */
  currentEntry: PoolEntry | undefined;
  /** The next ban or pick, while the match is live. */
  turn: DraftTurn | null;
  standing: Standing | null;
  live: boolean;
}

/**
 * Maçlar3.svg's pool column: "Mappool" with the stage and its best of on a frost rule, each team's
 * bans as red pills over a rule in its side's colour, then every map on its cover, its slot pill
 * hanging off the start and, once a team has banned or picked it, the design's mark at the end in
 * that team's colour.
 */
export function MatchPool({ room, currentEntry, turn, standing, live }: Props) {
  const entries = poolEntries(room);
  const teams = matchTeams(room);
  const teamOf = (id: string) => teams.find((t) => t.id === id) ?? null;
  const bannedBy = new Map(room.bans.map((b) => [b.map_id, teamOf(b.team_id)]));
  const pickedBy = new Map(room.picks.map((p) => [p.map_id, teamOf(p.team_id)]));
  const bestOf = room.kind === "bracket" ? (room.stage?.best_of ?? null) : null;

  return (
    <section className="mpanel mpool" aria-labelledby="mpool-title">
      <header className="mpanel-head">
        <h2 id="mpool-title" className="mpanel-title">
          Mappool
        </h2>
        {room.stage && (
          <span className="mpanel-aside">
            {room.stage.name}
            {bestOf !== null && <> · {bestOfLabel(bestOf)}</>}
          </span>
        )}
      </header>

      {!room.stage && <p className="mpanel-note">Bu maça stage seçilmemiş.</p>}
      {room.stage && entries.length === 0 && (
        <p className="mpanel-note">
          {room.stage.published
            ? "Bu stage'in havuzunda map yok."
            : "Bu stage'in havuzu henüz yayımlanmadı."}
        </p>
      )}

      {teams.length === 2 && entries.length > 0 && (
        <BanBoard
          teams={teams}
          bans={room.bans}
          entries={entries}
          turn={live ? turn : null}
          standing={live ? standing : null}
        />
      )}

      {entries.length > 0 && (
        <ul className="mpool-list">
          {entries.map((entry) => (
            <PoolRow
              key={entry.map.id}
              entry={entry}
              banned={bannedBy.get(entry.map.id)}
              picked={pickedBy.get(entry.map.id)}
              current={live && room.concluded_at === null && currentEntry?.map.id === entry.map.id}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * Each team's bans over a rule in its side's colour, team 1 on the left; while the match is live,
 * the next step under them: whose ban or pick it is, or the tiebreaker.
 */
function BanBoard({
  teams,
  bans,
  entries,
  turn,
  standing,
}: {
  teams: MatchTeam[];
  bans: MatchData["bans"];
  entries: PoolEntry[];
  turn: DraftTurn | null;
  standing: Standing | null;
}) {
  const entryOf = (mapId: string) => entries.find((e) => e.map.id === mapId);
  return (
    <div className="mpool-draft">
      <div className="mpool-bans">
        {teams.map((team) => {
          const mine = bans.filter((b) => b.team_id === team.id);
          const next = turn?.kind === "ban" && turn.team?.id === team.id;
          return (
            <div key={team.id} className={`mpool-bans-side is-team-${team.color}`}>
              <ul className="mpool-bans-list" aria-label={`${team.name} banları`}>
                {mine.map((ban) => {
                  const entry = entryOf(ban.map_id);
                  return (
                    <li key={ban.map_id} className="pill mpool-ban">
                      {entry ? <SlotLabel entry={entry} /> : "?"}
                    </li>
                  );
                })}
                {next && (
                  <li className="mpool-ban is-next" title={`Sıradaki ban: ${team.name}`}>
                    <span aria-hidden="true">?</span>
                    <span className="sr-only">Sıradaki ban</span>
                  </li>
                )}
                {mine.length === 0 && !next && <li className="mpool-bans-none">Ban yok</li>}
              </ul>
            </div>
          );
        })}
      </div>
      {standing?.kind === "tiebreaker" ? (
        <p className="mpool-turn" role="status">
          <span className="pill pill-sm mpool-turn-tb">TB</span>
          Tiebreaker sırası
        </p>
      ) : (
        turn && (
          <p
            className={`mpool-turn${turn.team ? ` is-team-${turn.team.color}` : ""}`}
            role="status"
          >
            <DraftMark kind={turn.kind} team={turn.team} size={18} />
            <span>
              {turn.team ? (
                <>
                  <strong className="mpool-turn-team">{turn.team.name}</strong>{" "}
                  {turn.kind === "ban" ? "banlıyor" : "seçiyor"}
                </>
              ) : (
                <>Sıradaki: {turn.kind === "ban" ? "ban" : "pick"}</>
              )}
            </span>
          </p>
        )
      )}
    </div>
  );
}

function PoolRow({
  entry,
  banned,
  picked,
  current,
}: {
  entry: PoolEntry;
  banned: MatchTeam | null | undefined;
  picked: MatchTeam | null | undefined;
  current: boolean;
}) {
  const { map } = entry;
  const classes = [
    "mpool-entry",
    banned !== undefined && "is-banned",
    picked !== undefined && "is-picked",
    current && "is-current",
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <li className={classes} style={{ "--cat": entry.color } as CSSProperties}>
      <a
        className="mpool-row"
        href={`https://osu.ppy.sh/b/${map.beatmap_id}`}
        target="_blank"
        rel="noopener noreferrer"
        title={`${entry.label}: ${map.artist} - ${map.title} [${map.version}], osu!'da aç`}
      >
        <span className="mpool-cover" aria-hidden="true">
          {map.cover_url && <img src={map.cover_url} alt="" loading="lazy" />}
        </span>
        <span className="pill mpool-label">
          <SlotLabel entry={entry} />
        </span>
        <span className="mpool-text">
          <span className="mpool-title">
            {map.artist} - {map.title}
          </span>
          <span className="mpool-meta">
            <span className="num">{map.star_rating.toFixed(2)}★</span>
            <span className="num">{formatLength(map.total_length)}</span>
            <span>
              <span className="num">{Math.round(map.bpm)}</span> BPM
            </span>
            <span className="mpool-version">{map.version}</span>
          </span>
        </span>
      </a>
      <MapOrigin origin={map.origin} className="mpool-origin" />
      {banned !== undefined ? (
        <DraftMark kind="ban" team={banned} size={26} className="mpool-mark" />
      ) : picked !== undefined ? (
        <DraftMark kind="pick" team={picked} size={26} className="mpool-mark" />
      ) : (
        current && <span className="pill pill-sm mpool-now">Odada</span>
      )}
    </li>
  );
}
