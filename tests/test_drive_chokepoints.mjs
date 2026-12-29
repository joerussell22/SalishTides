// Offline verification for WA places index (<4KB), travel barriers, chokepoints,
// WSF 45m wait+crossing floor, I-90/US-2 winter pass floor, and finder.js adapter.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const stageRoot = process.env.SALISH_STAGE_DIR
  ? path.resolve(process.env.SALISH_STAGE_DIR)
  : repoRoot;

function resolveRepoFile(relPath) {
  const local = path.join(repoRoot, relPath);
  if (existsSync(local)) return local;
  return path.join(stageRoot, relPath);
}

const placesIndexPath = resolveRepoFile("data/wa_places_index.json");
const barriersPath = resolveRepoFile("site/travel_barriers.js");
const driveScreenPath = resolveRepoFile("site/drive-screen.js");
const townsPath = resolveRepoFile("site/towns.js");
const finderRulesPath = resolveRepoFile("site/finder-rules.js");
const placesGeoPath = resolveRepoFile("site/data/places.geojson");
const watersJsonPath = resolveRepoFile("site/data/waters.json");

const placesIndexRaw = readFileSync(placesIndexPath, "utf8");
const placesIndex = JSON.parse(placesIndexRaw);
const barriersSource = readFileSync(barriersPath, "utf8");

const scope = { window: {} };
vm.runInNewContext(readFileSync(townsPath, "utf8"), scope);
vm.runInNewContext(readFileSync(driveScreenPath, "utf8"), scope);
vm.runInNewContext(readFileSync(finderRulesPath, "utf8"), scope);
vm.runInNewContext(barriersSource, scope);

const { SalishDrive, SalishTowns, SalishFinderRules, SalishTravelBarriers } = scope.window;
const adapter = SalishTravelBarriers.createDriveAdapter({
  baseDrive: SalishDrive,
  towns: SalishTowns,
  placesIndex
});
const ferryAdapter = SalishTravelBarriers.createDriveAdapter({
  baseDrive: SalishDrive,
  towns: SalishTowns,
  placesIndex,
  allowFerry: true
});
const winterAdapter = SalishTravelBarriers.createDriveAdapter({
  baseDrive: SalishDrive,
  towns: SalishTowns,
  placesIndex,
  winter: true
});

const point = (lat, lon) => ({ lat, lon });
const places = JSON.parse(readFileSync(placesGeoPath, "utf8")).features.map(f => ({
  lat: f.geometry.coordinates[1],
  lon: f.geometry.coordinates[0],
  name: f.properties.name,
  kind: f.properties.kind,
  spot: `place:${f.properties.kind}:${f.properties.name}`,
  unit: f.properties.marine_area ? `ma:${f.properties.marine_area}` : ""
}));
const waters = JSON.parse(readFileSync(watersJsonPath, "utf8")).waters;
const findPlace = name => places.find(p => p.name === name);
const findWater = name => waters.find(w => w.name === name);
const sea = point(47.45, -122.31);

test("data/wa_places_index.json is strictly under 4096 bytes and covers WA towns, lakes, and rivers", () => {
  const byteSize = statSync(placesIndexPath).size;
  assert.equal(byteSize, Buffer.byteLength(placesIndexRaw, "utf8"));
  assert.ok(byteSize < 4096, `Expected < 4096 bytes, got ${byteSize}`);
  assert.equal(placesIndex.v, 1);
  assert.ok(Array.isArray(placesIndex.t) && placesIndex.t.length >= 50, "expected >= 50 WA towns");
  assert.ok(Array.isArray(placesIndex.l) && placesIndex.l.length >= 10, "expected >= 10 WA lakes");
  assert.ok(Array.isArray(placesIndex.r) && placesIndex.r.length >= 25, "expected >= 25 WA rivers");

  for (const [kind, rows] of [["town", placesIndex.t], ["lake", placesIndex.l], ["river", placesIndex.r]]) {
    for (const [name, lat, lon] of rows) {
      assert.equal(typeof name, "string");
      assert.ok(name.length > 0, `empty ${kind} name`);
      assert.ok(Number.isFinite(lat) && lat >= 45.5 && lat <= 49.05, `${name} lat out of WA bounds: ${lat}`);
      assert.ok(Number.isFinite(lon) && lon >= -124.85 && lon <= -116.9, `${name} lon out of WA bounds: ${lon}`);
    }
  }

  // Offline lookup works by name for towns, lakes, and rivers.
  assert.ok(adapter.lookupPlace("SeaTac"));
  assert.ok(adapter.lookupPlace("Lake Washington"));
  assert.ok(adapter.lookupPlace("Skagit River"));
  assert.equal(adapter.listPlaces("lake").length, placesIndex.l.length);
  assert.equal(adapter.listPlaces("river").length, placesIndex.r.length);
});

