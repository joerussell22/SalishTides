# Water run calendars (rivers and lakes)

One file per water: `data/waters/<id>.json` (id = lowercase-hyphen, e.g. `skagit-river`, `lake-washington`).
Same run format as `data/runs.json` (read it), plus water details. Every run and month range needs a real source.

```json
{
  "id": "skagit-river",
  "name": "Skagit River",
  "type": "river",            // river | lake
  "region": "North Puget Sound",
  "enters": "Skagit Bay (Marine Area 8-1)",   // where it meets salt water, or null for lakes
  "lat": null, "lon": null,   // only if a source gives coordinates (mouth or main access)
  "species": ["chinook","coho","pink","chum","sockeye","steelhead"],
  "runs": [ { "id": "skagit-river-coho", "species": "coho", "name": "Fall coho",
              "where": ["Skagit River"], "units": ["water:skagit-river"],
              "months": [{"m":9,"s":2},{"m":10,"s":3},{"m":11,"s":2}],
              "odd_years_only": false, "text": "...", "sources": [{"title":"...","url":"https://...","kind":"agency|guide|magazine|forum","as_of":"2026-12-23"}] } ],
  "note": "A run being present doesn't mean fishing is open. River rules change often: check WDFW.",
  "rules_url": "https://wdfw.wa.gov/fishing/regulations"
}
```
Strength: 1 = a few fish, 2 = run present, 3 = peak. Species ids: chinook, coho, pink, chum, sockeye, steelhead, kokanee, trout, cutthroat, lake-trout, sturgeon, walleye, bass, catfish, tiger-muskie, perch. Each run carries free-text `"where"` plus RFC #11 `"units"` (`water:<id>`).
