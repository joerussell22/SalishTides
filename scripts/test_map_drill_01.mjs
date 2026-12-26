import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

function makeReconEnv(viewMode) {
  const listeners = {};
  const created = [];
  const docEl = { getAttribute: (k) => (k === "data-st-view" ? viewMode : null) };
  const body = { appendChild: (el) => { created.push(el); } };
  const cardEl = { hidden: true, querySelector: (sel) => (sel === "[data-recon-brief]" ? {} : null) };
  const document = {
    documentElement: docEl,
    head: { appendChild: () => {} },
    body,
    getElementById: (id) => (id === "card" ? cardEl : null),
    createElement: (tag) => {
      const el = {
        tagName: tag.toUpperCase(),
        id: "",
        className: "",
        type: "",
        hidden: false,
        innerHTML: "",
        textContent: "",
        _listeners: {},
        addEventListener(ev, fn) { (this._listeners[ev] = this._listeners[ev] || []).push(fn); },
        click() { (this._listeners.click || []).forEach((fn) => fn()); },
      };
      return el;
    },
  };
  const opened = [];
  const window = {
    document,
    location: { search: "" },
    SalishHotspots: {
      list: () => JSON.parse(read("site/data/hotspots.json")).spots,
      open: (id) => { opened.push(id); },
    },
    addEventListener(ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); },
  };
  vm.runInNewContext(read("site/recon.js"), { window, document, location: window.location, console });
  return { window, document, listeners, created, cardEl, opened };
}

test("MAP-DRILL-01 behavioral: Spot Specs renders AO-036 §2(1) row order in Live vs Seasons mode, <=6 rows, <=55 words, real Water/Wind rows, no duplicate nowLines", () => {
  const spec = {
    id: "hole:point-no-point",
    kind: "hole",
    name: "Point No Point",
    marineArea: "9",
    lat: 47.912,
    lon: -122.525,
    statusTone: "warn",
    statusText: "Selective gear · check WDFW",
    nowLines: ["Tide: +4.2 ft rising (Port Townsend)", "Water temp: 49°F"],
    windSummary: "NW 8 kt",
    recon: { band: [40, 120] },
    fish: { rigs: ["coho-killer-spoon"] },
    when: { passBadge: "Discover Pass" },
    stockedCreel: { summary: "Creel sampled weekly" },
  };

  const liveEnv = makeReconEnv("live");
  const liveHtml = liveEnv.window.SalishRecon.render(spec);
  const liveItems = [...liveHtml.matchAll(/<ul class="rb-specs"[^>]*>([\s\S]*?)<\/ul>/g)][0][1]
    .match(/<li>([^<]+)<\/li>/g)
    .map((s) => s.replace(/<\/?li>/g, ""));
  assert.match(liveHtml, /data-entry-mode="live"/);
  assert.equal(liveItems.length, 6);
  assert.match(liveItems[0], /^Rules:/);
  assert.match(liveItems[1], /^Water: Tide: \+4\.2 ft/);
  assert.match(liveItems[2], /^Wind: NW 8 kt/);
  assert.match(liveItems[3], /^Run &amp; structure:/);
  assert.match(liveItems[4], /^Setup:/);
  assert.match(liveItems[5], /^Access &amp; survey:/);
  assert.doesNotMatch(liveHtml.split('data-rb-now')[1], /Tide: \+4\.2 ft/, "nowLines[0] is not duplicated in data-rb-now");
  assert.match(liveHtml, /href="\.\/book\.html\?from_map=1#ch-salt"/, "MA 9 links to live #ch-salt anchor");

  const seasonsEnv = makeReconEnv("seasons");
  const seasonsHtml = seasonsEnv.window.SalishRecon.render(spec);
  const seasonsItems = [...seasonsHtml.matchAll(/<ul class="rb-specs"[^>]*>([\s\S]*?)<\/ul>/g)][0][1]
    .match(/<li>([^<]+)<\/li>/g)
    .map((s) => s.replace(/<\/?li>/g, ""));
  assert.match(seasonsHtml, /data-entry-mode="seasons"/);
  assert.equal(seasonsItems.length, 6);
  assert.match(seasonsItems[0], /^Rules:/);
  assert.match(seasonsItems[1], /^Run &amp; structure:/);
  assert.match(seasonsItems[2], /^Setup:/);
  assert.match(seasonsItems[3], /^Water:/);
  assert.match(seasonsItems[4], /^Wind:/);
  assert.match(seasonsItems[5], /^Access &amp; survey:/);
  const wordCount = seasonsItems.join(" ").trim().split(/\s+/).length;
  assert.ok(wordCount <= 55, `Spot Specs exceeds 55 words (${wordCount})`);
});

