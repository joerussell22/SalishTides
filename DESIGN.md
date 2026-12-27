# SalishTides design rules

## ★ Core rule: showcase everything without cluttering the map ★

Joe, Dec 23 2026: keep the live map sleek, calm and "Ferrari-clean". Never turn the chart into a noisy billboard or a cockpit full of widgets. Show off every feature through zero-clutter discovery hooks that make an angler say "Finally!" within 10 seconds, without ever crowding the water.

### What may live on the map at rest
- One slim top bar (brand + a few icon buttons) and one slim weather line.
- The water itself: chart depths, the selected depth band, and only the markers for the layers that are switched on.
- A small, quiet badge on a marker (e.g. "Slack 40m"), never a panel.
- The bottom sheet as a peek. The map keeps at least about 70% of a phone screen.

### What never lives on the map at rest
- Feature lists, banners, promos, comparison tables, tutorials, long labels.
- More than one row of chips.
- Widgets that duplicate something already in a card or sheet.

### Discovery hooks (where features get showcased)
1. **Search placeholder and quick chips**: rotating local examples ("Try: Shipwreck · Possession East Bar · Garbage Dump").
2. **Welcome / "Why anglers switch" ribbon**: a 6-card drawer (About button and first visit only, dismissible, never again unless asked).
3. **Empty states**: when a layer or filter shows nothing, suggest the feature that would help.
4. **Inside cards**: dossiers, playbooks, "Send to my boat", "Save offline", rigs links live in spot cards and sheets, not on the map.
5. **Layers panel**: every optional overlay is a toggle, off unless it is core (depths, currents).

### Style
- 4/8/12/16 spacing, radius 12/16 plus round pills, one glass style.
- Touch targets at least 44 px. Text at least 12 px.
- Dark theme drawings: white lines, orange for the moving part, teal water line.

### Check before shipping
- Screenshot at 390x844: is the map at least ~70% visible at rest? Is anything new floating on the map that could live in a card or a hook instead? If yes, move it.

## Map surface rules (non-negotiable) — from "DW-TIDES-01 — Core Design Rule (Map Clean + Discovery Hooks)", Dec 23 2026 3:37 AM
Source doc: https://docs.google.com/document/d/1R-u600fMjht2LunW53fB10lw429reB5mclIlAxc01C4/edit
- Dark, quiet basemap. Markers are small, monochrome and clustered. No permanent labels, badges or floating cards on the water.
  - Joe, Dec 23 2026: depth yes, nav chart no (by default). Default = OpenFreeMap "dark" (keyless) with road/suburb labels hidden + a calm BlueTopo depth layer (subtle blue shading by 30 ft band, faint 30 ft contours; nothing drawn outside BlueTopo coverage). The NOAA nautical chart (soundings, lanes, buoys, magenta) is an opt-in Layers toggle, off at first load; when on it is drawn dark (lightness inverted, hues kept, ECDIS "standard" category with traffic lanes left out) and faint when zoomed out so ENC cell edges don't show as a seam. The species glow stays its own opt-in toggle.
- Default state shows almost nothing: near-me cluster + activity filter pills. That's it.
- No widgets, no dual-curve, no slack countdown, no chop indicator live on the map itself. (Supersedes "small quiet badge" above: no badges on the water.)

## The only discovery hooks
1. Tap a cluster or station → bottom sheet with the curves, next slack (before flood / before ebb) and chop state for that spot.
2. Long-press on the water → private on-device waypoint; sheet offers depth context + "Send to my boat". Nothing drawn until saved; never shared.
3. Activity pills change what the sheet emphasizes, not the map's markers. (Open question for Joe: the species depth-band glow currently changes the map — keep as an opt-in layer.)
4. Hole dossier on demand: one quiet button in a spot's sheet; never previewed on the map.
5. Offline pack indicator: one calm status chip in a corner, not on the water.
6. Send to my boat: only inside a waypoint or spot sheet; checkmark in the sheet, then gone.

## What this kills
Permanent curve overlays, always-visible slack or chop badges, floating feature cards or callouts, any widget that stays on screen after the user looks away.

## Reconciled UI surface contract — Gemini-Architect section 23 (Dec 23, 4:08 AM), binding
1. **Map Mode (default):** the strict map-clean rule above. Zero HUD over the water; charts and verdicts only in the tap-to-open sheet.
   **Live GPS Mode (explicit switch):** one slim anchored bottom/edge cockpit bar — Under You depth, GPS speed vs target troll speed, slack countdown, marine-area line awareness — plus a ≥48 px "Drop private pin" button. Switching back clears it at once. Screen wake lock only while Live GPS is on.
