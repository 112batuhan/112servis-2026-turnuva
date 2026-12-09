# Fonts

Declared in `src/styles/fonts.css`, used through the `--font-*` tokens in `src/styles/tokens.css`.

| Files                    | Face                                                       | Source                      |
| ------------------------ | ---------------------------------------------------------- | --------------------------- |
| `hecate-display-*.woff2` | Hecate Display Regular and Italic (Roomspace Creative Lab) | `design/Hecate Display.zip` |

The text face is Arial, which isn't shipped: `fonts.css` takes the visitor's installed copy with
`local()` (Liberation Sans or Arimo, its free metric-compatible clones, where Arial isn't
installed), so no font licence is needed for it.

How they were made (`design/fonts/build.sh`, rerun it to rebuild them):

- Hecate Display has no Ğ ğ İ Ş ş. `design/fonts/patch_hecate.py` builds them from the font's own G, g, I, S, s
  and its spacing breve, dot accent and cedilla, lifted and centred the way the font sets its own Â/â and
  Ç/ç (the italic is un-slanted to centre, then re-slanted), and gives them their base letter's kerning.
  Each new glyph's advance is written to both `hmtx` (what FreeType on Linux and Android reads) and its
  CFF charstring, relative to `nominalWidthX` (what DirectWrite on Windows reads); the script checks
  the two agree.
- Both faces are subset to Latin-1, Latin Extended-A, general punctuation and √ with all their
  OpenType features and name records kept, and saved as WOFF2.

To rebuild on Windows, run `build.sh` from Git Bash with `PY` set to a Python that has `fonttools`
and `brotli`. If the checkout has CRLF line endings, run an LF copy of it (`tr -d '\r'`).

A face downloads only when a page renders text in it.
