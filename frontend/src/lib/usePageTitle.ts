import { useEffect } from "react";

const SITE = "112servis 2026";
/** What the tab shows on a page that names nothing of its own (the same as index.html's). */
const DEFAULT_TITLE = `${SITE} Turnuva`;

/** The browser tab's title while the page is open: "Takımlar · 112servis 2026", or the site's own
 *  title when `title` is null. Leaving the page puts the site's own back. */
export function usePageTitle(title: string | null) {
  useEffect(() => {
    document.title = title ? `${title} · ${SITE}` : DEFAULT_TITLE;
    return () => {
      document.title = DEFAULT_TITLE;
    };
  }, [title]);
}
