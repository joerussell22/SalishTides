// The tide a place is shown is its nearest NOAA tide station's (ZCODE-SCRUB-R2-A).
//
// The tide of the nearest station of data/tide_stations.csv is what the live map, the place cards and the Recon Brief
// print (app.js nearestTide, tideAt). Hand-picked, that table held five stations: across the app's 549 places the tide
// station was a median 9.4 nm away (p90 23.2, worst 30.9), Hood Canal and South Puget Sound had no station of their
// own, and Hood Canal was left out of the tide by area number. scripts/build_stations.py now writes the table from
// NOAA's own station list and scripts/check_data.py holds it to its coverage; these tests read the table through the
// page's own reader. Run: node --test scripts/test_tide_station_fit.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8").replace(/\r\n/g, "\n");
const appJs = read("site/app.js");
const HOUR = 3600000, MAX_NM = 6; // scripts/check_data.py TIDE_MAX_NM
const PLACE_TABLES = ["places.csv", "shore_access.csv", "shore_piers.csv", "squid_piers.csv"];

function between(text, from, to) {
  const a = text.indexOf(from), b = text.indexOf(to, a);
  assert.ok(a >= 0 && b > a, `"${from}" … "${to}" is found`);
  return text.slice(a, b);
}

function csv(text) {
  const rows = [[]];
  let field = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false; } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { rows[rows.length - 1].push(field); field = ""; }
    else if (c === "\n") { rows[rows.length - 1].push(field); rows.push([]); field = ""; }
    else field += c;
  }
  rows[rows.length - 1].push(field);
  const head = rows.shift();
  return rows.filter((r) => r.length > 1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}

const nm = (lat0, lon0, lat1, lon1) => Math.hypot((lat1 - lat0) * 60, (lon1 - lon0) * 60 * Math.cos(lat0 * Math.PI / 180));
const NOW = Date.parse("2026-12-26T12:00:00Z"); // 4:00 AM Pacific
const at = (hours, type, height_ft_mllw) => ({ time_utc: new Date(NOW + hours * HOUR).toISOString(), type, height_ft_mllw });
const EVENTS = [at(-3, "low", -0.5), at(3.5, "high", 12.5), at(10, "low", -1.0), at(16.5, "high", 11.8), at(23, "low", 0.3)];
const series = () => { const out = []; for (let i = -12; i <= 24; i++) out.push([new Date(NOW + i * HOUR / 2).toISOString(), 2.0 + 0.4 * i]); return out; };

// A predictions.json built from a table the way scripts/fetch_predictions.py writes it: every station ok at its
// position, with NOAA's 30-minute heights where it publishes them (a harmonic station).
const predOf = (rows) => ({ generated_utc: new Date(NOW).toISOString(), tides: Object.fromEntries(rows.map((r) => [r.station_id, {
  status: "ok", name: r.name, lat: +r.lat, lon: +r.lon, datum: "MLLW", events: EVENTS, series_ft: r.station_type === "R" ? series() : [] }])) });

// The table as it was until 2026-12-26 (data/tide_stations.csv at 64922a6).
const FIVE = [["9447130", "Seattle", "47.60264", "-122.3393", "R"], ["9444900", "Port Townsend", "48.11122", "-122.759674", "R"],
  ["9446484", "Tacoma", "47.2667", "-122.4133", "R"], ["9447659", "Everett", "47.98", "-122.223", "R"], ["9443090", "Neah Bay", "48.370724", "-124.601585", "R"]]
  .map(([station_id, name, lat, lon, station_type]) => ({ station_id, name, lat, lon, station_type }));

// app.js's own tide readers, run in a context of the test's making: a fixed clock, a predictions.json, nothing else.
function tideApi(pred, nowMs = NOW) {
  const sb = { window: {}, console, Date: class extends Date { constructor(...args) { super(...(args.length ? args : [nowMs])); } static now() { return nowMs; } } };
  sb.window = sb;
  vm.runInNewContext([
    `var HOUR = ${HOUR}; function NOW() { return ${nowMs}; }`,
    `var predData = ${JSON.stringify(pred)};`,
    between(appJs, "  function clockMs(", "  function short(t)"),
    between(appJs, "  function valueAt(", "  // Past the 36 h NOAA series"),
    between(appJs, "  function covers(", "  function currentFromEvents("),
    between(appJs, "  function tideFromEvents(", "  // Does this station's event list span the moment?"),
    between(appJs, "  var TIDE_WORD = ", "  // Tap-to-open key"),
    between(appJs, "  function inRange(", "  var APPROX"),
    between(appJs, "  function tideInfoFor(", "  function showTide("),
  ].join("\n"), sb);
  return sb.SalishTide;
}

