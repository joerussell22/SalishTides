# `data/guides/listings.json` Schema

Directory data for **Local Guides & Charters** rendered on `site/charters.html` (validated and projected to `site/data/guides.json` by `scripts/check_guides.py`).

> **Hard rules:**
> - **Ships empty until human-verified submissions arrive.** Never invent fake guide services, charter boats, or license numbers.
> - **Unverified listings never show.** A human checks WDFW licensing for each listing and USCG captain credentials for marine trips and charters. Only check dates and results are public. Keep credential numbers outside source control, links, public forms and site data.
> - **Sponsored transparency (FTC 16 CFR Part 255).** Any paid or sponsored listing must set `"sponsored": true`, which renders an explicit `"Sponsored"` label and `rel="sponsored noopener noreferrer"` link attribute.
> - **Zero payment code (`$0`).** Submissions arrive via the GitHub Issue Form (`.github/ISSUE_TEMPLATE/guide-listing.yml`) and are reviewed by a human before being added to `data/guides/listings.json`.

---

## Top-Level Structure

```json
{
  "schema": "salishtides.guides.v1",
  "as_of": "2026-12-23",
  "verification_policy": "A human checks WDFW licensing for each listing and USCG captain credentials for marine trips and charters. Only check dates and results are public.",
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
| `water_type` | `"freshwater"\|"marine"\|"both"` | Yes | Human-reviewed scope of service. |
| `port` | `string` | Yes | Primary home port or launch town (e.g. `"Westport"`, `"Neah Bay"`, `"Edmonds"`, `"Seattle (Shilshole)"`). Used for `?port=` directory filtering from place cards. |
| `home_waters` | `string[]` | Yes | Non-empty list of human-readable waters/Marine Areas served (e.g. `["Marine Area 2 · Westport", "Marine Area 9 · Admiralty Inlet"]`). |
| `units` | `string[]` | Optional | Normalized RFC #11 unit IDs from `data/units/units.json` (e.g. `["ma:2"]`, `["water:skagit-river"]`). When present, every ID must exist in `data/units/units.json`. |
| `species` | `string[]` | Yes | Non-empty list of target species (e.g. `["chinook", "coho", "halibut", "lingcod"]`). |
| `contact_url` | `string` | Yes | Primary booking/contact URL (`https://...` or `mailto:...`). |
| `summary` | `string` | Optional | Short factual 1–2 sentence description of trips offered (no unverified claims or regulation promises). |
| `sponsored` | `boolean` | Yes | `true` for paid/sponsored placements (always renders `"Sponsored"` badge); `false` for standard listings. |
| `verification` | `object` | Yes | Human-checked licensing record (see below). |

### Verification

Record the outcome of a human check. Keep identifying documents, credential references and numbers outside the repository and the public issue form.

| Field | Source | Public output |
|---|---|---|
| `status` | verified, pending or suspended | Only verified entries |
| `wdfw_verified` | Boolean. Required true for every verified operator | Boolean |
| `uscg_verified` | Boolean. Required true for marine trips, charter boats, mixed or uncertain scopes | Boolean |
| `checked_on` | Real review date in YYYY-MM-DD | Date |
| `license_lookup_url` | https://wdfw.wa.gov/fishing/commercial/charters-guides | Generic WDFW link |
| `checked_by` | Reviewer handle | Omitted |

The WDFW-only exception applies to a freshwater guide with explicit inland `water:` units and no conflicting marine evidence. A reviewer must confirm the scope and ensure all free text and public links are free of credential details. These are SalishTides directory checks. The application does not query an agency or issue licenses.
