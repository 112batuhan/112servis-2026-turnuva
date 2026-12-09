---
version: 1
slug: "frontend-src"
primary_target: "frontend/src"
related_targets: []
---

# Surface brief: whole site (frontend/src)

Scope: every public page and the player pages get the designers' new layouts (`design/publicpagedesigns/*.svg`, 2026-12-09); `/admin/*` and the referee page keep their layouts but take the same skin (palette, backdrop, nav, fonts). Mode: Operate for the working pages (team, qualifiers, matches, mappool, stats, pick'em, admin, referee); the landing page is the one Persuade-leaning surface.

Audience and job: Turkish osu! players, spectators and staff (see PRODUCT.md). Find your match, time, pool or task without asking an organizer.

Constraint from the owner (2026-12-09): the designers drew every public page (18 CorelDRAW SVG mockups at 1920×1440). They replace the "fikstür sheet" world. The owner wants the SVGs' own vector assets used in the site (icons, ornaments, trophy), not PNG renders. Stage dates become data (start/end per stage plus registration and screening windows) so the landing calendar and the nav's phase strip read them. The title wordmark and the KAYIT OL / Staff Kayıt lettering use fonts the project lacks; the owner will export them outlined, and placeholders hold their place until then. Social links (osu!, Discord, Twitch) come from `VITE_*` variables and hide while unset.

## Direction contract

THESIS: A winter night lit by the trophy: the tournament as a glassy, frost-cyan control strip over a dark snowfall, where every fact is a pill and every section opens on a long frost rule that ends in a snowflake. Refuses boxed dashboard cards and grey label rows.

OWN-WORLD: Navy-black grain ground with the designers' light beams (violet top-left, teal top-right), a halo behind the centred trophy and blurred snowflakes, fixed behind the content. Frost cyan #C7FFF9 ink for titles and 3.75px rounded rules; italic Hecate Display titles; bold Arial for everything else. Glossy rounded pills carry state: green #6FB51F current/won/W codes, grey #B5B8B8 inactive, blue #0095FF MP and primary, magenta #EA00FF the osu! login and room ids, red #FF0037 decline/bell/logout. Team sides mint #C7FFCE and lilac #F3C7FF. Rows are deep navy #081B2B/#062538 capsules; map and team banners sit in rounded capsules with avatars in pill frames.

STORY: A visitor sees the phase strip and the live/next match in the nav, reads the calendar, and reaches matches, pool, teams or stats in one click; a player finds their team, invites and reschedules on Takımım.

FIRST VIEWPORT: Landing: nav split around the trophy (links left, İstatistik/Pick'em/Ekip right, login pill far right), the phase strip under the left rule and the match ticker under the right; the wordmark centred; the intro line beside the KAYIT OL pill, Staff Kayıt and the three social marks; then "Takvim" with three month calendars coloured by phase, then "Sıradaki Maçlar" and "Son Sonuçlar" as navy match capsules.

FORM: Brief-pinned (the designers' mockups, code-led; no concept-seed roll). Signature: the section head (italic Hecate title · long frost rule · snowflake) and the match capsule (code pill, date/time, teams around the crossed-blades score, hakem/yayıncı, MP, room id, live dot), reused on landing, Maçlar, Takımım and the nav ticker.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
