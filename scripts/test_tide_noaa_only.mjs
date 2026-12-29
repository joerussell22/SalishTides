// A tide line prints what NOAA publishes for the station it names, and nothing else (ZCODE-SCRUB-R2-A).
//
// Two ways a reader trusted a number that was not NOAA's, found 2026-12-26 and fixed at the source:
//   1. Where NOAA publishes no 30-minute heights (a subordinate station: high and low times only), the page printed a
//      height "now" from a curve drawn between NOAA's extremes, to a tenth of a foot, in four places (the tide row, the
//      place cards, the current card's tide box, and the launch card, which turned the missing height into "0.0 ft MLLW —
//      below the launch limit"). Measured against NOAA's own heights that curve runs 0.6 to 0.9 ft off one hour in ten
//      (worst 1.1 ft).
//   2. boot.json's tide was Seattle's by constant, and map.html's row label said "Tide · Seattle" whatever the numbers
//      were, while the map opens 10 nm from Seattle. The collector now picks the station by the map's own rule and the
//      page names whatever station boot.json says.
// (A third, the current card's Rising/Falling read from a type the feed never writes, was fixed on main by #198 the
// same day; this file holds it closed.)
// Run: node --test scripts/test_tide_noaa_only.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8").replace(/\r\n/g, "\n");
const appJs = read("site/app.js"), mapHtml = read("site/map.html"), bootPy = read("scripts/fetch_boot.py");
const HOUR = 3600000, NOW = Date.parse("2026-12-26T12:00:00Z"); // 4:00 AM Pacific

function between(text, from, to) {
  const a = text.indexOf(from), b = text.indexOf(to, a);
  assert.ok(a >= 0 && b > a, `"${from}" … "${to}" is found`);
  return text.slice(a, b);
}

const pacific = (ms) => new Date(ms).toLocaleString("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit" });
const at = (hours, type, height_ft_mllw) => ({ time_utc: new Date(NOW + hours * HOUR).toISOString(), type, height_ft_mllw });
// A mixed tide: a higher high at 7:30 AM (12.5 ft), a lower high after midnight (11.8 ft).
const EVENTS = [at(-3, "low", -0.5), at(3.5, "high", 12.5), at(10, "low", -1.0), at(16.5, "high", 11.8), at(23, "low", 0.3)];
const halfHours = (first, last) => { const out = []; for (let i = first; i <= last; i++) out.push([new Date(NOW + i * HOUR / 2).toISOString(), +(2.0 + 0.4 * i).toFixed(2)]); return out; };
// Port Jefferson, 0.4 nm from Jefferson Head: NOAA's subordinate station there (high and low only). Seattle: harmonic.
const PORT_JEFFERSON = { status: "ok", name: "Port Jefferson", lat: 47.7467, lon: -122.477, events: EVENTS, series_ft: [] };
const SEATTLE = { status: "ok", name: "Seattle", lat: 47.602639, lon: -122.339306, events: EVENTS, series_ft: halfHours(-12, 24) };
const PRED = { generated_utc: new Date(NOW).toISOString(), tides: { "9445683": PORT_JEFFERSON, "9447130": SEATTLE } };

// Both the first paint and station readers validate NOAA timestamps and coverage.
const tideTimeHelpers = [
  between(appJs, "  function clockMs(", "  function short(t)"),
  between(appJs, "  var TS_MIN_MS =", "  function resolveAlertEnd("),
].join("\n");

// app.js's own tide readers, run in a context of the test's making: a fixed clock, a predictions.json, nothing else.
function tideApi(pred, nowMs = NOW) {
  const sb = { window: {}, console, Date: class extends Date { constructor(...args) { super(...(args.length ? args : [nowMs])); } static now() { return nowMs; } } };
  sb.window = sb;
  vm.runInNewContext([
    `var HOUR = ${HOUR}; function NOW() { return ${nowMs}; }`,
    `var predData = ${JSON.stringify(pred)};`,
    tideTimeHelpers,
    between(appJs, "  function valueAt(", "  // Past the 36 h NOAA series"),
    between(appJs, "  function covers(", "  function cosSeries("),
    between(appJs, "  var TIDE_WORD = ", "  // Tap-to-open key"),
    between(appJs, "  function scanEvents(", "  var APPROX"),
    between(appJs, "  function tideInfoFor(", "  function showTide("),
  ].join("\n"), sb);
  return sb.SalishTide;
}

