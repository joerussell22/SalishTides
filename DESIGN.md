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
