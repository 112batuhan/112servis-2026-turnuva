"""Build the landing page's two sign-up buttons ("KAYIT OL", "Staff Kayıt") from the designers' page design.

The design (design/publicpagedesigns/Ana Sayfa.svg, a CorelDRAW export) draws each button as layers:
two frost capsules, the lower one peeking out under the upper as a lip, each fading by its own mask;
the designers' soft glow; a soft shadow of the lettering (a placed PNG); the lettering in Hecate Display
Italic, navy; and, under KAYIT OL's end, three white snowflakes on their own glows. This lays those
layers out again, in the design's order and coordinates, as one SVG per button cropped to the frame of
everything in it. The lettering is outlined from the Hecate glyphs the export embeds (browsers don't
render SVG fonts), and the masks become fill gradients with the same stops.

    python3 -I frontend/scripts/outline-buttons.py "design/publicpagedesigns/Ana Sayfa.svg" \
        design/publicpagedesigns/images frontend/src/assets/lettering

writes frontend/src/assets/lettering/kayit-ol.svg and staff-kayit.svg. The capsules' box inside each
frame (where the button itself sits) is in a comment at the top of the file, and LandingPage.css places
the image around the button by it.

The export has neither a space glyph nor the font's kerning: SPACE and KERN are Hecate Display Italic's
own (the self-hosted font, measured in a browser), as the designers' layout applies them; the lettering's
shadow layer lines up with the glyphs only with them.
"""

import base64
import os
import re
import sys
import xml.etree.ElementTree as ET

FONT = "Hecate Display Italic"
SPACE = 250
KERN = {"KA": -21, "AY": -120, "OL": -20, "ta": -21, "af": -188, "ff": -198, "ay": -89}
FROST, WHITE, INK = "#c7fff9", "#ffffff", "#062538"
NS = "{http://www.w3.org/2000/svg}"

# The layers in the design's order. A capsule is (x, y, width, height, the mask's stops from its left end
# as (offset, opacity), with "rtl" when the design's mask runs from the right end); an image is the placed
# PNG and its frame; a flake is the start of its path's d (white strokes, kept as drawn).
BUTTONS = {
    "kayit-ol": {
        "button": "KAYIT OL",
        "layers": [
            ("image", "ImgID12", 1139.353, 291.435, 355.922, 73.581),
            ("capsule", 1147.843, 299.925, 338.942, 56.601, [(0, 0.396078), (0.321569, 0.65098), (1, 0.905882)]),
            ("capsule", 1147.844, 294.634, 338.942, 56.601, [(0, 0.396078), (0.321569, 0.454902), (1, 0.513725)]),
            ("image", "ImgID13", 1210.567, 295.627, 215.281, 61.013),
            ("text", 52.963, 1220.356, 344.671, "KAYIT OL"),
            ("image", "ImgID14", 1434.784, 333.96, 46.53, 45.133),
            ("flake", "M1445.319 356.526"),
            ("image", "ImgID15", 1397.949, 334.347, 45.732, 44.359),
            ("flake", "M1408.32 356.526"),
            ("image", "ImgID16", 1371.086, 344.227, 25.361, 24.599),
            ("flake", "M1377.254 356.526"),
        ],
    },
    "staff-kayit": {
        "button": "Staff Kayıt",
        "layers": [
            ("capsule", 1507.883, 302.304, 184.247, 35.402, [(0, 0.396078), (0.321569, 0.65098), (1, 0.905882)]),
            ("image", "ImgID18", 1493.728, 284.667, 212.557, 63.724),
            ("capsule", 1507.803, 298.828, 184.328, 35.402, [(0, 0.345098), (0.290196, 0.486275), (1, 0.623529)], "rtl"),
            ("image", "ImgID19", 1525.402, 295.627, 148.458, 48.755),
            ("text", 28.062, 1535.098, 326.992, "Staff Kayıt"),
        ],
    },
}


def num(v: float) -> str:
    return f"{v:.3f}".rstrip("0").rstrip(".")