test("a height right now is printed only where NOAA publishes one; elsewhere the line says what the tide is doing", () => {
  const T = tideApi(PRED);
  // 0.4 nm from Port Jefferson, 10 nm from Seattle: the tide is Port Jefferson's, and it has no 30-minute heights.
  const head = T.at(47.744469, -122.468018);
  assert.equal(head.id, "9445683");
  assert.equal(head.h, null, "no 30-minute heights for a subordinate station: no height is printed");
  assert.equal(T.formatNow(head), `Rising to higher high 12.5 ft at ${pacific(NOW + 3.5 * HOUR)}`);
  assert.equal(T.formatCompact(head), `Tide · Port Jefferson Rising to higher high 12.5 ft ${pacific(NOW + 3.5 * HOUR)}`);
  // Seattle publishes them: the height is NOAA's own, read off its 30-minute series at the moment.
  const city = T.at(47.605, -122.335);
  assert.equal(city.id, "9447130");
  assert.equal(city.h, 2, "NOAA's height at the moment, read off its 30-minute series");
  assert.equal(T.formatNow(city), `2.0 ft MLLW now · higher high 12.5 ft at ${pacific(NOW + 3.5 * HOUR)}`);
  assert.equal(T.formatCompact(city), `Tide · Seattle 2.0 ft MLLW · higher high ${pacific(NOW + 3.5 * HOUR)}`);
});

test("a harmonic station whose series does not reach the moment is not a reading either", () => {
  const T = tideApi({ generated_utc: PRED.generated_utc, tides: { "9447130": { ...SEATTLE, series_ft: halfHours(-40, -6) } } });
  const past = T.at(47.605, -122.335);
  assert.equal(past.h, null);
  assert.doesNotMatch(T.formatNow(past), /\d+\.\d ft MLLW/, "the curve drawn between NOAA's extremes is approximate: never printed as a height");
  assert.match(T.formatNow(past), /^(Rising|Falling) to (higher|lower) (high|low) -?\d+\.\d ft at /);
  assert.equal(T.formatNow(null), "", "no station, no line");
  assert.equal(T.formatCompact(null), "");
});

test("a full series cannot supply a height from an invalid or future NOAA feed", () => {
  for (const generated_utc of ["2026-02-30T12:00:00Z", new Date(NOW + HOUR).toISOString()]) {
    const T = tideApi({ ...PRED, generated_utc });
    const city = T.at(47.605, -122.335);
    assert.equal(city.id, "9447130");
    assert.equal(city.unknown, true);
    assert.equal(city.h, null);
    assert.doesNotMatch(T.formatNow(city), /ft MLLW/);
    assert.doesNotMatch(T.formatCompact(city), /ft MLLW/);
  }
});

test("a line is never stale without saying so", () => {
  const T = tideApi({ generated_utc: new Date(NOW - 30 * HOUR).toISOString(), tides: PRED.tides });
  const city = T.at(47.605, -122.335);
  assert.equal(city.stale, true);
  assert.match(T.formatNow(city), /^2\.0 ft MLLW now · higher high 12\.5 ft at .+ \(predictions from .+\)$/);
  assert.match(T.formatCompact(city), /^Tide · Seattle 2\.0 ft MLLW · higher high .+ \(predictions from .+\)$/);
});

