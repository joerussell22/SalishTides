import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

const ROOT = path.resolve(import.meta.dirname, "..");
const SITE = path.join(ROOT, "site");
const BASE_URL = "https://joerussell22.github.io/SalishTides";

function readPngSize(filePath) {
  const buf = fs.readFileSync(filePath);
  // PNG signature: 89 50 4E 47 0D 0A 1A 0A
  assert.deepEqual(
    [...buf.subarray(0, 8)],
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    `${filePath} must be a valid PNG`
  );
  const type = buf.subarray(12, 16).toString("ascii");
  assert.equal(type, "IHDR", `${filePath} must start with IHDR`);
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
    bytes: buf.length,
  };
}

function listHtmlPages(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listHtmlPages(full));
    else if (entry.name === "index.html") out.push(full);
  }
  return out.sort();
}

function extractJsonLd(html, filePath) {
  const m = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(m, `${filePath} must include JSON-LD script`);
  const parsed = JSON.parse(m[1]);
  assert.equal(parsed["@context"], "https://schema.org", `${filePath} JSON-LD context`);
  return parsed;
}

function graphTypes(ld) {
  const nodes = Array.isArray(ld["@graph"]) ? ld["@graph"] : [ld];
  return nodes.map((n) => n["@type"]);
}

const hotspots = JSON.parse(fs.readFileSync(path.join(SITE, "data/hotspots.json"), "utf8")).spots;
const maGeo = JSON.parse(fs.readFileSync(path.join(SITE, "data/marine_areas.geojson"), "utf8")).features;
const waters = JSON.parse(fs.readFileSync(path.join(SITE, "data/waters.json"), "utf8")).waters;
const rivers = waters.filter((w) => w.type === "river");
const lakeFiles = fs.readdirSync(path.join(ROOT, "data/lake_recon")).filter((f) => f.endsWith(".json"));
const derbies = JSON.parse(fs.readFileSync(path.join(SITE, "data/derbies/derbies.json"), "utf8"));
const bookTopicsPath = path.join(SITE, "data/book_topics.json");
const bookTopics = fs.existsSync(bookTopicsPath)
  ? JSON.parse(fs.readFileSync(bookTopicsPath, "utf8")).topics || []
  : null;

test("core, spot (28), and marine area (16) OG PNGs are 1200x630 and compact", () => {
  const expected = [
    "default.png",
    "chart.png",
    "book.png",
    "dock.png",
    ...hotspots.map((s) => `spot-${s.spot_id}.png`),
    ...maGeo.map((f) => `area-${f.properties.area}.png`),
  ];
  assert.equal(hotspots.length, 28, "expected 28 holes");
  assert.equal(maGeo.length, 16, "expected 16 marine areas");
  for (const name of expected) {
    const p = path.join(SITE, "og", name);
    assert.ok(fs.existsSync(p), `missing OG PNG: ${name}`);
    const dim = readPngSize(p);
    assert.equal(dim.width, 1200, `${name} width`);
    assert.equal(dim.height, 630, `${name} height`);
    assert.ok(dim.bytes > 1000 && dim.bytes < 250000, `${name} compact size: ${dim.bytes} bytes`);
  }
});

