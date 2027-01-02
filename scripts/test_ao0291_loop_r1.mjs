// LOOP R1 fix under AO-029.1 (GEMINI-GENERAL): §3 tide chart has no invented ±1 h turn band,
// §4.6 Light amber ink is one token at #92400E, §4.7 the soundings legend fails closed.
// Run: node --test scripts/test_ao0291_loop_r1.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const noop = () => {};

// app.js's chart helpers run without a map: everything above `new maplibregl.Map` is pure.
function loadChart() {
  const src = read("site/app.js");
  const cut = src.indexOf("  var map = new maplibregl.Map({");
  assert.ok(cut > 0, "map constructor marker found");
  const code = src.slice(0, cut) + "\nglobalThis.__T = { tideHeroChart: tideHeroChart, nextTurn: nextTurn, pairedCurrent: pairedCurrent, kmBetween: kmBetween, PAIR_KM: PAIR_KM };\n})();";
  const el = () => ({ style: {}, classList: { add: noop, remove: noop, toggle: noop, contains: () => false }, setAttribute: noop, addEventListener: noop, appendChild: noop, querySelector: () => null, querySelectorAll: () => [] });
  const sb = { console, URLSearchParams, setTimeout, clearTimeout, innerWidth: 1440, innerHeight: 900, addEventListener: noop,
    // The real feed binding is declared below the map constructor. Keep freshness checks on fixture time.
    predData: PRED, Date: class extends Date { static now() { return NOW; } },
    document: { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: el, documentElement: { dataset: {}, classList: { toggle: noop, contains: () => false } }, addEventListener: noop, body: el(), head: el() },
    matchMedia: () => ({ matches: false, addEventListener: noop }), localStorage: { getItem: () => null, setItem: noop }, location: { search: "", href: "https://example.test/" }, navigator: {} };
  sb.window = sb;
  vm.runInNewContext(code, sb);
  return sb.__T;
}
// A committed, trimmed NOAA feed (site/data/predictions.json is built by CI, never committed).
const PRED = JSON.parse(read("scripts/fixtures/ao0291_predictions.json"));
const SEA = PRED.tides["9447130"], WP = PRED.currents.PUG1515, NEAH = PRED.tides["9443090"];
const NOW = Date.parse(SEA.events[6].time_utc) - 3 * 3600000; // a fixed moment inside the loaded feed

