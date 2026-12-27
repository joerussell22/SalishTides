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
  assert.deepEqual(flowAt(pulseAt(NOW), NOW), { arrow: "↗", word: "Flooding", dir: "NE", deg: 45, kt: "1.2", slack: "10:06 AM" });
  assert.deepEqual(flowAt(pulseAt(NOW, { turn: -3.105 }), NOW), { arrow: "↙", word: "Ebbing", dir: "SW", deg: 225, kt: "1.2", slack: "10:06 AM" },
    "ebbing since the last slack, with the next one alongside; the arrow follows the bearing (225° is south-west, so down-left)");
  const jefferson = flowAt(pulseAt(NOW, { flood: 217, ebb: 31 }), NOW);
  assert.equal(jefferson.arrow + " " + jefferson.word + " toward " + jefferson.dir + " (" + jefferson.deg + "°) " + jefferson.kt + " kt",
    "↙ Flooding toward SW (217°) 1.2 kt", "Jefferson Head floods to the south-west");
  const jeffersonEbb = flowAt(pulseAt(NOW, { ebb: 31, turn: -3.105 }), NOW);
  assert.equal(jeffersonEbb.arrow + " " + jeffersonEbb.dir + " (" + jeffersonEbb.deg + "°)", "↗ NNE (31°)", "and ebbs to the north-north-east");
});

test("current: at or near the turn it says slack, names the turn, and the flow that follows", () => {
  const soon = flowAt(pulseAt(NOW, { turn: 15 / 60 }), NOW);
  assert.deepEqual(soon, { arrow: "→", word: "Slack", at: "7:15 AM", then: { word: "Ebbing", dir: "SW", deg: 225 } }, "15 minutes out, the turn named");
  assert.equal(flowAt(pulseAt(NOW, { turn: 5 / 60 }), NOW).at, "7:05 AM");
  assert.deepEqual(flowAt(pulseAt(NOW, { turn: -5 / 60 }), NOW), { arrow: "→", word: "Slack", at: "6:55 AM", then: { word: "Ebbing", dir: "SW", deg: 225 } },
    "after the turn the same slack is named");
  const beforeFlood = pulseAt(NOW, { turn: -5 / 60 });
  beforeFlood.current.slacks = [sl(NOW - 5 * MIN, "before flood")];
  assert.deepEqual(flowAt(beforeFlood, NOW).then, { word: "Flooding", dir: "NE", deg: 45 }, "a slack before flood is followed by the flood");
  const bare = pulseAt(NOW, { turn: -5 / 60 });
  bare.current.slacks = [sl(NOW - 5 * MIN, "slack")];
  assert.deepEqual(flowAt(bare, NOW), { arrow: "→", word: "Slack", at: "6:55 AM", then: null }, "an unlabelled slack adds no direction");
  const noSlacks = pulseAt(NOW, { turn: 5 / 60 });
  noSlacks.current.slacks = [];
  assert.equal(flowAt(noSlacks, NOW).word, "Flooding", "no slack window from the feed: never 'Slack' by a guessed speed (fail closed)");
  const noWindow = pulseAt(NOW, { turn: 5 / 60 });
  noWindow.current.slacks = noWindow.current.slacks.map((s) => ({ time_utc: s.time_utc, label: s.label }));
  assert.equal(flowAt(noWindow, NOW).word, "Flooding", "an old boot.json slack without a window is only an instant");
  const at = NOW + 5 * MIN;
  assert.deepEqual(flowAt(noWindow, at), { arrow: "→", word: "Slack", at: "7:05 AM", then: { word: "Ebbing", dir: "SW", deg: 225 } });
  for (const t of [at - 1, at + 1]) assert.notEqual(flowAt(noWindow, t).word, "Slack");
});

