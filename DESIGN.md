---
name: 112servis 2026
description: 112'nin Son Kış Turnuvası. A winter night lit by the trophy, where every fact is a pill.
colors:
  bg: "#181f24"
  surface-sunken: "#06131d"
  surface: "#081b2b"
  surface-raised: "#062538"
  hover: "rgba(199, 255, 249, 0.07)"
  border: "rgba(199, 255, 249, 0.14)"
  border-strong: "rgba(199, 255, 249, 0.3)"
  text: "#ffffff"
  text-muted: "#b5c4c9"
  text-subtle: "#8fa3ab"
  frost: "#c7fff9"
  frost-soft: "rgba(199, 255, 249, 0.12)"
  primary: "#0095ff"
  primary-hover: "#33aaff"
  current: "#6fb51f"
  current-hover: "#82c932"
  osu: "#ea00ff"
  live: "#ff0037"
  live-ink: "#ff4d6d"
  pill: "#858d90"
  referee: "#ff4c00"
  streamer: "#6a0087"
  map-custom: "#c7ffce"
  map-original: "#ffdb38"
  mod-off: "#d6dbe0"
  discord: "#5865f2"
  success: "#8fd14f"
  warning: "#ffdb38"
  danger: "#ff4d6d"
  danger-fill: "#ff0037"
  info: "#aab2ff"
  team-blue: "#c7ffce"
  team-red: "#f3c7ff"
  osu-blue: "#62acff"
  osu-red: "#f06c74"
  code-losers: "#e0244b"
  state-due: "#ff7575"
  admin-surface: "#121a33"
  admin-border: "#3b4470"
  phase-1: "#f3c7ff"
  phase-2: "#c7fff9"
  phase-3: "#c7ffce"
  phase-4: "#6fb51f"
  phase-5: "#0095ff"
  phase-6: "#ffdb38"
  phase-7: "#ff4c00"
  phase-8: "#ff0037"
  phase-9: "#ea00ff"
  phase-10: "#8f9ff7"
  on-phase: "#0c1e2b"
typography:
  display:
    fontFamily: "Hecate Display, Didot, Georgia, serif"
    fontSize: "clamp(34px, 3vw, 44px)"
    fontWeight: 400
    lineHeight: 1
  headline:
    fontFamily: "Arial Name, Arial, sans-serif"
    fontSize: "24px"
    fontWeight: 700
    lineHeight: 1.1
  title:
    fontFamily: "Arial Name, Arial, sans-serif"
    fontSize: "18px"
    fontWeight: 700
    lineHeight: 1.15
  body:
    fontFamily: "Arial UI, Arial, sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Arial UI, Arial, sans-serif"
    fontSize: "14px"
    fontWeight: 700
    lineHeight: 1
  figure:
    fontFamily: "Arial Narrow UI, Arial UI, Arial, sans-serif"
    fontSize: "14px"
    fontWeight: 700
    fontFeature: "tnum"
  code:
    fontFamily: "ui-monospace, SF Mono, Cascadia Mono, Menlo, Consolas, monospace"
    fontSize: "13px"
rounded:
  sm: "6px"
  md: "8px"
  lg: "12px"
  xl: "28px"
  full: "999px"
spacing:
  "1": "4px"
  "2": "8px"
  "3": "12px"
  "4": "16px"
  "5": "24px"
  "6": "32px"
  "7": "48px"
