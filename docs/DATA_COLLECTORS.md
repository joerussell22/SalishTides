# Data collectors

Every collector is a single Python script in `scripts/`, standard library only, keyless, and
**fail-closed**: if a source can't be read, the output says `"status": "unavailable"` with the
error, and no value is ever filled in or guessed. Every output carries `generated_utc`,
`source_url`, a `license` note and `status`.

Scheduled collectors run in `.github/workflows/pages.yml` on every push and about every 20 minutes.
Their outputs are generated in CI and are git-ignored. `marine_areas.geojson` is the exception:
it is fetched by hand and committed.

Last checked: 2026-12-23. Each endpoint was tested with curl before its collector shipped.

| Collector | Output | Source | Refresh | Status |
|---|---|---|---|---|
| `fetch_live_obs.py` | `site/data/live_obs.json` | NOAA NDBC realtime2 | every run | working (existing) |
| `fetch_predictions.py` | `site/data/predictions.json` | NOAA CO-OPS predictions | every run | working, now has 12 current stations and 5 tide stations |
| `fetch_boot.py` | `site/data/boot.json` | NOAA CO-OPS + NWS alerts PZZ130–135 + moon fact | every run, after predictions | working: first-paint file, under 15 KB |
| `fetch_stocking.py` | `site/data/stocking.json` | WDFW Fish Plants (data.wa.gov) | every run | working (existing) |
| `fetch_creel.py` | `site/data/creel.json` | WDFW Puget Sound creel (data.wa.gov) | every run | working (existing) |
| `fetch_rivers.py` | `site/data/rivers.json` | USGS Water Services IV | every run | **working**: 33/34 gauges |
| `fetch_counts.py` | `site/data/counts.json` | WDFW hatchery returns (data.wa.gov) + Columbia River DART | every run | hatchery part **working**. DART part **unverified**: DART was offline the whole time it was tested |
| `fetch_water_temp.py` | `site/data/water_temp.json` | NOAA NDBC + CO-OPS | every run | **working**: 9/12 stations |
| `fetch_shellfish.py` | `site/data/shellfish.json`, `site/data/shellfish_zones.geojson` | WA DOH Biotoxin Closure Zones (ArcGIS) | every run | **working** |
| `fetch_marine_areas.py` | `site/data/marine_areas.geojson` (committed) | WDFW Marine_Areas MapServer | by hand | **working** (one-time) |
| `fetch_shore_access.py` | `data/shore/*.json` and county shards (committed) | WDFW, WA DNR, WA State Parks, Seattle SDOT (ArcGIS REST) | by hand | **working** (8 sources; Ecology omitted) |
| emergency rules | — | WDFW | — | **skipped**: no reachable feed |
| Ballard Locks sockeye | — | WDFW | — | **skipped**: no machine-readable source |

---

## fetch_rivers.py: USGS river gauges

- **Endpoint:** `https://waterservices.usgs.gov/nwis/iv/?format=json&sites=<ids>&parameterCd=00060,00065,00010&period=P7D&siteStatus=all`
  (requested in batches of 10 gauges)
- **Gauge list:** `data/river_gauges.csv` (`water_id, site_id, name, lat, lon, primary, source_url, as_of`).
  The ids, names and positions come from the USGS site service
  (`/nwis/site/?stateCd=wa&parameterCd=00060&siteType=ST&siteStatus=active&hasDataTypeCd=iv`).
  One `primary` gauge per water. Some waters also have a second gauge.
- **License:** USGS data is U.S. Government public domain. Recent readings are **provisional**.
- **Output fields:** `gauges.<site_id>`: `name, water_id, lat, lon, page_url, api_url, status`;
  `readings.{flow_cfs, stage_ft, water_temp_c}.{value, observed_utc, qualifiers}`
  (plus `water_temp_c.value_f`); `trend_24h` and `trend_7d` = `{direction: rising|falling|steady, change_pct, from}`;
  `flow_7d.{min,max,first_utc}`; `series_flow_cfs_hourly` = `[[utc, cfs], …]`.
  `waters.<water_id>` = `{gauges: [...], primary}`.