test("SeaTac 30 / 90 / 180 minute drive buckets scale monotonically across places, waters, and index", () => {
  for (const dataset of [places, waters, adapter.listPlaces()]) {
    const times = dataset.map(p => adapter.estimate(sea, p)?.minutes).filter(Number.isFinite);
    const [c30, c90, c180] = [30, 90, 180].map(max => times.filter(t => t <= max).length);
    assert.ok(c30 > 0, `expected >0 within 30m, got ${c30}`);
    assert.ok(c90 > c30, `expected 90m (${c90}) > 30m (${c30})`);
    assert.ok(c180 > c90, `expected 180m (${c180}) > 90m (${c90})`);
  }

  assert.ok(adapter.estimate(sea, findPlace("Des Moines Marina Pier")).minutes <= 30);
  assert.ok(adapter.estimate(sea, findWater("Lake Washington")).minutes <= 30);
  const bremerton = adapter.estimate(sea, "Bremerton");
  assert.ok(bremerton.minutes > 30 && bremerton.minutes <= 90);
  const sequim = adapter.estimate(sea, "Sequim");
  assert.ok(sequim.minutes > 90 && sequim.minutes <= 180);
  const chelan = adapter.estimate(sea, findWater("Lake Chelan"));
  assert.ok(chelan.minutes > 180);
});

test("enforces Tacoma Narrows, Hood Canal Bridge, and Deception Pass with zero water teleport", () => {
  const bremerton = adapter.estimateWithBarriers("SeaTac", "Bremerton");
  assert.match(bremerton.via, /Tacoma Narrows/);
  assert.ok(bremerton.barriers.includes("tacoma-narrows"));

  const sequim = adapter.estimateWithBarriers("SeaTac", "Sequim");
  assert.match(sequim.via, /Tacoma Narrows/);
  assert.match(sequim.via, /Hood Canal Bridge/);
  assert.ok(sequim.barriers.includes("hood-canal-bridge"));

  const bainbridge = adapter.estimateWithBarriers("Seattle", "Bainbridge Island");
  assert.match(bainbridge.via, /Tacoma Narrows/);
  assert.match(bainbridge.via, /Agate Pass/);
  assert.ok(bainbridge.minutes >= 120);

  const clinton = adapter.estimateWithBarriers("Mukilteo", "Clinton");
  assert.match(clinton.via, /Deception Pass/);
  assert.ok(clinton.barriers.includes("deception-pass"));
  assert.ok(clinton.minutes >= 150);

  // Ferry-only islands and exclaves must fail closed (null) in road-only mode.
  const isolated = [
    adapter.lookupPlace("Vashon"),
    adapter.lookupPlace("Friday Harbor"),
    adapter.lookupPlace("Point Roberts"),
    findPlace("Vashon Highway Access Point"),
    findPlace("Maury Island Marine Park"),
    findPlace("Anderson Island Ferry Dock"),
    point(47.54, -122.49),   // Blake Island
    point(48.015, -122.32),  // Hat Island
    point(48.696, -122.907), // Orcas Island
    point(48.47, -122.89),   // Lopez Island
    point(48.31, -120.66)    // Upper Lake Chelan / Stehekin
  ];
  for (const dest of isolated) {
    assert.ok(dest);
    assert.equal(adapter.estimate(sea, dest), null);
    assert.equal(adapter.estimate(dest, sea), null);
  }

  // Barrier guard rejects spoofed water-teleport routes even if a bad estimator returned one.
  assert.equal(
    SalishTravelBarriers.verifyRoadBarriers(adapter.lookupPlace("Seattle"), adapter.lookupPlace("Bainbridge Island"), { minutes: 10, via: "direct" }),
    false
  );
  assert.equal(
    SalishTravelBarriers.verifyRoadBarriers(adapter.lookupPlace("Mukilteo"), adapter.lookupPlace("Clinton"), { minutes: 10, via: "direct" }),
    false
  );
  assert.equal(
    SalishTravelBarriers.verifyRoadBarriers(sea, adapter.lookupPlace("Vashon"), { minutes: 15, via: "direct" }),
    false
  );
  assert.equal(
    SalishTravelBarriers.verifyRoadBarriers(sea, point(48.015, -122.32), { minutes: 20, via: "direct" }),
    false
  );
});