test("§3: the tide chart draws no ±1 h band and no window copy; every NOAA high/low is an exact dot + label", () => {
  const T = loadChart();
  const svg = T.tideHeroChart(SEA, NOW, "Seattle tide", 720, null);
  assert.ok(svg.includes("<svg"), "chart renders");
  assert.equal(/class="slackwin/.test(svg), false, "no turn band rects");
  assert.equal(/±1 h|turn window|an hour either side|tide-turn window/i.test(svg), false, "no ±1 h window copy (legend or aria-label)");
  const t0 = NOW - 2 * 3600000, t1 = NOW + 22 * 3600000;
  const vis = SEA.events.filter((e) => (e.type === "high" || e.type === "low") && Date.parse(e.time_utc) >= t0 + 600000 && Date.parse(e.time_utc) <= t1 - 600000);
  assert.ok(vis.length >= 3);
  assert.equal((svg.match(/class="turndot"/g) || []).length, vis.length, "one dot per NOAA high/low");
  for (const e of vis) assert.ok(svg.includes(e.height_ft_mllw.toFixed(1) + " ft"), "exact NOAA height " + e.height_ft_mllw);
  assert.ok(svg.includes("Dots = NOAA high / low"), "legend names what the dots are");
  assert.equal(/curslack/.test(svg), false, "no current station paired: no slack marker");
});

test("§3: a NOAA current station within 25 km marks its exact slack instants, labelled Current slack (station)", () => {
  const T = loadChart();
  assert.ok(T.kmBetween(SEA, WP) < T.PAIR_KM, "West Point pairs with Seattle");
  assert.equal(T.pairedCurrent(NEAH, WP), null, "past 25 km: no pairing (fail closed)");
  assert.equal(T.pairedCurrent(SEA, WP), WP);
  const svg = T.tideHeroChart(SEA, NOW, "Seattle tide", 720, T.pairedCurrent(SEA, WP));
  const t0 = NOW - 2 * 3600000, t1 = NOW + 22 * 3600000;
  const sl = WP.events.filter((e) => e.type === "slack" && Date.parse(e.time_utc) > t0 + 300000 && Date.parse(e.time_utc) < t1 - 300000);
  assert.ok(sl.length >= 2);
  assert.equal((svg.match(/class="curslack"/g) || []).length, sl.length, "one dashed vertical per NOAA slack instant");
  assert.ok(svg.includes("Current slack (West Point)"), "labelled with the station");
  assert.ok(/aria-label="[^"]*current slack at West Point/.test(svg));
  assert.equal(/class="slackwin/.test(svg), false, "an instant, not a band");
});

test("§3: one definition of a tide turn: nextTurn is the next exact NOAA high/low; no copy anywhere claims a ±1 h turn window", () => {
  const T = loadChart();
  const past = SEA.events.find((e) => e.type === "high" || e.type === "low");
  const after = Date.parse(past.time_utc) + 30 * 60000;
  const nt = T.nextTurn(SEA, after);
  assert.ok(Date.parse(nt.time_utc) >= after, "a turn 30 min ago is past, not 'turning now'");
  const app = read("site/app.js");
  assert.equal(app.includes("SLACK_SRC"), false);
  assert.equal(/\bTide turn now|\bTide turning|\bturn window/.test(app), false);
  assert.equal(/te - HOUR|te \+ HOUR/.test(app), false, "no ±1 h arithmetic around a tide turn");
  assert.ok(app.includes('nt.type === "high" ? "↑ Rising" : "↓ Falling"'), "rising/falling from the next NOAA extreme (the old test compared to \"H\" and always said Falling)");
  for (const f of fs.readdirSync(path.join(ROOT, "site")).filter((n) => /\.(js|html)$/.test(n))) {
    assert.equal(/\btide[- ]turn windows?|\bturn window|±1 h turn|hour either side of (each|the) (turn|high|low)/i.test(read("site/" + f)), false, f);
  }
  assert.ok(read("scripts/check_repo.py").includes("UNCITED_CLAIMS"), "CI gate keeps the claim out");
});

// WCAG 2.x relative luminance contrast.
function contrast(a, b) {
  const L = (h) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const [x, y] = [L(a), L(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

test("§4.6: Light amber ink is ONE token, #92400E, clearing 4.5:1 text and 3:1 non-text on every Light surface", () => {
  const css = read("site/tokens.css");
  const [dark, light] = css.split('html[data-theme="light"] {');
  assert.match(light, /--st-amber-ink: #92400E;/);
  assert.match(dark, /--st-amber-ink: var\(--caution\);/, "Dark uses the shared amber");
  assert.match(dark, /--st-status-biotoxin: var\(--caution\);/);
  assert.match(dark, /--caution: #E6A84A;/);
  assert.ok(contrast("#E6A84A", "#1E362F") >= 4.5, "Readable amber on the dark chart");
  assert.match(css, /@media print \{[^}]*--st-amber-ink: #92400E;/, "print is ink on white in either theme");
  for (const bg of ["#F3EFE4", "#EFEAD8", "#FFFFFF"]) assert.ok(contrast("#92400E", bg) >= 4.5, bg + " " + contrast("#92400E", bg).toFixed(2));
  assert.ok(contrast("#92400E", "#F3EFE4") > 6.1, "6.17:1 on parchment");
  assert.ok(contrast("#B45309", "#F3EFE4") < 4.5, "why: the old ink failed AA on parchment");
  for (const f of fs.readdirSync(path.join(ROOT, "site")).filter((n) => /\.(js|css|html)$/.test(n))) {
    const s = read("site/" + f);
    // The sole allowed occurrence is a non-text stroke on the Light warning pill.
    const inks = f === "tokens.css" ? s.replace("--st-warn-pill-border: 1.5px solid #B45309;", "") : s;
    assert.equal(/#B45309|rgba\(180, ?83, ?9/i.test(inks), false, f + " has no literal copy of the old amber");
  }
  const app = read("site/app.css");
  for (const sel of [".pencil-gold-tx{fill:var(--st-amber-ink)}", ".swlab.big{fill:var(--st-amber-ink)}", ".tlegend .lg-b{color:var(--st-amber-ink)}", ".pencil-gold-line{stroke:var(--st-amber-ink)}"]) assert.ok(app.includes(sel), sel);
  assert.equal((app.match(/html\[data-theme="light"\] body \.tlegend \.lg-b\{/g) || []).length, 1, "one Light rule for the big-swing ink, not two that fight");
  assert.ok(read("site/species.js").includes("stroke:var(--st-amber-ink)"));
});

// soundings.js in a tiny DOM with a fake map and fetch.
function loadSoundings(fetchImpl) {
  const els = {};
  const mk = (id) => { const e = { id, hidden: false, textContent: "", checked: false, attrs: {}, className: "", classList: { toggle: noop, add: noop, remove: noop }, setAttribute(k, v) { this.attrs[k] = v; }, addEventListener: noop, closest: () => null }; if (id) els[id] = e; return e; };
  mk("sndLayer"); const note = mk("sndNote"); note.textContent = "ft MLLW · NOAA ENC";
  let data = null;
  const map = { getZoom: () => 11, getBounds: () => ({ getWest: () => -122.5, getSouth: () => 47.6, getEast: () => -122.4, getNorth: () => 47.7 }),
    project: ([x, y]) => ({ x: x * 10000, y: y * 10000 }), addSource: noop, addLayer: noop, getLayer: () => true, setLayoutProperty: noop, setPaintProperty: noop, on: noop,
    getSource: () => ({ setData: (fc) => { data = fc; } }) };
  const body = { appendChild: (e) => { if (e.id) els[e.id] = e; } };
  const sb = { console, setTimeout, clearTimeout, AbortController, fetch: fetchImpl, SalishReady: true, SalishMap: map, addEventListener: noop,
    document: { documentElement: { dataset: { theme: "light" } }, head: { appendChild: noop }, body, getElementById: (id) => els[id] || null, querySelector: () => null, createElement: () => mk("") } };
  sb.window = sb;
  vm.runInNewContext(read("site/soundings.js"), sb);
  return { S: sb.SalishSoundings, els, note, data: () => data };
}
const settle = () => new Promise((r) => setTimeout(r, 20));
const okFetch = (n) => (url) => Promise.resolve({ ok: true, json: () => Promise.resolve(/MapServer\/(224|163)/.test(url) ? { features: [] } : { features: Array.from({ length: n }, (_, i) => ({ geometry: { type: "Point", coordinates: [-122.45 + i * 0.01, 47.65] }, properties: { Z: 20 + i } })) }) });

test("§4.7: the soundings legend shows only when ON + feed ok + count > 0", async () => {
  const { S, els, note } = loadSoundings(okFetch(3));
  assert.equal(S.state().legend, false, "OFF: no legend");
  S.setVisible(true);
  await settle();
  assert.deepEqual([S.state().feed, S.state().rendered, S.state().legend], ["ok", 3, true]);
  assert.equal(els.sndLegend.hidden, false);
  assert.equal(els.sndLegend.textContent, "ft below MLLW · NOAA ENC · planning only, not navigation", "the key, once, no status glued on");
  assert.equal(note.textContent, "ft MLLW · NOAA ENC");
  S.setVisible(false);
  assert.equal(els.sndLegend.hidden, true, "OFF hides it at once");
  assert.equal(S.state().legend, false);
});

test("§4.7: toggled ON during a NOAA ENC outage: no legend, calm note in the Layers → Soundings row", async () => {
  const { S, els, note } = loadSoundings(() => Promise.reject(new TypeError("Failed to fetch")));
  S.setVisible(true);
  await settle();
  assert.equal(S.state().feed, "error");
  assert.equal(S.state().legend, false);
  assert.ok(!els.sndLegend || els.sndLegend.hidden, "legend hidden when the feed failed");
  assert.equal(note.textContent, "Unavailable · NOAA ENC unreachable");
  S.setVisible(false);
  assert.equal(note.textContent, "ft MLLW · NOAA ENC", "OFF: the row goes back to its plain line");
});

test("§4.7: feed ok but nothing drawn (zero soundings) keeps the legend hidden", async () => {
  const { S, els } = loadSoundings(okFetch(0));
  S.setVisible(true);
  await settle();
  assert.deepEqual([S.state().feed, S.state().rendered, S.state().legend], ["ok", 0, false]);
  assert.ok(!els.sndLegend || els.sndLegend.hidden);
  assert.equal(/setLegend|LEGEND_BASE \+|" · " \+ LEGEND_BASE/.test(read("site/soundings.js")), false, "no caller glues status text onto the legend");
});

test("CI runs these node tests (a guard nobody runs cannot keep a claim out)", () => {
  assert.match(read(".github/workflows/checks.yml"), /node --test scripts\/test_\*\.mjs/);
});
