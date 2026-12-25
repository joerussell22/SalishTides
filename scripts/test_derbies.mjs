// Zero-dependency unit tests for Field Book derby record matching (Run 3 lane R3-D).
// Run: node --test scripts/test_derbies.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readJson = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, "site", "data", "derbies", p), "utf8"));
const derbies = readJson("derbies.json");
const records = readJson("records.json").state_records;

const sandbox = { window: {}, document: { getElementById: () => null }, localStorage: { getItem: () => null } };
vm.runInNewContext(fs.readFileSync(path.join(ROOT, "site", "derbies.js"), "utf8"), sandbox);
const { matchExactRecords: rawMatch, recordNoteHtml } = sandbox.window.SalishDerbies;
const matchExactRecords = (d, r) => Array.from(rawMatch(d, r));
const byId = (id) => derbies.find((d) => d.id === id);

test("Bonaparte matches exact species (rainbow trout + kokanee + smallmouth bass) and never guesses largemouth bass", () => {
  const d = byId("bonaparte-lake-ice-derby");
  assert.ok(d, "bonaparte-lake-ice-derby exists");
  const species = matchExactRecords(d, records).map((r) => r.species);
  assert.deepEqual(species, ["Rainbow trout", "Kokanee", "Smallmouth bass"]);
  const html = recordNoteHtml(d, records);
  assert.match(html, /class="fb-pin/);
  assert.match(html, /Smallmouth bass/);
  assert.match(html, /Rainbow trout/);
  assert.match(html, /Kokanee.*6\.25 lb/);
  assert.doesNotMatch(html, /Largemouth bass/);
});

test("kokanee derbies pin the verified WDFW kokanee state record (6.25 lb, Lake Roosevelt, 2003)", () => {
  const d = byId("lake-stevens-kokanee-derby");
  assert.ok(d, "lake-stevens-kokanee-derby exists");
  const matches = matchExactRecords(d, records);
  assert.deepEqual(matches.map((r) => r.species), ["Kokanee"]);
  assert.equal(matches[0].weight_lb, 6.25);
  const html = recordNoteHtml(d, records);
  assert.match(html, /6\.25 lb/);
  assert.match(html, /Clarence F\. Rief/);
});

test("Molson ('Trout (per WDFW calendar)') shows no record pin and only the WDFW records link", () => {
  const d = byId("molson-ice-fishing-derby");
  assert.ok(d, "molson-ice-fishing-derby exists");
  assert.deepEqual(matchExactRecords(d, records), []);
  const html = recordNoteHtml(d, records);
  assert.doesNotMatch(html, /fb-pin/);
  assert.match(html, /href="#recHeading"/);
  assert.match(html, /WDFW state records/);
});

test("generic 'Bass' (Northwest Bass circuit) shows no record pin and only the WDFW records link", () => {
  const d = byId("northwest-bass-circuit");
  assert.ok(d, "northwest-bass-circuit exists");
  assert.equal(d.target_species, "Bass");
  assert.deepEqual(matchExactRecords(d, records), []);
  const html = recordNoteHtml(d, records);
  assert.doesNotMatch(html, /fb-pin/);
  assert.doesNotMatch(html, /Largemouth|Smallmouth/);
  assert.match(html, /href="#recHeading"/);
});

test("generic 'Trout' and missing species show no record pin and only the WDFW records link", () => {
  for (const target_species of ["Trout", "trout", "", null]) {
    const d = { id: "generic-test", location_town: "Seattle", water_body: "Lake Washington", target_species };
    assert.deepEqual(matchExactRecords(d, records), []);
    const html = recordNoteHtml(d, records);
    assert.doesNotMatch(html, /fb-pin/);
    assert.match(html, /href="#recHeading"/);
  }
});

test("non-WA waters (Lake Coeur d'Alene, Idaho) show neither a WA record pin nor a WDFW records link", () => {
  const d = byId("big-one-derby-cda");
  assert.ok(d, "big-one-derby-cda exists");
  assert.deepEqual(matchExactRecords(d, records), []);
  assert.equal(recordNoteHtml(d, records), "");
});
