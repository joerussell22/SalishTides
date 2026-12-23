# site/tiles

## depth_bands.pmtiles

Vector tiles (PMTiles v3, zoom 8–15, 36.0 MB; the map overzooms to 17) with two layers:

- `bands`: depth-band polygons with `min_ft` and `max_ft` (feet below MLLW):
  0–30, 30–60, 60–90, 90–120, 120–200, 200–300, 300–400, 400+ (`max_ft` = 9999 for the open-ended band).
- `contours`: lines every 30 ft, with `depth_ft` (feet below MLLW). They are the same lines as the band edges.

**Coverage (US waters only; BlueTopo has no Canadian data):**

- Sound: Marine Areas 9–11, Admiralty Inlet south to Tacoma (122.80–122.25 W, 47.25–48.20 N).
- Strait: Marine Areas 4–8 east of 124.80 W: the Strait of Juan de Fuca and its banks (Dallas, Eastern,
  Hein, Middle, McArthur, Partridge, Salmon), the San Juans, Rosario Strait, Bellingham Bay and
  Skagit/Saratoga (124.80–122.20 W, 47.95–48.85 N, outside the Sound box).
- No bands on land, on ground that dries at MLLW, in Lake Union, Salmon Bay, the Ship Canal or
  Lake Washington (their levels are set by the Ballard Locks, so an MLLW depth means nothing there),
  or where NOAA rates its own depth uncertainty above 10 m (see below).

### Sources

- **Depths:** NOAA Office of Coast Survey, BlueTopo (National Bathymetric Source), public AWS bucket
  `noaa-ocs-nationalbathymetry-pds`, 279 4 m tiles from tile scheme `BlueTopo_Tile_Scheme_20261222_195712`
  (tiles delivered through 2026-12-11). Band 1 = elevation, band 2 = NOAA's uncertainty.
- **Shoreline:** NOAA Electronic Navigational Charts, `https://charts.noaa.gov/ENCs/WA_ENCs.zip`
  (no key), land areas (`LNDARE`, the charted coastline, about MHW) from 196 cells. At each spot we use
  the largest-scale cell that covers it: US5 harbour cells (1:12,000–1:22,000) first, then US4
  (1:45,000), then US3. Cell editions and update dates are in `../depthwork/ref/land.gpkg.json` after a build.
- **Tidal datum:** NOAA CO-OPS tidal datums (epoch 1983–2001), NAVD88 minus MLLW at the 16 stations
  that have a NAVD88 tie, listed in `scripts/build_depth_bands.py` (`STATIONS`).

**License:** U.S. Government works (NOAA), public domain. Credit: "NOAA OCS BlueTopo; NOAA ENC".

### Method

1. Each 8 m cell is the plain mean of the native 4 m BlueTopo cells under it (2×2, on the same grid,
   so nothing shifts).
2. **NAVD88 → MLLW.** The BlueTopo tiles here come in NAVD88 (NOAA converted the MLLW surveys with
   Vyperdatum). We convert back with the CO-OPS station separations, interpolated linearly between
   stations (Delaunay triangles; nearest station outside them):
   `depth_ft_below_MLLW = -(elevation_NAVD88_m + separation_m) × 3.28084`.
   The separation is 0.10–0.26 m in the Strait and San Juans and 0.58–0.73 m from Everett to Tacoma.
   The old build held 0.62 m north of Everett. That was 0.24 m (0.8 ft) too much at Port Townsend, and
   it would have been about 0.5 m (1.5 ft) too much in the Strait.
3. **Band edges are the MLLW depth lines.** The polygons come straight from marching-squares contours
   of the 8 m grid at 0/30/60/90/120/200/300/400 ft (GDAL contour, polygon mode). Edges are interpolated
   between cell centres, with no pixel steps, no blur and no feathering. The 30 ft contour lines come from
   the same grid, so they lie on the band edges.
4. **Specks.** Polygons and holes under 2×2 cells (256 m²) are removed. A hole is filled with the band
   around it. Edges are simplified as one shared coverage with a 2 m tolerance (a quarter of a cell), so
   neighbouring bands keep the same edge.
5. **Clip to water** with the ENC land and the lake mask. This runs after simplification, so smoothing
   can't push a band onto land.
