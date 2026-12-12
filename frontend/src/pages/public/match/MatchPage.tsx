import { useMemo, useState, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import type { Player, Team } from "../../../api/types";
import { DiscordMention } from "../../../components/DiscordMention";
import { ErrorAlert } from "../../../components/ErrorAlert";
import { Icon } from "../../../components/Icon";
import { LiveMark } from "../../../components/LiveMark";
import { LocalTimeNote } from "../../../components/LocalTimeNote";
import { SectionHead } from "../../../components/SectionHead";
import { TeamPlate, type PlayerState } from "../../../components/TeamPlate";
import { CockpitTabs, panelProps, TABS, useCockpit } from "../../../components/match/Cockpit";
import { normalizeName, sameName, type SlotTeam } from "../../../lib/bancho";
import { bracketMatchPath } from "../../../lib/bracket";
import { formatMatchTime } from "../../../lib/format";
import { roomLabel, roomTitle } from "../../../lib/liveRoom";
import { poolEntries } from "../../../lib/matchPool";
import { useMatchPage, type MatchPageState } from "../../../lib/useMatchPage";
import { usePageTitle } from "../../../lib/usePageTitle";
import { MatchChat } from "./MatchChat";
import { DraftMark, MatchPool } from "./MatchPool";
import { MatchPickem } from "./MatchPickem";
import { MatchSheet } from "./MatchSheet";
import { MatchSpectators } from "./MatchSpectators";
import "../../../components/match/Cockpit.css";
import "./MatchPage.css";

/**
 * /match/:matchId as Maçlar3.svg draws it, live: the pool with each team's bans and the marks of
 * what was banned and picked, the match in the middle (its time, the two teams' plates, the score
 * sheet and the pick'em) and the room's chat. On a phone, one column at a time under the cockpit's
 * tabs, each tab saying where its column stands.
 */
export function MatchPage() {
  const { matchId = "" } = useParams();
  return <MatchView key={matchId} matchId={matchId} />;
}

function MatchView({ matchId }: { matchId: string }) {
  const page = useMatchPage(matchId);
  const { match, loadError, roomChats, roster, connected } = page;
  const { tab, select, compact, pageRef, barRef, tabsRef } = useCockpit(match !== null);
  const [chatUnread, setChatUnread] = useState(0);
  usePageTitle(match ? roomTitle(match) : "Maç");

  const colors = useMemo(() => {
    const map = new Map<string, SlotTeam | null>();
    for (const r of roster) map.set(normalizeName(r.player.username), r.color);
    return map;
  }, [roster]);

  if (!match) {
    if (loadError) {
      return (
        <div className="page referee-page match-page">
          <ErrorAlert message={loadError} />
          <Link to="/bracket">Braket'e dön</Link>
        </div>
      );
    }
    return <p className="status">Yükleniyor…</p>;
  }

  const bracket = match.kind === "bracket";
  const teamName = (id: string | null) =>
    match.teams.find((t) => t.id === id)?.name ?? "Belirlenmedi";
  const room = match.rooms.length > 0 ? match.rooms[match.rooms.length - 1] : null;

  return (
    <div className="page referee-page match-page" ref={pageRef}>
      <SectionHead
        level="page"
        title="Maçlar"
        className="match-head"
        lead={
          <>
            <Link
              to={bracket ? bracketMatchPath(match.id, false) : "/qualifiers"}
              className="match-back"
              aria-label={bracket ? "Braket'e dön" : "Qualifier lobilerine dön"}
            >
              <Icon name="chevronLeft" size={18} className="match-back-chevron" />
              <span className="match-back-pill">{bracket ? "Braket" : "Lobi"}</span>
            </Link>
            <span className={`pill match-code is-${match.side ?? "lobby"}`}>
              {roomLabel(match)}
            </span>
            <span className="sr-only">
              {bracket
                ? `${teamName(match.team1_id)} vs ${teamName(match.team2_id)}`
                : `${match.teams.length} takım`}
            </span>
          </>
        }
      />

      {/* Who runs and streams it, its room and where it stands, over the chat as drawn. */}
      <div className="match-facts">
        {match.starts_at && <LocalTimeNote subject="saatler" className="match-time-note" />}
        <div className="match-facts-end">
          <StaffPill role="referee" name={match.referee?.username ?? null}>
            {match.referee && <DiscordMention player={match.referee} fallback="" />}
          </StaffPill>
          {bracket && <StaffPill role="streamer" name={match.streamer?.username ?? null} />}
          {room && (
            <a
              className="pill pill-osu match-mp num"
              href={room.url}
              target="_blank"
              rel="noreferrer"
              title="osu!'daki maç odası"
            >
              {room.mp_id}
            </a>
          )}
          {page.live ? (
            <div className="match-onair">
              <LiveMark large />
              {page.spectators && <MatchSpectators spectators={page.spectators} />}
            </div>
          ) : (
            match.concluded_at && (
              <span
                className="pill pill-current match-done"
                title={match.forfeit_slot ? "Hükmen bitti" : "Maç bitti"}
              >
                <Icon name="checkBold" size={18} />
                <span className="sr-only">{match.forfeit_slot ? "Hükmen bitti" : "Maç bitti"}</span>
              </span>
            )
          )}
        </div>
      </div>

      <div className="referee-bar" ref={barRef}>
        <CockpitTabs
          tabsRef={tabsRef}
          label="Maç paneli"
          active={tab}
          onSelect={select}
          status={{
            pool: <PoolStatus page={page} />,
            room: <RoomStatus page={page} />,
            chat: (
              <ChatStatus
                unread={chatUnread}
                live={page.live}
                connected={connected}
                lines={roomChats.length > 0 ? roomChats[roomChats.length - 1].lines.length : 0}
              />
            ),
          }}
        />
        <ErrorAlert message={loadError} />
      </div>

      <div className="referee-cockpit match-cockpit" data-tab={tab}>
        {TABS.map(({ id }) => (
          <div key={id} className={`referee-cockpit-${id}`} {...(compact && panelProps(id))}>
            {id === "pool" && (
              <MatchPool
                room={match}
                currentEntry={page.currentEntry}
                turn={page.turn}
                standing={page.standing}
                live={page.live}
              />
            )}
            {id === "room" && (
              <section className="mpanel mcenter" aria-label="Maç">
                <Versus page={page} />
                <MatchSheet page={page} />
                <MatchPickem match={match} />
              </section>
            )}
            {id === "chat" && (
              <MatchChat
                rooms={roomChats}
                colors={colors}
                referee={match.referee?.username ?? null}
                loaded={page.chatLoaded}
                live={page.live}
                connected={connected}
                visible={!compact || tab === "chat"}
                onUnread={setChatUnread}
              />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/** The referee or the streamer on a navy pill led by their role's badge, as the match rows have them. */
function StaffPill({
  role,
  name,
  children,
}: {
  role: "referee" | "streamer";
  name: string | null;
  children?: ReactNode;
}) {
  const label = role === "referee" ? "Hakem" : "Yayıncı";
  return (
    <span className={`match-staff${name ? "" : " is-none"}`}>
      <span className={`match-staff-badge is-${role}`} title={label}>
        <Icon name={role === "referee" ? "whistle" : "headset"} size={16} />
      </span>
      <span className="sr-only">{label}: </span>
      <span className="match-staff-name">
        {name ?? (role === "referee" ? "Hakem yok" : "Yayın yok")}
      </span>
      {children}
    </span>
  );
}

/**
 * The head of the middle column: when it's played, then the teams on their plates, each side under
 * a rule in its colour with, at the rule's end, who of it is in the room (or that it won). A
 * lobby's teams are plates two to a row.
 */
function Versus({ page }: { page: MatchPageState }) {
  const { match, lobby } = page;
  if (!match) return null;
  const live = page.live && match.concluded_at === null && match.rooms.length > 0;
  const slotOf = (p: Player) =>
    lobby.slots.find((s) => s.userId === p.osu_id || sameName(s.username, p.username));
  const playerState = live
    ? (p: Player): PlayerState => ({ away: !slotOf(p), awayLabel: "Odada değil" })
    : undefined;
  const inRoom = (team: Team<Player>) => team.players.filter((p) => slotOf(p)).length;

  const time = (
    <p className="mversus-time">
      {match.starts_at ? (
        <time dateTime={match.starts_at}>{formatMatchTime(match.starts_at)}</time>
      ) : (
        "Saati henüz belli değil"
      )}
    </p>
  );

  if (match.kind !== "bracket") {
    return (
      <header className="mversus is-lobby">
        {time}
        {match.teams.length === 0 ? (
          <p className="mpanel-note">Bu lobide henüz takım yok.</p>
        ) : (
          <div className="mversus-lobby">
            {match.teams.map((team) => (
              <TeamPlate key={team.id} team={team} playerState={playerState} />
            ))}
          </div>
        )}
      </header>
    );
  }

  const winner =
    match.concluded_at === null
      ? null
      : match.forfeit_slot
        ? match.forfeit_slot === 1
          ? 2
          : 1
        : (match.team1_score ?? 0) > (match.team2_score ?? 0)
          ? 1
          : (match.team2_score ?? 0) > (match.team1_score ?? 0)
            ? 2
            : null;
  const sides = [
    { slot: 1, id: match.team1_id, color: "blue" },
    { slot: 2, id: match.team2_id, color: "red" },
  ] as const;

  return (
    <header className="mversus">
      {time}
      <div className="mversus-sides">
        {sides.map(({ slot, id, color }) => {
          const team = match.teams.find((t) => t.id === id);
          let note: ReactNode = null;
          if (team && live) note = `${inRoom(team)}/${team.players.length} odada`;
          else if (winner === slot) note = "Kazandı";
          return (
            <div
              key={slot}
              className={`mversus-side is-team-${color}${winner !== null && winner !== slot ? " is-loser" : ""}`}
            >
              <p className="mversus-note">{note}</p>
              {team ? (
                <TeamPlate team={team} playerState={playerState} />
              ) : (
                <div className="mversus-tbd">Belirlenmedi</div>
              )}
            </div>
          );
        })}
      </div>
    </header>
  );
}

/** The phone's pool tab: the next ban or pick, its team in their colour. */
function PoolStatus({ page }: { page: MatchPageState }) {
  const { match, teams, turn, live, standing } = page;
  if (!match) return null;
  const maps = poolEntries(match).length;
  if (!live || teams.length !== 2 || maps === 0 || standing?.kind === "won")
    return <span className="num">{maps} map</span>;
  if (standing?.kind === "tiebreaker") return <span>Tiebreaker</span>;
  if (!turn) return <span className="num">{maps} map</span>;
  return (
    <span className="referee-tab-turn">
      <DraftMark kind={turn.kind} team={turn.team} size={14} />
      {turn.kind === "ban" ? "Ban" : "Pick"}
    </span>
  );
}

/** The phone's match tab: the score in the sides' colours, lit while a map plays. */
function RoomStatus({ page }: { page: MatchPageState }) {
  const { match, tally, teams, lobby } = page;
  if (!match) return null;
  const playing = lobby.playing && !match.concluded_at;
  let text;
  if (tally && teams.length === 2 && (match.rooms.length > 0 || match.concluded_at)) {
    text = (
      <span className="referee-tab-score num">
        <span className="is-team-blue">
          {match.forfeit_slot === 1 ? "FF" : match.forfeit_slot === 2 ? "W" : tally.team1}
        </span>
        <span aria-hidden="true">–</span>
        <span className="sr-only"> - </span>
        <span className="is-team-red">
          {match.forfeit_slot === 2 ? "FF" : match.forfeit_slot === 1 ? "W" : tally.team2}
        </span>
      </span>
    );
  } else if (match.rooms.length === 0) {
    text = <span>Oda yok</span>;
  } else {
    text = (
      <span>
        <span className="num">{lobby.slots.length}</span> oyuncu
      </span>
    );
  }
  return (
    <>
      {playing && <span className="referee-tab-live" title="Map oynanıyor" />}
      {playing && <span className="sr-only">Map oynanıyor, </span>}
      {text}
    </>
  );
}

/** The phone's chat tab: new lines waiting, how many there are, or that it's reconnecting. */
function ChatStatus({
  unread,
  live,
  connected,
  lines,
}: {
  unread: number;
  live: boolean;
  connected: boolean;
  lines: number;
}) {
  if (unread > 0) return <span className="referee-tab-unread num">{unread} yeni</span>;
  if (!live) return <span>Kayıtlı</span>;
  if (!connected) return <span>Bağlanıyor…</span>;
  return (
    <span>
      <span className="num">{lines}</span> mesaj
    </span>
  );
}