def main(design: str, images: str, out_dir: str) -> None:
    root = ET.parse(design).getroot()
    glyphs = {}
    for font in root.iter(NS + "font"):
        if font.find(f"{NS}font-face/{NS}font-face-src/{NS}font-face-name").get("name") == FONT:
            default = font.get("horiz-adv-x")
            glyphs = {g.get("unicode"): (float(g.get("horiz-adv-x", default)), g.get("d", "")) for g in font.findall(NS + "glyph")}
    flakes = [p.get("d") for p in root.iter(NS + "path") if p.get("class") == "fil1 str2"]
    prefix = os.path.basename(design).removesuffix(".svg")

    for name, spec in BUTTONS.items():
        defs, parts, boxes, capsules = [], [], [], []
        for layer in spec["layers"]:
            kind = layer[0]
            if kind == "image":
                _, img, x, y, w, h = layer
                data = base64.b64encode(open(os.path.join(images, f"{prefix}_{img}.png"), "rb").read()).decode()
                parts.append(f'<image x="{num(x)}" y="{num(y)}" width="{num(w)}" height="{num(h)}" href="data:image/png;base64,{data}"/>')
                boxes.append((x, y, w, h))
            elif kind == "capsule":
                x, y, w, h, stops = layer[1:6]
                rtl = len(layer) > 6
                gid = f"m{len(defs)}"
                x1, x2 = ("1", "0") if rtl else ("0", "1")
                stop_tags = "".join(f'<stop offset="{num(o)}" stop-color="{FROST}" stop-opacity="{num(a)}"/>' for o, a in stops)
                defs.append(f'<linearGradient id="{gid}" x1="{x1}" y1="0" x2="{x2}" y2="0">{stop_tags}</linearGradient>')
                parts.append(f'<rect x="{num(x)}" y="{num(y)}" width="{num(w)}" height="{num(h)}" rx="{num(h / 2)}" fill="url(#{gid})"/>')
                boxes.append((x, y, w, h))
                capsules.append((x, y, w, h))
            elif kind == "text":
                _, size, x, y, text = layer
                scale = size / 1000  # SVG fonts default to 1000 units per em
                pen, paths = x, []
                for i, ch in enumerate(text):
                    advance, d = (SPACE, "") if ch == " " else glyphs[ch]
                    if d:
                        d = re.sub(r"\s+", " ", d).strip()
                        paths.append(f'<path transform="matrix({num(scale)} 0 0 {num(-scale)} {num(pen)} {num(y)})" d="{d}"/>')
                    pen += (advance + KERN.get(text[i : i + 2], 0)) * scale
                parts.append(f'<g fill="{INK}">{"".join(paths)}</g>')
            elif kind == "flake":
                d = next(d for d in flakes if d.startswith(layer[1]))
                parts.append(
                    f'<path fill="none" stroke="{WHITE}" stroke-width="1.875" stroke-linecap="round" stroke-linejoin="round" d="{d}"/>'
                )

        x0 = min(b[0] for b in boxes)
        y0 = min(b[1] for b in boxes)
        x1 = max(b[0] + b[2] for b in boxes)
        y1 = max(b[1] + b[3] for b in boxes)
        cx0 = min(c[0] for c in capsules)
        cy0 = min(c[1] for c in capsules)
        cx1 = max(c[0] + c[2] for c in capsules)
        cy1 = max(c[1] + c[3] for c in capsules)
        svg = (
            f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{num(x0)} {num(y0)} {num(x1 - x0)} {num(y1 - y0)}">'
            f"<!-- Generated by frontend/scripts/outline-buttons.py from design/publicpagedesigns/Ana Sayfa.svg; "
            f'regenerate rather than edit. The "{spec["button"]}" button; its capsules\' box in this frame: '
            f"x {num(cx0 - x0)} y {num(cy0 - y0)} width {num(cx1 - cx0)} height {num(cy1 - cy0)} "
            f"of {num(x1 - x0)} × {num(y1 - y0)}. -->"
            f"<defs>{''.join(defs)}</defs>" + "".join(parts) + "</svg>\n"
        )
        open(os.path.join(out_dir, f"{name}.svg"), "w").write(svg)
        print(name, "frame", num(x1 - x0), num(y1 - y0), "capsules at", num(cx0 - x0), num(cy0 - y0), num(cx1 - cx0), num(cy1 - cy0))


if __name__ == "__main__":
    main(*sys.argv[1:4])
