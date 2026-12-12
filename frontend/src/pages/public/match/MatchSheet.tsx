import { useState, type CSSProperties, type ReactNode } from "react";
import { Countdown } from "../../../components/Countdown";
import { Icon } from "../../../components/Icon";
import { IconButton } from "../../../components/IconButton";
import { useNow } from "../../../components/match/MapClock";
import { playerLines, type PlayerLine } from "../../../components/match/ScoreSheet";
import { isFreemod, sameName, splitMods, type RoomState } from "../../../lib/bancho";
import { bestOfLabel, standingOf } from "../../../lib/bestOf";
import { formatClock, formatLength, formatScore } from "../../../lib/format";
import { poolRows, type ResultRow, type RosterPlayer, type TeamTotal } from "../../../lib/liveRoom";
import { poolEntries, type MatchTeam, type PoolEntry } from "../../../lib/matchPool";
import type { MatchPageState } from "../../../lib/useMatchPage";
import { DraftMark, SlotLabel } from "./MatchPool";
import "./MatchSheet.css";

/**
 * Maçlar3.svg's score: "Skor" with the match score in the middle (the side ahead on a full pill,
 * the other's figure standing on a low one) over a frost rule, then every map played, newest
 * first: the team that picked it as the design's star in its colour, its order, its slot pill, the
 * map, and each team's total on a pill in its column, the winner's lit. A map opens into its
 * players, best first, each score in their team's column, the column's pill growing down to hold
 * them. While a map is played it leads the list with its clock. A qualifier lobby lists its maps
 * with the team ahead on each.
 */
