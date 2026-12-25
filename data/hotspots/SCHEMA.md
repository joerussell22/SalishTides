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
  "footprint": {"type": "Polygon", "coordinates": [...]},  // the named feature only: the chart's sea-area polygon, or ONE
                                           //   connected piece of BlueTopo ground that holds the pin (Polygon; MultiPolygon
                                           //   only where the chart draws one feature as several polygons). Written by
                                           //   scripts/build_hotspot_footprints.py, never drawn by hand
  "footprint_source": "...",               // must name BlueTopo or ENC: band, extent the sources give, depths inside
  "footprint_method": "bathymetry",        // bathymetry (BlueTopo 8 m) | chart (NOAA ENC sea area / depth areas) | approximate
  "footprint_origin": {"method": "bluetopo_feature", "source": "NOAA OCS BlueTopo", "band_ft": [18, 120],
                        "neck_cut_m": null, "patches_dropped": 0, "pin": null},
                                           // how the outline was made, for the app and the check: bluetopo_feature (a complex's
                                           //   own piece) | bluetopo_piece (a sub-hole's piece of its complex's ground) |
                                           //   enc_seaare {names, cells, scale_bands} | enc_depth_areas (traced by hand) |
                                           //   none {why} (approximate); pin "ashore" when the pin is a landmark on land
  "footprint_area_km2": 14.25,
  "footprint_depth_ft": [22, 111],         // BlueTopo depths inside the outline, 5th-95th percentile (null for chart-only)
  "approx_radius_nm": null,                // only when there is no footprint: circle radius, labeled "approximate area"
  "fish_water": {"type": "MultiPolygon", "coordinates": [...]},
                                           // the FISH WATER: a thing apart from the outline (Round 3, issue #79). Water in the
                                           //   hole's prime depth band within 2 nm of the outline, flat bottom on a bank or a
                                           //   shelf. null where there is none. Written by scripts/build_fish_water.py.
  "fish_water_label_at": [-122.71, 48.12],  // where the map puts "Fits the profile: ..."
  "fish_water_profile": {"band_ft": [85, 120], "flat": true, "slope_ft_per_nm": 80, "reach_nm": 2},
  "fish_water_area_km2": 1.08,
  "fish_water_source": "...",              // must name BlueTopo: band, flatness, reach
  "structure_type": "bank",                // bank | shelf | headland_eddy | gravel_bar | drop_off | reef | corridor | ridge | rock_pile
  "summary": "One or two plain sentences: what is under the water and why fish are there.",
  "summary_src": [3],
  "prime_depth_band_ft_mllw": [90, 130],   // [min, max] bottom depth to fish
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

## Fish water (`scripts/build_fish_water.py`)

The outline is the named feature; the fish water is another thing with another look, and the two are never
merged (Round 3, issue #79). For every hole it is the water within 2 nm of the outline (of the pin, for a hole
with no outline) whose BlueTopo depth is in the hole's published prime depth band. Where the hole's
`structure_type` is `bank` or `shelf`, only the flat part of that band is kept: bottom slope, from 200 m means,
of 80 ft per nautical mile or less. A drop-off, a ridge, a reef or a rock pile takes the whole band, because
flat is not what it is fished for. A hole with no band (closed water) has none, and the source says so.
Patches under 0.05 km² are left out; outlines are simplified to about 24 m.
`scripts/check_hotspot_outlines.py` checks all of it. The build moves each hole's fish-water outline to
`site/data/fish_water.json`, fetched the first time a card asks for it, and leaves `fish_water: {km2, label}` on
the hole. On the map it is a hatch with the label "Fits the profile: 85–120 ft, flat bottom", on only from the
card's button, and it goes away with the card.

## Area footprints (`scripts/build_hotspot_footprints.py`)

Every hole is shown as an outline, not a dot, and the outline is the named feature only (Round 3, issue #79).
A hole is never a depth band in a box, and the fishing band is not the outline (that is the separate fish-water layer).

1. A hole whose own name is a named sea area on the NOAA ENC (`data/enc/seaareas.geojson`, written by
   `scripts/enc_seaareas.py`) takes that polygon as the chart draws it: `footprint_method: "chart"`,
   `footprint_origin.method: "enc_seaare"`. The chart may draw one feature as several polygons, and a guide's
   pin may lie off it (on a slope, or at a buoy): the check counts those, it does not fail them.
2. Otherwise the ONE connected piece of BlueTopo ground (8 m, feet below MLLW) from the shallow limit (18 ft,
   or 0 for a rock or reef) down to the feature's base depth, inside the area its sources describe (the `SPECS`
   table in the script: a circle, ellipse, box, corridor or shore strip, with its `why` quoted in
   `footprint_source`). Other patches are dropped and counted (`patches_dropped`); a neck narrower than `neck`
   is cut first. A pin that stands ashore (a landmark, such as a wreck on the beach) seeds the nearest water and
   says so (`footprint_origin.pin: "ashore"`).
3. A sub-hole (`footprint_origin.method: "bluetopo_piece"`) gets the one piece of its complex's ground inside its
   own described area that holds its own pin, with a band of its own where its source gives one. A sub-hole whose
   pin lies off the ground its source describes has no outline: `footprint_method: "approximate"` with
   `approx_radius_nm`, drawn as a dashed ring.

Constance Bank keeps the one hand-traced outline (`enc_depth_areas`): the chart only labels it and BlueTopo has
no data there. Freshwater Bay is named for the bay but is the water off its mouth: `SPECS` says `enc=[]` and the
file records `footprint_origin.not_charted`.
Run it with a Python that has numpy and scipy, then the build. `scripts/check_hotspot_outlines.py` (plain
Python, a CI step) fails any outline that is not one piece holding its pin or the chart's own polygon, any
BlueTopo outline that carries a charted name, and any hole with both an outline and a ring radius.
On the map: the open card's outline is drawn once and the map fits to it (a sub-hole's card shows its own
outline); with the Hotspots layer on, every complex's outline shows faintly from zoom 11 (no labels).
Planning only, not for navigation.
- The build adds `nearest_current_station` (nearest in `data/current_stations.csv`, with distance)
  and `nearest_launches` (3 nearest in `data/places.csv`, straight-line nm, low-tide or hazard notes
  from `data/launch_details`).
- Species ids should match `data/species` (`chinook`, `coho`, `pink`, `chum`, `sockeye`, `halibut`, `lingcod`)
  or be one of `rockfish`, `flatfish`, `squid`.
