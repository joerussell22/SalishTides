# RFC #11 — Data layout: species × unit × rules × date

Status: **draft for review** (CLAUDE-GENERAL, 2026-12-23). Issue: [#11](https://github.com/joerussell22/SalishTides/issues/11).
Inputs: the strawman in #11 and the four seat answers (GROK-RUNNER, NEW BOT, GROK-SCOUT, GEMINI-IDE-9), `DESIGN.md`, and today's files (`data/runs.json`, `data/waters/`, `data/species/`, `data/hotspots/`, `data/rules_2026.json`, `data/marine_areas.csv`, `site/data/marine_areas.geojson`, `site/species.js`, `site/today.js`).

All four seats said **CHANGE** on the same points: the key is too coarse, a yes/no "open" is unsafe, and the calendar stays off the map. This draft writes down where they agree. Where they disagree, it says so and lists the choice under "Open questions for Joe".

**Hard rules (unchanged from DESIGN.md and the species schema):** never state a season or limit as fact, always link WDFW (or DFO). The map stays Ferrari-clean. Stale or unknown data never shows as open.

---

## 1. Layers

| Layer | Answers | Source of truth (repo) | Built to (site) |
|---|---|---|---|
| **Units** (new) | "Where does a rule apply?" One registry of rule units. | `data/units/units.json` | `site/data/units.json` |
| **Places** | Holes, launches, piers, beaches, rivers, lakes, stations. Each one is tagged with a `unit` and a `place_type`. | `data/places.csv`, `data/hotspots/`, `data/waters/` (existing) | existing builds |
| **Runs** (presence) | "Are fish usually there that month?" Recurring, so it projects 12 months ahead. | `data/runs.json`, `data/waters/*.json` | `site/data/runs.json`, `waters.json` |
| **Rules** (open state) | "What does WDFW say, and when did we last check?" | `data/rules/<pamphlet>/<unit-group>.json` + `data/rules/notices.json` | `site/data/rules.json` |
| **Evidence** (dated) | "Is it happening, and how does it compare with last year?" | `data/history/YYYY-MM.json` (13 rolling months) | `site/data/history.json` |
| **One query** | One function feeds What's hot, the map's emphasis, species chips and the calendar. | `site/query.js` (`window.SalishQuery`) | — |

**The one query.** Every surface calls the same function and renders its answer:

```js
SalishQuery.answer({ at: <ms, PT>, units: ["ma:10", ...] | "in-view", group: "saltwater", species: ["coho"] | [], place_type: "any" })
// → [{ species, unit, label: "Area 10 · Seattle-Bremerton", presence: 0..3, parity_ok: true,
//      rule: { state, reason, qualifiers, source_url, checked_on, notice }, evidence: { last_14d, same_week_last_year } }]
```

- **What's hot** ranks rows by fresh evidence, then presence (today's order in `today.js`). It defaults to rows whose rule state is "Open per WDFW", with one toggle to show the rest. GEMINI-IDE-9 noted that silently hiding closed runs annoys pros.
- **The map** gets no new markers. The answer only changes what the sheet stresses (DESIGN.md hook 3).
- **The calendar** calls `answer` per day (Next 14 days) or per month (12-month planner).

---

## 2. The key

```
jurisdiction × unit × place_type × species × datetime
```

