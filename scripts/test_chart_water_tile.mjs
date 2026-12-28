// SCRUB S1 (#152): the Nautical chart tile and its land cut must arrive as one tile.
// The chart (NOAA export) and the land mask (st-land://) were two raster sources. Every tile of
// both goes through MapLibre's one FIFO image queue (16 in flight, 8 while moving), so a chart tile
// could finish before the mask tile over it and paint its beige (Light) / dark (Dark) land as a
// rectangle. st-chart:// now fetches the NOAA export and the same OpenMapTiles water, and cuts the
// chart to water before MapLibre ever sees the tile.
// Run: node --test scripts/test_chart_water_tile.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const appJs = fs.readFileSync(path.join(ROOT, "site", "app.js"), "utf8");

function between(src, from, to) {
  const a = src.indexOf(from), b = src.indexOf(to, a);
  assert.ok(a >= 0 && b > a, "app.js has " + from);
  return src.slice(a, b);
}
function extractFn(src, name) {
  const start = src.indexOf("function " + name + "(");
  assert.ok(start >= 0, "app.js defines " + name + "()");
  let i = src.indexOf("{", start), depth = 0;
  for (; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}" && --depth === 0) return src.slice(start, i + 1);
  }
  throw new Error("unbalanced " + name);
}

// A tiny MVT: one layer "water" (extent 4096) with one square polygon (0,0)-(2048,2048).
function zz(n) { return (n << 1) ^ (n >> 31); }
function varint(n, out) { while (n > 127) { out.push((n & 127) | 128); n >>>= 7; } out.push(n); }
function mvtWaterSquare() {
  const geom = [];
  varint((1 << 3) | 1, geom); varint(zz(0), geom); varint(zz(0), geom);           // MoveTo 0,0
  varint((3 << 3) | 2, geom);                                                     // LineTo x3
  [[2048, 0], [0, 2048], [-2048, 0]].forEach(([dx, dy]) => { varint(zz(dx), geom); varint(zz(dy), geom); });
  varint((1 << 3) | 7, geom);                                                     // ClosePath
  const feat = [];
  feat.push(0x18); varint(3, feat);                                               // type = POLYGON
  feat.push(0x22); varint(geom.length, feat); feat.push(...geom);                 // geometry
  const layer = [];
  layer.push(0x0a); varint(5, layer); layer.push(..."water".split("").map((c) => c.charCodeAt(0)));
  layer.push(0x12); varint(feat.length, layer); layer.push(...feat);
  layer.push(0x28); varint(4096, layer);
  const tile = [0x1a]; varint(layer.length, tile); tile.push(...layer);
  return new Uint8Array(tile).buffer;
}

function fakeCanvas(log) {
  const ctx = {
    globalCompositeOperation: "source-over", fillStyle: "",
    fillRect() {}, beginPath() {}, closePath() {},
    moveTo(x, y) { log.push(["moveTo", ctx._t ? ctx._t.map((v) => v) : null, x, y]); },
    lineTo() {}, fill() { log.push(["fill", ctx.globalCompositeOperation]); },
    setTransform(...t) { ctx._t = t; log.push(["setTransform", ...t]); },
    drawImage(img) { log.push(["drawImage", img.tag || "canvas", ctx.globalCompositeOperation]); }
  };
  return { width: 0, height: 0, getContext: () => ctx, tag: "canvas" };
}

function setup({ landStatus = 200, landBody = mvtWaterSquare(), landFail = false, chartOk = true } = {}) {
  const log = [], fetched = [], protocols = {};
  const ctx = {
    console, Math, Promise, Uint8Array, ArrayBuffer, Error, JSON, URL,
    CHART: "https://gis.charttools.noaa.gov/export?bbox={bbox-epsg-3857}&size=512,512",
    LAND_BG: { dark: "#0B0E13", light: "#C7C8B3" }, PARK_BG: { dark: "#0F1617", light: "#B6BC9F" },
    landTileTpl: null,
    map: { getSource: (id) => (id === "openmaptiles" ? { tiles: ["https://ofm/{z}/{x}/{y}.pbf"], maxzoom: 14 } : undefined) },
    document: { createElement: () => fakeCanvas(log) },
    createImageBitmap: (x) => Promise.resolve(x && x.tag === "canvas" ? { tag: "tile" } : { tag: "chartimg", close() {} }),
    fetch: (url) => {
      fetched.push(url);
      if (url.startsWith("https://ofm/")) {
        if (landFail) return Promise.reject(new Error("offline"));
        return Promise.resolve({ ok: landStatus === 200, status: landStatus, arrayBuffer: () => Promise.resolve(landBody) });
      }
      return Promise.resolve({ ok: chartOk, status: chartOk ? 200 : 500, blob: () => Promise.resolve({ tag: "blob" }) });
    }
  };
  ctx.window = ctx;
  ctx.maplibregl = { addProtocol: (name, fn) => { protocols[name] = fn; } };
  vm.createContext(ctx);
  const src = ["mvtVarint", "mvtSkip", "mvtMaskLayers", "drawMvtPolys", "renderLandTile"].map((n) => extractFn(appJs, n)).join("\n") +
    "\n" + between(appJs, "  function landTpl() {", "  function isSatOn() {");
  vm.runInContext(src, ctx);
  return { ctx, log, fetched, protocols };
}

