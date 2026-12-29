// Zero-dependency unit tests for Home: the live pulse bar and the split hero (Run 3 lane Z1b). Run: node --test scripts/test_home.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8").replace(/\r\n/g, "\n");
const noop = () => {};
// The bar's and the planner's pure parts run with no DOM: with no bar or planner on the page the file only exposes them.
const sb = { document: { querySelector: () => null }, console, URLSearchParams }; // URLSearchParams is a host global, so it goes in by hand
sb.window = sb; sb.window.addEventListener = noop;
vm.runInNewContext(read("site/slack.js"), sb, { filename: "site/slack.js" });
vm.runInNewContext(read("site/home.js"), sb, { filename: "site/home.js" });
const P = sb.SalishPulse, HOUR = 3600000, MIN = 60000;
// Objects made inside the sandbox have their own prototypes, so they go through JSON before a deep comparison.
const plain = (o) => JSON.parse(JSON.stringify(o));
const tideAt = (p, now) => plain(P.tide(p, now)), flowAt = (p, now) => plain(P.current(p, now));
const iso = (ms) => new Date(ms).toISOString().replace(".000Z", "Z");
const NOW = Date.parse("2026-12-25T15:00:00Z"); // 7:00 AM Pacific
// A slack as boot.json carries it: NOAA's time plus the weak-current window fetch_boot.py copies from predictions.json
// (scripts/slack_window.py, NOAA Table 4; 120 min is the 1.0 kt row, the row a 1.2 kt maximum most nearly agrees with).
const sl = (ms, label, weak = 120) => ({ time_utc: iso(ms), label, weak_min: weak, win_start_utc: iso(ms - weak / 2 * MIN), win_end_utc: iso(ms + weak / 2 * MIN) });
// A tide that crests `crest` hours from now and a current whose next slack is `turn` hours from now (flooding before it,
// ebbing after): both on the 12.42 h tidal period, a 12 ft range about MLLW, 1.2 kt at the peak, sliced as fetch_boot.py does.
function pulseAt(now, o = {}) {
  const crest = now + (o.crest ?? 3.105) * HOUR, turn = now + (o.turn ?? 3.105) * HOUR, tide = [], cur = [];
  for (let t = now - 6 * HOUR; t <= now + 2.5 * HOUR; t += 30 * MIN) tide.push([iso(t), +(6 + 6 * Math.cos(2 * Math.PI * (t - crest) / 12.42 / HOUR)).toFixed(2)]);
  for (let t = now - 1 * HOUR; t <= now + 2.5 * HOUR; t += 30 * MIN) cur.push([iso(t), +(1.2 * Math.sin(2 * Math.PI * (turn - t) / 12.42 / HOUR)).toFixed(2)]);
  return {
    tide: { status: "ok", station_id: "9447130", name: "Seattle", series: tide },
    current: { status: "ok", station_id: "PUG1509", spot: "Jefferson Head", flood_dir_deg: o.flood ?? 45, ebb_dir_deg: o.ebb ?? 225, series: cur,
      slacks: [sl(turn - 6.21 * HOUR, "before flood", o.weak), sl(turn, "before ebb", o.weak), sl(turn + 6.21 * HOUR, "before flood", o.weak)] },
    wind: o.wind ?? { status: "ok", station_id: "46120", name: "Point Wells", dir_deg: 315, kt: 8, observed_utc: iso(now - 20 * MIN), stale_after_h: 2 },
  };
}

test("tide: arrow + word + height above MLLW, the word from the slope through now (§4.2)", () => {
  assert.deepEqual(tideAt(pulseAt(NOW), NOW), { arrow: "↑", word: "Rising", station: "Seattle", height: "+6.0" });
  assert.deepEqual(tideAt(pulseAt(NOW, { crest: -3.105 }), NOW), { arrow: "↓", word: "Falling", station: "Seattle", height: "+6.0" }, "past the crest it falls");
  assert.deepEqual(tideAt(pulseAt(NOW, { crest: 0 }), NOW), { arrow: "→", word: "Steady", station: "Seattle", height: "+12.0" }, "at the crest");
});

