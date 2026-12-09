import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  addManualResult,
  forfeitMatch,
  removeManualResult,
  removeMapBan,
  removeMapPick,
  setMapBan,
  setMapPick,
} from "../../../api/bracket";
import { errorMessage } from "../../../api/client";
import { addMatchRoom, concludeMatch, removeMatchRoom } from "../../../api/matches";
import {
  fetchRefereeRoom,
  fetchRoomChat,
  roomCommand,
  saveRoomScore,
  setIgnoredMap,
  setNextPick as saveNextPick,
  setRoomOptions,
  syncFromOsu,
} from "../../../api/referee";
import type { AdminTeamPlayer, PublicPoolMap, RefereeRoom, RoomAccess } from "../../../api/types";
import { useSignedInUser } from "../../../auth/AuthContext";
import { hasRole } from "../../../auth/roles";
import { conversationKey, useIrc } from "../../../irc/IrcContext";
import {
  BANCHO_BOT,
  isRoomRef,
  sameName,
  type RoomSlot,
  type ScoreMode,
  type SlotTeam,
} from "../../../lib/bancho";
import {
  ABORT,
  ABORT_TIMER,
  addRefCommand,
  CLOSE,
  inviteCommand,
  kickCommand,
  lockCommand,
  makeCommand,
  mapCommands,
  matchSlots,
  moveCommands,
  parseCreated,
  placeCommands,
  refusedMake,
  removeRefCommand,
  roomName,
  setUpCommands,
  SETTINGS,
  startCommand,
  timerCommand,
  withRefresh,
  type Placement,
} from "../../../lib/roomCommands";
import { standingOf, type Standing } from "../../../lib/bestOf";
import { LIVE_REFRESH_MS } from "../../../lib/useLiveRefresh";
import {
  currentEntryOf,
  finishedOf,
  liveTally,
  lobbyOf,
  rosterOf,
  savedTally,
  type FinishedMap,
  type ResultSource,
  type RosterPlayer,
  type Tally,
} from "../../../lib/liveRoom";
import {
  draftTurn,
  matchDraft,
  matchTeams,
  poolEntries,
  scoreMessage,
  type MatchTeam,
} from "../../../lib/matchPool";
import { toChatLine, type ChatLine } from "../../../lib/roomChat";
import { staffRole, useRoomStaff } from "../../../lib/roomStaff";
import { useCommandClipboard } from "./useCommandClipboard";
import { useAction } from "../../../lib/useAction";
import { useMatchFeed } from "../../../lib/useMatchFeed";

export interface RoomOptions {
  scoreMode: ScoreMode;
  /** Adds NoFail to every non-freemod map. */
  noFail: boolean;
}

/** One of the match's rooms in the chat: what its bot saved, then what it saves as it comes. */
export interface RoomChatView {
  mpId: number;
  /** "#mp_<id>" */
  channel: string;
  url: string;
  lines: ChatLine[];
  /** Whether the referee's own connection is in its channel, so they can run it and write there. */
  joined: boolean;
  /** The match's latest room, where it's being played. */
  current: boolean;
  /** The bot that follows it, by osu! username. */
  bot: string | null;
  access: RoomAccess;
}

const DEFAULT_OPTIONS: RoomOptions = {
  scoreMode: 3,
  noFail: true,
};

/**
 * How the page's commands reach the room: sent from the referee's own Bancho connection, as if they
 * typed them in the room, or (offline, or not in the room's channel) copied for them to paste into
 * their osu! client.
 */
export type Delivery = "send" | "copy";

/** How long BanchoBot gets to answer !mp make. */
const MAKE_TIMEOUT_MS = 20_000;

/**
 * Owns the referee page's data. The room itself (its slots, map, finished maps, score) is the
 * bots' reading of it, the same on every page and kept up to date over the live socket. The
 * referee runs it: every !mp line is written here (lib/roomCommands.ts) and goes out from their own
 * Bancho connection as if they typed it, or onto their clipboard when it can't reach the room.
 */
