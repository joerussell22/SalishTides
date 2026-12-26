import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("MAP-DRILL-01: entry-mode Spot Specs, Named Spots Here chips, Inspect/Use this area pill with >3km non-hijack guard, activity-split clusters", () => {
  const recon = read("site/recon.js");
  const overlays = read("site/overlays.js");
  const places = read("site/places.js");
  assert.match(recon, /data-entry-mode=/, "Spot Specs tracks entry mode (seasons vs live)");
  assert.match(recon, /id = "stAreaPill"/, "Inspect / Use this area pill mounted");
  assert.match(recon, /getZoom\(\) < 10\.5/, "z >= 10.5 threshold enforced");
  assert.match(recon, /haversineKm\([^)]*lastOpenPos\)\s*<=\s*3/, ">3 km non-hijack guard when Spot Specs is open");
  assert.match(recon, /Use this area: /, "Use this area label present when another spot is open");
  assert.match(overlays, /Named Spots Here/, "Marine Area card renders Named Spots Here chips");
  assert.match(overlays, /data-ma-spot=/, "Named Spots Here chips wire to SalishHotspots.open");
  assert.match(places, /ACTIVITY_KINDS/, "places.js splits cluster counts by active activity");
  assert.match(places, /salish:activity/, "places.js listens for activity changes");
  assert.ok(read("site/sw.js").includes('const SHELL = "st-shell-__BUILD__";'), "site/sw.js untouched");
});