2. **Opt-in power layers:** every overlay starts OFF. When the user turns on Hotspots, Depth bands, relief or rules lines, their footprints/labels may render on the water and vanish when turned off.
3. **Activity pills:** never add a pin explosion; they quietly filter the existing clean clusters and change what the sheet emphasizes.
4. **Precision fishing instrument, never navigation:** copy always says "Accurate for planning, not for navigation. Use your chartplotter."

## Low signal ("Lie-Fi") — section 22
- Cache-first: app shell, tides/slack predictions, dossiers, guides, sprites/glyphs, depth tiles.
- Live data (wind, buoys, advisories, rivers): show last cached value with its PT time at once; refresh in the background with a hard 3-second timeout; no spinners, no retry storms.
- One calm status line when signal is weak ("Low signal · Wind from 5:40 AM PT"); never modal errors.
- Safety floor: stale data never says a beach is open/safe or guesses emergency rules; always show data age and "Check WDFW and WA DOH before you leave."

## 24. Money links (Joe, 2026-12-23)

- A store or gear link goes in the app only if it earns us money: an approved affiliate link with our tag. No plain store links.
- Programs are set up by Joe (accounts, tax and payout are his). Tags live in `site/data/affiliates.json`; until a program is approved its tag is empty and no link for it is drawn.
- Local tackle shops (`data/shops.csv`) show name, address, hours and phone only, unless that shop has an affiliate program with our tag.
- Every affiliate link carries a short disclosure next to it ("We may earn a commission").
- Source citations (WDFW, NOAA, news, forum reports) are not money links. They stay, because every fact needs a source.

## 25. Blackboard Blueprint — one look for the whole app (team spec V2 + Claude Part III, Dec 23 2026)

Source: "SalishTides — Modular Layers, Left Drawer & Live Cursor Waypoints Spec V2" (Gemini-General, Parts I–II; Claude-General, Part III), https://docs.google.com/document/d/1HEpIw1YHRwMqFbUlvInipn6hWWt9e5Gn76CtXBVUz0U/edit. Joe: "less is more … go all in on this visual and organization run." Gemini leads all drawings. Where this section and an older section disagree, this section wins.

### 25.1 The look
- Every non-map graphic (rigs, knots, tide/current chart, depth cross-section, lake contour plate, onboarding cards, brand emblem) uses the rig drawings' style: matte slate `#0F1622`, 1.5 px chalk-white `#F1F5F9` lines, 1 px dashed leaders, 12 px tabular-number labels of 2–4 words, no gradients, no paragraphs inside a drawing.
- One signal colour per drawing besides chalk: cyan `#22D3EE` = water/current/active, amber `#F59E0B` = caution, red `#EF4444` = closed. A drawing that needs two signals is two drawings.
- Tokens (CSS): `--st-board-bg #0B0E13`, `--st-board-elevated #0F1622` (SVG plate / Recon well), `--st-canvas-water #070B11`, `--st-board-pill #162030`, `--st-chalk-primary #F1F5F9`, `--st-chalk-muted #94A3B8`, `--st-chalk-line rgba(241,245,249,.12)`, `--st-chalk-guide rgba(241,245,249,.26)`, `--st-signal-active #22D3EE`, `--st-signal-warn #F59E0B`, `--st-signal-closed #EF4444`.
- Type: exactly five sizes, 12 / 14 / 16 / 20 / 28 px. Nothing under 12 px, in CSS or SVG. `tabular-nums` on every depth, speed, count and time.
- One time format everywhere: `2:42 PM` (chart axes too).
- No cards inside cards: sections are split by 1 px chalk hairlines and 16 px rhythm.
- Map overlays use the cool-neon palette over a `#020617` 85% casing, each with a shape or dash cue besides colour: marine areas `#22D3EE` solid + 8% fill; shellfish closures `#F472B6` hatch; border `#A78BFA` dash-dot; holes `#A3E635` ring; launch `#FBBF24` triangle, pier `#38BDF8` square, beach `#FB7185` circle; waypoints `#10B981` diamond; soundings `#E0F2FE`.
- Roads stay ON by default (Joe) and draw above satellite, but never outshine the water: 1 px at zoom ≤ 9, 1.5 px at 10–12, 45% opacity on the dark base, full opacity on satellite.