export function MatchSheet({ page }: { page: MatchPageState }) {
  const { match, teams, tally, finished, roster, lobby, currentEntry, played } = page;
  const [open, setOpen] = useState<Record<string, boolean>>({});
  if (!match) return null;
  const bracket = teams.length === 2 && tally !== null;
  const entries = poolEntries(match);
  const concluded = match.concluded_at !== null;
  const rows: ResultRow[] = tally?.rows ?? poolRows(finished, entries);
  const outsidePool = tally?.outsidePool ?? finished.length - rows.length;
  const latest = rows.length > 0 ? rows[rows.length - 1].key : null;
  const isOpen = (key: string) => open[key] ?? key === latest;
  const toggle = (key: string) => setOpen((o) => ({ ...o, [key]: !isOpen(key) }));
  const teamName = (id: string) => match.teams.find((t) => t.id === id)?.name ?? "?";
  const hasRoom = match.rooms.length > 0;
  // The map on in the room, while it's being played or hasn't been played yet.
  const onNow =
    hasRoom &&
    !concluded &&
    lobby.beatmapId !== null &&
    (lobby.playing || (currentEntry !== undefined && !played.has(currentEntry.map.id)));
  const empty = rows.length === 0 && match.manual_results.length === 0 && !onNow;

  return (
    <section
      className={`msheet ${bracket ? "is-versus" : "is-lobby"}`}
      aria-labelledby="msheet-title"
    >
      <div className="msheet-head">
        <h2 id="msheet-title" className="mpanel-title">
          {bracket ? "Skor" : "Maplar"}
        </h2>
        {bracket && <Scoreline page={page} />}
        <p className="msheet-status">
          <SheetStatus page={page} />
        </p>
      </div>
      {bracket && <StandingNote page={page} />}

      {empty && (
        <div className="msheet-empty">
          {hasRoom || concluded ? (
            <p>
              Havuzdan bir map bitince burada skorlarıyla listelenir
              {bracket ? "; kazanan takımın skoru yanar" : ""}.
            </p>
          ) : (
            <Waiting startsAt={match.starts_at} />
          )}
        </div>
      )}

      <ol className="msheet-list">
        {onNow && (
          <NowRow
            n={rows.length + 1}
            entry={currentEntry}
            name={lobby.beatmapName}
            beatmapId={lobby.beatmapId}
            playing={lobby.playing}
            startedAt={lobby.playing ? lobby.mapStartedAt : null}
            pickedBy={
              currentEntry
                ? (teams.find(
                    (t) =>
                      t.id === match.picks.find((p) => p.map_id === currentEntry.map.id)?.team_id,
                  ) ?? null)
                : null
            }
            players={nowPlayers(lobby, currentEntry, roster, bracket ? teams : null)}
            versus={bracket}
            freemod={isFreemod(lobby.mods)}
            expanded={open.now ?? false}
            onToggle={() => setOpen((o) => ({ ...o, now: !(o.now ?? false) }))}
          />
        )}
        {rows
          .map((row, i) => ({ row, n: i + 1 }))
          .reverse()
          .map(({ row, n }) => {
            const pick = match.picks.find((p) => p.map_id === row.entry.map.id);
            const pickedBy = (pick && teams.find((t) => t.id === pick.team_id)) ?? null;
            const freemod = row.entry.freemod || row.result.freemod;
            return (
              <MapRow
                key={row.key}
                n={n}
                row={row}
                pickedBy={pickedBy}
                players={playerLines(row.result, freemod, roster)}
                teams={bracket ? teams : null}
                teamName={teamName}
                expanded={isOpen(row.key)}
                onToggle={() => toggle(row.key)}
              />
            );
          })}
        {match.manual_results.map((manual) => {
          const entry = entries.find((e) => e.map.id === manual.map_id);
          return (
            <li key={manual.id} className="msheet-map is-manual">
              <span className="msheet-pickmark" />
              <span className="msheet-order" title="Hakem kararı">
                <Icon name="gavel" size={15} />
              </span>
              {entry && (
                <span className="pill msheet-label" style={labelStyle(entry)}>
                  <SlotLabel entry={entry} />
                </span>
              )}
              <span className="msheet-map-text">
                <span className="msheet-map-title">
                  {entry ? `${entry.map.artist} - ${entry.map.title}` : "Map dışı puan"}
                </span>
                <span className="msheet-sub">Hakem kararı{manual.note && `: ${manual.note}`}</span>
              </span>
              {bracket ? (
                teams.map((team) => (
                  <span
                    key={team.id}
                    className={`msheet-score is-team-${team.color}${team.id === manual.team_id ? " is-winner" : ""}`}
                  >
                    {team.id === manual.team_id ? "+1" : "–"}
                  </span>
                ))
              ) : (
                <span className="msheet-score is-lead">{teamName(manual.team_id)} +1</span>
              )}
            </li>
          );
        })}
      </ol>

      {outsidePool > 0 && (
        <p className="msheet-note">
          Havuzda olmayan {outsidePool} map (ısınma ya da yanlış map) sayılmıyor.
        </p>
      )}
    </section>
  );
}

const labelStyle = (entry: PoolEntry) => ({ "--cat": entry.color }) as CSSProperties;

/**
 * The match score between the title and the status: each team's figure in its side's colour, the
 * side ahead on a full pill, the other's figure standing on a low one, the crossed blades between
 * (red while the match is live). A forfeit shows W and FF.
 */
function Scoreline({ page }: { page: MatchPageState }) {
  const { match, teams, tally, live } = page;
  if (!match || !tally) return null;
  const forfeit = match.forfeit_slot;
  const figures: [string, string] = forfeit
    ? forfeit === 1
      ? ["FF", "W"]
      : ["W", "FF"]
    : match.concluded_at !== null
      ? [String(match.team1_score ?? "–"), String(match.team2_score ?? "–")]
      : [String(tally.team1), String(tally.team2)];
  const lead =
    figures[0] === figures[1]
      ? null
      : figures[0] === "W" || Number(figures[0]) > Number(figures[1])
        ? 0
        : 1;
  return (
    <p className="msheet-scoreline">
      {teams.map((team, i) => (
        <span
          key={team.id}
          className={`msheet-figure is-team-${team.color}${lead === i ? " is-ahead" : ""}${i === 1 ? " is-second" : ""}`}
        >
          <span className="sr-only">{team.name}: </span>
          {figures[i]}
          {i === 0 && <span className="sr-only">, </span>}
        </span>
      ))}
      <Icon name="vs" size={14} className={`msheet-vs${live ? " is-live" : ""}`} />
    </p>
  );
}

