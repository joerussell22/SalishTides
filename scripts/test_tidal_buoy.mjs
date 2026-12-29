// Offline river and lake cards. Run with node --test scripts/test_tidal_buoy.mjs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const code = readFileSync(new URL("../site/conditions.js", import.meta.url), "utf8");
const now = Date.parse("2026-12-28T08:15:00Z");
const stamp = "2026-12-28T07:50:00Z"; // Dec 27, 11:50 p.m. at the buoy
async function render(rivers, profile, clock = now) {
  const feeds = { "./data/rivers.json": rivers, "./data/lake_profiles.json": {status:"ok", lakes:{lake:profile}} };
  const noop = () => {};
  const sb = {
    Date: class extends Date { static now() { return clock; } },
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

const sample = (value, minutes) => ({value, observed_utc:new Date(now - minutes * 60000).toISOString()});
async function both(readings, overrides = {}, status = "ok") {
  const g = {...gauge(850), readings, ...overrides};
  const html = await render({status, waters:{green:{primary:"a",gauges:["a","b"]}}, gauges:{a:g,b:g}});
  return html("green").split("Other reach gauge");
}

test("Auburn 8 h flow cannot borrow a 15 min stage time on either reach", async () => {
  for (const row of await both({flow_cfs:sample(850,480), stage_ft:sample(5.1,15)})) {
    assert.match(row, /850[^]*?cx-old[^]*?4:15 PM PT[^]*?5\.1[^]*?12:00 AM PT/);
    assert.equal(row.match(/cx-old/g)?.length, 1);
    assert.doesNotMatch(row, /rising|55%/);
  }
});

test("fresh flow and its own trend survive stale stage and temperature readings", async () => {
  for (const row of await both({flow_cfs:sample(850,15), stage_ft:sample(5.1,480), water_temp_c:sample(10,600)})) {
    assert.match(row, /850[^]*?12:00 AM PT[^]*?rising[^]*?5\.1[^]*?cx-old[^]*?4:15 PM PT[^]*?50°F[^]*?cx-old[^]*?2:15 PM PT/);
    assert.equal(row.match(/cx-old/g)?.length, 2);
  }
});

test("two stale, two fresh and six-hour boundary cases agree for both renderers", async () => {
  for (const minutes of [15,360,361,480]) {
    for (const row of await both({flow_cfs:sample(850,minutes), stage_ft:sample(5.1,minutes)})) {
      assert.equal((row.match(/cx-old/g)||[]).length, minutes > 360 ? 2 : 0);
      assert.equal(row.includes("rising"), minutes <= 360);
    }
  }
});

test("missing, failed, invalid and future fields do not borrow a timestamp or trigger a trend", async () => {
  for (const bad of [null, {value:850}, {...sample(850,5),status:"unavailable"}, sample(850,-1),
    {value:850,observed_utc:"2026-02-30T00:00:00Z"}, {value:850,observed_utc:"2026-12-27T09:01:00"}]) {
    for (const row of await both({flow_cfs:bad, stage_ft:sample(5.1,15),water_temp_c:bad})) {
      assert.match(row,/5\.1[^]*?12:00 AM PT/);
      assert.doesNotMatch(row,/850|rising|°F|Invalid Date|NaN/);
    }
  }
  for (const row of await both({flow_cfs:sample(850,5)}, {}, "unavailable")) {
    assert.match(row,/Latest USGS readings unavailable/);
    assert.doesNotMatch(row,/850|rising/);
  }
});

test("tidal signed flow keeps its own stale clock and never a trend", async () => {
  for (const row of await both({flow_cfs:sample(-31,480),stage_ft:sample(5.1,15)}, {tidal:true})) {
    assert.match(row, /-31[^]*?cx-old[^]*?4:15 PM PT/);
    assert.match(row, /Tidal reach/);
    assert.doesNotMatch(row, /rising|55%/);
  }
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
  assert.match(html.split("<details")[0], /datetime="2026-12-28T07:50:00Z">2026-12-27<\/time>/);
  assert.match(html, /thermocline.*±2 m/);
  const old = (await render(null, {...cast, observed_utc:"2026-12-27T07:00:00Z"}))("lake");
  assert.match(old, /No fresh profile/);
  assert.match(old, /2026-12-26<\/time>/);
  assert.doesNotMatch(old, /thermocline|±2 m|<svg/);
});

test("no thermocline claim without a bounded layer and a verified ±2 m analysis window", async () => {
  for (const layer of [null, {...cast.layer, window_ft:[32,41]}]) {
    const html = (await render(null, {...cast,layer}))("lake");
    assert.doesNotMatch(html, /thermocline|±2 m|lk-line/);
  }
});

test("verified King County casts use the same fixed PST day and clock across summer midnight", async () => {
  const observed_utc = "2026-08-16T07:50:00Z", midnight = Date.parse("2026-08-16T08:15:00Z");
  const summer = {...cast,observed_utc,observed_date:"2026-08-15"};
  for (const age of [0, 86400000]) {
    const html = (await render(null,summer,midnight+age))("lake");
    assert.match(html, /11:50 PM PST/);
    assert.match(html, /datetime="2026-08-16T07:50:00Z">2026-08-15<\/time>/);
    assert.equal(html.includes("No fresh profile"), age > 0);
  }
  for (const observed_date of [undefined, "2026-08-13", "2026-02-30", "<script>"]) {
    const html = (await render(null,{...summer,observed_date},midnight))("lake");
    assert.match(html, /12:50 AM/);
    assert.match(html, /datetime="2026-08-16T07:50:00Z">2026-08-16<\/time>/);
    assert.doesNotMatch(html, /PST|2026-08-13|2026-02-30|<script>/);
  }
});
