# NOAA ENC named sea areas

`seaareas.geojson`: every named sea area (S-57 `SEAARE`) that NOAA's Washington ENC cells draw in or near
the SalishTides area, one feature per charted name. A hole whose own name is on the chart takes that
polygon as its outline; `scripts/build_hotspot_footprints.py` reads this file offline.

`seaareas.meta.json`: the cells it came from (edition and update applied), the S-57 category codes in use,
and the charted names that have no polygon here (a label point, such as Constance Bank).

- Source: https://charts.noaa.gov/ENCs/WA_ENCs.zip (NOAA Office of Coast Survey, public domain).
- Rule: the chart splits a feature along its cell limits and draws it differently at each scale. Inside one
  scale band every polygon of a name is unioned; the feature then takes the largest scale band that is
  whole, i.e. whose outline shows no cell limit (an exact meridian or parallel of 100 m or more with the
  coastal chart's polygon just beyond it). Simplified to about 10 m.
- Properties: `name`, `cat` (S-57 `CATSEA` codes, see the meta), `scale_band` (the cell name's third
  character: 3 coastal, 4 approach, 5 harbour), `cells`.
- Refresh: change `scripts/enc_seaareas.py` or `.github/workflows/enc_seaareas.yml`, or dispatch the
  workflow; download the `enc-seaareas` artifact and commit both files. Reading S-57 takes GDAL, so it runs
  on GitHub Actions rather than on a plain Python.
