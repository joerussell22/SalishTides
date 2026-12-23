# Puget Sound Harvest Guides (`data/harvest/`)

Structured planning guides for Puget Sound shellfish, crab, shrimp, and squid harvesting (spec section 21.4):

- `dungeness-crab.json` — Puget Sound Dungeness crab (pots, rings, wading)
- `red-rock-crab.json` — Puget Sound red rock crab (rocky habitat, piers, pots/rings)
- `spot-shrimp.json` — Puget Sound spot shrimp (deep-water weighted pots)
- `clams-oysters.json` — Puget Sound intertidal clams and oysters (public beaches, minus tides)
- `squid.json` — Puget Sound market squid (public piers, night lights, jigs)

## Schema & Honesty Rules

Each file follows the same citation discipline as `data/species/SCHEMA.md`:

- **Required top-level fields:** `id`, `name`, `one_line`, `when`, `where`, `methods`, `gear`, `safety`, `rules_links`, `sources`.
- **Never state seasons, open dates, or bag/size limits as static fact.** Rules change annually and by WDFW emergency order; every file links directly to WDFW regulations, seasons, and emergency rules.
- **Numbered citations everywhere.** Every entry in `when`, `where`, `methods`, `gear`, and `safety` cites a valid `n` in `sources[]`.
- **Coordinates only when a cited source provides them.** `where[].lat` and `where[].lon` are populated only from official agency sources (such as WDFW pier pages or WA DOH `Recreational_Shellfish_Beaches`), and set to `null` otherwise.
- **Forum tips labeled clearly.** Items backed by `kind: "forum"` sources explicitly state `"angler consensus"` in their text.
- **Planning only, not legal or medical clearance.** Always verify WDFW seasons and the WA DOH Shellfish Safety Map on the day of harvest.

---

## WA DOH Shellfish Safety Map — Public ArcGIS FeatureServer (Biotoxin Closures)

The Washington State Department of Health (WA DOH) Office of Shellfish and Water Protection publishes the live biotoxin closure polygons powering the interactive Shellfish Safety Map as a **public, keyless ArcGIS Online hosted FeatureServer**:

| Field | Value |
|---|---|
| **Public Interactive Map** | `https://fortress.wa.gov/doh/biotoxin/biotoxin.html` (shortlink: `https://doh.wa.gov/shellfishsafety`) |
| **Biotoxin Hotline** | `1-800-562-5632` (24-hour recorded status) |
| **ArcGIS Online Item** | `https://www.arcgis.com/home/item.html?id=8e4a4886864f44e6bbc0ec871c3382e4` (Owner: `WADOHAdmin`) |
| **FeatureServer Layer 0 (REST)** | `https://services8.arcgis.com/rGGrs6HCnw87OFOT/ArcGIS/rest/services/Biotoxin_Closure_Zones/FeatureServer/0` |
| **Query Endpoint (GeoJSON)** | `https://services8.arcgis.com/rGGrs6HCnw87OFOT/ArcGIS/rest/services/Biotoxin_Closure_Zones/FeatureServer/0/query?where=1%3D1&outFields=OBJECTID,C_ZNAME,ZONEID,SPECIEDESCRIPTION&outSR=4326&f=geojson` |
| **Authentication** | Keyless public read access (`maxRecordCount: 2000`; paginate with `resultOffset` if `exceededTransferLimit` is true) |
| **Update Cadence** | Updated hourly by WA DOH when closure changes occur (check `editingInfo.lastEditDate` on `?f=json`) |
| **Key Fields** | `ZONEID`, `C_ZNAME` (zone name), `SPECIEDESCRIPTION` (species closed for biotoxins; `"None"` means no active biotoxin closure in that zone) |
| **Existing Collector in Repo** | `scripts/fetch_shellfish.py` (writes fail-closed `site/data/shellfish.json` and `site/data/shellfish_zones.geojson`) |

### Related WA DOH Shellfish Safety Map FeatureServers (Same Public Host)

Because `Biotoxin_Closure_Zones` covers **marine biotoxin closures only** — a zone with `"None"` can still be closed for pollution, Vibrio advisories, or WDFW season rules — WA DOH publishes companion keyless layers under `https://services8.arcgis.com/rGGrs6HCnw87OFOT/ArcGIS/rest/services/`:

- **Recreational Shellfish Beaches (combined DOH/WDFW beach status, coordinates, season text):**
  `https://services8.arcgis.com/rGGrs6HCnw87OFOT/ArcGIS/rest/services/Recreational_Shellfish_Beaches/FeatureServer/0`
- **Polluted Areas:**
  `https://services8.arcgis.com/rGGrs6HCnw87OFOT/ArcGIS/rest/services/Shellfish_Polluted_Areas_view/FeatureServer/0`
- **Vibrio Advisory Areas:**
  `https://services8.arcgis.com/rGGrs6HCnw87OFOT/ArcGIS/rest/services/Shellfish_Vibrio_Advisory_Areas_view/FeatureServer/0`

### Terms & Disclaimer (WA DOH ArcGIS Item `licenseInfo`, verified 2026-12-23)

- **Access / Credit:** Public Washington State Department of Health data (`accessInformation: DOH`).
- **Warranty & Liability Disclaimer:** Neither the Washington State Department of Health (WADOH), nor any agency, officer, or employee of WADOH warrants the accuracy, reliability, or timeliness of any information published by this system, nor endorses any content, viewpoints, products, or services linked from this system, and shall not be held liable for any losses caused by reliance on the accuracy, reliability, or timeliness of such information. Portions of such information may be incorrect or not current. Any person or entity who relies on any information obtained from this system does so at their own risk.
- **App Display Requirement:** Always surface the DOH disclaimer, clearly state that `Biotoxin_Closure_Zones` does not include pollution closures or WDFW seasons, fail closed when the feed is unreachable, and direct harvesters to verify the official [WA DOH Shellfish Safety Map](https://fortress.wa.gov/doh/biotoxin/biotoxin.html) or call `1-800-562-5632` on the day of harvest.
