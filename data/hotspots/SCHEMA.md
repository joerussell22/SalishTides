# Hotspots and named holes (`hotspot_intel`)

One JSON file per hole complex: `data/hotspots/<spot_id>.json`. `scripts/build_hotspots.py`
checks every file and writes `site/data/hotspots.json`. A file or sub-hole that fails a check
is dropped with a warning, and the build carries on. `site/hotspots.js` reads the built file.

**Honesty rules (these decide what ships):**

- Coordinates, depths and boundaries come only from official data: NOAA ENC (the chart service
  that `site/app.js` uses), NOAA OCS BlueTopo (our depth grid), WDFW Recreational Marine Fishing
  Areas polygons and WAC text, or NOAA/WDFW notices. If a coordinate came off a guide's map, put
  `approx_from_guide_map` in `coord_source.method`, give an `uncertainty_nm`, and the app draws a
  circle labeled "approximate area".
- Tactics (tide plans, depths to fish, rigs, seasons) need a source in `sources[]`. Every text
  field takes a `src` list of source numbers. If the only source is a forum, the item gets
  `"verification_status": "forum_tip_unverified"`. If there is no source at all, leave it out.
- Do not copy wording from sources. Summarize in plain words. Never trace a guide's map.
- Every file says, and the app shows: **planning only, not navigation.**

## Top level (one complex)

```json
{
  "spot_id": "possession-point",            // kebab-case, same as the file name
  "name": "Possession Point & Possession Bar",
  "local_aliases": ["Possession", "Possession Bar", "The Bar"],  // what people type into search
  "parent_complex_id": null,               // null for a complex
  "kind": "complex",                       // complex | hole
  "marine_area": "9",                      // WDFW maNumber ("8-2", "9", "7", ...), checked by point-in-polygon
  "marine_area_source": "WDFW Marine_Areas/MapServer/3 point query, 2026-12-23",
  "border_alert": {                        // null if the nearest other Marine Area line is over 1 nm away
    "text": "The Marine Area 8-2 / 9 line runs from the south tip of Possession Point 110° true to a shipwreck on the mainland. North of it is 8-2, south of it is 9.",
    "line": [[-122.378766, 47.905496], [-122.328544, 47.893062]],  // [lon, lat], only from WDFW geometry
    "areas": ["8-2", "9"],
    "distance_nm": 0.3,                    // build recomputes from lat/lon to the line
    "src": [1, 2]
  },
  "lat": 47.896718, "lon": -122.385435,    // WGS84, 6 decimals
  "coord_source": {"method": "noaa_enc_feature", "detail": "Possession Point Lighted Bell Buoy 1, ENC US5SEAJL", "uncertainty_nm": 0.05},
  //   method: noaa_enc_feature | noaa_enc_depth | bluetopo_depth | wdfw_boundary_vertex |
  //           guide_coordinate_checked (a coordinate printed by a guide, checked on ENC/BlueTopo) | approx_from_guide_map
  "footprint": {"type": "Polygon", "coordinates": [...]},  // the hole's AREA (Polygon or MultiPolygon, lon/lat);
                                           //   written by scripts/build_hotspot_footprints.py, never drawn by hand
  "footprint_source": "...",               // must name BlueTopo or ENC: band, extent the sources give, depths inside
  "footprint_method": "bathymetry",        // bathymetry (BlueTopo 8 m) | chart (NOAA ENC sea area / depth areas) | approximate
  "footprint_area_km2": 14.25,
  "footprint_depth_ft": [22, 111],         // BlueTopo depths inside the outline, 5th-95th percentile (null for chart-only)
  "approx_radius_nm": null,                // when there is no footprint: circle radius, labeled "approximate area"
  "structure_type": "bank",                // bank | shelf | headland_eddy | gravel_bar | drop_off | reef | corridor | ridge | rock_pile
  "summary": "One or two plain sentences: what is under the water and why fish are there.",
  "summary_src": [3],
  "prime_depth_band": [90, 130],           // [min, max] bottom depth to fish (null if closed/none)
  "depth_unit": "ft_mllw_noaa",            // ft_mllw_noaa (NOAA ENC/BlueTopo/CoNED chart depths ONLY) | ft_sounder_wdfw (WDFW narrative ranges -> prints "ft (WDFW sounder depth)") | ft_sounder_guide (guide/charter sounder ranges) | null
  "depth_source": "BlueTopo: bar top 30-70 ft, east edge drops from 90 to 200+ ft within ~150 m; ENC US5SEAJK DEPARE 18-37 m",
  "fish_depth_note": "Optional: how deep to run gear (e.g. pinks suspended 30-60 ft over 300+ ft water).",
  "fish_depth_src": [3],
  "shore_access": {"text": "Optional, cited", "src": [5]},
  "combo_note": "Optional plain sentence about the hop",
  "bottom_composition": "sand, gravel, shells",   // from ENC SBDARE (Nature of surface) or a cited source; else null
  "bottom_source": "NOAA ENC US5SEAJK SBDARE (H-12053)",
  "flood_plan":  {"text": "...", "src": [3]},     // null when no source says
  "ebb_plan":    {"text": "...", "src": [3]},
  "slack_plan":  {"text": "...", "src": [4]},
  "prime_tide_phase": "flood",             // flood | ebb | slack | either | null — drives the "In phase now" badge in the card
  "nearest_current_station": {"id": "PUG1605", "name": "...", "distance_nm": 0.9},  // build fills/overwrites: true nearest in data/current_stations.csv
  "combo_hop_spot_ids": ["shipwreck-humpy-hollow"],  // other spot_ids (or sub-hole ids); build drops unknown ids
  "species_calendar": [                    // months 1-12; "run" = an id from data/runs.json when one fits
    {"species": "chinook", "months": [1,2,3,4,7,8,10,11,12], "run": "chinook-winter-blackmouth", "note": "...", "src": [3]}
  ],
  "rigs": ["flasher-hoochie-leader", "cut-plug-herring"],  // ids from data/rigs (build drops unknown ids)
  "rig_notes": {"text": "Optional cited gear specifics", "src": [5]},
  "nearest_launches": [],                  // build fills from data/places.csv (+ data/launch_details): name, nm straight line, marine_area, notes
  "extra_launches": [                      // optional: launches outside data/places.csv, each with a source and its own coordinate source
    {"name": "Mukilteo Lighthouse Park", "lat": 47.94875, "lon": -122.30626, "note": "...", "src": [6]}  // lat/lon may be null if no official coordinate
  ],
  "vessel_class": "small_boat",            // shore | small_boat | sound_18ft | offshore
  "chop_trigger": {"text": "Only from a source, or from physics stated plainly as general advice.", "src": []},
  "hazards": [{"text": "Ferry lane ...", "src": [7]}],
  "tips": [{"text": "Optional extra tip", "src": [5], "verification_status": "forum_tip_unverified"}],  // forum-only items carry their own tag
  "other_plans": [{"text": "Optional: mooching/eddy or other plan", "src": [3]}],
  "verification_status": "cited_local_guide",   // official | cited_local_guide | forum_tip_unverified
  "verification_notes": "What was checked against what (chart, BlueTopo, WDFW) and anything that disagreed.",
  "corrections": ["Draft said X; NOAA ENC/BlueTopo/WDFW shows Y."],   // optional, shown in the dossier
  "sub_holes": [ /* hole objects, below */ ],
  "sources": [
    {"n": 1, "title": "WAC 220-311-010 Marine area codes", "url": "https://...", "kind": "agency", "as_of": "2026-12-23"}
    // kind: agency | chart | guide | shop | magazine | news | forum
  ],
  "as_of": "2026-12-23"
}
```