test("current: compass arrow + flow word + direction + bearing + knots, with the next slack alongside (§4.2)", () => {
  assert.deepEqual(flowAt(pulseAt(NOW), NOW), { arrow: "↗", word: "Flooding", dir: "NE", deg: 45, kt: "1.2", slack: "10:06 AM", fishing: "9:36 AM–10:36 AM" });
  assert.deepEqual(flowAt(pulseAt(NOW, { turn: -3.105 }), NOW), { arrow: "↙", word: "Ebbing", dir: "SW", deg: 225, kt: "1.2", slack: "10:06 AM", fishing: "9:36 AM–10:36 AM" },
    "ebbing since the last slack, with the next one alongside; the arrow follows the bearing (225° is south-west, so down-left)");
  const jefferson = flowAt(pulseAt(NOW, { flood: 217, ebb: 31 }), NOW);
  assert.equal(jefferson.arrow + " " + jefferson.word + " toward " + jefferson.dir + " (" + jefferson.deg + "°) " + jefferson.kt + " kt",
    "↙ Flooding toward SW (217°) 1.2 kt", "Jefferson Head floods to the south-west");
  const jeffersonEbb = flowAt(pulseAt(NOW, { ebb: 31, turn: -3.105 }), NOW);
  assert.equal(jeffersonEbb.arrow + " " + jeffersonEbb.dir + " (" + jeffersonEbb.deg + "°)", "↗ NNE (31°)", "and ebbs to the north-north-east");
});

test("current: the forecast, event time and fishing window remain distinct before and after the turn", () => {
  const soon = flowAt(pulseAt(NOW, { turn: 15 / 60 }), NOW);
  assert.equal(soon.word, "Flooding");
  assert.equal(soon.slack, "7:15 AM");
  assert.equal(soon.fishing, "6:45 AM–7:45 AM");
  assert.equal(soon.weak, true);
  const after = flowAt(pulseAt(NOW, { turn: -5 / 60 }), NOW);
  assert.equal(after.word, "Ebbing");
  assert.equal(after.slack, "6:55 AM");
  assert.equal(after.fishing, "6:25 AM–7:25 AM");
  const bare = pulseAt(NOW, { turn: -5 / 60 });
  bare.current.slacks = [sl(NOW - 5 * MIN, "slack")];
  assert.equal(flowAt(bare, NOW).word, "Ebbing", "speed provides direction independent of a turn label");
  const noSlacks = pulseAt(NOW, { turn: 5 / 60 });
  noSlacks.current.slacks = [];
  assert.equal(flowAt(noSlacks, NOW).word, "Flooding");
  assert.equal(flowAt(noSlacks, NOW).fishing, undefined);
  const noWindow = pulseAt(NOW, { turn: 5 / 60 });
  noWindow.current.slacks = noWindow.current.slacks.map((s) => ({ time_utc: s.time_utc, label: s.label }));
  const unbounded = flowAt(noWindow, NOW);
  assert.equal(unbounded.word, "Flooding");
  assert.equal(unbounded.weak, undefined);
  assert.equal(unbounded.fishing, "6:35 AM–7:35 AM");
});

test("current: NOAA Table 4 changes the weak interval without moving the fishing window", () => {
  const wide = flowAt(pulseAt(NOW, { turn: 50 / 60 }), NOW);
  const narrow = flowAt(pulseAt(NOW, { turn: 50 / 60, weak: 28 }), NOW);
  assert.equal(wide.weak, true);
  assert.equal(narrow.weak, undefined);
  assert.equal(wide.fishing, "7:20 AM–8:20 AM");
  assert.equal(narrow.fishing, wide.fishing);
  assert.equal(flowAt(pulseAt(NOW, { turn: 10 / 60, weak: 28 }), NOW).weak, true);
  assert.doesNotMatch(read("site/home.js"), /NEAR_SLACK|SLACK_KT/);
});

