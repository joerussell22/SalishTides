// #255. Exercise the full weather module with separate real and selected clocks.
// Run with node --test scripts/test_weather_planned_alerts.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const weather = fs.readFileSync(new URL("../site/weather.js", import.meta.url), "utf8");
const app = fs.readFileSync(new URL("../site/app.js", import.meta.url), "utf8");
function block(start, end) {
  const a = app.indexOf(start), b = app.indexOf(end, a);
  assert.ok(a >= 0 && b > a, start);
  return app.slice(a, b);
}
// Wire the real Today row and its weather listener without booting the map.
const today = "var predData = null;\n" + block("  function NOW()", "  function short(") +
  block("  function alertRank(", "  function markFirstPaint(") +
  block('  window.addEventListener("salish:weather"', '  window.addEventListener("salish:engine"');
const HOUR = 3600000, NOW = Date.parse("2026-12-26T18:00:00Z");
const clear = /no (?:active )?(?:NWS )?(?:marine )?(?:warnings|alerts)/i;
const empty = { features: [] };
const gale = { features: [{ properties: {
  status: "Actual", event: "Gale Warning", sent: "2026-12-26T17:00:00Z",
  onset: "2026-12-26T17:30:00Z", ends: "2026-12-26T19:00:00Z"
} }] };

function node() {
  return {
    innerHTML: "", dataset: {}, attrs: {}, style: {}, clientWidth: 360,
    classList: { add() {}, remove() {}, toggle() {} },
    addEventListener() {}, setAttribute(k, v) { this.attrs[k] = v; },
    querySelector(s) { return s === ".wxp-x" ? node() : null; }
  };
}

