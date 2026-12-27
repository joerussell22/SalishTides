// Guard (ZCODE-SCRUB-R2-A, tracking issue #203): a rain chance NWS did not give an hour is unknown, not zero. Before
// this, gridHours wrote a missing value as 0 ("pop[t] || 0"), so the strip, the 7-day rows, the panel's first answer and
// the hourly chart showed "0%" or an empty bar where NWS had said nothing. Latent: on 2026-12-26 six NWS grids carried
// no null and no gap in probabilityOfPrecipitation. NWS does write null for a layer value it has no number for.
// Run: node --test scripts/test_rain_chance_unknown.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const weatherJs = fs.readFileSync(path.join(ROOT, "site/weather.js"), "utf8").replace(/\r\n/g, "\n");
const HOUR = 3600000;
const T0 = Date.parse("2026-12-26T12:00:00+00:00"); // 4 AM Pacific: the first hour of a local day
const NOW = T0 + 3 * HOUR;

function between(text, from, to) {
  const a = text.indexOf(from), b = text.indexOf(to, a);
  assert.ok(a >= 0 && b > a, `found ${from}`);
  return text.slice(a, b);
}

function load(viewMs) {
  // The grid readers, as weather.js writes them: hourlySeries, then C2F, toKt, gridHours, gridWords, localHour, daysFromGrid, kt, rainText.
  const src = between(weatherJs, "  // Expand an NWS gridpoint series", "  // ---- icons") + between(weatherJs, "  var C2F = ", "  function renderStrip(d) {");
  const ctx = { HOUR, MPH_KT: 0.868976, KMH_KT: 0.539957, Math, Object, Number, Date, Array, String,
    VIEW: () => viewMs,
    dayKey: (t) => new Date(t).toLocaleDateString("en-US", { timeZone: "America/Los_Angeles" }) };
  vm.runInNewContext(src + "\nthis.out = { gridHours, daysFromGrid, rainText, kt };", ctx);
  return ctx.out;
}

// A grid as NWS answers forecastGridData: each layer is {uom, values: [{validTime, value}]}, validTime "ISO/PTnH".
function layer(values, uom = "wmoUnit:percent") {
  return { uom, values: values.map((v, i) => ({ validTime: new Date(T0 + i * HOUR).toISOString().replace("Z", "+00:00") + "/PT1H", value: v })) };
}
function grid(pop, hours = 12) {
  return { windSpeed: layer(Array(hours).fill(10), "wmoUnit:mi_h"), windDirection: layer(Array(hours).fill(180), "wmoUnit:degree_(angle)"),
    probabilityOfPrecipitation: pop, temperature: layer(Array(hours).fill(5), "wmoUnit:degC"), skyCover: layer(Array(hours).fill(50)), maxTemperature: layer(Array(hours).fill(9), "wmoUnit:degC"),
    minTemperature: layer(Array(hours).fill(2), "wmoUnit:degC") };
}

test("an hour NWS gave no rain chance has none, and a zero NWS did give stays a zero", () => {
  const { gridHours } = load(NOW);
  const gap = layer([0, 10, null, 20, 30]); // a null value in the middle, and nothing at all after the fifth hour
  gap.values.splice(4, 1); // the fifth hour is missing from the series altogether
  const hrs = gridHours(grid(gap));
  assert.deepEqual(hrs.map((h) => h.pop), [0, 10, null, 20, null, null, null, null, null, null, null, null]);
});

test("a day's rain chance is the highest NWS gave an hour of it, and none when it gave none", () => {
  const { daysFromGrid } = load(NOW);
  const full = grid(layer([0, 10, 90, 20, 65]));
  assert.equal(daysFromGrid(full)[0].pop, 90, "the highest of the day's hours");
  const partial = grid(layer([null, 10, null, 20, null]));
  assert.equal(daysFromGrid(partial)[0].pop, 20, "a day with some hours is the highest it did give");
  const none = grid(layer([null, null, null, null, null]));
  assert.equal(daysFromGrid(none)[0].pop, null, "a day NWS gave no hour is not a 0% day");
});

test("an unknown rain chance prints as unknown, a zero prints as zero", () => {
  const { rainText } = load(NOW);
  assert.equal(rainText(null), "–");
  assert.equal(rainText(0), "0%");
  assert.equal(rainText(65), "65%");
});

test("no printer turns a rain chance into text of its own, and no reader fills a missing one with zero", () => {
  const joined = [...weatherJs.matchAll(/\.pop \+ "%/g)].map((m) => weatherJs.slice(weatherJs.lastIndexOf("\n", m.index) + 1, m.index).trim());
  assert.equal(joined.length, 1, "only one place joins a rain chance to \"%\" itself");
  assert.ok(joined[0].startsWith("(c.wettest ? '<div><small>Rain chance</small><b>' + c.wettest"), "the panel's peak figure, which comes from hours that have a value: " + joined[0]);
  assert.match(weatherJs, /var wettest = hrs\.filter\(function \(h\) \{ return h\.t >= now - HOUR && h\.pop != null; \}\)/);
  assert.doesNotMatch(weatherJs, /pop\[t\] \|\| 0/);
  for (const printer of ["rainText(today.pop)", "rainText(x.pop)"]) assert.ok(weatherJs.includes(printer), printer);
  assert.match(weatherJs, /if \(h\.pop != null\) \{ \/\/ an hour NWS gave no rain chance gets no bar, not an empty one/);
});
