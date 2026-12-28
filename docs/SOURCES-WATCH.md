# Sources watch list: where SalishTides data comes from, and how it is checked

Joe, Dec 25, 2026, 1:29 PM PT: "write down how they are validating info or getting new info from where.. might be worth watching?  listing so we have a task to run every so often?"

The scan behind this list was run on `main` on Dec 25, 2026. It found 2195 unique URLs across `data/`, `site/` and `scripts/`. A weekly watch task (below) re-runs it.

## 1. Live feeds: fetched automatically, every 20 minutes (`pages.yml`)

| Script | Source | What it brings in |
|---|---|---|
| fetch_boot.py | NOAA CO-OPS API, NWS api.weather.gov | tides, currents, slack, marine alerts, forecast |
| fetch_predictions.py | NOAA CO-OPS API | 30-min current predictions |
| fetch_live_obs.py | NOAA NDBC | live wind, buoys |
| fetch_water_temp.py | NOAA CO-OPS + NDBC | water temperature |
| fetch_rivers.py | USGS Water Services | river flow and stage |
| fetch_counts.py | WDFW, data.wa.gov, Columbia Basin Research (UW) | fish counts |
| fetch_creel.py | WDFW, data.wa.gov | creel reports |
| fetch_stocking.py | WDFW, data.wa.gov, WDFW GIS | trout stocking |
| fetch_shellfish.py | WA DOH biotoxin (fortress.wa.gov) + ArcGIS | shellfish safety status |
| fetch_lake_profiles.py | King County lake buoys | lake temperature profiles |
| fetch_shore_access.py *(manual, refresh_shore_data.yml)* | WDFW, WA DNR, ArcGIS | shore access sites |

Map layers loaded in the browser: NOAA ENC chart (gis.charttools.noaa.gov), NOAA BlueTopo depth, USGS imagery, OpenFreeMap basemap.

Rule: every feed fails closed. A stale or failed feed shows its time or says it's unavailable. It never shows an old number as if it were current.

## 2. Reference sources: cited facts in the data files (number of unique URLs)

**Agency and science sources (preferred):**

| Host | URLs |
|---|---|
| wdfw.wa.gov | 260 |
| parks.wa.gov | 150 |
| gis.ecology.wa.gov | 109 |
| seattle.gov | 97 |
| edits.nationalmap.gov | 34 |
| lawfilesext.leg.wa.gov | 29 |
| geodataservices.wdfw.wa.gov | 26 |
| app.leg.wa.gov | 21 |
| fs.usda.gov | 20 |
| nps.gov | 11 |
| corpslakes.erdc.dren.mil | 9 |
| fisheries.noaa.gov | 8 |
| usbr.gov | 8 |
| gis.charttools.noaa.gov | 8 |
| dfw.state.or.us | 6 |
| mytpu.org | 6 |
| recreation.gov | 6 |
| piercecountywa.gov | 6 |
| nauticalcharts.noaa.gov | 6 |
| tidesandcurrents.noaa.gov | 6 |
| data.wa.gov | 6 |
| doh.wa.gov | 5 |
| cbr.washington.edu | 5 |
| fws.gov | 5 |
| pac.dfo-mpo.gc.ca | 5 |
| myodfw.com | 5 |
| nwcouncil.org | 5 |
| hccc.wa.gov | 5 |
| api.tidesandcurrents.noaa.gov | 5 |
| ndbc.noaa.gov | 5 |
| apps.leg.wa.gov | 4 |
| waterdata.usgs.gov | 3 |
| waterservices.usgs.gov | 3 |
| gis.dnr.wa.gov | 3 |
| api.weather.gov | 2 |
| fortress.wa.gov | 1 |
| green2.kingcounty.gov | 1 |
| ecology.wa.gov | 1 |

**Non-agency sources (business, media, guide and reference sites). Watch these most closely: they change, move and close.**

| Host | URLs |
|---|---|
| northwestfishingreports.com | 782 |
| commons.wikimedia.org | 74 |
| heraldnet.com | 31 |
| eregulations.com | 23 |
| peninsuladailynews.com | 17 |
| riptidefish.com | 15 |
| bestfishinginamerica.com | 12 |
| johnssportinggoods.com | 11 |
| perfectflystore.com | 10 |
| mackslure.com | 8 |
| columbian.com | 8 |
| cdn.northwestfishingreports.com | 6 |
| nwsportsmanmag.com | 6 |
| everettcohoderby.com | 5 |
| kingstoncohoderby.com | 4 |
| ccawashington.org | 4 |
| sportfishingbc.com | 4 |
| portofpt.com | 4 |
| kitsap.gov | 4 |
| visitkitsap.com | 4 |
| experienceolympia.com | 4 |
| leeroysramblings.com | 4 |
| netknots.com | 4 |
| tiles.openfreemap.org | 4 |
| theoutdoorline.com | 3 |
| resurrectionderby.com | 3 |
| gazette-tribune.com | 3 |
| brewsterkingsalmonderby.com | 3 |
| lcaaidaho.com | 3 |
| missionoutdoors.org | 3 |
| portofsouthwhidbey.com | 3 |
| explorehoodcanal.com | 3 |
| portofbrownsville.org | 3 |
| kingcounty.gov | 3 |
| nwtreatytribes.org | 3 |
| fishingreports.orvis.com | 3 |
| animatedknots.com | 3 |
| cbp.gov | 3 |
| basemap.nationalmap.gov | 3 |

Fact worth watching: **northwestfishingreports.com is the largest single cited host.** It's a private site, not an agency, and its CDN fails TLS today (SCRUB S4). If it goes away or changes, a large share of citations breaks at once.

## 3. How the bots validate a fact (EVOLVE SCRUB 1 + HONESTY AUDIT 1, issue #152)

1. Open the cited page live.
2. Quote the exact line that prints the number. If the page doesn't print it, the number is UNSOURCED.
3. Check units and scale (ft vs m, MLLW, inches, kt vs mph, PT vs UTC).
4. Check the same fact matches everywhere it appears.
5. Flag inflation or false precision: a range wider or narrower than the source, or extra decimals.
6. Verdict: OK, WRONG, INFLATED, UNSOURCED or INCONSISTENT.
7. Fix the guard that let the problem through, system-wide (a check_data rule, a schema, one shared helper), not one number at a time. Never invent a number. Correct it to the source, or remove it and keep the feature.

Build-time guards in `scripts/check_data.py`: derby links must be https with no retired URLs, and published copies must match (#161). Species facts need sources (#162). Hotspot depth, summary and rules fields need sources (#163). More are coming from the HONESTY lanes.

## 4. The watch task (scheduled, weekly)

Every week, re-scan this list and:
- Check every URL returns HTTP 200 and lands on the same page (no redirect to a home page).
- For each fact with a quoted source line, check the line is still on the page.
- Flag new hosts, hosts that disappeared, and any non-agency host whose share is growing.
- Around salmon season openers and derby dates, check WDFW rule and derby pages more often.
- Open one issue with the results (dead links, changed quotes, new hosts), and fix the root cause in PRs as usual.
