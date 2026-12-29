// Zero-dependency unit tests for the Today's verdict line (Run 3 lane R1-B). Run: node --test scripts/test_verdict.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8").replace(/\r\n/g, "\n");
const noop = () => {};
// The line's pure parts run with the real time machine and no DOM.
// Use a fixed Pacific day so the 25-hour age check is independent of DST and midnight.
class FixedDate extends Date {
  static now() { return Date.parse("2026-12-29T19:00:00Z"); }
  constructor(...args) { super(...(args.length ? args : [FixedDate.now()])); }
}
const sb = { document: { getElementById: () => null, addEventListener: noop }, console, Date: FixedDate };
sb.window = sb; sb.window.addEventListener = noop;
vm.runInNewContext(read("site/time.js"), sb);
vm.runInNewContext(read("site/slack.js"), sb, { filename: "site/slack.js" });
vm.runInNewContext(read("site/verdict.js"), sb, { filename: "site/verdict.js" });
const V = sb.SalishVerdict, T = sb.SalishTime, HOUR = 3600000;
const p = T.pt(FixedDate.now()), at = (h, mi) => T.fromPT(p.y, p.m, p.d, h, mi);
// Each slack carries the weak-current window the feed writes (scripts/slack_window.py, NOAA Table 4): 120 min is the 1.0 kt row.
const slack = (h, mi, label, weak = 120) => ({ type: "slack", time_utc: new Date(at(h, mi)).toISOString(), label, weak_min: weak,
  win_start_utc: new Date(at(h, mi) - weak / 2 * 60000).toISOString(), win_end_utc: new Date(at(h, mi) + weak / 2 * 60000).toISOString() });
const base = { now: at(9, 0), live: true, home: { id: "PUG1509", name: "Jefferson Head" }, link: true, slack: { ev: slack(14, 38, "before ebb") },
  windState: "ready", windText: "S 10–15 kt", windDegraded: false, windAsOf: "", windUpdated: at(10, 26), predAt: at(8, 46), predStale: false };
const build = (o) => V.build(Object.assign({}, base, o));
const text = (o) => build(o).text;
const atJ = " at Jefferson Head", wind = " · NWS daily wind forecast S 10–15 kt", ages = " · NOAA 8:46 AM · NWS 10:26 AM";
const next = "Slack fishing window 2:08–3:08 PM · Next slack 2:38 PM predicted";
const weak = " · Estimated weak current 1:38–3:38 PM";