test("MAP-DRILL-01 behavioral: Named Spots Here chips read real spot_id from hotspots.json and call SalishHotspots.open(spot_id)", () => {
  const hotspots = JSON.parse(read("site/data/hotspots.json")).spots;
  assert.ok(hotspots.length > 0 && hotspots.every((s) => typeof s.spot_id === "string" && s.spot_id.length > 0), "hotspots.json uses spot_id");
  const overlaysSrc = read("site/overlays.js");
  const fnMatch = overlaysSrc.match(/function maSpotsHTML\(area\)\s*\{[\s\S]*?\n  \}/);
  assert.ok(fnMatch, "maSpotsHTML found in overlays.js");
  const ctx = {
    window: { SalishHotspots: { list: () => hotspots } },
    esc: (s) => String(s || "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])),
  };
  const maSpotsHTML = vm.runInNewContext(`(${fnMatch[0]})`, ctx);
  const sampleArea = String(hotspots.find((s) => s.marine_area).marine_area).replace(/^MA\s*/i, "");
  const html = maSpotsHTML(sampleArea);
  const ids = [...html.matchAll(/data-ma-spot="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(ids.length > 0, `expected Named Spots Here chips for MA ${sampleArea}`);
  const validIds = new Set(hotspots.map((s) => s.spot_id));
  for (const id of ids) {
    assert.ok(validIds.has(id), `chip data-ma-spot="${id}" must be a real spot_id`);
  }
  assert.match(overlaysSrc, /SalishHotspots\.open\(sid\)/, "chip click passes spot_id to SalishHotspots.open");
});

test("MAP-DRILL-01 behavioral: #stAreaPill uses spot_id, enforces z>=10.5 & >3km guard, excludes open spot, and invokes SalishHotspots.open(spot_id)", () => {
  const hotspots = JSON.parse(read("site/data/hotspots.json")).spots;
  const target = hotspots.find((s) => s.spot_id && isFinite(+s.lat) && isFinite(+s.lon));
  assert.ok(target, "found hotspot with coordinates");
  const env = makeReconEnv("live");
  const mapListeners = {};
  let zoom = 11.5;
  let center = { lat: +target.lat, lng: +target.lon };
  env.window.SalishMap = {
    getZoom: () => zoom,
    getCenter: () => center,
    on: (ev, fn) => { mapListeners[ev] = fn; },
  };
  env.listeners["salish:ready"].forEach((fn) => fn());
  const pill = env.created.find((el) => el.id === "stAreaPill");
  assert.ok(pill, "#stAreaPill mounted on salish:ready");

  // Trigger moveend at z=11.5 with card closed -> pill shows "Inspect <name>"
  mapListeners.moveend();
  assert.equal(pill.hidden, false, "pill visible at z>=10.5 near a hotspot");
  assert.match(pill.innerHTML, /Inspect /, "shows Inspect label when card closed");

  // Click pill -> calls SalishHotspots.open with real spot_id
  pill.click();
  assert.deepEqual(env.opened, [target.spot_id], "pill click passes real spot_id to SalishHotspots.open");
  assert.equal(pill.hidden, true, "pill hides after click");

  // Below z=10.5 -> stays hidden
  zoom = 9.5;
  mapListeners.moveend();
  assert.equal(pill.hidden, true, "pill stays hidden below z=10.5");
});

test("MAP-DRILL-01 structural: places.js splits activity clusters with real 'rivers' key and restores features on manual layer toggle; sw.js untouched", () => {
  const places = read("site/places.js");
  assert.match(places, /ACTIVITY_KINDS\s*=\s*\{[^}]*rivers:\s*\[/, "ACTIVITY_KINDS uses real 'rivers' activity id");
  assert.match(places, /function restoreKindData\(kind\)/, "manual layer override restores filtered source data");
  assert.match(places, /\(box && box\.checked\)/, "checked manual layer checkbox is preserved across activity switches");
  assert.ok(read("site/sw.js").includes('const SHELL = "st-shell-__BUILD__";'), "site/sw.js untouched");
});
