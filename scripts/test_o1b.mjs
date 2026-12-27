// O-1b (AO-035 ATLAS-01 / LEASH-035): map polish on #220 v2. Static and sandbox checks, zero dependencies.
// Run: node --test scripts/test_o1b.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITE = path.join(ROOT, "site");
const read = (f) => fs.readFileSync(path.join(SITE, f), "utf8");
const M = createRequire(import.meta.url)(path.join(SITE, "map-modes.js"));
const app = read("app.js"), css = read("map-modes.css"), runs = read("runs.js"), verdict = read("verdict.js");

test("1. one theme control: the on-map moon/sun button is never added; the header switch stays", () => {
  assert.doesNotMatch(app, /map\.addControl\(new ThemeControl\(\)/, "no second theme toggle on the map canvas");
  assert.match(read("nav.js"), /stnav-theme/, "the 48 px header theme switch is still built");
  assert.ok(!/id="themeBtn"/.test(read("map.html")));
});

test("2. Live | Seasons: desktop labels, both short words on phones, distinct ?view= links", () => {
  assert.deepEqual(M.VIEWS.map((v) => v.glyph + " " + v.label), ["● Live Now", "◈ Explore Runs"]);
  assert.deepEqual(M.VIEWS.map((v) => v.short), ["Live", "Seasons"]);
  const phone = css.match(/@media \(max-width:640px\)\{\s*\.stm-bar[\s\S]*?\n\}/)[0];
  assert.match(phone, /\.stm-views \.stm-s\{display:inline\}/, "both halves show their word, chosen or not");
  assert.doesNotMatch(css, /\.stm-s\{display:none\}\s*\}/, "no width hides the word again");
  assert.doesNotMatch(css, /aria-checked="false"\]\{padding:0\}/, "the inactive half is never a bare glyph");
  assert.equal(M.writeSearch("", { activity: "shore", view: "live" }), "?activity=shore&view=live");
  assert.equal(M.writeSearch("", { activity: "shore", view: "seasons" }), "?activity=shore&view=seasons");
  assert.equal(M.readState("?view=seasons").view, "seasons");
  const js = read("map-modes.js");
  assert.match(js, /history\.pushState\(/); assert.match(js, /addEventListener\("popstate"/);
});

test("3a. phone Seasons sheet is capped at 52vh", () => {
  assert.match(css, /@media \(max-width:899px\) and \(min-height:501px\)\{html body #runs\.rc\{top:auto;bottom:0;height:52vh;max-height:52vh;/);
});

test("3b. Seasons hides routine slack/wind and launches until a place is picked; warnings still show", () => {
  assert.match(css, /html\[data-st-view="seasons"\]:not\(\[data-st-picked\]\) #verdict,/);
  assert.match(css, /:not\(\[data-st-picked\]\) #stModes \.wxstrip:not\(\.alert\):not\(\.alert-amber\):not\(\.alert-red\):not\(\.liefi\)\{display:none\}/);
  assert.match(app, /function seasonsDeclutter\(\)/);
  assert.match(app, /de\.toggleAttribute\("data-st-picked", picked\)/);
  assert.match(app, /"pl-launch" \+ k/, "map-only visibility on the launch layers");
  assert.doesNotMatch(app.slice(app.indexOf("function seasonsDeclutter"), app.indexOf("map.on(\"idle\", seasonsDeclutter)")), /\.checked\s*=/,
    "the angler's Layers switch is read, never flipped");
});

test("3c. area×month honesty: a month chip names its area only for a one-area run, else 'Regional pattern only'", () => {
  const box = { window: {}, document: { getElementById: () => null, addEventListener() {}, querySelector: () => null }, console };
  // maTag/maLabel are pure helpers inside runs.js: lift them into a sandbox from the source text.
  const src = runs.slice(runs.indexOf("  function esc("), runs.indexOf("\n", runs.indexOf("  function esc("))) +
    runs.slice(runs.indexOf("  function maLabel("), runs.indexOf("  function pinkSourceUrl()"));
  vm.runInNewContext(src + "\nthis.maTag = maTag;", box);
  const data = JSON.parse(read("data/runs.json"));
  for (const r of data.runs) {
    const html = box.maTag(r), mas = new Set((r.units || []).map((u) => (String(u).match(/^ma:([\d-]+)/) || [])[1]).filter(Boolean));
    assert.equal(/Regional pattern only/.test(html), mas.size > 1, r.id);
  }
  assert.match(runs, /\+ maTag\(r\) \+ "<\/button>";/, "Running now chips use it");
  assert.match(runs, /'<span class="rc-when">' \+ esc\(when\) \+ "<\/span>" \+ maTag\(r\)/, "Next chips use it");
});

test("4. 1440 boot: Layers starts collapsed (no auto-open at load)", () => {
  const load = app.slice(app.indexOf('window.addEventListener("load", function () {\n    restoreLayerToggles();'));
  const body = load.slice(0, load.indexOf("});"));
  assert.doesNotMatch(body, /setLayersOpen\(true/);
  assert.match(read("map.html"), /<aside id="layers" class="panel" hidden/);
  assert.match(read("map.html"), /id="layersCount" class="ly-dot"/, "the existing button keeps its count badge");
});

test("5. honest salt fallback: a failed request says unavailable; place wording only after a successful load", () => {
  assert.doesNotMatch(verdict, /"Slack unavailable"/);
  assert.match(verdict, /else if \(s === "failed"\) sk = o\.when = "Tide & current predictions unavailable";/);
  assert.match(verdict, /else if \(!s\) sk = o\.when = i\.picked \? "No nearby current prediction" : "Select a place for tide & current";/);
  assert.match(verdict, /picked: !!\(card && !card\.hidden\)/);
  // Recovery: read() checks for loaded predictions before the failed flag, so a later successful load (the
  // salish:online retry) wins even though SalishPredictionsFailed stays true; verdict repaints on salish:predictions.
  assert.match(verdict, /if \(!pred\) i\.slack = window\.SalishPredictionsFailed \? "failed" : "loading";/);
  assert.match(verdict, /\["salish:predictions", "salish:predictions-failed",/);
});

test("5b. recovery: failed -> successful load runs read()+build() in a sandbox and the line shows the real slack", () => {
  const events = {}, els = {};
  const el = () => ({ hidden: false, innerHTML: "", classList: { toggle() {} }, setAttribute() {}, getBoundingClientRect: () => ({ top: 0, bottom: 0, height: 0 }) });
  ["verdict", "verdictWhen", "verdictDir", "verdictStation", "verdictWind", "verdictAge"].forEach((k) => (els[k] = el()));
  els.verdict.parentNode = { parentNode: { querySelector: () => null } }; els.verdict.firstElementChild = null;
  const now = Date.parse("2026-12-26T18:00:00Z");
  const win = { SalishTime: null, innerWidth: 390, innerHeight: 800, addEventListener: (n, f) => ((events[n] = events[n] || []).push(f)) };
  const doc = { getElementById: (id) => els[id] || null, addEventListener() {}, contains: () => true, createElement: el };
  const box = { window: win, document: doc, Date, Math, isFinite, JSON, String, Object, Array, setInterval: undefined };
  win.window = win; box.MutationObserver = undefined;
  vm.runInNewContext(read("verdict.js"), Object.assign(box, win));
  win.SalishPredictionsFailed = true; win.SalishVerdict.paint();
  assert.equal(els.verdictWhen.innerHTML, "Tide & current predictions unavailable", "failed request");
  win.SalishHome = { id: "S1", name: "Edmonds" };
  win.SalishPredictions = { generated_utc: new Date(now).toISOString(), currents: { S1: { events: [{ type: "slack", time_utc: new Date(now + 3600e3).toISOString(), label: "before ebb" }] } } };
  win.SalishCurrentState = () => ({ phase: "ebb" });
  win.SalishVerdict.paint();
  assert.match(els.verdictWhen.innerHTML, /^Next slack /, "after a successful load the real slack replaces the unavailable line");
});

test("fences: sw.js carries no O-1b change", () => {
  assert.ok(!read("sw.js").includes("O-1b"));
});