components:
  pill:
    backgroundColor: "{colors.pill}"
    textColor: "{colors.text}"
    typography: "{typography.label}"
    rounded: "{rounded.full}"
    height: "24px"
    padding: "0 10px"
  pill-sm:
    height: "20px"
    padding: "0 8px"
  pill-lg:
    height: "32px"
    padding: "0 16px"
  pill-current:
    backgroundColor: "{colors.current}"
    textColor: "{colors.text}"
    rounded: "{rounded.full}"
  pill-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.text}"
    rounded: "{rounded.full}"
  pill-osu:
    backgroundColor: "{colors.osu}"
    textColor: "{colors.text}"
    rounded: "{rounded.full}"
  pill-danger:
    backgroundColor: "{colors.danger-fill}"
    textColor: "{colors.text}"
    rounded: "{rounded.full}"
  pill-navy:
    backgroundColor: "{colors.surface-raised}"
    textColor: "{colors.text}"
    rounded: "{rounded.full}"
  pill-frost:
    backgroundColor: "{colors.frost}"
    textColor: "{colors.surface}"
    rounded: "{rounded.full}"
  pill-code-winners:
    backgroundColor: "{colors.current}"
    textColor: "{colors.text}"
    typography: "{typography.figure}"
    rounded: "{rounded.full}"
  pill-code-losers:
    backgroundColor: "{colors.code-losers}"
    textColor: "{colors.text}"
    typography: "{typography.figure}"
    rounded: "{rounded.full}"
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.text}"
    rounded: "{rounded.md}"
    height: "36px"
    padding: "0 16px"
  button-primary-hover:
    backgroundColor: "{colors.primary-hover}"
  button-secondary:
    backgroundColor: "transparent"
    textColor: "{colors.text-muted}"
    rounded: "{rounded.md}"
    height: "36px"
    padding: "0 16px"
  input:
    backgroundColor: "{colors.surface-sunken}"
    textColor: "{colors.text}"
    rounded: "{rounded.md}"
    height: "36px"
    padding: "0 12px"
  fixture-row:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.full}"
    height: "34px"
    padding: "4px 6px 4px 4px"
  panel:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.xl}"
    padding: "24px"
  topbar-link:
    textColor: "{colors.text}"
    rounded: "{rounded.full}"
    height: "34px"
  admin-bar:
    backgroundColor: "{colors.admin-surface}"
    textColor: "{colors.text}"
---

# Design System: 112servis 2026

## Overview

**Creative North Star: "The Trophy's Winter Night"**

The tournament is a glassy, frost-cyan control strip laid over a dark snowfall. Behind every page hangs the designers' own night (a navy-black grain, a violet beam from the top left, a teal one from the top right, a mist beam, a navy fall-off and four blurred snowflakes that sway, sink and turn on their own slow periods, the near ones further than the far), fixed and decorative. The trophy sits at the top centre on its halo; the bar splits around it. Everything in front of the night is either frost ink (titles and their long rules) or a capsule: a flat pill that carries a fact, or a deep-navy row that carries a match, a map, a lobby or a team.

State is colour on a pill, never a grey label row. Green is what is happening now, grey is what isn't, blue is the one primary action, magenta leads into osu!, red is live, decline and news. Sections open the same way everywhere: an italic Hecate title in frost, a dot, a long rounded frost rule, a dot and a snowflake. The public pages follow the designers' page mockups; the admin and referee pages keep their own dense layouts but wear the same skin through the shared tokens, so a staff page is a panel on the same night rather than a separate product. The overlay pages (pages/overlay) are a separate broadcast world and outside this system.

The site is Turkish. The wordmark (assets/lettering/wordmark.svg) is the designs' own lettering, outlined from their landing page with its soft white glow: Emojin for the frost hand-drawn 112 and SON, Helvetica Neue LT Pro for the rest, overlapping exactly as drawn, on purpose. The landing's "KAYIT OL" and "Staff Kayıt" buttons are the designs' own too, drawn whole (assets/lettering/kayit-ol.svg and staff-kayit.svg): two frost capsules offset by a few pixels so the lower one shows as a lip, each fading by its own mask, the designers' glow, the Hecate italic lettering in raised-navy ink over its soft shadow and, under KAYIT OL's end, three white snowflakes. Treat all of them as artwork, not type to imitate; the button is only their capsules' box, the glow and flakes overhang it.

**Key Characteristics:**
- A fixed winter-night backdrop built from the designers' layers at their 1920×1440 coordinates.
- Frost-cyan italic Hecate titles on long round-ended rules that end in a snowflake.
- Flat, see-through rounded pills, the colour itself fading toward its right end, for every state, code, id, tab and action.
- Deep-navy capsule rows with the designers' soft glow shadows, columns aligned row to row.
- Bold Arial for everything that is not a title; Arial Narrow tabular figures for numbers.

## Colors

A night palette: navy grounds, one frost ink for structure, and saturated pill colours that each mean one thing.

### Primary
- **Main-Button Blue** (primary): the designs' main buttons ("Davet et"), the MP pill, input focus, the caret. One per view.
- **Now Green** (current): the pill of what is happening now: the stage being played, the open tab, a won map, a lobby's letter, a winners-bracket code.
- **osu! Magenta** (osu): everything that leads into osu!: the "osu! ile giriş yap" login pill and a room's id.