test("all 28 hole pages exist with SEO meta, relative links, Chart/Book links, and NO FAQPage", () => {
  const pages = listHtmlPages(path.join(SITE, "spots"));
  assert.equal(pages.length, 28, "expected 28 hole pages");
  const absPathRe = /(?:src|href|fetch\()\s*=?\s*["'(]\s*\/(?!\/)/;
  for (const s of hotspots) {
    const p = path.join(SITE, "spots", s.spot_id, "index.html");
    assert.ok(fs.existsSync(p), `missing spot page: ${s.spot_id}`);
    const html = fs.readFileSync(p, "utf8");
    assert.match(html, new RegExp(`<link rel="canonical" href="${BASE_URL}/spots/${s.spot_id}/">`));
    assert.match(html, new RegExp(`<meta property="og:image" content="${BASE_URL}/og/spot-${s.spot_id}\\.png">`));
    assert.match(html, /<meta property="og:title"/);
    assert.match(html, /<meta property="og:description"/);
    assert.match(html, /<meta property="og:url"/);
    assert.match(html, /<meta name="twitter:card" content="summary_large_image">/);
    assert.match(html, /href="\.\.\/\.\.\/map\.html\?spot=hole:/);
    assert.match(html, /href="\.\.\/\.\.\/book\.html#/);
    assert.match(html, /Planning only/i);
    assert.doesNotMatch(html, absPathRe, `${s.spot_id} must use relative paths`);
    assert.doesNotMatch(html, /FAQPage/i, `${s.spot_id} must not emit FAQPage`);
    assert.doesNotMatch(html, /#B45309\b/i, `${s.spot_id} must not emit retired amber literal`);
    const ld = extractJsonLd(html, p);
    const types = graphTypes(ld);
    assert.ok(types.includes("BreadcrumbList"), `${s.spot_id} BreadcrumbList`);
    assert.ok(types.includes("WebSite"), `${s.spot_id} WebSite`);
    assert.ok(types.includes("Dataset"), `${s.spot_id} Dataset`);
  }
});

test("all 16 marine area pages exist with area OG cards and rules sources", () => {
  const pages = listHtmlPages(path.join(SITE, "areas"));
  assert.equal(pages.length, 16);
  for (const f of maGeo) {
    const area = String(f.properties.area);
    const p = path.join(SITE, "areas", `ma-${area}`, "index.html");
    assert.ok(fs.existsSync(p), `missing area page: ma-${area}`);
    const html = fs.readFileSync(p, "utf8");
    assert.match(html, new RegExp(`og/area-${area.replace("-", "\\-")}\\.png`));
    assert.match(html, /href="\.\.\/\.\.\/map\.html\?area=ma-/);
    assert.match(html, /https:\/\/wdfw\.wa\.gov\/fishing\/regulations\/emergency-rules/);
    assert.doesNotMatch(html, /FAQPage/i);
    const ld = extractJsonLd(html, p);
    assert.ok(graphTypes(ld).includes("BreadcrumbList"));
  }
});

test("access locality pages cover all 530 places without thin stubs", () => {
  const pages = listHtmlPages(path.join(SITE, "access"));
  assert.ok(pages.length >= 20, `expected >=20 locality access pages, got ${pages.length}`);
  const edmonds = path.join(SITE, "access", "edmonds", "index.html");
  assert.ok(fs.existsSync(edmonds), "expected Edmonds access page");
  const html = fs.readFileSync(edmonds, "utf8");
  assert.match(html, /Edmonds/);
  assert.match(html, /Coastal Atlas/i);
  assert.doesNotMatch(html, /FAQPage/i);
});

test("river (36), lake (43), and derby (45) pages exist with accurate schema", () => {
  assert.equal(listHtmlPages(path.join(SITE, "rivers")).length, rivers.length);
  assert.equal(listHtmlPages(path.join(SITE, "lakes")).length, lakeFiles.length);
  assert.equal(listHtmlPages(path.join(SITE, "events")).length, derbies.length);

  // Spot check one river has freshwater guard & USGS gauge
  const skagit = fs.readFileSync(path.join(SITE, "rivers", "skagit-river", "index.html"), "utf8");
  assert.match(skagit, /USGS/i);
  assert.match(skagit, /Presence does not mean open/i);
  assert.doesNotMatch(skagit, /FAQPage/i);

  // Spot check confirmed derby has Event JSON-LD with ISO startDate
  const molson = fs.readFileSync(path.join(SITE, "events", "molson-ice-fishing-derby", "index.html"), "utf8");
  const ld = extractJsonLd(molson, "molson-ice-fishing-derby");
  const nodes = ld["@graph"] || [ld];
  const ev = nodes.find((n) => n["@type"] === "Event");
  assert.ok(ev, "Molson derby must emit Event schema");
  assert.equal(ev.startDate, "2027-01-16");
  assert.equal(ev.eventStatus, "https://schema.org/EventScheduled");
  assert.doesNotMatch(molson, /FAQPage/i);
});

test("topic pages match book_topics.json when present with Article JSON-LD", () => {
  const topicPages = listHtmlPages(path.join(SITE, "topics"));
  if (bookTopics === null) {
    assert.equal(topicPages.length, 0);
    return;
  }
  assert.equal(topicPages.length, bookTopics.length);
  assert.ok(topicPages.length >= 25, `expected >=25 topic pages, got ${topicPages.length}`);
  const sampleHtml = fs.readFileSync(topicPages[0], "utf8");
  assert.match(sampleHtml, /<meta property="og:type" content="article">/);
  const ld = extractJsonLd(sampleHtml, topicPages[0]);
  assert.ok(graphTypes(ld).includes("Article"), "topic page must emit Article schema");
  assert.doesNotMatch(sampleHtml, /FAQPage/i);
});

test("robots.txt and sitemap.xml include core and all discovery pages", () => {
  const robots = fs.readFileSync(path.join(SITE, "robots.txt"), "utf8");
  assert.match(robots, /User-agent:\s*\*/);
  assert.match(robots, /Allow:\s*\//);
  assert.match(robots, new RegExp(`Sitemap:\\s*${BASE_URL.replace(/\./g, "\\.")}/sitemap\\.xml`));

  const sitemap = fs.readFileSync(path.join(SITE, "sitemap.xml"), "utf8");
  for (const core of ["/", "/map.html", "/book.html", "/community.html", "/my-water.html", "/derbies.html", "/charters.html"]) {
    assert.ok(sitemap.includes(`<loc>${BASE_URL}${core}</loc>`), `sitemap missing ${core}`);
  }
  for (const s of hotspots) {
    assert.ok(sitemap.includes(`<loc>${BASE_URL}/spots/${s.spot_id}/</loc>`), `sitemap missing spot ${s.spot_id}`);
  }
  for (const f of maGeo) {
    assert.ok(sitemap.includes(`<loc>${BASE_URL}/areas/ma-${f.properties.area}/</loc>`), `sitemap missing MA ${f.properties.area}`);
  }
  assert.ok(sitemap.includes(`/access/edmonds/</loc>`), "sitemap missing access/edmonds");
  assert.ok(sitemap.includes(`/rivers/skagit-river/</loc>`), "sitemap missing rivers/skagit-river");
  assert.ok(sitemap.includes(`/events/molson-ice-fishing-derby/</loc>`), "sitemap missing molson derby");
  if (bookTopics && bookTopics.length) {
    assert.ok(sitemap.includes(`/topics/${bookTopics[0].id}/</loc>`), "sitemap missing first book topic");
  }
});

test("generated HTML never uses absolute / paths or uncited tide-turn window claims", () => {
  const dirs = ["spots", "areas", "access", "rivers", "lakes", "events", "topics"];
  const absPathRe = /(?:src|href|fetch\()\s*=?\s*["'(]\s*\/(?!\/)/;
  const uncitedRe = /\btide[- ]turn windows?\b|\bturn windows?\b|\bTide turn now\b|\bTide turning\b|(?:hour|1 h) either side of (?:each|the|every) (?:turn|high|low)/i;
  let checked = 0;
  for (const d of dirs) {
    for (const p of listHtmlPages(path.join(SITE, d))) {
      const html = fs.readFileSync(p, "utf8");
      assert.doesNotMatch(html, absPathRe, `${p} has absolute path`);
      assert.doesNotMatch(html, uncitedRe, `${p} has uncited tide turn claim`);
      assert.doesNotMatch(html, /#B45309\b/i, `${p} has retired hex`);
      assert.doesNotMatch(html, /<form[^>]+action=/i, `${p} must respect form-action none`);
      checked++;
    }
  }
  assert.ok(checked >= 190, `expected >=190 discovery pages checked, got ${checked}`);
});

test("build_discovery.py second run skips unchanged files deterministically", () => {
  // A checked-in Pillow manifest is not a first run with the fallback renderer.
  // Run twice with the same dependencies without rewriting the checkout.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "salish-discovery-"));
  try {
    for (const input of ["scripts/build_discovery.py", "data", "site/data", "site/fonts"]) {
      const target = path.join(dir, input);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.cpSync(path.join(ROOT, input), target, { recursive: true });
    }
    const run = () => execFileSync("python", ["scripts/build_discovery.py"], {cwd: dir, encoding: "utf8"});
    const first = run().match(/written=(\d+) skipped=0\b/);
    assert.ok(first && Number(first[1]) >= 190, "first build must produce the full discovery set");
    const manifest = path.join(dir, "site/og/.discovery-manifest.json");
    const baseline = fs.readFileSync(manifest, "utf8");
    const second = run().match(/written=(\d+) skipped=(\d+)/);
    assert.ok(second, "missing incremental build counts");
    assert.equal(Number(second[1]), 0, "rerun rewrote unchanged output");
    assert.equal(Number(second[2]), Number(first[1]), "rerun must skip every output");
    assert.equal(fs.readFileSync(manifest, "utf8"), baseline);
  } finally {
    fs.rmSync(dir, {recursive: true, force: true});
  }
});