test("fail closed: no direction from missing, old or bearing-less data (§4.2)", () => {
  assert.equal(P.tide(null, NOW), null);
  assert.equal(P.current(null, NOW), null);
  const p = pulseAt(NOW), broken = JSON.parse(JSON.stringify(p));
  broken.tide.status = "unavailable"; broken.current.status = "unavailable";
  assert.equal(P.tide(broken, NOW), null);
  assert.equal(P.current(broken, NOW), null);
  assert.equal(P.tide(p, NOW + 3 * HOUR), null, "past the end of the curve");
  assert.equal(P.current(p, NOW + 3 * HOUR), null);
  assert.equal(P.tide(p, NOW - 7 * HOUR), null, "before its start");
  assert.equal(P.current(p, NOW - 2 * HOUR), null);
  const noBearing = JSON.parse(JSON.stringify(p));
  noBearing.current.flood_dir_deg = null;
  assert.equal(P.current(noBearing, NOW), null, "no bearing from NOAA: no arrow either");
  const short = JSON.parse(JSON.stringify(p));
  short.tide.series = short.tide.series.slice(0, 2);
  assert.equal(P.tide(short, NOW), null);
  const bare = { tide: { status: "ok", series: [] }, current: { status: "ok", series: [] } };
  assert.equal(P.tide(bare, NOW), null);
  assert.equal(P.current(bare, NOW), null);
});

test("wind: the compass point it blows from, whole knots; a reading past its feed's window is not shown", () => {
  assert.deepEqual(plain(P.wind(pulseAt(NOW), NOW)), { text: "NW 8 kt" });
  const wind = (o) => pulseAt(NOW, { wind: Object.assign({ status: "ok", dir_deg: 160, kt: 15.6, stale_after_h: 2, observed_utc: iso(NOW - 10 * MIN) }, o) });
  assert.equal(plain(P.wind(wind({}), NOW)).text, "SSE 16 kt");
  assert.equal(P.wind(pulseAt(NOW), NOW + 2 * HOUR + MIN), null);
  assert.equal(plain(P.wind(pulseAt(NOW), NOW + 2 * HOUR - 21 * MIN)).text, "NW 8 kt", "shown to the last minute of the window (the reading is 20 min old at NOW)");
  assert.equal(P.wind(wind({ observed_utc: iso(NOW - 2 * HOUR - MIN) }), NOW), null, "one minute past the window");
  assert.equal(plain(P.wind(wind({ stale_after_h: 3, observed_utc: iso(NOW - 2 * HOUR - MIN) }), NOW)).text, "SSE 16 kt", "the feed's window decides, not the page");
  assert.equal(P.wind(wind({ stale_after_h: undefined }), NOW), null, "a feed that states no window is not trusted");
  assert.equal(P.wind(wind({ stale_after_h: 0 }), NOW), null);
  assert.equal(P.wind(wind({ status: "unavailable" }), NOW), null);
  assert.equal(P.wind(wind({ observed_utc: "nonsense" }), NOW), null);
});

test("the page: the bar sits first in the stage, under the nav, with its own stylesheet and script", () => {
  const html = read("site/index.html");
  assert.match(html, /<main class="wrap home">\s*<section class="pulse" aria-label="Puget Sound right now">/);
  const main = html.slice(html.indexOf("<main"), html.indexOf("</main>"));
  assert.ok(main.indexOf('class="pulse"') < main.indexOf('class="hero"'), "above the hero");
  for (const cls of ["pulse-spark", "pulse-live", "pulse-tide", "pulse-flow", "pulse-wind"]) assert.ok(main.includes(cls), cls);
  assert.match(html, /<link rel="stylesheet" href="\.\/home\.css">/);
  assert.match(html, /<script defer src="\.\/home\.js"><\/script>/);
  assert.doesNotMatch(read("site/map.html"), /home\.(?:css|js)/, "the live map does not load Home's files");
});

test("the words and the colours are pinned (§4.2)", () => {
  const js = read("site/home.js");
  for (const s of ["Tide direction unavailable", "Current unavailable", 'fetch("./data/boot.json"', "STALE = 2 * HOUR"]) assert.ok(js.includes(s), s);
  assert.doesNotMatch(js, /innerHTML/, "facts go in as text only");
  const css = read("site/home.css");
  assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b/i, "no hex outside tokens.css");
  for (const t of ["--green", "--brass-fill", "--tide-ink", "--green-ink", "--page"]) assert.ok(css.includes(t), t);
  assert.doesNotMatch(css, /font(?:-size)?:[^;{}]*\b(?:[1-9]|1[01])px(?:\/|\b)/, "no text under 12 px");
});

