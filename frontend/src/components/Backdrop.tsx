import { useRef } from "react";
import beamMist from "../assets/backdrop/beam-mist.webp";
import beamTeal from "../assets/backdrop/beam-teal.webp";
import beamViolet from "../assets/backdrop/beam-violet.webp";
import flakeTopLeft from "../assets/backdrop/flake-tl.webp";
import flakeTopRight from "../assets/backdrop/flake-tr.webp";
import flakeBottomLeft from "../assets/backdrop/flake-bl.webp";
import flakeBottomRight from "../assets/backdrop/flake-br.webp";
import { useGrain } from "../lib/grain";
import "./Backdrop.css";

/**
 * The winter night behind every page, built from the designers' own layers (the images in
 * design/publicpagedesigns/images, shared by all their page designs): a grain ground, three
 * light beams from the top, a navy fall-off and blurred snowflakes. The grain is drawn here, a
 * grain per device pixel (`lib/grain.ts`), so it stays crisp on any screen rather than stretching
 * with the frame. Each layer sits where the
 * designs put it in their 1920×1440 frame, scaled to cover the window. The beams hang from the
 * top of the window and the two low snowflakes from its bottom, so both stay in view whatever
 * the window's shape. Decoration only: fixed behind the content, hidden from assistive tech.
 */
export function Backdrop() {
  const ref = useRef<HTMLDivElement>(null);
  useGrain(ref);
  return (
    <div ref={ref} className="backdrop" aria-hidden="true">
      <div className="backdrop-frame">
        <img className="backdrop-beam is-mist" src={beamMist} alt="" />
        <img className="backdrop-beam is-teal" src={beamTeal} alt="" />
        <img className="backdrop-beam is-violet" src={beamViolet} alt="" />
        <div className="backdrop-falloff" />
        <img className="backdrop-flake is-top-left" src={flakeTopLeft} alt="" />
        <img className="backdrop-flake is-top-right" src={flakeTopRight} alt="" />
      </div>
      <div className="backdrop-frame is-bottom">
        <img className="backdrop-flake is-bottom-left" src={flakeBottomLeft} alt="" />
        <img className="backdrop-flake is-bottom-right" src={flakeBottomRight} alt="" />
      </div>
    </div>
  );
}