async function fixture({ at = NOW, customGrid, gridDown = false, point = empty, zone = empty, noZone = false, zoneId = "PZZ100", savedPoint = null, lookup = () => empty, cardLat = 47.6 } = {}) {
  const strip = node(), head = node(), body = node(), listeners = {}, requests = [];
  let panel, section, change, timer, move, pan, selected = null, real = at, boundary;
  const grid = customGrid || { windSpeed: { uom: "wmoUnit:kn", values: [
    { validTime: "2026-12-26T18:00:00Z/PT24H", value: 12 },
    { validTime: "2026-12-27T18:00:00Z/PT80H", value: 19 }
  ] } };
  const alertRow = { hidden: true };
  const alertNow = { innerHTML: "", set textContent(value) { this.innerHTML = value; } };
  const document = {
    getElementById: id => ({ wxStrip: strip, alertRow, alertNow })[id] || null,
    createElement: () => node(), addEventListener() {}, querySelector: () => null,
    querySelectorAll: s => s === ".wxcard" && section ? [section] : [],
    head: { appendChild() {} }, body: { appendChild(n) { panel = n; } }
  };
  const ctx = {
    document, navigator: { onLine: true }, innerWidth: 390, AbortController,
    Date: class extends Date { static now() { return real; } },
    setInterval(fn, ms) { if (ms === HOUR / 2) timer = fn; },
    setTimeout(fn, ms) { if (ms === 600) pan = fn; if (ms === 5 * 60000) boundary = fn; }, clearTimeout() {},
    localStorage: {
      getItem(key) {
        if (!savedPoint || key !== "st-nws-v1") return null;
        return JSON.stringify({ "https://api.weather.gov/alerts/active?point=47.6000,-122.4000": {
          t: NOW - 60000, body: savedPoint
        } });
      },
      setItem() {}
    },
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init.detail; } },
    dispatchEvent(e) { listeners[e.type]?.(e); },
    addEventListener(k, f) { const prev = listeners[k]; listeners[k] = prev ? e => { prev(e); f(e); } : f; },
    SalishMap: { getCenter: () => ({ lat: 47.6, lng: -122.4 }), on(k, fn) { if (k === "moveend") move = fn; } }, SalishReady: true,
    SalishTime: { now: () => selected ?? real, live: () => selected === null, onChange(f) { change = f; } },
    async fetch(url) {
      requests.push(url);
      let data;
      if (url.includes("/points/")) data = { properties: { gridId: "SEW", gridX: 1, gridY: 2,
        forecastGridData: "grid", forecastZone: noZone ? "" : zoneId } };
      else if (url === "grid") data = gridDown ? null : { properties: grid };
      else if (url.includes("/alerts/active")) data = url.includes("/zone/") ? zone :
        typeof point === "function" ? await point(url) : point;
      else if (url.includes("/zones?")) data = lookup(url);
      else if (url.includes("/zones/forecast/")) data = { properties: { periods: [{ name: "TODAY-ONLY", detailedForecast: "Wind" }] } };
      else if (url.includes("live_obs")) data = { stations: {} };
      if (!data) throw new Error("feed offline");
      return { ok: true, json: async () => JSON.parse(JSON.stringify(data)) };
    }
  };
  ctx.window = ctx;
  vm.runInNewContext(today, ctx);
  vm.runInNewContext(weather, ctx);
  // Open a station card once. Changes of view must repaint its existing body.
  const host = { querySelector: () => null, appendChild(s) { section = s; } };
  const el = { querySelector: s => s === ".body" ? host : null };
  const create = document.createElement;
  document.createElement = () => ({ ...node(), querySelector: s => s === ".wxbody" ? body : s === ".wxh" ? head : null });
  listeners["salish:card"]({ detail: { el, lat: cardLat, lon: -122.4 } });
  document.createElement = create;
  await new Promise(resolve => setTimeout(resolve, 0));
  return {
    requests, hours: ctx.SalishWeather.hours, day: ctx.SalishWeather.day, strip, panel, body, head,
    row: () => alertRow.hidden ? "" : alertNow.innerHTML,
    select(h) { selected = h === null ? null : NOW + h * HOUR; change(); },
    age(ms) { real += ms; change(); },
    midnight() { real += 5 * 60000; boundary(); },
    async tick() { real += HOUR / 2; timer(); await new Promise(resolve => setTimeout(resolve, 0)); },
    async recoverGrid() { gridDown = false; move(); pan(); await new Promise(resolve => setTimeout(resolve, 0)); },
    section,
    async refresh() { ctx.SalishWeather.refresh(); await new Promise(resolve => setTimeout(resolve, 0)); },
    offline() { ctx.navigator.onLine = false; listeners.offline(); },
    surfaces: () => [strip.innerHTML, strip.attrs["aria-label"], panel.innerHTML, body.innerHTML]
  };
}

test("PZZ CAP bulletins survive a zero-hour forecast and an unavailable point feed", async () => {
  for (const n of [110,130,131,132,133,134,135,150,153,156,170,173,176]) {
    const zoneId = "PZZ" + n;
    const f = await fixture({ zoneId, customGrid:{}, point:null, zone:gale });
    assert.ok(f.requests.some(url=>url.endsWith("/alerts/active/zone/" + zoneId)), zoneId);
    for (const h of [null,0,24]) {
      f.select(h);
      assert.equal(f.day().whi,undefined);
      for (const out of [...f.surfaces(),f.row()]) {
        assert.match(out,/Gale Warning/,zoneId);
        assert.doesNotMatch(out,clear);
      }
    }
  }
});

