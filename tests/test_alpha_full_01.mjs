import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const ROOT = path.resolve(import.meta.dirname, "..");
const SITE = path.join(ROOT, "site");

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), "utf8");
}

test("Item 1: fetch_emergency_rules.py preserves Area 4 E/W & Area 12 N/S parenthetical restrictions with negative controls", () => {
  const py = [
    "import json, sys",
    "sys.path.insert(0, 'scripts')",
    "import fetch_emergency_rules as f",
    "cases = {",
    "  'ma4_east': f.extract_scope('Locations: Marine Area 4 (east of the Bonilla-Tatoosh line).', []),",
    "  'ma4_west': f.extract_scope('Locations: Marine Area 4 (west of the Bonilla-Tatoosh line).', []),",
    "  'ma12_north': f.extract_scope('Locations: Marine Area 12 (north of Ayock Point).', []),",
    "  'ma12_south': f.extract_scope('Locations: Marine Area 12 (south of Ayock Point).', []),",
    "  'ma7_partial': f.extract_scope('Locations: Marine Area 7 (portions of Bellingham Bay).', []),",
    "  'ma8_split': f.extract_scope('Locations: Marine Areas 8-1 and 8-2.', []),",
    "  'ma_excl': f.extract_scope('Locations: Marine Areas 9 and 10, except Marine Area 10.', []),",
    "  'neg_name': f.extract_scope('Locations: Marine Area 4 (Neah Bay).', []),",
    "  'neg_incl': f.extract_scope('Locations: Marine Area 10 (including Elliott Bay).', []),",
    "  'neg_headline': f.extract_scope('Marine Area 10 closes today.\\nSpecies affected: Salmon.', []),",
    "}",
    "print(json.dumps(cases))",
  ].join("\n");
  const out = spawnSync("python", ["-c", py], { cwd: ROOT, encoding: "utf8" });
  assert.equal(out.status, 0, out.stderr);
  const c = JSON.parse(out.stdout);
  assert.deepEqual(c.ma4_east.unit_ids, ["ma:4/east-of-bonilla-tatoosh"]);
  assert.deepEqual(c.ma4_west.unit_ids, ["ma:4/west-of-bonilla-tatoosh"]);
  assert.deepEqual(c.ma12_north.unit_ids, ["ma:12/north-ayock"]);
  assert.deepEqual(c.ma12_south.unit_ids, ["ma:12/south-ayock"]);
  assert.equal(c.ma7_partial.scope_level, "unverified");
  assert.deepEqual(c.ma7_partial.partial_areas, ["ma:7"]);
  assert.deepEqual(c.ma8_split.unit_ids, ["ma:8-1", "ma:8-2"]);
  assert.deepEqual(c.ma_excl.excluded_unit_ids, ["ma:10"]);
  assert.deepEqual(c.neg_name.unit_ids, ["ma:4"]);
  assert.deepEqual(c.neg_incl.unit_ids, ["ma:10"]);
  assert.equal(c.neg_headline.location_missing, true);
});

test("Item 2: troll_zones.geojson has NOAA-anchored corridors, exact Shipwreck extents, 3-piece Possession Bar, unverified flags & WAC 220-311-010", () => {
  const gj = JSON.parse(read("site/data/troll_zones.geojson"));
  assert.equal(gj.metadata.kind, "troll_zone");
  assert.equal(gj.metadata.chart_verified_by_owner, false);
  assert.equal(gj.metadata.planning_only, true);
  assert.equal(gj.features.length, 3);

  const byId = Object.fromEntries(gj.features.map((f) => [f.properties.id, f]));
  const ship = byId["troll-shipwreck-picnic-meadowdale"];
  assert.ok(ship, "Shipwreck-Picnic Point-Meadowdale corridor present");
  assert.equal(ship.properties.spot_id, "shipwreck-humpy-hollow");
  assert.equal(ship.properties.chart_verified_by_owner, false);
  assert.match(ship.properties.boundary_callout, /Straddles MA 8-2 \/ MA 9 at Possession Pt 110°–Shipwreck line/);
  assert.match(ship.properties.wac_reference, /WAC 220-311-010/);
  const shipLats = ship.geometry.coordinates[0].map((p) => p[1]);
  assert.ok(Math.max(...shipLats) <= 47.901, `Shipwreck north extent <= 47.901 (got ${Math.max(...shipLats)})`);
  assert.ok(Math.min(...shipLats) <= 47.8535, `Shipwreck extends south past Tidelands #4 47.8535 (got ${Math.min(...shipLats)})`);

  const poss = byId["troll-possession-bar"];
  assert.equal(poss.geometry.type, "MultiPolygon");
  assert.equal(poss.geometry.coordinates.length, 3, "Possession Bar has 3 separate pieces (East, West/Scatchet, Tin Shed Drift)");
  assert.equal(poss.properties.spot_id, "possession-point");
  assert.equal(poss.properties.chart_verified_by_owner, false);
  // Piece 3 must be Tin Shed Drift (southwest of Possession Bar, lon < -122.435, lat < 47.880), NEVER Bait Box Hole (-122.373, 47.910)!
  const tinPts = poss.geometry.coordinates[2][0];
  assert.ok(Math.max(...tinPts.map((p) => p[0])) < -122.43, "Tin Shed Drift piece is west of -122.43 (not Bait Box Hole)");
  assert.ok(Math.max(...tinPts.map((p) => p[1])) < 47.885, "Tin Shed Drift piece is south of 47.885 (not Bait Box Hole)");
  assert.ok(Math.min(...tinPts.map((p) => p[1])) >= 47.865, "Tin Shed Drift piece stays in Tin Shed Drift south-face bounds");

  const jeff = byId["troll-jefferson-head-shelf"];
  assert.equal(jeff.properties.spot_id, "jefferson-head");
  assert.equal(jeff.properties.chart_verified_by_owner, false);
  for (const f of gj.features) {
    assert.equal(f.properties.marker_interior_verified, true, `${f.properties.id} interior marker verified`);
  }
});