- **Trend rule:** the latest flow is compared with the reading nearest 24 h earlier (only if one exists
  within 2 h of that time), and with the first reading of the 7-day window. A change of more than 5 % is
  rising or falling. Anything less is steady. Stage-only gauges (tidal: Stillaguamish near Stanwood,
  Snohomish at Snohomish) get no trend.
- **Gaps:** these waters have no active USGS discharge gauge, so they have no row: **Sol Duc, Kalama,
  Dosewallips, Hamma Hamma, Chico Creek, Kennedy Creek, Finch Creek**, and all lakes.
  **Wind River near Carson (14128500)** is listed, but USGS is serving it as no-data with the `Dis`
  qualifier, so it reads `unavailable`.
- **Run time:** about 60–70 s, because USGS answers slowly.
- **Note:** USGS is moving to new Water Data APIs (`api.waterdata.usgs.gov`). If `waterservices` is retired,
  this script will fail closed, and its `fetch()` will need to move to the new API.

## fetch_counts.py: fish counts

### hatchery section: WDFW Hatchery Adult Salmon Returns
- **Endpoint:** `https://data.wa.gov/resource/9q4e-xhag.json` (Socrata SODA, keyless, posted nightly).
  Dataset page: https://data.wa.gov/d/9q4e-xhag
- **License:** data.wa.gov terms of use. No license is set on the dataset. Records are preliminary.
- **What's used:** only `event = 'Trap Estimate'` rows (fish counted arriving at a hatchery trap) from the
  last 30 days. Rows dated after today are dropped, because the dataset holds some future-dated entries.
- **Output fields:** `hatchery.groups[]`: `facility, water_id, species, run, origin, latest_date,
  adult_7d, jack_7d, adult_30d, jack_30d, daily [[date, adult_count, jack_count], …]`, sorted by the
  last 7 days' fish. WDFW's `adult_count` and `jack_count` are kept apart, because the dataset does not
  say whether adult_count includes jacks.
- **Links to waters:** these go through the hand-checked `FACILITY_WATER` table in the script only.
  Facilities that aren't in it have `water_id: null`.

