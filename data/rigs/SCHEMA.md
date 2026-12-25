# Rigs, knots and lures

One JSON per item: `data/rigs/<id>.json`, with its drawings in `site/rigs/<id>-<step>.svg`.

```json
{
  "id": "slip-bobber-river",
  "kind": "rig",                  // rig | knot | lure
  "name": "Slip bobber (float) rig for rivers",
  "for": ["coho","chum","steelhead"],   // species ids from data/species or waters
  "water": ["river"],             // salt | river | lake
  "level": "beginner",            // beginner | intermediate | pro
  "one_line": "Plain sentence a beginner understands.",
  "parts": [{"name":"Bobber stop","note":"sets your depth"}],
  "diagram": "rigs/slip-bobber-river.svg",          // the full labeled rig drawing
  "steps": [{"n":1,"text":"...","svg":"rigs/slip-bobber-river-1.svg"}],
  "tips": [{"text":"Use a 12–24 in leader.","source":1,"quote":["12-24\" leader to a bait or lure"]}],
  "knots": ["improved-clinch","uni"],              // ids of knot items used
  "sources": [{"n":1,"title":"...","url":"https://...","kind":"agency|guide|maker|magazine|forum","as_of":"2026-12-23"}]
}
```

Numbers (Joe's rule: "No size without a source"). `scripts/claimcheck.py` runs in
`check_data.py`, so CI fails when any of these is broken:
- Any part (name or note), step or tip that prints a number carries `"source"` (a number,
  or a list, from `sources`) and `"quote"`: short fragments copied word for word from that
  page, 20 words or fewer each. Every number printed must appear in the quotes. A range
  narrowed or widened past the source fails, because its end numbers are not in the quote.
- `"calc"` (optional) shows arithmetic the reader can check, such as a unit conversion
  (`"10’6″ = 10½ ft"`). Never use it to bring in a number the page does not print.
- Every number in a drawing's labels, title or aria-label (site/rigs/ and site/rigs/print/)
  must be a number the item's data prints. Bare step numbers and dial or chart ticks are exempt.
- Quotes are review data: `build_rigs.py` leaves them out of `site/data/rigs.json`.
  `python3 scripts/claimcheck.py --online` re-fetches each page and lists quotes it no
  longer finds (some sites, like wdfw.wa.gov, block scripted fetches).
- If no source prints a number, take the number out (keep the step or tip). Do not guess.

Drawing rules (house style, all ORIGINAL art, hand-written SVG — never trace or copy anyone's diagram or photo):
- viewBox width 360, transparent background, works on the dark app theme (#0F141A).
- Line: #E8EDF2 at 2px, round caps/joins. Water line / surface: #5FB3A3 dashed. Accent for the moving part / "pull here": #F2B35B.
- Labels: Inter/system-ui, 12px, #AEB9C5, with thin leader lines. Every part in `parts` is labeled on the main diagram.
- Knot steps: one SVG per step showing the tag end in #F2B35B and the standing line in #E8EDF2, with a small arrow for the next move.
- No brand logos or trademarked artwork; generic shapes only (a "flasher", a "hoochie", a "spoon").
