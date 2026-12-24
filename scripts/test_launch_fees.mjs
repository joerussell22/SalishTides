// Unit test for launch fee classification across every launch in launch_details.json & places.geojson.
// Run: node --test scripts/test_launch_fees.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const placesJs = fs.readFileSync(path.join(ROOT, "site", "places.js"), "utf8");
const launchDetails = JSON.parse(fs.readFileSync(path.join(ROOT, "site", "data", "launch_details.json"), "utf8")).launches;
const placesGeo = JSON.parse(fs.readFileSync(path.join(ROOT, "site", "data", "places.geojson"), "utf8")).features;

const ctx = {
  window: { addEventListener() {} },
  document: { head: { appendChild() {} }, createElement: () => ({}), addEventListener() {} },
  console
};
ctx.window.window = ctx.window;
vm.createContext(ctx);
vm.runInContext(placesJs, ctx);
const classify = ctx.window.SalishPlaces.classifyLaunchFee;

const pByName = Object.fromEntries(
  placesGeo.filter(f => f.properties?.kind === "launch").map(f => [f.properties.name, f.properties])
);

test("classifyLaunchFee never mislabels paid or unpublished launches as free, or $0 as paid", () => {
  const byName = Object.fromEntries(Object.values(launchDetails).map(d => [d.name, d]));
  const check = (name, expected) => {
    const d = byName[name];
    assert.ok(d, `launch not found: ${name}`);
    assert.equal(classify(d.fee, pByName[name]?.fee), expected, `${name}: fee=${JSON.stringify(d.fee)}`);
  };
  check("Mats Mats Bay Boat Launch", "paid");
  check("Port Townsend Boat Haven", "paid");
  check("Shilshole Bay Marina", "paid");
  check("Olalla Boat Launch", "free");
  check("Hall Road End Boat Launch", "free");
  check("Seacrest Park", "free");
  check("Port Orchard Waterfront - Boat Launch/Marina", "");
  check("Water Street Boat Launch", "");
  check("Miller Bay Boat Launch", "");
  check("Jenson Point Park", "");
  check("Lion Park", "");
  check("North Quilicene Harbor", "");
  check("Northwest Maritime Center", "");
  check("Keyport Boat Launch", "");
  check("Keyport County Park", "");
  check("Arcadia Boat Launch", "");
  check("Illahee State Park", "pass");
});

test("every launch in launch_details.json obeys strict fee classification invariants", () => {
  for (const d of Object.values(launchDetails)) {
    const p = pByName[d.name] || {};
    const cls = classify(d.fee, p.fee);
    const fee = String(d.fee || "");
    if (cls === "free") {
      assert.equal(/\$(?!0(?:\.00)?\b)\d|pass required|fee charged/i.test(fee) && !/^hand-carry/i.test(fee), false, `${d.name} labeled free despite: ${fee}`);
    }
    if (cls === "paid") {
      assert.equal(/^\$0\b|^free\b|no fee listed|not published/i.test(fee), false, `${d.name} labeled paid despite: ${fee}`);
    }
  }
});