test("fetch_boot.py writes the pulse block, and the tracked boot.json has it under the 15 KB cap", () => {
  assert.match(read("scripts/fetch_boot.py"), /out\["pulse"\] = pulse_facts\(pred, load_json\(OBS\), now\)/);
  const raw = read("site/data/boot.json"), boot = JSON.parse(raw);
  assert.ok(raw.length < 15 * 1024, `${raw.length} bytes`);
  assert.ok(boot.pulse.tide.series.length >= 3 && boot.pulse.current.series.length >= 3, "both curves present");
  assert.equal(boot.pulse.tide.station_id, "9447130");
  assert.ok(boot.pulse.current.flood_dir_deg != null && boot.pulse.current.ebb_dir_deg != null, "bearings for the arrows");
});

test("the chart peek's files come from the depth tiles, carry no colour, and stay small (§4.3)", () => {
  const svg = read("site/assets/home-chart.svg"), png = fs.readFileSync(path.join(ROOT, "site/assets/home-shore.png"));
  assert.ok(svg.endsWith("\n") && svg.trim().split("\n").length === 1, "one line");
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 1000 2568"><g id="sound">/);
  assert.ok(svg.trim().endsWith("</g></svg>"));
  assert.doesNotMatch(svg, /#[0-9a-f]{3,8}\b|fill="rgb|stroke="rgb/i, "no colour in the file: the page sets --hc-water and --hc-line");
  assert.ok((svg.match(/stroke="var\(--hc-line\)"/g) || []).length === 2, "two line weights");
  assert.ok(svg.length < 200 * 1024, `${svg.length} bytes`);
  assert.ok(png.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) && png.readUInt32BE(16) === 1000 && png.readUInt32BE(20) === 2568 && png[24] === 8 && png[25] === 0, "a 1000 x 2568 grayscale mask, one unit a pixel");
  assert.ok(png.length < 32 * 1024, `${png.length} bytes`);
  const gen = read("scripts/make_home_chart.py");
  for (const t of ["import pmtiles_reader", "SHALLOW, DEEPEST = 120, 240", "TOL = 1.2", "CELL = 1 ", "var(--hc-line)"]) assert.ok(gen.includes(t), t);
  assert.match(read("scripts/pmtiles_reader.py"), /class Archive/);
});

const PE = sb.SalishPeek;
test("the chart peek: a place's chart position, and a window that frames it the same way at every panel size (§4.3)", () => {
  const [x, y] = PE.at(-122.389, 47.811);
  assert.ok(Math.abs(x - 747.3) < 0.1 && Math.abs(y - 1057.1) < 0.1, `Edmonds Pier sits at ${x}, ${y}`);
  // East-shore places sit 68 % across and 30 % down; the Kitsap shore 30 % across, so the water east of it shows; the south Sound 72 % down.
  const near = (a, b) => Math.abs(a - b) < 0.1;
  const c = (lon, lat) => plain(PE.corner(...PE.at(lon, lat), 758, 511, lon, lat));
  let k = c(-122.389, 47.811);
  assert.ok(near(k[0], x - 0.68 * 758) && near(k[1], y - 0.3 * 511), `Edmonds: ${k}`);
  k = c(-122.646, 47.733);
  assert.ok(near(k[0], PE.at(-122.646)[0] - 0.3 * 758), `Poulsbo: ${k}`);
  k = c(-122.331, 47.402);
  assert.ok(near(k[1], PE.at(-122.331, 47.402)[1] - 0.72 * 511), `Des Moines: ${k}`);
  // Never outside the chart: a window as large as the chart starts at its corner.
  assert.deepEqual(plain(PE.corner(900, 2500, 1000, 2568, -122.3, 48.1)), [0, 0]);
  assert.equal(PE.UNITS, 1.2); // chart units a CSS pixel shows: about 50 m, so a 12-unit ping is 20 px on any panel
});

