import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const require = createRequire(import.meta.url);

const SRC = fs.readFileSync(path.join(ROOT, "site", "statewide-places.js"), "utf8");
const SW_CJS = require(path.join(ROOT, "site", "statewide-places.js"));

const WATERS_DOC = JSON.parse(fs.readFileSync(path.join(ROOT, "site", "data", "waters.json"), "utf8"));
const PLACES_DOC = JSON.parse(fs.readFileSync(path.join(ROOT, "site", "data", "places.geojson"), "utf8"));
const HOTSPOTS_DOC = JSON.parse(fs.readFileSync(path.join(ROOT, "site", "data", "hotspots.json"), "utf8"));
const MA_DOC = JSON.parse(fs.readFileSync(path.join(ROOT, "site", "data", "marine_areas.geojson"), "utf8"));

const NOW_VALID_MS = Date.parse("2026-12-28T18:00:00Z");

function loadInVm() {
  const ctx = {
    window: null,
    Date,
    Math,
    Object,
    Array,
    String,
    Number,
    RegExp,
    isFinite
  };
  ctx.window = ctx;
  vm.runInNewContext(SRC, ctx, { filename: "site/statewide-places.js" });
  return ctx.SalishStatewide;
}

function lookupSourceRecord(place) {
  const fullPath = path.join(ROOT, place.source_file);
  assert.ok(fs.existsSync(fullPath), `${place.id}: cited source_file must exist (${place.source_file})`);
  const doc = JSON.parse(fs.readFileSync(fullPath, "utf8"));

  if (place.source_file === "site/data/places.geojson") {
    const f = doc.features.find((x) => x.properties && x.properties.name === place.source_id);
    assert.ok(f, `${place.id}: source_id "${place.source_id}" must exist in places.geojson`);
    return {
      lat: f.geometry.coordinates[1],
      lon: f.geometry.coordinates[0],
      verifiedDate: f.properties.as_of,
      rawText: JSON.stringify(f.properties),
      raw: f.properties
    };
  }
  if (place.source_file === "site/data/waters.json") {
    const w = doc.waters.find((x) => x.id === place.source_id);
    assert.ok(w, `${place.id}: source_id "${place.source_id}" must exist in waters.json`);
    return {
      lat: w.lat,
      lon: w.lon,
      verifiedDate: w.coords && w.coords.as_of,
      rawText: JSON.stringify({ name: w.name, note: w.note, coords: w.coords }),
      raw: w
    };
  }
  if (place.source_file === "site/data/hotspots.json") {
    const s = doc.spots.find((x) => x.spot_id === place.source_id);
    assert.ok(s, `${place.id}: source_id "${place.source_id}" must exist in hotspots.json`);
    return {
      lat: s.lat,
      lon: s.lon,
      verifiedDate: s.as_of,
      rawText: JSON.stringify(s),
      raw: s
    };
  }
  if (place.source_file.startsWith("data/lake_recon/")) {
    const s = (doc.spots || []).find((x) => x.name === place.source_id);
    assert.ok(s, `${place.id}: source_id "${place.source_id}" must exist in ${place.source_file}`);
    return {
      lat: s.lat,
      lon: s.lon,
      verifiedDate: s.checked_on,
      rawText: JSON.stringify(s),
      raw: s
    };
  }
  assert.fail(`Unsupported source_file: ${place.source_file}`);
}

const plain = (v) => JSON.parse(JSON.stringify(v));

test("exports window.SalishStatewide and CommonJS module.exports with frozen WA_BOUNDS and PLACES", () => {
  const sw = loadInVm();
  assert.ok(sw, "window.SalishStatewide must be defined");
  assert.ok(SW_CJS, "CommonJS module.exports must be defined");
  assert.deepEqual(plain(sw.WA_BOUNDS), [[-124.85, 45.54], [-116.91, 49.00]]);
  assert.deepEqual(SW_CJS.WA_BOUNDS, [[-124.85, 45.54], [-116.91, 49.00]]);
  assert.equal(Object.isFrozen(sw), true);
  assert.equal(Object.isFrozen(sw.WA_BOUNDS), true);
  assert.equal(Object.isFrozen(sw.PLACES), true);
  assert.ok(sw.PLACES.length >= 9 && sw.PLACES.length <= 12, `expected 9-12 verified places, got ${sw.PLACES.length}`);
  for (const p of sw.PLACES) {
    assert.equal(Object.isFrozen(p), true, `${p.id} must be frozen`);
    assert.equal(Object.isFrozen(p.open_action), true, `${p.id}.open_action must be frozen`);
    assert.equal(sw.getPlaceById(p.id), p, `getPlaceById(${p.id}) must return exact place`);
  }
  assert.equal(sw.getPlaceById("nonexistent"), null);
  assert.equal(sw.getPlaceById(""), null);
  assert.equal(sw.getPlaceById(null), null);
});