### Secondary
- **Live Red** (live): the red dot and the "Canlı" pill of a match being played now, with its glow. As words on the dark ground it steps up to **Live Ink** (live-ink) so it reads.
- **Decline Red** (danger-fill): decline and leave pills, the bell with news, the sign-out arrow. **Danger** (danger) is its lighter text form for alerts and outlined danger buttons.
- **Losers Red** (code-losers): a losers-bracket match code pill (L7).
- **Whistle Orange** (referee) and **Headset Violet** (streamer): the small role badges over a match's referee and streamer names.

### Tertiary
- **Mint Side** (team-blue) and **Lilac Side** (team-red): the two sides of every head-to-head on the public site, team 1 green and team 2 purple. The token names keep osu!'s sides; the referee page re-binds them to **osu! Blue** (osu-blue) and **osu! Red** (osu-red) through `.osu-team-colors`, so a referee never has to translate.
- **Phase Ten** (phase-1 to phase-10): the tournament's phases in play order on the landing calendar (registration, screening, qualifier, then each bracket stage), set under navy **On-Phase** ink: the designs' own fills (#f3c7ff, #c7fff9, #c7ffce, #6fb51f, #0095ff, #ffdb38, #ff4c00, #ff0037, #ea00ff, #8f9ff7), the same on the days' bands and on the pills under each month; both fade them so the ground shows through. They are the defaults: hosts can give any phase its own colour in the schedule editor, which the bands and pills then take instead.

### Neutral
- **Lacivert Night** (bg): the ground under the backdrop, the grain's mean.
- **Deep Navy Capsule** (surface): every row's and panel's capsule, the month names' tabs, the frost pill's ink.
- **Raised Navy** (surface-raised): a navy pill, a raised control, an image's empty frame.
- **Sunken Navy** (surface-sunken): inputs and selects.
- **Frost** (frost): titles, section rules, the snowflake ornament, focus rings, text selection, the highlighted row's ring. Never a fill for actions; the frost pill is a fact, not a button.
- **Frost Hairlines** (hover, border, border-strong): frost at 7%, 14% and 30% for hover washes, hairlines and outlines.
- **White / Muted / Subtle ink** (text, text-muted, text-subtle): names and figures in white, sentences and secondary facts muted, empty slots and placeholders subtle.
- **Inactive Grey** (pill): an upcoming stage, a closed tab, a done lobby; the designs' grey a step darker so white text holds.
- **Admin Indigo** (admin-surface, admin-border): the admin top bar's tint, so staff always know which side of the site they are on.

### Named Rules
**The Pill Means It Rule.** Every pill colour is a role, not a decoration: green is now, grey is not, blue is the one primary action, magenta leads into osu!, red is live, decline or news. A pill takes its colour from `--pill` (a role token); `.pill` itself leaves `--pill` and `--pill-ink` unset so whichever rule sets them wins regardless of stylesheet order.

**The Frost Is Ink Rule.** Frost draws structure (titles, rules, ornaments, focus) and is never the fill of an action.

**The Two Sides Rule.** Team 1 is always the team-blue token and team 2 the team-red token. Write components against the role tokens, never the raw mint, lilac, or osu! colours, so the referee page's re-binding reaches them.

## Typography

**Display Font:** Hecate Display, self-hosted, one weight (with Didot, Georgia)
**Body Font:** Arial, taken from the visitor's system via `local()` as "Arial UI" (Liberation Sans or Arimo where Arial is absent)
**Name Font:** "Arial Name", Arial Bold at every weight, so a name can never fall back to Regular
**Figure Font:** "Arial Narrow UI", Arial Narrow with tabular digits (falls back to normal width)

**Character:** A romantic, high-contrast italic for titles against a plain, bold, sport-programme Arial for everything else. All faces carry ascent and descent overrides so capitals sit centred in pills and fields instead of riding high.

### Hierarchy
- **Display** (Hecate italic 400, clamp(34px, 3vw, 44px), 1, frost): every page title (h1) and section title, always at the start of a frost rule. Sub-sections use clamp(22px, 1.6vw, 28px) on a thinner rule.
- **Headline** (Arial Name 700, 24px, 1.1): panel heads (h2) such as "Mappool", "Oda sohbeti", "Skor".
- **Title** (Arial Name 700, 18px, 1.15): card heads (h3); team, player, map and stage names in rows at 14 to 22px.
- **Body** (Arial UI 400, 16px, 1.5): sentences, map details, help text. Rows and controls set 13 to 14px.
- **Label** (Arial UI 700, 14px, 1): pills, top-bar links (clamp(16px, 1.05vw, 19.5px) there), button text at 600.
- **Figure** (Arial Narrow UI 700, tabular): scores, times, countdowns, codes, values, counts and room ids (`.num`, `.pill-code`).
- **Code** (system monospace, 13px): only the referee page's !mp lines meant to be pasted.

### Named Rules
**The Italic Is a Title Rule.** Hecate italic sets titles and nothing else; its regular sets only the calendar's day figures. Every other head is a name in bold Arial.

**The Names Are Bold Rule.** Team, player, map and stage names use the name face; they are bold whatever weight a rule asks for.

**The Figures Line Up Rule.** Anything compared or watched change is in the narrow figure face with tabular digits.

## Layout

Pages sit in a centred column up to 1840px wide, with 48px top and bottom padding and a fluid side gutter of clamp(16px, 2.2vw, 44px); admin narrow pages cap at 960px. Spacing uses a dense 4px-based scale (4, 8, 12, 16, 24, 32, 48). Sections are separated by their section heads, not by boxes: a page header or SectionHead takes 24px below it, a sub-section 16px.

The public top bar is a three-column grid: links on the left with the phase strip beneath, the trophy (84px) on its halo in the middle (396px at 1920px, 20.625vw below that; the halves start where it fades out; on hover or focus the trophy tilts and the halo brightens and blooms in the frost glow), İstatistik/Pick'em/Ekip and the account on the right with the match ticker beneath; no rules under the links. Under 1180px the trophy moves to the top left with the right half beside it and the left half below both. The admin bar is a single tinted strip with the brand, links, "Siteye dön", the bell and the account.

Capsule lists are size containers: a match row rearranges by its own width (staff columns drop under 1080px, the row breaks to three lines under 640px and its pill radius relaxes to 28px). Map capsules keep fixed columns so a category's maps align. Touch screens raise control heights to 44px (40px small) and icon buttons to 44px.

## Elevation & Depth

Depth is atmospheric, not structural. The backdrop gives the scene its depth; in front of it, capsules float on the designers' soft, wide, dark glows (raster glow images under rows and covers, or long low-opacity blurs) and pills stay flat: no sheen and no drop shadow, only the designs' see-through fade of their colour toward the right end. There are no hard edges of shadow and no layered card stacks.

### Shadow Vocabulary
- **The mask** (`--mask-strong` 90%, `--mask-mid` 63% at `--mask-mid-at` 71%, `--mask-weak` 35%, in tokens.css): the designs' one fade, from where a thing starts to where it ends. It is the single setting every fade below follows; change it there, never per component.
- **See-through pill** (`background: var(--clear)`, no box-shadow): the colour itself (`--pill`) at the mask's opacities (0.9 → 0.63 at 71% → 0.35) along `--clear-dir` (100deg, left to right with the designs' slight tilt), nothing under it, so the night or a cover shows through, as every pill in the page designs is drawn (owner, 2026-12-11: one fill for every pill on the site). `--clear` is declared on every element (controls.css), so whatever sets `--pill` and lays `var(--clear)` gets its own colour: `.pill` itself, the active top-bar and admin links, the red bell, the code pills, the stats headers, the referee and streamer badges, the calendar's stage pills (which alternate `--clear-dir` to 280deg, as the designs do). White ink on a soft dark text shadow (`--clear-ink-shadow`) so it holds over a light colour or a cover.
- **See-through mask** (the calendar): the colour itself at the mask's opacities, so the card or the grid lines show through: the month and weekday tabs, and the day bands (the stage pills under each month are the see-through pill above). One rule in PhaseCalendar.css; each part sets only `--tint`, `--tint-dir` and `--tint-ground`.
- **Panel fill** (`--panel-fill`): raised navy at 88% fading down to the capsule navy at 70%, the match page's pool, chat and map clock panels.
- **Capsule glow** (assets/glow/row.png under a match row, at full strength and the design's own 5px overhang; cover.png under a map cover, about 85% opacity).
- **The map pool's pills** (categories, slot labels, mod pills, star pills, origin tags) are the same see-through pill. The category pills, the slot labels, the star pills and the CUSTOM tag also sit on the designer's soft pill shadow (assets/glow/map-mod.png and map-tag.png, about 9 px round them), ORIGINAL on its own yellow glow. Each part that has a raster shadow in the design lays it on `::before` and its fill (`var(--clear)`) on `::after`, so the shadow never darkens its own pill.
- **Capsule lift** (`box-shadow: 0 8px 20px rgba(0,0,0,0.3)` to `0 12px 28px rgba(0,0,0,0.35)`): map titles, lobby bodies.
- **Card** (`box-shadow: 0 12px 32px rgba(0,0,0,0.35)`): centred single cards.
- **Popover** (`box-shadow: 0 12px 32px rgba(0,0,0,0.55)`): menus and popovers.
- **Live glow** (`box-shadow: 0 0 8px rgba(255,0,55,0.75)`): the breathing live dot.
- **Frost glow** (`box-shadow: 0 0 10px rgba(199,255,249,0.5)`): lit things such as the current stage.

### Named Rules
**The Glass Not Paper Rule.** Raised things are frost glass, flat fading pills or navy capsules floating on soft glows. Depth never comes from offset, hard-edged shadows.

## Shapes

Round everywhere a thing is a fact: pills, rows, map covers and avatars are full capsules (999px), avatar and cover frames included. Panels and big columns take a generous 28px radius, calendar month cards 26px, classic buttons and inputs a modest 8px (6px and 12px for small and medium cards). Rules are round-ended: the section rule is 3.75px frost with a 2px-radius dot at each end, ending in the snowflake ornament (assets/ornament.svg, 46px, 34px on phones); the sub-section rule is half as thick with the ornament leading. On the rules (Kurallar.svg) the designers' eight-armed flake (assets/flake.svg) leads each section head and marks the section being read in the contents, and their small four-armed flake (assets/flake-bullet.svg) leads every rule, numbered list or not; each section's text is indented so those flakes line up under its title's first letter (flush on phones), and runs on to where the page's rule ends. A capsule that continues from a pill (a map's title running out from under its cover, a lobby's body from its letter) is rounded only at its far end.

## Components

### Buttons
- **Shape:** gently rounded rectangles (8px), 36px tall (30px small, 48px large).
- **Primary:** Main-Button Blue with white text, 0 16px; lighter blue on hover; disabled drops to a raised-navy fill with subtle text.
- **Secondary:** transparent with a 30% frost outline and muted text, brightening to white on hover or when pressed.
- **Danger:** transparent with a red outline, red text, red wash on hover. Discord's own blue for linking Discord.
- **Icon buttons:** 32px squares (44px on touch), always through `<IconButton label="…">`; outlined, round, danger and active variants. Icons are 24px Lucide-style strokes with the designers' glyphs (vs, sparkles, the flake ornament) at the end of ICONS.
- **Public-page actions are pills:** on the public pages the call to action is a pill (login, "Davet et", MP), not a rectangle button.

### Pills (signature)
The flat capsule that carries state everywhere: 24px tall (20px small, 32px large), bold 14px white text on a soft dark text shadow, the role colour itself fading toward its right end so the ground shows through, no drop shadow, brightening 12% on hover and pressing down 1px. Variants: current (green), primary (blue), osu (magenta), danger (red), navy (raised navy with a hairline), frost (frost) and glass (frost mixed into grey, for the active link and selected tab). Match codes are pills in the figure face: winners green, losers red.

### Section Head (signature)
The italic frost title, a lead slot for counts and switches, the dot-rule-dot frost rule and the snowflake ornament, with a "below" row for stage pills and an "under the rule" slot tucked just under the line's start (the mappool's "Bo9": "Bo" white, the count frost). Pages that pick a stage (Mappool, İstatistik, Pick'em) are titled by the page, not the stage, with the stage pills in the lead slot between the title and the rule, as Stat.svg and Pickem.svg set them; Maçlar does the same after its view switch ("Maçlar ‹ Liste › Round of 32 …"), and takes the narrow layout below 1024px so the rule keeps its length. The view switch (`ViewCycler`, on Maçlar and Kayıtlı Takımlar) steps on from its pill as well as its chevrons, round from the last view to the first. `.page-header` is the same title rule for pages that need nothing more. Narrow screens drop the lead under the title and keep the rule.

### Match Capsule (signature)
The deep-navy row that names a match: code pill, date and time, team 1 right-aligned and team 2 left around the score (crossed-blades vs glyph, red while live; each half of the score has a fixed slot beside it, empty before the match is played, so the teams sit in the same place on every row), referee and streamer names on the row's text line with their coloured role badges (the designs' whistle and headset glyphs, 1:1) centred over them and lifted onto the capsule's top edge, the stage, then the MP pill and the magenta room id, each in a fixed column so rows line up. Its fill is raised navy fading in from the left (0.35 at its start to 0.9 at its end, the pill mask read the other way: the same fill as the lobby body) over the row glow. The code pill hangs centred on its start and, while it's played, the live pill (a white dot on its soft shadow) centred on its end, half outside the capsule, each on the designers' pill shadow (assets/glow/pill.png); the row steps in by half a pill so they stay inside the list's box, and keeps the live pill's room at its end whether live or not. Broken to three lines on a narrow list, both pills come back inside. The viewer's own team is underlined in its side's colour; a loser dims to 60%; an undecided (potential) match is a dashed outline with no fill. Reused on the landing, Maçlar, Takımım and the nav ticker.

