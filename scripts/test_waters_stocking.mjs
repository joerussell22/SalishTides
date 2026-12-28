import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("stocking.js layer label matches 120-day dataset and 14-day glow filter", () => {
  const src = read("site/stocking.js");
  assert.doesNotMatch(src, /<small>14 days · WDFW<\/small>/, "must not claim 14 days when plotting 120-day dataset");
  assert.match(src, /120 days · 14d glow · WDFW/, "layer label must state both 120-day window and 14-day glow");
  assert.match(src, /data-r="14"/, "stocking list should include a 14-day filter matching the map glow");
  assert.match(src, /function shortDate\(/, "stocking list rows must format explicit calendar dates");
  assert.match(src, /Check WDFW rules and seasons before you go\./, "stocking list footer must keep WDFW rules and seasons warning");
  assert.match(src, /WDFW stocking report ↗/, "external stocking report link must use ↗");
  assert.match(src, /st-empty-acts/, "stocking empty state must provide one-tap recovery actions");
  const disc = read("site/discover.js");
  assert.doesNotMatch(disc, /14 days on map, 120 days in list/, "Card 4 copy must match 120-day map with 14-day glow");
  assert.match(disc, /120 days on map, last 14 days glow/, "Card 4 copy must match actual stocking map layer");
});

test("waters.js uses §25.11 Freshwater copy, keeps safety notes, and exposes river map point", () => {
  const src = read("site/waters.js");
  assert.doesNotMatch(src, /Fresh water · Washington/, "use one-word Freshwater per §25.11");
  assert.match(src, /Freshwater · Washington/);
  assert.doesNotMatch(src, /Nothing listed for /, "avoid 'Nothing listed' per §25.11");
  assert.doesNotMatch(src, /No runs listed for /, "avoid 'No runs listed' per §25.11");
  assert.match(src, /function nextRunLabel\(/, "empty month state should show the next real run month");
  assert.match(src, /wl-reset/, "empty search/filter state should offer a one-tap Reset filters button");
  assert.match(src, /function waterCaveat\(/, "per-water safety/ESA/tribal notes must be preserved");
  assert.match(src, /Check WDFW rules and seasons before you go:/, "panel footer must keep WDFW rules and seasons warning");
  assert.match(src, /Map point/, "river cards should state their USGS GNIS stream mouth map point");
  assert.match(src, /esc\(s\.title\) \+ ' ↗<\/a>/, "external run source links must end with ↗");
});

test("conditions.js renders secondary USGS river reach gauges with freshness/staleness guard", () => {
  const src = read("site/conditions.js");
  assert.match(src, /function reachGaugeHTML\(/, "must render secondary reach gauges when a river has multiple USGS gauges");
  assert.match(src, /Other reach gauge/, "must label secondary river reach gauges clearly");
  assert.match(src, /Latest USGS readings unavailable in SalishTides/);
  assert.match(src, /cx-reach.*USGS_GAP/, "secondary reach gauges must fail closed when not reporting");
  assert.match(src, /var old = ageH\(latest\.observed_utc\) > STALE_H;/, "secondary reach gauges must check STALE_H freshness window");
  assert.match(src, /stale · last reading /, "stale secondary reach gauges must be marked stale with last reading time");
  assert.match(src, /"as of " \+ esc\(when\(latest\.observed_utc\)\)/, "fresh secondary reach gauges must show 'as of <time>'");
  assert.match(src, /var\(--st-board-elevated/, "conditions card should use §25 board tokens");
});
