# Species guide files

One JSON file per species: `data/species/<id>.json` (ids: chinook, coho, pink, chum, sockeye, halibut, lingcod).
Every fact carries a source. If no source says it, it does not go in.
Nicknames in `also_called` and in the bracket of `name` ("Coho (silver)") are checked against `data/glossary.json` by `scripts/check_glossary.py`: each one needs an entry there that names this species and quotes a page that uses it.

```json
{
  "id": "chinook",
  "name": "Chinook (king)",
  "also_called": ["king", "blackmouth (resident winter Chinook)"],
  "one_line": "Plain-English summary a beginner understands (max 20 words).",
  "when": [{"text": "...", "source": 1}],
  "depth": [{"label": "Winter blackmouth", "min_ft": 90, "max_ft": 120, "near_bottom": true, "text": "...", "source": 2}],
  "where": [{"place": "Point No Point", "marine_area": "9", "lat": null, "lon": null, "text": "...", "source": 3}],
  "methods": [{"name": "Trolling with downrigger", "beginner": true, "text": "...", "troll_speed_kt": [2.0, 3.0], "source": 4}],
  "gear": [{"item": "Flasher + hoochie", "text": "...", "source": 4}],
  "tide_current": [{"text": "...", "source": 5}],
  "id_tips": [{"text": "How to tell it from the others (mouth, gums, tail spots)", "source": 6}],
  "pro_tips": [{"text": "...", "source": 7}],
  "rules_links": [{"label": "WDFW sport fishing rules", "url": "https://wdfw.wa.gov/fishing/regulations"}],
  "sources": [{"n": 1, "title": "...", "url": "https://...", "kind": "agency|guide|magazine|forum", "as_of": "2026-12-23"}]
}
```

Rules
- Seasons and limits change: link to WDFW, never state them as fact.
- Forum advice is allowed only as `kind: "forum"` and must be called "angler consensus" in the text.
- Leave lat/lon null unless a source gives coordinates.
- Keep text short, beginner-friendly, active voice.
