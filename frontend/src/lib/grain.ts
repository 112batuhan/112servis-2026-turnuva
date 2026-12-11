import { useEffect, type RefObject } from "react";

/**
 * The designers' grain (`design/publicpagedesigns/images/Ana Sayfa_ImgID1.png`), measured rather
 * than shipped: every pixel is the ground plus one grey offset (the same on all three channels),
 * each pixel drawn on its own (white noise, no structure between neighbours). About half the
 * pixels sit on the ground; the rest spread out to ±22. These are the shares of each offset, from
 * −22 to +22, per 10 000 pixels of their image.
 */
const WEIGHTS = [
  6, 12, 2, 18, 13, 22, 25, 38, 43, 57, 79, 85, 110, 118, 140, 165, 185, 197, 214, 230, 238, 252,
  5395, 371, 239, 232, 216, 195, 184, 160, 138, 120, 109, 82, 77, 57, 40, 39, 23, 23, 14, 17, 2, 12,
  6,
];
const LOWEST = -22;

/** The tile's side in device pixels: large enough that its repeats don't show. */
const TILE = 512;

/** Every offset, repeated by its weight, so a uniform pick from it follows their distribution. */
const OFFSETS = (() => {
  const table = new Int8Array(WEIGHTS.reduce((sum, weight) => sum + weight, 0));
  let at = 0;
  WEIGHTS.forEach((weight, i) => {
    table.fill(LOWEST + i, at, at + weight);
    at += weight;
  });
  return table;
})();

/** One tile of grain on `ground` (any CSS colour), as a PNG's object URL. */
function drawTile(ground: string): Promise<string | null> {
  const canvas = document.createElement("canvas");
  canvas.width = TILE;
  canvas.height = TILE;
  const ctx = canvas.getContext("2d");
  if (!ctx) return Promise.resolve(null);
  ctx.fillStyle = ground;
  ctx.fillRect(0, 0, TILE, TILE);
  const image = ctx.getImageData(0, 0, TILE, TILE);
  const px = image.data;
  const [r, g, b] = [px[0], px[1], px[2]];
  for (let i = 0; i < px.length; i += 4) {
    const offset = OFFSETS[(Math.random() * OFFSETS.length) | 0];
    // The clamped array keeps the sums in 0–255.
    px[i] = r + offset;
    px[i + 1] = g + offset;
    px[i + 2] = b + offset;
  }
  ctx.putImageData(image, 0, 0);
  return new Promise((resolve) =>
    canvas.toBlob((blob) => resolve(blob && URL.createObjectURL(blob)), "image/png"),
  );
}

/** The tiles drawn so far, one per ground colour, kept for the page's life and shared. */
const tiles = new Map<string, Promise<string | null>>();

function tile(ground: string): Promise<string | null> {
  let url = tiles.get(ground);
  if (!url) {
    url = drawTile(ground);
    tiles.set(ground, url);
  }
  return url;
}

/**
 * Lays the grain over `ref`'s background colour: the tile for that colour as `--grain`, and its
 * size as `--grain-size`, in the element's own pixels, so a grain is always one device pixel.
 * `scale` is how many CSS pixels one of the element's pixels covers (a `transform: scale()` it
 * sits in). The size follows the screen's pixel density (another monitor, the page zoomed).
 */
export function useGrain(ref: RefObject<HTMLElement | null>, scale = 1) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let gone = false;
    void tile(getComputedStyle(el).backgroundColor).then((url) => {
      if (url && !gone) el.style.setProperty("--grain", `url("${url}")`);
    });
    return () => {
      gone = true;
      el.style.removeProperty("--grain");
    };
  }, [ref]);

  useEffect(() => {
    const el = ref.current;
    if (!el || !(scale > 0)) return;
    let query: MediaQueryList | null = null;
    const size = () => {
      const density = window.devicePixelRatio || 1;
      el.style.setProperty("--grain-size", `${TILE / (density * scale)}px`);
      query?.removeEventListener("change", size);
      query = window.matchMedia(`(resolution: ${density}dppx)`);
      query.addEventListener("change", size);
    };
    size();
    return () => {
      query?.removeEventListener("change", size);
      el.style.removeProperty("--grain-size");
    };
  }, [ref, scale]);
}
