import { describe, expect, it } from "vitest";
import type { PhaseSchedule, PublicStage } from "../api/types";
import { buildPhases, inPlayOrder } from "./schedule";

const stage = (id: string, color: string | null = null): PublicStage => ({
  id,
  name: id,
  position: 0,
  published: true,
  is_qualifier: false,
  best_of: null,
  starts_on: "2027-01-10",
  ends_on: "2027-01-12",
  calendar_color: color,
  played: 0,
  live: 0,
  state: "upcoming",
});

const range = (color: string | null = null): PhaseSchedule => ({
  starts_on: "2026-12-01",
  ends_on: "2026-12-05",
  color,
});
const undated: PhaseSchedule = { starts_on: null, ends_on: null, color: null };

describe("phase colours", () => {
  it("default to their fixed place on the ramp", () => {
    const phases = buildPhases([stage("a"), stage("b")], {
      registration: range(),
      screening: range(),
    });
    expect(phases.map((p) => p.color)).toEqual([
      "var(--phase-1)",
      "var(--phase-2)",
      "var(--phase-3)",
      "var(--phase-4)",
    ]);
  });

  it("keep their place when an earlier phase has no days", () => {
    const phases = buildPhases([stage("a")], { registration: undated, screening: range() });
    expect(phases.map((p) => p.color)).toEqual(["var(--phase-2)", "var(--phase-3)"]);
  });

  it("take the hosts' own colour over the default", () => {
    const phases = buildPhases([stage("a", "#123456"), stage("b")], {
      registration: range("#abcdef"),
      screening: range(),
    });
    expect(phases.map((p) => p.color)).toEqual([
      "#abcdef",
      "var(--phase-2)",
      "#123456",
      "var(--phase-4)",
    ]);
  });

  it("wrap around the ramp", () => {
    const stages = Array.from({ length: 9 }, (_, i) => stage(`s${i}`));
    const phases = buildPhases(stages, { registration: range(), screening: range() });
    expect(phases[10].color).toBe("var(--phase-1)");
  });
});

describe("inPlayOrder", () => {
  it("puts the qualifier first and keeps the rest in order", () => {
    const list = [
      { id: "r1", is_qualifier: false },
      { id: "q", is_qualifier: true },
      { id: "r2", is_qualifier: false },
    ];
    expect(inPlayOrder(list).map((s) => s.id)).toEqual(["q", "r1", "r2"]);
  });
});
