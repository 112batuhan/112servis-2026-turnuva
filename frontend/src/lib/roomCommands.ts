import { isKindMark } from "./category";
import {
  ircName,
  roomSize,
  sameName,
  type RoomSlot,
  type RoomState,
  type SlotTeam,
} from "./bancho";
import type { PoolEntry } from "./matchPool";

// Every !mp line the referee page sends. The page writes them itself and sends them from the
// referee's own Bancho connection as if they typed them in the room (or copies them, for their osu!
// client); the server builds none. BanchoBot's own wording is in backend/src/bancho/room.

/** Prefixed to every room name: "112S: (Team A) vs (Team B)". */
export const ROOM_PREFIX = "112S";

/** The most slots an osu! room has. */
const MAX_SLOTS = 16;

/** !mp set's team modes. */
export const HEAD_TO_HEAD = 0;
export const TEAM_VS = 2;

/** BanchoBot's answer to !mp make: the new room's id, or null for any other line. */
export function parseCreated(text: string): number | null {
  const m = /^Created the tournament match https:\/\/osu\.ppy\.sh\/mp\/(\d+)\b/.exec(text);
  return m ? Number(m[1]) : null;
}

/** BanchoBot refusing !mp make (the account already has as many rooms as it may). */
export const refusedMake = (text: string) => /cannot create/i.test(text);

/** The osu! room's name: "112S: (A) vs (B)", or "112S: (Qualifiers) vs (Lobby B)" for a lobby. */
export function roomName(
  match:
    | { kind: "bracket"; team1: string | null; team2: string | null }
    | { kind: "qualifier"; lobby: string },
): string {
  if (match.kind === "qualifier") return `${ROOM_PREFIX}: (Qualifiers) vs (Lobby ${match.lobby})`;
  return `${ROOM_PREFIX}: (${match.team1 ?? "TBD"}) vs (${match.team2 ?? "TBD"})`;
}

export const makeCommand = (name: string) => `!mp make ${name}`;

/** "#<osu id>" addresses a player in !mp commands whatever their current name. */
export const playerRef = (osuId: number) => `#${osuId}`;

/** A player in the room, by osu! id when it's known and as BanchoBot names them otherwise. */
export const slotRef = (slot: Pick<RoomSlot, "userId" | "username">) =>
  slot.userId !== null ? playerRef(slot.userId) : ircName(slot.username);

export const inviteCommand = (osuId: number) => `!mp invite ${playerRef(osuId)}`;
export const kickCommand = (slot: Pick<RoomSlot, "userId" | "username">) =>
  `!mp kick ${slotRef(slot)}`;
/** Makes someone a referee of the room, by name as !mp addref takes it. */
export const addRefCommand = (username: string) => `!mp addref ${ircName(username)}`;
export const removeRefCommand = (username: string) => `!mp removeref ${ircName(username)}`;
export const SETTINGS = "!mp settings";

export const lockCommand = (locked: boolean) => (locked ? "!mp lock" : "!mp unlock");
export const timerCommand = (seconds: number) => `!mp timer ${clamp(seconds, 1, 600)}`;
export const ABORT_TIMER = "!mp aborttimer";
export const startCommand = (seconds: number) => {
  const s = clamp(seconds, 0, 600);
  return s === 0 ? "!mp start" : `!mp start ${s}`;
};
export const ABORT = "!mp abort";
export const CLOSE = "!mp close";

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(Number.isFinite(n) ? n : min)));
}

/**
 * A new room's setup: team mode (Team Vs for a bracket match, Head to Head for a lobby), score
 * mode and size, the lock, an invite per player, then !mp settings so the bot reads it all.
 */
export function setUpCommands(
  bracket: boolean,
  scoreMode: number,
  players: readonly number[],
): string[] {
  const size = clamp(players.length, 2, MAX_SLOTS);
  return [
    `!mp set ${bracket ? TEAM_VS : HEAD_TO_HEAD} ${scoreMode} ${size}`,
    "!mp lock",
    ...players.map(inviteCommand),
    SETTINGS,
  ];
}

const MODES: Record<string, number> = { osu: 0, taiko: 1, fruits: 2, mania: 3 };

/** The !mp map line for a pool map: its beatmap in its game mode. */
export const mapCommand = (beatmapId: number, mode: string) =>
  `!mp map ${beatmapId} ${MODES[mode] ?? 0}`;

/**
 * The !mp mods line for a pool map. "HDDT" -> "!mp mods HD DT NF". Freemod maps get just
 * "Freemod": players pick their own mods there, NoFail included.
 */
export function modsCommand(mods: string, freemod: boolean, noFail: boolean): string {
  const list = freemod
    ? ["Freemod"]
    : (
        mods
          .toUpperCase()
          .replace(/[^A-Z]/g, "")
          .match(/[A-Z]{2}/g) ?? []
      ).filter((m) => m !== "NM");
  if (noFail && !freemod && !list.includes("NF")) list.push("NF");
  return list.length === 0 ? "!mp mods None" : `!mp mods ${list.join(" ")}`;
}

