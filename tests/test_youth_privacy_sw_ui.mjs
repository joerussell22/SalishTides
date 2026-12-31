import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { spawnSync } from "node:child_process";

const ROOT = path.resolve(import.meta.dirname, "..");

test("youth privacy Python guard suite passes (synthetic positive/negative/drift/redaction)", () => {
  const py = process.platform === "win32" ? "python" : "python3";
  const res = spawnSync(py, ["-B", path.join(ROOT, "tests", "test_youth_privacy_guard.py")], {
    cwd: ROOT,
    encoding: "utf8",
  });
  assert.equal(res.status, 0, (res.stderr || res.stdout || "python guard failed").slice(0, 1200));
});

test("site/derbies.js renders nameless/noteless youth rows as Youth winner and preserves adults", async () => {
  const src = fs.readFileSync(path.join(ROOT, "site", "derbies.js"), "utf8");
  const els = new Map();
  const mkEl = (id) => ({
    id,
    value: "",
    textContent: "",
    innerHTML: "",
    hidden: false,
    open: false,
    dataset: {},
    children: [],
    setAttribute() {},
    appendChild(c) { this.children.push(c); return c; },
    contains() { return false; },
    querySelector() { return { focus() {} }; },
    scrollIntoView() {},
    focus() {},
  });
  for (const id of [
    "monthFilter", "speciesFilter", "familyBtn", "starterBtn", "planBtn", "resetBtn",
    "planCount", "pastSummary", "pastList", "pastFold", "planNote", "planBreakdown",
    "derbyCount", "calendarList", "recordsBody", "creelBody", "quotaBody",
    "wdfwSummary", "wdfwList",
  ]) {
    els.set(id, mkEl(id));
  }
  const synthDerbies = [
    {
      id: "synth-classic",
      name: "Synthetic Classic",
      status: "2027 confirmed",
      dates: "June 12, 2027",
      year: 2027,
      location_town: "Seattle, WA",
      water_body: "Puget Sound",
      target_species: "Chinook",
      official_website: "https://example.org/derbies/synth-classic",
      sources: ["https://example.org/derbies/synth-classic"],
      date_checked: "2026-06-01",
    },
  ];
  const synthWinners = [
    {
      derby_id: "synth-classic",
      year: 2026,
      division: "youth",
      place: "1st",
      species: "Rainbow trout",
      weight_lb: 4.2,
      prize: "$100 gift card",
      source_url: "https://example.org/derbies/synth-classic",
      date_checked: "2026-06-01",
    },
    {
      derby_id: "synth-classic",
      year: 2026,
      division: "youth",
      place: "2nd",
      species: "Kokanee",
      weight_lb: null,
      length_in: 14.5,
      ranked_by: "length",
      prize: null,
      source_url: "https://example.org/derbies/synth-classic",
      date_checked: "2026-06-01",
    },
    {
      derby_id: "synth-classic",
      year: 2026,
      division: "adult",
      place: "1st",
      name: "SYNTH_ADULT_OMEGA",
      species: "Chinook",
      weight_lb: 21.4,
      prize: "$5,000",
      source_url: "https://example.org/derbies/synth-classic",
      date_checked: "2026-06-01",
    },
  ];
  const doc = {
    getElementById: (id) => els.get(id) || null,
    createElement: (tag) => mkEl(tag),
    addEventListener() {},
    querySelector: () => null,
    querySelectorAll: () => [],
  };
  const win = {
    document: doc,
    location: { hash: "" },
    history: { state: null, replaceState() {} },
    localStorage: { getItem: () => null, setItem() {} },
    addEventListener() {},
    setTimeout,
    fetch: async (p) => {
      const data = p.includes("derbies.json")
        ? synthDerbies
        : p.includes("winners.json")
          ? synthWinners
          : p.includes("wdfw_contests.json")
            ? []
            : { state_records: [], creel_estimates: [], season_vs_quota: [] };
      return { ok: true, status: 200, json: async () => data };
    },
  };
  vm.runInNewContext(src, { window: win, document: doc, location: win.location, history: win.history, localStorage: win.localStorage, fetch: win.fetch, setTimeout });
  await new Promise((r) => setTimeout(r, 25));
  const html = els.get("calendarList").innerHTML;
  assert.match(html, /2026 · 1st: Youth winner/);
  assert.match(html, /2026 · 2nd: Youth winner/);
  assert.match(html, /Placed by length/);
  assert.match(html, /14\.5 in/);
  assert.match(html, /SYNTH_ADULT_OMEGA/);
  assert.doesNotMatch(html, /undefined/);
});

