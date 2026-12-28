# `data/guides/listings.json` Schema

Directory data for **Local Guides & Charters** rendered on `site/guides.html` (validated and copied to `site/data/guides.json` by `scripts/check_guides.py`).

> **Hard rules:**
> - **Ships empty until human-verified submissions arrive.** Never invent fake guide services, charter boats, or license numbers.
> - **Unverified listings never show.** Both `scripts/check_guides.py` and `site/guides.js` enforce that only listings with `verification.status === "verified"`, a valid `YYYY-MM-DD` `checked_on` date, an official `https://` `license_lookup_url`, and at least one verified license identifier (`wdfw_guide_license` or `uscg_captain_license`) are displayed.
> - **Sponsored transparency (FTC 16 CFR Part 255).** Any paid or sponsored listing must set `"sponsored": true`, which renders an explicit `"Sponsored"` label and `rel="sponsored noopener noreferrer"` link attribute.
> - **Zero payment code (`$0`).** Submissions arrive via the GitHub Issue Form (`.github/ISSUE_TEMPLATE/guide-listing.yml`) and are reviewed by a human before being added to `data/guides/listings.json`.

---

## Top-Level Structure

```json
{
  "schema": "salishtides.guides.v1",
  "as_of": "2026-12-23",
  "verification_policy": "Only listings with verification.status === 'verified' and a human-checked WDFW guide license or USCG captain credential are shown. Unverified submissions are never displayed.",
  "ftc_disclosure": "Listings labeled 'Sponsored' are paid placements in accordance with FTC disclosure guidelines (16 CFR Part 255). Sponsorship never affects WDFW/DFO regulations, safety notices, or open/closed status.",
  "wdfw_license_lookup_url": "https://wdfw.wa.gov/fishing/commercial/charters-guides",
  "submission_url": "https://github.com/joerussell22/SalishTides/issues/new?template=guide-listing.yml",
  "listings": []
}
```

---

## Listing Entry Fields

| Field | Type | Required | Description |
|---|---|---|---|
| `id` | `string` | Yes | Unique lowercase slug (`^[a-z0-9][a-z0-9-]*$`). Never reuse or rename after publishing. |
| `business_name` | `string` | Yes | Official business or vessel/guide name. |
| `service_type` | `"guide" \| "charter" \| "both"` | Yes | Whether the operator runs river/lake guide trips, saltwater charter boat trips, or both. |
| `port` | `string` | Yes | Public base town for a bank or visiting guide, or home port or launch town (e.g. `"Westport"`, `"Neah Bay"`, `"Edmonds"`, `"Seattle (Shilshole)"`). Used for `?port=` directory filtering from place cards. |
| `trip_styles` | `string[]` | Optional | List only formats the operator explicitly confirms during human review. Use `bank` for fishing on foot, `angler_boat` when the guide joins the customer on their boat, or `guide_boat` when the operator provides the boat. Multiple distinct values are allowed. Omit if unknown. Never infer from credentials, home port or service type. This describes the service, not trip availability or legal clearance for a specific outing. |
| `home_waters` | `string[]` | Yes | Non-empty list of human-readable waters/Marine Areas served (e.g. `["Marine Area 2 · Westport", "Marine Area 9 · Admiralty Inlet"]`). |
| `units` | `string[]` | Optional | Normalized RFC #11 unit IDs from `data/units/units.json` (e.g. `["ma:2"]`, `["water:skagit-river"]`). When present, every ID must exist in `data/units/units.json`. |
| `species` | `string[]` | Yes | Non-empty list of target species (e.g. `["chinook", "coho", "halibut", "lingcod"]`). |
| `contact_url` | `string` | Yes | Primary booking/contact URL (`https://...` or `mailto:...`). |
| `summary` | `string` | Optional | Short factual 1–2 sentence description of trips offered (no unverified claims or regulation promises). |
| `sponsored` | `boolean` | Yes | `true` for paid/sponsored placements (always renders `"Sponsored"` badge); `false` for standard listings. |
| `verification` | `object` | Yes | Human-checked licensing record (see below). |

### `verification` Object

| Field | Type | Required | Description |
|---|---|---|---|
| `status` | `"verified" \| "pending" \| "suspended"` | Yes | **Only `"verified"` listings render on `site/guides.html`.** Any other status is hidden fail-closed. |
| `wdfw_guide_license` | `string \| null` | Conditional | WDFW Food Fish Guide or Game Fish Guide license number. At least one of `wdfw_guide_license` or `uscg_captain_license` is required when `status === "verified"`. |
| `uscg_captain_license` | `string \| null` | Conditional | USCG Merchant Mariner Credential / OUPV / Master license reference (e.g. `"USCG OUPV #..."`). Required for inspected/uninspected saltwater passenger charters if WDFW guide license is not the primary credential. |
| `license_lookup_url` | `string` | Yes | Official verified `https://` lookup URL used during verification (e.g. WDFW charters/guides licensing). Never link retired portals such as `homeport.uscg.mil`. |
| `checked_on` | `string` | Yes | ISO date (`YYYY-MM-DD`) when a human last verified the license. |
| `checked_by` | `string` | Yes | Handle or name of the reviewer who verified the license. |

---

## Illustrative Examples (Documentation Only — Not Live Data)

The examples below illustrate the required JSON shape. **They are synthetic placeholders for schema documentation and do not exist in `data/guides/listings.json`.**

```json
{
  "listings": [
    {
      "id": "example-olympic-river-guide",
      "business_name": "Example Olympic River Guide Service",
      "service_type": "guide",
      "port": "Forks",
      "home_waters": [
        "Hoh River",
        "Sol Duc River"
      ],
      "units": [
        "water:hoh-river",
        "water:sol-duc-river"
      ],
      "species": [
        "steelhead",
        "chinook",
        "coho"
      ],
      "contact_url": "https://example.com/olympic-river-guide",
      "summary": "Drift-boat salmon and steelhead trips on Olympic Peninsula rivers.",
      "sponsored": false,
      "verification": {
        "status": "verified",
        "wdfw_guide_license": "WDFW-EXAMPLE-0000",
        "uscg_captain_license": null,
        "license_lookup_url": "https://wdfw.wa.gov/fishing/commercial/charters-guides",
        "checked_on": "2026-12-23",
        "checked_by": "human-reviewer"
      }
    },
    {
      "id": "example-westport-charter",
      "business_name": "Example Westport Charter Boat",
      "service_type": "charter",
      "port": "Westport",
      "home_waters": [
        "Marine Area 2 · Westport-Ocean Shores"
      ],
      "units": [
        "ma:2"
      ],
      "species": [
        "chinook",
        "coho",
        "halibut",
        "lingcod",
        "rockfish"
      ],
      "contact_url": "https://example.com/westport-charter",
      "summary": "Full-day ocean bottomfish, halibut, and salmon charters departing Westport Marina.",
      "sponsored": true,
      "verification": {
        "status": "verified",
        "wdfw_guide_license": "WDFW-EXAMPLE-1111",
        "uscg_captain_license": "USCG-MMC-EXAMPLE-2222",
        "license_lookup_url": "https://wdfw.wa.gov/fishing/commercial/charters-guides",
        "checked_on": "2026-12-23",
        "checked_by": "human-reviewer"
      }
    }
  ]
}
```

---

## Validation

Run locally or via `scripts/check_repo.py`:

```bash
python3 scripts/check_guides.py
python3 scripts/check_repo.py
```