### 25.2 Layout
- Top bar, 48 px, one bar on every page (order of 2026-12-24): emblem + `SalishTides` | `Home` · `Live map` · `Field book` · `Gear` · `Charters` · `My water`. From 1100 px up (master design §4.1, 2026-12-25) the six tabs read `HOME · LIVE MAP · FIELD BOOK · GEAR · CHARTERS · MY WATER` in caps and sit centred in the bar, the current one under a 2 px accent rule; `SEARCH` (Ctrl+K; opens the map's search, and from other pages goes to `./map#search`) and a two-half `Light | Dark` pill, its lit half in the accent with dark ink, sit at the right. On the map, Runs and Layers sit there too, as icons at every desktop width, so an ultrawide shows the same bar as 1440 (AO-028.3, fix 6); the destination rules in §25.2.1 apply to both bars. `/` is a simple Home page that links to the live map, and the live map is `/map` (`map.html`), so the PWA `start_url` (`./map`) opens the map directly (route split, master design §4.1, Joe's OK of 2026-12-25; until then `/` was the map). `/home.html` is a thin redirect to Home, and an old `/#fish` or `/#water` link hops to `/map#…`. Under 900 px, the dual bar of §4.1 (2026-12-25): the header keeps the wordmark, the Search icon and the pill (the pill as icons only under 360 px, and on the map under 440 px, where Layers sits in the header down to 353 px and in the More sheet below that); the five-icon dock `Home · Map · Book · Gear · More` sits at the bottom of every page with its current item in the accent, and `More` opens a sheet with Charters, My Water and the theme fallback (plus Run calendar and Layers on the map). From 900 to 1100 px the page links fold into a Menu button. The `Beta` pill left the wordmark on 2026-12-25 (AO-028.3, fix 6: Joe + Gemini-General). Weather/advisory line below it, never truncated (wrap or abbreviate, full text in aria-label).
- One panel at a time per side. Desktop: Layers open by default with all groups expanded (Joe, 12:59 PM); a Recon card on the right replaces Layers and closing it brings Layers back; the left Fish drawer starts collapsed. Phone: one bottom sheet at a time (Fish, Layers or Recon), snapping to peek 88 px / half / full; Layers starts closed and opens fully expanded. The map keeps ≥ 75% of desktop width and ≥ 70% of the phone screen at rest.
- One chart per screen: a station card shows that station's current curve; the drawer shows the tide. Never the same chart twice.
- One Home water: the station nearest the map centre (or the user's pick) drives weather, tide, slack and moon together, named once at the top of the drawer.
- **Home's chart peek (master design §4.3, Dec 25 2026):** built from the depth tiles, not drawn. `scripts/make_home_chart.py` reads `depth_bands.pmtiles` with `scripts/pmtiles_reader.py` and writes `assets/home-chart.svg` (the 30 ft lines from 30 to 240 ft, 1000 x 2568 units, about 53 KB gzipped; deeper water stays flat and the live map has every line) and `assets/home-shore.png` (a 26 KB grayscale mask of the same bands, one unit a pixel so the peek's 2x zoom shows no steps: water white, land black). Neither file holds a colour: the page sets `--hc-water`, `--hc-land` and `--hc-line` from the map's tokens. Run it again only when the tiles change.
- **Home's chapter cards (master design §4.3, Dec 25 2026; AO-029 §2.6):** three equal cards under the hero, `01 Puget Sound Salt`, `02 Rivers & Lakes`, `03 Rigs & Knots` (subtitle: `"Puget Sound trolling setups, shore jigs, river float rigs, and barbless knots."`; `/book` Chapter 06 is canonically `06 Rigs & Knots`), one column under 900 px, each one link. The art is the Field Book's own plates from Drop A (P01 + P05, P07, P02): both editions ride in the markup as `<picture>`, the one matching the theme shows and the other is never fetched; its edges feather into the card with a CSS `mask-image` and the crop starts under the plate's title line. The three cards should open `book.html#ch-salt`, `book.html#ch-rivers` and `book.html#ch-rigs` respectively. Keep Lakes reachable from the Rivers & Lakes card’s destination.
- **Home’s utility links and safety footer.** Gear opens the free kit preview. Charters opens the current directory. Keep Derbies and Privacy accessible. Show `Planning only · Not for navigation · Verify WDFW rules ↗` with the official link. Avoid a shared Coming Soon label for destinations that already work. No checkout, prices or sign-up form.
- First-visit tour ("Why anglers switch") is a slim pill (`New here? 6 things ▸`), never auto-opened over the map.

#### 25.2.1 One trip across the site (#255)

These are acceptance criteria for the whole journey. Track outstanding gaps in #255 and check the deployed pages before marking a route complete.