test("the page: the split hero is the planner beside the chart peek, with 44 px controls (§4.3)", () => {
  const html = read("site/index.html"), css = read("site/home.css");
  assert.match(html, /<section class="hero">\s*<div class="plan">[\s\S]*<h1>A day on the <em>Sound\.<\/em><\/h1>/);
  const options = (id) => [...html.match(new RegExp(`<select id="${id}"[^>]*>([\\s\\S]*?)</select>`))[1].matchAll(/<option value="([a-z-]+)"/g)].map((m) => m[1]);
  // Keep the shared planning vocabulary, independent of the Live Map action.
  assert.deepEqual(options("planMode"), ["shore", "pier", "boat", "clam-beach"]);
  assert.deepEqual(options("planTarget"), ["salmon", "coho", "chinook", "shellfish", "crab", "steelhead", "lake-trout", "walleye", "halibut"]);
  assert.deepEqual(options("planMonth"), ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]);
  const pressed = [...html.matchAll(/data-skill="([a-z-]+)" aria-pressed="true"/g)].map((m) => m[1]);
  assert.deepEqual(pressed, ["weekend"], "Weekend Warrior is the product default");
  const [planner, chart] = html.split('<div class="peek"');
  assert.match(planner, /<button [^>]*id="showPlan"[^>]*aria-controls="tripResult"/);
  assert.match(planner, /<a id="planBook" href="\.\/read\.html#ch-salt">Read the Field Book<\/a>/);
  assert.match(planner, /<div id="tripResult" hidden>[\s\S]*<a id="tripMap" href="\.\/map">Open this trip on the chart/);
  assert.doesNotMatch(planner, /id="planMap"/);
  assert.match(chart, /<a class="cta" id="planMap" href="\.\/map">Open the chart<\/a>/);
  assert.match(html, /<use href="\.\/assets\/home-chart\.svg#sound"\/>/);
  for (const rule of [".plan-chip select", ".plan-skill button"]) assert.match(css, new RegExp(`${rule.replaceAll(".", "\\.")} \\{[^}]*min-height: 44px`), rule);
  assert.match(css, /\.peek-tool \{[^}]*width: 44px;[^}]*height: 44px/, "the chart's zoom and layers buttons");
});

test("each \"near\" option is a real place from places.geojson, at the coordinates the live map centres on", () => {
  const fc = JSON.parse(read("site/data/places.geojson")), rank = { pier: 0, launch: 1, beach: 2 };
  const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const opts = [...read("site/index.html").matchAll(/<option value="([a-z-]+)" data-lon="(-?[\d.]+)" data-lat="(-?[\d.]+)"/g)];
  assert.ok(opts.length >= 10, `${opts.length} places`);
  for (const [, value, lon, lat] of opts) {
    const hits = fc.features.filter((f) => slug(f.properties.name).startsWith(value + "-")).sort((a, b) => (rank[a.properties.kind] ?? 9) - (rank[b.properties.kind] ?? 9));
    assert.ok(hits.length, `${value} is not a place`);
    const [lo, la] = hits[0].geometry.coordinates;
    assert.ok(Math.abs(lo - lon) < 0.0006 && Math.abs(la - lat) < 0.0006, `${value}: page ${lon}, ${lat}; file ${lo}, ${la}`);
  }
});

