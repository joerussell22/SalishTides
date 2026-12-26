// Unit tests for R2-A NDBC wind snapshots, age/stale (>2h), fail-closed, and NWS marine warning lead.
// Run: node --test scripts/test_wind_snapshots.mjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const weatherJs = fs.readFileSync(path.join(ROOT, "site", "weather.js"), "utf8");
const timeJs = fs.readFileSync(path.join(ROOT, "site", "time.js"), "utf8");

function loadWeatherAPI() {
  const noop = () => {};
  const sb = {
    window: {},
    document: { documentElement: { classList: { toggle: noop } }, addEventListener: noop, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: () => ({ setAttribute: noop, addEventListener: noop, classList: { toggle: noop, add: noop, remove: noop } }), head: { appendChild: noop }, body: { appendChild: noop } },
    navigator: { onLine: true }, localStorage: { getItem: () => null, setItem: noop }, location: { href: "https://example.test/" },
    CustomEvent: class { constructor(t, i) { this.type = t; this.detail = i && i.detail; } }, Event: class { constructor(t) { this.type = t; } },
    setTimeout, clearTimeout, setInterval, clearInterval, console
  };
  sb.window = sb; sb.window.addEventListener = noop; sb.window.dispatchEvent = noop;
  vm.runInNewContext(timeJs, sb);
  vm.runInNewContext(weatherJs, sb);
  return sb.SalishWeather;
}

test("pickWindObs selects nearest ok NDBC station, computes age, and is stale past the window its feed states", () => {
  const W = loadWeatherAPI();
  const now = Date.parse("2026-12-24T23:00:00Z");
  const snap = {
    stale_after_h: 2, // fetch_live_obs.py writes the window into the file; no reader keeps a number of its own
    stations: {
      WPOW1: { name: "West Point", lat: 47.662, lon: -122.435, status: "ok", observed_utc: "2026-12-24T22:40:00Z", wind_dir_deg: 230, wind_kt: 5.1, gust_kt: 6.0 },
      TCMW1: { name: "Tacoma Met", lat: 47.276, lon: -122.418, status: "ok", observed_utc: "2026-12-24T20:30:00Z", wind_dir_deg: 160, wind_kt: 2.9, gust_kt: 4.1 },
      BAD1: { name: "Broken", lat: 47.662, lon: -122.435, status: "unavailable", error: "HTTP 404" }
    }
  };
  const near = W.pickWindObs(snap, 47.66, -122.44, now);
  assert.equal(near.id, "WPOW1");
  assert.equal(near.stale, false);
  assert.equal(W.formatWindAge(near.ageMs, near.stale), "20m ago");

  const staleObs = W.pickWindObs(snap, 47.27, -122.42, now);
  assert.equal(staleObs.id, "TCMW1");
  assert.equal(staleObs.stale, true);
  assert.match(W.formatWindAge(staleObs.ageMs, staleObs.stale), /stale/);

  // The window is the feed's: one minute inside it is fresh, one minute past is stale, and a feed that states 3 h keeps a 2.5 h reading fresh.
  const edge = (observed, feed) => W.pickWindObs(Object.assign({ stale_after_h: 2 }, feed, { stations: { S1: { name: "One", lat: 47.66, lon: -122.44, status: "ok", observed_utc: observed, wind_dir_deg: 180, wind_kt: 12 } } }), 47.66, -122.44, now);
  assert.equal(edge("2026-12-24T21:01:00Z").stale, false, "1 h 59 min old");
  assert.equal(edge("2026-12-24T20:59:00Z").stale, true, "2 h 01 min old");
  assert.equal(edge("2026-12-24T20:30:00Z", { stale_after_h: 3 }).stale, false, "the same 2.5 h reading is fresh when its feed says 3 h");
  assert.equal(edge("2026-12-24T22:59:00Z", { stale_after_h: undefined }).stale, true, "a feed that states no window is not trusted, even for a reading a minute old");
  assert.equal(edge("2026-12-24T22:59:00Z", { stale_after_h: 0 }).stale, true);
  assert.equal(W.windStaleMs({ stale_after_h: 2 }), 2 * 3600000);
  assert.equal(W.windStaleMs({}), 0);
  assert.equal(W.windStaleMs(null), 0);

  // 15 nm distance cap: <=15 nm control matches, ~55 nm (Westport) and ~95 nm (Lake Chelan) return null
  const within15 = W.pickWindObs(snap, 47.76, -122.44, now); // ~6 nm from WPOW1
  assert.equal(within15.id, "WPOW1");
  assert.ok(within15.dist_nm <= 15);
  assert.equal(W.pickWindObs(snap, 46.90, -124.10, now), null, "Westport (~55 nm from TCMW1) must not use Tacoma buoy");
  assert.equal(W.pickWindObs(snap, 47.85, -120.20, now), null, "Lake Chelan (~95 nm from Sound) must not use Sound buoy");

  // Fail closed on missing/malformed data
  assert.equal(W.pickWindObs(null, 47.66, -122.44, now), null);
  assert.equal(W.pickWindObs({ stations: { BAD1: { lat: 47.66, lon: -122.44, status: "unavailable" } } }, 47.66, -122.44, now), null);
});