/** At the head's end: whether the score is still moving. */
function SheetStatus({ page }: { page: MatchPageState }) {
  const { match, teams, live, finished, tally } = page;
  if (!match) return null;
  if (match.kind !== "bracket")
    return (
      <>
        <span className="num">{(tally?.rows ?? finished).length}</span> map oynandı
      </>
    );
  if (match.forfeit_slot) return <>Hükmen: {teams[match.forfeit_slot - 1]?.name} çekildi</>;
  if (match.concluded_at) return <>Maç bitti</>;
  if (live) return <>Map bittikçe güncellenir</>;
  return <>Henüz başlamadı</>;
}

/**
 * Under the rule while the match is played: a team on match point, a team that has its wins (the
 * referee still concludes it), or a score past the best of.
 */
function StandingNote({ page }: { page: MatchPageState }) {
  const { match, teams, tally } = page;
  if (!match || !tally || match.concluded_at !== null || match.forfeit_slot) return null;
  const bestOf = match.stage?.best_of ?? null;
  if (bestOf === null) return null;
  const standing = standingOf(bestOf, tally.team1, tally.team2);
  let body: ReactNode = null;
  let tone = "";
  if (standing.kind === "matchPoint") {
    const team = teams[standing.slots[0] - 1];
    tone = `is-team-${team.color}`;
    body = (
      <>
        <strong>Maç sayısı:</strong> <span className="msheet-standing-team">{team.name}</span> bir
        map daha alırsa kazanır
      </>
    );
  } else if (standing.kind === "won") {
    const team = teams[standing.slot - 1];
    tone = `is-team-${team.color}`;
    body = (
      <>
        <strong className="msheet-standing-team">{team.name} maçı aldı</strong> · hakem onaylayınca
        kesinleşir
      </>
    );
  } else if (standing.kind === "over") {
    tone = "is-over";
    body = <>Skor {bestOfLabel(bestOf)}'u aşıyor; sayılan map'ler hakemce kontrol edilecek</>;
  }
  if (!body) return null;
  return (
    <p className={`msheet-standing ${tone}`} role="status">
      {body}
    </p>
  );
}

/** Before the room is open: how long until the match, and what will show up here. */
function Waiting({ startsAt }: { startsAt: string | null }) {
  const future = startsAt !== null && new Date(startsAt).getTime() > Date.now();
  return (
    <>
      {/* The time itself heads the column; here, how long until it. */}
      {startsAt && future ? (
        <p className="msheet-waiting-time">
          <Countdown to={startsAt} suffix="kaldı" className="msheet-countdown" />
        </p>
      ) : (
        !startsAt && <p className="msheet-waiting-time">Maçın saati henüz belli değil</p>
      )}
      <p>
        Hakem odayı açınca oyuncular, oynanan map ve skor burada canlı görünür; sayfayı yenilemen
        gerekmez.
      </p>
    </>
  );
}

/**
 * The map on in the room at the top of the list: its order, slot and name, and in the score
 * columns its clock (the time left of the pool's length from the start, or how long it is before
 * it starts) over a bar that fills as it's played.
 */
