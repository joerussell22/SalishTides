// Offline river and lake cards. Run with node --test scripts/test_tidal_buoy.mjs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const code = readFileSync(new URL("../site/conditions.js", import.meta.url), "utf8");
const now = Date.parse("2026-12-28T08:15:00Z");
const stamp = "2026-12-28T07:50:00Z"; // Dec 27, 11:50 p.m. at the buoy
async function render(rivers, profile) {
  const feeds = { "./data/rivers.json": rivers, "./data/lake_profiles.json": {status:"ok", lakes:{lake:profile}} };
  const noop = () => {};
  const sb = {
    Date: class extends Date { static now() { return now; } },
    fetchOnce: async u => feeds[u], addEventListener: noop, dispatchEvent: noop,
    document: { createElement: () => ({}), head:{ appendChild:noop }, querySelectorAll:() => [] }
  };
  sb.window = sb;
  vm.runInNewContext(code, sb);
  await sb.SalishConditions.ready;
  return sb.SalishConditions.waterHTML;
}

function gauge(value, observed_utc = stamp) {
  return { status:"ok", readings:{flow_cfs:{value, observed_utc}}, trend_24h:{direction:"rising", change_pct:55} };
}
test("legacy and flagged tidal gauges never inherit a percent trend on either reach", async () => {
  const html = await render({status:"ok", waters:{
    green:{primary:"12113000", gauges:["12113000","12113390"]},
    columbia:{primary:"14144700"}, flagged:{primary:"other"}
  }, gauges:{"12113000":gauge(108), "12113390":gauge(-31), "14144700":gauge(2), other:{...gauge(3), tidal:true}}});
  const [upper, lower] = html("green").split("Other reach gauge");
  assert.match(upper, /rising 55%/);
  assert.doesNotMatch(upper, /Tidal reach/);
  assert.match(lower, /-31 cfs/);
  for (const row of [lower, html("columbia"), html("flagged")]) {
    assert.match(row, /Tidal reach/);
    assert.doesNotMatch(row, /rising|55%|in 24h/);
  }
});

test("future observations are unavailable in both primary and secondary slots", async () => {
  const future = gauge(9876, "2026-12-28T08:16:00Z");
  const html = await render({status:"ok", waters:{green:{primary:"a",gauges:["a","b"]}}, gauges:{a:future,b:future}});
  assert.equal(html("green").match(/Latest USGS readings unavailable/g).length, 2);
  assert.doesNotMatch(html("green"), /9,876|rising/);
});

const cast = {
  status:"ok", observed_utc:stamp, profile_version:4, interval_method:"half-peak-v1",
  profile:[[3.3,73.4], [29.5,73.4], [36.1,65.3], [42.7,57.2], [55.8,54.1]],
  bottom_ft:56, bottom_f:54.1, surface_c:23, surface_f:73.4,
  layer:{steepest_ft:36.1, drop_f_per_ft:1.23, band_ft:[30,43], band_f:[73.4,57.2],
    window_ft:[29.5,42.7], above_f:73.4, below_f:57.2}
};
test("the visible Pacific calendar date follows the cast across midnight and after expiration", async () => {
  const html = (await render(null, cast))("lake");
  assert.match(html.split("<details")[0], /datetime="2026-12-28T07:50:00Z">12\/27\/2026<\/time>/);
  assert.match(html, /thermocline.*±2 m/);
  const old = (await render(null, {...cast, observed_utc:"2026-12-27T07:00:00Z"}))("lake");
  assert.match(old, /No fresh profile/);
  assert.match(old, /12\/26\/2026/);
  assert.doesNotMatch(old, /thermocline|±2 m|<svg/);
});

test("no thermocline claim without a bounded layer and a verified ±2 m analysis window", async () => {
  for (const layer of [null, {...cast.layer, window_ft:[32,41]}]) {
    const html = (await render(null, {...cast,layer}))("lake");
    assert.doesNotMatch(html, /thermocline|±2 m|lk-line/);
  }
});