test("ensureChart mounts the chart through st-chart://, after both land masks", () => {
  const body = extractFn(appJs, "ensureChart");
  assert.match(body, /tiles: \["st-chart:\/\/\{z\}\/\{x\}\/\{y\}"\]/);
  assert.ok(body.indexOf("ensureLandMasks()") > 0 && body.indexOf("ensureLandMasks()") < body.indexOf('addSource("chart"'));
  const masks = extractFn(appJs, "ensureLandMasks");
  assert.match(masks, /ensureLandMaskLayer\("dark"\);\s*ensureLandMaskLayer\("light"\);/);
  assert.match(extractFn(appJs, "syncWaterMask"), /if \(needMask\) ensureLandMasks\(\);/);
});

test("a chart tile is the NOAA export for the tile's own bbox, cut to water with destination-in", async () => {
  const { protocols, fetched, log } = setup();
  assert.equal(typeof protocols["st-chart"], "function");
  const res = await protocols["st-chart"]({ url: "st-chart://10/163/357" }, new AbortController());
  assert.deepEqual(res.data, { tag: "tile" });
  const R = 20037508.342789244, s = 2 * R / 1024;
  const minx = -R + 163 * s, maxy = R - 357 * s;
  const bbox = [minx, maxy - s, minx + s, maxy].join(",");
  assert.ok(Math.abs(minx - -13658379.71) < 0.01 && Math.abs(maxy - 6066042.56) < 0.01, "tile 10/163/357 is the Seattle tile");
  assert.ok(fetched.includes("https://gis.charttools.noaa.gov/export?bbox=" + bbox + "&size=512,512"), "NOAA export for this tile");
  assert.ok(fetched.includes("https://ofm/10/163/357.pbf"), "same z/x/y OpenMapTiles water");
  const ops = log.filter((e) => e[0] === "drawImage" || e[0] === "fill").map((e) => e.join(":"));
  // chart drawn, water polygon filled on the mask canvas, mask composited destination-in
  assert.deepEqual(ops, ["drawImage:chartimg:source-over", "fill:source-over", "drawImage:canvas:destination-in"]);
});

test("past the vector maxzoom the water comes from the z14 ancestor, scaled and offset", async () => {
  const { protocols, fetched, log } = setup();
  // z16 tile (x=4*100+3, y=4*200+1) -> ancestor z14 (100,200), dz=2, offset (3,1)
  await protocols["st-chart"]({ url: "st-chart://16/403/801" }, new AbortController());
  assert.ok(fetched.includes("https://ofm/14/100/200.pbf"));
  const t = log.find((e) => e[0] === "setTransform");
  assert.deepEqual(t.slice(1), [4, 0, 0, 4, -3 * 512, -1 * 512]);
});

test("fail closed: if the water can't be fetched the chart tile fails (no unclipped land)", async () => {
  const { protocols } = setup({ landFail: true });
  await assert.rejects(() => protocols["st-chart"]({ url: "st-chart://10/163/357" }, new AbortController()));
  const { protocols: p2 } = setup({ landStatus: 500 });
  await assert.rejects(() => p2["st-chart"]({ url: "st-chart://10/163/357" }, new AbortController()));
  const { protocols: p3 } = setup({ chartOk: false });
  await assert.rejects(() => p3["st-chart"]({ url: "st-chart://10/163/357" }, new AbortController()));
});

test("an all-land vector tile (no water) leaves no chart at all", async () => {
  const empty = new Uint8Array(0).buffer;
  const { protocols, log } = setup({ landBody: empty });
  await protocols["st-chart"]({ url: "st-chart://10/163/357" }, new AbortController());
  const ops = log.filter((e) => e[0] === "drawImage" || e[0] === "fill").map((e) => e.join(":"));
  assert.deepEqual(ops, ["drawImage:chartimg:source-over", "drawImage:canvas:destination-in"], "empty mask -> chart fully cut");
});

test("st-land keeps its contract (same fetch, fail open on 204/404)", async () => {
  const { protocols } = setup({ landStatus: 204 });
  const r = await protocols["st-land"]({ url: "st-land://light/10/163/357" }, new AbortController());
  assert.equal(r.data.byteLength, 0);
});

test("st-land hands MapLibre an ImageBitmap of the mask canvas (no PNG round trip)", async () => {
  const { protocols, log } = setup();
  const r = await protocols["st-land"]({ url: "st-land://dark/10/163/357" }, new AbortController());
  assert.deepEqual(r.data, { tag: "tile" });
  assert.ok(log.some((e) => e[0] === "fill" && e[1] === "destination-out"), "water punched out of the land fill");
  assert.equal(/toBlob\(function \(blob\) \{\s*if \(!blob\) return reject\(new Error\("land mask blob failed"\)\)/.test(appJs), false);
});