test("failed or cached boot cannot overwrite a newer point warning or report unverified silence", () => {
  const els = {};
  const ctx = {
    Date: class extends Date { static now() { return NOW; } },
    document:{getElementById:id=>els[id] ||= { hidden:true, innerHTML:"", set textContent(v){this.innerHTML=v;} }},
    pt:iso=>new Date(iso).toISOString(), markFirstPaint(){}, HOUR
  };
  ctx.window = ctx;
  vm.runInNewContext(block("  var bootData =", "  function markFirstPaint(") +
    block("  function paintBoot(boot)", "  function valueAt("), ctx);
  const stamp = new Date(NOW-30000).toISOString();
  const feed = {generated_utc:stamp,alerts:{status:"ok",alerts:[]}};
  for(const b of [null,{generated_utc:stamp},{...feed,__fromCache:true},
      {...feed,alerts:{status:"ok",alerts:[],partial_errors:["PZZ135"]}}]) {
    ctx.paintBoot(b);
    assert.equal(els.alertRow.hidden,false);
    assert.match(els.alertNow.innerHTML,/Alerts unavailable/);
  }
  ctx.paintBoot({...feed,__fromCache:true,alerts:{status:"ok",alerts:[gale.features[0].properties]}});
  assert.match(els.bootAsOf.innerHTML,/Stale snapshot/);
  assert.match(els.alertNow.innerHTML,/Gale Warning.*as of/);
  ctx.renderAlertsRow([], {failed:true});
  assert.match(els.alertNow.innerHTML,/Gale Warning.*as of/);
  ctx.renderAlertsRow([{event:"Storm Warning",status:"Actual"}],{current:true});
  ctx.paintBoot(null);
  ctx.paintBoot(feed);
  assert.match(els.alertNow.innerHTML,/Storm Warning/);
  ctx.renderAlertsRow([],{current:true});
  assert.equal(els.alertRow.hidden,true);
});

test("a checked live result never clears a planned hour, day or missing grid", async () => {
  const f = await fixture(), count = f.requests.length;
  for (const html of f.surfaces()) assert.match(html, clear);
  for (const hours of [1, 14, 72, 240, -1]) {
    f.select(hours);
    for (const html of f.surfaces()) {
      assert.doesNotMatch(html, clear);
      assert.doesNotMatch(html, /TODAY-ONLY|<small>Now<\/small>/);
    }
    assert.equal(f.day().alertsFailed, true);
    assert.match(f.head.innerHTML, /from /);
    if (hours === 240 || hours < 0) {
      for (const html of f.surfaces()) assert.match(html, /No forecast for the selected time/);
    } else {
      assert.match(f.body.innerHTML, /Selected hour/);
      assert.match(f.body.innerHTML, hours < 24 ? /12 kt/ : /19 kt/);
      assert.match(f.panel.innerHTML, /Alerts for the selected time are unknown/);
    }
  }
  f.select(null);
  for (const html of f.surfaces()) assert.match(html, clear);
  assert.match(f.body.innerHTML, /<small>Now<\/small>/);
  assert.match(f.body.innerHTML, /TODAY-ONLY/);
  assert.equal(f.requests.length, count);
});

test("wall-clock refresh finds new warnings on an open station card", async () => {
  let feed = empty;
  const f = await fixture({ point: () => feed });
  assert.match(f.body.innerHTML, clear);
  feed = gale;
  await f.tick();
  for (const html of f.surfaces()) assert.match(html, /Gale Warning/);
});

test("wall-clock refresh expires the warning even when checking again fails", async () => {
  let feed = gale;
  const f = await fixture({ point: () => feed });
  assert.match(f.body.innerHTML, /Gale Warning/);
  feed = null;
  await f.tick();
  await f.tick();
  for (const html of f.surfaces()) {
    assert.doesNotMatch(html, /Gale Warning/);
    assert.doesNotMatch(html, clear);
  }
});

test("the timer never reissues requests for a private or hidden card", async () => {
  for (const selector of ["[hidden]", "#card"]) {
    const f = await fixture({ cardLat: 47.7 });
    f.section.closest = s => s === selector ? { querySelector: k => k === ".wp-top" } : null;
    const count = () => f.requests.filter(u => u.includes("47.7000")).length;
    const initial = count();
    await f.tick();
    assert.equal(count(), initial);
  }
});