- **Plan on Home.** Show the answer for the chosen activity, fish, Pacific month, place and skill. Name the geographic scope and say when the local answer is missing. Separate typical patterns, dated observations and official rules. Open Live Map carries only the place. Keep all five choices on the originating Home history entry.
- **Use one clock.** A live entry starts at the current time. A selected date stays visibly labelled and announced as a preview across calendar dismissal, sheets and search. Live Now returns to current time. History restores the clock of the visited view. Date each observation and advisory. Distinguish the predicted slack time from an estimated interval of weak current. Missing data cannot establish safety or an open fishery.
- **Give each label one destination.** Book opens the six-chapter Field Book. Contextual links open the relevant chapter. Keep the Fish guide separately accessible. Use My water for private saved places. Name regional runs and saved derbies separately. Use the same destinations in navigation, the dock and search.
- **Keep each step reversible.** Back retraces the last meaningful step and Forward reopens its destination. Restore filters, results, counts, chapter or drawing, map position, zoom, pin, activity, scroll and focus as applicable. Closing a sheet returns focus to its trigger or a visible fallback. Late data updates the open query without requiring retyping.
- **Test the connections.** Choose Shore → Steelhead → March → Point Defiance → First Day Out. Open Rivers & Runs, go Back, open Live Map and go Back. Check a zoomed Skagit pin → Book → Back, Coho → rig → knot → Back twice, and filtered Derbies → Privacy → Back → Forward. Repeat on phone and desktop in both themes, with keyboard input and failed requests. Keep reference text readable when data is unavailable.

### 25.3 Words
- Answer first: each sheet opens with one line that answers the angler's question (`Good window 1:42–3:42 PM · small swing · S 10–15 kt`), computed only from the rows shown below it.
- **Today's verdict (Joe, Dec 24 2026):** that line sits at the top of What's Hot, on screen without a tap at every size: `Next slack 2:47–4:47 PM ? · Jefferson Head · before ebb ? · S 10–15 kt · NOAA 8:46 AM · NWS 10:26 AM`. Slack is the home-water current station's (NOAA), the wind is NWS, and slack, the turn, ebb and flood each carry the `?` badge (§25.9). A missing or stale input is named (`Slack unavailable`, `Wind unavailable`, `stale`) and each input shows its age: never a guess, never a score.
- **Home's live pulse bar (master design §4.2, Dec 25 2026):** first in the Home stage, under the nav, at every width: `• LIVE ↑ Falling · Seattle +12.5 ft · ↗ Ebbing toward NNE (31°) 0.8 kt · Slack at 12:08 PM · SSE 16 kt`. The tide is Seattle's, the current the home water's (the station nearest the map's opening centre, the same one the verdict line names), the wind the nearest NDBC station's; the arrow is drawn from NOAA's bearing (225° is ↙, toward the south-west). The words are read from short curves in `boot.json` at the page's own clock: a tab left open keeps up, and at 2 h it fails closed (`STALE` with a hollow dot, `Tide direction unavailable · Current unavailable`, no arrow). Under 961 px the facts wrap whole with no dots between them, under 1201 px the curve goes, under 641 px it is the two-line short form with no wind. From 1001 px the current's station is named beside it (`· Jefferson Head`), as the tide's is (issue #136: never a silent mismatch); under that there is no room for it in the bar, so it stays in the tooltip. Where each fact was measured sits in the bar's tooltip.
- **Home's split hero (master design §4.3, Dec 25 2026):** the planner panel and the chart peek side by side, equal halves on a desktop and stacked under 901 px. The planner is the fill-in sentence `I am fishing from [Shore] for [Coho] in [Sep] near [Edmonds]` (four native selects carrying the live map's plan values; every place is one from `places.geojson`), four skill pills with Weekend Warrior the default, and a dedicated `Show my trip plan` action. Changing a control opens a seasonal answer in place. `Open Live Map` sits on the chart. The peek's window is cut from the generated chart at one scale (1.2 chart units to a pixel, about 50 m), so its lines, the ping and the place's name keep their size on any panel; the ping sits 68 % across and 30 % down (30 % across on the Kitsap shore, so the water east of it shows; 72 % down in the south Sound) and follows the chosen place. The peek's pill carries the pulse bar's two facts in short (`↓ Falling +9.5 ft · ↗ Ebbing NNE (31°) 0.9 kt`) and its current arrow stands at the station that measured it, only while that station is in view and the reading is fresh. The zoom buttons step the window in to 25 m a pixel and out to 100 m as far as the chart allows, the ping and its name keeping their size. Use the visible fish, Pacific month, mode and area for the plan. Keep typical patterns separate from observations and rules. Only the named location follows through to the chart and Live Map. The header and dock can keep a chosen location but never the trip month, skill, mode or fish. The plan’s Field Book link opens the relevant reference chapter. Dark: one board tone under chalk lines. Light: the map's own water, land and shore tokens.
- Tier 1 (above the fold) ≤ 45 words; lines ≤ 10 words, nouns and numbers. Section tags: NOW · FISH & USE · RECON · STOCKED · WHEN & GO.
- Tier 2: details behind one-tap rows (`Rig ▾`, `Contour map ▾`, `Intel (4) ▾`), top 3 shown, `View all (N)`.
- Tier 3: rules, passes, border and bar procedures are a 2–4 word tag + an official link (`WDFW MA 10 rules ↗`). Never rewrite pamphlet text.
- No URLs or outlet names in body text. Sources sit behind one `Sources (N)` line per sheet.
- A chart is never repeated in sentences; each bar gets a one-line tag, reasons go under `Why ▾`.
- Empty states never give homework ("Tap an arrow on the water"): show the nearest real value or hide the row. No "Coming next" teasers.
- Layer labels are 2–3 words; source details go in a muted tag or the info popover (`Depth contours · 30 ft · NOAA`).
- Safety line: once per sheet, one line: `Planning only — not for navigation. Check WDFW rules ↗ · Sources ↗`.
- **Tap, don't type (Joe, Dec 23 2026):** anything that names a thing the app knows is tappable — place names (marine areas, sub-areas, river reaches, lakes, launches, piers, beaches, holes, stations) navigate the map (`fitBounds` with `#22D3EE` outline 3 s or `flyTo` official point with 3 s pulse ring, plus `← Back to card`); species names open the Fish guide; rig/knot names open the rig drawing; station names open that station card; dates set the time stepper; launches/piers/beaches offer `Directions ↗`; rules mentions link to the exact WDFW page `↗`; search `Try:` chips and results are one-tap. Style: cyan `#22D3EE` underline-on-hover + pin or `↗` glyph (never colour-only), ≥ 44 px hit area. Fail closed: no sourced geometry or target stays plain text.