test("the verdict reports the fishing window, predicted instant, station, flow and separate weak-current interval", () => {
  assert.equal(text({}), `${next}, before ebb${weak}${atJ}${wind}${ages}`);
  assert.equal(text({ slack: { ev: slack(20, 5, "before flood") } }),
    `Slack fishing window 7:35–8:35 PM · Next slack 8:05 PM predicted, before flood · Estimated weak current 7:05–9:05 PM${atJ}${wind}${ages}`);
  assert.equal(text({ slack: { ev: slack(14, 38, "slack") } }), `${next}${weak}${atJ}${wind}${ages}`, "an unlabelled slack adds no direction");
  const o = build({});
  assert.ok(o.when.startsWith(next + '<button type="button" class="gl" data-term="slack" aria-expanded="false"'));
  assert.equal(o.dir, 'before ebb<button type="button" class="gl" data-term="ebb" aria-expanded="false" aria-label="What does ebb mean?">?</button>' + weak);
  assert.equal(o.station, '<button type="button" class="tap-link v-link" data-tap-station="PUG1509" aria-label="Open Jefferson Head station card"><span class="v-name">Jefferson Head</span></button>');
});
test("only the fishing interval determines the active or next event, including unsorted predictions", () => {
  assert.equal(text({ now: at(14, 10) }), `Slack fishing window 2:08–3:08 PM · now · Next slack 2:38 PM predicted, before ebb${weak}${atJ}${wind}${ages}`);
  assert.equal(text({ now: at(14, 50) }), `Slack fishing window 2:08–3:08 PM · now · Predicted slack 2:38 PM, before ebb${weak}${atJ}${wind}${ages}`);
  const events = [{type: "ebb", time_utc: new Date(at(13, 0)).toISOString()}, slack(20, 5, "before flood"), slack(14, 38, "before ebb")];
  for (const view of [at(13, 0), at(14, 8), at(14, 50), at(15, 8)]) assert.equal(V.slackEvent({events}, view).label, "before ebb");
  assert.equal(V.slackEvent({events}, at(15, 8) + 1).label, "before flood");
  assert.equal(V.slackEvent({events}, at(16, 5)).label, "before flood");
});
test("a planned time never implies a live observation", () => {
  for (const minute of [10, 50]) {
    const o = build({ now: at(14, minute), live: false });
    for (const line of [o.when, o.text]) {
      assert.match(line, /^Slack fishing window 2:08–3:08 PM · /);
      assert.doesNotMatch(line, /· now|Slack now/i);
    }
    assert.ok(o.text.includes("At 2:" + minute + " PM"));
  }
});
test("the fishing interval stays fixed in the Narrows and where no weak-current estimate is supplied", () => {
  const narrows = slack(14, 38, "before ebb", 28);
  assert.equal(text({slack: {ev: narrows}}), `${next}, before ebb · Estimated weak current 2:24–2:52 PM${atJ}${wind}${ages}`);
  for (const now of [at(14, 10), at(14, 30)]) {
    assert.match(text({slack: {ev: narrows}, now}), /^Slack fishing window 2:08–3:08 PM · now · Next slack 2:38 PM predicted, before ebb · Estimated weak current 2:24–2:52 PM/);
  }
  const bare = {type: "slack", time_utc: new Date(at(14, 38)).toISOString(), label: "before ebb"};
  assert.equal(text({slack: {ev: bare}, now: at(14, 38)}), `Slack fishing window 2:08–3:08 PM · now · Predicted slack 2:38 PM, before ebb${atJ}${wind}${ages}`);
  assert.equal(V.slackEvent({events: [narrows]}, at(14, 10)).label, "before ebb");
  assert.doesNotMatch(read("site/verdict.js"), /\\u00b11 h|±1 h/);
});
test("planned marine and freshwater wind use the viewed day's forecast without implying a live observation", () => {
  for (const slack of [base.slack, "freshwater"]) {
    const o = build({live: false, slack});
    assert.equal(o.wind, "NWS daily wind forecast S 10–15 kt · NWS 10:26 AM");
    assert.ok(o.text.includes(wind));
    assert.ok(o.age.startsWith("At 9:00 AM"));
    assert.doesNotMatch(o.text + o.age, /observation|observed|live wind/i);
    const missing = build({live: false, slack, windText: ""});
    assert.match(missing.text, /Wind unavailable/);
    assert.doesNotMatch(missing.text, /forecast|observation|NWS/);
  }
});
test("a missing or stale input is named, never guessed", () => {
  assert.equal(text({ slack: "loading", predAt: NaN }), `Loading next slack${atJ}${wind} · NWS 10:26 AM`);
  assert.equal(build({ slack: "loading" }).when, '<span class="st-skel st-skel-v" aria-hidden="true"></span><span class="vh">Loading next slack</span>');
  assert.equal(text({ slack: "failed", link: false }), `Slack unavailable${atJ}${wind}${ages}`);
  assert.match(build({ slack: "failed", link: false }).station, /^<span class="v-link">/, "no predictions loaded, so the station is plain text");
  assert.equal(text({ slack: null, home: null }), `No current station in view${wind}${ages}`);
  assert.equal(text({ slack: { ev: null } }), `No slack in loaded predictions${atJ}${wind}${ages}`);
  assert.equal(text({ windState: "loading" }), `${next}, before ebb${weak}${atJ} · Wind loading · NOAA 8:46 AM · NWS 10:26 AM`);
  assert.equal(text({ windText: "" }), `${next}, before ebb${weak}${atJ} · Wind unavailable · NOAA 8:46 AM`);
  assert.equal(text({ windText: "S 10–15 kt (saved 2:05 PM)", windDegraded: true, windAsOf: "2:05 PM" }), `${next}, before ebb${weak}${atJ}${wind} (saved 2:05 PM) · NOAA 8:46 AM`, "saved wind carries its own age");
  assert.equal(text({ live: false, predAt: at(9, 0) - 25 * HOUR, predStale: true }), `${next}, before ebb${weak}${atJ}${wind} · At 9:00 AM · NOAA Mon 8:00 AM · stale · NWS 10:26 AM`);
  assert.equal(build({ home: { id: 'a"b', name: "<b>&" } }).station, '<button type="button" class="tap-link v-link" data-tap-station="a&quot;b" aria-label="Open &lt;b&gt;&amp; station card"><span class="v-name">&lt;b&gt;&amp;</span></button>');
});
test("the window reads 1:38–3:38 PM, 10:52 PM–12:52 AM across midnight, and carries the day when it is not the viewed day", () => {
  const around = (ms) => V.span(ms - HOUR, ms + HOUR, at(9, 0));
  assert.equal(around(at(14, 38)), "1:38–3:38 PM");
  assert.equal(around(at(13, 38)), "12:38–2:38 PM", "a two-digit hour on one end only");
  assert.equal(around(at(23, 52)), "10:52 PM–12:52 AM");
  assert.equal(V.span(T.fromPT(2026, 12, 17, 14, 38) - HOUR, T.fromPT(2026, 12, 17, 14, 38) + HOUR, T.fromPT(2026, 12, 16, 9, 0)), "Thu 1:38–3:38 PM");
});
test("the map page wires the line in: markup in reading order, first add-on, hooks, styles and the §25.11 lingo", () => {
  const html = read("site/map.html");
  assert.match(html, /id="hotToggle"[\s\S]*?<div class="verdict" id="verdict" role="group" aria-label="Today's line is loading">\s*<div class="v-when" id="verdictWhen"><span class="st-skel st-skel-v" aria-hidden="true"><\/span><span class="vh">Loading next slack<\/span><\/div>\s*<div class="v-station" id="verdictStation" hidden><\/div>\s*<div class="v-dir" id="verdictDir" hidden><\/div>\s*<div class="v-wind" id="verdictWind">Wind loading<\/div>\s*<div class="v-age" id="verdictAge" hidden><\/div>/);
  assert.ok(html.includes('<script src="./loader.js"></script>'), "index.html loads external loader.js");
  assert.match(read("site/loader.js"), /var list = \[\s*"\.\/verdict\.js",/, "verdict.js is the first add-on");
  assert.match(read("site/app.js"), /window\.SalishPredictionsFailed = true; try \{ window\.dispatchEvent\(new Event\("salish:predictions-failed"\)\)/);
  assert.match(read("site/app.js"), /function measurePeek\(\)/);
  assert.match(read("site/weather.js"), /updated: d\.grid && d\.grid\.updateTime/);
  const css = read("site/app.css");
  for (const rule of [".verdict{display:flex;flex-wrap:wrap", ".v-first::before{visibility:hidden}", ".v-tall .gl{height:44px}", ".gl-pop{position:fixed", ".sheet-head.v-hint .verdict>:not(.v-when):not(.v-station){display:none}", "@media (max-width:899px) and (max-height:754px)", ".sheet.desk-collapsed .verdict{"]) assert.ok(css.includes(rule), `app.css has ${rule}`);
  const design = read("DESIGN.md").toLowerCase();
  assert.ok(design.includes("**today's verdict (joe, dec 24 2026):**"));
  for (const term of Object.keys(V.TERM)) assert.ok(design.includes(`**${term}**`), `DESIGN.md §25.11 lists ${term}`);
});
test("the peek fits the header and its hint within the map budget on a phone", () => {
  const source = read("site/app.js").match(/  function measurePeek\(\) \{[\s\S]*?\n  \}/);
  assert.ok(source, "actual sheet measurement is present");
  function measure(width, height, header, extra = 0) {
    let px, synced = 0;
    const hint = { hidden: !extra, classList: { contains: k => k === "de" }, getBoundingClientRect: () => ({bottom: 100 + header + extra}) };
    const head = { nextElementSibling: hint, getBoundingClientRect: () => ({bottom: 100 + header}) };
    const ctx = {
      sheet: { querySelector: s => s === ".sheet-head" ? head : null, getBoundingClientRect: () => ({top: 100}), scrollTop: 0 },
      phone: () => width < 900, window: { innerHeight: height, innerWidth: width },
      matchMedia: q => ({matches: width <= Number(q.match(/max-width:\s*(\d+)/)[1]) && height >= Number(q.match(/min-height:\s*(\d+)/)[1])}),
      document: { documentElement: { style: { setProperty(name, value) { if (name === "--sheet-peek") px = value; } } } },
      syncPhonePeek() { synced++; }
    };
    vm.runInNewContext(source[0] + "\nmeasurePeek();", ctx);
    assert.equal(synced, width < 900 ? 1 : 0);
    return px;
  }
  assert.equal(measure(600, 844, 142), "146px");
  assert.equal(measure(600, 844, 142, 24), "170px", "visible hint grows the header");
  assert.equal(measure(600, 844, 400), "241px", "60% map budget after reserving 96px");
  assert.equal(measure(390, 844, 142), "112px", "compact portrait");
  assert.equal(measure(740, 340, 142), "102px", "short landscape");
  assert.equal(measure(1440, 900, 142), undefined);
});
