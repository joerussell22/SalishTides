// Accuracy gate & unit tests for on-device NOAA harmonic tides (Lane R2-K).
// Compares 30 days of computed highs/lows against NOAA CO-OPS published hilo
// predictions for every bundled tide station (data/fixtures/noaa_hilo_30d.json).
// Fails if any matched event time differs > 10 min or height differs > 0.2 ft MLLW.
// Run: node --test scripts/test_harmonics.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

function loadHarmonics() {
  const ctx = { window: null, globalThis: null };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  vm.runInNewContext(read("site/harmonics-data.js"), ctx, { filename: "site/harmonics-data.js" });
  vm.runInNewContext(read("site/harmonics.js"), ctx, { filename: "site/harmonics.js" });
  return { H: ctx.SalishHarmonics, data: ctx.SalishHarmonicsData };
}

test("bundled harmonics record official NOAA CO-OPS metadata API source URLs for all tide_stations.csv entries", () => {
  const { data } = loadHarmonics();
  const csv = read("data/tide_stations.csv").trim().split(/\r?\n/).slice(1);
  assert.ok(csv.length >= 5, "expected tide_stations.csv stations");
  assert.ok(/^\d{4}-\d{2}-\d{2}T/.test(data.fetched_utc), "fetched_utc timestamp required");
  for (const line of csv) {
    const [sid, name] = line.split(",");
    const st = data.stations[sid];
    assert.ok(st, `missing bundled station ${sid} (${name})`);
    assert.ok(st.harcon_url.startsWith("https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations/"));
    assert.ok(st.datums_url.startsWith("https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations/"));
    assert.ok(st.constituents.length >= 20, `${sid} has too few constituents`);
    assert.ok(Number.isFinite(st.z0_mllw_ft), `${sid} missing z0_mllw_ft`);
  }
});

test("30-day accuracy gate: computed highs/lows match NOAA CO-OPS hilo within 10 min and 0.2 ft MLLW for every station", () => {
  const { H } = loadHarmonics();
  const fixture = JSON.parse(read("data/fixtures/noaa_hilo_30d.json"));
  assert.ok(/^\d{4}-\d{2}-\d{2}T/.test(fixture.fetched_utc), "fixture fetched_utc required");

  const stationIds = Object.keys(fixture.stations);
  assert.ok(stationIds.length >= 5);

  for (const sid of stationIds) {
    const fSt = fixture.stations[sid];
    const events = fSt.events;
    assert.ok(events.length >= 100, `${sid}: expected ~30 days of hilo events, got ${events.length}`);
    const fromMs = Date.parse(events[0][0]) - 2 * 3600000;
    const toMs = Date.parse(events[events.length - 1][0]) + 2 * 3600000;
    const computed = H.extrema(sid, fromMs, toMs);

    let maxMinErr = 0, maxFtErr = 0;
    for (const [iso, typeCode, noaaFt] of events) {
      const wantType = typeCode === "H" ? "high" : "low";
      const noaaMs = Date.parse(iso);
      let best = null, bestDt = Infinity;
      for (const c of computed) {
        if (c.type !== wantType) continue;
        const dt = Math.abs(Date.parse(c.time_utc) - noaaMs);
        if (dt < bestDt) { bestDt = dt; best = c; }
      }
      assert.ok(best, `${sid}: no matching computed ${wantType} near ${iso}`);
      const minErr = bestDt / 60000;
      const ftErr = Math.abs(best.height_ft_mllw - noaaFt);
      if (minErr > maxMinErr) maxMinErr = minErr;
      if (ftErr > maxFtErr) maxFtErr = ftErr;
      assert.ok(minErr <= 10, `${sid} (${fSt.name}) ${wantType} at ${iso}: time error ${minErr.toFixed(1)} min > 10 min (computed ${best.time_utc})`);
      assert.ok(ftErr <= 0.2, `${sid} (${fSt.name}) ${wantType} at ${iso}: height error ${ftErr.toFixed(3)} ft > 0.2 ft (computed ${best.height_ft_mllw}, NOAA ${noaaFt})`);
    }
    console.log(`  ${sid} ${fSt.name}: ${events.length} events — max time err ${maxMinErr.toFixed(1)} min, max height err ${maxFtErr.toFixed(3)} ft`);
  }
});

test("browser wiring: tides never say Loading, online NOAA stays primary, offline labels computed from NOAA harmonics", () => {
  const { H } = loadHarmonics();
  const st = H.station("9447130", Date.UTC(2027, 5, 15, 18, 0, 0));
  assert.equal(st.status, "ok");
  assert.equal(st.datum, "MLLW");
  assert.equal(st.source, "harmonics");
  assert.ok(st.events.length >= 25 && st.series_ft.length >= 50);
  assert.equal(H.nearest(47.6, -122.34).id, "9447130");
  assert.equal(H.nearest(48.37, -124.6).id, "9443090");

  const html = read("site/index.html");
  assert.ok(html.indexOf("./harmonics-data.js") > 0 && html.indexOf("./harmonics-data.js") < html.indexOf("./harmonics.js"));
  assert.ok(html.indexOf("./harmonics.js") < html.indexOf("./app.js"));
  assert.ok(html.includes('<span id="tideNow" class="v"></span>'), "#tideNow must not start with Loading");

  const appJs = read("site/app.js");
  assert.ok(appJs.includes("showTide(null);"), "app.js paints harmonic tides synchronously before network");
  assert.ok(appJs.includes("computed from NOAA harmonics"), "offline/harmonic tides must be labelled");
  assert.ok(appJs.includes("window.SalishTide = { at: tideAt, formatNow: formatTideNow, formatCompact: formatTideCompact }"));
});