### dart section: Columbia River DART, Bonneville adult passage
- **Endpoint:** `https://www.cbr.washington.edu/dart/cs/php/rpt/adult_daily.php?sc=1&outputFormat=csv&year=<YYYY>&proj=BON&span=no&startdate=1/1&enddate=12/31&run=`
  (query page: https://www.cbr.washington.edu/dart/query/adult_daily)
- **License/terms:** Columbia River DART, Columbia Basin Research, University of Washington. Cite DART.
  The counts come from the U.S. Army Corps of Engineers and are preliminary.
- **Output fields:** `dart.projects.BON`: `columns` (species columns as DART names them), `latest_date`, `latest`,
  `last_7_days_to_latest` (7 days ending at the latest DART date), `year_to_date`, `daily[] {date, <species>: count}`.
- **NOT YET VERIFIED:** from 03:12 to 04:16 Pacific on 2026-12-23, every DART query redirected to its
  "Temporarily Unavailable" backup page, so no real CSV was ever seen. The parser is generic: it finds the
  header row with a `Date` column, reads `YYYY-MM-DD` or `M/D/YYYY` dates, and keeps the numeric columns
  except temperature. It fails closed if it finds no header or no rows. The output carries
  `dart.format_verified: false`. **The app must not show DART numbers until someone runs the script
  outside the backup window, checks `daily`/`columns` against the DART web page, and sets
  `DART_FORMAT_VERIFIED = True`.**
- **Known downtime:** DART takes its queries offline every night for backups. On 2026-12-23 the message
  was "Performing backups, up by 04:00 US/Pacific". During that window this section is `unavailable` and
  carries DART's message. The hatchery section is not affected.

### Skipped: Ballard Locks (Lake Washington) sockeye counts
WDFW publishes them only as HTML on `wdfw.wa.gov/fishing/reports/counts/lake-washington`. That site
returns **HTTP 403** (Varnish/Fastly bot block) to scripted requests. No data.wa.gov dataset was found
(searched: ballard, sockeye, lake washington, fish counts, dam, weir). Revisit this if WDFW publishes a dataset.

## predictions (extended): fetch_predictions.py
- **Added current stations** (`data/current_stations.csv`, each with source_url and as_of):
  Tacoma Narrows **PUG1527** (0.3 mi N of the bridge), Admiralty Inlet off Bush Point **PUG1616**,
  Marrowstone Point **PUG1619**, Hood Canal Bridge **PUG1603**, and in the Strait (US stations only) New Dungeness
  **PUG1635**, Angeles Point / Port Angeles **PUG1639** and Pillar Point **PUG1641**.
- **Added tide stations:** new `data/tide_stations.csv`: Seattle 9447130 (still the default, and the app
  reads it), Port Townsend 9444900, Tacoma 9446484, Everett 9447659 and Neah Bay 9443090. `tides.<id>` now
  carries `name, lat, lon`. If the CSV is missing, the script falls back to Seattle only.
- **License:** NOAA CO-OPS, U.S. Government public domain. These are predictions, not observations.

## fetch_water_temp.py: sea water temperature
- **Station list:** `data/water_temp_stations.csv` (`station_id, source, name, lat, lon, source_url, as_of`).
- **Endpoints:**
  - `ndbc`: `https://www.ndbc.noaa.gov/data/realtime2/<ID>.txt`, column `WTMP` (°C)
  - `coops`: `https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?product=water_temperature&range=168&interval=h&units=metric&time_zone=gmt&station=<id>`
- **License:** NOAA NDBC and CO-OPS data are public domain. NDBC partner buoys are run by their owners
  (UW, CDIP, OOI). Real-time readings are not fully QC'd.
- **Output fields:** `stations.<id>`: `name, source, lat, lon, page_url, api_url, status, observed_utc,
  water_temp_c, water_temp_f, age_hours, change_24h_c, range_7d_c {min,max}, series_c_hourly`.
- **Working (9):** CO-OPS Port Townsend, Tacoma, Port Angeles and Neah Bay. NDBC 46088 New Dungeness, 46087 Neah Bay,
  46041 Cape Elizabeth, 46211 Grays Harbor and 46099 Westport Shelf.
- **Listed but unavailable (3):** the UW Puget Sound buoys **46120 Point Wells, 46125 Hansville and 46123
  Twanoh**. They publish a WTMP column, but every value in their current realtime2 files is `MM` (missing). They
  stay in the list so they come back on their own if UW restores the sensor. **46121 has no realtime2 feed**
  (404).
- **Also checked (not used):** the NANOOS ERDDAP ORCA moorings (`erddap.nanoos.org`, redirected to
  `nwem.apl.washington.edu/erddap`, `orca1…4_L3_depthgridded_025`). They serve depth profiles, but the
  recent casts are all NaN (Hansville's last valid one was June 2026). They are worth adding later for
  thermocline depth when they are back. Seattle 9447130, Everett and Friday Harbor have no CO-OPS
  water_temperature product.

## fetch_shellfish.py: DOH shellfish biotoxin closures
- **Endpoint:** `https://services8.arcgis.com/rGGrs6HCnw87OFOT/ArcGIS/rest/services/Biotoxin_Closure_Zones/FeatureServer/0/query`
  (ArcGIS Online item `8e4a4886864f44e6bbc0ec871c3382e4`, owner WADOHAdmin, keyless). DOH edits it when
  closures change. The output includes `layer_last_edit_utc`.
- **License/terms:** WA DOH data. Its disclaimer says DOH makes no warranty of accuracy or timeliness. Users must
  check the DOH Shellfish Safety Map before harvesting.
- **Output fields:** `shellfish.json`: `zone_count, closed_count, layer_last_edit_utc,
  zones[] {zone_id, name, biotoxin_closure, closed_species, doh_text}`. `shellfish_zones.geojson`: the same
  properties on polygons simplified to about 50 m (~350 KB).
- **Rule:** DOH's `SPECIEDESCRIPTION` is copied as written. `"None"` is read as no biotoxin closure, and any
  other text is read as closed for those species. A zone with no text is dropped. Biotoxin closures only:
  pollution closures, seasons and WDFW rules are not covered, and the file says so.
- **Not yet used:** `Recreational_Shellfish_Beaches` (beach-level DOH/WDFW status, last edited Nov 2026)
  and `Shellfish_Vibrio_Advisory_Areas_view`, both on the same server.

## fetch_marine_areas.py: WDFW Marine Areas (one-time, committed)
- **Endpoint:** `https://geodataservices.wdfw.wa.gov/arcgis/rest/services/ApplicationServices/Marine_Areas/MapServer/3/query?where=1=1&outSR=4326&maxAllowableOffset=0.0005&geometryPrecision=5&f=geojson`
- **License:** WDFW GIS (copyright text "WDFW"). It is a public map service with no license stated. The file
  is for display only: the legal boundaries are in WAC 220-311-010.
- **Output:** 16 areas (1, 2, 2-1, 2-2, 3–7, 8-1, 8-2, 9–13), about 356 KB, with properties
  `area, name, wac, wdfw_url`.
- **Refresh:** run it by hand when WDFW changes boundaries. It is not in the workflow. If the download
  fails, it keeps the existing file and exits 1.

## fetch_shore_access.py: statewide legal shore & bank access (by hand, committed)
- **Sources (8 ArcGIS REST layers):** WDFW Water Access Sites (points + boundaries, carrying `ClosureType`/`OpenDates`),
  WDFW Shore Fishing Sites (`FP_FishMaps/ShoreFishingSites/MapServer/0`), WDFW Public Fishing Piers,
  DNR Aquatic Parcel Ownership (`Washington_State_Aquatic_Lands_and_Boundaries/MapServer/1`),
  DNR Non-DNR Major Public Lands (allow-listed `MANAGER` values only; DoD, Corrections, DSHS, DOE, State University excluded),
  WA State Parks boundaries, and Seattle Shoreline Street Ends (`CURRENT_STATUS = 'INSVC'`).
  Ecology Public Beach Access (layer 2004) is omitted pending commercial-use terms.
- **Precision & county splitting:** Plain JSON at full legal precision (`geometryPrecision=6`, no `maxAllowableOffset`,
  `generalization_m <= 1 m`). Any source over 25 MB (currently `dnr_aquatic_parcels`) is split by WA county under
  `data/shore/<source_id>/<county>.json`; no gzip.
- **Refresh (by hand, monthly or as needed):** run `python3 scripts/fetch_shore_access.py`, then verify with
  `python3 scripts/test_shore_access.py`, `python3 scripts/check_repo.py`, and `python3 scripts/check_data.py`,
  and commit the updated snapshots in a PR. Fail-closed: errors, schema drift, or >20% count drops keep the
  previous snapshot untouched and exit non-zero. `.github/workflows/refresh_shore_data.yml` is `workflow_dispatch`-only
  for dry-run verification and never commits.

## Skipped: WDFW emergency rules
- Rules are published only on `wdfw.wa.gov/fishing/regulations/emergency-rules` (with a search page).
  Every wdfw.wa.gov page tried, including `/rss.xml` and `/news/rss.xml`, returns **HTTP 403** to
  scripted requests. No data.wa.gov dataset exists (searched "emergency rule"). GovDelivery bulletin
  feeds were tried and returned 406. GitHub Actions runners are datacenter IPs too, so the same block
  is expected there.
- Options: ask WDFW for a feed or dataset, or link users to the WDFW page. Don't scrape around the block.

---

## Data we still need (backlog)
- Ballard Locks daily sockeye counts (no machine-readable source, see above)
- WDFW emergency rule changes (no reachable feed, see above)
- Sol Duc, Kalama, Dosewallips and Hamma Hamma flows (no USGS gauge; look for WA Ecology stream gauges)
- Puget Sound buoy water temperature and thermocline (UW ORCA / NANOOS, when the sensors are back)
- Other Columbia dams on DART (The Dalles, McNary) and Willamette Falls, if the app needs them
- DOH recreational beach status (layer found, not yet collected)