function NowRow({
  n,
  entry,
  name,
  beatmapId,
  playing,
  startedAt,
  pickedBy,
  players,
  versus,
  freemod,
  expanded,
  onToggle,
}: {
  n: number;
  entry: PoolEntry | undefined;
  name: string | null;
  beatmapId: number | null;
  playing: boolean;
  startedAt: number | null;
  pickedBy: MatchTeam | null;
  players: NowPlayer[];
  /** A bracket match: each player's mods go in their team's column. */
  versus: boolean;
  /** The room has freemod on: each player picks their own mods. */
  freemod: boolean;
  expanded: boolean;
  onToggle: () => void;
}) {
  const now = useNow(startedAt !== null);
  const length = entry?.map.total_length ?? null;
  const elapsed = startedAt !== null ? Math.max(0, Math.floor((now - startedAt) / 1000)) : 0;
  const remaining = length === null ? null : length - elapsed;
  let figure: string;
  let caption: string;
  if (!playing || startedAt === null) {
    figure = length === null ? "—" : formatLength(length);
    caption = playing ? "oynanıyor" : "odada, başlamadı";
  } else if (remaining === null) {
    figure = formatLength(elapsed);
    caption = "geçti";
  } else if (remaining < 0) {
    figure = `+${formatLength(-remaining)}`;
    caption = "sonuç bekleniyor";
  } else {
    figure = formatLength(remaining);
    caption = `kaldı · ${formatClock(startedAt + (length ?? 0) * 1000)} gibi biter`;
  }
  const progress = playing && startedAt !== null && length ? Math.min(1, elapsed / length) : 0;
  const title = entry ? `${entry.map.artist} - ${entry.map.title}` : (name ?? `#${beatmapId}`);
  return (
    <li
      className={`msheet-map is-now${playing ? " is-playing" : ""}${pickedBy ? ` is-picked-${pickedBy.color}` : ""}`}
    >
      <span className="msheet-pickmark">
        {pickedBy && <DraftMark kind="pick" team={pickedBy} size={16} />}
      </span>
      <span className="msheet-order">{n}</span>
      {entry && (
        <span className="pill msheet-label" style={labelStyle(entry)}>
          <SlotLabel entry={entry} />
        </span>
      )}
      <span className="msheet-map-text">
        <span className="msheet-map-title" title={title}>
          {title}
        </span>
        <span className="msheet-sub">
          {playing ? <span className="msheet-now-tag">Oynanıyor</span> : "Odada"}
          {entry && ` · ${entry.map.version}`}
          {freemod && " · Freemod"}
        </span>
      </span>
      <span
        className="msheet-clock"
        role="timer"
        aria-label={playing ? "Map süresi" : "Map uzunluğu"}
      >
        <span className="msheet-clock-figure num">{figure}</span>
        <span className="msheet-clock-caption">{caption}</span>
        {playing && length !== null && (
          <span className="msheet-clock-bar" aria-hidden="true">
            <span style={{ transform: `scaleX(${progress})` }} />
          </span>
        )}
      </span>
      {players.length > 0 && (
        <IconButton
          icon="caretDown"
          iconSize={18}
          className={`msheet-toggle${expanded ? " is-open" : ""}`}
          label={expanded ? "Oyuncu modlarını gizle" : "Oyuncu modlarını göster"}
          aria-expanded={expanded}
          onClick={onToggle}
        />
      )}
      {expanded &&
        players.map((p, i) => (
          <span
            key={p.key}
            className={`msheet-player${p.away ? " is-away" : ""}`}
            style={{ "--row": i + 2 } as CSSProperties}
          >
            <span className="msheet-place" title={p.slot !== null ? `${p.slot}. slot` : undefined}>
              {p.slot ?? ""}
            </span>
            <span
              className={`msheet-player-name${p.color ? ` is-team-${p.color}` : ""}`}
              title={p.team}
            >
              {p.name}
              {p.away ? (
                <span className="msheet-away">odada değil</span>
              ) : (
                <Mods mods={p.mods ?? "NM"} />
              )}
              {!versus && <span className="msheet-player-team">{p.team}</span>}
            </span>
          </span>
        ))}
    </li>
  );
}