export function useRefereeRoom(matchId: string) {
  const user = useSignedInUser();
  const irc = useIrc();
  const { busy, error, setError, run } = useAction();

  // The page follows the match over the live socket: its room as the bots read it and every line
  // its bot saves, without counting among its spectators. Whatever any referee or host changes
  // (bans, picks, results, "Sayma", the options, the rooms) reloads it here; while the socket is
  // down, the page polls instead.
  const {
    match: room,
    setMatch: setRoom,
    live,
    loadError,
    chat,
    reload,
  } = useMatchFeed(matchId, {
    fetchMatch: fetchRefereeRoom,
    fetchChat: fetchRoomChat,
    follows: (r) => r.rooms.length > 0,
    spectate: false,
    staff: true,
    pollMs: LIVE_REFRESH_MS,
    pollAlways: true,
    onChatError: setError,
  });
  const rooms = useMemo(() => room?.rooms ?? [], [room]);

  const concluded = room !== null && room.concluded_at !== null;
  const current = rooms.length > 0 ? rooms[rooms.length - 1] : null;
  const channel = current ? `#mp_${current.mp_id}` : null;
  // Any referee (or host) can run any match, so one can step in when its own referee can't.
  const canRun = room !== null && hasRole(user, "referee");

  const badges = live?.rooms;
  const roomChats = useMemo<RoomChatView[]>(
    () =>
      rooms.map((r, i) => {
        const badge = badges?.find((b) => b.mp_id === r.mp_id);
        const channel = `#mp_${r.mp_id}`;
        return {
          mpId: r.mp_id,
          channel,
          url: r.url,
          lines: (chat.get(r.mp_id) ?? []).map(toChatLine),
          joined: irc.channels.has(conversationKey(channel)),
          current: i === rooms.length - 1,
          bot: badge?.bot ?? null,
          access: badge?.access ?? "no_bot",
        };
      }),
    [rooms, badges, chat, irc.channels],
  );
  const latestChat = roomChats.length > 0 ? roomChats[roomChats.length - 1] : null;
  // Where the latest room's bot stands: it follows the room (its slots, maps and score) once in.
  const access: RoomAccess | null = latestChat?.access ?? null;
  const botName = latestChat?.bot ?? null;
  // Who made the latest room: one of its referees by default, which BanchoBot never announces.
  const roomMaker = badges?.find((b) => b.mp_id === current?.mp_id)?.maker ?? null;
  const botReady = canRun && !concluded && access === "in";
  // The referee's own connection: commands go out from it, once it's in the room's channel.
  const online = irc.status === "online";
  const inChannel = latestChat?.joined ?? false;
  const roomOpen = access !== null && access !== "closed";
  const canControl = canRun;
  // Commands always do something: they go out, or onto the clipboard.
  const controlsReady = canRun && !concluded && roomOpen;
  const delivery: Delivery = online && inChannel ? "send" : "copy";

  // What the room keeps about the match, shared by everyone on it (RoomSettings).
  const settings = room?.settings;
  const options = useMemo<RoomOptions>(
    () =>
      settings
        ? {
            scoreMode: settings.score_mode as ScoreMode,
            noFail: settings.no_fail,
          }
        : DEFAULT_OPTIONS,
    [settings],
  );
  const ignoredMaps = room?.ignored_maps;
  const ignored = useMemo(() => new Set(ignoredMaps ?? []), [ignoredMaps]);

  // Changes what the room keeps at once and saves it; if saving fails, the page goes back to
  // what the server has.
  const keep = useCallback(
    (change: (r: RefereeRoom) => RefereeRoom, save: () => Promise<unknown>) => {
      setRoom((r) => r && change(r));
      save().catch((e) => {
        setError(errorMessage(e));
        reload();
      });
    },
    [reload, setError, setRoom],
  );

  const entries = useMemo(() => (room ? poolEntries(room) : []), [room]);
  const lobby = useMemo(() => lobbyOf(live), [live]);
  const currentEntry = useMemo(() => currentEntryOf(live, entries), [live, entries]);
  const finished = useMemo<FinishedMap[]>(() => finishedOf(live), [live]);
  const roster = useMemo<RosterPlayer<AdminTeamPlayer>[]>(
    () => (room ? rosterOf(room) : []),
    [room],
  );
  const staff = useRoomStaff();

  const findRoster = useCallback(
    (slot: Pick<RoomSlot, "username" | "userId">) =>
      roster.find(
        (r) => r.player.osu_id === slot.userId || sameName(r.player.username, slot.username),
      ),
    [roster],
  );

  // A concluded match's result stands: its map results as they were saved with the score (the
  // record the Discord results post is made from).
  const fromSaved = concluded && room?.kind === "bracket" && room.map_results.length > 0;
  const source: ResultSource = fromSaved ? "saved" : "osu";
  const tally = useMemo<Tally | null>(() => {
    if (!room || room.kind !== "bracket") return null;
    return fromSaved ? savedTally(room, entries, roster) : liveTally(live, entries);
  }, [room, live, entries, roster, fromSaved]);
  const scoreSaved = live?.score_saved ?? false;

  // How many maps the match is played to and where the score stands against it. Concluding stays
  // the referee's call: a decided match only offers it.
  const bestOf = room?.kind === "bracket" ? (room.stage?.best_of ?? null) : null;
  const standing = useMemo<Standing | null>(
    () =>
      bestOf !== null && tally !== null && !room?.forfeit_slot
        ? standingOf(bestOf, tally.team1, tally.team2)
        : null,
    [bestOf, tally, room?.forfeit_slot],
  );
  const teams = useMemo<MatchTeam[]>(() => (room ? matchTeams(room) : []), [room]);
  // The bans and picks against the stage's order, and the next one (the order's, or the referee's
  // say until the next mark). Nobody bans or picks at the tiebreaker or once a team has won.
  const drafting =
    room?.concluded_at === null && standing?.kind !== "tiebreaker" && standing?.kind !== "won";
  const draft = useMemo(
    () => (room ? matchDraft(room, room.settings.next_pick_team_id, drafting) : null),
    [room, drafting],
  );
  const turn = draftTurn(draft, teams);

  const streamer = room?.streamer ?? null;
  const streamerIsRef = streamer !== null && isRoomRef(lobby, streamer.username);
  const [syncing, setSyncing] = useState(false);

  const clipboard = useCommandClipboard();
  const copyLines = clipboard.copy;
  const send = irc.send;

  // A command's lines for the latest room: sent from the referee's connection when it's in the
  // room's channel, copied for their osu! client otherwise.
  const deliver = useCallback(
    (title: string, lines: string[]) => {
      if (!channel || lines.length === 0) return;
      setError(null);
      if (delivery === "send") for (const line of lines) send(channel, line);
      else copyLines(title, lines, channel);
    },
    [channel, delivery, send, copyLines, setError],
  );

  // A player in the room, addressed by osu! id once the roster knows them (the chat's joins only
  // give the name).
  const withId = useCallback(
    (slot: RoomSlot): RoomSlot => {
      const r = findRoster(slot);
      return r ? { ...slot, userId: r.player.osu_id } : slot;
    },
    [findRoster],
  );

  const setUpLines = useCallback(
    () =>
      room
        ? setUpCommands(
            room.kind === "bracket",
            options.scoreMode,
            roster.map((r) => r.player.osu_id),
          )
        : [],
    [room, options.scoreMode, roster],
  );

  // ---------- making a room ----------

  const me = user.username;
  const name = useMemo(() => {
    if (!room) return "";
    if (room.kind !== "bracket")
      return roomName({ kind: "qualifier", lobby: room.lobby_name ?? "" });
    const team = (id: string | null) => room.teams.find((t) => t.id === id)?.name ?? null;
    return roomName({ kind: "bracket", team1: team(room.team1_id), team2: team(room.team2_id) });
  }, [room]);

  // A room this tab is making from the referee's connection: !mp make went to BanchoBot after its
  // line `since`, and its answer is awaited until `until`.
  const [making, setMaking] = useState<{ since: number; until: number } | null>(null);
  // !mp make was copied for the referee's osu! client: the room's link is awaited from them.
  const [awaitingLink, setAwaitingLink] = useState(false);
  // A room just put on the match, set up once its bot is in, so the bot reads all of it.
  const [pendingSetup, setPendingSetup] = useState<number | null>(null);

  // The room is on the site: its bot is added as a referee (by the maker, the bot then joining),
  // and once it's in the room is set up.
  const linkMade = useCallback(
    async (link: string) => {
      const { bot } = await addMatchRoom(matchId, link, true);
      const mpId = Number(/(\d+)\s*$/.exec(link)?.[1] ?? NaN);
      await reload();
      setAwaitingLink(false);
      if (!Number.isFinite(mpId)) return;
      setPendingSetup(mpId);
      // A bot made with the maker's own account is a referee already.
      const lines = bot && !sameName(bot.username, me) ? [addRefCommand(bot.username)] : [];
      const where = `#mp_${mpId}`;
      // The maker's connection is in the new room's channel from the start: no need to wait for
      // its JOIN to echo back.
      if (online) for (const line of lines) send(where, line);
      else
        copyLines("Botu hakem ekle", lines, where, {
          note: "Bot odaya girince kurulum satırları burada sırayla gelir.",
        });
    },
    [matchId, me, online, reload, send, copyLines],
  );

  // BanchoBot's private answer to the !mp make this tab sent.
  const banchoLines = irc.conversations[conversationKey(BANCHO_BOT)]?.lines;
  const answering = useRef(false);
  useEffect(() => {
    if (!making || answering.current) return;
    const answer = banchoLines?.find(
      (l) => l.id > making.since && sameName(l.from, BANCHO_BOT) && !l.notice,
    );
    if (answer) {
      const mpId = parseCreated(answer.text);
      if (mpId !== null) {
        answering.current = true;
        run(() => linkMade(`https://osu.ppy.sh/mp/${mpId}`)).finally(() => {
          answering.current = false;
          setMaking(null);
        });
        return;
      }
      if (refusedMake(answer.text)) {
        setMaking(null);
        setError("Bancho hesabının yeni oda açmasına izin vermedi: açık odalarından birini kapat.");
        return;
      }
    }
    const wait = making.until - Date.now();
    const timer = setTimeout(
      () => {
        setMaking(null);
        setError("BanchoBot cevap vermedi; BanchoBot ile özel mesajlarına bak.");
      },
      Math.max(0, wait),
    );
    return () => clearTimeout(timer);
  }, [making, banchoLines, linkMade, run, setError]);

  // The new room's bot is in: it's set up now, so the bot reads every line of it.
  const latestMp = current?.mp_id ?? null;
  useEffect(() => {
    if (pendingSetup === null || latestMp !== pendingSetup || access !== "in") return;
    setPendingSetup(null);
    const lines = setUpLines();
    if (delivery === "send" && channel) for (const line of lines) send(channel, line);
    else if (channel)
      copyLines("Odayı kur", lines, channel, {
        copyNow: false,
        note: "Bot odaya girdi: satırları sırayla yapıştır.",
      });
  }, [pendingSetup, latestMp, access, delivery, channel, setUpLines, send, copyLines]);

  const kickOutsiders = () => {
    const outsiders = lobby.slots.filter(
      (s) => !findRoster(s) && staffRole(staff, withId(s)) === null,
    );
    deliver(
      "Hepsini at",
      outsiders.map((s) => kickCommand(withId(s))),
    );
  };

  const placements = (): Placement[] =>
    roster
      .filter((r) => r.color !== null)
      .map((r) => ({
        osuId: r.player.osu_id,
        username: r.player.username,
        slot: r.home,
        team: r.color,
      }));

  const mapLines = (map: PublicPoolMap) => {
    const entry = entries.find((e) => e.map.id === map.id);
    return entry ? mapCommands(entry, options.noFail) : [];
  };

  const actions = {
    reload,

    /** Changes the room options for everyone on the page. */
    setOptions: (next: RoomOptions) => {
      if (!room) return;
      const saved = {
        score_mode: next.scoreMode,
        no_fail: next.noFail,
      };
      keep(
        (r) => ({ ...r, settings: { ...r.settings, ...saved } }),
        () => setRoomOptions(room.id, saved),
      );
    },

    /**
     * Makes the match's room (or a new one, to replace a broken room). Online, the referee's
     * connection sends !mp make to BanchoBot and the room goes on the match once it answers;
     * offline, !mp make is copied for their osu! client and the room's link is awaited from them.
     * Either way the least busy bot is then added as a referee, and the room set up once it's in.
     */
    createRoom: () => {
      if (!room) return;
      setError(null);
      const line = makeCommand(name);
      if (online) {
        const since = (banchoLines ?? []).reduce((max, l) => Math.max(max, l.id), 0);
        setMaking({ since, until: Date.now() + MAKE_TIMEOUT_MS });
        send(BANCHO_BOT, line);
      } else {
        copyLines("Oda oluştur", [line], BANCHO_BOT, {
          note: "BanchoBot'un verdiği oda linkini buraya, “Oda linki” alanına yapıştır.",
        });
        setAwaitingLink(true);
      }
    },
    /** Gives up waiting for the link of a room made in the osu! client. */
    cancelLink: () => setAwaitingLink(false),
    /** The link of the room the referee made with !mp make in their osu! client. */
    addMadeRoom: (link: string) => run(() => linkMade(link)),

    /** Adds a room made some other way; it's handed to a bot, which joins once it's added as a referee. */
    addRoom: (link: string) =>
      run(async () => {
        await addMatchRoom(matchId, link);
        await reload();
      }),

    removeRoom: (mpId: number) =>
      run(async () => {
        await removeMatchRoom(matchId, mpId);
        await reload();
      }),

    setUpRoom: () => deliver("Odayı kur", setUpLines()),
    invite: (osuId: number) => deliver("Davet et", [inviteCommand(osuId)]),
    inviteAll: () =>
      deliver(
        "Hepsini davet et",
        roster.map((r) => inviteCommand(r.player.osu_id)),
      ),
    /** Moves whoever is in a slot to slot `to` and onto `team` (either null to leave it), swapping with whoever holds it. */
    place: (slot: RoomSlot, to: number | null, team: SlotTeam | null) =>
      deliver("Yerine gönder", withRefresh(moveCommands(lobby, withId(slot), to, team))),
    /** Puts every bracket player in the room in their slot and on their team's colour. */
    fixPlacement: () => {
      const all = placements();
      deliver("Yerleri düzelt", withRefresh(placeCommands(lobby, all, matchSlots(all))));
    },
    kick: (slot: RoomSlot) => deliver("Odadan at", [kickCommand(withId(slot))]),
    /** Removes everyone in the room who isn't a player of the match, a host, a referee or a streamer. */
    kickOutsiders,
    /** Makes someone one of the room's referees, or takes it back. */
    addRef: (username: string) => deliver("Hakem ekle", [addRefCommand(username)]),
    removeRef: (username: string) => deliver("Hakemlikten çıkar", [removeRefCommand(username)]),
    /** The match's streamer as one of the room's referees (their tournament client shows its chat), or back. */
    toggleStreamerRef: () => {
      if (!streamer) return;
      deliver("Yayıncı hakem", [
        streamerIsRef ? removeRefCommand(streamer.username) : addRefCommand(streamer.username),
      ]);
    },
    /** Sets a map and its mods in the room, without recording who picked it. */
    pickMap: (map: PublicPoolMap) => deliver("Map seç", mapLines(map)),

    /** Records a team's pick, then sets the map in the room. */
    pick: (map: PublicPoolMap, teamId: string) =>
      run(async () => {
        await setMapPick(matchId, map.id, teamId);
        if (controlsReady) deliver("Map seç", mapLines(map));
        await reload();
      }),

    unpick: (mapId: string) =>
      run(async () => {
        await removeMapPick(matchId, mapId);
        await reload();
      }),

    /** Says who goes next, overriding the stage's order until the next ban or pick. */
    setNextPick: (teamId: string) => {
      if (!room) return;
      keep(
        (r) => ({ ...r, settings: { ...r.settings, next_pick_team_id: teamId } }),
        () => saveNextPick(room.id, teamId),
      );
    },

    /** Tells the room the running score and whose ban or pick is next. */
    announceScore: () => {
      if (tally && teams.length === 2)
        deliver("Skoru odaya yaz", [scoreMessage(teams, [tally.team1, tally.team2], turn)]);
    },
    settings: () => deliver("Odayı yenile", [SETTINGS]),
    lock: (locked: boolean) => deliver(locked ? "Kilitle" : "Kilidi aç", [lockCommand(locked)]),
    timer: (seconds: number) => deliver("Zamanlayıcı", [timerCommand(seconds)]),
    abortTimer: () => deliver("Zamanlayıcıyı durdur", [ABORT_TIMER]),
    start: (seconds: number) => deliver("Başlat", [startCommand(seconds)]),
    abort: () => deliver("İptal et", [ABORT]),
    close: () => deliver("Odayı kapat", [CLOSE]),
    /** Adds the room's own bot as a referee (!mp addref), so it joins and follows the room. */
    addBot: () => {
      if (botName) deliver("Botu hakem ekle", [addRefCommand(botName)]);
    },
    /** The bot tries the room's channel again, once it was added as a referee. */
    rejoin: () => {
      setError(null);
      roomCommand(matchId, { type: "rejoin" }).catch((e) => setError(errorMessage(e)));
    },
    /**
     * Lets the referee into a room someone else made, the one line a bot sends for them. With a
     * connection on the site it joins the room's channel, the room's bot adding them as a referee
     * (!mp addref) when Bancho won't; without one the bot adds them right away, for their osu!
     * client.
     */
    enter: () => {
      setError(null);
      roomCommand(matchId, { type: "enter" }).catch((e) => setError(errorMessage(e)));
    },

    /** Leaves a finished map out of the score ("Sayma"), or counts it again. */
    toggleIgnored: (key: string) => {
      if (!room) return;
      const ignore = !ignored.has(key);
      keep(
        (r) => ({
          ...r,
          ignored_maps: ignore ? [...r.ignored_maps, key] : r.ignored_maps.filter((k) => k !== key),
        }),
        () => setIgnoredMap(room.id, key, ignore),
      );
    },

    /** Reads osu!'s record of the rooms in place of the chat's maps; the score is saved from it. */
    syncFromOsu: async () => {
      setSyncing(true);
      setError(null);
      try {
        const { osu_synced_at: at } = await syncFromOsu(matchId);
        setRoom((r) => r && { ...r, settings: { ...r.settings, osu_synced_at: at } });
      } catch (e) {
        setError(errorMessage(e));
      } finally {
        setSyncing(false);
      }
    },

    ban: (mapId: string, teamId: string) =>
      run(async () => {
        await setMapBan(matchId, mapId, teamId);
        await reload();
      }),

    unban: (mapId: string) =>
      run(async () => {
        await removeMapBan(matchId, mapId);
        await reload();
      }),

    /** Saves the score as the bots count it, over whatever the site has. */
    saveScore: () =>
      run(async () => {
        await saveRoomScore(matchId);
        await reload();
      }),

    /** Awards a map (or, without one, a point) to a team by hand; it counts towards the score. */
    addManualResult: (teamId: string, mapId: string | null, note: string) =>
      run(async () => {
        await addManualResult(matchId, teamId, mapId, note);
        await reload();
      }),

    removeManualResult: (resultId: string) =>
      run(async () => {
        await removeManualResult(matchId, resultId);
        await reload();
      }),

    /**
     * Concludes the match; a bracket match with the score as the bots count it, saved first if the
     * site doesn't have it, so the winner moves on with it.
     */
    conclude: () =>
      run(async () => {
        if (room?.kind === "bracket" && live?.tally && !scoreSaved) await saveRoomScore(matchId);
        await concludeMatch(matchId);
        await reload();
      }),

    /** Concludes the match by forfeit: `slot` is the team that forfeited; the other one moves on. */
    forfeit: (slot: 1 | 2) =>
      run(async () => {
        await forfeitMatch(matchId, slot);
        await reload();
      }),
  };

  return {
    room,
    live,
    roomChats,
    loadError,
    error,
    busy,
    canRun,
    channel,
    online,
    inChannel,
    access,
    botName,
    roomMaker,
    botReady,
    canControl,
    controlsReady,
    delivery,
    clipboard,
    making: making !== null,
    awaitingLink,
    lobby,
    currentEntry,
    mapStartedAt: lobby.mapStartedAt,
    teams,
    draft,
    turn,
    roster,
    findRoster,
    staff,
    options,
    ignored,
    finished,
    source,
    osuSyncedAt: settings?.osu_synced_at ?? null,
    syncing,
    tally,
    scoreSaved,
    bestOf,
    standing,
    streamer,
    streamerIsRef,
    actions,
  };
}

