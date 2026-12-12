import { useEffect, useSyncExternalStore } from "react";
import { fetchOpenPages } from "../api/pages";
import type { PublicPage } from "../api/types";
import { useLive } from "../live/LiveContext";

/**
 * Which public pages the hosts have opened (set on /admin/stages), shared by the top bar and the
 * admin section that sets them, so a page load asks once. Null until the first answer, and after
 * a failed first request: the top bar then shows every link as open, since a link that works is
 * never wrong. A host's change reaches every open tab through the live socket.
 */
let open: ReadonlySet<PublicPage> | null = null;
const listeners = new Set<() => void>();
let inFlight: Promise<void> | null = null;
let requested = false;

/** Puts in what the server answered (also after a host's change on this tab). */
export function setOpenPages(pages: PublicPage[]) {
  open = new Set(pages);
  listeners.forEach((l) => l());
}

function load(): Promise<void> {
  requested = true;
  inFlight ??= fetchOpenPages()
    .then(setOpenPages, () => {})
    .finally(() => {
      inFlight = null;
    });
  return inFlight;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useOpenPages(): ReadonlySet<PublicPage> | null {
  const pages = useSyncExternalStore(subscribe, () => open);
  const { subscribe: onLive } = useLive();

  useEffect(() => {
    if (!requested) void load();
  }, []);
  useEffect(
    () =>
      onLive((event) => {
        if (event.type === "pages") void load();
      }),
    [onLive],
  );
  return pages;
}

/** Whether a page's top bar link is locked: only once the answer says so. */
export const isLocked = (pages: ReadonlySet<PublicPage> | null, page: PublicPage) =>
  pages !== null && !pages.has(page);
