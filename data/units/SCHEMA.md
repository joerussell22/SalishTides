# `data/units/units.json` Schema

Canonical registry of **regulation units** for SalishTides, implementing [RFC #11 (`docs/RFC-11-DATA-LAYOUT.md`)](../../docs/RFC-11-DATA-LAYOUT.md).

A **unit** is the smallest geographic entity a fishing or shellfishing rule is written for. Places (`data/places.csv`, `data/hotspots/`, `data/waters/`), run calendars (`data/runs.json`), rule rows (`data/rules/`), and evidence rollups (`data/history/`) all reference units by `id`.

> **Hard rules:**
> - Never state a season, opening date, or bag limit as fact in this registry. Link to WDFW / WAC / eRegulations (WA) or DFO (CA).
> - Never invent sub-area polygons. Set `boundary.geometry` to `null` unless WDFW publishes official polygon geometry, and include WDFW/WAC boundary prose plus `boundary.text_source`.
> - Every unit must carry a verified `https://` `source_url`, `rules_url`, and `as_of` date (`YYYY-MM-DD`).
> - Canadian (`jurisdiction: "CA"`) units must link only to DFO (never WDFW, WAC, or WA eRegulations).

---

## Top-Level Structure

```json
{
  "schema": "salishtides.units.v1",
  "as_of": "2026-12-23",
  "sources": [
    { "label": "...", "url": "https://..." }
  ],
  "units": [ ... ]
}
```

---

## ID Grammar

Every unit `id` matches:

```regex
^(group|ma|pier|mpa|water|dfo):[a-z0-9-]+(?:/[a-z0-9-]+)?(?:#[a-z0-9-]+)?$
```

| Prefix | `kind` | `jurisdiction` | Examples | Parent |
|---|---|---|---|---|
| `group:<slug>` | `group` | `WA` or `CA` | `group:puget-sound`, `group:strait`, `group:coast`, `group:dfo` | `null` |
| `ma:<area>` | `marine_area` | `WA` | `ma:1`, `ma:2-1`, `ma:8-2`, `ma:10`, `ma:12` | `group:*` |
| `ma:<area>/<sub-slug>` | `sub_area` | `WA` | `ma:10/east-elliott-bay`, `ma:12/north-ayock`, `ma:8-2/tulalip-terminal` | `ma:<area>` |
| `pier:<slug>` | `pier` | `WA` | `pier:edmonds`, `pier:les-davis`, `pier:seacrest` | `ma:<area>` (or sub-area) |
| `mpa:<slug>` | `mpa` | `WA` | `mpa:sund-rock` | `ma:<area>` |
| `water:<id>` | `water` | `WA` | `water:skagit-river`, `water:lake-washington` | `null` (or whole river for `#<reach>`) |
| `water:<id>#<reach>` | `water` | `WA` | `water:skykomish-river#monroe-to-wallace` | `water:<id>` |
| `dfo:<area>` | `dfo` | `CA` | `dfo:19`, `dfo:20`, `dfo:121` | `group:dfo` |

---

## Unit Entry Fields

### Required Fields (Every Unit)

| Field | Type | Description |
|---|---|---|
| `id` | `string` | Globally unique unit identifier matching the ID grammar above. |
| `jurisdiction` | `"WA" \| "CA"` | Regulatory jurisdiction. `CA` is used only for `dfo:*` and `group:dfo`. |
| `kind` | `string` | One of `group`, `marine_area`, `sub_area`, `pier`, `mpa`, `water`, `dfo`. |
| `parent` | `string \| null` | Parent unit `id`, or `null` for top-level `group` and whole-water `water` units. Non-null parents must exist in `units.json` with no cycles. |
| `name` | `string` | Official display name (for `marine_area`, matches `site/data/marine_areas.geojson`). |
| `rules_url` | `string` | Primary `https://` official regulations URL (WDFW / eRegulations for WA; DFO for CA). |
| `source_url` | `string` | Authoritative `https://` source URL establishing the unit's identity/location. |
| `as_of` | `string` | Date (`YYYY-MM-DD`) the entry and URLs were last verified. |

### Optional / Kind-Specific Fields

| Field | Applies to | Type | Description |
|---|---|---|---|
| `marine_area` | `marine_area`, `sub_area`, `pier`, `mpa` | `string` | WDFW Marine Area code (`"1"`–`"13"`, `"2-1"`, `"2-2"`, `"8-1"`, `"8-2"`). |
| `dfo_area` | `dfo` | `string` | DFO Pacific Region Management Area code (`"19"`, `"20"`, `"121"`). |
| `emergency_rules_url` | WA units | `string` | WDFW emergency rules link (unfiltered or area-linked). |
| `boundary` | `marine_area`, `sub_area`, `mpa` | `object` | `{ "geometry": <string\|null>, "text": <string>, "text_source": <https url> }`. For `marine_area`, `geometry` references `"site/data/marine_areas.geojson"`. For `sub_area` and `mpa` without official published polygons, `geometry` is `null` and `text` holds concise WDFW/WAC boundary wording. |
| `place_type` | `pier` | `"pier"` | Implicit place type per RFC #11 §2 (`pier` units imply `place_type: "pier"`). |
| `wdfw_designated_pier` | `pier` | `boolean` | `true` when explicitly listed as a year-round designated fishing pier in WAC 220-313-060; `false` for other public access piers/docks sourced from `data/places.csv`. |
| `places_csv_names` | `pier` | `string[]` | Exact `name` value(s) from `data/places.csv` mapped to this unit (deduplicates overlapping Coastal Atlas rows). |
| `lat`, `lon` | `pier`, `water` | `number \| null` | WGS84 coordinates only when supplied by an authoritative source (`data/places.csv` or `data/waters/*.json`). `null` when not sourced. |
| `water_type` | `water` | `"river" \| "lake"` | Matches `type` in `data/waters/<id>.json`; powers the RFC #11 §5 Saltwater / Rivers / Lakes filter. |
| `region` | `water` | `string` | Region label from `data/waters/<id>.json`. |
| `enters` | `water` | `string \| null` | Receiving water / Marine Area note from `data/waters/<id>.json` (informational only; not a parent key). |

---

## Validation

Run locally or in CI:

```bash
python3 scripts/check_units.py
python3 scripts/check_repo.py
```

`scripts/check_units.py` is invoked automatically by `scripts/check_repo.py` and enforces:
1. Valid UTF-8 JSON with required top-level fields and unique unit `id`s.
2. Strict ID grammar and prefix-to-`kind` consistency.
3. Valid `https://` `source_url`, `rules_url`, and `boundary.text_source` (when present) plus `YYYY-MM-DD` `as_of` on every unit.
4. Parent existence and acyclicity (every non-null `parent` resolves in `units.json`; `marine_area`, `sub_area`, `pier`, `mpa`, and `dfo` require a non-null `parent`).
5. Jurisdiction isolation (`CA` units never link to WDFW/WAC/eRegulations; `WA` units never use `dfo:` IDs).
6. Ground-truth coverage:
   - Every Marine Area in `site/data/marine_areas.geojson` and `data/marine_areas.csv` has a matching `ma:<area>` unit with matching official name.
   - Every file in `data/waters/*.json` has a matching `water:<id>` unit with matching `water_type`.
   - Every `kind == "pier"` row in `data/places.csv` is mapped to a `pier:` unit.
   - Every rule row `unit` id in `data/rules/*.json` and `data/rules/**/*.json` exists in `units.json`.
7. Coordinate bounds and boundary honesty (`sub_area`/`mpa` without polygon geometry must supply `boundary.text` and `boundary.text_source`).