/** Sets a pool map in the room, with its mods (an FM or TB mark isn't a mod). */
export function mapCommands(entry: Pick<PoolEntry, "map" | "freemod">, noFail: boolean): string[] {
  const { map } = entry;
  const mods = isKindMark(map.mods) ? "" : map.mods;
  return [mapCommand(map.beatmap_id, map.mode), modsCommand(mods, entry.freemod, noFail)];
}

// ---------- moving players ----------

/** Where a player belongs in the room. */
export interface Placement {
  osuId: number;
  username: string;
  /** Their slot; null when any will do. */
  slot: number | null;
  /** Their colour; null in head to head. */
  team: SlotTeam | null;
}

/** Who belongs in a bracket match's slots, for moving anyone else out of them. */
export interface MatchSlots {
  reserved: readonly number[];
  players: readonly Placement[];
}

export const matchSlots = (players: readonly Placement[]): MatchSlots => ({
  reserved: [1, 2, 3, 4],
  players,
});

const isPlayer = (m: MatchSlots, slot: RoomSlot) =>
  m.players.some((p) => slot.userId === p.osuId || sameName(slot.username, p.username));

type Room = Pick<RoomState, "size" | "slots">;

/**
 * The commands that put a player in the room into slot `to` and onto `team` (either null to leave
 * it as it is). A slot someone else holds is swapped: they wait in a free slot (the room grows by
 * one for them when it's full, and shrinks back after), the player takes the slot, and they take the
 * player's old one. Given `matched`, someone in a match slot who isn't one of its players is moved
 * out to a free slot past the match's instead, and stays there.
 */
export function moveCommands(
  room: Room,
  mover: RoomSlot,
  to: number | null,
  team: SlotTeam | null,
  matched?: MatchSlots,
): string[] {
  const commands: string[] = [];
  if (to !== null && to !== mover.slot) {
    const other = room.slots.find((s) => s.slot === to && !sameName(s.username, mover.username));
    if (!other) {
      commands.push(`!mp move ${slotRef(mover)} ${to}`);
    } else {
      const outsider = matched && !isPlayer(matched, other) ? matched : null;
      // A room grown for an outsider grows past the match's slots.
      const atLeast = outsider ? Math.max(to, ...outsider.reserved) : to;
      const size = roomSize(room, atLeast);
      const taken = new Set(room.slots.map((s) => s.slot));
      let spare: number | null = null;
      for (let n = 1; n <= size; n++) {
        if (!taken.has(n) && !(outsider?.reserved.includes(n) ?? false)) {
          spare = n;
          break;
        }
      }
      const grow = spare === null && size < MAX_SLOTS;
      if (grow) {
        spare = size + 1;
        commands.push(`!mp size ${size + 1}`);
      }
      if (spare !== null) {
        commands.push(`!mp move ${slotRef(other)} ${spare}`);
        commands.push(`!mp move ${slotRef(mover)} ${to}`);
        if (!outsider) {
          commands.push(`!mp move ${slotRef(other)} ${mover.slot}`);
          if (grow) commands.push(`!mp size ${size}`);
        }
      }
    }
  }
  if (team !== null && team !== mover.team) commands.push(`!mp team ${slotRef(mover)} ${team}`);
  return commands;
}

/** The room after the !mp move, team and size commands moveCommands makes. */
function afterCommands(room: Room, commands: string[]): Room {
  let next: Room = { ...room, slots: room.slots.map((s) => ({ ...s })) };
  for (const line of commands) {
    const parts = line.split(" ");
    if (parts.length === 3 && parts[1] === "size") {
      next = { ...next, size: Number(parts[2]) };
      continue;
    }
    if (parts.length !== 4) continue;
    const [, verb, ref, value] = parts;
    for (const s of next.slots) {
      if (slotRef(s) !== ref) continue;
      if (verb === "move") s.slot = Number(value);
      else if (verb === "team") s.team = value === "red" ? "red" : "blue";
    }
  }
  return next;
}

/**
 * The commands that put every one of `players` who's in the room in their place, one after the
 * other, each move counted in for the next.
 */
export function placeCommands(
  room: Room,
  players: readonly Placement[],
  matched?: MatchSlots,
): string[] {
  // Players are addressed by osu! id, which the chat's joins don't give.
  let state: Room = {
    ...room,
    slots: room.slots.map((s) => {
      const p = players.find((p) => s.userId === p.osuId || sameName(s.username, p.username));
      return p ? { ...s, userId: p.osuId } : { ...s };
    }),
  };
  const commands: string[] = [];
  for (const p of players) {
    const mover = state.slots.find((s) => s.userId === p.osuId);
    if (!mover) continue;
    const next = moveCommands(state, mover, p.slot, p.team, matched);
    state = afterCommands(state, next);
    commands.push(...next);
  }
  return commands;
}

/** A move ends with !mp settings: Bancho barely answers !mp team, so the bot reads the room again. */
export const withRefresh = (lines: string[]) => (lines.length > 0 ? [...lines, SETTINGS] : lines);
