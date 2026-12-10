import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { errorMessage } from "../../api/client";
import { fetchRules } from "../../api/rules";
import type { Rules } from "../../api/types";
import { BBCode } from "../../components/BBCode";
import { ErrorAlert } from "../../components/ErrorAlert";
import { type BBHeading, headingsOf, parseBBCode } from "../../lib/bbcode";
import { formatDate } from "../../lib/format";
import { usePageTitle } from "../../lib/usePageTitle";
import "./RulesPage.css";

export function RulesPage() {
  usePageTitle("Kurallar");
  const [rules, setRules] = useState<Rules | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchRules()
      .then(setRules)
      .catch((e) => setError(errorMessage(e)));
  }, []);

  const nodes = useMemo(() => (rules ? parseBBCode(rules.bbcode) : []), [rules]);
  const headings = useMemo(() => headingsOf(nodes), [nodes]);
  const { current, pin } = useCurrentHeading(headings);

  return (
    <div className="page">
      <div className="page-header">
        <h1>Kurallar</h1>
        {rules && (
          <div className="page-header-aside rules-updated">
            Son güncelleme: <span className="num">{formatDate(rules.updated_at)}</span>
          </div>
        )}
      </div>
      <ErrorAlert message={error} onDismiss={() => setError(null)} />
      {!rules && !error && <p className="status">Yükleniyor…</p>}
      {rules && !rules.bbcode.trim() && <p className="status">Kurallar henüz yazılmadı.</p>}

      {rules && rules.bbcode.trim() && (
        <div className={`rules-layout ${headings.length ? "has-toc" : ""}`}>
          {headings.length > 0 && (
            <nav className="rules-toc" aria-label="Bölümler">
              <ol>
                {headings.map((h) => (
                  <li key={h.id}>
                    <a
                      href={`#${h.id}`}
                      className={h.id === current ? "is-current" : ""}
                      aria-current={h.id === current ? "location" : undefined}
                      onClick={() => pin(h.id)}
                    >
                      {h.title}
                    </a>
                  </li>
                ))}
              </ol>
            </nav>
          )}
          <BBCode nodes={nodes} headings={headings} />
        </div>
      )}
    </div>
  );
}

/** How far below the top of the window a heading counts as the one being read (past the top bar). */
const READING_LINE = 140;

/** What a visitor does to scroll on their own, which ends a pin set by a click in the contents. */
const USER_SCROLL = ["wheel", "touchstart", "keydown", "mousedown"] as const;

/**
 * The section being read: the last heading that has scrolled up past the reading line. The last
 * sections are often too short to ever reach it before the page ends, so the headings that can't
 * share out the last stretch of scrolling instead (from where the last one that can is reached, to
 * the bottom), in order, and the final heading is current at the bottom. A click in the contents
 * pins its heading until the visitor scrolls on their own, since a jump to a short last section
 * lands at the bottom too.
 */
function useCurrentHeading(headings: BBHeading[]): {
  current: string | null;
  pin: (id: string) => void;
} {
  const [current, setCurrent] = useState<string | null>(null);
  const pinned = useRef<string | null>(null);

  const pin = useCallback((id: string) => {
    pinned.current = id;
    setCurrent(id);
  }, []);

  useEffect(() => {
    if (!headings.length) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      if (pinned.current) return;
      const scroll = window.scrollY;
      const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
      // The scroll position at which each heading reaches the reading line.
      const reachedAt = headings.map((h) => {
        const el = document.getElementById(h.id);
        return el ? el.getBoundingClientRect().top + scroll - READING_LINE : Infinity;
      });
      const unreachable = reachedAt.findIndex((at) => at > maxScroll);
      if (unreachable >= 0) {
        const from = unreachable > 0 ? Math.max(0, reachedAt[unreachable - 1]) : 0;
        const count = headings.length - unreachable;
        for (let i = 0; i < count; i++) {
          reachedAt[unreachable + i] = from + ((maxScroll - from) * (i + 1)) / count;
        }
      }
      let found = headings[0].id;
      headings.forEach((h, i) => {
        // A pixel of slack: browsers can stop a fraction short of the very bottom.
        if (reachedAt[i] <= scroll + 1) found = h.id;
      });
      setCurrent(found);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    const release = () => {
      if (!pinned.current) return;
      pinned.current = null;
      schedule();
    };
    update();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    for (const type of USER_SCROLL) window.addEventListener(type, release, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      for (const type of USER_SCROLL) window.removeEventListener(type, release);
    };
  }, [headings]);

  return { current, pin };
}