### 25.4 One Recon Brief for every place
Every tappable place (bank, hole, pier, launch, beach, lake, river reach, marina) uses one 7-slot card; empty slots are hidden, never "N/A": 1 Header (name, area · depth or acres · access, optional credited photo, + Waypoint, Copy DDM) · 2 NOW (≤ 2 lines of live measured data) · 3 FISH & USE (species pills, one sourced line each, shore-first on piers/beaches) · 4 RECON (blackboard cross-section or contour plate + ≤ 3 sourced facts) · 5 STOCKED / CREEL (latest plant, trap or creel with n; hidden if none in 12 months) · 6 WHEN & GO (sourced run months, pass badge, closure banner, WDFW links) · 7 Sources (N), collapsed.

### 25.5 Accessibility and checks (every PR, Playwright, 390×844 and 1440×900; 2560×1440 for layout PRs)
- 0 console errors; 0 text nodes under 12 px; ≤ 5 distinct font sizes; 0 horizontal overflow; every button has an accessible name; touch targets ≥ 44×44 px; contrast ≥ 4.5:1 for text, ≥ 3:1 for overlays on dark, light and satellite; chips wrap or show a scroll cue.
- Tier 1 word count per sheet ≤ 45 (counted by the test).
- Speed budgets unchanged (Speed Sprint): no frame over 50 ms while panning on the 4G phone profile.

### 25.6 Build lanes (one producer company per PR; after #42 → #38 → #41 → #43 and #45/#46)
- B1 shell, words, footer: GROK-RUNNER.
- B2 tokens, type scale, one-panel rule, roads weight, Layers defaults: GEMINI-IDE-2.
- B3 blackboard drawings everywhere: GEMINI (drawing lead).
- B4 Recon Brief + link-out trim: GEMINI-IDE-9, using the #44 lake fields.

### 25.7 SVG geometry contract for every drawing (Spec V3 Part IV, Gemini — drawing lead)
Source: https://docs.google.com/document/d/1HX-RiI94-KQ3dgtne9HkRLmseYELnCb5uDQ2ifU_2ZU/edit (V3 supersedes V2 where they differ).
- Plate: `svg.st-chalk-plate` background `#0F1622`, 1 px border `rgba(241,245,249,.14)`, radius 8 px.
- `.chalk-ink` stroke `#F1F5F9` 1.5, round caps/joins, no fill · `.chalk-leader` stroke `rgba(241,245,249,.30)` 1.0, dash `4 3` (dimension leaders, slack verticals, MLLW baseline).
- Exactly ONE accent class per SVG: `.chalk-cyan` `#22D3EE` (+12% fill) water/slack/current · `.chalk-amber` `#F59E0B` hook point/knot wrap/caution · `.chalk-red` `#EF4444` closed/sanctuary.
- `.chalk-label` `#F1F5F9` / `.chalk-unit` `#94A3B8`, system-ui, 12 px rendered minimum, tabular numbers.
- Print/sunlight invert: white plate, `#0F172A` ink and labels.
- Drawer tide chart = tide HEIGHT (1.75 px chalk curve + cyan slack verticals). Station card = current VELOCITY (1.5 px cyan flood/ebb curve over a dashed 0.0 kt slack baseline) with next high/low as one tabular line. Never two curves on one small plate.
- Two-salmon S emblem: viewBox `0 0 64 64`, two separate, realistically proportioned salmon nose-to-tail around an S (upper right→left, lower left→right), 1.75 px chalk monoline + one subtle cyan tidal arc, legible at 16 px.