/** A player of the match as the room has them on the map being played. */
interface NowPlayer {
  key: string;
  name: string;
  team: string;
  /** A bracket match's side; null in a lobby. */
  color: "blue" | "red" | null;
  /** The room slot they're in; null when they aren't in the room. */
  slot: number | null;
  away: boolean;
  /** "HDHR", "NM", "?" while a freemod player's mods aren't read yet; null when not known at all. */
  mods: string | null;
}

/**
 * Who plays the map on and with what: on a freemod map each player's own pick (from !mp
 * settings), otherwise the map's mods, the same for everyone. Team 1's players first.
 */
function nowPlayers(
  lobby: RoomState,
  entry: PoolEntry | undefined,
  roster: RosterPlayer[],
  teams: MatchTeam[] | null,
): NowPlayer[] {
  const freemod = isFreemod(lobby.mods);
  const fixed = entry ? splitMods(entry.map.mods).join("") || "NM" : null;
  const ordered = teams
    ? teams.flatMap((t) =>
        roster.filter((r) => r.team.id === t.id).sort((a, b) => (a.home ?? 0) - (b.home ?? 0)),
      )
    : roster;
  return ordered.map((r) => {
    const slot = lobby.slots.find(
      (s) => s.userId === r.player.osu_id || sameName(s.username, r.player.username),
    );
    let mods: string | null = null;
    if (slot) {
      if (!freemod) mods = fixed;
      else if (slot.mods) mods = splitMods(slot.mods).join("") || "NM";
      else mods = slot.modsKnown ? "NM" : "?";
    }
    return {
      key: r.player.id,
      name: r.player.username,
      team: r.team.name,
      color: teams ? r.color : null,
      slot: slot?.slot ?? null,
      away: !slot,
      mods,
    };
  });
}

function MapRow({
  n,
  row,
  pickedBy,
  players,
  teams,
  teamName,
  expanded,
  onToggle,
}: {
  n: number;
  row: ResultRow;
  pickedBy: MatchTeam | null;
  players: PlayerLine[];
  /** A bracket match's two teams; null for a lobby. */
  teams: MatchTeam[] | null;
  teamName: (id: string) => string;
  expanded: boolean;
  onToggle: () => void;
}) {
  const { entry, result, totals, counted } = row;
  const title = `${entry.map.artist} - ${entry.map.title}`;
  const full = result.beatmapName ?? `${title} [${entry.map.version}]`;
  // Bracket: the players who count, best first; the others are named apart.
  const ranked = teams
    ? players.flatMap((p) => {
        const team = teams.find((t) => t.id === p.teamId);
        return team ? [{ p, team }] : [];
      })
    : [];
  const others = teams ? players.filter((p) => !teams.some((t) => t.id === p.teamId)) : [];
  const span = expanded && teams ? 1 + ranked.length + (others.length > 0 ? 1 : 0) : 1;
  const scores = teams
    ? teams.map((t) => totals.find((x) => x.teamId === t.id)?.score ?? null)
    : [];
  const winner =
    !teams || !counted || scores[0] === null || scores[1] === null || scores[0] === scores[1]
      ? null
      : scores[0] > scores[1]
        ? 0
        : 1;

  return (
    <li
      className={`msheet-map${expanded ? " is-open" : ""}${counted ? "" : " is-ignored"}${pickedBy ? ` is-picked-${pickedBy.color}` : ""}`}
      style={{ "--span": span } as CSSProperties}
    >
      <span className="msheet-pickmark">
        {pickedBy && <DraftMark kind="pick" team={pickedBy} size={16} />}
      </span>
      <span className="msheet-order">{n}</span>
      <span className="pill msheet-label" style={labelStyle(entry)}>
        <SlotLabel entry={entry} />
      </span>
      <span className="msheet-map-text">
        <span className="msheet-map-title" title={full}>
          {title}
        </span>
        {!counted && <span className="msheet-sub">sayılmıyor</span>}
      </span>
      {teams ? (
        teams.map((team, i) => (
          <span
            key={team.id}
            className={`msheet-score is-team-${team.color}${winner === i ? " is-winner" : ""}${i === 1 ? " is-second" : ""}`}
            aria-label={`${team.name}: ${scores[i] === null ? "skor yok" : formatScore(scores[i])}${winner === i ? ", kazandı" : ""}`}
          >
            {scores[i] === null ? "–" : formatScore(scores[i])}
          </span>
        ))
      ) : (
        <LobbyLead totals={totals} teamName={teamName} />
      )}
      <IconButton
        icon="caretDown"
        iconSize={18}
        className={`msheet-toggle${expanded ? " is-open" : ""}`}
        label={`${entry.label}: ${expanded ? "oyuncu skorlarını gizle" : "oyuncu skorlarını göster"}`}
        aria-expanded={expanded}
        onClick={onToggle}
      />
      {expanded &&
        teams &&
        ranked.map(({ p, team }, i) => (
          <span key={p.key} className="msheet-player" style={{ "--row": i + 2 } as CSSProperties}>
            <span className="msheet-place">{i + 1}</span>
            <span className={`msheet-player-name is-team-${team.color}`}>
              {p.name}
              <Mods mods={p.mods} />
            </span>
            {teams.map((column, c) => (
              <span
                key={column.id}
                className={`msheet-player-score${c === 1 ? " is-second" : ""}${p.passed ? "" : " is-failed"}`}
              >
                {column.id === team.id && (
                  <>
                    {formatScore(p.score)}
                    {!p.passed && <span className="sr-only"> (geçemedi)</span>}
                  </>
                )}
              </span>
            ))}
          </span>
        ))}
      {expanded && teams && others.length > 0 && (
        <span
          className="msheet-player is-others"
          style={{ "--row": ranked.length + 2 } as CSSProperties}
        >
          Maçın oyuncusu değil (sayılmadı):{" "}
          {others.map((p) => `${p.name} ${formatScore(p.score)}`).join(", ")}
        </span>
      )}
      {expanded && !teams && <LobbyTotals totals={totals} players={players} teamName={teamName} />}
    </li>
  );
}

