# REPORT A — Recon data, batch A (checked 2026-12-23)

Spots come from official sources only (WDFW GIS/pages, county/city, Tacoma Power, PSE, USFS). `angler_leads` are NWFR posts, paraphrased, kept apart and marked corroborated/unverified. Coordinates are from GIS records or official pages; `coords_needed: true` where none.

## Lake Washington (`lake-washington`)
- Spots: 32 — boat-launch 4, pier/dock 27, shore 1; 1 need coords
- Species (WDFW): Coastal cutthroat trout, Smallmouth bass, Largemouth bass, Yellow perch, Black crappie, Chinook salmon, Coho salmon, Sockeye salmon, Kokanee, Steelhead (juveniles protected), Pumpkinseed, Rock bass, Green sunfish, Brown bullhead, Bluegill, Rainbow trout, Common carp, Tench, Peamouth, Largescale sucker, Northern pikeminnow, Longfin smelt (landlocked)
- Intel: 6 dated official notes · Angler leads: 7 (6 corroborated)
- Gaps: Rainier Beach launch coordinates not in WDFW GIS. Stan Sayres also has a ramp (Seattle Parks) but no ramp point was retrieved; pier point used. Two Kirkland piers (WDFW sites 10410, 10418) have no park name in source. Seattle Parks GIS (launch/pier layers) unreachable from this environment. No official bathymetry contours for this lake in WDFW layer; Ecology bathymetry service blocked (403). Reddit/YouTube not readable here; angler leads are from NWFR only.

## Lake Sammamish (`lake-sammamish`)
- Spots: 2 — boat-launch 1, pier/dock 1; 0 need coords
- Species (WDFW): Coastal cutthroat trout, Smallmouth bass, Yellow perch, Largemouth bass, Brown bullhead, Kokanee (closed), Pumpkinseed, Chinook salmon, Coho salmon, Sockeye salmon, Signal crayfish
- Intel: 4 dated official notes · Angler leads: 5 (1 corroborated)
- Gaps: No WDFW bathymetry for this lake. 'Water tester' and 'Fart Hole' are angler nicknames with no official location. Smallmouth depth pattern comes from one prolific poster (low independence).

## Lake Stevens (`lake-stevens`)
- Spots: 5 — boat-area 1, boat-launch 1, pier/dock 3; 0 need coords
- Species (WDFW): Kokanee, Rainbow trout, Coastal cutthroat trout, Largemouth bass, Smallmouth bass, Yellow perch, Brown bullhead, Black crappie
- Intel: 3 dated official notes · Angler leads: 4 (1 corroborated)
- Gaps: Davies Park boat launch coordinates not separately sourced. NWFR reports for this lake are mostly 2020–2022; few newer posts.

## American Lake (`american-lake`)
- Spots: 6 — boat-area 2, boat-launch 2, pier/dock 1, shore 1; 2 need coords
- Species (WDFW): Kokanee, Rainbow trout (stocked), Coastal cutthroat trout, Largemouth bass, Smallmouth bass, Yellow perch, Rock bass, Brown bullhead, Pumpkinseed
- Intel: 3 dated official notes · Angler leads: 5 (2 corroborated)
- Gaps: American Lake Park launch and Harry Todd Park have no coordinates from an official GIS here. Kokanee and perch leads each rest on one main poster. 'Hospital' = VA American Lake campus shoreline per angler; not mapped.

## Spanaway Lake (`spanaway-lake`)
- Spots: 3 — boat-launch 1, pier/dock 1, shore 1; 1 need coords
- Species (WDFW): Rainbow trout (stocked), Largemouth bass, Smallmouth bass, Rock bass, Yellow perch, Pumpkinseed, Brown bullhead, Black crappie
- Intel: 4 dated official notes · Angler leads: 4 (2 corroborated)
- Gaps: Spanaway has no WDFW access or WDFW shore-site points; coordinates are county map markers. Angler posts are mostly 2015–2019 (older than 3 years).

## Lake Cushman (`lake-cushman`)
- Spots: 4 — boat-launch 1, shore 3; 3 need coords
- Species (WDFW): Coastal cutthroat trout, Kokanee, Bull trout/Dolly Varden (no take), Landlocked chinook (no salmon fishing)
- Intel: 2 dated official notes · Angler leads: 4 (2 corroborated)
- Gaps: No WDFW access sites, shore sites or bathymetry for Cushman; launch coordinates need Tacoma Power/Skokomish source. Angler posts mostly 2013–2017; only 2 posts since 2023. Lake Cushman Resort launch mentioned by anglers only.

## Lake Shannon (`lake-shannon`)
- Spots: 2 — boat-launch 1, shore 1; 2 need coords
- Species (WDFW): Kokanee, Coastal cutthroat trout, Brook trout, Bull trout/Dolly Varden (closed)
- Intel: 2 dated official notes · Angler leads: 4 (0 corroborated)
- Gaps: No coordinates for the PSE launch or day-use park from an official GIS. Only 15 angler posts total, latest 2020; no posts in last 3 years. No bathymetry source.

## Baker Lake (`baker-lake`)
- Spots: 5 — boat-area 1, boat-launch 4; 2 need coords
- Species (WDFW): Sockeye salmon, Kokanee, Rainbow trout, Bull trout (no take), Mountain whitefish
- Intel: 3 dated official notes · Angler leads: 5 (2 corroborated)
- Gaps: USFS points are campground centroids, not ramp-exact. Kulshan launch and 'five west-shore launches' (PSE) lack coordinates. Noisy Creek, Sandy Creek, north end are not mapped as polygons by any official source.

## Riffe Lake (`riffe-lake`)
- Spots: 7 — boat-launch 4, shore 3; 3 need coords
- Species (WDFW): Landlocked coho, Landlocked chinook, Rainbow trout, Coastal cutthroat trout, Smallmouth bass, Largemouth bass, Black crappie, Bluegill, Brown bullhead, White sturgeon, Brown trout (occasional)
- Intel: 4 dated official notes · Angler leads: 5 (1 corroborated)
- Gaps: Kosmos and Taidnapam North launch coordinates not in an official GIS here. No bathymetry source. Whether WDFW 'Kosmos' access sits on Riffe shoreline is inferred from name/location only.

## Totals
boat-area 4, boat-launch 19, pier/dock 33, shore 10

## Method notes
- Pier names (King County lakes) come from King County Parks polygons nearest the WDFW Shore Fishing Site point; `name_basis` records how.
- USFS launch points are campground centroids, not ramp-exact.
- Boat-area points for Lake Stevens / American Lake = centroid of deepest WDFW bathymetry contour.
- Not reachable here: Ecology bathymetry (403), Seattle Parks GIS, Reddit, direct curl to wdfw.wa.gov (pages read via fetch tool).
- washingtonlakes.com / NWFR text not copied; leads are ≤12-word paraphrases with post URLs and dates.