// Guard (ZCODE-SCRUB-R2-A, tracking issue #203): a place's wind is the nearest station of data/live_stations.csv within
// WIND_MAX_NM (weather.js pickWindObs). Written by hand, the table held ten stations and lacked two NDBC stations that
// report wind every 6 to 10 minutes and are the nearest for 154 places: Twanoh (46123, Hood Canal) and Bremerton
// (BMTW1). Of the map's 530 places, 97 had no station in range (Hoodsport's nearest was Tacoma Met, 30 nm away).
// The table is now built from NDBC's own list (scripts/build_live_stations.py); this holds it to its coverage with the
// page's own pick.
// Run: node --test scripts/test_wind_station_fit.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const weatherJs = read("site/weather.js");

function loadWeatherAPI() {
  const noop = () => {};
  const sb = {
    window: {},
    document: { documentElement: { classList: { toggle: noop } }, addEventListener: noop, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: () => ({ setAttribute: noop, addEventListener: noop,
      style: {} }), body: { classList: { add: noop, remove: noop, contains: () => false } } },
    navigator: { onLine: true }, localStorage: { getItem: () => null, setItem: noop }, location: { href: "https://example.test/" },
    CustomEvent: class { constructor(t, i) { this.type = t; this.detail = i && i.detail; } }, Event: class { constructor(t) { this.type = t; } },
    setTimeout, clearTimeout, setInterval, clearInterval, console
  };
  sb.window = sb; sb.window.addEventListener = noop; sb.window.dispatchEvent = noop;
  vm.runInNewContext(read("site/time.js"), sb);
  vm.runInNewContext(weatherJs, sb);
  return sb.SalishWeather;
}

// One CSV line, quotes included ("Bremerton, WA" carries a comma).
function csvLine(line) {
  const out = [];
  let cur = "", quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c !== '"') cur += c;
      else if (line[i + 1] === '"') { cur += '"'; i++; } else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ",") { out.push(cur); cur = ""; }
    else cur += c;
  }
  out.push(cur);
  return out;
}

const table = read("data/live_stations.csv").replace(/\r/g, "").replace(/^station_id,.*\n/, "").trim().split("\n")
  .map((l) => { const [station_id, source, name, lat, lon, source_url, as_of] = csvLine(l); return { station_id, source, name, lat: +lat, lon: +lon, source_url, as_of }; });
const places = JSON.parse(read("site/data/places.geojson")).features
  .filter((f) => f.properties.name && f.geometry.type === "Point")
  .map((f) => ({ name: f.properties.name, kind: f.properties.kind, lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0] }));
// The feed as fetch_live_obs.py writes it from the table: one fresh reading per station.
const NOW = Date.parse("2026-12-26T04:30:00Z");
const feed = { generated_utc: "2026-12-26T04:31:00Z", stale_after_h: 2,
  stations: Object.fromEntries(table.map((r) => [r.station_id, { name: r.name, lat: r.lat, lon: r.lon, status: "ok", observed_utc: "2026-12-26T04:24:00Z", wind_dir_deg: 180, wind_kt: 5 }])) };
const place = (name) => { const p = places.find((x) => x.name === name); assert.ok(p, `places.geojson has ${name}`); return p; };

test("every NDBC wind station that lies within range of a place is in the table", () => {
  // NDBC's station list and real-time files, 2026-12-26: of 49 stations in the region, these eight are within 15 nm of a place on the map.
  for (const id of ["46120", "46125", "PTWW1", "SISW1", "WPOW1", "TCMW1", "46123", "BMTW1"]) {
    assert.ok(table.some((r) => r.station_id === id), `${id} reports wind and is in range of a place; it is not in data/live_stations.csv`);
  }
});

test("each row is an NDBC station, and its page names it", () => {
  assert.ok(table.length >= 12, `${table.length} stations`);
  for (const r of table) {
    assert.match(r.station_id, /^[A-Z0-9]{5}$/);
    assert.equal(r.source, "ndbc");
    assert.equal(r.source_url, `https://www.ndbc.noaa.gov/station_page.php?station=${r.station_id.toLowerCase()}`);
    assert.match(r.as_of, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(Number.isFinite(r.lat) && Number.isFinite(r.lon) && r.name);
  }
});

test("Hoodsport, Bremerton and Port Orchard take their wind from the station beside them", () => {
  const W = loadWeatherAPI();
  for (const [name, id, maxNm] of [["Hoodsport Pier", "46123", 6], ["Hood Canal Saltwater Park", "46123", 6.5], ["Twanoh State Park", "46123", 2],
                                   ["Bremerton Marina Public Dock", "BMTW1", 0.5], ["Port Orchard Waterfront - Boat Launch/Marina", "BMTW1", 1.5], ["Water Street Boat Launch", "BMTW1", 2]]) {
    const p = place(name), obs = W.pickWindObs(feed, p.lat, p.lon, NOW);
    assert.ok(obs, `${name} gets a wind reading`);
    assert.equal(obs.id, id, `${name} takes its wind from ${obs.id} (${obs.dist_nm} nm)`);
    assert.equal(obs.stale, false);
    assert.ok(obs.dist_nm <= maxNm, `${name}: ${obs.dist_nm} nm from ${id}`);
  }
});

test("at least 500 of the places have a wind station in range", () => {
  const W = loadWeatherAPI();
  const served = places.filter((p) => W.pickWindObs(feed, p.lat, p.lon, NOW));
  assert.ok(places.length >= 530, `${places.length} places`);
  assert.ok(served.length >= 500, `${served.length} of ${places.length} places have a station within range`);
});
