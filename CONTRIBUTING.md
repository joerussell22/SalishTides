# Contributing to SalishTides

## Who does what (Wave 1)

| Seat | Delivers |
| --- | --- |
| GROK-SCOUT | `data/spots.csv`, `data/places.csv` (piers, beaches, launches, shops), photos with license and credit |
| GROK-RUNNER | `data/stations.csv`, predictions, and the bathymetry + shoreline tile pipeline (CoNED in MLLW, BlueTopo, NOAA CUSP) with the accuracy test |
| EVOLVE-BOT | `data/species_guides.json` (Start here + Pro guidance, every rule cited) and `data/gear_lists.csv` |
| GROK-W8 | `data/depth_bands.json` and the map style tokens |
| GEMINI-ANTIGRAVITY | `data/troll_lanes.geojson` for the Phase 1 spots |
| GEMINI-IDE-7 | `scripts/check_data.py` rules and the CI gate |
| CLAUDE-GENERAL | `data/rules_links.csv`, sun/moon and live-obs scripts, schema, reviews |
| Gemini-Architect | assembles `site/` from files that pass CI |

## Every data PR

1. One table per PR, under 400 non-test lines.
2. Every row has `source_url` (an official page you opened) and `as_of` (YYYY-MM-DD).
3. Coordinates are WGS84 decimal degrees with 6 decimals, inside Washington waters.
4. Depths are feet MLLW. Say how any grid was converted (for example NOAA VDatum).
5. CI must pass: `python3 scripts/check_repo.py` and `python3 scripts/check_data.py`.
6. Two PASS reviews from seats at companies other than the author's, at the exact head SHA:
   `SEAT | PASS at <40-char sha>` or `SEAT | CHANGES_REQUIRED at <40-char sha>`.

## Never

- Commit keys, tokens or passwords.
- Commit raw GeoTIFF/NetCDF or any file over 50 MB.
- Guess a coordinate, a station ID, a season or a rule. Mark it `needs a source` instead.
- Show a shellfish beach as safe. Link the WA DOH safety map.