test("the reader takes the nearest station that is readable and has a position, inside the range it is given", () => {
  const ok = { status: "ok", name: "Near", lat: 47.7, lon: -122.47, events: EVENTS, series_ft: [] };
  const T = tideApi({ tides: { a: { ...ok, name: "Nearest, unreadable", status: "unavailable", lat: 47.705 }, b: ok } });
  assert.equal(T.at(47.704, -122.47).id, "b");
  assert.equal(T.at(47.704, -122.47, { maxNm: 0.1 }), null, "places.js asks for a station within 15 nm and prints no tide line beyond it");
  assert.equal(T.at(47.704, -122.47, { maxNm: 15 }).id, "b");
  assert.equal(T.at(47.704, -122.47, { timeMs: NOW + 2 * 24 * HOUR }), null, "a day the events do not reach");
  assert.equal(tideApi({ tides: { nowhere: { ...ok, lat: null, lon: null } } }).at(47.704, -122.47), null, "a station without a position is nobody's nearest");
});

test("a launch card says above or below its limit only from NOAA's own height", () => {
  const placesJs = read("site/places.js");
  // places.js's own launch-card line and what it calls, with the tide readers above standing in for window.SalishTide.
  const launchCard = (pred) => {
    const sb = { window: { SalishTide: tideApi(pred), SalishTime: { now: () => NOW, live: () => true } }, console, esc: (s) => String(s) };
    vm.runInNewContext([between(placesJs, "  var MAX_TIDE_NM = 15;", "  function isYes("), between(placesJs, "  function ft(v) {", "  function refreshTide() {")].join("\n"), sb);
    return sb.tideNowHTML;
  };
  const line = launchCard(PRED);
  // A launch on Port Jefferson's water: NOAA has no height for the moment there, so there is no height and no verdict.
  assert.equal(line(2, 47.744469, -122.468018, "9"),
    `Tide now <b>no height from NOAA at the moment</b> — Rising to higher high 12.5 ft at ${pacific(NOW + 3.5 * HOUR)} (Port Jefferson tide station)`);
  assert.doesNotMatch(line(3, 47.744469, -122.468018, "9"), /0\.0 ft|above|below/, "never a height of 0.0 ft out of nothing, and no verdict without a height");
  // Seattle's water: NOAA's height, read off its 30-minute series, against the launch's limit.
  assert.equal(line(1, 47.605, -122.335, "10"), "Tide now <b>+2.0 ft MLLW</b> — above the launch limit (Seattle tide station)");
  assert.equal(line(3, 47.605, -122.335, "10"), "Tide now <b>+2.0 ft MLLW</b> — below the launch limit (Seattle tide station)");
  // A series that has run out is not a height either.
  const ranOut = launchCard({ generated_utc: PRED.generated_utc, tides: { "9447130": { ...SEATTLE, series_ft: halfHours(-40, -6) } } });
  assert.match(ranOut(3, 47.605, -122.335, "10"), /^Tide now <b>no height from NOAA at the moment<\/b> — Rising to higher high 12\.5 ft at .+ \(Seattle tide station\)$/);
});

