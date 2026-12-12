import { errorMessage } from "../../api/client";
import { fetchOpenPages, setPageOpen } from "../../api/pages";
import type { PublicPage } from "../../api/types";
import { setOpenPages, useOpenPages } from "../../lib/useOpenPages";
import "../../components/bracket/BracketViewTabs.css";
import "./PageLocks.css";

/** The pages the hosts open as the tournament gets there, named as the top bar names them. */
const PAGES: { page: PublicPage; label: string }[] = [
  { page: "mappool", label: "Mappool" },
  { page: "qualifiers", label: "Qualifier" },
  { page: "bracket", label: "Maçlar" },
  { page: "stats", label: "İstatistik" },
  { page: "pickem", label: "Pick'em" },
];

/**
 * Which of the public pages' top bar links are open. A locked one shows its name greyed out and
 * leads nowhere; the page still answers at its address. A change applies at once, on every open
 * tab (the live socket carries it).
 */
export function PageLocks({ onError }: { onError: (message: string) => void }) {
  const open = useOpenPages();

  function apply(page: PublicPage, makeOpen: boolean) {
    if (!open || open.has(page) === makeOpen) return;
    setOpenPages(makeOpen ? [...open, page] : [...open].filter((p) => p !== page));
    setPageOpen(page, makeOpen)
      .then(setOpenPages)
      .catch((e) => {
        onError(errorMessage(e));
        fetchOpenPages()
          .then(setOpenPages)
          .catch(() => {});
      });
  }

  return (
    <section className="page-locks" aria-labelledby="page-locks-title">
      <h2 id="page-locks-title">Sayfalar</h2>
      <p className="page-locks-hint">
        Kilitli sayfanın adı üst çubukta soluk görünür ve tıklanmaz; adresinden yine açılır.
      </p>
      {open === null ? (
        <p className="status">Yükleniyor…</p>
      ) : (
        <ul className="page-locks-list">
          {PAGES.map(({ page, label }) => (
            <li key={page} className="page-locks-item">
              <span className="page-locks-name">{label}</span>
              <span className="bracket-view-tabs" role="group" aria-label={`${label} sayfası`}>
                <button
                  type="button"
                  className="bracket-view-tab"
                  aria-pressed={!open.has(page)}
                  onClick={() => apply(page, false)}
                >
                  Kilitli
                </button>
                <button
                  type="button"
                  className="bracket-view-tab"
                  aria-pressed={open.has(page)}
                  onClick={() => apply(page, true)}
                >
                  Açık
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
