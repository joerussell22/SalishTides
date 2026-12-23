# site/tiles

## depth_bands.pmtiles

Vector tiles (PMTiles v3, zoom 8–14) with two layers for Puget Sound, Marine Areas 9–11
(lon -122.80 to -122.25, lat 47.25 to 48.20):

- `bands`: depth-band polygons with `min_ft` and `max_ft` (feet below MLLW):
  0–30, 30–60, 60–90, 90–120, 120–200, 200–300, 300+ (`max_ft` = 9999 for the open-ended band).
- `contours`: lines every 30 ft, with `depth_ft` (feet below MLLW).

**Source:** NOAA Office of Coast Survey, BlueTopo (National Bathymetric Source), public AWS bucket
`noaa-ocs-nationalbathymetry-pds`, 101 4 m tiles from tile scheme
`BlueTopo_Tile_Scheme_20261222_195712`, resampled to a 16 m grid (average), sieved, polygonized
and simplified (~8 m tolerance).

**License:** U.S. Government work from NOAA, public domain. Credit: "NOAA OCS BlueTopo".

**Vertical datum:** feet below MLLW. The BlueTopo tiles for this area come in NAVD88 (NOAA
converted the MLLW surveys with Vyperdatum). We convert back to MLLW using the NAVD88-minus-MLLW
offsets published by NOAA CO-OPS (tidal epoch 1983–2001), interpolated by latitude:
Tacoma 9446484 = 0.729 m, Seattle 9447130 = 0.715 m, Everett 9447659 = 0.620 m (held constant
north of Everett). The offset varies by about 0.1 m (0.36 ft) across the area, which is small
next to a 30 ft band. We did not run VDatum grids, so near band edges, treat a depth as ±1 ft.

**As of:** 2026-12-23 (BlueTopo tiles delivered through 2026-12-11).

**Not for navigation.** These depths come from a 16 m grid. Use them to plan where to fish, and
check official NOAA charts for navigation.

**Rebuild:** `python3.12 scripts/build_depth_bands.py` (needs GDAL Python bindings, numpy and
tippecanoe ≥ 2.17). Work files go in `../depthwork`, outside the repo. No GeoTIFFs are committed.