test("the peek's pill: the bar's two facts in short, and no arrow without a fresh bearing (§4.2, §4.3)", () => {
  const text = (runs) => runs.map((r) => r[0]).join(""), arrows = (runs) => runs.filter((r) => r[1] === "arrow").map((r) => r[0]);
  const fx = pulseAt(NOW), t = plain(P.tide(fx, NOW)), c = plain(P.current(fx, NOW));
  const both = plain(P.peek(t, c));
  assert.equal(text(both), "↑ Rising +6.0 ft · ↗ Flooding NE (45°) 1.2 kt predicted");
  assert.deepEqual(arrows(both), ["↑", "↗"], "both arrows take the accent");
  const tideOnly = plain(P.peek(t, null)), curOnly = plain(P.peek(null, c)), none = plain(P.peek(null, null));
  assert.equal(text(tideOnly), "↑ Rising +6.0 ft · Current unavailable");
  assert.equal(tideOnly.at(-1)[1], "off");
  assert.equal(text(curOnly), "Tide direction unavailable · ↗ Flooding NE (45°) 1.2 kt predicted");
  assert.equal(arrows(curOnly).length, 1);
  assert.equal(text(none), "Tide direction unavailable · Current unavailable");
  assert.deepEqual(arrows(none), [], "no arrow at all when nothing is known");
  const turn = pulseAt(NOW, { turn: 0 }); // the current is turning now
  const slack = plain(P.peek(plain(P.tide(turn, NOW)), plain(P.current(turn, NOW))));
  assert.equal(text(slack), "↑ Rising +6.0 ft · Current near zero · 0.0 kt predicted");
  assert.deepEqual(arrows(slack), ["↑"], "no bearing at zero current");
  assert.match(read("site/index.html"), /<g id="peekFlow" class="peek-flow" hidden><title><\/title><path vector-effect="non-scaling-stroke"/, "the arrow waits hidden, with a title for its station");
});

test("the pulse block carries the current station's position, and the station is on the chart", () => {
  assert.match(read("scripts/fetch_boot.py"), /"lat": st\.get\("lat"\), "lon": st\.get\("lon"\)/);
  const cur = JSON.parse(read("site/data/boot.json")).pulse.current;
  assert.ok(cur.lon < -122.25 && cur.lon > -122.80 && cur.lat > 47.25 && cur.lat < 48.20, `${cur.spot} at ${cur.lon}, ${cur.lat}`);
});
const HP = sb.SalishHomePlan;
test("the planner: preview links and explicit trips share public parameters (§4.3, §7.2)", () => {
  const q = HP.planQuery;
  assert.equal(q("", { mode: "boat", target: "crab", month: "jun", area: "kingston", skill: "seasoned" }), "?mode=boat&target=crab&month=jun&area=kingston&skill=seasoned");
  assert.equal(q("", { mode: "pier", target: "", skill: "weekend" }), "?mode=pier", "the default skill and an empty choice are left out");
  assert.equal(q("?utm=x&mode=old&skill=pro", { area: "edmonds" }), "?utm=x&area=edmonds", "other parameters stay; the plan keys a choice drops go");
  assert.equal(q("?mode=boat", {}), "", "nothing chosen, no query");
  assert.deepEqual(Object.keys(HP), ["planQuery", "tripQuery"], "both helpers only write public trip fields");
  const plan = { mode: "pier", month: "mar", date: "2027-03-14", skill: "weekend", lat: 47, lon: -122, wp: "private", notes: "private" };
  assert.equal(q("?wp=private&lat=47&lon=-122&notes=private", plan), "?mode=pier&month=mar");
  assert.equal(HP.tripQuery(plan), "?mode=pier&month=mar&activity=shore&date=2027-03-14");
  for (const date of ["2027-02-26", "2027-03-32", "yesterday", "2027-03-01&wp=private"])
    assert.equal(HP.tripQuery({ ...plan, date, mode: "clam-beach" }), "?mode=clam-beach&month=mar&activity=clam");
});

