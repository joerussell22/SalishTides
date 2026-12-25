import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { execFileSync } from "node:child_process";

const ROOT = path.resolve(import.meta.dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("hotspots source & built JSON use split depth_unit schema with zero legacy prime_depth_band_ft_mllw", () => {
  const built = JSON.parse(read("site/data/hotspots.json"));
  const all = [];
  for (const s of built.spots) {
    all.push(s);
    for (const sh of s.sub_holes || []) all.push(sh);
  }
  assert.ok(all.length >= 28, "expected all hotspots + sub-holes");

  const byId = Object.fromEntries(all.map((h) => [h.spot_id, h]));
  for (const h of all) {
    assert.equal("prime_depth_band_ft_mllw" in h, false, `${h.spot_id} must not carry legacy prime_depth_band_ft_mllw`);
    if (h.prime_depth_band) {
      assert.ok(
        ["ft_mllw_noaa", "ft_sounder_wdfw", "ft_sounder_guide"].includes(h.depth_unit),
        `${h.spot_id} has valid depth_unit (${h.depth_unit})`
      );
      if (/band from wdfw/i.test(h.depth_source || "")) {
        assert.equal(h.depth_unit, "ft_sounder_wdfw", `${h.spot_id} WDFW band must be ft_sounder_wdfw`);
      }
    }
  }
  // Spot-check canonical WDFW vs NOAA classifications
  assert.equal(byId["admiralty-bay"].depth_unit, "ft_sounder_wdfw");
  assert.equal(byId["hoko-flats"].depth_unit, "ft_sounder_wdfw");
  assert.equal(byId["pillar-point-ridges"].depth_unit, "ft_sounder_wdfw");
  assert.equal(byId["possession-point"].depth_unit, "ft_mllw_noaa");
  assert.equal(byId["hein-bank"].depth_unit, "ft_mllw_noaa");
  assert.equal(byId["center-reef"].depth_unit, "ft_sounder_guide");
  assert.equal(byId["swiftsure-bank"].prime_depth_band, null);
  assert.equal(byId["swiftsure-bank"].depth_unit, null);
});

test("species built JSON classifies every WDFW depth band as ft_sounder_wdfw and never ft_mllw_noaa", () => {
  const built = JSON.parse(read("site/data/species.json"));
  let wdfwCount = 0;
  for (const [id, g] of Object.entries(built.species)) {
    const srcs = Object.fromEntries((g.sources || []).map((s) => [s.n, s]));
    for (const d of g.depth || []) {
      const hasNum = typeof d.min_ft === "number" || typeof d.max_ft === "number";
      if (!hasNum) continue;
      assert.ok(
        ["ft_mllw_noaa", "ft_sounder_wdfw", "ft_sounder_guide"].includes(d.depth_unit),
        `${id}/${d.label} has valid depth_unit`
      );
      const ids = Array.isArray(d.source) ? d.source : [d.source];
      const isWdfw = ids.some((n) => /wdfw/i.test(`${srcs[n]?.url || ""} ${srcs[n]?.title || ""}`));
      if (isWdfw) {
        wdfwCount++;
        assert.equal(d.depth_unit, "ft_sounder_wdfw", `${id}/${d.label} WDFW band must be ft_sounder_wdfw`);
      }
      assert.notEqual(d.depth_unit, "ft_mllw_noaa", `${id}/${d.label} is not a NOAA chart depth`);
    }
  }
  assert.ok(wdfwCount >= 8, `expected >= 8 WDFW species depth bands, saw ${wdfwCount}`);
});

test("species.js prints 'ft (WDFW sounder depth)' for WDFW ranges and never 'ft MLLW' for WDFW/guide ranges", () => {
  const speciesData = JSON.parse(read("site/data/species.json"));
  const speciesSrc = read("site/species.js");
  const mkEl = () => ({
    style: {},
    classList: { add() {}, remove() {}, toggle() {} },
    setAttribute() {},
    getAttribute() { return null; },
    querySelector() { return mkEl(); },
    querySelectorAll() { return []; },
    addEventListener() {},
    appendChild() {},
    children: [],
  });
  const head = { appendChild() {} };
  const body = { appendChild() {} };
  const sandbox = {
    window: {},
    document: {
      head,
      body,
      readyState: "complete",
      createElement: mkEl,
      getElementById() { return null; },
      querySelector() { return null; },
      querySelectorAll() { return []; },
      addEventListener() {},
    },
    localStorage: { getItem() { return null; }, setItem() {} },
    fetch: async () => ({ ok: true, json: async () => speciesData }),
    CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o?.detail; } },
    console,
    Math,
    Date,
    Number,
    String,
    Array,
    Object,
    Promise,
    JSON,
    Infinity,
    isFinite,
    setTimeout,
    clearTimeout,
    requestAnimationFrame: () => {},
    addEventListener() {},
  };
  sandbox.window = sandbox;
  sandbox.window.fetchOnce = async () => speciesData;
  vm.runInNewContext(speciesSrc, sandbox);
  const S = sandbox.SalishSpecies;
  assert.ok(S, "SalishSpecies exported");

  // Load species data and check depthSummary across all species
  return S.load().then(() => {
    for (const id of Object.keys(speciesData.species)) {
      const sum = S.depthSummary(id);
      assert.doesNotMatch(sum, /MLLW/i, `${id} depthSummary must not label non-NOAA bands as MLLW (got ${sum})`);
    }
    assert.match(speciesSrc, /ft \(WDFW sounder depth\)/, "species.js formats WDFW ranges as 'ft (WDFW sounder depth)'");
    assert.doesNotMatch(speciesSrc, /near_bottom\s*\?\s*" ft MLLW"/, "species.js no longer maps near_bottom blindly to ft MLLW");
  });
});