test("an open card refreshes its own point and never repaints a detached section", async () => {
  let feed = empty, resolve;
  const f = await fixture({ cardLat: 47.7, point: url => url.includes("47.7000") ? feed : empty });
  feed = new Promise(r => { resolve = r; });
  await f.tick();
  assert.match(f.strip.innerHTML, clear);
  assert.doesNotMatch(f.body.innerHTML, clear);
  f.section.isConnected = false;
  f.body.innerHTML = "replacement";
  resolve(gale);
  await new Promise(r => setTimeout(r, 0));
  assert.equal(f.body.innerHTML, "replacement");
  assert.equal(f.requests.filter(u => u.includes("active?point=47.7000")).length, 2);
});

test("a rejected grid retries on the next same-cell pan without dropping current warnings", async () => {
  const f = await fixture({ gridDown: true, point: gale });
  assert.match(f.strip.innerHTML, /forecast unavailable/i);
  const count = f.requests.filter(u => u === "grid").length;
  await f.recoverGrid();
  assert.equal(f.requests.filter(u => u === "grid").length, count + 1);
  assert.doesNotMatch(f.strip.innerHTML, /forecast unavailable/i);
  assert.match(f.strip.innerHTML, /Gale Warning/);
});

test("retain the actual warning and issue time after planning beyond its expiry", async () => {
  const f = await fixture({ zone: gale });
  for (const hours of [null, 1, 72, 240, null]) {
    f.select(hours);
    for (const html of f.surfaces()) assert.match(html, /Gale Warning/);
    for (const html of [f.panel.innerHTML, f.body.innerHTML]) {
      assert.match(html, /Issued Sat 9:00/);
      if (hours !== null) assert.match(html, /Current NWS bulletins checked/);
    }
    if (hours !== null) assert.match(f.strip.attrs["aria-label"], /Current NWS/);
  }
  f.age(2 * HOUR);
  for (const html of f.surfaces()) assert.doesNotMatch(html, /Gale Warning|No active NWS/);
});

test("a failed peer feed cannot erase a warning from the point or zone", async () => {
  for (const feeds of [{ point: gale, zone: null }, { point: null, zone: gale }]) {
    const f = await fixture(feeds);
    for (const h of [null, 72]) {
      f.select(h);
      for (const html of f.surfaces()) assert.match(html, /Gale Warning/);
      assert.doesNotMatch(f.panel.innerHTML, /Current NWS|No active NWS/);
    }
  }
});

test("incomplete, malformed or uncovered responses cannot claim an all-clear", async () => {
  for (const feeds of [{ zone: null }, { point: null }, { zone: { features: [null] } },
    { point: { properties: {} } }, { noZone: true, point: null }]) {
    const f = await fixture(feeds);
    assert.equal(f.day().alertsFailed, true);
    for (const html of f.surfaces()) assert.doesNotMatch(html, clear);
    assert.match(f.body.innerHTML, /alert check unavailable/);
  }
});

test("a stale check or offline transition cannot clear an open hourly card", async () => {
  for (const fail of [f => f.age(30 * 60000), f => f.offline()]) {
    const f = await fixture();
    assert.match(f.body.innerHTML, clear);
    fail(f);
    for (const html of f.surfaces()) assert.doesNotMatch(html, clear);
  }
});

test("a cached empty feed cannot clear the view and a cached bulletin stays visible", async () => {
  for (const savedPoint of [empty, gale]) {
    const f = await fixture({ point: null, savedPoint });
    for (const h of [null, 72]) {
      f.select(h);
      for (const html of f.surfaces()) {
        assert.doesNotMatch(html, clear);
        if (savedPoint === gale) assert.match(html, /Gale Warning/);
      }
      assert.doesNotMatch(f.panel.innerHTML, /Current NWS/);
    }
  }
});

test("a memory cache hit does not reset the check time", async () => {
  const f = await fixture();
  f.age(20 * 60000);
  await f.refresh();
  assert.match(f.strip.innerHTML, /checked 10:00/);
  f.age(11 * 60000);
  assert.doesNotMatch(f.strip.innerHTML, clear);
});