test("regression: all 17 Tacoma/Point Defiance and Port Townsend/Hadlock mainland sites pass without false rejection", () => {
  const tacomaMainland = [
    "Dune Peninsula Park",
    "Owen Beach",
    "Point Defiance - Boathouse and Marina",
    "Point Defiance - Owen Beach",
    "Ruston Waterwalk",
    "Point Defiance Boat Launch",
    "Point Defiance Marina Boathouse"
  ];
  for (const name of tacomaMainland) {
    const dest = findPlace(name);
    assert.ok(dest, `missing place fixture: ${name}`);
    const route = adapter.estimate(sea, dest);
    assert.ok(route, `expected valid mainland I-5 route for ${name}, got null`);
    assert.ok(route.minutes >= 45 && route.minutes <= 50, `expected 45-50m for ${name}, got ${route.minutes}`);
    assert.match(route.via, /I-5/);
  }

  const olympicNE = [
    "Chetzeomka Park",
    "Downtown Port Townsend Business District",
    "Port Of Port Townsend",
    "Hadlock Boat Launch",
    "Northwest Maritime Center",
    "Northwest School Of Wooden Boat Builders",
    "Pope Marine Park",
    "Port Townsend - Union Wharf",
    "Northwest Maritime Center Pier (Port Townsend)",
    "Point Wilson Beach (Fort Worden)"
  ];
  for (const name of olympicNE) {
    const dest = findPlace(name);
    assert.ok(dest, `missing place fixture: ${name}`);
    const route = adapter.estimate(sea, dest);
    assert.ok(route, `expected valid Olympic Peninsula route for ${name}, got null`);
    assert.ok(route.minutes >= 150 && route.minutes <= 165, `expected 150-165m for ${name}, got ${route.minutes}`);
    assert.match(route.via, /Tacoma Narrows/);
    assert.match(route.via, /Hood Canal Bridge/);
  }
});

