import { useEffect, useRef } from "react";
import type { Phase } from "../../lib/schedule";
import "./PhaseStrip.css";

/**
 * The tournament's phases in play order, under the top bar's left rule: the ones behind it as
 * plain words under a hairline, the one it's in as the green pill, the ones to come as grey pills.
 */
export function PhaseStrip({ phases }: { phases: Phase[] }) {
  // Where the strip has to scroll, the phase the tournament is in stays in view.
  const ref = useRef<HTMLOListElement>(null);
  const current = phases.find((p) => p.state === "current")?.key;
  useEffect(() => {
    const strip = ref.current;
    const item = strip?.querySelector<HTMLElement>('[aria-current="step"]');
    if (!strip || !item || strip.scrollWidth <= strip.clientWidth) return;
    strip.scrollLeft = item.offsetLeft - (strip.clientWidth - item.offsetWidth) / 2;
  }, [current]);
  if (phases.length === 0) return null;
  return (
    <ol ref={ref} className="phase-strip" aria-label="Turnuva aşamaları">
      {phases.map((p) => (
        <li
          key={p.key}
          className={p.state === "done" ? "phase-strip-done" : "pill pill-sm"}
          data-state={p.state}
          aria-current={p.state === "current" ? "step" : undefined}
        >
          {p.name}
        </li>
      ))}
    </ol>
  );
}
