// Field Book Ch 05 "P06 5-Species Salmon ID" table must agree with the sourced species data (data/species/*.json id_tips,
// cited to the WDFW Pacific Salmon ID card) and must not call an unclipped fish "wild" (ZCODE on #126):
// an intact adipose fin means unmarked, not wild; mark-selective rules decide retention.
// Run: node --test scripts/test_book_salmon_id.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
const ROOT = path.resolve(import.meta.dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const strip = (h) => h.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").trim();
const SPECIES = ["chinook", "coho", "pink", "chum", "sockeye"];

function idTable(html) {
  const i = html.indexOf("P06 5-Species Salmon ID");
  assert.ok(i > 0, "book.html has the P06 salmon ID reference table");
  const body = html.slice(i, html.indexOf("</tbody>", i));
  return [...body.matchAll(/<tr><td>(.*?)<\/td><td>(.*?)<\/td><td>(.*?)<\/td><td>(.*?)<\/td><\/tr>/g)]
    .map((m) => ({ name: strip(m[1]), gums: strip(m[2]), tail: strip(m[3]), check: strip(m[4]) }));
}
// Gum colour a species' own data file gives for that species: sentences that start with its name or with no species name.
function dataGum(sp) {
  const tips = JSON.parse(read(`data/species/${sp}.json`)).id_tips.map((t) => t.text).join(" ");
  for (const s of tips.split(/(?<=\.)\s+/)) {
    const lead = (s.match(/^(Chinook|Coho|Pink|Chum|Sockeye)\b/i) || [])[1];
    if (lead && lead.toLowerCase() !== sp) continue;
    const m = s.match(/\b(white|black|dark)\s+gum/i);
    if (m) return m[1].toLowerCase() === "dark" ? "black" : m[1].toLowerCase();
  }
  return null;
}
const bookGum = (cell) => { const m = cell.match(/\b(white|black|dark)\s+gums?\b/i); return m && (m[1].toLowerCase() === "dark" ? "black" : m[1].toLowerCase()); };

test("P06 Mouth / Gums column matches data/species id_tips gum colour for every species it names", () => {
  const rows = idTable(read("site/book.html"));
  assert.equal(rows.length, 4);
  let compared = 0;
  for (const sp of SPECIES) {
    const row = rows.find((r) => r.name.toLowerCase().includes(sp));
    assert.ok(row, `table has a row for ${sp}`);
    const want = dataGum(sp);
    assert.ok(want, `data/species/${sp}.json gives a gum colour`);
    assert.equal(bookGum(row.gums), want, `${row.name}: book says "${row.gums}", data says ${want} gums`);
    compared++;
  }
  assert.equal(compared, 5);
});

test("Pink is not printed as white-gummed; chum is not called toothless", () => {
  const rows = idTable(read("site/book.html"));
  const pink = rows.find((r) => /pink/i.test(r.name));
  assert.ok(!/white gums/i.test(pink.gums) || /black/i.test(pink.gums), `Pink row says "${pink.gums}"`);
  assert.match(pink.gums, /black gums/i);
  const cs = rows.find((r) => /chum/i.test(r.name));
  assert.doesNotMatch(cs.gums.replace(/sockeye:[^;)]*/i, ""), /toothless/i, "chum have well-developed teeth (WDFW card); only sockeye are almost toothless");
});

test("no Field Book page equates an intact adipose fin with a wild fish", () => {
  for (const f of fs.readdirSync(path.join(ROOT, "site")).filter((n) => /^book.*\.(html|js)$/.test(n))) {
    assert.doesNotMatch(read("site/" + f), /intact adipose\s*=\s*wild/i, f);
  }
  const coho = idTable(read("site/book.html")).find((r) => /coho/i.test(r.name));
  assert.equal(coho.check, "Healed fin-clip scar = marked hatchery; intact adipose = unmarked (verify WDFW mark-selective rules ↗).");
});

// AO-034 §1: "White gums, dark tongue" printed a tongue colour no source gives. The ID table may name a tongue only where
// the species' own sourced id_tips (data/species/<sp>.json, cited to the WDFW salmon ID card) mention the tongue.
test("P06 prints no unsourced tongue colour", () => {
  const rows = idTable(read("site/book.html"));
  for (const sp of SPECIES) {
    const row = rows.find((r) => r.name.toLowerCase().includes(sp));
    const tips = JSON.parse(read(`data/species/${sp}.json`)).id_tips.map((t) => t.text).join(" ");
    if (!/tongue/i.test(tips)) assert.doesNotMatch(row.gums + " " + row.tail + " " + row.check, /tongue/i, `${row.name}: "tongue" is not in data/species/${sp}.json id_tips`);
  }
  const coho = rows.find((r) => /coho/i.test(r.name));
  assert.equal(coho.gums, "White mouth, white gums", "coho: white mouth with a white gum line (id_tips, source 8)");
});