test("every selected place exists in its cited in-repo source with exact matching coordinates, valid ISO date, and complete provenance", () => {
  const sw = loadInVm();
  const seenIds = new Set();
  const seenPriorities = new Set();

  for (const p of sw.PLACES) {
    assert.ok(!seenIds.has(p.id), `duplicate place id: ${p.id}`);
    seenIds.add(p.id);
    assert.ok(Number.isInteger(p.priority) && p.priority >= 1 && !seenPriorities.has(p.priority), `unique positive integer priority for ${p.id}`);
    seenPriorities.add(p.priority);

    assert.ok(["west", "central", "east"].includes(p.region), `valid region for ${p.id}`);
    assert.ok(["coast", "strait", "puget", "central", "east"].includes(p.basin), `valid basin for ${p.id}`);
    assert.ok(p.lat >= sw.WA_BOUNDS[0][1] && p.lat <= sw.WA_BOUNDS[1][1], `${p.id} lat inside WA_BOUNDS`);
    assert.ok(p.lon >= sw.WA_BOUNDS[0][0] && p.lon <= sw.WA_BOUNDS[1][0], `${p.id} lon inside WA_BOUNDS`);
    assert.match(p.verified_date, /^\d{4}-\d{2}-\d{2}$/, `${p.id} verified_date is ISO YYYY-MM-DD`);
    assert.ok(typeof p.age_cutoff_days === "number" && p.age_cutoff_days > 0, `${p.id} explicit age_cutoff_days`);
    assert.ok(typeof p.source_agency === "string" && p.source_agency.length > 0, `${p.id} non-empty source_agency`);
    assert.match(p.source_url, /^https:\/\//, `${p.id} valid https source_url`);
    assert.ok(typeof p.access_note === "string" && p.access_note.length > 0, `${p.id} non-empty access_note`);
    assert.equal(typeof p.is_marine, "boolean", `${p.id} explicit boolean is_marine`);
    assert.ok(["hotspot", "place", "water", "recon_spot"].includes(p.open_action.type), `${p.id} valid open_action.type`);
    assert.ok(typeof p.open_action.id === "string" && p.open_action.id.length > 0, `${p.id} non-empty open_action.id`);
    if (p.open_action.area_id) {
      assert.ok(
        MA_DOC.features.some((f) => String(f.properties.area) === p.open_action.area_id),
        `${p.id} area_id ${p.open_action.area_id} exists in marine_areas.geojson`
      );
    }

    const src = lookupSourceRecord(p);
    assert.ok(Math.abs(src.lat - p.lat) < 1e-6, `${p.id} lat must match source (${p.lat} vs ${src.lat})`);
    assert.ok(Math.abs(src.lon - p.lon) < 1e-6, `${p.id} lon must match source (${p.lon} vs ${src.lon})`);
    assert.equal(p.verified_date, src.verifiedDate, `${p.id} verified_date must match source date`);
    // Verify real source_url matches in-repo source record
    const expectedUrl = src.raw.source_url || (src.raw.coords && src.raw.coords.url);
    assert.equal(p.source_url, expectedUrl, `${p.id} source_url must match cited in-repo source URL`);
    // Verify explicit caveats are retained verbatim (never softened!)
    if (src.raw.access) {
      assert.equal(p.access_note, src.raw.access, `${p.id} access_note must preserve source access text verbatim`);
    }
  }

  // Verify inland West WA rivers are explicitly marked is_marine === false and access_type === "geographic-reference" with no public access promised (#88/#93)
  for (const riverId of ["wa-west-coast-chehalis", "wa-west-strait-dungeness", "wa-west-coast-hoh"]) {
    const p = sw.getPlaceById(riverId);
    assert.ok(p && p.region === "west");
    assert.equal(p.is_marine, false, `${riverId} is an inland freshwater river and must have is_marine === false`);
    assert.equal(p.access_type, "geographic-reference", `${riverId} GNIS river mouth must have access_type === "geographic-reference"`);
    assert.match(p.access_note, /geographic reference only/i, `${riverId} access_note states geographic reference only`);
    assert.match(p.access_note, /no public .*access promised/i, `${riverId} access_note explicitly states no public access promised`);
  }
  assert.equal(sw.getPlaceById("wa-west-puget-edmonds-pier").is_marine, true, "Edmonds Pier is saltwater marine");

  // Verify Drano Lake alert and Lake Wenatchee walk-in caveats are retained verbatim
  assert.match(sw.getPlaceById("wa-central-gorge-drano-launch").access_note, /See WDFW Drano parking\/access alert\./);
  assert.match(sw.getPlaceById("wa-central-wenatchee-glacier-view").access_note, /16 walk-in lakeshore sites/);
});

test("strict exclusions: zero uncertain, closed, seasonal, separate-permit/vehicle-pass, boat-only, approximate, parked-entrance-as-ramp, town-only, or inferred-opening claims", () => {
  const sw = loadInVm();
  const forbiddenSummary = /\b(open now|currently open|open for salmon|open for fishing|fishing is open|open season|hot bite|guaranteed|free launch)\b/i;
  const forbiddenSourceAccess = /\b(discover pass|vehicle access pass|access pass|closed|closure|uncertain|unverified|seasonal|boat[- ]only|no shore access|approximate|estimated|park entrance|not ramp|trailhead|viewpoint|overlook|tribal permit|fee required|\$\d+)\b/i;
  const forbiddenAccessTypes = new Set(["town", "city", "trailhead", "viewpoint", "park-entrance", "boat-only", "uncertain", "closed", "seasonal", "approximate"]);

  for (const p of sw.PLACES) {
    assert.equal(forbiddenAccessTypes.has(p.access_type), false, `${p.id} must not use excluded access_type ${p.access_type}`);
    assert.equal(forbiddenSummary.test(p.summary), false, `${p.id} summary must not infer fishing openings: "${p.summary}"`);

    const src = lookupSourceRecord(p);
    assert.equal(Boolean(src.raw.coords_needed), false, `${p.id} must not have coords_needed`);
    assert.equal(Boolean(src.raw.tribal_land), false, `${p.id} must not require tribal land permit`);
    assert.equal(src.raw.min_lake_elev_ft == null, true, `${p.id} must not be elevation/drawdown-gated`);
    assert.equal(forbiddenSourceAccess.test(src.raw.access || ""), false, `${p.id} source access text must pass strict exclusion filter: "${src.raw.access}"`);
    if (p.access_type === "boat-launch") {
      assert.equal(/park entrance|trailhead|viewpoint/i.test(src.rawText), false, `${p.id} must never label parked entrance/trailhead/viewpoint as boat ramp`);
    }
  }
});

test("deterministic West + Central + East coverage including multiple sourced East WA anchors east of -120.5 from data/lake_recon/*.json", () => {
  const sw = loadInVm();
  const west = sw.PLACES.filter((p) => p.region === "west");
  const central = sw.PLACES.filter((p) => p.region === "central");
  const east = sw.PLACES.filter((p) => p.region === "east");
  const eastLakeRecon = east.filter((p) => p.lon > -120.5 && p.source_file.startsWith("data/lake_recon/"));

  assert.ok(west.length >= 3, "West WA must cover Coast, Strait, and Puget");
  assert.ok(west.some((p) => p.basin === "coast"), "West includes coast basin");
  assert.ok(west.some((p) => p.basin === "strait"), "West includes strait basin");
  assert.ok(west.some((p) => p.basin === "puget"), "West includes puget basin");
  assert.ok(central.length >= 2, "Central WA must have >= 2 anchors");
  assert.ok(eastLakeRecon.length >= 3, "East WA must have >= 3 anchors east of -120.5 from data/lake_recon/*.json");

  // Reproducible deterministic output across repeated calls
  const a = sw.selectPlaces({ nowMs: NOW_VALID_MS, viewportWidth: 1440 }).map((p) => p.id);
  const b = sw.selectPlaces({ nowMs: NOW_VALID_MS, viewportWidth: 1440 }).map((p) => p.id);
  assert.deepEqual(a, b);
  assert.equal(a.length, sw.PLACES.length);
});

test("age check excludes entries when clock advances past cutoff OR when verified_date is in the future (verified_ms > nowMs)", () => {
  const sw = loadInVm();

  // Within cutoff (5 days after 2026-12-23) -> all places active
  const fresh = sw.selectPlaces({ nowMs: NOW_VALID_MS, viewportWidth: 1440 });
  assert.equal(fresh.length, sw.PLACES.length);

  // Exact verified_date boundary (2026-12-23T00:00:00Z) -> active
  const exactBoundary = sw.selectPlaces({ nowMs: Date.parse("2026-12-23T00:00:00Z"), viewportWidth: 1440 });
  assert.equal(exactBoundary.length, sw.PLACES.length);

  // Future verified_date (nowMs 1ms before 2026-12-23T00:00:00Z, or 10 days before) -> REJECTED fail-closed!
  const beforeMs = Date.parse("2026-12-22T23:59:59.999Z");
  assert.equal(sw.selectPlaces({ nowMs: beforeMs, viewportWidth: 1440 }).length, 0, "future verified_date (1ms ahead of nowMs) must be rejected");
  assert.equal(sw.selectPlaces({ nowMs: Date.parse("2026-12-01T00:00:00Z"), viewportWidth: 1440 }).length, 0, "future verified_date must be rejected");

  // Advance clock +366 days past 2026-12-23 -> all expired (excluded fail-closed!)
  const expiredMs = Date.parse("2027-12-25T00:00:00Z");
  const expired = sw.selectPlaces({ nowMs: expiredMs, viewportWidth: 1440 });
  assert.equal(expired.length, 0, "all entries older than age_cutoff_days must be excluded");

  // Explicit tighter maxAgeDays=3 at +5 days -> excluded
  const tight = sw.selectPlaces({ nowMs: NOW_VALID_MS, maxAgeDays: 3, viewportWidth: 1440 });
  assert.equal(tight.length, 0, "maxAgeDays=3 must exclude 5-day-old entries");

  // Invalid clock / negative maxAgeDays -> fail closed []
  assert.equal(sw.selectPlaces({ nowMs: NaN }).length, 0);
  assert.equal(sw.selectPlaces({ nowMs: NOW_VALID_MS, maxAgeDays: -1 }).length, 0);
});

test("345px and 390px narrow phone clustering caps to <= 6 well-separated places covering West, Central, and East", () => {
  const sw = loadInVm();
  for (const vw of [345, 390, 420]) {
    const picked = sw.selectPlaces({ nowMs: NOW_VALID_MS, viewportWidth: vw });
    assert.ok(picked.length >= 3 && picked.length <= 6, `viewport ${vw}: expected 3..6 places, got ${picked.length}`);
    assert.ok(picked.some((p) => p.region === "west"), `viewport ${vw}: includes >= 1 West`);
    assert.ok(picked.some((p) => p.region === "central"), `viewport ${vw}: includes >= 1 Central`);
    assert.ok(picked.some((p) => p.region === "east"), `viewport ${vw}: includes >= 1 East`);

    // Verify pairwise separation >= default narrow minSepDeg (0.95)
    for (let i = 0; i < picked.length; i++) {
      for (let j = i + 1; j < picked.length; j++) {
        const d = Math.hypot(picked[i].lat - picked[j].lat, picked[i].lon - picked[j].lon);
        assert.ok(d >= 0.95, `viewport ${vw}: ${picked[i].id} & ${picked[j].id} separation ${d.toFixed(2)} < 0.95`);
      }
    }
  }

  // Custom aggressive minSepDeg=2.0 clusters further while keeping West + Central + East balance
  const coarse = sw.selectPlaces({ nowMs: NOW_VALID_MS, viewportWidth: 1440, minSepDeg: 2.0 });
  assert.ok(coarse.length < sw.PLACES.length && coarse.length >= 3, `expected 3..9 coarse places, got ${coarse.length}`);
  assert.ok(coarse.some((p) => p.region === "west"));
  assert.ok(coarse.some((p) => p.region === "central"));
  assert.ok(coarse.some((p) => p.region === "east"));
  for (let i = 0; i < coarse.length; i++) {
    for (let j = i + 1; j < coarse.length; j++) {
      const d = Math.hypot(coarse[i].lat - coarse[j].lat, coarse[i].lon - coarse[j].lon);
      assert.ok(d >= 2.0, `custom minSepDeg=2.0 violated: ${d.toFixed(2)}`);
    }
  }
});

test("validateBasinForPoint: positive WA water basins pass and blind WA centre / dry upland / out-of-state / invalid points return null", () => {
  const sw = loadInVm();

  // Every curated place validates to its own basin & region
  for (const p of sw.PLACES) {
    const res = plain(sw.validateBasinForPoint(p.lat, p.lon));
    assert.deepEqual(res, { basin: p.basin, region: p.region, valid: true }, `${p.id} must validate cleanly`);
  }

  // Additional real WA fishing basin points
  assert.deepEqual(plain(sw.validateBasinForPoint(47.60, -122.38)), { basin: "puget", region: "west", valid: true });
  assert.deepEqual(plain(sw.validateBasinForPoint(47.3054, -122.4426)), { basin: "puget", region: "west", valid: true });
  assert.deepEqual(plain(sw.validateBasinForPoint(46.90, -124.11)), { basin: "coast", region: "west", valid: true });
  assert.deepEqual(plain(sw.validateBasinForPoint(48.53, -123.01)), { basin: "strait", region: "west", valid: true });

  // Negative cases: blind WA geometric centre, dry uplands, out-of-state, invalid inputs -> null
  const blindCenterLat = (sw.WA_BOUNDS[0][1] + sw.WA_BOUNDS[1][1]) / 2; // 47.27
  const blindCenterLon = (sw.WA_BOUNDS[0][0] + sw.WA_BOUNDS[1][0]) / 2; // -120.88
  assert.equal(sw.validateBasinForPoint(blindCenterLat, blindCenterLon), null, "blind WA_BOUNDS centre MUST return null");
  assert.equal(sw.validateBasinForPoint(47.00, -120.55), null, "dry central upland returns null");
  assert.equal(sw.validateBasinForPoint(46.95, -117.60), null, "dry Palouse upland returns null");
  assert.equal(sw.validateBasinForPoint(46.85, -121.76), null, "Mount Rainier summit returns null");
  assert.equal(sw.validateBasinForPoint(45.50, -122.68), null, "Portland OR (outside WA) returns null");
  assert.equal(sw.validateBasinForPoint(49.28, -123.12), null, "Vancouver BC (outside WA) returns null");
  assert.equal(sw.validateBasinForPoint(47.68, -116.78), null, "Idaho (outside WA) returns null");
  assert.equal(sw.validateBasinForPoint(47.50, -126.00), null, "far Pacific offshore returns null");
  assert.equal(sw.validateBasinForPoint(null, null), null);
  assert.equal(sw.validateBasinForPoint(NaN, -122.38), null);
  assert.equal(sw.validateBasinForPoint("47.60", "-122.38"), null);
});

test("viewport-first filtering before narrow-phone cap (Atlas #96): z8 centered on Hoh, Dungeness, Wenatchee, or Wallula still returns in-view pins", () => {
  const sw = loadInVm();

  // All 4 low-priority places (priority 7..10) that would be excluded by narrow-phone <=6 cap on full WA view
  // MUST be returned when viewportBounds is centered on them at narrow phone width (345px)!
  const focalCases = [
    { id: "wa-west-coast-hoh", boundsArr: [[-125.0, 47.25], [-123.9, 48.15]] },
    { id: "wa-west-strait-dungeness", boundsObj: { west: -123.6, south: 47.9, east: -122.7, north: 48.5 } },
    { id: "wa-central-wenatchee-glacier-view", boundsArr: [[-121.3, 47.4], [-120.3, 48.2]] },
    { id: "wa-east-wallula-shore", boundsObj: { west: -119.5, south: 45.6, east: -118.4, north: 46.5 } }
  ];

  for (const fc of focalCases) {
    const picked = sw.selectPlaces({
      nowMs: NOW_VALID_MS,
      viewportWidth: 345,
      viewportBounds: fc.boundsArr || fc.boundsObj
    });
    assert.ok(picked.some((p) => p.id === fc.id), `viewport-first filtering on 345px must return ${fc.id} (not drop it via pre-viewport cap)`);
  }

  // Full WA_BOUNDS on 345px still caps to <= 6 with West + Central + East balance
  const fullWa345 = sw.selectPlaces({ nowMs: NOW_VALID_MS, viewportWidth: 345, viewportBounds: sw.WA_BOUNDS });
  assert.equal(fullWa345.length, 6);
  assert.ok(fullWa345.some((p) => p.region === "west"));
  assert.ok(fullWa345.some((p) => p.region === "central"));
  assert.ok(fullWa345.some((p) => p.region === "east"));

  // Disjoint out-of-state viewportBounds returns empty []
  assert.equal(sw.selectPlaces({ nowMs: NOW_VALID_MS, viewportWidth: 345, viewportBounds: [[-123.0, 44.0], [-122.0, 45.0]] }).length, 0);
});

// ============================================================================
// Atlas Regions contract tests (5 regions, 0 gaps/duplicates, full WA coverage)
// ============================================================================
test("Atlas Regions: frozen REGIONS has exact 5 broad browsing regions with non-regulatory disclaimer and separated anchors", () => {
  const sw = loadInVm();
  assert.ok(Array.isArray(sw.REGIONS), "REGIONS array exported");
  assert.equal(Object.isFrozen(sw.REGIONS), true, "REGIONS frozen");
  assert.equal(sw.REGIONS.length, 5, "exact 5 regions");

  const expected = [
    ["coast-range", "Coast Range"],
    ["puget-basin", "Puget Basin"],
    ["cascade-range", "Cascade Range"],
    ["columbia-plateau", "Columbia Plateau"],
    ["okanogan-highlands", "Okanogan Highlands"]
  ];
  assert.deepEqual(plain(sw.REGIONS.map((r) => [r.id, r.name])), expected);

  for (const r of sw.REGIONS) {
    assert.equal(Object.isFrozen(r), true, `${r.id} frozen`);
    assert.equal(Object.isFrozen(r.anchor), true, `${r.id}.anchor frozen`);
    assert.equal(Object.isFrozen(r.fit_bounds), true, `${r.id}.fit_bounds frozen`);
    assert.equal(sw.getRegionById(r.id), r);
    assert.equal(r.disclaimer, "Broad browsing region — not a regulatory or WDFW management boundary.");
    assert.doesNotMatch(r.name, /Marine Area|WDFW|GMU|Zone/i, "broad browsing name only, no regulatory boundary naming");
    assert.ok(r.anchor[0] >= sw.WA_BOUNDS[0][0] && r.anchor[0] <= sw.WA_BOUNDS[1][0], `${r.id} anchor lon in WA`);
    assert.ok(r.anchor[1] >= sw.WA_BOUNDS[0][1] && r.anchor[1] <= sw.WA_BOUNDS[1][1], `${r.id} anchor lat in WA`);
  }
  assert.equal(sw.getRegionById("nonexistent"), null);
  assert.equal(sw.getRegionById(""), null);
  assert.equal(sw.getRegionById(null), null);

  // Well-separated anchors across WA
  for (let i = 0; i < sw.REGIONS.length; i++) {
    for (let j = i + 1; j < sw.REGIONS.length; j++) {
      const a = sw.REGIONS[i].anchor, b = sw.REGIONS[j].anchor;
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      assert.ok(d >= 1.5, `anchors ${sw.REGIONS[i].id} & ${sw.REGIONS[j].id} separation ${d.toFixed(2)} < 1.5`);
    }
  }
});

test("Atlas Regions: every vetted place belongs to exactly 1 region (0 gaps, 0 duplicates), all 5 regions nonempty, Newman Lake & Curlew Lake verified", () => {
  const sw = loadInVm();
  const validRegionIds = new Set(sw.REGIONS.map((r) => r.id));
  const assignedIds = [];

  for (const p of sw.PLACES) {
    assert.ok(validRegionIds.has(p.browse_region), `${p.id} browse_region "${p.browse_region}" must be one of the 5 regions`);
    // browse_region is separate from basin and is_marine
    assert.ok(["coast", "strait", "puget", "central", "east"].includes(p.basin));
    assert.equal(typeof p.is_marine, "boolean");
    // Place coordinates sit inside its region's fit_bounds
    const reg = sw.getRegionById(p.browse_region);
    const [[w, s], [e, n]] = reg.fit_bounds;
    assert.ok(p.lon >= w && p.lon <= e && p.lat >= s && p.lat <= n, `${p.id} must fall inside ${p.browse_region} fit_bounds`);
  }

  for (const r of sw.REGIONS) {
    const list = sw.getPlacesByRegion(r.id, { nowMs: NOW_VALID_MS });
    assert.ok(list.length >= 1, `region ${r.id} must be nonempty`);
    for (const p of list) assignedIds.push(p.id);
  }
  // 0 duplicates and 0 gaps across all PLACES
  assert.equal(new Set(assignedIds).size, assignedIds.length, "zero duplicate place assignments across regions");
  assert.equal(assignedIds.length, sw.PLACES.length, "zero unassigned places (every place in PLACES covered)");

  // Exact region groupings per Atlas contract
  const byReg = (id) => sw.getPlacesByRegion(id, { nowMs: NOW_VALID_MS }).map((p) => p.id);
  assert.ok(byReg("coast-range").includes("wa-west-coast-hoh"));
  assert.ok(byReg("coast-range").includes("wa-west-coast-chehalis"));
  assert.ok(byReg("puget-basin").includes("wa-west-puget-edmonds-pier"));
  assert.ok(byReg("puget-basin").includes("wa-west-strait-dungeness"));
  assert.ok(byReg("cascade-range").includes("wa-central-wenatchee-glacier-view"));
  assert.ok(byReg("cascade-range").includes("wa-central-gorge-drano-launch"));
  assert.ok(byReg("columbia-plateau").includes("wa-east-moses-cascade-shore"));
  assert.ok(byReg("columbia-plateau").includes("wa-east-wallula-shore"));
  assert.ok(byReg("okanogan-highlands").includes("wa-east-osoyoos-ada-shore"));
  assert.ok(byReg("okanogan-highlands").includes("wa-east-spokane-newman-pier"), "Newman Lake Pier grouped in Okanogan Highlands");
  assert.ok(byReg("okanogan-highlands").includes("wa-east-curlew-platform"), "Standalone WDFW Curlew Lake Fishing Platform (no separate-permit/pass caveat in source; State Park entries excluded) in Okanogan Highlands");

  // getPlacesByRegion enforces expired AND future verified_date rejection
  assert.equal(sw.getPlacesByRegion("okanogan-highlands", { nowMs: Date.parse("2026-12-22T23:59:59Z") }).length, 0, "future verified_date rejected in getPlacesByRegion");
  assert.equal(sw.getPlacesByRegion("okanogan-highlands", { nowMs: Date.parse("2027-12-25T00:00:00Z") }).length, 0, "expired verified_date rejected in getPlacesByRegion");
  assert.equal(sw.getPlacesByRegion("okanogan-highlands", { nowMs: NOW_VALID_MS, maxAgeDays: 2 }).length, 0, "maxAgeDays enforced in getPlacesByRegion");
  assert.equal(sw.getPlacesByRegion("unknown-region", { nowMs: NOW_VALID_MS }).length, 0);
});

test("Atlas Regions: union of 5 fit_bounds covers all of WA including Olympic Peninsula, San Juan Islands, and Blue Mountains SE WA", () => {
  const sw = loadInVm();
  const inBounds = (r, lat, lon) => {
    const [[w, s], [e, n]] = r.fit_bounds;
    return lon >= w && lon <= e && lat >= s && lat <= n;
  };
  const coveredByAny = (lat, lon) => sw.REGIONS.some((r) => inBounds(r, lat, lon));

  // Explicit required landmark coverage
  assert.equal(inBounds(sw.getRegionById("coast-range"), 47.8, -124.4), true, "Olympic Peninsula covered by coast-range");
  assert.equal(inBounds(sw.getRegionById("puget-basin"), 48.55, -123.0), true, "San Juan Islands covered by puget-basin");
  assert.equal(inBounds(sw.getRegionById("columbia-plateau"), 46.1, -117.7), true, "Blue Mountains SE WA covered by columbia-plateau");

  // Dense grid across entire WA_BOUNDS confirms zero uncovered gaps
  const [[minLon, minLat], [maxLon, maxLat]] = sw.WA_BOUNDS;
  for (let lat = minLat; lat <= maxLat + 1e-9; lat += 0.25) {
    for (let lon = minLon; lon <= maxLon + 1e-9; lon += 0.25) {
      const clampedLat = Math.min(lat, maxLat);
      const clampedLon = Math.min(lon, maxLon);
      assert.equal(coveredByAny(clampedLat, clampedLon), true, `WA grid point (${clampedLat.toFixed(2)}, ${clampedLon.toFixed(2)}) must be covered by union of 5 regions`);
    }
  }
});
