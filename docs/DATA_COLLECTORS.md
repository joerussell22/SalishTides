# Data collectors

Every collector is a single Python script in `scripts/`, standard library only, keyless, and
**fail-closed**: if a source can't be read, the output says `"status": "unavailable"` with the
error, and no value is ever filled in or guessed. Every output carries `generated_utc`,
`source_url`, a `license` note and `status`. A reading dated after the clock that read it is not a
reading: `fetch_live_obs.py`, `fetch_water_temp.py` and `fetch_rivers.py` pass it over for the next
one, and the page's wind readers (the weather strip, the map's wind markers, Home) hold a reading
to the build time of the file that carries it. A reader asks only whether a reading is too old, so
without this a station whose clock ran ahead read as brand new until the real clock caught up.

Scheduled collectors run in `.github/workflows/pages.yml` on every push and about every 20 minutes.
Their outputs are generated in CI and are git-ignored. `marine_areas.geojson` is the exception:
it is fetched by hand and committed.

Last checked: 2026-12-23. Each endpoint was tested with curl before its collector shipped.

| Collector | Output | Source | Refresh | Status |
|---|---|---|---|---|
| `fetch_live_obs.py` | `site/data/live_obs.json` | NOAA NDBC realtime2 (the stations of `data/live_stations.csv`) | every run | **working**: 12/12 stations |
| `fetch_predictions.py` | `site/data/predictions.json` | NOAA CO-OPS predictions | every run | working, now has 12 current stations and 5 tide stations |
| `fetch_boot.py` | `site/data/boot.json` | NOAA CO-OPS + NWS alerts PZZ130–135 + moon fact | every run, after predictions | working: first-paint file, under 15 KB |
| `fetch_stocking.py` | `site/data/stocking.json` | WDFW Fish Plants (data.wa.gov) | every run | working (existing) |
| `fetch_creel.py` | `site/data/creel.json` | WDFW Puget Sound creel (data.wa.gov) | every run | working (existing) |
| `fetch_rivers.py` | `site/data/rivers.json` | USGS Water Services IV | every run | **working**: 33/34 gauges |
| `fetch_counts.py` | `site/data/counts.json` | WDFW hatchery returns (data.wa.gov) + Columbia River DART | every run | hatchery part **working**. DART part **unverified**: DART was offline the whole time it was tested |
| `fetch_water_temp.py` | `site/data/water_temp.json` | NOAA NDBC + CO-OPS | every run | **working**: 9/12 stations |
| `fetch_lake_profiles.py` | `site/data/lake_profiles.json` | King County profiling lake buoys | every run; re-read only on a new cast | **working**: 2/2 lakes (Lake Washington, Lake Sammamish) |
| `fetch_shellfish.py` | `site/data/shellfish.json`, `site/data/shellfish_zones.geojson` | WA DOH Biotoxin Closure Zones (ArcGIS) | every run | **working** |
| `fetch_marine_areas.py` | `site/data/marine_areas.geojson` (committed) | WDFW Marine_Areas MapServer | by hand | **working** (one-time) |
| `fetch_shore_access.py` | `data/shore/*.json` and county shards (committed) | WDFW, WA DNR, WA State Parks, Seattle SDOT (ArcGIS REST) | by hand | **working** (8 sources; Ecology omitted) |
| `build_live_stations.py` | `data/live_stations.csv` (committed) | NOAA NDBC station list and real-time files | by hand | **working**: 12 stations, within 15 nm of 505 of the 530 places |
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
- **Trend rule:** "now" is the mean of the three hours of readings ending at the latest reading; it is compared
  with the same three hours 24 h earlier (`trend_24h`) and with the first three hours of the 7-day window
  (`trend_7d`). A change of more than 5 % is rising or falling; anything less is steady. A window needs three
  readings. A negative discharge is not a reading (none of these gauges is tidal). A gauge whose lowest reading
  of the window is under 5 % of its median has reported the river all but stopping, and states no trend: it gets
  `trend_note` instead (Columbia at Vancouver **14144700** plunges below zero for about two hours every
  afternoon in a river near 150,000 cfs; its latest reading against one of those printed "rising 3664 %" on
  2026-12-26). Stage-only gauges (tidal: Stillaguamish near Stanwood, Snohomish at Snohomish) get no trend.
- **Gaps:** these waters have no active USGS discharge gauge, so they have no row: **Sol Duc, Kalama,
  Dosewallips, Hamma Hamma, Chico Creek, Kennedy Creek, Finch Creek**, and all lakes.
  **Wind River near Carson (14128500)** is listed, but USGS is serving it as no-data with the `Dis`
  qualifier, so it reads `unavailable`.
- **Run time:** about 60–70 s, because USGS answers slowly.
- **Note:** USGS is moving to new Water Data APIs (`api.waterdata.usgs.gov`). If `waterservices` is retired,
  this script will fail closed, and its `fetch()` will need to move to the new API.

## fetch_creel.py: WDFW Puget Sound creel

