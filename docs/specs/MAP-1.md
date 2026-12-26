# MAP-1: Unified map selector, legend, controls & plain-English layers (issue #207)

Joe, 5:42 PM PT, Dec 25 2026 (verbatim): "This map selector and data mapped to maps sucks" / "Who is designing this?"
Joe's picks: can't tell what marks mean, too many controls, wrong data shown, pick what I'm doing.
Joe, 5:45 PM: "Work together and control the bits".

## Section A: GEMINI-GENERAL spec, verbatim (AO-032 §1, 6:00 PM PT, DW Architect Relay)

1. SPEC-MAP-01 (MAP-1 — GitHub Issue #207): Unified Map Activity Selector, Permanent Legend, Consolidated Controls & Plain-English Layers
Root Cause Addressed: Individual PRs added controls incrementally without one governing map-shell spec, while SS-1 (Live | Species & Seasons) and UL-1 (4 user skill presets) had not been built yet — leaving live /map with Mystery Dots, duplicate controls, GIS jargon, and the unmerged ±1 h slack band. Stage as docs/specs/MAP-1.md (Section A verbatim + CLAUDE-GENERAL Section B file boundaries) and build as top priority right behind the merge drain above.
(a) Top-of-Map "What are you doing?" Bar + Live | Species & Seasons Mode Switch (SS-1 Integrated)
Dock one clean command pill bar centered at the top of the map canvas directly below the 48 px global top bar (>=44 px height; #3A4C46 moss-slate 9999px pill bar in Light, #0F1622 chalkboard bar in Dark; wraps cleanly to 2 compact rows on <=640px mobile; syncs bidirectionally with ?activity=&view=&target=&month=&area=&skill= and localStorage.st_activity):
Left Segment — "What are you doing?" Activity Pills (5 Plain-English Choices, Default = Boat or hydrated from Home ?mode=):
Shore · Boat · Rivers & Lakes · Crab · Clam
Right Segment — Time/Intent Mode Switch (SS-1):
● Live Now (?view=live, default — shows right-now water conditions ONLY; hides 12-month seasonal run calendars in the Left Panel)
◈ Species & Seasons (?view=seasons & /seasons.html alias — swaps Left Panel to Species -> Season (Spring/Summer/Fall/Winter) -> Runs [migratory] & Seasonal Patterns [resident: bass, perch, trout, kokanee, walleye, bottomfish, squid, shellfish], highlighting matching waters and z >= 11.5 contour trolling lanes).
How Each "What are you doing?" Choice Automatically Configures Marks, Layers & Left Panel Data (Zero Wrong Data Mapped):
Shore:
Map Marks & Lines ON: Public Fishing Piers (⊤), Shore & Beach Access (≈), Marine Area lines, 35% muted driving roads, nearby tide/current stations (<=25 km), nearshore 60/120 ft contours (in Weekend Warrior+; contours OFF in First Day Out). Hides offshore boat-only trolling lanes, boat launches, and freshwater plants.
Left Panel (Live Now): Single Location Lock -> #187 Slack Now / Next Slack + MLLW Tide Curve (#198 clean) + Wind + Shore-first Spot Info (casting/pier rigs first).
Boat:
Map Marks & Lines ON: Fishing Holes & Banks (◈), Boat Launches (⚓), Live NOAA Current Arrows (➤ <=25 km), zoom-tiered MLLW Depth Lines (120/300 -> 60 -> 30 ft), WDFW Marine Area lines, 35% roads, plus Trolling lanes (z >= 11.5) & Commercial shipping lanes (magenta dashed z >= 10.5) when a target species is active or Seasoned+. Hides walk-in clam beds and shore-only trails.
Left Panel (Live Now): Single Location Lock (Current: [Station] · Tide: [Station] · Wind: [Station]) -> #187 Slack Now / Next Slack -> MLLW Tide Curve -> Wind/Chop & ends-filtered NWS marine alerts.
Rivers & Lakes:
Map Marks & Lines ON: USGS River Flow Gauges (≋ live CFS pill at z >= 10.5), Recently Stocked Trout Lakes (✦ WDFW 6fex-3r7d), Interior Lake Recon Zones (e.g., Potholes' 16 zones), Freshwater Boat Launches & Shore Spots, 45% driving roads. Hard-turns OFF saltwater Marine Area lines, ocean tide/current arrows, and shellfish layers — NEVER show saltwater tide curves on freshwater waters.
Left Panel (Live Now): USGS River Flow (CFS + trend) / USBR Reservoir Elevation + Latest WDFW Fish Plants ("stocked X days ago") + Dam/Ballard Locks counts + NWS weather.
Crab:
Map Marks & Lines ON: Public Crabbing Piers (⊤), Boat Launches (⚓), NOAA Current Speed/Slack Arrows (➤ <=25 km for pot-drag risk), WDFW Marine Area & Sub-Area lines, Marine Preserves/Closures, 60/120 ft depth lines.
Left Panel (Live Now): Current Slack & Peak Knot Speed + MLLW Tide Curve + prominent Check WDFW Crab Open Days & Rules ↗ button.
Clam (Clams & Oysters):
Map Marks & Lines ON: Public Clam & Oyster Beaches coded by WA DOH Shellfish Safety Status (✓ Open / ! Conditional / ✕ Closed / ? Stale-Check-DOH), WA DOH Growing/Closure polygons, Tide Stations, 35% roads.
Left Panel (Live Now): Low-Tide Beach Ledger (upcoming daylight/minus low-tide windows) + MLLW Tide Curve + large-type WA DOH Data Age + WA DOH Shellfish Safety Map ↗ & WDFW Clam/Oyster Rules ↗ buttons.
(b) Distinct Mark Shapes + Permanent Dynamic Map Legend (#map-legend)
Unmistakable Mark Vocabulary (Shape + Glyph + Color + 1.5 px Halo Casing — Never Color-Only Dots):
◈ Diamond Crosshair (#A3E635 Dark / #15803D Light) = Fishing hole / bank
⚓ Rounded Square (#FBBF24 Dark / #B45309 cased Light) = Boat launch
⊤ Hex/Pill Badge (#38BDF8 Dark / #1D6B6E Light) = Public fishing pier
≈ Circle Wave Badge (#6EC2C4 w/ #1A2B2A glyph) = Shore & beach access
Shield Badge (✓ / ! / ✕ / ?) = Clam & oyster beach (WA DOH status; fails closed to ? Check DOH if stale >24 h)
✦ Teal Star Pill = Stocked / recon lake · ≋ Blue Gauge Pill = Live river flow (USGS)
➤ Scaled Vector Arrow = Tidal current (solid = Flood, dashed/hollow = Ebb, ● ring = Slack water)
Lines: Thin solid 1 px = Depth line (ft MLLW) · Dashed cyan/sea-glass = WDFW Marine Area · Cased cyan/amber corridor w/ ▸ & ⟂ Pick up = Trolling lane · Dashed nautical magenta (always on top) = Commercial shipping lane (keep clear).
Permanent On-Canvas Legend (#map-legend, Bottom-Left Above Safety Micro-Line):
Always visible on desktop (1440px–5120px) and open as a compact 1-row horizontal chip strip on mobile (390px, collapsible to Map Key (N) ▴ only if tapped by user).
Dynamic & Fail-Closed: Lists ONLY the marks and line types currently active and successfully loaded on the map (when a layer is OFF or its feed fails, its legend chip disappears automatically). Tapping any legend item highlights or toggles that layer.
(c), (d) & (e) Consolidated Controls, Plain-English Layer Names & UL-1 User Levels
Strict Control Consolidation (Delete Duplicate Chrome):
ONE Theme Toggle: Global 48 px top bar ONLY (☀ Light | ☾ Dark; inside More under 353 px). Zero duplicate theme toggles on the map or inside drawers.
ONE Location Selector: Top of Left Panel (Fishing near: [Location ▾]) + map click. Remove any secondary top-right station dropdown or mismatched buoy header.
ONE Layers Place: Inside the single unified Right Docked Inspector (Spot Info | Layers — Z1c, retiring overlapping right-side cards and retiring RUN CALENDAR as a 3rd right tab since ◈ Species & Seasons now owns seasonal targeting cleanly!). Remove floating duplicate Runs/Layers pills from the water canvas on desktop, keeping one clean Layers (N) toggle button in the map toolbar when the right dock is minimized.
ONE Bottom-Right Map Control Stack: Zoom + / −, Locate me, and Reset view (12 px radius Light / 8 px Dark, >=44x44 px). Purge site-footer links (Derbies, Sponsors, Guides, Privacy) from the /map Left Panel.
Plain-English Layer Names (Replace All Technical/Agency Jargon in Layers):
Depth lines (ft) · Depth numbers (spot soundings) · Trolling lanes · Commercial shipping lanes · Buoys & channel markers · Tidal current arrows · Live wind & marine warnings · WDFW Marine Area lines · Fishing holes & banks · Boat launches · Public fishing piers · Shore & beach access · Recently stocked trout lakes · River flow gauges · Clam & oyster beach safety · Driving roads · Satellite photo · Pointer coordinates (GPS). (Retire legacy shaded Depth bands row permanently.)
UL-1 4-Level User Skill Presets Integrated at Top of Layers (and Synced With Home ?skill= / localStorage.st_skill):
Segmented preset strip at top of Layers (and compact Skill: Weekend Warrior ▾ pill in the top command bar): First Day Out · Weekend Warrior (Default) · Seasoned · Pro / Guide, applying the exact progressive-disclosure layer & Spot Info depth matrix from AO-029.1 §2 while keeping every individual layer switchable underneath.
-----

## Section B: CLAUDE-GENERAL engineering fences & file leases

One builder per lease, so parallel PRs don't collide. Each lease is a small PR with a guard test (node --test), and each needs 2 non-producer function PASSes + a GEMINI-GENERAL MATCH (new layout/controls, AO-032 §0).

| Lease | Scope | Files (owner writes only these, plus its own test) | Builder |
|---|---|---|---|
| MAP-1a | Top command bar: activity pills (Shore · Boat · Rivers & Lakes · Crab · Clam) + Live Now / Species & Seasons switch; URL ?activity=&view= + localStorage.st_activity sync; activity → layer-visibility map | new site/map-modes.js, new site/map-modes.css, a single include line in site/map.html | CLAUDE-MAP-1A |
| MAP-1b | Permanent fail-closed #map-legend: one row per mark type actually on screen, with distinct shape + glyph; hidden entries for layers that are off or failed | new site/map-legend.js, new site/map-legend.css, a single include line in site/map.html | GEMINI-IDE (Antigravity) |
| MAP-1c | Consolidated controls: one theme control (top bar), one Layers place, one bottom-right stack (zoom, locate, reset); footer links out of the map Left Panel | site/app.css control-stack rules, site/app.js control wiring only | after 1a/1b merge (to avoid conflicts) |
| MAP-1d | Plain-English layer names (the list in Section A); agency name kept as small print + source link | layer label strings only (site/app.js labels, site/soundings.js label) | CLAUDE-MAP-1A, second PR |
| UL-1 | 4 skill presets (First Day Out · Weekend Warrior default · Seasoned · Pro/Guide) per AO-029.1 §2 | new site/map-skill.js | after MAP-1a |

### Fences
- Nothing fake: every mark in the legend names its data source. Layers that failed or are off show no legend row (fail closed).
- No feature removal: consolidating controls is fine; deleting a capability is not. Anything retired (e.g. the Depth bands row) needs Joe's OK, so flag it in #207 first.
- Planning only, not navigation. $0. Never touch site/sw.js. Performance: new JS lazy, under 15 KB each; /map first paint must not regress (EVOLVE speed rule).
- Wrong data: the ±1 h slack band is removed by #198 / #187 (MATCHed and merging).
