import { describe, expect, it } from "vitest";
import type { Category, PoolMap, Slot, StageDetail } from "../api/types";
import { isKnownMods, parseBeatmap, parseLabel, planImport } from "./poolImport";

const category = (id: string, abbreviation: string, kind: Category["kind"]): Category => ({
  id,
  stage_id: "s",
  name: abbreviation,
  abbreviation,
  kind,
  position: 0,
  color: "#6b7280",
});

const slot = (id: string, category_id: string, position: number): Slot => ({
  id,
  category_id,
  position,
  editor_notes: "",
});

const map = (id: string, beatmap_id: number, mods: string, slot_id: string | null) =>
  ({ id, beatmap_id, mods, slot_id, title: id }) as PoolMap;

function stage(over: Partial<StageDetail> = {}): StageDetail {
  return {
    categories: [category("nm", "NM", "nomod"), category("hd", "HD", "modded")],
    slots: [slot("nm1", "nm", 0), slot("nm2", "nm", 1), slot("hd1", "hd", 0)],
    maps: [],
    ...over,
  } as StageDetail;
}

describe("pool import", () => {
  it("reads labels, beatmaps and mods as the backend does", () => {
    expect(parseLabel("hd1")).toEqual({ abbreviation: "HD", number: 1 });
    expect(parseLabel("TB")).toEqual({ abbreviation: "TB", number: 1 });
    expect(parseLabel("hd0")).toBeNull();
    expect(parseLabel("hd21")).toBeNull();
    expect(parseLabel("1hd")).toBeNull();
    expect(parseBeatmap("123")).toBe(123);
    expect(parseBeatmap("https://osu.ppy.sh/beatmapsets/9#osu/456")).toBe(456);
    expect(parseBeatmap("https://osu.ppy.sh/beatmaps/789")).toBe(789);
    expect(parseBeatmap("https://osu.ppy.sh/beatmapsets/9")).toBeNull();
    expect(["", "HD", "HDDT", "FM", "TB"].every(isKnownMods)).toBe(true);
    expect(["EZ", "FL", "HT", "NC", "H"].some(isKnownMods)).toBe(false);
  });

  it("takes mods from the category and makes what's missing", () => {
    const plan = planImport("111 nm1\n222 hd2\n333 dt1\n\n# a note\n444 tb", stage());
    expect(plan.ready).toBe(true);
    expect(plan.entries).toEqual([
      { beatmap_id: 111, slot: "NM1", mods: "" },
      { beatmap_id: 222, slot: "HD2", mods: "HD" },
      { beatmap_id: 333, slot: "DT1", mods: "DT" },
      { beatmap_id: 444, slot: "TB1", mods: "TB" },
    ]);
    const [nm, hd, dt, tb] = plan.lines;
    expect(nm.newSlot).toBe(false);
    expect(hd.newSlot && hd.label === "HD2").toBe(true);
    expect(dt.newCategory).toEqual({ name: "DoubleTime", kind: "modded" });
    expect(dt.label).toBe("DT");
    expect(tb.line).toBe(6);
    expect(plan.newCategories).toBe(2);
    expect(plan.newSlots).toBe(3);
  });

  it("marks the lines it can't take", () => {
    const plan = planImport(
      "hd1\n111\n111 xx1\n111 hd1 ez\n222 nm1\n333 NM1\n111 hd1 hd hd",
      stage(),
    );
    expect(plan.ready).toBe(false);
    expect(plan.lines.map((l) => l.issue?.kind ?? null)).toEqual([
      "no_beatmap",
      "no_slot",
      "needs_mods",
      "bad_mods",
      null,
      "slot_twice",
      "extra",
    ]);
    expect(plan.entries).toHaveLength(1);
  });

  it("moves maps on hand and says which map leaves its slot", () => {
    const detail = stage({
      maps: [map("old", 1, "", "nm1"), map("pooled", 2, "HD", null), map("moving", 3, "", "nm2")],
    });
    const plan = planImport("2 hd1\n9 nm1\n3 nm1 nm", detail);
    expect(plan.lines[2].issue).toEqual({ kind: "slot_twice", label: "NM1", line: 2 });
    const ok = planImport("2 hd1\n9 nm2\n3 nm1", detail);
    expect(ok.lines[0].reuses?.id).toBe("pooled");
    // nm2's map moves to nm1, so it isn't left in the shared pool; nm1's goes there.
    expect(ok.lines[1].bumps).toBeNull();
    expect(ok.lines[2].reuses?.id).toBe("moving");
    expect(ok.lines[2].bumps?.id).toBe("old");
    expect(ok.bumped).toBe(1);
  });
});
