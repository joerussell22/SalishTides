// MAP-1a (#207) guard: the top command bar's activity -> layer table, its URL/localStorage state functions,
// and its two include lines in site/map.html. Zero dependencies. Run: node --test scripts/test_map_1a.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITE = path.join(ROOT, "site");
const require = createRequire(import.meta.url);
const M = require(path.join(SITE, "map-modes.js"));
const read = (f) => fs.readFileSync(path.join(SITE, f), "utf8");
const mapHtml = read("map.html");

// Every Layers-panel switch key the map really has: app.js layerKeyOf() = input id, else data-layer, else data-place.
// Static rows are in map.html; add-ons (overlays.js, hotspots.js, stocking.js, waters.js, soundings.js, ...) mount the rest.
function siteLayerKeys() {
  const keys = new Set();
  const files = [mapHtml, ...fs.readdirSync(SITE).filter((f) => f.endsWith(".js") && f !== "map-modes.js" && f !== "sw.js").map(read)];
  for (const src of files) {
    for (const m of src.matchAll(/<input\b[^>]*type="checkbox"[^>]*>/g)) {
      const tag = m[0];
      const id = /\bid="([^"]+)"/.exec(tag), dl = /\bdata-layer="([^"]+)"/.exec(tag), dp = /\bdata-place="([^"]+)"/.exec(tag);
      const k = (id && id[1]) || (dl && dl[1]) || (dp && dp[1]);
      if (k && /\bly-sw\b/.test(tag)) keys.add(k);
    }
  }
  return keys;
}

test("All by default and five specific activities; two views, Live by default", () => {
  assert.deepEqual(M.ACTIVITIES.map((a) => a.label), ["All", "Shore", "Boat", "Rivers & Lakes", "Crab", "Clam"]);
  assert.equal(M.DEFAULT_ACTIVITY, "all");
  assert.deepEqual(M.VIEWS.map((v) => v.id), ["live", "seasons"]);
  assert.deepEqual(M.VIEWS.map((v) => v.label), ["Live Now", "Species & Seasons"]);
  assert.equal(M.DEFAULT_VIEW, "live");
  assert.equal(M.ACT_KEY, "st_activity");
});

test("activity table: one entry per activity, and every layer key it names exists on the map", () => {
  const keys = siteLayerKeys();
  for (const k of ["roads", "depth", "currents", "launch", "pier", "beach", "maLayer", "shLayer", "hsLayer", "stLayer", "wLayer"]) {
    assert.ok(keys.has(k), `scanner should find ${k}`);
  }
  assert.deepEqual(Object.keys(M.LAYERS).sort(), M.ACTIVITIES.map((a) => a.id).sort());
  for (const [act, t] of Object.entries(M.LAYERS)) {
    for (const [k, v] of Object.entries(t)) {
      assert.ok(keys.has(k), `${act}: layer "${k}" is not a Layers-panel switch on the site`);
      assert.equal(typeof v, "boolean", `${act}.${k}`);
    }
  }
});