test("inland with five successful empty zone lookups has a complete point check", async () => {
  const f = await fixture({ noZone: true });
  assert.equal(f.requests.filter(url => url.includes("/zones?")).length, 5);
  assert.equal(f.requests.some(url => url.includes("/alerts/active/zone/")), false);
  for (const h of [null, 72, 240, null]) {
    f.select(h);
    assert.equal(f.day().alertsFailed, h !== null);
    if (h === null) {
      assert.equal(f.row(), "");
      assert.doesNotMatch(f.strip.innerHTML + f.strip.attrs["aria-label"], /unavailable|marine warnings/i);
      for (const el of [f.panel, f.body]) assert.match(el.innerHTML, /No active NWS alerts here/);
    } else {
      for (const html of [...f.surfaces(), f.row()]) {
        assert.match(html, /Alerts for the selected time are unknown/);
        assert.doesNotMatch(html, clear);
      }
    }
  }
});

test("one failed or malformed marine lookup leaves a visible gap, not an inland result", async () => {
  for (const gap of [null, { properties: {} }, { features: [null] }]) {
    const lookup = url => url.endsWith("-122.4700") ? gap : empty;
    const f = await fixture({ noZone: true, lookup });
    assert.equal(f.day().alertsFailed, true);
    for (const html of [...f.surfaces(), f.row()]) {
      assert.match(html, /unavailable/i);
      assert.doesNotMatch(html, clear);
    }
    const g = await fixture({ noZone: true, point: gale, lookup });
    g.select(72);
    for (const html of [...g.surfaces(), g.row()]) {
      assert.match(html, /Gale Warning/);
      assert.doesNotMatch(html, /Current NWS/);
    }
  }
});

test("Today keeps the same live warning beyond the grid and never labels saved warnings current", async () => {
  for (const feeds of [{ zone: gale }, { noZone: true, point: gale }, { point: null, savedPoint: gale }]) {
    const f = await fixture(feeds);
    for (const h of [null, 72, 240, null]) {
      f.select(h);
      for (const html of [...f.surfaces(), f.row()]) assert.match(html, /Gale Warning/);
      assert.match(f.row(), /until Sat 11:00/);
      if (h !== null) assert.match(f.row(), feeds.savedPoint ? /^NWS bulletin/ : /^Current NWS/);
    }
    f.age(2 * HOUR);
    assert.doesNotMatch(f.row(), /Gale Warning/);
  }
});

test("forecast-grid outage retains active warnings on strip, ARIA, panel, card and Today", async () => {
  for (const feeds of [{ zone: gale }, { point: gale, zone: null }, { zone: gale, point: null }]) {
    const f = await fixture({ gridDown: true, ...feeds });
    assert.equal(f.requests.filter(u => u.includes("/alerts/active")).length, 2);
    for (const h of [null, 72, 240, null]) {
      f.select(h);
      for (const out of [...f.surfaces(), f.row()]) {
        assert.match(out, /Gale Warning/);
        assert.doesNotMatch(out, clear);
      }
      for (const out of f.surfaces()) assert.match(out, /forecast unavailable|no forecast for the selected time/i);
    }
    f.age(2 * HOUR);
    for (const out of [...f.surfaces(), f.row()]) assert.doesNotMatch(out, /Gale Warning|No active NWS/);
  }
});

test("forecast-grid outage with incomplete alert coverage stays unknown", async () => {
  const f = await fixture({ gridDown: true, zone: null });
  for (const h of [null, 72, 240, null]) {
    f.select(h);
    assert.equal(f.day().alertsFailed, true);
    for (const out of [...f.surfaces(), f.row()]) assert.doesNotMatch(out, clear);
  }
});

test("forecast-grid outage with complete empty feeds only clears live and hours still rejects", async () => {
  const f = await fixture({ gridDown: true });
  for (const h of [null, 72, 240, null]) {
    f.select(h);
    assert.equal(f.day().alertsFailed, h !== null);
    for (const out of f.surfaces()) h === null ? assert.match(out, clear) : assert.doesNotMatch(out, clear);
  }
  await assert.rejects(f.hours(47.6, -122.4));
  f.age(30 * 60000);
  for (const out of f.surfaces()) assert.doesNotMatch(out, clear);
});

