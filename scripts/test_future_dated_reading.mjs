// Guard (ZCODE-SCRUB-R2-A, tracking issue #203): a reading dated after the file that carries it was built cannot exist,
// so it is not a reading. Before this, every reader worked out a reading's age as "now minus the reading's time" and asked
// only whether it was too old: a station whose clock ran ahead was the station's reading in the feed, read "<1m ago"
// (the age clamped at zero) until the real clock caught up with it. The collectors pass such a row over
// (scripts/fetch_live_obs.py, fetch_water_temp.py, fetch_rivers.py; scripts/test_future_dated_reading.py), and the page's
// three wind readers hold to the time their own file says it was built: live_obs.json's generated_utc for the weather strip
// and the map's wind markers, boot.json's for Home.
// Run: node --test scripts/test_future_dated_reading.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8").replace(/\r\n/g, "\n");
const appJs = read("site/app.js"), weatherJs = read("site/weather.js"), homeJs = read("site/home.js");
const HOUR = 3600000, MIN = 60000;
const NOW = Date.parse("2026-12-26T04:10:00Z"); // the page's clock
const iso = (ms) => new Date(ms).toISOString().replace(".000Z", "Z");
const plain = (o) => JSON.parse(JSON.stringify(o));

function weather() {
  const noop = () => {};
  const sb = {
    window: {}, console,
    document: { documentElement: { classList: { toggle: noop } }, addEventListener: noop, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: () => ({ setAttribute: noop, addEventListener: noop,
      style: {} }), body: { classList: { add: noop, remove: noop, contains: () => false } } },
    navigator: { onLine: true }, localStorage: { getItem: () => null, setItem: noop }, location: { href: "https://example.test/" },
    CustomEvent: class { constructor(t, i) { this.type = t; this.detail = i && i.detail; } }, Event: class { constructor(t) { this.type = t; } },
    setTimeout, clearTimeout, setInterval, clearInterval
  };
  sb.window = sb; sb.window.addEventListener = noop; sb.window.dispatchEvent = noop;
  vm.runInNewContext(read("site/time.js"), sb);
  vm.runInNewContext(weatherJs, sb);
  return sb.SalishWeather;
}

// Two stations beside a place in Port Orchard: Bremerton 3 nm away, West Point 14 nm away.
const PORT_ORCHARD = [47.512, -122.645];
const BREMERTEN = { name: "Bremerton, WA", lat: 47.562, lon: -122.626, status: "ok", wind_dir_deg: 150, wind_kt: 3, gust_kt: 4 };
const WEST_POINT = { name: "West Point WA (C-MAN)", lat: 47.662, lon: -122.435, status: "ok", wind_dir_deg: 150, wind_kt: 6, gust_kt: 9, observed_utc: "2026-12-26T04:00:00Z" };
const feed = (bremerton, westPoint = WEST_POINT, generated = "2026-12-26T04:00:00Z") => ({ generated_utc: generated, stale_after_h: 2, stations: { BMTW1: bremerton, WPOW1: westPoint } });

test("the weather strip passes over a station whose reading is dated after the feed was built", () => {
  const W = weather();
  const ahead = feed({ ...BREMERTEN, observed_utc: "2026-12-26T09:00:00Z" }); // five hours after the feed: the station's clock is wrong
  const obs = W.pickWindObs(ahead, ...PORT_ORCHARD, NOW);
  assert.equal(obs && obs.id, "WPOW1", "Bremerton is nearer, but its reading cannot exist");
  assert.equal(obs.stale, false);
  assert.equal(obs.ageMs, 10 * MIN, "West Point's reading is ten minutes old");
  assert.equal(W.pickWindObs(feed({ ...BREMERTEN, observed_utc: "2026-12-26T09:00:00Z" }, { ...WEST_POINT, observed_utc: "2026-12-26T08:00:00Z" }), ...PORT_ORCHARD, NOW), null, "nothing left to show");
});

test("without the rule the reading read as brand new, and a reading inside the file's time is shown", () => {
  const W = weather();
  const obs = W.pickWindObs(feed({ ...BREMERTEN, observed_utc: "2026-12-26T03:55:00Z" }), ...PORT_ORCHARD, NOW);
  assert.equal(obs.id, "BMTW1");
  assert.equal(obs.stale, false);
  assert.equal(W.formatWindAge(obs.ageMs, obs.stale), "15m ago");
  // The page's clock behind the file's (a device that has not synced): the file's time is what the reading is held to.
  const slow = W.pickWindObs(feed({ ...BREMERTEN, observed_utc: "2026-12-26T03:58:00Z" }, WEST_POINT, "2026-12-26T04:00:00Z"), ...PORT_ORCHARD, Date.parse("2026-12-26T03:30:00Z"));
  assert.equal(slow.id, "BMTW1");
  assert.equal(slow.ageMs, 0, "an age is never negative");
});

