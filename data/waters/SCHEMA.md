# Water run calendars (rivers and lakes)

One file per water: `data/waters/<id>.json` (id = lowercase-hyphen, e.g. `skagit-river`, `lake-washington`).
Same run format as `data/runs.json` (read it), plus water details. Every run and month range needs a real source.

```json
{
  "id": "skagit-river",
  "unit": "water:skagit-river",
  "units": ["water:skagit-river", "water:skagit-river#lower", "water:skagit-river#upper"],
  "name": "Skagit River",
  "type": "river",            // river | lake
  "region": "North Puget Sound",
  "enters": "Skagit Bay (Marine Area 8-1)",   // where it meets salt water, or null for lakes
  "lat": null, "lon": null,   // only if a source gives coordinates (mouth or main access)
  "reaches": [ { "id": "water:skagit-river#lower", "name": "Lower Skagit (mouth to Sedro-Woolley)", "usgs_gauge": "12200500", "rules_url": "https://www.eregulations.com/washington/fishing/puget-sound-coastal-rivers-special-rules-s-z" } ],
  "usgs_gauges": [ { "site_id": "12200500", "name": "SKAGIT RIVER NEAR MOUNT VERNON, WA", "url": "https://waterdata.usgs.gov/monitoring-location/12200500/", "primary": true } ],
  "species": ["chinook","coho","pink","chum","sockeye","steelhead","cutthroat"],
  "runs": [ { "id": "skagit-river-coho", "species": "coho", "name": "Fall coho",
              "where": ["Lower Skagit", "Upper Skagit"],
              "units": ["water:skagit-river#lower", "water:skagit-river#upper"],
              "usgs_gauge": { "site_id": "12200500", "name": "SKAGIT RIVER NEAR MOUNT VERNON, WA", "url": "https://waterdata.usgs.gov/monitoring-location/12200500/" },
              "count_source": { "name": "WDFW Weekly Hatchery Escapement Reports (Marblemount Hatchery)", "url": "https://wdfw.wa.gov/fishing/management/hatcheries/escapement", "kind": "hatchery_escapement", "live_feed_verified": true },
              "rules_url": "https://www.eregulations.com/washington/fishing/puget-sound-coastal-rivers-special-rules-s-z",
              "months": [{"m":9,"s":2},{"m":10,"s":3},{"m":11,"s":2}],
              "odd_years_only": false, "text": "...", "sources": [{"title":"...","url":"https://...","kind":"agency|guide|magazine|forum","as_of":"2026-12-23"}] } ],
  "note": "A run being present doesn't mean fishing is open. River rules change often: check WDFW.",
  "rules_url": "https://www.eregulations.com/washington/fishing/puget-sound-coastal-rivers-special-rules-s-z"
}
```
Strength: 1 = a few fish, 2 = run present, 3 = peak. Species ids: chinook, coho, pink, chum, sockeye, steelhead, cutthroat, rainbow-trout, kokanee, trout, lake-trout, sturgeon, walleye, bass, catfish, tiger-muskie, perch. Count feeds (`count_source.live_feed_verified`) are `true` only when the live feed is verified and fresh (DART remains `false` until verified). Seasons and limits are always links (`rules_url`), never static facts in `text`.
