// A marine area card names a regulation citation only from a source that serves it (ZCODE-SCRUB-R2-A).
//
// Every marine area card on the live map printed "WDFW · WAC 220-056-185": WDFW's GIS layer prints that in its WAC field
// for every area, and scripts/fetch_marine_areas.py copied it verbatim. It is a chapter repealed in 1980 (WSR 80-03-064):
// the legislature's site answers cite=220-056-185 with a redirect to the title's disposition page, while cite=220-311-010
// is served ("Marine area codes", 2026-12-26). The reader also fell back on a citation of its own when the field was
// empty. Run: node --test scripts/test_wac_citation.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8").replace(/\r\n/g, "\n");
const overlaysJs = read("site/overlays.js"), collector = read("scripts/fetch_marine_areas.py");

function between(text, from, to) {
  const a = text.indexOf(from), b = text.indexOf(to, a);
  assert.ok(a >= 0 && b > a, `"${from}" … "${to}" is found`);
  return text.slice(a, b);
}

// overlays.js's own card, with the page left out: what it calls for the runs table says nothing.
function card(p) {
  const sb = { esc: (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])), safeURL: (u) => u, maRunsHTML: () => "" };
  vm.runInNewContext(between(overlaysJs, "  function marineSheet(p) {", "\n  function ").replace(/^  function marineSheet/, "function marineSheet"), sb);
  return sb.marineSheet(p);
}

test("a card names a WAC only when the file carries one", () => {
  const area = { area: "9", name: "Admiralty Inlet", wdfw_url: "https://wdfw.wa.gov/fishing/locations/marine-areas/admiralty-inlet" };
  assert.match(card(area), /<p class="rb-meta">WDFW<\/p>/, "no citation of the reader's own");
  assert.doesNotMatch(card(area), /220-056-185|rb-meta">WDFW · WAC/, "and none of WDFW's repealed one");
  assert.match(card({ ...area, wac: "220-311-010" }), /<p class="rb-meta">WDFW · WAC 220-311-010<\/p>/);
  assert.match(card({ ...area, wac: '220-311-010"><script>' }), /WDFW · WAC 220-311-010&quot;&gt;&lt;script&gt;/, "a citation goes in as text");
});

test("the legal definition of the areas is cited once, as a link, and nowhere as a default", () => {
  assert.match(overlaysJs, /Legal boundaries: <a href="https:\/\/app\.leg\.wa\.gov\/WAC\/default\.aspx\?cite=220-311-010" target="_blank" rel="noopener noreferrer">WAC 220-311-010 ↗<\/a>/);
  assert.doesNotMatch(overlaysJs, /: "WAC /, "no citation the reader made up");
  assert.match(collector, /"Display only: legal boundaries are defined in WAC 220-311-010\."/, "the same citation, with its source, in the file's own licence note");
});

test("the committed file carries no repealed citation, and the collector writes one only when the site serves it", () => {
  const doc = JSON.parse(read("site/data/marine_areas.geojson"));
  assert.equal(doc.features.length, 16);
  assert.deepEqual(doc.features.filter((f) => f.properties.wac != null).map((f) => f.properties.wac), []);
  for (const s of ["WAC_URL = \"https://app.leg.wa.gov/WAC/default.aspx?cite=\"", "def current_wac(cite):", "if wacs[p.get(\"WAC\")]:", "props[\"wac\"] = wacs[p.get(\"WAC\")]"]) assert.ok(collector.includes(s), s);
  assert.doesNotMatch(collector, /"wac": p\.get\("WAC"\)/, "WDFW's field is not copied blind");
});
