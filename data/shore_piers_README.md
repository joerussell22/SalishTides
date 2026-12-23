# data/shore_piers.csv: piers and shore spots added from the Gemini shore guide check

Checked 2026-12-23. Columns are the `data/shore_access.csv` format (PR #1), plus
`marine_area` and `info_url` so `scripts/build_places.py` can map them
(`shore_piers.csv` is read with default kind `pier`).

**What's in it:** 18 rows (16 piers, 2 beaches) in Marine Areas 9–13. None of them is in
`data/places.csv` or PR #1 as a pier or beach within 50 m.
- Coordinates come from WDFW GIS: the public fishing pier layer
  (`FP_Projects/MajorFishingArea/MapServer/1`) or the Major Fishing Area layer (`/2`).
  Each row's `source_url` is a query that returns that one record.
- Each point was checked against the best-scale NOAA ENC cell, the same `WA_ENCs.zip` that
  `scripts/build_depth_bands.py` uses. Each point is within 25 m of a charted
  pier/pontoon/bridge or within 50 m of the charted shoreline. The cell and distances are in
  `notes`.
- No seasons or limits are given as facts. Rows name the WAC section and link
  https://wdfw.wa.gov/fishing/regulations.
- Amenities are blank unless a primary page confirmed them.

## Claim check: "WA Legal Shore & Bank Fishing Access Guide" (Gemini-Architect, 2026-12-23)

**Totals: 24 CONFIRMED, 27 WRONG, 17 UNVERIFIED** (68 claims). The claims are grouped below. Tactics and
species claims in the guide (lures, "fish within 30 feet", run timing) are counted as one
UNVERIFIED group. None of them is used in app data.

### Licensing, cards, piers

| # | Guide claim | Verdict | Correct fact / source |
|---|---|---|---|
| 1 | License required at age 15+ | WRONG | Required for persons **16 or older** (RCW 77.32.470 fish; RCW 77.32.520 shellfish) |
| 2 | No license for common carp | WRONG | Only for carp in **Moses Lake or Vancouver Lake** (RCW 77.32.010(4)) |
| 3 | No license for crawfish | WRONG | Crawfish need a shellfish/seaweed license (RCW 77.32.520; eRegs license page) |
| 4 | No license for bullfrogs | CONFIRMED | RCW 77.32.010(1); eRegs license page |
| 5 | No license for relic shells | CONFIRMED | eRegs license page |
| 6 | CRC for salmon, steelhead, sturgeon, halibut, Puget Sound Dungeness crab | CONFIRMED | WAC 220-310-010, -020 |
| 7 | CRC required regardless of age | CONFIRMED | WAC 220-310-020 applies to every angler; youth get a free card (eRegs) |
| 8 | **"Public fishing pier exemption": no saltwater license needed for bottomfish on designated piers** | **WRONG** | No such exemption. RCW 77.32.470 requires a license for everyone 16+ fishing state waters. The WDFW pier page has no license exemption, only "obey all rules". What the WACs do have: (a) restricted waters within 100 yd of the Des Moines, Elliott Bay and Les Davis piers, and the Edmonds reef area, where fish may be taken only from the pier (WAC 220-311-020); (b) pier-specific salmon limits at the Fox Island pier (WAC 220-313-060(11)(h)) |
| 9 | CRC needed if *retaining* salmon/crab | WRONG (detail) | A card is needed to **fish for** or possess salmon, steelhead, sturgeon, halibut or PS Dungeness crab (WAC 220-310-020) |
| 10 | Don't hard-code seasons; use WDFW regs and emergency rules | CONFIRMED | Matches the repo rule; https://wdfw.wa.gov/fishing/regulations |

### Parking passes

| # | Guide claim | Verdict | Correct fact / source |
|---|---|---|---|
| 11 | **Discover Pass mandatory at all State Parks, WDFW water access sites and DNR lands** | **WRONG** | At WDFW sites, a Vehicle Access Pass **or** a Discover Pass works. State Parks and DNR take only the Discover Pass. A pass is needed to park or drive on the land, not to walk in (RCW 79A.80.020, .040; eRegs) |
| 12 | Fort Flagler, Fort Worden, Deception Pass need a Discover Pass | CONFIRMED | State Parks (RCW 79A.80.020); park page lists Discover Pass fees |
| 13 | Luhr's Landing needs a Discover Pass | WRONG | WDFW site: Discover Pass **or** VAP (the guide itself says so in section 3) |
| 14 | VAP comes with annual hunting/fishing licenses | CONFIRMED | Issued with combination, saltwater or freshwater fishing licenses, and with hunting, trapping and watchable-wildlife licenses (RCW 79A.80.040) |
| 15 | VAP valid only on WDFW lands | CONFIRMED | RCW 79A.80.040(1) |

### Closures and hazards

| # | Guide claim | Verdict | Correct fact / source |
|---|---|---|---|
| 16 | Saltar's Point Conservation Area (Steilacoom, MA 13) closed to all harvest | CONFIRMED | "Saltar's Point Beach Conservation Area". It covers the Town of Steilacoom tidelands between Montgomery St and Martin St and the water column above them (WAC 220-303). No fish, shellfish or wildlife may be taken (WAC 220-305-080(1)). WDFW beach page 280031 |
| 17 | **Minter Creek: 1,000-ft radius of the mouth, seasonal, to protect fall runs** | **WRONG** | The 1,000 ft is measured from the **outer oyster stakes** at the mouth. That area is closed to **salmon angling** Apr 16–Sep 30 (WAC 220-313-020(2)). Channels in exposed tidelands at the mouth are closed to fishing (WAC 220-313-060(11)(d)). The stated purpose is not in the rule |
| 18 | Toliva Shoal: 500 yd of the buoy closed Jun 16–Apr 30 | CONFIRMED | WAC 220-310-030(26) covers food fish, and the area is also closed to rockfish year-round. WAC 220-312 saltwater rules cover game fish |
| 19 | Toliva closure is "to prevent encounters with fragile localized stocks" | UNVERIFIED | No rationale is given in the WAC |
| 20 | Days Island: octopus harvest prohibited | CONFIRMED | WAC 220-330-090(7)(f) (one of 7 closed areas, plus all of MA 12) |
| 21 | Days Island is in MA 11 (Tacoma) | WRONG | South of the Narrows Bridge, so **MA 13** (WAC coordinates against the WDFW marine-area polygons) |
| 22 | Bowman Bay pier closed indefinitely | CONFIRMED | State Parks Deception Pass page: "closed indefinitely" for unsafe conditions. Demolition contract NW-C3716 (Addendum 1, 2026-06-29) |
| 23 | Cause is "catastrophic piling deterioration" | UNVERIFIED | Parks says only "unsafe conditions" |
| 24 | Shore fishing still allowed on the rocky benches next to the pier | UNVERIFIED | — |

### Pier table

| # | Guide claim | Verdict | Correct fact / source |
|---|---|---|---|
| 25–38 | Coordinates for the 14 piers (Edmonds through Cornet Bay) | WRONG ×14 | Every point is **130 m to 2.8 km** from the WDFW pier GIS point. Fox Island is 2.8 km off; Waterman 1.9 km; Illahee 1.2 km and 300 m out in the water; Les Davis 750 m. Correct points are the WDFW GIS points used in PR #1 and in this file (Spokane St Bridge: 47.571684, -122.344274) |
| 39 | Luhr's Landing 47.10093, -122.72749 | CONFIRMED | Within 2 m of the WDFW water-access point (PR #1 row) |
| 40 | Elliott Bay pier presented as fishable in summer/fall | WRONG | **Closed since 2016**. Replacement is unfunded in the 2025–27 budget (WDFW Elliott Bay pier page) |
| 41 | Edmonds pier has an underwater artificial reef | CONFIRMED | WAC 220-311-020(2)(b). Fish only from the pier inside the reef/breakwater area. Next to Brackett's Landing Conservation Area (WAC 220-303) |
| 42 | Spokane St Bridge is a public fishing spot | CONFIRMED | WDFW pier GIS PierID 41 |
| 43 | Fox Island pier: 1453 Ozette Dr, open 7 AM–dusk | CONFIRMED | PenMet Parks; WDFW pier page |
| 44 | Fox Island pier: ADA, concrete, hand-carry launch | CONFIRMED | PenMet Parks |
| 45 | Fox Island pier is "100 feet" | UNVERIFIED | PenMet gives "1,200 square foot" |
| 46 | Fox Island "July 1–Sept 30 specific salmon gear rules" | WRONG | The pier has its own salmon **limits** in every period (2 salmon, up to 1 Chinook). Jul–Sep adds a Chinook minimum size. These are not gear rules (WAC 220-313-060(11)(h)) |
| 47 | Illahee "Community Dock" | WRONG | WDFW names are Illahee City Pier (PierID 29) and Illahee State Park Pier (PierID 31) |
| 48 | Pier amenities (cleaning stations, rod holders, tire reef, T-head, "modern replacement" Cornet Bay dock) | UNVERIFIED | — |

### Beaches

| # | Guide claim | Verdict | Correct fact / source |
|---|---|---|---|
| 49 | Salsbury Point County Park is MA 12 | WRONG | WDFW Major Fishing Area layer: **MA 9** (north of the Hood Canal Bridge) |
| 50 | Possession Point reachable on foot for shore casting | UNVERIFIED | WDFW lists "Possession Point/Bar" as **Boat Access Only** |
| 51 | Luhr's Landing managed by WDFW; Discover Pass or VAP | CONFIRMED | WDFW water access 1646 (PR #1) |
| 52 | Luhr's ADA loading platform, 5 mph channel | UNVERIFIED | WDFW page per PR #1: "Fishing platforms: None" |
| 53 | Hoodsport: stay outside the hatchery-mouth markers | CONFIRMED | Inside the 2 yellow buoys at Finch Creek is closed, except the ADA site for designated-harvester wheelchair users (WAC 220-313-060(10)(b)(vii); WAC 220-310-030(23)) |
| 54 | Chico Creek "strict barbless and anti-snagging rules" | UNVERIFIED | Not found for the marine side. The marine rule that does apply: tideland channels below the mouth are closed Jul 1–Dec 31 (WAC 220-313-060(8)(o)). Same rule for Gorst Creek |
| 55 | Gorst Creek is MA 10 | CONFIRMED | Sinclair Inlet, in WDFW's MA 10 polygon |
| 56 | Navigability "bolt of shingles" test | UNVERIFIED | No primary source checked; not used in the app |
| 57 | No bank-walking above OHWM on private land | UNVERIFIED | No primary source checked; app notes say only "respect private tidelands" |
| 58 | Species, tactics, run-timing claims (all rows) | UNVERIFIED | Not used in data |
| 59–61 | Olson's Point (MA 5), Deception Pass beaches, Foulweather Bluff access | UNVERIFIED | Out of the MA 9–13 scope, or no public-access source found; not added |

### Data section

| # | Guide claim | Verdict | Correct fact / source |
|---|---|---|---|
| 62 | data/places.csv has 492 rows (91 launch, 26 pier, 375 beach) | CONFIRMED | Counted |
| 63 | data.wa.gov baxp-it9f = WDFW Puget Sound Creel Reports | CONFIRMED | data.wa.gov API |
| 64 | data.wa.gov 6fex-3r7d = WDFW Fish Plants | CONFIRMED | data.wa.gov API (not "real-time telemetry") |
| 65 | Ecology Coastal Atlas and WDFW Water Access layers are the base data | CONFIRMED | They are the sources of places.csv and PR #1 |
| 66–68 | Map UI items: basemap, clustering at zoom 13.5, bottom sheet | UNVERIFIED | Design suggestions, not facts |

**Left out of the guide:** Lincoln Park, Carkeek, Discovery Park/West Point and Golden Gardens
are Seattle city-park **marine preserves**. Finfish may be taken by hook and line, but nothing
else may be removed from the intertidal zone (WAC 220-305-080(2)(f)). Three Tree Point,
Redondo, Les Davis, the Alki/Seacrest coves and Deception Pass are also octopus closed areas
(WAC 220-330-090(7)).

## Reconciliation notes

**Not added because they already exist** (WDFW pier / data/places.csv row):
- Indianola Pier / "Indianola Dock" (35 m)
- Illahee City Pier / "Illahee Pier" (14 m)
- Crystal Springs Public Fishing Pier / "Point White Dock" (4 m; **name conflict**)
- Tramp Harbor Pier / "Tramp Harbor" and "Tramp Harbor Fishing Pier" (5 m, 14 m; **duplicate rows already in places.csv**)
- Port Townsend City Dock / "Pope Marine Park" (3 m; name conflict)
- Evergreen Park Boat Ramp / launch "Evergreen Rotary Park" (same facility)
- Tacoma Narrows / "Tacoma Narrows Park"
- Kennedy Creek / Kennedy Creek tideland rows
- Faye Bainbridge Park / "Fay Bainbridge Park"
- Salsbury County Park / launch "Salsbury Point County Park"
- Hoodsport / "Hoodsport Hatchery" and "Hoodsport Marina"
- Luhr's Beach Dock (CLOSED) / PR #1 Luhr's Landing

**Rows near a different kind of existing row** (kept and noted in `notes`): Brownsville Dock
is 11 m from a launch row, and Port Orchard Marina Dock is 12 m from a beach row. Pleasant
Harbor Dock, Fort Worden MSC Dock, Northwest Maritime Center Pier, Silverdale Pier, Manchester
Boat Dock and Suquamish Dock sit beside launch or beach rows for the same park.

**Flagged, not added:**
- Chico Creek: the WDFW Major Fishing Area point is 185 m inland of the ENC shoreline.
- Hoodsport: the WDFW point is 74 m off the ENC shoreline.
- Out of scope: Bowman Bay (closed), Cornet Bay and the other MA 8-1/8-2 piers (Clinton, Mukilteo, Langley, Everett, Kayak Point, Oak Harbor, Coupeville), and Olson's Point (MA 5).

**PR #1 overlaps with data/places.csv** (same feature, two rows once both are merged): Des Moines
(23 m), Les Davis
(13 m), Fox Island (16 m), Union Wharf (21 m), Waterman (6 m), Harper (6 m). `build_places.py` dedupes only on exact name plus rounded coordinates, so these
would show twice.

**PR #1 rows that fail the 50 m shoreline check:** Fort Casey 97 m, Point No Point 78 m,
Picnic Point 127 m, Dash Point SP 62 m, Dosewallips 127 m, Scenic Beach 116 m, Belfair 55 m,
Tolmie 60 m, Penrose Point 122 m.

## Sources
- RCW 77.32.010, 77.32.470, 77.32.520, 79A.80.020, 79A.80.040: https://app.leg.wa.gov/RCW/
- WAC 220-302, 220-303, 220-305-080, 220-310, 220-311-020, 220-312, 220-313, 220-330: https://app.leg.wa.gov/wac/
- WDFW: fishing piers, Elliott Bay pier, Fox Island pier, conservation areas, Saltar's Point beach 280031 (https://wdfw.wa.gov/places-to-go/…)
- WDFW GIS: https://geodataservices.wdfw.wa.gov/arcgis/rest/services/FP_Projects/MajorFishingArea/MapServer (layers 1, 2)
- WA State Parks: Deception Pass page; Bowman Pier Demo Addendum 1 (NW-C3716)
- PenMet Parks: https://penmetparks.org/parks/fox-island-fishing-pier/
- eRegulations license info: https://eregulations.com/washington/fishing/license-information
- NOAA ENC: https://charts.noaa.gov/ENCs/WA_ENCs.zip (cells listed per row)