- **Endpoint:** `https://data.wa.gov/resource/baxp-it9f.json` (Socrata SODA, keyless; posted nightly), every row
  with `sample_date` in the last 60 days. These are the rows WDFW's own page
  `https://wdfw.wa.gov/fishing/reports/creel/puget` prints.
- **What a row is:** one sample day × ramp or shore site × catch area: anglers sampled, the interview count and
  fish counted per species. WDFW samples a subset of anglers, so it is a sample, not total catch.
- **The interview count:** the dataset's column is `boats` ("Boats Sampled"), but it counts interviews, boat or
  shore. WDFW's page prints it as "# interviews (Boat or Shore)" (checked 2026-12-26 on all 94 rows of the
  previous 60 days: equal on every row). The feed keeps the page's name, `interviews`. A shore site has
  interviews and no boats (Hoodsport Shore, 2026-11-01: 12 anglers in 6 interviews), so no figure may be
  printed "per boat" from it.
- **Links to places:** a ramp is tied to a place in `places.geojson` only through the hand-checked `SITE_PLACES`
  table in the script (WDFW site code → exact place name), and only when exactly one place has that name.
- **License:** no license is set on the dataset; data.wa.gov terms of use apply. WDFW calls it raw data that may
  change after QA/QC.
- **Output fields:** `status, days, since, source_url, dataset_url, api_url, license, note, species, fields, row_count`;
  `sites.<code>` = `{name, places: [{name, kind, lon, lat}]}`; `rows[]` = `{date, site, area, catch_area,
  interviews, anglers, catch}`; `latest_date`. If the feed can't be read: `status: "unavailable"` with the
  error and no rows.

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
- **Tide stations:** `data/tide_stations.csv`: Seattle 9447130, Port Townsend 9444900, Tacoma 9446484, Everett
  9447659 and Neah Bay 9443090. `tides.<id>` carries `name, lat, lon, events, series_ft`. If the CSV is missing,
  the script falls back to Seattle only. The app shows a place the tide of the nearest station that is readable
  (app.js `nearestTide`, `tideAt`); boot.json's tide is the station nearest the home water's current station
  (`fetch_boot.py`, the map's own rule), and the map's row names whichever station that is.
- **What NOAA publishes differs by station class.** Every station's high and low times and heights (`events`) are
  read. The 30-minute heights (`series_ft`) exist for a harmonic station only; a subordinate one (Edmonds, Union,
  Olympia) is not asked for them and carries `[]`. A row's `station_type` says which it is (R, S); a row without
  it is asked anyway, and NOAA's "no predictions" answer to that request is written as `series_ft: []`. Where
  there is no series the page prints no height "now": it says what the tide is doing between NOAA's extremes
  ("Rising to higher high 12.5 ft at 3:22 PM").
- **One request at a time.** NOAA answers HTTP 403 to a client that asks too fast (measured 2026-12-26: about
  480 requests in two minutes from one address; six threads hit it on every request). The stations are read one
  after another with a pause between requests, and a 403 is waited out (30 s, then 60 s), never hammered.
- **License:** NOAA CO-OPS, U.S. Government public domain. These are predictions, not observations.

## fetch_live_obs.py: wind observations
- **Endpoint:** `https://www.ndbc.noaa.gov/data/realtime2/<ID>.txt` (NDBC realtime2 standard meteorological feed; newest row first).
  Station list: `data/live_stations.csv` (`station_id, source, name, lat, lon, source_url, as_of`).
- **Station table (one rule):** a place takes its wind from the nearest station of this table within 15 nm (`weather.js`
  `WIND_MAX_NM`), so the table decides whether a place has a wind reading. `scripts/build_live_stations.py` writes it
  from NDBC's own station list: every station within 15 nm of a place in `places.geojson` whose real-time file reports
  wind, plus every station the table already had (the map marks each). `check_mirrors.py` keeps the builder's 15 nm equal
  to the page's. Written by hand, the table held ten stations and lacked Twanoh (46123, Hood Canal) and Bremerton
  (BMTW1), which report every 6 to 10 minutes and are the nearest for 154 places: 97 places had no station in range.
  With twelve, 505 of the 530 places do. The 25 without are in south Puget Sound around Olympia (their nearest is 15.0 to
  20.2 nm away), where NDBC has no wind station, so the page shows them no wind reading. Re-run by hand when NDBC
  changes its list or places are added far from the present ones: `python3 scripts/build_live_stations.py`
  (`--check` exits 1 if NDBC's list would change the table). Ids are capitals: NDBC stores a lettered station's file
  under that name (`BMTW1.txt`; `bmtw1.txt` is a 404). Checked 2026-12-26.
- **Output fields:** top level `generated_utc`, `stale_after_h`; `stations.<id>`: `name, lat, lon, status, observed_utc,
  wind_dir_deg, wind_kt, gust_kt, pressure_hpa, water_temp_c, source_url` (`status: unavailable` with `error` instead, for a station
  that cannot be read). `WSPD` and `GST` arrive in m/s and are written in knots to one decimal.
- **A reading keeps its own time.** The newest row with a wind speed is the station's reading, written with that row's
  `observed_utc`, however old. The collector never stamps "now" on it and never drops it for being old.
- **`stale_after_h` is the one freshness window (2 h: NDBC reports hourly or oftener, so two missed reports).** Home
  (`fetch_boot.py` copies it into `boot.json`), the weather strip (`weather.js`) and the map's wind markers (`app.js`) all read it.
  No reader keeps a number of its own, so one reading is fresh or stale everywhere; a feed that states no window is not trusted.
  Checked 2026-12-26 on 48 h of each station's file: every station reports every 6 to 10 minutes; one gap over 2 h at
  Point Wells (46120, 270 min) and two at Neah Bay (46087). A station that stops reads stale, labelled so: Neah Bay had
  been silent since 2026-12-24 18:00Z and Twanoh (46123) since 2026-12-26 01:20Z when this was written.
- **License:** NOAA NDBC data are U.S. Government public domain. Real-time readings are not fully quality-controlled.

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

## fetch_lake_profiles.py: thermal line on the lake cards
- **Source:** King County Water and Land Resources, Lakes: `https://green2.kingcounty.gov/lake-buoy/`. One profiling
  buoy per lake takes a full-depth cast in 1 m steps (about every 4 h in the fishing season, less often in winter):
  temperature, dissolved oxygen, chlorophyll and more. Buoy list: `data/lake_buoys.csv` (`water_id, buoy, name, source_url, as_of`).
- **Endpoints:** the latest cast time is the hidden field `c_HiddenField` on `CastView.aspx?buoy=<buoy>`. The download is
  `Data.aspx`, an ASP.NET WebForms page, in three requests: GET the page, POST the buoy dropdown as the event target
  (fills the year list), POST year + start and end month + the Download button. It returns a tab-delimited
  `<Buoy>Profile.txt` for whole calendar months (1.5–2 MB each). A POST without `__VIEWSTATEENCRYPTED` gets an error page.
- **Load:** a run downloads only the month of the latest cast, and only when that cast is not already in the previous
  run's file, which an `actions/cache` step in pages.yml keeps. Most runs make no download. When the Latest Profiles page
  shows no cast, the script looks again at most every 2 h. The step is `continue-on-error`, so a crash there can never
  stop the deploy.
- **License/terms:** King County data. The county marks it **provisional** and subject to revision. Cast times are in
  Pacific Standard Time all year; the script writes them in UTC.
- **Version 4.** Use the latest complete nonfuture cast. Washington requires 54 or 55 stops and Sammamish 24 or 25,
  each within 0.5 m of its nominal metre and spaced 0.5–1.5 m apart. Discard older cache versions.
  [County export review](https://github.com/joerussell22/SalishTides/pull/243#issuecomment-8110524002) found
  24 stops in June, August and October 2026 and 25 in December. Stop counts follow the cast, independent of month.
  Each `profile` row gives depth in feet, temperature in °F and optional oxygen in mg/L.
- **Analysis window.** Rank sampled centres ≥3 m deep by cooling across ±2 m. Interpolate only inside the cast.
  `steepest_ft` and `drop_f_per_ft` describe this peak. `window_ft` pairs with `above_f` and `below_f`.
- **Local interval.** Require a four-metre peak of at least 0.2 °C/m. Starting at its centre, include only
  consecutive pairs cooling at least half as fast as that peak and at least 0.2 °C/m, using measured spacing.
  Each edge needs a pair below that cutoff beyond it. Never extend to the first or last reading.
  The half-peak rule estimates the core of the drop at one buoy. It has no field-calibrated error bound.
  It can exclude gradual shoulders. Cache reuse requires `interval_method: half-peak-v1` as well as version 4.
  Require ≥1 °C cooling on each side of the centre within the run and relative to the outermost readings.
  For tied peaks prefer the sample nearest its run midpoint, then shallower. Display `band_ft` (whole feet)
  with `band_f` (measured endpoint °F to tenths), shallower first. Unsupported peaks return `layer: null`.
- **Limits.** Show fresh profiles for 24 h. This estimate describes one buoy. It cannot establish exact boundaries,
  lakewide conditions or fish locations. `range_24h_ft` gives the min–max of ≥2 available peak centres in the
  24 h ending at this cast. It does not measure travel. Thresholds need seasonal field validation.
- **Synthetic August test.** Cooling from 23 to 14 °C over 9–13 m yields 30–43 ft, peak near 36 ft.
  The old 33–151 ft interval included much of the slowly cooling tail.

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
- Thermal line for lakes without a King County buoy: an estimate from lake size and weather would be about 2 °C off (issue #79, "GLM-ARCH | THERMAL LINE RESEARCH"). Waits for Joe's OK
- Other Columbia dams on DART (The Dalles, McNary) and Willamette Falls, if the app needs them
- DOH recreational beach status (layer found, not yet collected)