test("inter-island routes cannot teleport across Puget Sound or the San Juans", () => {
  const vashon = adapter.lookupPlace("Vashon");
  const fridayHarbor = adapter.lookupPlace("Friday Harbor");
  const orcas = point(48.696, -122.907);
  const lopez = point(48.47, -122.89);
  const bainbridge = adapter.lookupPlace("Bainbridge Island");
  const oakHarbor = adapter.lookupPlace("Oak Harbor");
  const coupeville = adapter.lookupPlace("Coupeville");
  const portTownsend = adapter.lookupPlace("Port Townsend");

  // Ferry-only inter-island pairs fail closed road-only and reject spoofed direct routes.
  for (const [a, b] of [
    [vashon, orcas],
    [vashon, fridayHarbor],
    [fridayHarbor, orcas],
    [orcas, lopez],
    [oakHarbor, fridayHarbor],
    [oakHarbor, orcas]
  ]) {
    assert.equal(adapter.estimate(a, b), null);
    assert.equal(SalishTravelBarriers.verifyRoadBarriers(a, b, { minutes: 15, via: "direct" }), false);
  }

  // Bainbridge <-> Whidbey road-only must pay BOTH Tacoma Narrows and Deception Pass.
  const bainWhidbey = adapter.estimateWithBarriers(bainbridge, oakHarbor);
  assert.ok(bainWhidbey && bainWhidbey.minutes >= 200);
  assert.match(bainWhidbey.via, /Tacoma Narrows/);
  assert.match(bainWhidbey.via, /Deception Pass/);
  assert.equal(SalishTravelBarriers.verifyRoadBarriers(bainbridge, oakHarbor, { minutes: 30, via: "direct" }), false);
  assert.equal(SalishTravelBarriers.verifyRoadBarriers(bainbridge, oakHarbor, { minutes: 60, via: "SR 20 Deception Pass" }), false);
  assert.equal(SalishTravelBarriers.verifyRoadBarriers(bainbridge, oakHarbor, { minutes: 60, via: "SR 16 Tacoma Narrows" }), false);

  // Port Townsend <-> Coupeville road-only must pay BOTH Hood Canal Bridge and Deception Pass.
  const ptCoupe = adapter.estimateWithBarriers(portTownsend, coupeville);
  assert.ok(ptCoupe && ptCoupe.minutes >= 250);
  assert.match(ptCoupe.via, /Hood Canal Bridge/);
  assert.match(ptCoupe.via, /Deception Pass/);
  assert.equal(SalishTravelBarriers.verifyRoadBarriers(portTownsend, coupeville, { minutes: 20, via: "direct" }), false);
  assert.equal(SalishTravelBarriers.verifyRoadBarriers(portTownsend, coupeville, { minutes: 60, via: "SR 20 Deception Pass" }), false);
});

test("enforces WSF 45m wait+crossing floor when ferry mode is enabled", () => {
  assert.equal(SalishTravelBarriers.applyFerryFloor(10), 45);
  assert.equal(SalishTravelBarriers.applyFerryFloor(45), 45);
  assert.equal(SalishTravelBarriers.applyFerryFloor(52), 55);

  const mukTerminalClinton = ferryAdapter.estimateWithBarriers(point(47.943, -122.3), "Clinton");
  assert.equal(mukTerminalClinton.mode, "ferry");
  assert.equal(mukTerminalClinton.ferryFloorApplied, true);
  assert.equal(mukTerminalClinton.minutes, 45);
  assert.match(mukTerminalClinton.via, /WSF Mukilteo-Clinton Ferry/);

  const mukClinton = ferryAdapter.estimateWithBarriers("Mukilteo", "Clinton");
  assert.equal(mukClinton.mode, "ferry");
  assert.ok(mukClinton.minutes >= 45 && mukClinton.minutes < 165, `expected 45..164m, got ${mukClinton.minutes}`);
  assert.match(mukClinton.via, /WSF Mukilteo-Clinton Ferry/);

  const seaBain = ferryAdapter.estimateWithBarriers("Seattle", "Bainbridge Island");
  assert.equal(seaBain.mode, "ferry");
  assert.ok(seaBain.minutes >= 45 && seaBain.minutes < 135);
  assert.match(seaBain.via, /WSF Seattle-Bainbridge Ferry/);

  const seaVashon = ferryAdapter.estimateWithBarriers("SeaTac", "Vashon");
  const vashonSea = ferryAdapter.estimateWithBarriers("Vashon", "SeaTac");
  assert.equal(seaVashon.mode, "ferry");
  assert.ok(seaVashon.minutes >= 45);
  assert.equal(seaVashon.minutes, vashonSea.minutes);
  assert.match(seaVashon.via, /WSF .*Vashon|Tahlequah/);

  const seaSanJuan = ferryAdapter.estimateWithBarriers("SeaTac", "Friday Harbor");
  assert.equal(seaSanJuan.mode, "ferry");
  assert.ok(seaSanJuan.minutes >= 45);
  assert.match(seaSanJuan.via, /WSF Anacortes-San Juans Ferry/);

  // Same-shore short trip remains road-only even when allowFerry is true.
  const localTrip = ferryAdapter.estimateWithBarriers(sea, findPlace("Des Moines Marina Pier"));
  assert.equal(localTrip.mode, "road");
  assert.ok(localTrip.minutes <= 30);
});