export type RefereeRoomState = ReturnType<typeof useRefereeRoom>;

/**
 * Why the room can't take a command from the referee right now, or null when it can. Commands don't
 * wait for a Bancho connection: without one (or outside the room's channel) they're copied.
 */
export function controlBlocker(
  referee: Pick<RefereeRoomState, "room" | "canRun" | "access">,
): string | null {
  const { room, canRun, access } = referee;
  if (!room) return "Yükleniyor";
  if (!canRun) return "Bu maçın hakemi değilsin";
  if (room.concluded_at) return "Maç bitti";
  if (access === null) return "Önce oda aç";
  if (access === "closed") return "Oda kapandı";
  return null;
}

/** What clicking a command does with its lines, for its tooltip: "!mp start 5" sent, or copied. */
export function commandTitle(delivery: Delivery, lines: string[]): string {
  const text = lines.join(" · ");
  return delivery === "send" ? `Odaya gönderilir: ${text}` : `Panoya kopyalanır: ${text}`;
}

/**
 * Why the room's bot isn't following the room right now (its slots, maps and score don't update),
 * or null when it is. Commands don't wait for it: they go out from the referee's connection.
 */
export function botBlocker(
  referee: Pick<RefereeRoomState, "room" | "canRun" | "access" | "botName">,
): string | null {
  const { room, canRun, access, botName } = referee;
  const bot = botName ?? "Bot";
  if (!room) return "Yükleniyor";
  if (!canRun) return "Bu maçın hakemi değilsin";
  if (room.concluded_at) return "Maç bitti";
  switch (access) {
    case null:
      return "Önce oda aç";
    case "in":
      return null;
    case "joining":
      return `${bot} odaya giriyor…`;
    case "refused":
      return `${bot} odaya giremiyor: odada !mp addref ${bot} yazılmalı`;
    case "offline":
      return `${bot} Bancho'ya bağlı değil: döndüğünde odaya girer`;
    case "no_bot":
      return "Bu odayı bir bot izlemiyor: skor ve slotlar güncellenmez";
    case "closed":
      return "Oda kapandı";
  }
}
