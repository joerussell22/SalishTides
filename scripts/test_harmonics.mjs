// Accuracy gate & unit tests for on-device NOAA harmonic tides (Lane R2-K).
// 1. Full-year 2026 NOAA hilo gate (data/fixtures/noaa_hilo_2026.json):
//    - Event times <= 10 min (skipping flat events with < 0.1 ft range within +/-30 min)
//    - Height at NOAA's exact event times <= 0.15 ft MLLW (all events, including flats)
// 2. Nov-Dec 2026 6-minute series gate (data/fixtures/noaa_6min_novdec_2026.json):
//    - RMS <= 0.07 ft and max |err| <= 0.2 ft MLLW for every station
// 3. Mid-year nodal cache regression lock & browser wiring checks.
// Run: node --test scripts/test_harmonics.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

function loadHarmonics(codeOverride) {
  const ctx = { window: null, globalThis: null };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  vm.runInNewContext(read("site/harmonics-data.js"), ctx, { filename: "site/harmonics-data.js" });
  vm.runInNewContext(codeOverride || read("site/harmonics.js"), ctx, { filename: "site/harmonics.js" });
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

test("full-year 2026 hilo gate: non-flat event times <= 10 min and all heights at NOAA times <= 0.15 ft MLLW", () => {
  const { H } = loadHarmonics();
  const fixture = JSON.parse(read("data/fixtures/noaa_hilo_2026.json"));
  assert.ok(/^\d{4}-\d{2}-\d{2}T/.test(fixture.fetched_utc), "fixture fetched_utc required");
  assert.equal(fixture.begin_date, "20260101");
  assert.equal(fixture.end_date, "20261231");

  const stationIds = Object.keys(fixture.stations);
  assert.ok(stationIds.length >= 5);

  for (const sid of stationIds) {
    const fSt = fixture.stations[sid];
    const events = fSt.events;
    assert.ok(events.length >= 1300, `${sid}: expected full-year hilo events, got ${events.length}`);
    const fromMs = Date.parse(events[0][0]) - 2 * 3600000;
    const toMs = Date.parse(events[events.length - 1][0]) + 2 * 3600000;
    const computed = H.extrema(sid, fromMs, toMs);

    let maxMinErr = 0, maxAtTimeFtErr = 0, flatsSkipped = 0, ci = 0;
    for (const [iso, typeCode, noaaFt] of events) {
      const wantType = typeCode === "H" ? "high" : "low";
      const noaaMs = Date.parse(iso);

      // (2) Height at NOAA's exact event time (all events, including flats): <= 0.15 ft MLLW
      const atTimeErr = Math.abs(H.heightAt(sid, noaaMs) - noaaFt);
      if (atTimeErr > maxAtTimeFtErr) maxAtTimeFtErr = atTimeErr;
      assert.ok(atTimeErr <= 0.15, `${sid} (${fSt.name}) ${wantType} at ${iso}: height err at NOAA time ${atTimeErr.toFixed(3)} ft > 0.15 ft`);

      // Check flatness: curve range within +/-30 min < 0.1 ft
      let lo = Infinity, hi = -Infinity;
      for (let dm = -30; dm <= 30; dm += 5) {
        const v = H.heightAt(sid, noaaMs + dm * 60000);
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
      if (hi - lo < 0.1) { flatsSkipped++; continue; }

      // (1) Event time gate (<= 10 min for non-flat events) using local window scan
      while (ci < computed.length && Date.parse(computed[ci].time_utc) < noaaMs - 2 * 3600000) ci++;
      let best = null, bestDt = Infinity;
      for (let j = ci; j < computed.length; j++) {
        const c = computed[j], ct = Date.parse(c.time_utc);
        if (ct > noaaMs + 2 * 3600000) break;
        if (c.type !== wantType) continue;
        const dt = Math.abs(ct - noaaMs);
        if (dt < bestDt) { bestDt = dt; best = c; }
      }
      assert.ok(best, `${sid}: no matching computed ${wantType} near ${iso}`);
      const minErr = bestDt / 60000;
      if (minErr > maxMinErr) maxMinErr = minErr;
      assert.ok(minErr <= 10, `${sid} (${fSt.name}) ${wantType} at ${iso}: time err ${minErr.toFixed(1)} min > 10 min (computed ${best.time_utc})`);
    }
    console.log(`  2026 hilo ${sid} ${fSt.name}: ${events.length} events (${flatsSkipped} flat skipped) — max time ${maxMinErr.toFixed(1)} min, max |dh| ${maxAtTimeFtErr.toFixed(3)} ft`);
  }
});

test("Nov-Dec 2026 6-minute series gate: RMS <= 0.07 ft and max <= 0.2 ft MLLW for every station", () => {
  const { H } = loadHarmonics();
  const s6 = JSON.parse(read("data/fixtures/noaa_6min_novdec_2026.json"));
  assert.ok(/^\d{4}-\d{2}-\d{2}T/.test(s6.fetched_utc), "6-min fixture fetched_utc required");
  const t0 = Date.parse(s6.start_utc);
  const stepMs = s6.step_min * 60000;

  for (const [sid, st] of Object.entries(s6.stations)) {
    const vals = st.values_ft;
    assert.ok(vals.length >= 14000, `${sid}: expected Nov-Dec 6-min series, got ${vals.length}`);
    let sumSq = 0, maxErr = 0;
    for (let i = 0; i < vals.length; i++) {
      const err = Math.abs(H.heightAt(sid, t0 + i * stepMs) - vals[i]);
      sumSq += err * err;
      if (err > maxErr) maxErr = err;
    }
    const rms = Math.sqrt(sumSq / vals.length);
    console.log(`  Nov-Dec 6-min ${sid} ${st.name}: ${vals.length} pts — RMS ${rms.toFixed(4)} ft, max ${maxErr.toFixed(3)} ft`);
    assert.ok(rms <= 0.07, `${sid} (${st.name}): 6-min RMS ${rms.toFixed(4)} ft > 0.07 ft`);
    assert.ok(maxErr <= 0.2, `${sid} (${st.name}): 6-min max ${maxErr.toFixed(3)} ft > 0.2 ft`);
  }
});

test("mid-year nodal cache regression lock: NOAA mid-year (July 1 12:00 UTC) beats Jan 1 and per-date", () => {
  const src = read("site/harmonics.js");
  assert.ok(src.includes("Date.UTC(yr, 6, 1, 12, 0, 0)"), "harmonics.js must keep mid-year July 1 12:00 UTC nodal anchor");

  const { H: midYearH } = loadHarmonics(src);
  const jan1Src = src.replace("Date.UTC(yr, 6, 1, 12, 0, 0)", "Date.UTC(yr, 0, 1, 0, 0, 0)");
  const { H: jan1H } = loadHarmonics(jan1Src);
  const s6 = JSON.parse(read("data/fixtures/noaa_6min_novdec_2026.json"));
  const t0 = Date.parse(s6.start_utc), stepMs = s6.step_min * 60000;
  const ptVals = s6.stations["9444900"].values_ft;
  // Sample every 10th point (hourly) across Dec 2026 for fast regression comparison
  let midMax = 0, jan1Max = 0;
  for (let i = 7200; i < ptVals.length; i += 10) {
    const t = t0 + i * stepMs;
    midMax = Math.max(midMax, Math.abs(midYearH.heightAt("9444900", t) - ptVals[i]));
    jan1Max = Math.max(jan1Max, Math.abs(jan1H.heightAt("9444900", t) - ptVals[i]));
  }
  assert.ok(midMax < 0.15, `mid-year nodal max error ${midMax.toFixed(3)} ft unexpectedly high`);
  assert.ok(jan1Max > midMax + 0.05, `expected Jan 1 nodal (${jan1Max.toFixed(3)} ft) to degrade vs mid-year (${midMax.toFixed(3)} ft)`);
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
  assert.ok(appJs.includes("&& !window.SalishHarmonics)"), "paintBoot must not overwrite harmonic tides with Seattle-only boot.json");
});

test("pan-to-Tacoma + late Seattle-only boot.json: paintBoot preserves Tacoma harmonic label/value and still paints slack/moon", () => {
  const appJs = read("site/app.js");
  const start = appJs.indexOf("function paintBoot(boot) {");
  const end = appJs.indexOf("function valueAt(series, t) {", start);
  assert.ok(start > 0 && end > start, "failed to extract paintBoot from site/app.js");
  const paintBootSrc = appJs.slice(start, end);

  const tacomaVal = "10.9 ft MLLW now · lower low -4.0 ft at 11:00 PM · computed from NOAA harmonics";
  const els = {
    bootAsOfRow: { hidden: true }, bootAsOf: { textContent: "" },
    tideLab: { textContent: "Tide · Tacoma" }, tideNow: { textContent: tacomaVal },
    slackNow: { textContent: "" }, moonNow: { textContent: "" }
  };
  const ctx = {
    window: null,
    SalishHarmonics: { station() {} },
    SalishState: { isOffline: () => false },
    document: { getElementById: (id) => els[id] || null },
    BOOT_MAX_AGE: 2 * 3600000,
    bootData: null, bootStale: false,
    bootAgeMs: () => 60000,
    pt: () => "8:13 PM",
    renderAlertsRow: () => {},
    markFirstPaint: () => {}
  };
  ctx.window = ctx;
  vm.runInNewContext(paintBootSrc + "\nthis._paintBoot = paintBoot;", ctx, { filename: "paintBoot.js" });

  const now = Date.now();
  const seattleBoot = {
    as_of_iso: new Date(now - 60000).toISOString(),
    tide: {
      status: "ok",
      next_high: { time_utc: new Date(now + 3600000).toISOString(), type: "high", height_ft_mllw: 7.3 },
      next_low: { time_utc: new Date(now + 7 * 3600000).toISOString(), type: "low", height_ft_mllw: 2.1 }
    },
    slack: { status: "ok", spot: "Tacoma Narrows", time_utc: new Date(now + 1800000).toISOString(), label: "before ebb" },
    moon: { status: "ok", phase: "Full moon", illumination_pct: 100 }
  };
  ctx._paintBoot(seattleBoot);

  assert.equal(els.tideLab.textContent, "Tide · Tacoma");
  assert.equal(els.tideNow.textContent, tacomaVal, "late Seattle boot.json must not clobber Tacoma harmonic value or drop tag");
  assert.ok(els.slackNow.textContent.includes("Tacoma Narrows"), "paintBoot must still paint slack");
  assert.ok(els.moonNow.textContent.includes("Full moon"), "paintBoot must still paint moon");
});

test("yearly event count matches NOAA hilo per station (drops < 0.1 ft stand pairs; no phantom stand on 2026-06-05)", () => {
  const { H } = loadHarmonics();
  const fixture = JSON.parse(read("data/fixtures/noaa_hilo_2026.json"));
  const yStart = Date.UTC(2026, 0, 1, 0, 0, 0);
  const yEnd = Date.UTC(2026, 11, 31, 23, 59, 59);

  for (const [sid, fSt] of Object.entries(fixture.stations)) {
    const comp = H.extrema(sid, yStart, yEnd);
    const noaaN = fSt.events.length;
    if (sid === "9444900") {
      // NOAA publishes 6 Port Townsend pairs in 2026 with dh = 0.044..0.091 ft (< 0.1 ft);
      // dropping < 0.1 ft stand pairs therefore yields 1362 vs NOAA's 1374 (never > NOAA).
      assert.ok(comp.length <= noaaN && noaaN - comp.length <= 14,
        `${sid} (${fSt.name}): computed ${comp.length} vs NOAA ${noaaN}`);
    } else {
      assert.equal(comp.length, noaaN,
        `${sid} (${fSt.name}): computed yearly count ${comp.length} != NOAA ${noaaN}`);
    }
    console.log(`  2026 count ${sid} ${fSt.name}: computed ${comp.length} vs NOAA ${noaaN}`);
  }

  // Regression: Port Townsend 2026-06-05 stand day must have only the 2 NOAA events (no 6.46/6.46 pair)
  const ptStand = H.extrema("9444900", Date.UTC(2026, 5, 5, 0, 0, 0), Date.UTC(2026, 5, 5, 23, 59, 59));
  assert.equal(ptStand.length, 2, `expected 2 events on 2026-06-05 stand day, got ${ptStand.length}`);
});