test("site/sw.js cached-upgrade purges legacy st-shell-* buckets containing stale winners.json", async () => {
  const swRaw = fs.readFileSync(path.join(ROOT, "site", "sw.js"), "utf8");
  assert.match(swRaw, /const SHELL = "st-shell-__BUILD__";/);
  assert.doesNotMatch(swRaw, /data\/derbies\/winners\.json/);

  for (const scopePath of ["/", "/SalishTides/"]) {
    const scopeSuffix = scopePath === "/" ? "" : ":" + encodeURIComponent(scopePath);
    const oldBucket = "st-shell-old00001" + scopeSuffix;
    const otherScopeBucket = "st-shell-old00001" + (scopePath === "/" ? ":%2FOtherApp%2F" : "");
    const staleUrl = `https://example.org${scopePath}data/derbies/winners.json`;
    const buckets = new Map([
      [oldBucket, new Map([[staleUrl, new Response(JSON.stringify([{ name: "SYNTH_STALE_CACHED_YOUTH" }]), { status: 200, headers: { "content-type": "application/json" } })]])],
      [otherScopeBucket, new Map([["https://example.org/other/x.json", new Response("{}", { status: 200 })]])],
    ]);
    const mkCache = (name) => ({
      async put(k, v) { if (!buckets.has(name)) buckets.set(name, new Map()); buckets.get(name).set(typeof k === "string" ? k : k.url, v); },
      async match(k) { const m = buckets.get(name); return m ? m.get(typeof k === "string" ? k : k.url) || null : null; },
      async delete(k) { const m = buckets.get(name); return m ? m.delete(typeof k === "string" ? k : k.url) : false; },
    });
    const caches = {
      async open(n) { if (!buckets.has(n)) buckets.set(n, new Map()); return mkCache(n); },
      async keys() { return Array.from(buckets.keys()); },
      async delete(n) { return buckets.delete(n); },
    };
    const listeners = {};
    let onlineMode = false;
    const stampedSw = swRaw.replace("st-shell-__BUILD__", "st-shell-new00002");
    const sandbox = {
      self: {
        location: new URL(`https://example.org${scopePath}sw.js`),
        registration: { scope: `https://example.org${scopePath}` },
        addEventListener(ev, fn) { listeners[ev] = fn; },
        skipWaiting: async () => {},
        clients: { claim: async () => {} },
      },
      location: new URL(`https://example.org${scopePath}sw.js`),
      caches,
      URL,
      Request,
      Response,
      Headers,
      AbortController,
      setTimeout,
      clearTimeout,
      fetch: async (req) => {
        const u = typeof req === "string" ? req : req.url;
        if (!onlineMode && u.includes("winners.json")) throw new Error("offline");
        if (u.includes("winners.json")) {
          return new Response(JSON.stringify([{ division: "youth", place: "1st" }]), { status: 200, headers: { "content-type": "application/json" } });
        }
        return new Response("ok", { status: 200, headers: { "content-type": "text/plain" } });
      },
    };
    vm.runInNewContext(stampedSw, sandbox);
    const waitList = [];
    const mkEvt = (extra) => ({ ...extra, waitUntil(p) { waitList.push(p); }, respondWith(p) { this._resp = p; } });
    const inst = mkEvt({});
    listeners.install(inst);
    await Promise.all(waitList.splice(0));
    const act = mkEvt({});
    listeners.activate(act);
    await Promise.all(waitList.splice(0));

    assert.equal(buckets.has(oldBucket), false, `Old bucket ${oldBucket} must be purged on activate`);
    assert.equal(buckets.has(otherScopeBucket), true, `Unrelated scope bucket ${otherScopeBucket} must stay untouched`);
    const offEvt = mkEvt({ request: new Request(staleUrl, { method: "GET" }) });
    listeners.fetch(offEvt);
    const offResp = await offEvt._resp;
    assert.equal(offResp.status, 503);
    assert.doesNotMatch(await offResp.text(), /SYNTH_STALE_CACHED_YOUTH/);

    onlineMode = true;
    const onEvt = mkEvt({ request: new Request(staleUrl, { method: "GET" }) });
    listeners.fetch(onEvt);
    const onResp = await onEvt._resp;
    await Promise.all(waitList.splice(0));
    assert.equal(onResp.status, 200);
    const onText = await onResp.text();
    assert.doesNotMatch(onText, /SYNTH_STALE_CACHED_YOUTH/);
    assert.match(onText, /"division":"youth"/);
  }
});
