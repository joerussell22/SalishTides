// Guard (NAV-AUDIT #213, Joe: "wrong or odd info" in the Fish guide): the troll-speed chip printed "Troll 0.0–1.7 kt"
// for motor mooching (the source says "under 2 mph") and "Troll 0.7–0.7 kt" for a one-speed sockeye troll.
// Run: node --test scripts/test_nav_troll_speed.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = fs.readFileSync(path.join(ROOT, "site", "species.js"), "utf8");
const grab = (name) => { const m = src.match(new RegExp(`function ${name}\\([^)]*\\) \\{[\\s\\S]*?\\n  \\}`)); assert.ok(m, `species.js defines ${name}`); return m[0]; };
const speedText = new Function(`${grab("isNum")}\n${grab("speedText")}\nreturn speedText;`)();

test("speed chip wording: a range, an 'under' ceiling, one speed, or nothing", () => {
  assert.equal(speedText([1.7, 2.2]), "Troll 1.7–2.2 kt");
  assert.equal(speedText([0, 1.7]), "Troll under 1.7 kt");
  assert.equal(speedText([0.7, 0.7]), "Troll about 0.7 kt");
  assert.equal(speedText([4, 5]), "Troll 4.0–5.0 kt");
  for (const bad of [null, undefined, [], [1], [2, 1], [0, 0], ["a", 2], [NaN, 2]]) assert.equal(speedText(bad), "", `no chip for ${JSON.stringify(bad)}`);
});

test("the Fish guide renders every shipped troll speed through speedText, never 0.0 or a same-number range", () => {
  assert.match(src, /speedText\(ts\) \? '<div><span class="sp-speed">'/, "the How cards use speedText");
  assert.equal(/"Troll " \+ Number\(ts\[0\]\)/.test(src), false, "the old raw min–max join is gone");
  const data = JSON.parse(fs.readFileSync(path.join(ROOT, "site", "data", "species.json"), "utf8"));
  let n = 0;
  for (const [id, sp] of Object.entries(data.species)) for (const m of sp.methods || []) {
    if (!m.troll_speed_kt) continue;
    const t = speedText(m.troll_speed_kt); n++;
    assert.ok(t, `${id} / ${m.name}: a chip`);
    assert.equal(/\b0\.0\b/.test(t), false, `${id} / ${m.name}: no "0.0" speed (${t})`);
    assert.equal(/(\d+\.\d)–\1 kt/.test(t), false, `${id} / ${m.name}: no X–X range (${t})`);
  }
  assert.ok(n >= 8, "the shipped data has troll speeds to check");
});