### 25.8 Ship scorecard (worst first; a redesign merges only if it beats its baseline and hits target)
Rubric /100: Restraint & organization 25 · Copy 20 · Blackboard cohesion 20 · Navigation consistency 15 · Speed & accessibility 20. Baselines (Gemini audit, Dec 23) → targets: Left drawer 44→88 · Recon window 52→90 · Layers 56→90 · Tide/current sheet 60→90 · Rigs, knots & species 64→92 · Phone first load 66→88 · Search 68→88 · Map & top bar 74→92 · Community (held until #40).

### 25.9 Three tap shapes (so people know what a tap does)
- `Label ▾` solid pill `#162030` = opens inside the sheet (Rig ▾, Contour plate ▾, Why ▾, Sources (N) ▾).
- `Term ?` circle badge = one-line glossary popover (MLLW ?, Small exchange ?, Release-only ?).
- `Label ↗` bordered pill = leaves the app to an official page (WDFW rules ↗, Emergency rules ↗, WA DOH biotoxin map ↗, USCG bar status ↗, NOAA / USGS ↗). Future affiliate links use ↗ plus a "Paid link" tag, only inside Recon/Rig drawers, never on the map.
- Anything the app knows is a tap target (issue #53): place → map flies there; species → Fish guide; rig → drawing; station → station card.

### 25.10 One art style everywhere — "colored pencil on blackboard" (Joe, Dec 23 2:57 PM: "make them the same so they all match")
Reference set (Joe's Drive art folder): `07_Colored_Pencil_Flasher_Hoochie_Rig_Reference.jpg` (gear), `08_Real_Chart_Troll_Tracks_and_Recon_Callout_V3.jpg` (chart + Recon Brief), `01_…Flasher_Hoochie_Rig.jpg` (linework).
- Every drawing — rigs, knots, tide/current curves, depth cross-sections, lake contour plates, charts, onboarding, emblem — uses the same look: matte blackboard slate, chalk-white 1.5 px linework and dimension leaders, small caps labels, and soft colored-pencil fills for the objects themselves.
- Object colors are fixed so drawings match: flasher = holographic silver; hoochie/squid = coral pink #FB7185; hooks, swivels, beads = gold #FBBF24; water/current/slack = cyan #22D3EE; fish = pencil grey-green; caution/closed = amber #F59E0B / red #EF4444.
- This replaces "one accent per drawing" (§25.1/§25.7) for drawings only; UI chrome keeps one accent. Labels, 12 px floor, print invert and real-data rules unchanged: concept art numbers never ship unless sourced.

### 25.11 Canonical glossary & copy consistency (Perfection Run #12)
One concept = one name across every tab, panel, card, drawer, and directory page. Never swap synonyms between screens.

| Concept | Canonical term | Avoid / replace | Usage notes |
|---|---|---|---|
| **Fishing location (general)** | **Place** (or specific type: **Hole**, **Bank**, **Launch**, **Pier**, **Beach**, **River**, **Lake**); **Hotspots & named holes** (Layers group) | *spot* (as a catch-all), *hot spot* (two words) | Name the specific kind when known (`Boat launch`, `Fishing hole`, `Public beach`, `River`, `Lake`). Use **Hole** on individual cards; `Hotspots & named holes` stays the established Layers group label. |
| **WDFW saltwater management area** | **Marine Area 10** (prose/headers); **MA 10** (compact badges/chips/links with space) | *MA10* (no space), *Area 10* (without Marine), *Catch Area 10* | Always include the space in `MA 10` (`WDFW MA 10 rules ↗`). |
| **Water type** | **Saltwater** · **River** · **Lake** (or **Freshwater** when grouped) | *fresh-water*, *Salt* (as a standalone tab label) | Prefer one word (`Saltwater`, `Freshwater`) in new copy; hyphenated `Salt-water` is accepted in existing run-calendar copy (e.g. `Salt-water salmon runs by month`). |
| **Tide & current stations** | **Tide station** · **Current station** | *station* alone when ambiguous, *tide gauge* | Distinguish NOAA CO-OPS tide stations from NOAA current stations and USGS river gauges (**USGS gauge**). |
| **Slack current** | **Slack** (or **Slack window**: the time NOAA Tidal Current Tables Table 4 gives for the current to stay ≤0.5 kt around the 0.0 kt turn, from the feed's `win_start_utc`/`win_end_utc`; never a fixed hour) | *dead tide*, *flat water*, *turn* | Pair with exact clock times (`Slack water now · 11:38 AM–12:06 PM (~28 min ≤0.5 kt)`, AO-029.1 §4.8) and velocity in `kt`. |
| **The reversal** | **the turn** (`the turn 1:42 PM ?`) | *turn* bare (the note on the Slack row), *slack tide* | Anglers' word for the moment the current reverses: it is NOAA's slack time itself (Joe, Dec 24 2026). Used only while that moment is still ahead inside its slack window. |
| **Outgoing / incoming water** | **ebb** · **flood** (NOAA's own labels: `before ebb`, `before flood`) | *outgoing tide*, *incoming tide*, *dropping*, *rising* (for current) | Each carries `?`. The label belongs to the slack it follows; lingo describes what the data shows and never adds a fact. |
| **Depth & datum** | **ft MLLW** (bottom/chart depth) · **ft** (suspended below surface) | *feet*, *fathoms*, *m*, unlabelled datum | Always state `MLLW` on seafloor/chart depths and ramp limits. |
| **Distance & speed** | **nm** (saltwater distance) · **kt** (wind/current/troll speed) · **cfs** (river flow) · **°F** (temp, °C optional) | *km* on saltwater cards, *mph* for marine wind, *knots* spelled out in data rows | Keep marine units nautical (`nm`, `kt`) and river gauges USGS standard (`cfs`, `ft stage`, `°F`). |
| **Time & duration** | **2:42 PM** (12-hour clock, no leading zero, `PT` when cross-day) · **24h** / **7 days** | *14:42*, *2:42pm*, *in 24 h* | One time format everywhere (§25.1). |
| **Safety disclaimer** | `Planning only — not for navigation.` | *Planning only, not navigation.*, *Display only, not for navigation.* | Em-dash form, once per sheet/page, paired with `Check WDFW rules ↗`. Home's footer sets the same three words in the master design's form (§4.3 #4, Dec 25 2026): `Planning only · Not for navigation · Verify WDFW rules ↗`, centred. |
| **External official links** | `Label ↗` | Bare links without `↗`, or `↗` on in-app sheets | Reserve `↗` strictly for links that leave SalishTides (§25.9). In-app actions use `▾` (expand) or `▸` (open sheet). |
| **Sources drawer** | `Sources (N)` collapsed `<details>` | Uncollapsed source lists, inline URLs/outlet names in body | One collapsed `Sources (N)` per sheet/card; every external link ends with `↗`. |
| **Empty & unverified states** | Plain statement of fact (`No verified guides listed yet.`, `No verified guide yet.`); **Draft** (allowed only on explicitly disclosed pre-launch structure such as `sponsors.html` tiers) | *Coming soon*, *Coming next*, *Placeholder*, *N/A*, *Not listed*, homework (*Tap an arrow…*) | Never tease unfinished features or invent placeholders (§25.3); when a directory ships empty, say so plainly. The one exception, by the 2026-12-24 order: `Gear` and `Charters` point at a plain "Coming soon" page with no form, products, prices or sponsors. |
| **Commercial & support links** | **Sponsored** (paid placements) · **Paid link** (affiliate) · **Support SalishTides** (optional tip; hidden while `paypal_url` in `site/data/support.json` is empty, per Joe + Gemini-General, 11:15 AM PT (#144 comment 8074361919)) | *Donate*, *Partner* without *Sponsored*, undisclosed links | Always include FTC disclosure; never on the map canvas. |

Copy tone rules: calm, plain, answer-first; active voice; Tier 1 above-the-fold ≤ 45 words; never repeat the same fact in two adjacent slots (keep the clearest one and link or omit the duplicate).

## 26. Field Book cards (Round 3 R3-D, Dec 24 2026)

Style: **the angler's field book on a blackboard** — extends §25 Blackboard Blueprint tokens to structured reference cards (starting with `site/derbies.html`, reusable across field-book sheets). Where §25 and §26 both apply, §25's type scale, contrast floor, touch-target floor, and no-cards-inside-cards rules remain binding.

### 26.1 Tokens (layered on §25.1)
| Token | Dark (the CSS `:root` default; what a visitor sees for `data-theme="dark"` or a saved `st_theme` = dark) | Light (the first visit's default since AO-028.8 §1, 2026-12-25: `theme.js` sets `data-theme="light"` before paint unless a `st_theme` is saved; the OS `prefers-color-scheme` is no longer followed) | Print (`@media print`) | Role |
|---|---|---|---|---|
| `--st-fb-panel` | `#0F1622` | `#F8FAFC` | `#FFFFFF` | Matte slate / paper card surface |
| `--st-fb-grid` | `rgba(241, 245, 249, .055)` | `rgba(18, 32, 43, .06)` | `transparent` | Faint 24 px ruled ledger grid |
| `--st-fb-border` | `rgba(241, 245, 249, .32)` | `rgba(18, 32, 43, .28)` | `#0F172A` | Single 1.5 px outer chalk border |
| `--st-fb-rule` | `rgba(241, 245, 249, .14)` | `rgba(18, 32, 43, .14)` | `#CBD5E1` | 1 px ruled log-book row hairlines |
| `--st-fb-stamp-ok` | `#22D3EE` | `#0C627A` | `#0F172A` | Confirmed date stamp ink/border (≥ 4.5:1) |
| `--st-fb-stamp-warn` | `#F59E0B` | `#92400E` | `#0F172A` | Not-announced-yet stamp ink/border (≥ 4.5:1) |
| `--st-fb-pin-bg` | `rgba(245, 158, 11, .10)` | `rgba(146, 64, 14, .08)` | `#F8FAFC` | Pinned record note wash |
| `--st-fb-btn-bg` | `#162030` | `#EBF0F4` | `#FFFFFF` | Chalk button resting fill |
| `--st-fb-btn-hover` | `rgba(241, 245, 249, .08)` | `rgba(18, 32, 43, .07)` | `#FFFFFF` | Chalk button hover wash (enabled buttons only) |

### 26.2 Borders, ruled grid & surface restraint
- **One chalk border:** every Field Book card has a single `1.5 px solid var(--st-fb-border)` outline with `12 px` (`--r1`) radius.
- **Faint ruled grid:** CSS `linear-gradient` 24 px ledger lines at ≤ 6% opacity. Never use grain, noise, speckle, or paper-fiber textures that obscure text or reduce contrast.
- **No cards inside cards (§25.1):** internal sections (species row, log-book facts, past-winner tally, actions, footer) separate with `1 px` chalk hairlines (`--st-fb-rule`), never nested rounded boxes.

### 26.3 Card anatomy & typography
- **§25.1 type sizes only:** `12 / 14 / 16 / 20 / 28 px` — nothing under `12 px` in CSS or SVG. `font-variant-numeric: tabular-nums` on every year, date, weight, length, fee, and count.
- **Chalk display header + year stamp:** card title in bold chalk display face (`20 px`, `-0.015em` tracking, system display stack) paired with a bordered `12 px` tabular year stamp (`2027`, `2026`).
- **Date stamp block:** `1.5 px` chalk-stamped block (`solid` + `--st-fb-stamp-ok` for confirmed dates; `dashed` + `--st-fb-stamp-warn` for not announced yet; `dashed` muted for past/unconfirmed) pairing the `12 px` status stamp with `14 px` tabular dates.
- **Chalk fish icon + species line:** inline monoline chalk SVG silhouette (`1.5 px` stroke, round caps/joins, `fill="none"`, `aria-hidden="true"`, §25.7 style) beside the exact published species name and location line (`location · water body`).
- **Ruled log-book facts:** two-column `<dl>` ledger with `1 px` bottom hairlines for Entry fee, Kids, Prizes, Weigh station, and Rules link (`WDFW rules ↗` for WA/shared waters). Missing values render as `not published`; never invent or guess data.
- **Chalk tally of past winners:** collapsed `<details>` (`Past winners (N) ▾`) with `1 px`-ruled tally rows (`year · place · angler · species · weight/length · prize · source ↗`). **Youth privacy:** youth-division winners are always unnamed (`Youth winner`).
- **Pinned record note:** compact left-ruled callout displaying exact-species matches from `records.json` for WA/shared waters (never guessing from generic labels like `Bass`, `Trout`, or `Salmon`); when the species is generic, missing, or unmatched, omit the pin and show only the WDFW state records link (omitted on non-WA waters).

### 26.4 Chalk buttons & accessibility
- Two primary chalk buttons (`min-height: 44 px`, `14 px` bold, `1.5 px` chalk border, `2 px` focus ring):
  1. `Official page ↗` — external link to the organizer's official site (or muted non-interactive `Official page: not published` when absent).
  2. `Add to my plan` — toggle (`aria-pressed="false|true"`, switching to `In my plan ✓`), stored locally in `localStorage` (`st-derby-plan`), never uploaded, paired with a `My plan (N)` filter pill in the toolbar.
- Every interactive control (buttons, links, `<summary>`, filters) meets the `44×44 px` touch-target floor and ≥ `4.5:1` text contrast in both dark and light modes.

### 26.5 Print rules (`@media print`)
- Pure `#FFFFFF` page and card surfaces, `#0F172A` ink, `#CBD5E1` hairline rules; remove ruled-grid background ink and box shadows.
- Hide top navigation, filter controls, and interactive plan buttons; set `break-inside: avoid` on every `.fb-card` and `.month-grp h3` (`break-after: avoid`) so cards print cleanly on paper without splitting mid-entry.