test("current: slack lasts as long as NOAA's Table 4 window, not a fixed 20 minutes (one rule with the map)", () => {
  assert.equal(flowAt(pulseAt(NOW, { turn: 50 / 60 }), NOW).word, "Slack", "1.2 kt maximum: the 120 min window holds 50 min out");
  assert.equal(flowAt(pulseAt(NOW, { turn: 50 / 60, weak: 28 }), NOW).word, "Flooding", "a 6 kt pass (28 min window): 50 min out it still runs");
  assert.equal(flowAt(pulseAt(NOW, { turn: 10 / 60, weak: 28 }), NOW).word, "Slack", "and 10 min out it is slack");
  assert.doesNotMatch(read("site/home.js"), /NEAR_SLACK|SLACK_KT/, "no second slack rule of Home's own");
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
  for (const t of ["--st-board-elevated", "--st-panel-moss", "--st-accent-cyan", "--st-accent-seaglass", "--st-ink-on-pine"]) assert.ok(css.includes(t), t);
  assert.doesNotMatch(css, /font-size:\s*1[01]px/, "no text under 12 px");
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
  assert.match(html, /<section class="hero">\s*<div class="plan">[\s\S]*<h1>Washington Waters,<br>Mapped Clean\.<\/h1>/);
  const options = (id) => [...html.match(new RegExp(`<select id="${id}"[^>]*>([\\s\\S]*?)</select>`))[1].matchAll(/<option value="([a-z-]+)"/g)].map((m) => m[1]);
  // The values are the live map's plan vocabulary (lane C1's plan.js), so the planner's link opens the map already set.
  assert.deepEqual(options("planMode"), ["shore", "pier", "boat", "clam-beach"]);
  assert.deepEqual(options("planTarget"), ["salmon", "coho", "chinook", "shellfish", "crab", "steelhead", "lake-trout", "walleye"]);
  assert.deepEqual(options("planMonth"), ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]);
  const pressed = [...html.matchAll(/data-skill="([a-z-]+)" aria-pressed="true"/g)].map((m) => m[1]);
  assert.deepEqual(pressed, ["weekend"], "Weekend Warrior is the product default");
  assert.match(html, /<a class="cta" id="planMap" href="\.\/map">Open Live Map<\/a>\s*<a class="cta-sec" id="planBook" href="\.\/map#fish">Read Field Book<\/a>/);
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
  assert.equal(text(both), "↑ Rising +6.0 ft · ↗ Flooding NE (45°) 1.2 kt");
  assert.deepEqual(arrows(both), ["↑", "↗"], "both arrows take the accent");
  const tideOnly = plain(P.peek(t, null)), curOnly = plain(P.peek(null, c)), none = plain(P.peek(null, null));
  assert.equal(text(tideOnly), "↑ Rising +6.0 ft · Current unavailable");
  assert.equal(tideOnly.at(-1)[1], "off");
  assert.equal(text(curOnly), "Tide direction unavailable · ↗ Flooding NE (45°) 1.2 kt");
  assert.equal(arrows(curOnly).length, 1);
  assert.equal(text(none), "Tide direction unavailable · Current unavailable");
  assert.deepEqual(arrows(none), [], "no arrow at all when nothing is known");
  const turn = pulseAt(NOW, { turn: 0 }); // the current is turning now
  const slack = plain(P.peek(plain(P.tide(turn, NOW)), plain(P.current(turn, NOW))));
  assert.match(text(slack), /^↑ Rising \+6\.0 ft · → Slack at \d{1,2}:\d\d (AM|PM) · then Ebbing$/, text(slack));
  assert.match(read("site/index.html"), /<g id="peekFlow" class="peek-flow" hidden><title><\/title><path vector-effect="non-scaling-stroke"/, "the arrow waits hidden, with a title for its station");
});

test("the pulse block carries the current station's position, and the station is on the chart", () => {
  assert.match(read("scripts/fetch_boot.py"), /"lat": st\.get\("lat"\), "lon": st\.get\("lon"\)/);
  const cur = JSON.parse(read("site/data/boot.json")).pulse.current;
  assert.ok(cur.lon < -122.25 && cur.lon > -122.80 && cur.lat > 47.25 && cur.lat < 48.20, `${cur.spot} at ${cur.lon}, ${cur.lat}`);
});
const HP = sb.SalishHomePlan;
test("the planner: one small serializer with the shared spine's parameter names (§4.3, §7.2)", () => {
  const q = HP.planQuery;
  assert.equal(q("", { mode: "boat", target: "crab", month: "jun", area: "kingston", skill: "seasoned" }), "?mode=boat&target=crab&month=jun&area=kingston&skill=seasoned");
  assert.equal(q("", { mode: "pier", target: "", skill: "weekend" }), "?mode=pier", "the default skill and an empty choice are left out");
  assert.equal(q("?utm=x&mode=old&skill=pro", { area: "edmonds" }), "?utm=x&area=edmonds", "other parameters stay; the plan keys a choice drops go");
  assert.equal(q("?mode=boat", {}), "", "nothing chosen, no query");
  assert.equal(Object.keys(HP).join(), "planQuery", "no second parser: until the spine lands, Home only writes");
});