test("Item 3: Design lock (parchment #F3EFE4, pine #142822, cloth #0E1F1B, zero neon cyan in UI, Source Serif 4, V2.2 spreads & 6 Core Rigs)", () => {
  const tokens = read("site/tokens.css");
  assert.ok(tokens.includes("#F3EFE4"), "parchment/cream #F3EFE4 present");
  assert.ok(tokens.includes("#142822"), "pine #142822 present");
  assert.ok(tokens.includes("#0E1F1B"), "book cloth #0E1F1B present");
  assert.ok(tokens.includes("./fonts/source-serif-4-var.woff2"), "self-hosted Source Serif 4 present");
  assert.ok(fs.existsSync(path.join(SITE, "fonts", "source-serif-4-var.woff2")), "source-serif-4-var.woff2 exists on disk");

  for (const rel of ["site/tokens.css", "site/app.css", "site/discover.css", "site/gps.css", "site/map-modes.css", "site/recon-reader.css", "site/book-v22.css", "site/book-v22.js"]) {
    assert.equal(/#22D3EE/i.test(read(rel)), false, `${rel} must contain zero neon cyan #22D3EE`);
  }

  const v22 = read("site/book-v22.js");
  for (const heading of [
    "When does the current turn?",
    "What lies under the beach?",
    "Two lines, two jobs",
    "Squid, spoons and crab pots",
    "Read the seam from the bank",
    "Timber, basalt and a changing shoreline",
    "Start at the tail, then check the mouth",
    "Five fish, one tail at a time",
    "Planning only, not navigation",
    "WAC 220-330-120",
    "REAR FIN EYE",
    "TOP eye",
  ]) {
    assert.ok(v22.includes(heading), `book-v22.js includes '${heading}'`);
  }
  for (const rigId of [
    "downrigger-trolling",
    "shore-pier-buzz-bomb",
    "pier-squid",
    "river-slip-float-soft-bead",
    "bank-plunking-3way",
    "lake-dodger-spoon-leech",
  ]) {
    assert.ok(v22.includes(`"${rigId}"`), `Core rig ${rigId} defined`);
  }

  // ALPHA-FUNCTIONAL-QA80 assertions: wrapping 16px fence, sticky scroll-margin, real external links, accurate WAC wording, Edmonds Pier canonical link, all 6 rigs in Recon
  const v22Css = read("site/book-v22.css");
  assert.match(v22Css, /\.bv22-fence-inline[\s\S]*?font-size:\s*16px[\s\S]*?white-space:\s*normal/, "bv22-fence-inline wraps cleanly at 16px");
  assert.match(v22Css, /scroll-margin-top:\s*calc\(116px/, "spread/rig anchors clear sticky Field Book & Reader toolbars");
  assert.equal(/Original accurate vector plates/i.test(v22), false, "No self-praise accuracy claim in cover copy");
  for (const url of [
    "https://wdfw.wa.gov/sites/default/files/2024-08/pacific-salmon-id-card-2024-4.pdf",
    "https://app.leg.wa.gov/WAC/default.aspx?cite=220-311-030",
    "https://app.leg.wa.gov/WAC/default.aspx?cite=220-300-160",
    "https://app.leg.wa.gov/WAC/default.aspx?cite=220-330-120",
    "https://doh.wa.gov/shellfishsafety",
    "https://tidesandcurrents.noaa.gov/tide_predictions.html",
    "https://waterdata.usgs.gov/wa/nwis/rt",
  ]) {
    assert.ok(v22.includes(url), `book-v22.js links official agency URL ${url}`);
  }
  assert.ok(v22.includes("WAC 220-311-030(4)") && v22.includes("WAC 220-300-160(4)") && v22.includes("filed or pinched"), "Separates WA barbless law from house preference");
  assert.ok(v22.includes("WAC 220-330-120(9)") && v22.includes("9 points total"), "Accurate WAC 220-330-120(9) squid rule");
  assert.ok(v22.includes("./map?activity=shore&kind=place&spot=pier%3AEdmonds%20Pier"), "Canonical Edmonds Pier Plot-on-Chart route");
  assert.ok(v22.includes('data-rig-group="salt"') && v22.includes('data-rig-group="fresh"'), "All 6 core rigs reachable in Recon via Salt/Fresh switcher");

  // ALPHA-PIN-QA80 assertions: absolute top:0 left:0 compact 44px marker + post-Marker aria-label restoration
  const waters = read("site/waters.js");
  assert.match(waters, /\.st-troll-mk\{position:absolute;top:0;left:0;[^}]*width:44px;height:44px/, "st-troll-mk uses absolute 0,0 compact 44x44 box");
  assert.match(waters, /new maplibregl\.Marker\(\{ element: b, anchor: "center" \}\)\.setLngLat\(p\.centroid\)\.addTo\(map\);[\s\S]{0,220}b\.setAttribute\("aria-label", mkLabel\)/, "Restores aria-label after Marker construction");

  // ALPHA-WX-QA80 & ALPHA-CORRECT-80 assertions: condensed truthful narrow badge, mobile More -> Gear storefront, SW precache + clean aliases, data-rb-water Recon default, map-modes.css < 15 KiB
  const nav = read("site/nav.js");
  assert.ok(nav.includes('<a href="./gear.html"') && nav.includes("Gear &amp; Tackle"), "Mobile More sheet routes Gear to storefront ./gear.html");
  const wx = read("site/weather.js");
  assert.ok(wx.includes('<span class="wx-warn-badge">No alerts</span>') && wx.includes('wx-warn-badge-wind">Unverified</span>'), "Condensed truthful narrow weather badges present");
  assert.ok(v22.includes('data-rb-water'), "book-v22.js uses canonical data-rb-water for Recon rig default");
  const sw = read("site/sw.js");
  for (const asset of ["./book-v22.css", "./book-v22.js", "./fonts/source-serif-4-var.woff2", "./data/troll_zones.geojson", "./gear.html", "./charters.html", "./terms.html", "./privacy.html"]) {
    assert.ok(sw.includes(`"${asset}"`), `sw.js precaches ${asset}`);
  }
  assert.ok(sw.includes('slug === "dock" ? "./community.html"'), "sw.js supports offline /dock alias");
  assert.ok(fs.statSync(path.join(SITE, "map-modes.css")).size < 15360, "map-modes.css stays under 15 KiB");
});

test("Item 4: /gear, /charters, /terms, /privacy Phase 0 Hold #1 (checkout_enabled: false, Est. 2027, Curated & Field-Tested, zero hand-assembled/2024, inactive partner slots, FTC disclosures)", () => {
  const gear = read("site/gear.html");
  const charters = read("site/charters.html");
  const terms = read("site/terms.html");
  const privacy = read("site/privacy.html");

  for (const [name, html] of [["gear.html", gear], ["charters.html", charters]]) {
    assert.match(html, /data-checkout-enabled="false"/, `${name} sets checkout_enabled=false`);
    assert.match(html, /Curated &amp; Field-Tested/, `${name} includes Curated & Field-Tested`);
    assert.match(html, /Est\. 2027/, `${name} includes Est. 2027`);
    assert.equal(/hand-assembled/i.test(html), false, `${name} must never say hand-assembled`);
    assert.equal(/\b2024\b/.test(html), false, `${name} must never say 2024`);
    assert.match(html, /data-ftc-disclosure="true"/, `${name} includes adjacent FTC disclosure`);
    assert.match(html, /href="\.\/terms\.html"/, `${name} links to terms.html`);
    assert.match(html, /href="\.\/privacy\.html"/, `${name} links to privacy.html`);
  }
  for (const slot of ["printful-free", "fishusa-avantlink"]) {
    assert.ok(gear.includes(`data-partner-slot="${slot}" data-slot-active="false"`), `gear.html has inactive ${slot} slot`);
  }
  for (const slot of ["captain-experiences", "fishingbooker"]) {
    assert.ok(charters.includes(`data-partner-slot="${slot}" data-slot-active="false"`), `charters.html has inactive ${slot} slot`);
  }
  assert.match(terms, /Planning only, not navigation/);
  assert.match(terms, /data-ftc-disclosure="true"/);
  assert.match(privacy, /data-ftc-disclosure="true"/);
  assert.match(privacy, /href="\.\/terms\.html"/);
  // Zero external commerce domains in gear/charters/terms/privacy
  for (const html of [gear, charters, terms, privacy]) {
    assert.equal(/printful\.com|captainexperiences\.com|fishingbooker\.com|fishusa\.com|avantlink\.com|stripe\.com|shopify\.com/i.test(html), false, "No external commerce calls");
  }
});