const places = () => PLACE_TABLES.flatMap((name) => csv(read(`data/${name}`)).map((row) => ({ table: name, row })));
const distances = (T) => places().map(({ table, row }) => { const info = T.at(+row.lat, +row.lon); return { table, name: row.name, info }; });
const quantile = (xs, q) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(q * xs.length))];

test("every place's tide is the nearest station of the table, and no place is far from one", () => {
  const table = csv(read("data/tide_stations.csv")), T = tideApi(predOf(table));
  const far = [], all = distances(T), byName = new Map(places().map((p) => [p.row.name, p.row]));
  for (const { name, info } of all) {
    assert.ok(info, `${name} has a tide`);
    const row = byName.get(name), nearest = table.map((r) => [nm(+row.lat, +row.lon, +r.lat, +r.lon), r]).sort((a, b) => a[0] - b[0])[0][1];
    assert.equal(info.id, nearest.station_id, `${name} reads the tide of its nearest station`);
    assert.equal(info.name, nearest.name);
    if (info.nm > MAX_NM) far.push(`${name}: ${info.nm.toFixed(1)} nm`);
  }
  assert.deepEqual(far, []);
  const d = all.map((p) => p.info.nm);
  assert.ok(all.length > 500, `${all.length} places read`);
  assert.ok(quantile(d, 0.9) < 3.1 && Math.max(...d) < 4.2, `median ${quantile(d, 0.5).toFixed(1)} nm, p90 ${quantile(d, 0.9).toFixed(1)} nm, worst ${Math.max(...d).toFixed(1)} nm`);
});

test("the five-station table it replaces left most places borrowing a distant tide, by this same reader", () => {
  const T = tideApi(predOf(FIVE)), all = distances(T);
  assert.ok(all.every((p) => p.info), "with the area exclusion gone, even Hood Canal is handed Tacoma's tide");
  const d = all.map((p) => p.info.nm);
  assert.ok(quantile(d, 0.5) > 9 && quantile(d, 0.9) > 20 && Math.max(...d) > 30, `median ${quantile(d, 0.5).toFixed(1)} nm, p90 ${quantile(d, 0.9).toFixed(1)} nm, worst ${Math.max(...d).toFixed(1)} nm`);
  assert.ok(d.filter((x) => x > MAX_NM).length > 300, `${d.filter((x) => x > MAX_NM).length} places over ${MAX_NM} nm`);
});

test("Hood Canal reads a Hood Canal tide (it used to have none, and was left out by area number)", () => {
  const table = csv(read("data/tide_stations.csv")), T = tideApi(predOf(table));
  // Inside WDFW's Hood Canal line (marine area 12), as the map draws it.
  const canal = JSON.parse(read("site/data/marine_areas.geojson")).features.find((f) => String(f.properties.area) === "12").geometry.coordinates[0];
  const inRing = (lon, lat) => { let inside = false; for (let i = 0, j = canal.length - 1; i < canal.length; j = i++) {
    const [xi, yi] = canal[i], [xj, yj] = canal[j]; if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) inside = !inside; } return inside; };
  // What the table held on 2026-12-26: Hoodsport's nearest station is Union, at the canal's bend, 3.2 nm south.
  for (const [name, station] of [["Hoodsport Pier", "Union"], ["Hoodsport Hatchery ADA Fishing Platform", "Union"], ["Twanoh State Park", "Lynch Cove Dock"]]) {
    const row = places().find((p) => p.row.name === name).row;
    const info = T.at(+row.lat, +row.lon);
    assert.equal(info.name, station, name);
    const at = table.find((r) => r.station_id === info.id);
    assert.ok(inRing(+at.lon, +at.lat), `${station} is inside the canal`);
    const old = T.at(+row.lat, +row.lon, { marineArea: "12" });
    assert.ok(old && old.id === info.id, "the place's marine area changes nothing");
  }
});

test("nothing in the page hands a place a tide by area number, and the table is read for every station's class", () => {
  assert.doesNotMatch(between(appJs, "  function tideInfoFor(", "  function showTide("), /marineArea\s*===|return null; \/\/ Hood Canal/, "the area exclusion (Hood Canal, \"12\") is gone");
  assert.match(read("scripts/check_data.py"), /problems \+= check_tide_stations\(\)/, "check_data runs the coverage gate");
  assert.match(read("docs/DATA_COLLECTORS.md"), /build_stations\.py/);
});
