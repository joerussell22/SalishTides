# SalishTides

A static-first phone web app (PWA) for Puget Sound anglers. It turns NOAA tides and slack current, official bathymetry, wind and WDFW rules into one plain answer: is it worth going, and when?

**Status:** Wave 0 scaffold. Every number in the app comes from an official source and shows its time. For planning, not navigation.

## Layout

| Folder | What lives there |
| --- | --- |
| `site/` | The app the phone loads: HTML, CSS, JS, `manifest.webmanifest`, the service worker. Deployed to GitHub Pages as-is. |
| `site/data/` | Small JSON files the app reads with relative paths (`./data/...`). Built by `scripts/`, never hand-edited. |
| `site/tiles/` | Clipped Puget Sound PMTiles (each file under 50 MB). |
| `data/` | Gathered source tables (CSV / GeoJSON) with a source URL and as-of date on every row. |
| `tiles/` | Tile build recipes and manifests (no raw GeoTIFFs: those stay out of git). |
| `scripts/` | Build and refresh scripts (Python standard library first). |

## Rules (enforced by CI)

1. Relative paths only (`./data/`, `./tiles/`), so the site moves to any static host unchanged.
2. No secrets, keys or tokens anywhere. The app uses only keyless public data.
3. No raw rasters (`*.tif`, `*.tiff`, `*.nc`) in git, and no file over 50 MB.
4. Every gathered row carries `source_url` and `as_of`.
5. Depths are MLLW, and every grid states its datum and conversion.
6. Nothing paid changes the verdict, depth or tide data.

## Depth Band Layer (Marine Areas 9–11)

- **File:** `site/tiles/puget_sound_depth_9_11.pmtiles` (PMTiles v3, gzipped MVT, `z=8..12`, `2.81 MB`, 160 tiles)
- **Layers:** `depth_band_90_120` (90–120 ft MLLW trolling band, `z=9..12`) and `contours_30ft` (30 ft MLLW contours from 30 to 300 ft, `z=8..12`)
- **Coverage:** Puget Sound Marine Areas 9 (Admiralty Inlet), 10 (Seattle/Bremerton), and 11 (Tacoma/Vashon), bbox `[-122.78, 47.24, -122.22, 48.20]`
- **Source:** NOAA Office of Coast Survey — BlueTopo National Bathymetry (`https://noaa-ocs-nationalbathymetry-pds.s3.amazonaws.com/BlueTopo/`, tile scheme `BlueTopo_Tile_Scheme_20261222_195712.gpkg`, 98 tiles)
- **License:** Public Domain (U.S. Government Work)
- **Datum & conversion:** Depths are **MLLW (feet)**. Source BlueTopo grids are NAVD88 (meters), converted via the official NOAA CO-OPS Seattle (`9447130`) datum relationship (`NAVD88 - MLLW = +0.715 m`; Tacoma `9446484 = +0.729 m`): `depth_ft_mllw = -(elev_navd88_m + 0.715) * 3.28084`.
- **As-of:** `2026-12-23` (full manifest and per-tile SHA-256 checksums in `tiles/depth_bands_manifest.json`)
- **Rebuild:** `python scripts/build_depth_bands.py` (stdlib + `numpy`, `$0`, keyless HTTPS; raw GeoTIFFs stay in temp storage and are never committed to git).

See `CONTRIBUTING.md` for how to add data and review changes.

SalishTides is not affiliated with NOAA, USGS, NWS, WDFW or WA DOH.