test("the page hands nobody a tide by a station's own number", () => {
  assert.doesNotMatch(appJs, /9447130/, "no station is wired into the page");
  const show = between(appJs, "  function showTide(pred, homeSt) {", "  function showDefaultSlack(pred) {");
  assert.match(show, /homeSt \|\| stationPair\(waterPoint\(\)\)/);
  assert.match(show, /var t = pair\.tide && pair\.tide\.st/, "Tide selection stays tied to the original water");
  assert.doesNotMatch(show, /nearestTide\(st\.lat/, "No current-to-tide station chaining");
});

test("the current card's tide box prints a height only from NOAA's series, and Rising or Falling from the type the feed writes", () => {
  const card = between(appJs, "  function currentCard(id, st) {", "  function paintMarker(id) {");
  assert.match(card, /var tideDir = nt\.type === "high" \? "↑ Rising" : "↓ Falling";/, "#198: the feed writes 'high' and 'low', never 'H'");
  assert.match(card, /var tideSerBounds = coverageBoundsFor\(tideNear, predData, "series"\);/);
  assert.match(card, /var curH = tideNear\.series_ft && covers\(tideNear\.series_ft, now, now, tideSerBounds\) \? valueAt\(tideNear\.series_ft, now, tideSerBounds\) : null;/);
  assert.match(card, /curH != null \? " " \+ \(curH >= 0 \? "\+" : ""\) \+ curH\.toFixed\(1\) \+ " ft MLLW · " : " · "/, "with no height the box gives the turn alone");
  assert.doesNotMatch(card, /tideFromEvents/, "no height from a curve");
  assert.doesNotMatch(appJs, /\.type === "[HL]"/);
  // The curve between NOAA's extremes is drawn on one chart only, and that chart says it is approximate.
  const draws = appJs.split("tideFromEvents(").length - 1;
  assert.equal(draws, 2, "its definition and the chart's call");
  // The feed's own words, as scripts/fetch_predictions.py writes them.
  assert.match(read("scripts/fetch_predictions.py"), /"type": "high" if p\["type"\] == "H" else "low"/);
});

test("the map's first-paint tide row names the station boot.json's tide is from, whatever it is", () => {
  assert.match(mapHtml, /<span class="k" id="tideLab">Tide<\/span>/, "no station is baked into the page before boot.json loads");
  const paint = (boot, ageMs) => {
    const els = {};
    const sb = { window: {}, console, HOUR, BOOT_MAX_AGE: HOUR, bootData: null, bootStale: false, bootAgeMs: () => ageMs,
      document: { getElementById: (id) => els[id] || (els[id] = { textContent: "", hidden: false }) }, markFirstPaint: () => {}, renderAlertsRow: () => {} };
    sb.window = sb;
    vm.runInNewContext([tideTimeHelpers, between(appJs, "  function paintBoot(boot) {", "  function valueAt(")].join("\n"), sb);
    sb.paintBoot(boot);
    return els;
  };
  const soon = Date.now() + 4 * HOUR, later = Date.now() + 10 * HOUR;
  const tide = { status: "ok", station_id: "9445683", name: "Port Jefferson", upcoming: [
    { type: "high", time_utc: new Date(soon).toISOString(), height_ft_mllw: 11.0 }, { type: "low", time_utc: new Date(later).toISOString(), height_ft_mllw: -1.0 }] };
  let els = paint({ generated_utc: new Date().toISOString(), tide }, 0);
  assert.equal(els.tideLab.textContent, "Tide · Port Jefferson");
  assert.equal(els.tideNow.textContent, `High 11.0 ft at ${pacific(soon)} · Low -1.0 ft at ${pacific(later)}`);
  els = paint({ generated_utc: new Date(Date.now() - 3 * HOUR).toISOString(), tide }, 3 * HOUR);
  assert.equal(els.tideLab.textContent, "Tide", "a stale snapshot names no station");
  assert.equal(els.tideNow.textContent, "Loading live NOAA predictions…");
  els = paint({ generated_utc: new Date().toISOString(), tide: { status: "unavailable", name: "Port Jefferson" } }, 0);
  assert.equal(els.tideLab.textContent, "Tide", "no tide, no station named");
  assert.match(read("scripts/check_recon_brief.py"), /ln\.startswith\("Tide · "\)/, "the Recon Brief's tide lines still name their station first");
});

test("boot.json's tide is picked by the map's rule in the collector, and no station is named in that file", () => {
  assert.doesNotMatch(bootPy, /9447130|SEATTLE/, "not Seattle's by constant");
  for (const s of ["def tide_from_pred(pred, now):", "def home_anchor(currents):", 'out["tide"] = tide_from_pred(pred, now) if pred else tide_from_noaa(now)',
                   "near = tide_stations((pred or {}).get(\"tides\") or {}, *home_anchor(currents))", "def tide_from_noaa(now):"]) assert.ok(bootPy.includes(s), s);
  const pulse = between(bootPy, "def pulse_facts(pred, obs, now):", "def stale_after_h(feed):");
  assert.match(pulse, /for sid, tide in tide_stations\(\(pred or \{\}\)\.get\("tides"\) or \{\}, anchor\["lat"\], anchor\["lon"\]\):/, "the bar's curve is the nearest station that has one");
  const boot = JSON.parse(read("site/data/boot.json"));
  assert.match(boot.tide.station_id, /^(?:\d{7}|TWC\d{4})$/);
  assert.equal(typeof boot.tide.name, "string");
});