test("hotspots.js, recon.js, map.html, depth.js, and discover.js reserve 'ft MLLW' for NOAA chart depths", () => {
  const hs = read("site/hotspots.js");
  const recon = read("site/recon.js");
  const mapHtml = read("site/map.html");
  const depthJs = read("site/depth.js");
  const discoverJs = read("site/discover.js");

  assert.doesNotMatch(hs, /prime_depth_band_ft_mllw/, "hotspots.js retired prime_depth_band_ft_mllw");
  assert.match(hs, /ft \(WDFW sounder depth\)/, "hotspots.js prints 'ft (WDFW sounder depth)' for WDFW bands");
  assert.match(hs, /u === "ft_mllw_noaa"/, "hotspots.js reserves ft MLLW for ft_mllw_noaa");
  assert.match(recon, /opts\.depthUnit === "ft_mllw_noaa"/, "recon.js band plate only prints MLLW for ft_mllw_noaa");
  assert.match(recon, /ft \(WDFW sounder depth\)/, "recon.js band plate supports WDFW sounder depth");
  assert.match(mapHtml, /<b>Depth bands<\/b><small>Follows fish · NOAA ft MLLW<\/small>/, "Follows fish layer explicitly labels NOAA ft MLLW");
  assert.match(mapHtml, /<b>Depth contours<\/b><small>60\/120\/300 ft MLLW · 30 ft close · NOAA<\/small>/, "Depth contours explicitly labels NOAA ft MLLW");
  assert.match(depthJs, /NOAA OCS BlueTopo, NOAA ENC shoreline \(ft MLLW\)/, "depth.js attribution cites NOAA ft MLLW");
  assert.match(discoverJs, /NOAA ft MLLW depth bands/, "discover.js empty-map hint distinguishes NOAA ft MLLW depth bands");
  assert.ok(read("site/sw.js").includes('const SHELL = "st-shell-__BUILD__";'), "site/sw.js untouched");
});

test("check_data.py rejects any WDFW-sourced depth labelled MLLW", () => {
  const pyCode = `
import sys
sys.path.insert(0, r"${path.join(ROOT, "scripts")}")
import check_data

bad_hs = {
  "spot_id": "test-bad-wdfw",
  "prime_depth_band": [90, 150],
  "depth_unit": "ft_mllw_noaa",
  "depth_source": "Band from WDFW (90-150 ft). Checked on NOAA ENC."
}
p1 = check_data.check_hotspot_obj(bad_hs, "test")
assert p1, "expected hotspot guard to reject WDFW band labelled ft_mllw_noaa"

bad_sp = {
  "id": "halibut",
  "sources": [{"n": 1, "title": "WDFW Marine Area 9", "url": "https://wdfw.wa.gov/fishing/locations/marine-areas/admiralty-inlet"}],
  "depth": [{"label": "Admiralty Bay", "min_ft": 90, "max_ft": 150, "near_bottom": True, "depth_unit": "ft_mllw_noaa", "source": 1}]
}
p2 = check_data.check_species_doc(bad_sp, "test")
assert p2, "expected species guard to reject WDFW depth labelled ft_mllw_noaa"

bad_sp_text = {
  "id": "halibut",
  "sources": [{"n": 1, "title": "WDFW Marine Area 9", "url": "https://wdfw.wa.gov/fishing/locations/marine-areas/admiralty-inlet"}],
  "depth": [{"label": "Admiralty Bay MLLW", "min_ft": 90, "max_ft": 150, "near_bottom": True, "depth_unit": "ft_sounder_wdfw", "source": 1}]
}
p3 = check_data.check_species_doc(bad_sp_text, "test")
assert p3, "expected species guard to reject MLLW in WDFW depth label/text"
print("GUARD_OK")
`;
  const out = execFileSync("python", ["-c", pyCode], { encoding: "utf8" });
  assert.match(out, /GUARD_OK/);
});
