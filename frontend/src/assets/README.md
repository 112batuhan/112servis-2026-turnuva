# Assets

## From the designers' page designs (2026-12-09)

The public pages are built from the designers' page mockups, `design/publicpagedesigns/*.svg` (CorelDRAW
exports, 1920×1440, whose placed PNGs are in `design/publicpagedesigns/images/`, one copy of each). These files are theirs,
copied out rather than redrawn; when they send new versions, replace the files and keep the names.

| File                                                                        | What it is                                                          | Where it came from                                                                                                                                                                                                                      |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `backdrop/grain.webp`                                                       | The page's grain ground                                             | `Ana Sayfa_ImgID1.png` (every page has its own copy; the same noise), WebP q70                                                                                                                                                          |
| `backdrop/halo.webp`                                                        | The light behind the top bar's trophy                               | `Ana Sayfa_ImgID2.png`, WebP q82                                                                                                                                                                                                        |
| `backdrop/beam-mist.webp`, `beam-teal.webp`, `beam-violet.webp`             | The three light beams from the top                                  | `Ana Sayfa_ImgID3.png`, `ImgID4`, `ImgID5`, WebP q82                                                                                                                                                                                    |
| `backdrop/flake-tl.webp`, `flake-tr.webp`, `flake-bl.webp`, `flake-br.webp` | The four blurred snowflakes in view                                 | `Ana Sayfa_ImgID8.png`, `ImgID10`, `ImgID7`, `ImgID6`, WebP q82 (`ImgID9` and `ImgID11` sit outside the designs' frame and aren't used)                                                                                                 |
| `glow/pill-lg.png`, `glow/pill-md.png`                                      | The soft glows under "KAYIT OL" and "Staff Kayıt"                   | `Ana Sayfa_ImgID12.png`, `ImgID18.png`, as they are                                                                                                                                                                                     |
| `glow/row.png`                                                              | The shadow under a match capsule                                    | `Ana Sayfa_ImgID20.png`, as it is                                                                                                                                                                                                       |
| `glow/cover.png`                                                            | The shadow under a map's cover                                      | `Mappool_ImgID18.png`, as it is                                                                                                                                                                                                         |
| `ornament.svg`, `sparkle.svg`                                               | The snowflake at a rule's end, the list sparkle (CSS masks)         | Their vector paths in the SVGs, fitted to a 24 box; the same glyphs are in `ICONS` (`components/Icon.tsx`) with the designers' trophy, crossed blades, bell, door, BPM and length marks, whistle, headset and the osu! and Twitch marks |
| `lettering/wordmark.svg`, `kayit-ol.svg`, `staff-kayit.svg`                 | **Placeholders**: the title wordmark and the two buttons' lettering | Set in system fonts until the designers' outlined exports (text converted to curves) replace them, same names                                                                                                                           |

The other PNGs in the designs' folders are placeholder content (avatar animation frames, map covers,
team banners), which real data replaces, or text shadows of the lettering above.

## From the designers' first banner

`mark.png` (the trophy for the favicon and the overlay) and `gear-br.svg` (the overlay's linework) are what's left from the designers' first banner, `design/bannertest.png` (1346×755, a test
version: "112'nin Son Kış Turnuvası"). When the final banner arrives, re-export these from it the
same way and keep the file names.

| File          | What it is                                                                                                | How it was made                                                                                                                                |
| ------------- | --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `mark.png`    | The tilted trophy (the banner's cup, drawn crisply by the designers), used as a CSS mask by `.brand-mark` | Cut from `design/trophy.png` (white on purple, 500×500): its green channel levelled (20%–96%) into an alpha matte over white, trimmed; 263×278 |
| `gear-br.svg` | Gear linework, a mask on the broadcast overlay (`pages/overlay/Overlay.css`)                              | Drawn in code after the banner's corner cogs (not traced): stroke-only gears and rings                                                         |

`public/favicon.png` (64px) and `public/apple-touch-icon.png` (180px) are `mark.png` in the frost ink
on the slate ground (50px tall on a 64px rounded square with a 12px radius; 128px tall on a full 180px
square). The tilt puts the trophy's weight up and to the left of its bounding box, so it isn't
centred by that box: the point 70% of the way from the box's centre to the matte's centroid
(119.5, 127.8 in `mark.png`'s pixels) sits at the middle of the icon. The full centroid crowds
the right handle against the edge.
