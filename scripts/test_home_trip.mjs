import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = p => fs.readFileSync(root + "site/" + p, "utf8");
test("each regional reference agrees with the unique area on named, tagged places", () => {
  const places = JSON.parse(read("data/places.geojson")).features;
  const marine = vm.runInNewContext("(" + read("home-trip.js").match(/var marine = (\{[^;]+\});/)[1] + ")");
  const slugs = Array.from(read("index.html").matchAll(/option value="([^"]+)" data-lon/g), m => m[1]);
  assert.deepEqual(Object.keys(marine).sort(), slugs.sort());
  for (const slug of slugs) {
    const tags = places.map(p => p.properties).filter(p => {
      const name = p.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
      return (name === slug || name.startsWith(slug + "-")) && p.marine_area;
    }).map(p => +p.marine_area);
    assert.deepEqual([...new Set(tags)], [marine[slug]], slug);
  }
});

test("real Home clicks keep the selected trip separate from current conditions", () => {
  const run = spawnSync(process.platform === "win32" ? "python" : "python3", ["scripts/home_trip_clicks.py"], {cwd:root, encoding:"utf8", timeout:100000});
  if (run.stdout) console.log(run.stdout.trim());
  assert.equal(run.status, 0, run.stderr || String(run.error));
});