test("the map's wind marker calls that reading stale", () => {
  const mountWind = appJs.slice(appJs.indexOf("  function mountWind(obs) {"), appJs.indexOf("  // ---- moon"));
  assert.ok(mountWind.length > 200, "the wind marker mount is found in app.js");
  class FixedDate extends Date {
    constructor(...a) { super(...(a.length ? a : [NOW])); }
    static now() { return NOW; }
  }
  const made = [], cards = [];
  const el = () => {
    const e = { classes: [], innerHTML: "", attrs: {}, handlers: {},
      classList: { add(...c) { e.classes.push(...c); } }, setAttribute(k, v) { e.attrs[k] = v; },
      getAttribute(k) { return e.attrs[k] ?? null; }, addEventListener(t, fn) { e.handlers[t] = fn; } };
    made.push(e);
    return e;
  };
  const groups = { wind: { items: [] } };
  const ctx = {
    HOUR, Date: FixedDate, Math, Object, isFinite, console,
    document: { createElement: el },
    maplibregl: { Marker: class {
      constructor({element}) { this.element = element; }
      setLngLat(ll) { this.ll = ll; return this; }
      addTo() { this.element.setAttribute("aria-label", "Map marker"); return this; }
    } },
    map: {}, groups,
    arrow: () => "<svg></svg>", compass: (d) => "SSE", phraseHeadline: (p) => p.join(", "), esc: (s) => String(s),
    pt: () => "8:55 PM", hero: () => "", safetyHTML: () => "", openCard(html) { cards.push(html); }
  };
  vm.runInNewContext(mountWind + "\nthis.mountWind = mountWind;", ctx);
  ctx.mountWind(feed({ ...BREMERTEN, observed_utc: "2026-12-26T09:00:00Z" }, { ...WEST_POINT, observed_utc: "2026-12-26T04:00:00Z" }));
  const [bremerton, westPoint] = made;
  assert.equal(bremerton.attrs["aria-label"], "Bremerton, WA wind station, live wind unavailable");
  assert.match(westPoint.attrs["aria-label"], /^West Point WA \(C-MAN\) wind station, from SSE 6 kt, gusts 9 kt$/);
  bremerton.handlers.click({ stopPropagation() {} });
  westPoint.handlers.click({ stopPropagation() {} });
  assert.match(cards[0], /Stale wind reading/, "Bremerton's card");
  assert.match(cards[0], /Unverified observation time/);
  assert.doesNotMatch(cards[0], /3 kt|gusts 4 kt/);
  assert.ok(bremerton.classes.includes("none"), "its marker is drawn as an empty one");
  assert.match(bremerton.attrs["aria-label"], /Bremerton, WA wind station, live wind unavailable/);
  assert.doesNotMatch(cards[1], /Stale/);
  assert.match(cards[1], /From SSE, 6 kt, gusts 9 kt/, "West Point's card");
  assert.doesNotMatch(westPoint.attrs["aria-label"], /unavailable/);
});

test("Home shows no wind from a reading dated after boot.json was built", () => {
  const noop = () => {};
  const sb = { document: { querySelector: () => null }, console, URLSearchParams };
  sb.window = sb; sb.window.addEventListener = noop;
  vm.runInNewContext(homeJs, sb, { filename: "site/home.js" });
  const P = sb.SalishPulse;
  const wind = (o = {}) => ({ wind: { status: "ok", station_id: "46120", name: "Point Wells", dir_deg: 315, kt: 8, observed_utc: iso(NOW - 20 * MIN), stale_after_h: 2, ...o } });
  const built = NOW - 5 * MIN; // boot.json was built five minutes ago, ten minutes before the page's clock got to NOW
  assert.equal(plain(P.wind(wind(), NOW, built)).text, "NW 8 kt", "a reading twenty minutes old, in a file built after it");
  assert.equal(P.wind(wind({ observed_utc: iso(NOW + 5 * MIN) }), NOW, built), null, "dated after the page's clock and after the file: not a reading");
  assert.equal(plain(P.wind(wind({ observed_utc: iso(NOW + 5 * MIN) }), NOW)).text, "NW 8 kt", "called without the file's build time, the window rule alone applies, as before");
  assert.match(homeJs, /w = wind\(ok \? pulse : null, now, generated\);/, "the bar passes boot.json's own build time");
});
