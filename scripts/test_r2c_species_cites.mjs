import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const load = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), "utf8"));
const list = (s) => (Array.isArray(s) ? s : [s]);

// R2-C: the Chinook downrigger method prints "8-20 ft behind the ball". That figure is on
// WDFW's marine-areas page (source 1: "an 11" flasher 8' to 20' behind the downrigger ball"),
// not in Fakkema's article (source 4), which has the blowback, 2-2.5 mph and 1 turn/sec.
// The item cited only source 4, so the number was shown under a page that does not print it.
test("R2-C: Chinook downrigger method cites the WDFW page that prints 8-20 ft behind the ball", () => {
  for (const [label, g] of [
    ["data/species/chinook.json", load("data/species/chinook.json")],
    ["site/data/species.json", load("site/data/species.json").species.chinook],
  ]) {
    const m = g.methods.find((x) => x.name === "Trolling with downrigger");
    assert.ok(m, label + ": method present");
    assert.match(m.text, /8-20 ft behind the ball/);
    const cited = list(m.source);
    const urls = cited.map((n) => g.sources.find((s) => s.n === n).url);
    assert.ok(urls.includes("https://wdfw.wa.gov/fishing/basics/salmon/marine-areas"), label + ": must cite WDFW marine-areas for 8-20 ft");
    assert.ok(urls.includes("https://northwestfishingreports.com/Articles/Details/545"), label + ": must keep Fakkema for blowback/speed");
  }
});

test("R2-C: built species.json methods carry the same sources as their data/species masters", () => {
  const built = load("site/data/species.json").species;
  for (const f of fs.readdirSync(path.join(ROOT, "data/species")).filter((n) => n.endsWith(".json"))) {
    const src = load("data/species/" + f);
    const b = built[src.id];
    assert.ok(b, src.id + " built");
    for (const sec of ["when", "where", "methods", "gear", "tide_current", "pro_tips"]) {
      assert.deepEqual((b[sec] || []).map((x) => x.source), (src[sec] || []).map((x) => x.source), src.id + "." + sec + " sources drift from master (run build_species.py)");
    }
  }
});