test("enforces I-90 Snoqualmie Pass and US-2 Stevens Pass winter pass floors", () => {
  // I-90 Snoqualmie Pass
  const normalI90 = adapter.estimate("North Bend", "Cle Elum");
  const winterI90 = winterAdapter.estimateWithBarriers("North Bend", "Cle Elum");
  assert.equal(normalI90.minutes, 60);
  assert.equal(winterI90.winterApplied, true);
  assert.ok(winterI90.minutes >= 90, `expected >= 90m, got ${winterI90.minutes}`);
  assert.ok(winterI90.minutes >= normalI90.minutes + 30);
  assert.match(winterI90.via, /I-90 Snoqualmie Pass \(winter floor\)/);

  // Date-triggered winter detection (Jan) vs summer (Jul)
  const janI90 = adapter.estimate("SeaTac", findWater("Lake Chelan"), { date: "2026-01-15" });
  const julI90 = adapter.estimate("SeaTac", findWater("Lake Chelan"), { date: "2026-07-15" });
  assert.equal(julI90.minutes, 200);
  assert.equal(janI90.minutes, 230);

  // US-2 Stevens Pass
  const normalUS2 = adapter.estimate("Monroe", "Leavenworth");
  const winterUS2 = winterAdapter.estimateWithBarriers("Monroe", "Leavenworth");
  assert.equal(normalUS2.minutes, 100);
  assert.equal(winterUS2.winterApplied, true);
  assert.ok(winterUS2.minutes >= 120, `expected >= 120m, got ${winterUS2.minutes}`);
  assert.ok(winterUS2.minutes >= normalUS2.minutes + 35);
  assert.match(winterUS2.via, /US-2 Stevens Pass \(winter floor\)/);

  const decUS2 = adapter.estimate("Everett", findWater("Lake Wenatchee"), { date: "2026-12-20" });
  const augUS2 = adapter.estimate("Everett", findWater("Lake Wenatchee"), { date: "2026-08-10" });
  assert.equal(augUS2.minutes, 125);
  assert.equal(decUS2.minutes, 160);

  // Non-pass Puget Sound route is unaffected by winter mode.
  assert.equal(
    winterAdapter.estimate(sea, findPlace("Des Moines Marina Pier")).minutes,
    adapter.estimate(sea, findPlace("Des Moines Marina Pier")).minutes
  );
});

test("adapter stays privacy-safe and plugs directly into SalishFinderRules.screen", () => {
  assert.doesNotMatch(
    barriersSource,
    /\b(?:navigator|geolocation|localStorage|sessionStorage|fetch|XMLHttpRequest|sendBeacon)\b/
  );
  const sample = adapter.estimate(sea, findPlace("Des Moines Marina Pier"));
  assert.deepEqual(Object.keys(sample).sort(), ["minutes", "via"]);

  const now = Date.parse("2026-06-15T18:00:00Z");
  const report = SalishFinderRules.screen(
    sea,
    ["2026-06-15"],
    "all",
    90,
    places.slice(0, 50),
    { rules: [] },
    null,
    now,
    adapter.estimate
  );
  assert.ok(report.verify.length > 0, "expected screened results via adapter.estimate");
  for (const item of report.verify) {
    assert.ok(item.route.minutes <= 90);
    assert.equal(typeof item.route.via, "string");
  }
});