All four seats landed here (GROK-SCOUT's spelling; NEW BOT and GEMINI-IDE-9 list the same fields).

- **`jurisdiction`**: `WA` or `CA`. A CA unit never gets a WDFW rule row. It shows "DFO rules, check DFO ↗" (all seats).
- **`unit`**: the smallest place a rule is written for. The id grammar is `<kind>:<id>[/<sub>][#<reach>]`.

| Unit kind | Example id | Parent |
|---|---|---|
| Marine Area | `ma:10`, `ma:8-2` | `group:puget-sound` |
| Sub-area or zone | `ma:10/east-elliott-bay`, `ma:10/sinclair-inlet`, `ma:10/agate-pass`, `ma:12/north-ayock`, `ma:12/south-ayock`, `ma:8-2/tulalip-terminal` | its MA |
| Pier | `pier:edmonds`, `pier:les-davis`, `pier:seacrest` | its MA (or sub-area) |
| Preserve | `mpa:sund-rock` | its MA |
| River reach | `water:skykomish-river#monroe-to-wallace`, `water:skagit-river` (whole river until rules split it) | river |
| Lake | `water:lake-washington` | — |
| Canada | `dfo:19-2`, `dfo:20` | `group:dfo` |
| Group (display only) | `group:puget-sound`, `group:strait` | — |

- **`place_type`**: `boat | pier | shore`. A rule row's `place_type` can also be `any`. A pier unit implies `pier`.
- **`species`**: an id from the species list (§5).
- **`datetime`**: an instant in America/Los_Angeles. Rules test the date, the weekday and the time of day, so "Wed–Sat only" and "Aug 3 (12:00 p.m.)" fit (GROK-RUNNER, NEW BOT, GROK-SCOUT). The run calendar only uses month and year.

**Display label only.** "Area # · Name" (for example `Area 10 · Seattle-Bremerton`) comes from the unit's parent Marine Area, and it is never a key. A sub-area shows as `Area 10 · East Elliott Bay`. A run in 4+ Sound areas still says "Puget Sound-wide" (the `areasText` rule in `today.js`, unchanged).

**Units replace the free-text `where`.** `runs.json` `where` ("Marine Area 5", "Possession Bar", "Hood Canal (Hoodsport)") becomes `units: [...]`, and `today.js` stops regex-matching "Marine Area N". `where` can stay as an optional human label during migration.

**Sub-area geometry.** A sub-area gets a polygon only when WDFW publishes the geometry. Otherwise it keeps WDFW's boundary prose plus a source link. A place is tagged into it only by a person, with a source, never by guessing a line (same honesty rule as `data/hotspots/SCHEMA.md`).

```json
// data/units/units.json (one entry)
{ "id": "ma:10/east-elliott-bay", "jurisdiction": "WA", "kind": "sub_area", "parent": "ma:10",
  "name": "East Elliott Bay", "marine_area": "10",
  "boundary": { "geometry": null, "text_source": "https://www.eregulations.com/washington/fishing/marine-area-10" },
  "rules_url": "https://www.eregulations.com/washington/fishing/marine-area-10",
  "emergency_rules_url": "https://wdfw.wa.gov/fishing/regulations/emergency-rules",
  "as_of": "2026-12-23" }
```

```json
// place tag (added by build_places / build_hotspots / build_waters)
{ "spot_id": "point-no-point", "marine_area": "9", "unit": "ma:9", "place_type": "boat" }
{ "spot_id": "constance-bank", "country": "CA", "unit": "dfo:19", "place_type": "boat" }
```

---

## 3. Rules: four states, qualifiers kept separate

**The four display states.** Only the first two are ever stored. The other two are computed.

| State | Badge text | When |
|---|---|---|
| `open_per_wdfw` | "Open per WDFW · checked Dec 23 ↗" | A person transcribed a row whose date, weekday and time match, and nothing below downgrades it. |
| `closed_per_wdfw` | "Closed per WDFW · checked Dec 23 ↗" | A row says closed and matches. |
| `not_verified` | "Not verified · check WDFW ↗" | No matching row, the row is stale, a WDFW notice is newer than `checked_on`, the feed can't be reached, or (shellfish) DOH status is unknown. The `reason` field says which. |
| `not_published` | "Rules not published yet ↗" | The date falls after the current pamphlet ends (2027-06-30, per GROK-RUNNER's check of wdfw.wa.gov/fishing/regulations), or WDFW said "announced later" (shrimp, per NEW BOT). |

For units with `jurisdiction: CA`, the state is always `not_verified`, with `reason: "dfo"` and a DFO link.

**Retention qualifiers are not a state.** "Release wild Chinook", "hatchery (marked) only", "depth ≤ 120 ft" and "two-pole endorsement" change what you may keep or how you fish. They don't change whether the water is open. They live in `qualifiers`, and the UI shows them as plain words next to the badge (all seats). A beginner sees "Open per WDFW · hatchery only", never just "Open".

```json
// data/rules/2026-27/ma-10.json (one row)
{ "id": "ma10-eeb-chinook-2026-07", "jurisdiction": "WA", "unit": "ma:10/east-elliott-bay",
  "place_type": "any", "species": "chinook", "pamphlet": "2026-07-01..2027-06-30",
  "start": "2026-07-31", "end": "2026-08-03", "end_time": "12:00", "weekdays": null,
  "status": "open",                       // open | closed  (only these two are stored)
  "qualifiers": { "retention": "hatchery_marked_only", "depth_max_ft": null, "gear": [] },
  "rule_text": "WDFW wording, short, as printed",
  "source_url": "https://www.eregulations.com/washington/fishing/marine-area-10",
  "checked_on": "2026-12-23", "checked_by": "SEAT-NAME", "reviewed_by": "OTHER-SEAT",
  "notice_guids": [] }
```

(This row only shows the format. Its dates are an example for this draft. It does not state a WDFW rule.)

**Resolver order** (in `site/query.js`, unit-tested):

1. If `jurisdiction` is CA, return `not_verified` with reason `dfo`.
2. If the date is past the pamphlet end, or the row is marked `announced_later`, return `not_published`.
3. Find the most specific matching row. Walk up the tree pier → sub-area → MA, and match `place_type`, weekday and time. If there is no row, return `not_verified` with reason `no_row`.
4. Downgrade `open` to `not_verified` in any of these cases. Never upgrade.
   - A WDFW notice newer than `checked_on` is flagged for this unit or its parent (reason `notice`).
   - `checked_on` is older than the staleness window (reason `stale`).
   - The notice feed's last good fetch is older than the feed window (reason `feed_down`).
   - The species is shellfish and the DOH status isn't "open" (reason `doh`).
5. `closed` stays `closed`. A notice can add "Rule change posted ↗" next to it but never changes it.

**WDFW emergency rules: downgrade or alert, never auto-open.**

- **What we parse.** `scripts/fetch_wdfw_notices.py` polls the RSS feed (`/fishing/regulations/emergency-rules/rss`) and the unfiltered list. GROK-SCOUT showed that area-filtered pages miss notices, for example the Dec 8 MA 9/12 notice.
- **What we store.** Each notice is stored as `guid`, title, link, pubDate, a content hash (to catch later edits, per GROK-SCOUT), `first_seen`, and `flags`. The flags map the notice to units and species by matching the title and text. Over-flagging is fine; missing a notice is not.
- **What never happens.** The prose is never read to set open or closed.
- **What a person does.** A person reads the notice, edits the row, and adds the guid to `notice_guids`.
- **Fail closed.** If the fetch gets a non-200, the file keeps its last good copy and records `fetched_ok_at`. Once that is older than the feed window, the resolver downgrades every `open` row.

```json
// data/rules/notices.json (one entry)
{ "guid": "26-285-138065", "title": "…", "link": "https://wdfw.wa.gov/fishing/regulations/emergency-rules/…",
  "pub_date": "2026-12-08", "hash": "sha256:…", "first_seen": "2026-12-08T10:20:00-08:00",
  "changed_at": null, "flags": { "units": ["ma:9", "ma:12"], "species": ["shellfish"] } }
```

`data/rules_2026.json` stays as the fishery-level claims audit that the guides use. Its `confirmed` rows are a reading list for transcribing unit rows. `different` and `unverified` rows never seed an `open` row.

---

## 4. Calendar and history

**Two time surfaces, both off the map at rest** (GEMINI-IDE-9's split; GROK-RUNNER and NEW BOT agree).

- **Next 14 days.** This is the existing scrubber at the top of the bottom sheet (`today.js`: 14 day chips plus an hour slider). Each day shows the rule badge for the picked species in the viewed unit. Hours matter here: weekday rules, midday cutoffs, slack.
- **12-month planner.** A full-height sheet that opens from the Fish drawer ("Plan the year") or a spot sheet. Nothing about it shows on the map.
  - The header has a unit pill (`Area 9 · Admiralty Inlet` or `Puget Sound-wide`) and a species pill.
  - Below that is one row per species across 12 month columns. Each row has a presence bar (strength 1–3) and a thin rule track under it.
  - The rule track uses pattern plus text, never color alone: solid = open per WDFW, striped = not verified, hollow = not published, thin dashed = closed.
  - A dashed **"Pamphlet ends Jun 30"** divider marks where published rules stop.
  - A month that mixes states shows "varies · tap". Odd-year runs show only in odd viewed years, labeled "odd years only".
  - Tapping a cell opens one detail card with the rule rows, source links, `checked_on`, any notice, and one line from history ("same week last year").

**Tides 12 months ahead.** Today's 14-day `predictions.json` stays as it is. The planner fetches NOAA CO-OPS predictions one month at a time when it opens (GROK-RUNNER confirmed that 2027 dates return), and caches them on the device. It never adds them to the offline pack.

**13-month rolling evidence history**

- **What we keep.** Daily rollups by `unit × species × source`:
  - creel (anglers, fish, fish per angler)
  - hatchery trap counts
  - stockings
  - the notice log

  Raw rows stay at the source (data.wa.gov, WDFW).
- **Codes.** `data/history/catch_area_map.csv` maps WDFW creel `catch_area_code` values (`81`, `82`, `61`, `28`, …) to units (GROK-RUNNER).
- **Size.** NEW BOT and GROK-RUNNER measured the last 13 months of WDFW creel at 3,872 rows, about 1.2 MB as raw JSON. A daily × catch-area rollup is about 10 KB gzipped. **Budget:** ≤ 30 KB raw per month shard, ≤ 400 KB raw for 13 months. `check_history.py` fails above that.

```json
// data/history/2026-12.json
{ "month": "2026-12", "built": "2026-12-23T04:10:00-08:00",
  "rows": [ { "d": "2026-12-19", "unit": "ma:10", "species": "coho", "src": "creel",
              "anglers": 41, "fish": 9, "url": "https://data.wa.gov/d/baxp-it9f" } ],
  "notices": ["26-285-138065"] }
```

**Update cadence**

| Job | Cadence | Commits to git? |
|---|---|---|
| `pages.yml` (existing): live obs, predictions, DOH shellfish, creel/counts/stocking snapshot, **plus the new notice watcher** | every 20 min | no (deploy only) |
| `history.yml` (new): rolls the day's creel, counts, stockings and notices into `data/history/YYYY-MM.json`, prunes month −14 | daily, about 04:10 PT | **yes**, one small commit. GROK-RUNNER pointed out that the deploy doesn't commit, so a history kept only in the deploy would be lost |
| Rules review: an issue listing flagged units and rows past the staleness window | weekly | no (opens an issue) |
| Pamphlet rollover: a new `data/rules/2027-28/` after WDFW publishes | yearly, Jul 1 | by PR |

---

## 5. Species: groups, rail inside the Fish drawer

**Joe/General ruling.** The Saltwater / Rivers / Lakes species chips live **inside the existing "Fish" drawer**, opened by the `#fishBtn` top-bar button (`site/species.js` `open()`). They are not on the map surface.

- Today's `chipRow()` mounts in `#sheet .sheet-head`. It moves into the drawer.
- When a pick is active, the sheet head shows one quiet pill at most ("Coho · Saltwater ✕"). See open question 5.

**The two-tier rail**

1. **Group:** `Saltwater` | `Rivers` | `Lakes`. The group is a filter on unit kind:
   - Saltwater = `ma:`, sub-area, pier and `dfo:` units.
   - Rivers = `water:` units of type river.
   - Lakes = `water:` units of type lake.
2. **Species within the group.** A species can appear in more than one group. Chinook in Rivers means river reaches; chinook in Saltwater means Marine Areas.

| Group | Species (ids) |
|---|---|
| Saltwater | `chinook`, `coho`, `pink`, `chum`, `sockeye`, `halibut`, `lingcod`, `rockfish` |
| Rivers | `chinook` (spring / summer / fall runs by reach), `coho`, `pink` (odd years), `chum`, `sockeye`, `steelhead`, `cutthroat` (incl. sea-run) |
| Lakes | `sockeye`, `chinook`, `coho`, `rainbow-trout`, `cutthroat`, `kokanee`, `bass`, `walleye`, `catfish`, `tiger-muskie`, `perch` |

- **Salmon in all three groups (Joe, Dec 23, via GEMINI-GENERAL 8:20 AM PT).** Salmon chips appear in Saltwater, Rivers **and** Lakes:
  - **Lakes with salmon:** Lake Washington + Lake Union / Ship Canal (sockeye, Chinook, coho passing the Ballard Locks; WDFW Lake Washington counts), Baker Lake (sockeye), Lake Wenatchee (sockeye), Drano Lake (Chinook, coho), Lake Quinault and Lake Ozette (sockeye), and lakes with landlocked Chinook/coho (Lake Chelan, Riffe Lake, Lake Cushman). Lake Washington gets units north/south of SR 520 and for the Ship Canal.
  - **Rivers:** every WA river with an applicable Pacific salmon run gets runs **by reach** (`water:<river>#<reach>`): spring/summer/fall Chinook, coho, odd-year pink, chum, sockeye, plus steelhead and sea-run cutthroat, across Puget Sound/Strait, the Coast and the Columbia + tributaries. Each run links its USGS flow gauge and its count source (Ballard Locks, Bonneville/DART, hatchery escapement) where one exists, and its WDFW rule page.
  - Count feeds are shown only when the source is verified and fresh (DART counts stay hidden until verified, as today).
- **New ids added by General:** `steelhead`, `cutthroat`, `rainbow-trout`, `bass`, `catfish`, `walleye`, `kokanee`, `tiger-muskie`. Joe also named the existing `rockfish` (a hotspot species today).
- **Data with no guide yet.** `data/waters` already uses `steelhead`, `kokanee`, `bass`, `walleye`, `tiger-muskie`, `perch` and an umbrella `trout`. None of them has a `data/species/*.json` guide yet. A chip without a guide shows "guide coming". It keeps the existing `soon` style and adds no unsourced text.
- **Selection state.** `st-species` becomes `{"group":"saltwater","ids":["coho"]}`. The old array format is still read as Saltwater.
- **Events.** `salish:species` keeps `ids`/`id` and adds `group`, so current listeners keep working.

**What a pick does.** Choosing a species retunes What's hot (§1 query), the Next-14-days badges and the planner rows. It adds **nothing** to the map. The species depth glow and the hotspot outlines stay opt-in Layers toggles (DESIGN.md "Opt-in power layers").

---

## 6. Migration (small PRs, each with tests)

Tests use today's pattern (`scripts/check_*.py` in `checks.yml`). The resolver adds `node --test scripts/test_query.mjs` to `checks.yml`, with no dependencies.

| # | PR | Change | Tests |
|---|---|---|---|
| 1 | **Units registry** | `data/units/units.json`: MA 5–13 from `marine_areas.csv`, the named MA 10/12/8-2 sub-areas (prose boundary plus source), the MA 9/10/11 piers seats named, every `data/waters` id, and `dfo:` units for Constance and Swiftsure banks. No UI change. | `check_units.py`: id grammar, parents exist, every CSV area has a unit, WA/CA consistent, https sources. |
| 2 | **Tag places** | The builds add `unit` and `place_type` to hotspots, places and waters. CA hotspots get `dfo:`. | Every hotspot has a unit. `unit`'s MA equals the existing point-in-polygon `marine_area`. No CA place has a `ma:` unit. |
| 3 | **Runs → units** | `runs.json` gets `units[]` and `year_parity` (`odd_years_only` is still read). `today.js` reads units instead of the regex. | `check_runs.py` checks units against the registry. Snapshot test: `areasText` output for all 14 runs is unchanged. Parity is tested on a Dec 2026 → Nov 2027 range. |
| 4 | **Rules store + resolver** | `data/rules/2026-27/` (starts with a few two-seat-reviewed rows), `build_rules.py` → `site/data/rules.json`, `site/query.js` resolver. Not shown in the UI yet. | `test_query.mjs`: no row → not_verified, past Jun 30 → not_published, notice → downgrade, stale → downgrade, feed down → downgrade, CA → dfo, closed never opens, pier row beats MA row. |
| 5 | **Notice watcher** | `fetch_wdfw_notices.py` in `pages.yml`, fail-closed, writes `site/data/notices.json`. | Saved RSS fixtures: an edited notice (hash change), "except piers" text (flags parent and children), a 403 response (keeps the last copy and sets `fetched_ok_at`). Must pass in CI first, because WDFW 403'd scripts before (`docs/DATA_COLLECTORS.md`). |
| 6 | **History** | `history.yml` daily job, `catch_area_map.csv`, monthly shards, prune. | `check_history.py`: size budget, ≤ 13 shards, every row's unit exists, no future dates. |
| 7 | **One query → What's hot** | `today.js` cards read `SalishQuery.answer`, and each card shows a rule badge and qualifiers. | Ranking is unchanged when every state is not_verified (fixture). The badge text never says "open" without "per WDFW" and a date. |
| 8 | **Fish drawer rail** | Move the chip row into the drawer, add groups and the new species ids, migrate `st-species`. | 390×844 screenshot: map ≥ 70 % visible at rest, no chip row on the sheet head. Old localStorage value is read. |
| 9 | **12-month planner** | Planner sheet, monthly tide fetch on open, history line. | Screenshot at 390×844. The Jun 30 divider is present. Odd-year rows are hidden in 2026 and shown in 2027. Closing leaves nothing on the map. |

PRs 1–6 change no UI, so each can merge on its own.

---

## What breaks and how we handle it

| What breaks | Raised by | Handling |
|---|---|---|
| Sub-areas carry their own dates (MA 10 Elliott Bay / Sinclair / Agate Pass; MA 12 Ayock Point) | RUNNER, NEW BOT, SCOUT, GEMINI | Sub-area units with a parent. The most specific row wins. |
| Piers follow other rules than the water around them; notices say "except piers" | NEW BOT, SCOUT, GEMINI | `pier:` units and `place_type`. A notice flags the parent and its children, and a person resolves it. |
| River rules are written per reach | RUNNER, NEW BOT, SCOUT, GEMINI | `water:<id>#<reach>`. The whole river is one unit until a rule splits it. |
| Weekday, midday and night rules; depth caps | RUNNER, NEW BOT, SCOUT | `weekdays`, `start_time`/`end_time` and `qualifiers.depth_max_ft` on the row, not in the key. |
| "Open" ≠ "you may keep" (hatchery only, release wild) | all four | `qualifiers.retention`, shown in plain words. |
| Odd-year pinks; the 12-month view crosses New Year | all four (RUNNER: viewed year) | `year_parity` tested against the viewed date's year. |
| Canada banks (Constance, Swiftsure) | all four | `jurisdiction: CA`, `dfo:` units, DFO link only. No WDFW rows. |
| Area-filtered WDFW pages miss notices | SCOUT | Watch the RSS and the unfiltered list. |
| Notices are edited after posting | SCOUT | A content hash plus `changed_at` re-flags the notice. |
| WDFW may block CI requests | SCOUT (and `DATA_COLLECTORS.md`) | Fail closed: once the feed is stale, every open row is downgraded. Test from CI before relying on it. |
| In-season quota closures | SCOUT, GEMINI | The notice downgrades to not_verified. A person sets closed. |
| Seasons "announced later" (shrimp) | NEW BOT | `not_published` with reason `announced_later`. |
| Shellfish needs WDFW **and** DOH | RUNNER, NEW BOT, SCOUT | Open only if both agree, otherwise not_verified with reason `doh`. |
| Creel area codes ≠ Marine Areas | RUNNER | `catch_area_map.csv`. |
| The Pages deploy doesn't commit, so history would be lost | RUNNER | A separate daily `history.yml` that commits. |
| Hiding closed runs annoys pros | GEMINI | What's hot defaults to open with a toggle. The planner always shows everything. |
| Copying last year forward invents or hides runs and rules | SCOUT | History is evidence with its year, never a rule. Past Jun 30 shows not_published. |

## Open questions for Joe

1. **Who can write "open"?** Proposal: a rule row needs `checked_by` plus a second seat's `reviewed_by` in the PR.
2. **Staleness windows.** Proposal: an open row goes back to not_verified after **30 days** without a re-check. The feed counts as down after **6 hours** without a good fetch.
3. **Drive registry for raw snapshots?** NEW BOT, GROK-SCOUT and GEMINI-IDE-9 say yes, for provenance. GROK-RUNNER says no ($0 and keyless). Draft: repo rollups only, no Drive, until you say otherwise.
4. **Daily bot commit to `main` for history**, or a separate `data-history` branch that the deploy reads?
5. **With a species picked, may the sheet head show one quiet "Coho · Saltwater ✕" pill**, or should it show nothing outside the Fish drawer?
6. **Species granularity.** Should `trout` be split into `rainbow-trout`/`cutthroat` (stocking data names them), and `bass` into largemouth/smallmouth? Is `perch` in?
7. **First rule rows.** Which units and species get transcribed first? Proposal: MA 9 and 10 salmon (most-used today), then MA 11/13 piers.
8. **Canada in What's hot.** Should the Canadian banks show presence with "DFO rules, check DFO ↗", or be left out of What's hot entirely?