6. **Uncertainty gate.** No band where BlueTopo's own uncertainty is above 10 m (more than a band). This
   is interpolated filler, mostly on the Canadian side of the Strait: 3.7% of data cells in the Sound,
   15% in the Strait.
7. **tippecanoe** z8–15 (`--detect-shared-borders --no-simplification-of-shared-nodes
   --no-tiny-polygon-reduction-at-maximum-zoom`, no feature dropping). At z15 one tile unit is about 0.3 m.

### Measured accuracy (2026-12-23)

Measured in 5×5 km windows at Point No Point, Possession Bar, Jefferson Head, Elliott Bay and
Point Defiance (Sound), and at Dallas, Eastern, Hein, Partridge, McArthur, Middle, Salmon and Midchannel
Banks plus Freshwater Bay (Strait). Tiles are decoded at the zoom shown. Scripts:
`../depthwork/measure.py` and `../depthwork/eval_grid.py`.

| Check | Old build (16 m, z14) | This build (8 m, z15) |
|---|---|---|
| Band area over ENC land, Sound windows | 2.45 km² (2.6% of band area) | 781 m² (0.001%) |
| Farthest a band reaches onto land | 334 m (95th percentile 128 m) | 0.3 m (tile coordinate rounding) |
| Band edge vs the 8 m MLLW depth line, median / 95th pct | 3.7 m / 10.9 m | 0.3 m / 1.4 m |
| Band edge vs the chart's own depth contours (30/60/120/300 ft), Sound, median / 95th pct | 11.2 m / 43 m | 11.4 m / 46 m |
| Same, Strait banks (US4 1:45,000 charts) | not covered | 23 m / 96 m |

**Why the edges don't sit on the chart's contour lines.** Charts are drawn shoal-biased on purpose:
contours and soundings are generalised toward the safe, shallow side. BlueTopo agrees. Along the
chart's own 30 ft line, the surveyed depth is 31–36 ft (median per site). Along its 60 ft line it is
62–66 ft, and along its 120 ft line 124–133 ft. Charted soundings are 0.2–3.9 ft shallower than the
8 m grid (median per site, 40–1,700 soundings each). The gap is largest on rough banks and steep
edges. So the chart contours sit about 10–50 m into deeper water than the surveyed line, and our bands follow
the survey.

**Vertical uncertainty (95%).** This is NOAA's BlueTopo uncertainty band, median / 95th percentile
of the cells in each band:

| Band (ft) | Sound | Strait |
|---|---|---|
| 0–30 | 1.0 / 5.3 m | 1.1 / 7.1 m |
| 30–60 | 0.1 / 1.4 m | 0.5 / 2.6 m |
| 60–90 | 0.2 / 1.6 m | 0.4 / 1.6 m |
| 90–120 | 0.2 / 1.7 m | 0.4 / 1.7 m |
| 120–200 | 0.3 / 2.2 m | 0.5 / 3.9 m |
| 200–300 | 0.5 / 2.7 m | 1.3 / 6.2 m |
| 300–400 | 1.2 / 3.3 m | 2.9 / 7.6 m |
| 400+ | 2.0 / 8.6 m | 3.8 / 9.6 m |

The NAVD88 → MLLW step adds about ±0.1 m (0.3 ft) near the tide stations. It adds up to about
±0.25 m (0.8 ft) in Admiralty Inlet and the eastern Strait. No station with a NAVD88 tie sits between
Port Angeles / NAS Whidbey (0.10–0.13 m) and Everett / Seattle (0.62–0.72 m), and we did not run
NOAA VDatum (its web API returned errors for Washington points). Near a band edge, treat a depth as
about ±1 ft in the Sound and ±2 ft in Admiralty Inlet, more in deep water. We show this in text, not by
blurring the edges.

**Not for navigation.** These are planning depths from an 8 m grid. Use official NOAA charts to navigate.

**Rebuild:** `python3 scripts/build_depth_bands.py [--region sound|strait|all] [--tile-only]`. Use a Python
that has the GDAL bindings, numpy, shapely ≥ 2.1 and scipy, for example a venv made with
`--system-site-packages`. It also needs tippecanoe ≥ 2.17. The first run downloads about 1.8 GB of
BlueTopo and 42 MB of ENC into `../depthwork`, outside the repo. A full build takes about 15 minutes
on 2 cores. No GeoTIFFs are committed.