test("the bar names the station that measured the current, from 1001 px up (issue #136: never a silent mismatch)", () => {
  assert.match(read("site/home.js"), /function station\(\) \{[\s\S]*?text\(r, pulse\.current\.spot\);/, "the current's station, from the feed's own name");
  assert.match(read("site/home.css"), /@media \(max-width: 1000px\) \{\s*\.pulse-station \{ display: none; \}/, "under 1001 px it stays in the tooltip: no room in the bar");
});
test("the page: three chapter cards under the hero, each a text-free vignette across both themes (§4.3)", () => {
  const html = read("site/index.html"), css = read("site/home.css");
  assert.match(html, /<\/section>\s*<nav class="quick-access"[\s\S]*?<\/nav>\s*<div class="reading-head">[\s\S]*?<\/div>\s*<section class="chapters" aria-label="Field Book sections">[\s\S]*?<\/section>\s*<details class="manual">/);
  const sec = html.match(/<section class="chapters"[^>]*>([\s\S]*?)<\/section>/)[1];
  const cards = [...sec.matchAll(/<a class="chapter" href="([^"]+)" data-book-href="([^"]+)">([\s\S]*?)<\/a>/g)];
  assert.deepEqual(cards.map(m => m[3].match(/<h2>([^<]+)<\/h2>/)[1].replace("&amp;", "&")), ["Puget Sound Salt", "Rivers & runs", "Rigs & Knots"]);
  assert.ok(cards[2][3].includes('<p class="chapter-sub">Follow the line from rod to hook and learn what every part of a rig does.</p>'));
  for (const m of cards) assert.match(m[3], /<p class="chapter-sub">[^<]{30,}<\/p>/, "each chapter has a reading preview");
  // AO-029 §2.6: zero "Blackboard Rigs" jargon in angler-facing site files (and /book Ch 06 when present)
  for (const f of fs.readdirSync(path.join(ROOT, "site")).filter((n) => /\.(html|js|css)$/.test(n))) {
    assert.equal(/blackboard\s+rigs/i.test(read("site/" + f)), false, `no "Blackboard Rigs" in site/${f}`);
  }
  const bookDir = path.join(ROOT, "site", "book");
  if (fs.existsSync(bookDir)) {
    for (const f of fs.readdirSync(bookDir).filter((n) => n.endsWith(".html"))) {
      const txt = fs.readFileSync(path.join(bookDir, f), "utf8");
      assert.equal(/blackboard\s+rigs/i.test(txt), false, `no "Blackboard Rigs" in site/book/${f}`);
    }
  }
  // Cards now open the illustrated chapters. The reference manual remains reachable below.
  assert.deepEqual(cards.map((m) => m[1]), ["./read.html#ch-salt", "./read.html#ch-rivers", "./read.html#ch-rigs"]);
  assert.deepEqual(cards.map((m) => m[2]), cards.map((m) => m[1]), "data-book-href is the section the card opens");
  for (const m of cards) assert.ok(fs.existsSync(path.join(ROOT, "site", m[1].slice(2).split("#")[0])), m[1] + " is a page on disk");
  assert.ok(cards.every(m => !/chapter-no|Chapter \d/.test(m[0])), "AO-035 §1: the card names its chapter, no digits");
  // Artwork is a text-free preview. The catalog diagrams keep their own independent fact gate.
  const scenes = ["pier", "seam", "swivel"];
  for (const [i, m] of cards.entries()) {
    const img = [...m[3].matchAll(/<img class="field-preview" width="832" height="466" loading="lazy" decoding="async" alt="" src="([^"]+)">/g)];
    assert.equal(img.length, 1, "one small subject per card shared across themes");
    const file = img[0][1];
    assert.equal(file, "./assets/field/" + scenes[i] + ".webp");
    const bytes = fs.readFileSync(path.join(ROOT, "site", file.slice(2)));
    assert.equal(bytes.toString("ascii", 8, 12), "WEBP");
    assert.ok(bytes.length < 155000, "mobile transfer budget per illustration");
    assert.doesNotMatch(m[3], /assets\/plates\//, "no technical or pending plates on Home");
  }
  assert.match(css, /\.home \.chapter-art \{[^}]*aspect-ratio: 2\.25;/);
  assert.match(css, /@media \(max-width: 900px\) \{[^@]*?\.chapters \{ grid-template-columns: minmax\(0, 1fr\); \}/, "one column on a phone");
  assert.doesNotMatch(sec, /<svg/, "no code-drawn art: the plates are pictures");
});
test("the page: working directory links and the safety footer sell nothing (§4.3 #4)", () => {
  const html = read("site/index.html"), css = read("site/home.css");
  assert.match(html, /<\/details>\s*<section class="hold" aria-label="Book chapters and community">[\s\S]*<\/section>\s*<footer class="site-foot">/);
  const hold = html.match(/<section class="hold"[^>]*>([\s\S]*?)<\/section>/)[1];
  assert.match(hold, /<p class="hold-label"><b>Inside the guide<\/b> Meet local anglers, look up a charter or find a derby\.<\/p>/);
  const routes = [...hold.matchAll(/<a [^>]*href="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(routes, ["./community.html", "./book.html#ch-tackle", "./coming-soon.html", "./charters.html", "./derbies.html"]);
  for (const route of routes) {
    const [file, hash] = route.slice(2).split("#"), dest = read("site/" + file);
    if (hash) assert.ok(dest.includes('id="' + hash + '"'), route);
  }
  assert.doesNotMatch(hold, /<(input|form|button|img)\b|\$|€|£|\bSKU\b|Coming Soon|sign up/i, "no sign-up, pricing, placeholder text, or product pictures");
  const foot = html.match(/<footer class="site-foot">([\s\S]*?)<\/footer>/)[1];
  assert.match(foot, /<p class="foot-safety">Planning only · Not for navigation · Verify <a href="https:\/\/wdfw\.wa\.gov\/fishing\/regulations" target="_blank" rel="noopener noreferrer">WDFW rules ↗<\/a><\/p>/, "the safety line in the master design's form, with the live WDFW link");
  const links = [...foot.matchAll(/<a href="([^"]+)">([^<]+)<\/a>/g)].map((m) => m[2] + " " + m[1]);
  // Joe + Gemini-General, 11:15 AM PT (#144 comment 8074361919): Derbies and Privacy stay as quiet utility links; Local guides & charters and Sponsors leave Home's
  // footer (owner-approved). Both pages stay on disk, so no URL starts returning 404.
  assert.deepEqual(links, ["Sources by topic ./book.html#ch-topics", "Derbies ./derbies.html", "Privacy ./privacy.html"]);
  for (const p of ["derbies.html", "guides.html", "charters.html", "sponsors.html", "privacy.html"]) assert.ok(fs.existsSync(path.join(ROOT, "site", p)), p);
  assert.equal(JSON.parse(read("site/data/support.json")).paypal_url, "", "the Support link is hidden until Joe confirms the PayPal link (same ruling)");
  assert.match(css, /\.hold \{[^}]*background: var\(--green\);[^}]*border-radius: var\(--st-radius-panel\);[^}]*color: var\(--green-ink\);/);
  assert.match(css, /html\[data-theme="dark"\] \.hold \{ background: var\(--page\); border-color: var\(--rule\); color: var\(--ink\); \}/);
  assert.match(css, /\.home \.site-foot \{[^}]*align-items: center;[^}]*text-align: center;/, "the safety line is centred");
  assert.match(css, /\.home \.foot-safety \{[^}]*text-transform: uppercase;/);
  const home = read("site/index.html");
  assert.deepEqual(home.match(/<input[^>]*>/g), ['<input id="planDate" type="date" min="2000-01-01" max="2099-12-31">'], "only a local trip date input, no email field");
  assert.doesNotMatch(home, /\$[0-9]/, "no price anywhere on Home");
});

test("both halibut approaches use known town IDs and preserve a matching date without carrying stale inland settings", () => {
  const html = read("site/index.html");
  const ports = Array.from(html.matchAll(/<option value="([^"]+)" data-coast hidden disabled>([^<]+)<\/option>/g), m => [m[1], m[2]]);
  assert.deepEqual(ports, [["neah-bay", "Neah Bay"], ["westport", "Westport"]]);
  assert.match(html, /https:\/\/wdfw\.wa\.gov\/fishing\/regulations\/halibut" target="_blank" rel="noopener noreferrer">Check what’s open now/);
  for (const [area, name] of ports) {
    assert.ok(read("site/towns.js").includes('["' + name + '",'));
    const choice = {mode:"shore", target:"halibut", month:"may", area, activity:"rivers", water:"fresh", access:"shore", date:"2027-05-22"};
    const args = new URLSearchParams(HP.tripQuery(choice));
    assert.deepEqual(Object.fromEntries(args), {mode:"boat", target:"halibut", month:"may", area, activity:"boat", water:"salt", access:"boat", date:"2027-05-22"});
    assert.equal(new URLSearchParams(HP.tripQuery({...choice,month:"jun"})).has("date"), false);
    assert.equal(new URLSearchParams(HP.tripQuery({...choice,area:"edmonds"})).get("area"), "neah-bay");
  }
});
