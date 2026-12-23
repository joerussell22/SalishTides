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
