import { describe, expect, it } from "vitest";
import type { RoomSlot, SlotTeam } from "./bancho";
import {
  mapCommands,
  matchSlots,
  modsCommand,
  moveCommands,
  parseCreated,
  placeCommands,
  roomName,
  setUpCommands,
  startCommand,
  timerCommand,
  type Placement,
} from "./roomCommands";

function slot(n: number, name: string, id: number | null, team: SlotTeam | null = null): RoomSlot {
  return {
    slot: n,
    username: name,
    userId: id,
    team,
    status: "not_ready",
    host: false,
    mods: "",
    modsKnown: false,
  };
}

const placement = (id: number, name: string, n: number, team: SlotTeam): Placement => ({
  osuId: id,
  username: name,
  slot: n,
  team,
});

describe("moving players", () => {
  it("moves to a free slot", () => {
    const room = { size: 4, slots: [slot(3, "a", 1)] };
    expect(moveCommands(room, room.slots[0], 1, "blue")).toEqual([
      "!mp move #1 1",
      "!mp team #1 blue",
    ]);
  });

  it("swaps through a spare slot", () => {
    const room = { size: 2, slots: [slot(1, "b", 2), slot(2, "a", 1)] };
    expect(moveCommands(room, room.slots[1], 1, null)).toEqual([
      "!mp size 3",
      "!mp move #2 3",
      "!mp move #1 1",
      "!mp move #2 2",
      "!mp size 2",
    ]);
  });

  it("moves outsiders past the match", () => {
    const players = [placement(1, "a", 1, "blue")];
    const room = { size: 5, slots: [slot(1, "stranger", 9), slot(2, "a", 1, "blue")] };
    expect(moveCommands(room, room.slots[1], 1, "blue", matchSlots(players))).toEqual([
      "!mp move #9 5",
      "!mp move #1 1",
    ]);
  });

  it("places everyone in turn", () => {
    const players = [placement(1, "a", 1, "blue"), placement(2, "b", 3, "red")];
    const room = { size: 4, slots: [slot(1, "b", null), slot(3, "a", null)] };
    expect(placeCommands(room, players, matchSlots(players))).toEqual([
      "!mp move #2 2",
      "!mp move #1 1",
      "!mp move #2 3",
      "!mp team #1 blue",
      "!mp team #2 red",
    ]);
  });

  it("addresses a player not read from !mp settings by name", () => {
    const room = { size: 4, slots: [slot(3, "Dev Player", null)] };
    expect(moveCommands(room, room.slots[0], 1, null)).toEqual(["!mp move Dev_Player 1"]);
  });
});

describe("maps and mods", () => {
  it("builds mods", () => {
    expect(modsCommand("HDDT", false, true)).toBe("!mp mods HD DT NF");
    expect(modsCommand("NM", false, false)).toBe("!mp mods None");
    expect(modsCommand("", true, true)).toBe("!mp mods Freemod");
  });

  it("sets a pool map in its mode, an FM mark not being a mod", () => {
    const map = { beatmap_id: 5, mode: "osu", mods: "FM" };
    expect(mapCommands({ map: map as never, freemod: true }, true)).toEqual([
      "!mp map 5 0",
      "!mp mods Freemod",
    ]);
    expect(
      mapCommands({ map: { ...map, mods: "HR", mode: "taiko" } as never, freemod: false }, false),
    ).toEqual(["!mp map 5 1", "!mp mods HR"]);
  });
});

describe("the room", () => {
  it("names it", () => {
    expect(roomName({ kind: "bracket", team1: "A", team2: null })).toBe("112S: (A) vs (TBD)");
    expect(roomName({ kind: "qualifier", lobby: "B" })).toBe("112S: (Qualifiers) vs (Lobby B)");
  });

  it("reads BanchoBot's answer to !mp make", () => {
    expect(
      parseCreated("Created the tournament match https://osu.ppy.sh/mp/111 112S: (A) vs (B)"),
    ).toBe(111);
    expect(parseCreated("You cannot create any more tournament matches.")).toBeNull();
  });

  it("sets it up", () => {
    expect(setUpCommands(true, 3, [7, -5])).toEqual([
      "!mp set 2 3 2",
      "!mp lock",
      "!mp invite #7",
      "!mp invite #-5",
      "!mp settings",
    ]);
    expect(setUpCommands(false, 0, [1, 2, 3])[0]).toBe("!mp set 0 0 3");
  });

  it("keeps timers in range", () => {
    expect(startCommand(0)).toBe("!mp start");
    expect(startCommand(5)).toBe("!mp start 5");
    expect(timerCommand(9999)).toBe("!mp timer 600");
  });
});