function Mods({ mods }: { mods: string }) {
  if (mods === "NM" || mods === "?") return null;
  return <span className="msheet-mods">{mods}</span>;
}

/** A lobby's map, closed: the team ahead on it, on one pill across both columns. */
function LobbyLead({
  totals,
  teamName,
}: {
  totals: TeamTotal[];
  teamName: (id: string) => string;
}) {
  const top = totals[0];
  if (!top) return <span className="msheet-score is-lead is-none">Skor yok</span>;
  return (
    <span className="msheet-score is-lead">
      <span className="msheet-lead-name">{teamName(top.teamId)}</span>
      <span className="num">{formatScore(top.score)}</span>
    </span>
  );
}

/** A lobby's map, opened: every team best first, with its players' scores under it. */
function LobbyTotals({
  totals,
  players,
  teamName,
}: {
  totals: TeamTotal[];
  players: PlayerLine[];
  teamName: (id: string) => string;
}) {
  if (totals.length === 0) return <span className="msheet-player is-others">Skor yok</span>;
  return (
    <ol className="msheet-lobby">
      {totals.map((t, i) => (
        <li key={t.teamId}>
          <span className="msheet-place">{i + 1}</span>
          <span className="msheet-lobby-team">
            <span className="msheet-lobby-name">{teamName(t.teamId)}</span>
            <span className="msheet-lobby-players">
              {players
                .filter((p) => p.teamId === t.teamId)
                .map((p) => (
                  <span key={p.key} className={p.passed ? undefined : "is-failed"}>
                    {p.name}
                    <Mods mods={p.mods} /> <span className="num">{formatScore(p.score)}</span>
                  </span>
                ))}
            </span>
          </span>
          <span className="msheet-lobby-score num">{formatScore(t.score)}</span>
        </li>
      ))}
    </ol>
  );
}
