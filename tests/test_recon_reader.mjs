import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = name => readFileSync(new URL("../site/" + name, import.meta.url), "utf8");
const renderer = source("recon.js");
const reader = source("recon-reader.js");

function setup() {
  const document = { createElement() { return {}; }, head: { appendChild() {} } };
  const window = { addEventListener() {} };
  vm.runInNewContext(renderer, { document, window });
  return window;
}

test("each illustrated habitat points to the relevant lesson and preserves planner filters", () => {
  const win = setup();
  win.SalishPlan = { url: target => target.replace("#", "&month=jun#") };
  for (const [kind, area, art, chapter] of [
    ["hole", "7", "offshore", "coast"], ["hole", "8-2", "charter", "salt"],
    ["launch", "6", "charter", "coast"], ["pier", "10", "pier", "salt"],
    ["beach", "9", "tide", "salt"], ["river", "9", "seam", "rivers"],
    ["lake", "", "lake", "lakes"], ["reservoir", "", "lake", "lakes"]
  ]) {
    const html = win.SalishRecon.render({ kind, marineArea: area, name: "<Test>", lat: 47, lon: -122 });
    assert.ok(html.includes('alt="" src="./assets/field/' + art + '.webp"'));
    assert.ok(html.includes('href="./read.html?from_map=1&amp;month=jun#ch-' + chapter + '"'));
    assert.ok(html.includes("&lt;Test&gt;"));
    assert.match(html, /data-rb-wp=/);
    if (chapter === "lakes" || chapter === "rivers") {
      assert.doesNotMatch(html, /MLLW|MA 9|slack current/i);
    }
  }
});

test("a documented closure stays above seasonal information on the Canadian bank", () => {
  const bank = JSON.parse(source("data/hotspots.json")).spots.find(s => s.spot_id === "swiftsure-bank");
  const html = setup().SalishRecon.render({ kind: "hole", id: "hole:" + bank.spot_id, name: bank.name,
    summary: bank.summary, when: { links: bank.rules_links } });
  assert.ok(html.includes("#ch-coast"));
  assert.match(html, /Canadian waters/);
  assert.match(html, /Check DFO notices/);
  assert.ok(html.indexOf("Check DFO notices") < html.indexOf('data-slot="months"'));
});

test("live charts use the map station guard and real series_ft and series_kt arrays", () => {
  const win = setup();
  const now = Date.parse("2026-12-30T01:00:00Z");
  const first = "2026-12-30T00:45:00Z", last = "2026-12-30T01:15:00Z";
  const st = { name: "Local tide", series_ft: [[first, 4], [last, 6]] };
  const event = { type: "slack", time_utc: last };
  win.SalishTime = { now: () => now };
  win.SalishPredictions = { tides: { local: st }, currents: {
    P: { status: "ok", series_kt: [[first, -1.2], [last, 0]], events: [event] }
  } };
  win.SalishCurrentState = () => ({ phase: "ebb", nextSlack: event });
  win.SalishTide = { at(lat, lon, opts) {
    assert.equal(opts.maxNm, 15);
    assert.equal(opts.timeMs, now);
    return { id: "local", st, h: 5, name: st.name };
  } };
  const spec = { kind: "hole", name: "Test", marineArea: "9", lat: 47, lon: -122,
    currentStation: { id: "P", spot: "Local current", distance_nm: 1 } };
  const html = win.SalishRecon.render(spec);
  assert.match(html, /Local tide · 5.0 ft rising/);
  assert.match(html, /Local current · 0.6 kt ebb/);
  assert.equal((html.match(/class="rb-curve-svg"/g) || []).length, 2);
  win.SalishTide.at = () => null;
  assert.doesNotMatch(win.SalishRecon.render(spec), /Local tide/);
  win.SalishPredictions.__fromCache = true;
  assert.doesNotMatch(win.SalishRecon.render(spec), /class="rb-curve-svg"/);
});

test("a lesson click restores the public card and scrubber through same-tab history only", () => {
  const capture = {}, bubble = {};
  const href = "https://example.org/SalishTides/map";
  const location = { href, pathname: "/SalishTides/map", search: "", hash: "", reload() {} };
  const link = {
    get href() { return new URL(this.relative, href).href; },
    getAttribute(k) { return k === "data-rb-chapter" ? "salt" : this.relative; },
    setAttribute(k, v) { this.relative = v; }, hasAttribute() { return false; }
  };
  const document = { addEventListener(k, cb) { capture[k] = cb; }, querySelectorAll() { return [link]; } };
  const history = {
    state: { stMapCard: { kind: "place", id: "pier:Example" }, stMapCamera: { path: location.pathname } },
    replaceState(s) { this.state = s; }, pushState(s) { this.pushed = s; }
  };
  const baseMs = Date.now();
  const window = {
    addEventListener(k, cb) { bubble[k] = cb; },
    SalishTime: { live: () => true, now: () => baseMs + 7200000 },
    SalishTimeScrubber: {
      getState: () => ({ baseMs, offsetHours: 2, step: .5, targetMs: baseMs + 7200000 }),
      setOffset(hours, opts) { this.restored = hours; assert.equal(opts.baseMs, baseMs); }
    }
  };
  const run = () => vm.runInNewContext(reader, { document, window, history, location, URL });
  run();
  const e = { target: { closest: () => link }, preventDefault() { this.defaultPrevented = true; } };
  capture.click(e);
  assert.equal(history.pushed, undefined);
  assert.equal(e.defaultPrevented, undefined);
  assert.equal(link.href, "https://example.org/SalishTides/read.html?from_map=1#ch-salt");
  assert.equal(history.state.stMapCard.id, "pier:Example");
  assert.equal(history.state.stMapCamera.readingTime.offsetHours, 2);
  run();
  assert.equal(window.SalishTimeScrubber.restored, 2);
});
