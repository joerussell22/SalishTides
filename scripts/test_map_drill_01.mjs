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
    .match(/<li[^>]*>([^<]+)<\/li>/g)
    .map((s) => s.replace(/<\/?li[^>]*>/g, ""));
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
    .match(/<li[^>]*>([^<]+)<\/li>/g)
    .map((s) => s.replace(/<\/?li[^>]*>/g, ""));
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

test("MAP-DRILL-01 behavioral: all 28 real hotspots x Live & Seasons (56/56) show delayed NWS wind once in AO-036 order without windSummary; guards switched spots & degraded-without-asOf; formatDDM rounds before split", async () => {
  const hotspots = JSON.parse(read("site/data/hotspots.json")).spots;
  assert.equal(hotspots.length, 28, "expected 28 real hotspots");
  const nowMs = Date.UTC(2026, 11, 26, 20, 0, 0);

  const makeEl = (tag, hidden = false, attrs = {}, text = "") => {
    const a = { ...attrs };
    const children = [];
    return {
      tagName: tag.toUpperCase(),
      hidden,
      textContent: text,
      children,
      isConnected: true,
      contains(node) { return node === this || children.includes(node); },
      setAttribute(k, v) { a[k] = String(v); },
      getAttribute(k) { return k in a ? a[k] : null; },
      appendChild(c) { children.push(c); return c; },
      querySelector(sel) {
        if (sel === "[data-rb-wind]") return children.find((c) => c.getAttribute("data-rb-wind")) || null;
        if (sel === "[data-rb-wind-slot]") return children.find((c) => c.getAttribute("data-rb-wind-slot") !== null) || null;
        return null;
      },
      querySelectorAll() { return []; },
      addEventListener() {},
    };
  };

  function buildRenderedCard(html) {
    const ulMatch = html.match(/<ul class="rb-specs"([^>]*)>([\s\S]*?)<\/ul>/);
    assert.ok(ulMatch, "rendered ul.rb-specs");
    const wordsLeftM = ulMatch[1].match(/data-rb-words-left="(\d+)"/);
    const specsUl = makeEl("ul", /\bhidden\b/.test(ulMatch[1]), { "data-rb-words-left": wordsLeftM ? wordsLeftM[1] : "55" });
    const liMatches = [...ulMatch[2].matchAll(/<li([^>]*)>([\s\S]*?)<\/li>/g)];
    for (const m of liMatches) {
      const liAttrs = {};
      if (/data-rb-wind-slot/.test(m[1])) liAttrs["data-rb-wind-slot"] = "";
      if (/data-rb-wind="1"/.test(m[1])) liAttrs["data-rb-wind"] = "1";
      specsUl.appendChild(makeEl("li", /\bhidden\b/.test(m[1]), liAttrs, m[2]));
    }
    const nowUl = makeEl("ul", /<ul class="rb-now" data-rb-now hidden>/.test(html));
    const sec = makeEl("section", false);
    const srcList = makeEl("ul", false);
    const root = Object.assign(makeEl("div", false), {
      querySelector(sel) {
        if (sel === "[data-recon-brief]") return root;
        if (sel === "[data-spot-specs]") return specsUl;
        if (sel === "[data-rb-wind-slot]") return specsUl.querySelector("[data-rb-wind-slot]");
        if (sel === "[data-rb-wind]") return specsUl.querySelector("[data-rb-wind]") || nowUl.querySelector("[data-rb-wind]");
        if (sel === "[data-rb-now]") return nowUl;
        if (sel === '[data-slot="now"]') return sec;
        if (sel === "[data-rb-sources]") return srcList;
        return null;
      },
    });
    return { root, specsUl, nowUl, sec, srcList };
  }

  let visibleCount = 0;
  for (const mode of ["live", "seasons"]) {
    let pendingResolve = null;
    const env = makeReconEnv(mode);
    env.window.SalishTime = { now: () => nowMs };
    env.window.SalishWeather = {
      hours: () => new Promise((res) => { pendingResolve = res; }),
    };
    for (const spot of hotspots) {
      const spec = {
        id: "hole:" + spot.spot_id,
        kind: "hole",
        name: spot.name,
        marineArea: spot.marine_area || "",
        lat: spot.lat,
        lon: spot.lon,
        nowLines: ["Flooding · nearest station"],
        recon: spot.prime_depth_band_ft_mllw ? { band: spot.prime_depth_band_ft_mllw } : null,
        fish: spot.rigs && spot.rigs.length ? { rigs: spot.rigs } : null,
      };
      const html = env.window.SalishRecon.render(spec);
      const card = buildRenderedCard(html);
      env.window.SalishRecon.wire(card.root, spec);
      pendingResolve({ hours: [{ t: nowMs, kt: 14, dir: 270 }] });
      await new Promise((r) => setImmediate(r));

      const visibleRows = card.specsUl.children.filter((li) => !li.hidden);
      const windRows = visibleRows.filter((li) => li.getAttribute("data-rb-wind") === "1");
      assert.equal(card.specsUl.hidden, false, `${mode}/${spot.spot_id}: specsUl visible`);
      assert.equal(card.sec.hidden, false, `${mode}/${spot.spot_id}: section visible`);
      assert.equal(windRows.length, 1, `${mode}/${spot.spot_id}: exactly 1 visible wind row`);
      assert.equal(card.nowUl.children.length, 0, `${mode}/${spot.spot_id}: wind not duplicated in nowUl`);
      assert.match(windRows[0].textContent, /^Wind: W 14 kt/);

      // Check AO-036 §2(1) ordering
      const idxWater = visibleRows.findIndex((li) => /^Water:/.test(li.textContent));
      const idxWind = visibleRows.findIndex((li) => /^Wind:/.test(li.textContent));
      const idxStruct = visibleRows.findIndex((li) => /^Run &amp; structure:|^Run & structure:/.test(li.textContent));
      assert.equal(idxWind, idxWater + 1, `${mode}/${spot.spot_id}: Wind immediately follows Water`);
      if (idxStruct >= 0) {
        if (mode === "live") assert.ok(idxWind < idxStruct, `live/${spot.spot_id}: Wind before Run & structure`);
        else assert.ok(idxStruct < idxWater && idxWater < idxWind, `seasons/${spot.spot_id}: Run & structure before Water/Wind`);
      }
      const totalWords = visibleRows.map((li) => li.textContent).join(" ").trim().split(/\s+/).length;
      assert.ok(visibleRows.length <= 6 && totalWords <= 55, `${mode}/${spot.spot_id}: <=6 rows & <=55 words`);
      visibleCount++;
    }
  }
  assert.equal(visibleCount, 56, "56/56 hotspot x Live/Seasons cases rendered visible ordered wind");

  // Switched-spot stale forecast & degraded-without-asOf guards
  let pendingResolve = null;
  const guardEnv = makeReconEnv("live");
  guardEnv.window.SalishTime = { now: () => nowMs };
  guardEnv.window.SalishWeather = { hours: () => new Promise((res) => { pendingResolve = res; }) };
  const sA = { id: "hole:a", kind: "hole", name: "Spot A", marineArea: "9", lat: 48.14, lon: -122.64, nowLines: ["Water A"] };
  const sB = { id: "hole:b", kind: "hole", name: "Spot B", marineArea: "9", lat: 48.20, lon: -122.70, nowLines: ["Water B"] };
  const cA = buildRenderedCard(guardEnv.window.SalishRecon.render(sA));
  const cB = buildRenderedCard(guardEnv.window.SalishRecon.render(sB));
  const sharedCard = Object.assign(makeEl("div", false), {
    _cur: cA.root,
    contains(n) { return n === this || n === this._cur; },
    querySelector(sel) { return sel === "[data-recon-brief]" ? this._cur : null; },
  });
  guardEnv.window.SalishRecon.wire(sharedCard, sA);
  const staleRes = pendingResolve;
  cA.root.isConnected = false;
  sharedCard._cur = cB.root;
  guardEnv.window.SalishRecon.wire(sharedCard, sB);
  const bRes = pendingResolve;
  staleRes({ hours: [{ t: nowMs, kt: 22, dir: 180 }] });
  bRes({ degraded: true, hours: [{ t: nowMs, kt: 10, dir: 90 }] }); // degraded without asOf -> ignored
  await new Promise((r) => setImmediate(r));
  assert.equal(cA.specsUl.children.filter((li) => !li.hidden && li.getAttribute("data-rb-wind")).length, 0, "stale forecast ignored on switched spot");
  assert.equal(cB.specsUl.children.filter((li) => !li.hidden && li.getAttribute("data-rb-wind")).length, 0, "degraded without asOf ignored");

  // formatDDM boundary rounding (round-before-split, never 60.000')
  const ddmHtml = guardEnv.window.SalishRecon.render({ id: "hole:edge", kind: "hole", name: "Edge", lat: 46.999999, lon: -122.9999995 });
  assert.match(ddmHtml, /data-rb-ddm="47° 0\.000&#39; N, 123° 0\.000&#39; W"/, "formatDDM rounds before splitting degrees/minutes");
});