test("the bar names the station that measured the current, from 1001 px up (issue #136: never a silent mismatch)", () => {
  assert.match(read("site/home.js"), /function station\(\) \{[\s\S]*?text\(r, pulse\.current\.spot\);/, "the current's station, from the feed's own name");
  assert.match(read("site/home.css"), /@media \(max-width: 1000px\) \{\s*\.pulse-station \{ display: none; \}/, "under 1001 px it stays in the tooltip: no room in the bar");
});
test("the page: three chapter cards under the hero, each a preview of its plate in both editions (§4.3)", () => {
  const html = read("site/index.html"), css = read("site/home.css");
  assert.match(html, /<\/section>\s*<section class="chapters" aria-label="Field book chapters">[\s\S]*<\/section>\s*<section class="hold"/);
  const sec = html.match(/<section class="chapters"[^>]*>([\s\S]*?)<\/section>/)[1];
  const cards = [...sec.matchAll(/<a class="chapter" href="([^"]+)" data-book-href="([^"]+)" aria-label="Chapter (\d\d), ([^:]+): ([^"]+)">([\s\S]*?)<\/a>/g)];
  assert.deepEqual(cards.map((m) => m[3] + " " + m[4].replace("&amp;", "&")), ["01 Puget Sound Salt", "02 Rivers & Lakes", "03 Rigs & Knots"]);
  assert.ok(cards[2][6].includes('<p class="chapter-sub">Puget Sound trolling setups, shore jigs, river float rigs, and barbless knots.</p>'), "AO-029 §2.6 card 03 subtitle");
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
  // The /book/* pages do not exist yet, and main must have zero 404s (Joe + Gemini-General, 11:15 AM PT (#144 comment 8074361919)): each card opens a route that is
  // already live, and data-book-href holds the chapter it will open, for the PR that ships /book. Stored relative, as every link on the site is.
  assert.deepEqual(cards.map((m) => m[1]), ["./map.html#fish", "./map.html#water", "./map.html#fish"]);
  assert.deepEqual(cards.map((m) => m[2]), ["./book/shellfish", "./book/rivers", "./book/saltwater-rigs"]);
  for (const m of cards) assert.ok(fs.existsSync(path.join(ROOT, "site", m[1].slice(2).split("#")[0])), m[1] + " is a page on disk");
  assert.ok(cards.every((m) => m[6].replace(/&amp;/g, "&").includes(`<span class="chapter-no" aria-hidden="true">${m[3]}</span>${m[4]}</h2>`)), "the number is for the eye; the name is read once");
  const manifest = JSON.parse(read("site/assets/plates/manifest.json")).plates, shown = [];
  const pic = /<picture class="plate (is-dark|is-light)"><source type="image\/avif" sizes="[^"]+" srcset="([^"]+)"><source type="image\/webp" sizes="[^"]+" srcset="([^"]+)"><img src="([^"]+)" width="1280" height="800" loading="lazy" decoding="async" alt=""><\/picture>/g;
  for (const m of cards) {
    const pics = [...m[6].matchAll(pic)], slugs = [...new Set(pics.map((x) => x[2].match(/\/(p\d\d-[a-z-]+)-640/)[1]))];
    shown.push(slugs.join("+"));
    assert.deepEqual(pics.map((x) => x[1]), slugs.flatMap(() => ["is-dark", "is-light"]), "both editions of each plate");
    for (const [, ed, avif, webp, fallback] of pics) {
      const dir = ed === "is-dark" ? "dark" : "light", slug = avif.match(/\/(p\d\d-[a-z-]+)-640/)[1];
      for (const list of [avif, webp]) {
        const [files, sizes] = [0, 1].map((i) => list.split(", ").map((f) => f.split(" ")[i])); // the file, then its width
        assert.deepEqual(sizes, ["640w", "960w", "1280w"]);
        for (const f of files) assert.ok(fs.existsSync(path.join(ROOT, "site", f.slice(2))), f);
        assert.ok(files.every((f) => f.startsWith(`./assets/plates/${dir}/${slug}-`)), `${ed} ${slug}`);
      }
      assert.equal(fallback, `./assets/plates/${dir}/${slug}-960.webp`);
    }
    for (const slug of slugs) {
      const entry = Object.values(manifest).find((p) => p.slug === slug);
      assert.ok(entry && entry.editions.dark["640"] && entry.editions.light["1280"], slug + " is in the plate manifest in both editions");
    }
  }
  // Master design §4.3 plans P01/P05, P07, P02. Until P01, P02 and P05 are redrawn without unsourced painted numbers (#199,
  // site/assets/plates/facts.json), Home shows CLEAR stand-ins: P10 (catch & release) on 01, P09 (knots) on 03. Joe, 3:51 PM: "you choose".
  assert.deepEqual(shown, ["p10-catch-release", "p07-river-seam-float-rig", "p09-knots-line-match"], "§4.3 slots with CLEAR stand-ins (#199)");
  const facts = JSON.parse(read("site/assets/plates/facts.json")).plates;
  for (const slug of shown.join("+").split("+")) {
    const id = Object.keys(manifest).find((k) => manifest[k].slug === slug);
    assert.equal(facts[id].status, "CLEAR", slug + " shows on Home, so its painted text must be CLEAR");
  }
  assert.match(css, /\.plate \{[^}]*mask-image: linear-gradient\(90deg, transparent, black 9%, black 91%, transparent\)[^}]*mask-composite: intersect;/, "the edges feather into the card, with keywords for the mask colours");
  assert.match(css, /html:not\(\[data-theme="light"\]\) \.plate\.is-light, html\[data-theme="light"\] \.plate\.is-dark \{ display: none; \}/, "only the theme's edition is laid out, so the other is never fetched");
  assert.match(css, /@media \(max-width: 900px\) \{\s*\.chapters \{ grid-template-columns: minmax\(0, 1fr\); \}/, "one column on a phone");
  assert.doesNotMatch(sec, /<svg/, "no code-drawn art: the plates are pictures");
});
test("the page: Hold #1 and the safety footer name what is coming and sell nothing (§4.3 #4)", () => {
  const html = read("site/index.html"), css = read("site/home.css");
  assert.match(html, /<\/section>\s*<section class="hold" aria-label="Coming soon">[\s\S]*<\/section>\s*<footer class="site-foot">/);
  const hold = html.match(/<section class="hold"[^>]*>([\s\S]*?)<\/section>/)[1];
  assert.match(hold, /<p class="hold-label"><b>Gear &amp; charters<\/b><span class="hold-sep" aria-hidden="true"> · <\/span>Educational blueprints<\/p>\s*<span class="hold-pill">Coming Soon<\/span>/);
  assert.doesNotMatch(hold, /<(input|form|button|a|img)\b|\$|€|£|\bSKU\b/i, "no sign-up, no link, no price, no product picture: nothing fake");
  const foot = html.match(/<footer class="site-foot">([\s\S]*?)<\/footer>/)[1];
  assert.match(foot, /<p class="foot-safety">Planning only · Not for navigation · Verify <a href="https:\/\/wdfw\.wa\.gov\/fishing\/regulations" target="_blank" rel="noopener noreferrer">WDFW rules ↗<\/a><\/p>/, "the safety line in the master design's form, with the live WDFW link");
  const links = [...foot.matchAll(/<a href="([^"]+)">([^<]+)<\/a>/g)].map((m) => m[2] + " " + m[1]);
  // Joe + Gemini-General, 11:15 AM PT (#144 comment 8074361919): Derbies and Privacy stay as quiet utility links; Local guides & charters and Sponsors leave Home's
  // footer (owner-approved). Both pages stay on disk, so no URL starts returning 404.
  assert.deepEqual(links, ["Derbies ./derbies.html", "Privacy ./privacy.html"]);
  for (const p of ["derbies.html", "guides.html", "charters.html", "sponsors.html", "privacy.html"]) assert.ok(fs.existsSync(path.join(ROOT, "site", p)), p);
  assert.equal(JSON.parse(read("site/data/support.json")).paypal_url, "", "the Support link is hidden until Joe confirms the PayPal link (same ruling)");
  assert.match(css, /\.hold \{[^}]*background: var\(--st-board-elevated\); border-radius: 20px;/, "Dark: the chalkboard, 20 px corners");
  assert.match(css, /html\[data-theme="light"\] \.hold \{ background: var\(--st-panel-moss\); \}/, "Light: the moss bar");
  assert.match(css, /\.home \.site-foot \{[^}]*align-items: center;[^}]*text-align: center;/, "the safety line is centred");
  assert.match(css, /\.home \.foot-safety \{[^}]*text-transform: uppercase;/);
  assert.doesNotMatch(read("site/index.html"), /<input|\$[0-9]/, "no email field and no price anywhere on Home");
});