### Bracket Card
Maçlar2.svg's bracket match on the board (`BracketMatchCard`), in its 240×80 cell (12×4 board units; rows of the planned bracket sit cell to cell, 4 apart): the designers' 200×64 capsule, raised navy fading in from the left on a soft lift, with team 1 (mint) and team 2 (lilac) centred and stacked round the vs glyph (red while live). On its start, centred on the line the connectors come in on, the code pill (winners green, losers red) over the round pill (the stage's abbreviation, navy with a frost hairline, the full stage on hover). Each score is a see-through pill centred on its end beside its team, reaching the cell's edge (green for the winner, grey otherwise, none before play). The time is a navy pill on its bottom edge ("Daha kesinleşmedi" in italic while the pairing is undecided, a countdown with Geri sayım), and while the match is played the red "Canlı" pill with its breathing dot sits on its top edge; both are a pixel in from the edge so a card's time never meets the live pill of the card under it. Nothing else is on it. On the public board the whole card links to the match page (a card without both teams is selected instead); in the editor it selects. The frost connectors leave from the capsule's end between the score pills; a winner's line comes into the next card between its code and round pills, where two that meet join as drawn, and a loser's dashed line at its slot's side. Hover, the viewer's own match, selection, a picked stage's matches, keyboard focus and a blocked drop ring the capsule (hairline, green, frost, frost, frost, red), never the cell; while a stage is picked the board's other matches fade to 40%.

### Map Capsule
Mappool.svg's row at its own sizes: the cover (275×107) in a pill frame, fading in from the left as the designer's cover layer does (about 36% opaque at its left edge to full at its right, a CSS mask at `--mask-weak`) so the night shows through, with the slot label pill over its top edge and the star rating pill over its bottom edge (the sparkle half off its start); the title on a navy capsule starting 70px under the cover and running 470px past it (artist bold, title, difficulty), its navy gathering strength toward the end; then three lines 14px apart, each on its own navy backdrop over its own raster shadow from the design (assets/glow/map-*.png): the mod pill and CS/AR/OD in the category's colour on a bar filling downward, preview / id / download on a bar filling upward set in from both ends (the id on a mint pill strongest at its start, navy ink), and BPM, length and mapper as three separate pills; then the note, its "Not" label over its line. A freemod map's mod pill is an NM / HR switch: NM greys the switch's pill and the star pill (`--color-mod-off`, the design's second map) and shows the stats in white; HR lights them in the category's colour with the HR values. On the cover's left edge, centred on it, its origin tag: **CUSTOM** (mapped for the tournament, `--color-map-custom` #C7FFCE) or **ORIGINAL** (taken from the osu! catalogue as it is, `--color-map-original` #FFDB38, with its own yellow glow), see-through with white ink; the statistics' pool rows wear the same tag, smaller, on their covers (`MapOrigin` in `MapCapsule.tsx`). Map poolers set it with the Original / Custom switch on each map in the editor. The map list is a size container: under 1060px the details and note go under the title, under 560px everything stacks.

### Team Plate
Takımlar.svg's team at its own sizes, on a 421×131 frame scaled by `--plate` (1 in lists, 1.85 on the team page) and laid out in design pixels: the banner on a full 275×107 capsule over the cover glow (assets/glow/cover.png), fading in from the left like a map cover; the team value on a pill centred on its top edge and the team name (name face) on one centred on its bottom edge, both see-through mint (`--color-team-plate`) at the design's lighter mask for them (14% at the left to 56% at the right, so white ink holds), the value red when over the limit; each player centred on a side edge of the banner: the avatar in an 88×43 pill frame on the design's avatar glow (assets/glow/avatar.png), the name in regular Arial on a navy pill (146×24, its mask strong toward the outer bottom on the left and the outer top on the right) and the rank in figures under it. The qualifier place shares the value pill, past a thin white divider ("21.365 │ #7"): italic while its lobby is still being played, struck through and dimmed once the team is out of the bracket. On the team page the banner upload sits just above the name pill. The lists put four across at 1920px (tracks down to 360px). A missing banner shows the top bar's trophy in its halo (`BannerEmblem`), as every team banner does on the site and the overlay: the halo's top edge on the banner's, the trophy a share of its height.

### Lobby Capsule
Qual.svg's lobby at its own sizes (651×102 with four team columns, laid out in design pixels): the letter on a 70×33 pill (green upcoming, grey done, red live, bold 23px) with the day on a navy tab above it and the time (bold) on one below, both raised navy fading toward their right ends; behind them a raised-navy capsule that fades in from the left (0.35 under the letter to 0.9 at its end, the one mask read the other way). Its teams sit on a two-row grid of 121.25px columns drawn by the design's own rules (frost at 50%, 1.875px, round-ended, stopping 6px short of the edges, the middle rule starting just past the letter), in regular Arial 14px, not the name face, as drawn; the viewer's team in blue, the referee last in whistle orange with the whistle badge on the capsule's bottom edge. The end column holds the round join button on the top row (green "+", the viewer's own lobby a blue check that turns red to leave) just past the capsule's end, and the MP pill (the live pill while it's played) under it. Every part lays the designers' own shadow under it (assets/glow/lobby*.png). On `/qualifiers` the time zone note sits just under the title's rule, from where its line starts (its own line on phones), and the lobbies hang under it, two to a row with their ends flush with the rule's end; narrower than the drawn capsule, it stacks: day, letter and time on one line over the body, teams two to a line on frost hairlines, the join button and MP at its foot.

### Match Page
Maçlar3.svg's `/match/:id`: three navy panels (pool 468, match 776, chat 467 at 1920 px; the side ones 39 px round, the middle 65), each headed by a bold 22.5px name over a round-ended frost rule. The pool's maps are capsules on their covers (49 px, the slot pill hanging 11 px off the start in the category's colour); each team's bans are red pills over a rule in its side's colour. **Draft marks** are the designers' glyphs and nothing else: a **ban** is the four-pointed star's outline split by a slanted bar (`banMark`), a **pick** is the outline with a solid star inside (`pickMark`), each in the colour of the team that made it, in a navy capsule hanging off the map's end, and before a played map's order on the score sheet. The match panel opens on the time, then each side's `TeamPlate` under a rule in its colour; the score sits in the middle of "Skor", the side ahead on a full pill and the other's Hecate figure standing on a low one; each map's two scores are see-through pills in the sides' colours, the winner's lit, and an opened map's pills grow into the columns that hold its players' scores. Order numbers on the sheet are Hecate italic, as drawn.

### Phase Calendar
Three month cards as the designs mask them: frost fading from 85% to 39% opacity, so the night shows through the far side, the fade turning from month to month (toward the right, the bottom right, the bottom left); flat, 26px radius, no sheen and no drop. The month name sits on a navy (raised navy) tab over the top edge and the weekday names on navy pills spanning their whole columns, both with the pill mask (0.9 → 0.63 at 71% → 0.35, left to right); the year runs vertical at the side. Inside, the designs' grid of square cells, 224px (their 226px trimmed to whole-pixel 32px columns, and on phones to a multiple of 7, so every rule lands alike on the screen's pixels): 4px round-ended navy rules (the designs' 3.75px, at a whole width so none snaps thicker than another) between every column and every week, solid on one layer at 20%, so a crossing is the same tone as the rules, under each run of a phase's days, which is one band (22 of the row's 32px, rounded at both ends) in the phase's fill fading 0.9 → 0.35 vertically, bottom-up then top-down on alternate weeks, so the rules show through. Hecate day figures in navy ink sit over the bands; today is a white ring over its day, the band running on unbroken beneath it. A legend of phase pills follows each month: each stage as the site's see-through pill, fading from 0.9 to 0.35, every other one the other way (as in the designs' masks), flat like every pill, in regular white Arial at the designs' size beside the month card (19px, fixed like the 270px card, on a 1.42em pill with 0.55em sides, 8px apart); finished or not, every stage at the same strength. Each month is as wide as its card; a wider legend centres past it, at most half a gap each way.

### Sign-up Guide
The modal the landing's KAYIT OL and Staff Kayıt open for a visitor: a panel (capsule navy under the panel fill, frost hairline, 28px radius, popover shadow) over a dimmed, lightly blurred night, opened by the section head whose snowflake turns into place as the panel rises. Its three steps hang on one round-ended route: a 36px round marker per step (green now with the frost glow, frost with a navy check once done, grey still to come), the route frost behind finished steps and a 30% frost line ahead. Each step is only its title, plus, once done, what was done in frost under it (who signed in, which Discord account is linked); the current one carries its action at the row's end (under the title on phones), in its own pill colour (magenta osu!, Discord's blue, the blue primary). The staff guide switches Turkish and English with navy and glass pills under the head.

### Cards / Containers
- **Panel:** deep navy at 88% over the night, 1px frost hairline, 28px radius, 24px padding. On phones an admin page's panel opens up into the page gutter.
- **Card:** deep navy, hairline, 12px radius, 32px padding, card shadow; centred single-card pages only.

### Inputs / Fields
- **Style:** sunken navy, 30% frost outline, 8px radius, 36px tall, 14px text, subtle placeholder.
- **Focus:** the outline turns blue with a 3px soft blue halo. Elsewhere focus is a 2px frost outline at 2px offset.
- **Error:** alerts are a red wash with a red hairline and red text.

### Navigation
- **Public bar:** bold white links (clamp(16px, 1.05vw, 19.5px)) in 34px capsules; hover is a frost wash; the active link is the glass pill. The phase strip under the left rule shows each stage as a pill (green now, grey otherwise, past stages as plain text). The account shows the red bell pill, the avatar in a 64×34 pill frame and a red sign-out arrow; signed out, the magenta login pill sits at the rule's end.
- **Admin bar:** one tinted indigo strip with the trophy and "112servis 2026", the same glass active link, "Siteye dön", the bell and the account.

## Do's and Don'ts

### Do:
- **Do** take every colour, size and timing from `styles/tokens.css` by its role name; restyling happens there.
- **Do** open every page and section with the italic frost title, the round-ended 3.75px frost rule and the snowflake (`.page-header` or `<SectionHead>`).
- **Do** carry state on a flat pill whose `--pill` is a role token: green now, grey inactive, blue primary, magenta osu!, red live or decline.
- **Do** show matches as match capsules, codes as code pills (winners green, losers red) and room ids as magenta pills.
- **Do** frame avatars and covers in pill shapes, and set names in the bold name face.
- **Do** write head-to-head colours against the team-blue and team-red tokens so the referee page's osu! colours apply.
- **Do** keep the backdrop decorative, fixed and hidden from assistive tech, and stop the snow's drift under reduced motion.
- **Do** keep the lettering files in assets/lettering/ as replaceable artwork slots under the same names.

### Don't:
- **Don't** box content in dashboard cards or label it with grey caption rows; a fact is a pill or a capsule.
- **Don't** use frost as the fill of an action button.
- **Don't** set anything but titles in Hecate italic, or titles in anything else.
- **Don't** add small uppercase tracked labels (eyebrows or kickers) above titles; the section head is the only lead-in.
- **Don't** use hard, offset, solid shadows; depth is the backdrop and soft glow; pills stay flat.
- **Don't** use the referee page's osu! blue and red for teams on the public site, or the public mint and lilac on the referee page.
- **Don't** apply this system to the broadcast overlay pages; they are their own world.