test("activity table follows the spec where the layer exists", () => {
  const L = M.LAYERS;
  // Rivers & Lakes hard-turns OFF saltwater lines, ocean currents and shellfish; never saltwater marks on fresh water.
  for (const k of ["maLayer", "currents", "shLayer", "depth", "launch", "pier", "beach"]) assert.equal(L.rivers[k], false, `rivers.${k}`);
  assert.equal(L.rivers.wLayer, true); assert.equal(L.rivers.stLayer, true);
  // Freshwater appears in All and Rivers & Lakes.
  for (const k of ["launch", "pier", "beach", "hsLayer", "stLayer", "wLayer", "currents", "wind"]) {
    assert.equal(L.all[k], true, "all." + k);
  }
  assert.equal(L.all.shLayer, false);
  for (const [id, preset] of Object.entries(L)) if (id !== "all") assert.ok(!("wind" in preset), id);
  for (const a of ["shore", "boat", "crab", "clam"]) { assert.equal(L[a].wLayer, false); assert.equal(L[a].stLayer, false); }
  // Shore: piers + beach access + Marine Areas; hides boat launches.
  assert.equal(L.shore.pier, true); assert.equal(L.shore.beach, true); assert.equal(L.shore.maLayer, true); assert.equal(L.shore.launch, false);
  // Boat: holes, launches, currents, depth, Marine Areas; hides walk-in clam beds.
  for (const k of ["hsLayer", "launch", "currents", "depth", "maLayer"]) assert.equal(L.boat[k], true, `boat.${k}`);
  assert.equal(L.boat.shLayer, false); assert.equal(L.boat.beach, false);
  // Crab: piers, launches, currents (pot drag), Marine Areas, depth lines.
  for (const k of ["pier", "launch", "currents", "maLayer", "depth"]) assert.equal(L.crab[k], true, `crab.${k}`);
  // Clam: public beaches + WA DOH shellfish closures.
  assert.equal(L.clam.beach, true); assert.equal(L.clam.shLayer, true);
  // The angler's own choices are never touched.
  for (const t of Object.values(L)) for (const k of ["roads", "wpLayer", "bdLayer", "sndLayer", "bands", "chart", "spNow"]) assert.ok(!(k in t), k);
});

test("layersFor returns a copy, and unknown activities fall back to All", () => {
  const a = M.layersFor("crab");
  a.pier = false;
  assert.equal(M.LAYERS.crab.pier, true);
  assert.deepEqual(M.layersFor("nonsense"), M.layersFor("all"));
});

test("readState: ?activity= wins, then Home's ?mode=, then localStorage, then All", () => {
  assert.deepEqual(M.readState("", null), { activity: "all", view: "live", fromUrl: false });
  assert.deepEqual(M.readState("?activity=crab", "clam"), { activity: "crab", view: "live", fromUrl: true });
  assert.deepEqual(M.readState("?mode=clam-beach", null), { activity: "clam", view: "live", fromUrl: true });
  assert.equal(M.readState("?mode=pier", null).activity, "shore");
  assert.equal(M.readState("?mode=boat&activity=rivers", null).activity, "rivers");
  assert.deepEqual(M.readState("", "rivers"), { activity: "rivers", view: "live", fromUrl: false });
  assert.equal(M.readState("?activity=bogus", "crab").activity, "crab");
  assert.equal(M.readState("?activity=bogus", "bogus").activity, "all");
  assert.equal(M.readState("?activity=RIVERS-LAKES").activity, "rivers");
});

test("readState: ?view=seasons, anything else is Live", () => {
  assert.equal(M.readState("?view=seasons").view, "seasons");
  assert.equal(M.readState("view=season").view, "seasons");
  assert.equal(M.readState("?view=live").view, "live");
  assert.equal(M.readState("?view=whatever").view, "live");
});

test("writeSearch keeps other parameters, writes activity, leaves the default view out", () => {
  assert.equal(M.writeSearch("", { activity: "boat", view: "live" }), "?activity=boat");
  assert.equal(M.writeSearch("?target=coho&month=sep", { activity: "clam", view: "seasons" }), "?target=coho&month=sep&activity=clam&view=seasons");
  assert.equal(M.writeSearch("?activity=crab&view=seasons&area=edmonds", { activity: "crab", view: "live" }), "?activity=crab&area=edmonds");
  assert.equal(M.writeSearch("?x=1", { activity: "nope", view: "nope" }), "?x=1");
});

test("round trip: what writeSearch writes, readState reads back", () => {
  for (const a of M.ACTIVITIES) for (const v of M.VIEWS) {
    const s = M.writeSearch("?skill=pro", { activity: a.id, view: v.id });
    const back = M.readState(s, null);
    assert.equal(back.activity, a.id); assert.equal(back.view, v.id); assert.equal(back.fromUrl, true);
  }
});