test("formatMarineLead leads with severity-colored warnings, clear PZZ status, or fails closed", () => {
  const W = loadWeatherAPI();
  const checked = Date.parse("2026-12-24T20:45:00Z"); // 12:45 PM PT
  const gale = W.formatMarineLead([{ event: "Gale Warning" }], false, "PZZ135", checked);
  assert.equal(gale.kind, "alert");
  assert.equal(gale.level, "red");
  assert.ok(gale.html.includes("wx-advt red"));

  const sca = W.formatMarineLead([{ event: "Small Craft Advisory" }], false, "PZZ135", checked);
  assert.equal(sca.level, "amber");

  for (const zone of ["PZZ135", "PZZ130", "PZZ134", "PZZ251"]) {
    const clear = W.formatMarineLead([], false, zone, checked);
    assert.equal(clear.kind, "clear");
    assert.equal(clear.text, `No NWS marine warnings · ${zone} · checked 12:45 PM`);
    assert.equal(clear.shortText, "No marine warnings · checked 12:45 PM");
  }

  // Marine (zone) alert leads over land alert; land alert follows as +n
  const mixed = W.formatMarineLead([
    { event: "Frost Advisory", __marine: false },
    { event: "Small Craft Advisory", __marine: true }
  ], false, "PZZ135", checked);
  assert.equal(mixed.kind, "alert");
  assert.equal(mixed.level, "amber");
  assert.equal(mixed.text, "Small Craft Advisory +1");

  const marineOnly = W.formatMarineLead([
    { event: "Small Craft Advisory", __marine: true }
  ], false, "PZZ135", checked);
  assert.equal(marineOnly.text, "Small Craft Advisory");

  // Inland points with no PZZ zone drop the marine claim
  const inland = W.formatMarineLead([], false, null, checked);
  assert.equal(inland.kind, "none");
  assert.equal(inland.html, "");

  // Fail closed when fetch fails OR stale/not live (checkedMs === 0)
  const fail = W.formatMarineLead(null, true, "PZZ135", checked);
  assert.equal(fail.kind, "unknown");
  assert.equal(fail.text, "Marine warnings unavailable");

  const staleClear = W.formatMarineLead([], false, "PZZ135", 0);
  assert.equal(staleClear.kind, "unknown");
  assert.equal(staleClear.text, "Marine warnings unavailable");
});

test("pages.yml guards fetch_live_obs.py -> site/data/live_obs.json (no extra workflow or committed wind json)", () => {
  const pagesYml = fs.readFileSync(path.join(ROOT, ".github", "workflows", "pages.yml"), "utf8");
  assert.ok(pagesYml.includes("scripts/fetch_live_obs.py || true"));
  assert.equal(fs.existsSync(path.join(ROOT, ".github", "workflows", "wind-snapshots.yml")), false);
  assert.equal(fs.existsSync(path.join(ROOT, "site", "data", "wind", "latest.json")), false);
  assert.ok(weatherJs.includes('./data/live_obs.json'));
  const csvText = fs.readFileSync(path.join(ROOT, "data", "live_stations.csv"), "utf8");
  assert.ok(csvText.includes("WPOW1,ndbc,"));
  assert.ok(csvText.includes("46088,ndbc,"));
  assert.ok(csvText.includes("PTWW1,ndbc,"));
});

