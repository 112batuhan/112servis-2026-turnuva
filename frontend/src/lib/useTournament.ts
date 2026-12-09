import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import { fetchPublicBracket } from "../api/bracket";
import { fetchPublicStages, fetchSchedule } from "../api/mappool";
import type { PrePhases, PublicBracket, PublicStage } from "../api/types";
import { useLiveBracket } from "../live/LiveContext";
import { withScore } from "./bracket";
import { buildPhases, type Phase } from "./schedule";
import { useLiveRefresh } from "./useLiveRefresh";

/**
 * Where the tournament stands, shared by the top bar (its phase strip and match ticker) and the
 * landing page (its calendar and match lists), so a page load asks for it once: the public bracket,
 * the stages' track and the phases before them. Each part degrades on its own: a failing request
 * leaves its part null and the rest still shows.
 */
interface Snapshot {
  bracket: PublicBracket | null;
  stages: PublicStage[] | null;
  pre: PrePhases | null;
  /** Whether the first load has finished, whatever it brought. */
  loaded: boolean;
  /** Why the bracket couldn't be read, when it couldn't. */
  error: unknown;
}

let snapshot: Snapshot = { bracket: null, stages: null, pre: null, loaded: false, error: null };
const listeners = new Set<() => void>();
let inFlight: Promise<void> | null = null;

function set(next: Partial<Snapshot>) {
  snapshot = { ...snapshot, ...next };
  listeners.forEach((l) => l());
}

function load(): Promise<void> {
  if (inFlight) return inFlight;
  inFlight = Promise.allSettled([fetchPublicBracket(), fetchPublicStages(), fetchSchedule()])
    .then(([bracket, stages, pre]) => {
      const keep = <T>(r: PromiseSettledResult<T>, old: T | null) =>
        r.status === "fulfilled" ? r.value : old;
      set({
        bracket: keep(bracket, snapshot.bracket),
        stages: keep(stages, snapshot.stages),
        pre: keep(pre, snapshot.pre),
        loaded: true,
        error: bracket.status === "rejected" && !snapshot.bracket ? bracket.reason : null,
      });
    })
    .finally(() => {
      inFlight = null;
    });
  return inFlight;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export interface Tournament extends Snapshot {
  phases: Phase[];
  /** Reads everything again (after a change the live socket didn't carry). */
  reload: () => void;
}

export function useTournament(): Tournament {
  const state = useSyncExternalStore(subscribe, () => snapshot);

  useEffect(() => {
    if (!snapshot.loaded) void load();
  }, []);

  const reload = useCallback(() => void load(), []);
  // Saved scores land at once; anything else that moves the bracket reloads it with the track.
  useLiveBracket((e) => {
    if (!snapshot.bracket) return;
    set({
      bracket: {
        ...snapshot.bracket,
        matches: withScore(snapshot.bracket.matches, e.match_id, e.team1_score, e.team2_score),
      },
    });
  }, reload);
  useLiveRefresh(state.bracket?.matches ?? [], reload);

  const phases = useMemo(
    () => (state.stages ? buildPhases(state.stages, state.pre) : []),
    [state.stages, state.pre],
  );
  return { ...state, phases, reload };
}