test("forecast-grid outage and saved point bulletin retain warning without a current label", async () => {
  const f = await fixture({ gridDown: true, point: null, savedPoint: gale });
  for (const h of [null, 72, 240]) {
    f.select(h);
    for (const out of [...f.surfaces(), f.row()]) {
      assert.match(out, /Gale Warning/);
      assert.doesNotMatch(out, /Current NWS/);
      assert.doesNotMatch(out, clear);
    }
  }
});

const key = t => new Date(t).toLocaleDateString("en-US", { timeZone: "America/Los_Angeles" });
function twoDays(at, futureOnly = false) {
  const start = Math.floor(at / HOUR) * HOUR - HOUR;
  const times = Array.from({ length: 56 }, (_, i) => start + i * HOUR)
    .filter(t => !futureOnly || (t > at && key(t) !== key(at)));
  const series = (a, b) => ({ values: times.map(t => ({
    validTime: new Date(t).toISOString() + "/PT1H", value: key(t) === key(at) ? a : b
  })) });
  return { windSpeed: { ...series(7, 31), uom: "wmoUnit:kn" }, windDirection: series(90, 270),
    probabilityOfPrecipitation: series(11, 98), skyCover: series(5, 95) };
}
for (const iso of ["2026-12-27T22:47:00-08:00", "2026-12-27T23:55:00-08:00", "2026-07-11T23:15:00-07:00",
                   "2026-12-28T00:00:00-08:00", "2026-03-08T01:30:00-08:00", "2026-03-08T03:00:00-07:00",
                   "2026-11-01T01:30:00-07:00", "2026-11-01T01:30:00-08:00"]) {
  test("Pacific day controls the forecast, first row and shared wind at " + iso, async () => {
    const at = Date.parse(iso);
    const f = await fixture({ at, customGrid: twoDays(at) });
    assert.equal(key(f.day().t), key(at));
    assert.equal(f.day().whi, 7);
    assert.equal(f.day().pop, 11);
    assert.match(f.strip.attrs["aria-label"], /7 kt.*11%/);
    assert.doesNotMatch(f.strip.innerHTML, /31 kt|98%/);
    assert.match(f.panel.innerHTML.split("</li>")[0], /Today.*11%.*7 kt/);
    assert.doesNotMatch(f.panel.innerHTML, /NaN|Infinity/);
  });
}
test("tomorrow-only data does not become today's wind or suppress an active warning", async () => {
  const f = await fixture({ customGrid: twoDays(NOW, true), zone: gale });
  for (const offline of [false, true]) {
    if (offline) f.offline();
    assert.equal(f.day().whi, undefined);
    assert.equal(f.day().pop, undefined);
    assert.match(f.strip.innerHTML, /forecast unavailable/i);
    assert.doesNotMatch(f.strip.innerHTML + f.strip.attrs["aria-label"], /31 kt|98%/);
    assert.match(f.panel.innerHTML, /Gale Warning/);
    assert.match(f.row(), /Gale Warning/);
  }
});
test("planned last hour uses its own day and never crosses a gap", async () => {
  const f = await fixture({ customGrid: twoDays(NOW) });
  f.select(13.5);
  assert.equal(f.day().whi, 7);
  f.select(14);
  assert.equal(f.day().whi, 31);
  f.select(99);
  assert.equal(f.day().whi, undefined);
  f.select(null);
  assert.equal(f.day().whi, 7);
});
test("an open offline view updates at Pacific midnight without another request", async () => {
  const at = Date.parse("2026-12-27T23:55:00-08:00");
  const f = await fixture({ at, customGrid: twoDays(at) });
  f.offline();
  const calls = f.requests.length;
  assert.equal(f.day().whi, 7);
  f.midnight();
  assert.equal(f.day().whi, 31);
  assert.match(f.strip.attrs["aria-label"], /31 kt.*98%/);
  assert.equal(f.requests.length, calls);
});