test("390px phone strip stays <=48px tall with scrollWidth <= clientWidth in offline and alert states", () => {
  const py = `
import json, pathlib, sys
from playwright.sync_api import sync_playwright
root = pathlib.Path(sys.argv[1])
css = "<style>" + (root/"site/app.css").read_text(encoding="utf-8") + "\\n" + (root/"site/polish.css").read_text(encoding="utf-8") + "</style>"
cases = {
  "offline": """<button id="wxStrip" class="wxstrip has-lead liefi" type="button" aria-label="Marine warnings unavailable. Wind S 13/17 kt. Offline · 6:02 PM">
    <span class="wx-warn-off"><span class="wx-warn-full">Marine warnings unavailable</span><span class="wx-warn-short">Warnings n/a</span></span>
    <span class="wx-sep wx-sep-lead"></span>
    <span class="wx-obs"><b>S</b> 13/17 kt <span class="wx-age">WPOW1 · 5:20 PM · 42m ago</span></span>
    <span class="wx-sep wx-sep-wx"></span><span class="wx-t"><b>46°</b><span class="lo">43°</span></span>
    <svg class="wchev" viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg>
    <span class="wx-lie" role="status">Offline · 6:02 PM</span></button>""",
  "alert": """<button id="wxStrip" class="wxstrip has-lead alert alert-red" type="button" aria-label="Gale Warning +1. Wind S 13/17 kt.">
    <span class="wx-adv red"></span><span class="wx-advt red">Gale Warning +1</span>
    <span class="wx-sep wx-sep-lead"></span>
    <span class="wx-obs"><b>S</b> 13/17 kt <span class="wx-age">WPOW1 · 5:20 PM · 42m ago</span></span>
    <span class="wx-sep wx-sep-wx"></span><span class="wx-t"><b>46°</b><span class="lo">43°</span></span>
    <svg class="wchev" viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg></button>""",
  "alert_offline": """<button id="wxStrip" class="wxstrip has-lead alert alert-red liefi" type="button" aria-label="Gale Warning +1. Wind S 13/17 kt. Offline · 6:03 PM">
    <span class="wx-adv red"></span><span class="wx-advt red">Gale Warning +1</span>
    <span class="wx-sep wx-sep-lead"></span>
    <span class="wx-obs"><b>S</b> 13/17 kt <span class="wx-age">WPOW1 · 5:20 PM · 43m ago</span></span>
    <span class="wx-sep wx-sep-wx"></span><span class="wx-t"><b>46°</b><span class="lo">43°</span></span>
    <svg class="wchev" viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg>
    <span class="wx-lie" role="status">Offline · 6:03 PM</span></button>"""
}
out = {}
with sync_playwright() as p:
  b = p.chromium.launch()
  for name, body in cases.items():
    pg = b.new_page(viewport={"width": 390, "height": 844})
    pg.set_content(f"<!doctype html><html><head>{css}</head><body>{body}</body></html>")
    out[name] = pg.evaluate("""() => {
      const s = document.getElementById('wxStrip');
      const r = s.getBoundingClientRect();
      const lie = s.querySelector('.wx-lie');
      const lr = lie ? lie.getBoundingClientRect() : null;
      return { h: Math.round(r.height), sw: s.scrollWidth, cw: s.clientWidth, srRight: Math.round(r.right), lieRight: lr ? Math.round(lr.right) : 0 };
    }""")
    pg.close()
  b.close()
print(json.dumps(out))`;
  const res = JSON.parse(execFileSync("python", ["-c", py, ROOT], { encoding: "utf8" }));
  for (const [name, r] of Object.entries(res)) {
    assert.ok(r.h <= 48, `${name}: strip height ${r.h}px must be <= 48px`);
    assert.ok(r.sw <= r.cw, `${name}: scrollWidth ${r.sw} must be <= clientWidth ${r.cw}`);
    if (r.lieRight) assert.ok(r.lieRight <= r.srRight + 1, `${name}: Offline chip clipped (${r.lieRight} > ${r.srRight})`);
  }
});
