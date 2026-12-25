# Species guide files

One JSON file per species: `data/species/<id>.json` (ids: chinook, coho, pink, chum, sockeye, halibut, lingcod).
Every fact carries a source. If no source says it, it does not go in.

```json
{
  "id": "chinook",
  "name": "Chinook (king)",
  "also_called": ["king", "blackmouth (resident winter Chinook)"],
  "one_line": "Plain-English summary a beginner understands (max 20 words).",
  "when": [{"text": "...", "source": 1}],
  "depth": [{"label": "Winter blackmouth", "min_ft": 90, "max_ft": 120, "near_bottom": true, "depth_unit": "ft_sounder_wdfw", "text": "...", "source": 2}],
  // depth_unit (required whenever min_ft or max_ft is a number):
  //   ft_mllw_noaa     — NOAA ENC, BlueTopo, or CoNED chart depths ONLY (prints "ft MLLW")
  //   ft_sounder_wdfw  — WDFW narrative depth ranges (prints "ft (WDFW sounder depth)")
  //   ft_sounder_guide — non-WDFW guide/charter/magazine/lake ranges (prints "ft (sounder depth)" or "ft")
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
