// #220 v2 guard (GEMINI-GENERAL AO-034 §0): /map has ONE control strip under the 48 px top bar, wind shows once,
// and the activity/view gating rules exist. Zero dependencies. Run: node --test scripts/test_map_one_bar.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITE = path.join(ROOT, "site");
const read = (f) => fs.readFileSync(path.join(SITE, f), "utf8");
const require = createRequire(import.meta.url);
const M = require(path.join(SITE, "map-modes.js"));
const html = read("map.html"), js = read("map-modes.js"), css = read("map-modes.css");

test("no separate #wxStrip row in map.html: the strip builds the one wind pill inside itself", () => {
  assert.ok(!/id="wxStrip"/.test(html), "map.html must not carry its own #wxStrip row");
  // map-modes.js makes the #wxStrip button inside the strip's .stm-wx slot, before weather.js fills it.
  assert.match(js, /ws\.id = "wxStrip"/);
  assert.match(js, /slot\.className = "stm-wx"; slot\.appendChild\(ws\); bar\.appendChild\(slot\)/);
  // weather.js reuses an existing #wxStrip (it only creates one when there is none).
  assert.match(read("weather.js"), /var existing = document\.getElementById\("wxStrip"\);/);
  // The pill sits in the strip, not floating as its own row.
  assert.match(css, /html body #stModes \.wxstrip\{position:relative;top:auto;/);
});

test("the wind readout appears once: exactly one wind element is creatable, and the slack line's copy is hidden", () => {
  const ids = (src) => (src.match(/id="wxStrip"|\.id = "wxStrip"/g) || []).length;
  const all = fs.readdirSync(SITE).filter((f) => /\.(js|html)$/.test(f) && f !== "sw.js" && !f.startsWith("vendor"));
  const n = all.reduce((s, f) => s + ids(read(f)), 0);
  // map-modes.js (the strip) and weather.js's fallback for a page without the strip; map.html has none.
  assert.equal(ids(html), 0);
  assert.equal(n, 2, "one #wxStrip in map-modes.js and weather.js's guarded fallback, nowhere else");
  assert.match(css, /#verdictWind\{display:none\}/, "the bottom slack line's wind copy is hidden on /map");
  // The forecast's NWS time travels with that hidden wind copy, so no orphan wind age is left on the slack line.
  assert.match(read("verdict.js"), /if \(age\.length > nAge\) o\.wind \+= /);
});

test("one strip: 44 px tall, docked right under the 48 px top bar, full width; holds activity, view, ?, wind", () => {
  assert.match(css, /\.stm-bar\{position:fixed;z-index:4;top:calc\(var\(--safe-t,0px\) \+ 48px\);left:0;right:0;height:44px;/);
  assert.match(css, /min-height:44px/); assert.match(css, /min-width:44px/);
  assert.ok(!/font-size:(?:[0-9]|1[01])(?:\.\d+)?px/.test(css), "no text under 12 px");
  for (const k of ["stm-acts", "stm-views", "stm-sel", "stm-help", "stm-wx"]) assert.ok(js.includes(k), k);
  // The old stacking logic (bar on its own row, chrome pushed down) is gone.
  assert.ok(!js.includes("st-modes-stack") && !css.includes("st-modes-stack"));
  // Dropdown keeps the same five choices as the pills.
  assert.match(js, /ACTIVITIES\.forEach\(function \(it\) \{ var o = document\.createElement\("option"\)/);
  // Both themes keep their tokens.
  assert.match(css, /--st-board-elevated,#0F1622/); assert.match(css, /--st-panel-moss,#3A4C46/);
});

test("'New here? 6 things' moved into the ? button (same tour, nothing deleted)", () => {
  assert.match(js, /aria-label", "Help: New here\? 6 things"/);
  assert.match(js, /window\.SalishWelcome\.open\(\)/);
  assert.match(read("discover.js"), /window\.SalishWelcome = \{ open: openWelcome/);
  assert.match(read("discover.js"), /b\.textContent = "New here\? 6 things ▸";/, "the tour and its pill code stay in discover.js");
  assert.match(css, /html body \.welcome-pill\{display:none\}/);
});

test("gating: species chips only in Species & Seasons and never for Crab/Clam; Rivers & Lakes hides saltwater", () => {
  assert.match(css, /html\[data-st-view="live"\] #sheet \.spm,html\[data-st-activity="crab"\] #sheet \.spm,html\[data-st-activity="clam"\] #sheet \.spm\{display:none\}/);
  assert.match(css, /html\[data-st-activity="rivers"\] #verdict,html\[data-st-activity="rivers"\] #sheet \.st-salt\{display:none\}/);
  // The saltwater rows carry the gate class: tide row, MLLW tide curve, next slack, tide answer.
  for (const re of [/class="row st-salt"><span class="k" id="tideLab">/, /id="tideChart" class="tidechart st-salt"/,
    /class="row st-salt"><span class="k">Next slack/, /class="answer-first st-salt" id="tideAnswer"/]) assert.match(html, re);
  // Marine Area lines and current arrows go off for Rivers & Lakes through the activity's layer table.
  assert.equal(M.LAYERS.rivers.maLayer, false); assert.equal(M.LAYERS.rivers.currents, false);
  // The page states the gates read are written by the strip.
  assert.match(js, /setAttribute\("data-st-activity", state\.activity\)/);
  assert.match(js, /setAttribute\("data-st-view", state\.view\)/);
});