test("map.html includes the bar's CSS and JS once each, JS after app.js", () => {
  const css = mapHtml.match(/<link rel="stylesheet" href="\.\/map-modes\.css">/g) || [];
  const js = mapHtml.match(/<script src="\.\/map-modes\.js"[^>]*><\/script>/g) || [];
  assert.equal(css.length, 1); assert.equal(js.length, 1);
  assert.ok(mapHtml.indexOf("./map-modes.js") > mapHtml.indexOf('src="./app.js"'));
  for (const f of ["index.html", "home.html"]) {
    if (fs.existsSync(path.join(SITE, f))) assert.ok(!read(f).includes("map-modes"), `${f} must not load the map bar`);
  }
});

test("budget and fences: under 15 KB each, no network in modes, offline shell, focus ring and 44 px targets", () => {
  const js = read("map-modes.js"), css = read("map-modes.css");
  assert.ok(Buffer.byteLength(js) < 15 * 1024, `map-modes.js is ${Buffer.byteLength(js)} B`);
  assert.ok(Buffer.byteLength(css) < 15 * 1024);
  assert.ok(!/\bfetch\(|XMLHttpRequest|serviceWorker/.test(js));
  for (const ext of ["js","css"]) assert.ok(read("sw.js").includes("./map-modes." + ext));
  assert.match(css, /--st-focus-ring/);
  assert.match(css, /min-height:44px/); assert.match(css, /min-width:44px/);
  assert.match(css, /--st-panel-moss,#3A4C46/); assert.match(css, /--st-board-elevated,#0F1622/);
  assert.match(js, /"radiogroup"/); assert.match(js, /aria-checked/); assert.match(js, /ArrowRight/);
});

// Exercise the real clock and view switch. A test explicitly delivers each calendar
// mutation after the action, just as the browser does for aria-expanded changes.
function clockPage(search = "", initial = null) {
  const events = {}, writes = [], dialogs = [];
  const node = () => ({ appendChild() {}, setAttribute() {}, getAttribute() {}, addEventListener() {}, querySelector: () => ({}) });
  let expanded = false, changed;
  const button = {
    getAttribute: key => key === "aria-expanded" ? String(expanded) : null,
    click() { if (expanded) w.SalishRuns.close(); else w.SalishRuns.open(); }
  };
  const listen = (key, fn) => { events[key] = fn; };
  const location = { search, pathname: "/map", hash: "" };
  const w = {
    URLSearchParams, location, addEventListener: listen, dispatchEvent(e) { events[e.type]?.(e); },
    CustomEvent: class { constructor(type, opts) { this.type = type; this.detail = opts.detail; } },
    history: { state: initial, replaceState(state) { this.state = state; },
      pushState(state, _, url) { this.state = state; writes.push(url); location.search = url.slice(location.pathname.length); } },
    document: { addEventListener: listen, body: node(), createElement: node, querySelector: () => null,
      documentElement: { ...node(), classList: { toggle() {} } }, getElementById: id => id === "runsBtn" ? button : null },
    MutationObserver: class { constructor(fn) { this.observe = el => { if (el === button) changed = fn; }; } }
  };
  w.self = w.window = w;
  vm.runInNewContext(read("time.js") + "\n" + read("map-modes.js"), w);
  return {
    clock: w.SalishTime, scrub: w.SalishTimeScrubber, modes: w.SalishModes, writes, dialogs,
    ready() {
      w.SalishRuns = {
        open() { dialogs.push("open"); expanded = true; },
        close() { dialogs.push("close"); expanded = false; }
      };
      events["salishruns:ready"]();
    },
    dismiss() { w.SalishRuns.close(); changed(); },
    flush() { changed(); },
    entry() { return w.history.state; },
    restore(state) { w.history.state = state; events.popstate({ state }); changed(); },
    pop(view) { this.restore({ stModes: { activity: "boat", view } }); }
  };
}

test("restoring an exact forecast never pushes a new route or replaces the chart selection", () => {
  const at = Date.now() + 1234567, stMapCard = {kind:"water",id:"ballinger-lake"};
  const page = clockPage("?spot=water%3Aballinger-lake&date=2028-02-29&at="+at,{stMapCard});
  page.ready();
  page.scrub.restore(at);
  page.flush();
  assert.equal(page.clock.now(),at);
  assert.equal(page.modes.get().view,"seasons");
  assert.equal(page.entry().stModes.at,at);
  assert.equal(page.entry().stMapCard,stMapCard);
  assert.deepEqual(page.writes,[]);
  assert.deepEqual(page.dialogs,[]);
});

test("a planned month survives See on map, can reopen and returns to now in one action", () => {
  const p = clockPage("?target=coho");
  p.ready();
  p.modes.setView("seasons");
  p.flush();
  const date = p.clock.fromPT(p.clock.pt(Date.now()).y + 1, 8, 15, 12, 0);
  p.clock.set(date);
  p.dismiss();
  assert.equal(p.modes.get().view, "seasons");
  assert.equal(p.clock.now(), date);
  assert.deepEqual(p.dialogs, ["open", "close"]);
  p.modes.setView("seasons");
  p.flush();
  assert.deepEqual(p.dialogs, ["open", "close", "open"]);
  p.modes.setView("live");
  p.flush();
  assert.equal(p.clock.live(), true);
  assert.equal(p.modes.get().view, "live");
  assert.deepEqual(p.dialogs, ["open", "close", "open", "close"]);
  assert.equal(p.writes.length, 2);
  assert.ok(p.writes.every(url => url.includes("target=coho")));
});

test("scrubbing never opens Runs, and Back and Forward never write new history", () => {
  const p = clockPage();
  p.clock.set(Date.now() + 86400000);
  p.clock.set(Date.now() + 90000000);
  p.ready();
  assert.deepEqual(p.dialogs, []);
  assert.equal(p.modes.get().view, "seasons");
  assert.equal(p.writes.length, 1);
  p.pop("live");
  assert.equal(p.clock.live(), true);
  p.pop("seasons");
  p.pop("live");
  assert.deepEqual(p.dialogs, ["open", "close"]);
  assert.equal(p.writes.length, 1);
});

test("a Seasons link waits for Runs and honors an early Live Now choice", () => {
  const link = clockPage("?view=seasons");
  link.ready();
  link.flush();
  assert.deepEqual(link.dialogs, ["open"]);
  link.dismiss();
  assert.equal(link.modes.get().view, "live");
  const cancelled = clockPage("?view=seasons");
  cancelled.modes.setView("live");
  cancelled.ready();
  assert.deepEqual(cancelled.dialogs, []);
});

test("Back restores the chosen month on the map, Forward returns to live, reload preserves the plan", () => {
  const p = clockPage("?target=coho");
  p.ready();
  p.modes.setView("seasons");
  p.flush();
  const at = p.clock.fromPT(p.clock.pt(Date.now()).y + 1, 8, 15, 12, 0);
  p.clock.set(at - 3600000);
  p.clock.set(at);
  p.dismiss();
  const planned = p.entry();
  p.modes.setView("live");
  p.flush();
  const live = p.entry();
  assert.equal(p.clock.live(), true);
  p.restore(planned);
  assert.equal(p.clock.now(), at);
  assert.equal(p.modes.get().view, "seasons");
  assert.deepEqual(p.dialogs, ["open", "close"]);
  p.restore(live);
  assert.equal(p.clock.live(), true);
  assert.equal(p.modes.get().view, "live");
  assert.deepEqual(p.writes, ["/map?target=coho&activity=all&view=seasons", "/map?target=coho&activity=all"]);
  const reload = clockPage("?target=coho&activity=all&view=seasons", planned);
  reload.ready();
  assert.equal(reload.clock.now(), at);
  assert.deepEqual(reload.dialogs, []);
});

test("mode updates preserve camera metadata only on its own entry", () => {
  const p = clockPage("?view=seasons", { stMapCamera: { zoom: 10 } });
  p.ready();
  p.clock.set(Date.now() + 86400000);
  assert.equal(p.entry().stMapCamera?.zoom, 10);
  p.modes.setView("live");
  assert.equal(p.entry().stMapCamera, undefined);
});

test("both Back to now controls have 44px targets", () => {
  for (const selector of [".tm-pill button{", ".tm-cardbar button{"]) {
    assert.match(read("today.js").split(selector)[1].split("}")[0], /min-height:44px/);
  }
});