## Sub-holes

Same fields as a complex (any can be omitted to inherit from the parent), plus:

```json
{
  "spot_id": "possession-tin-shed-drift",
  "parent_complex_id": "possession-point",
  "kind": "hole",
  "name": "Tin Shed Drift",
  "local_aliases": ["Tin Shed"],
  "lat": 47.8720, "lon": -122.4375,
  "coord_source": {"method": "approx_from_guide_map", "detail": "...", "uncertainty_nm": 0.3},
  "approx_radius_nm": 0.3
}
```

Sub-hole `src` numbers point into the parent's `sources[]`.

## Build checks (`scripts/build_hotspots.py`)

- Required: `spot_id` (matches the file name for a complex), `name`, `lat`/`lon` inside WA salt water
  (lat 46-49.1, lon -125.8 to -122), `coord_source.method` from the list above,
  `verification_status` from the list above, at least one source with an https URL.
- `src` numbers must exist in `sources`. Rig ids must exist in `data/rigs`, run ids in `data/runs.json`.
- An `approx_from_guide_map` coordinate must have `approx_radius_nm` (or `uncertainty_nm`).
- A `footprint` needs a `footprint_source` that names BlueTopo or ENC. Without one, the footprint is dropped.
  The build adds `bbox` ([west, south, east, north]) for each footprint; the app fits the map to it when the card opens.

## Area footprints (`scripts/build_hotspot_footprints.py`)

Every hole is shown as an area, not a dot. The script takes the extent the sources describe (the guide's
oval, "within half a mile of the buoy", "Mukilteo to the Shipwreck"), written in its `SPECS` table as a
circle, ellipse, corridor or shore strip, and keeps the water inside it whose BlueTopo depth (8 m,
MLLW) is in the hole's band. Canadian water has no BlueTopo, so there it uses NOAA ENC depth areas.
Land is cut with the NOAA ENC shoreline. If no grid gives an outline, the extent itself is kept and
marked `approximate` (dashed on the map). Hand-checked ENC sea-area outlines (`KEEP`) are left alone.
Run it with a Python that has GDAL and shapely (`../depthwork/venv/bin/python`), then the build.
On the map: the open card's area is filled and the map fits to it; with the Hotspots layer on, every
complex's area shows as a faint outline from zoom 11 (no labels).
- The build adds `nearest_current_station` (nearest in `data/current_stations.csv`, with distance)
  and `nearest_launches` (3 nearest in `data/places.csv`, straight-line nm, low-tide or hazard notes
  from `data/launch_details`).
- Species ids should match `data/species` (`chinook`, `coho`, `pink`, `chum`, `sockeye`, `halibut`, `lingcod`)
  or be one of `rockfish`, `flatfish`, `squid`.
