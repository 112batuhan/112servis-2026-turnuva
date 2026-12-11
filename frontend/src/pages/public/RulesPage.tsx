import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { errorMessage } from "../../api/client";
import { fetchRules } from "../../api/rules";
import type { Rules } from "../../api/types";
import { BBCode } from "../../components/BBCode";
import { ErrorAlert } from "../../components/ErrorAlert";
import { Icon } from "../../components/Icon";
import { SectionHead } from "../../components/SectionHead";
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
  const title = useRef<HTMLHeadingElement>(null);

  return (
    <div className="page">
      <SectionHead
        level="page"
        className="rules-head"
        title="Kurallar"
        titleRef={title}
        underRule={
          rules && (
            <span className="rules-updated">
              Son güncelleme: <span className="num">{formatDate(rules.updated_at)}</span>
            </span>
          )
        }
      />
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
              <BackToTop title={title} inContents />
            </nav>
          )}
          {headings.length === 0 && <BackToTop title={title} inContents={false} />}
          <BBCode nodes={nodes} headings={headings} />
        </div>
      )}
    </div>
  );
}

/** Where the contents stop being a sticky column (the same width as in RulesPage.css). */
const NARROW = "(max-width: 900px)";

function useMatchMedia(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const list = window.matchMedia(query);
    const update = () => setMatches(list.matches);
    update();
    list.addEventListener("change", update);
    return () => list.removeEventListener("change", update);
  }, [query]);
  return matches;
}

/** How far down the page the visitor has to be before the way back up shows. */
const BACK_TO_TOP_AFTER = 600;

/**
 * "Başa dön": the designers' arrow turned upward, wordless (the words are its accessible name and
 * tooltip): the last line of the sticky contents on a wide screen, a frost-ringed disc floating in
 * the corner on a narrow one (see RulesPage.css). It shows once the visitor is well down the page, and takes the
 * keyboard's focus up with it, to the page's title.
 */
function BackToTop({
  title,
  inContents,
}: {
  title: RefObject<HTMLHeadingElement | null>;
  /** In the sticky contents, which a narrow screen moves to the top of the page (RulesPage.css). */
  inContents: boolean;
}) {
  const [shown, setShown] = useState(false);
  const narrow = useMatchMedia(NARROW);
  const floating = !inContents || narrow;

  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      setShown(window.scrollY > BACK_TO_TOP_AFTER);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", schedule, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
    };
  }, []);

  const toTop = () => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: still ? "auto" : "smooth" });
    title.current?.focus({ preventScroll: true });
  };

  return (
    <button
      type="button"
      className={`rules-top ${shown ? "is-shown" : ""} ${floating ? "is-floating" : ""}`}
      onClick={toTop}
      title="Başa dön"
    >
      <Icon name="arrowBold" size={24} className="rules-top-arrow" />
      <span className="rules-top-label">Başa dön</span>
    </button>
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
