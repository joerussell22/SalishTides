import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

const page = name => fs.readFileSync(new URL("../site/" + name, import.meta.url), "utf8");
const html = page("coming-soon.html");
const main = html.split("<main")[1].split("</main>")[0];

test("the free rig guide and rules are reachable before the gear lists", () => {
  const intro = main.split("<article")[0];
  assert.match(intro, /Nothing is for sale/i);
  assert.match(intro, /href="\.\/book\.html#ch-rigs"/);
  assert.match(page("book.html"), /id="ch-rigs"/);
  assert.match(intro, /href="https:\/\/wdfw\.wa\.gov\/fishing\/regulations"/);
  assert.doesNotMatch(main, /<(?:form|input|button)\b|checkout|add to cart|buy now|mailto:|\$/i);
  for (const [, url] of main.matchAll(/href="([^"]+)"/g)) {
    assert.ok(url.startsWith("./") || url === "https://wdfw.wa.gov/fishing/regulations", url);
  }
});

test("boat, shore and shared river lists distinguish what to bring", () => {
  const cards = Array.from(main.matchAll(/<article\b[^>]*>([\s\S]*?)<\/article>/g), m => m[1]);
  assert.equal(cards.length, 3);
  for (const card of cards) {
    assert.match(card, /<ul\b[^>]*aria-label="[^"]+">/);
    assert.equal((card.match(/<li>/g) || []).length, 3);
    assert.match(card, /Bring along/);
  }
  assert.doesNotMatch(cards[0].split("</ul>")[0], /flasher/i);
  assert.match(cards[0].split("</ul>")[1], /flasher/i);
  assert.match(cards[1], /casting jig/i);
  assert.match(cards[2], /No pre-tied rigs included/i);
});
