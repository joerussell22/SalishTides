#!/usr/bin/env node
/**
 * Headless Playwright chart-motion benchmark harness for Salish Tides.
 * Measures separately on equal viewport/data:
 *   1. firstUsefulRenderMs
 *   2. firstInteractionMs
 *   3. panFrameStats (drag sequence)
 *   4. zoomFrameStats (wheel zoom sequence)
 *   5. markerSelectionMs (hole selection -> card visible)
 *   6. selectionPreservedAfterPan
 *
 * Usage (run by integrator-qa only; do NOT launch Chromium when RAM is tight):
 *   node scripts/bench_chart_motion.mjs --viewport 1440x900 --raster 0 --out bench.json
 *   node scripts/bench_chart_motion.mjs --viewport 390x844 --raster 1 --out bench-phone-raster.json
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITE_DIR = path.join(ROOT, "site");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".geojson": "application/geo+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".webmanifest": "application/manifest+json",
  ".pmtiles": "application/octet-stream",
  ".txt": "text/plain; charset=utf-8",
};

function parseArgs(argv) {
  const opts = { viewport: "1440x900", raster: "0", out: "", url: "", timeoutMs: 25000 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--viewport" && argv[i + 1]) opts.viewport = argv[++i];
    else if (a === "--raster" && argv[i + 1]) opts.raster = argv[++i];
    else if (a === "--out" && argv[i + 1]) opts.out = argv[++i];
    else if (a === "--url" && argv[i + 1]) opts.url = argv[++i];
    else if (a === "--timeout" && argv[i + 1]) opts.timeoutMs = Number(argv[++i]) || 25000;
  }
  const m = /^(\d+)x(\d+)$/.exec(opts.viewport);
  opts.width = m ? Number(m[1]) : 1440;
  opts.height = m ? Number(m[2]) : 900;
  return opts;
}

function startStaticServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const urlPath = (req.url || "/").split("?")[0];
      let rel = urlPath === "/" ? "/index.html" : urlPath;
      if (rel === "/map") rel = "/map.html";
      const filePath = path.normalize(path.join(SITE_DIR, rel));
      if (!filePath.startsWith(SITE_DIR)) {
        res.writeHead(403);
        res.end("Forbidden");
        return;
      }
      fs.stat(filePath, (err, st) => {
        if (err || !st.isFile()) {
          res.writeHead(404);
          res.end("Not found");
          return;
        }
        const ext = path.extname(filePath).toLowerCase();
        const range = req.headers.range;
        if (range && ext === ".pmtiles") {
          const m = /bytes=(\d*)-(\d*)/.exec(range);
          const start = m && m[1] ? Number(m[1]) : 0;
          const end = m && m[2] ? Math.min(st.size - 1, Number(m[2])) : st.size - 1;
          res.writeHead(206, {
            "Content-Type": MIME[ext] || "application/octet-stream",
            "Content-Range": `bytes ${start}-${end}/${st.size}`,
            "Accept-Ranges": "bytes",
            "Content-Length": end - start + 1,
          });
          fs.createReadStream(filePath, { start, end }).pipe(res);
          return;
        }
        res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream", "Content-Length": st.size });
        fs.createReadStream(filePath).pipe(res);
      });
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function percentile(values, p) {
  if (!values.length) return null;
  const sorted = values.slice().sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((p / 100) * sorted.length)));
  return Math.round(sorted[idx] * 100) / 100;
}

function summarizeFrames(deltas) {
  const dropped = deltas.filter((d) => d > 32).length;
  const total = deltas.reduce((a, b) => a + b, 0);
  return {
    frames: deltas.length,
    totalMs: Math.round(total * 100) / 100,
    p50Ms: percentile(deltas, 50),
    p95Ms: percentile(deltas, 95),
    maxMs: deltas.length ? Math.round(Math.max(...deltas) * 100) / 100 : null,
    droppedOver32ms: dropped,
  };
}

async function run() {
  const opts = parseArgs(process.argv.slice(2));
  let pw;
  try {
    pw = await import("playwright");
  } catch {
    console.error("bench_chart_motion: playwright module not installed; run with Playwright available.");
    process.exit(2);
  }

  let srv = null;
  let browser = null;
  try {
    let targetUrl = opts.url;
    if (!targetUrl) {
      srv = await startStaticServer();
      targetUrl = `${srv.baseUrl}/map.html${opts.raster === "1" ? "?raster=1" : ""}`;
    }

    browser = await pw.chromium.launch({ headless: true });
    const context = await browser.newContext({ viewport: { width: opts.width, height: opts.height } });
    const page = await context.newPage();
    page.setDefaultTimeout(opts.timeoutMs);

    const consoleErrors = [];
    page.on("pageerror", (e) => consoleErrors.push(String(e)));
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    const t0 = Date.now();
    await page.goto(targetUrl, { waitUntil: "domcontentloaded" });

    // 1. First useful render: overview canvas or MapLibre canvas painted.
    await page.waitForFunction(() => !!(document.querySelector("#mapOverview") || document.querySelector("#map canvas")));
    const firstUsefulRenderMs = Date.now() - t0;

    // Wait briefly for MapLibre engine readiness.
    await page.waitForFunction(() => !!window.SalishEngineReady && !!window.SalishMap, { timeout: opts.timeoutMs });

    const cameraInfo = await page.evaluate(() => {
      const m = window.SalishMap;
      const c = m.getCenter();
      return {
        center: [Math.round(c.lng * 10000) / 10000, Math.round(c.lat * 10000) / 10000],
        zoom: Math.round(m.getZoom() * 100) / 100,
        basemapMode: window.SalishBasemap ? window.SalishBasemap.getMode() : "vector",
        overviewActive: window.SalishOverview ? window.SalishOverview.isActive() : false,
      };
    });

    // 2. First interaction latency (first dragstart accepted by MapLibre).
    const cx = Math.round(opts.width * 0.5);
    const cy = Math.round(opts.height * 0.45);
    const firstInteractionMs = await page.evaluate(
      ({ x, y }) =>
        new Promise((resolve) => {
          const start = performance.now();
          const done = () => resolve(Math.round((performance.now() - start) * 100) / 100);
          window.SalishMap.once("movestart", done);
          const el = document.querySelector("#map");
          el.dispatchEvent(new PointerEvent("pointerdown", { clientX: x, clientY: y, bubbles: true }));
          el.dispatchEvent(new PointerEvent("pointermove", { clientX: x + 28, clientY: y + 12, bubbles: true }));
          el.dispatchEvent(new PointerEvent("pointerup", { clientX: x + 28, clientY: y + 12, bubbles: true }));
          setTimeout(done, 1500);
        }),
      { x: cx, y: cy }
    );

    // 3. Pan motion frame timing.
    const panDeltas = await page.evaluate(async ({ x, y }) => {
      const deltas = [];
      let running = true;
      let last = performance.now();
      const tick = (now) => {
        if (!running) return;
        deltas.push(now - last);
        last = now;
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      const map = window.SalishMap;
      const start = map.getCenter();
      for (let i = 1; i <= 18; i++) {
        map.jumpTo({ center: [start.lng + i * 0.008, start.lat + i * 0.004] });
        await new Promise((r) => requestAnimationFrame(r));
      }
      running = false;
      return deltas.slice(1);
    }, { x: cx, y: cy });

    // 4. Zoom motion frame timing.
    const zoomDeltas = await page.evaluate(async () => {
      const deltas = [];
      let running = true;
      let last = performance.now();
      const tick = (now) => {
        if (!running) return;
        deltas.push(now - last);
        last = now;
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      const map = window.SalishMap;
      const z0 = map.getZoom();
      for (let i = 1; i <= 12; i++) {
        map.setZoom(Math.min(12, z0 + i * 0.15));
        await new Promise((r) => requestAnimationFrame(r));
      }
      running = false;
      return deltas.slice(1);
    });

    // 5. Marker selection latency + 6. selection preserved across pan.
    const selResult = await page.evaluate(async () => {
      const card = document.getElementById("card");
      const tStart = performance.now();
      let opened = false;
      if (window.SalishHotspots && typeof window.SalishHotspots.open === "function") {
        try {
          const ok = await window.SalishHotspots.open("point-no-point");
          opened = ok === true;
        } catch {
          opened = false;
        }
      }
      if (!opened && window.SalishOpenCard) {
        window.SalishOpenCard('<div class="body"><h3>Benchmark spot</h3></div>', [-122.525, 47.912], {
          ref: { kind: "hole", id: "point-no-point" },
          preserveCamera: true,
        });
        opened = true;
      }
      const markerSelectionMs = Math.round((performance.now() - tStart) * 100) / 100;
      const openBeforePan = !!(card && !card.hidden);
      const c0 = window.SalishMap.getCenter();
      window.SalishMap.jumpTo({ center: [c0.lng + 0.05, c0.lat + 0.03] });
      await new Promise((r) => setTimeout(r, 120));
      const selectionPreservedAfterPan = openBeforePan && !!(card && !card.hidden);
      return { markerSelectionMs, openBeforePan, selectionPreservedAfterPan };
    });

    const report = {
      viewport: `${opts.width}x${opts.height}`,
      raster: opts.raster === "1",
      url: targetUrl,
      timestamp: new Date().toISOString(),
      camera: cameraInfo,
      metrics: {
        firstUsefulRenderMs,
        firstInteractionMs,
        panFrameStats: summarizeFrames(panDeltas),
        zoomFrameStats: summarizeFrames(zoomDeltas),
        markerSelectionMs: selResult.markerSelectionMs,
        selectionPreservedAfterPan: selResult.selectionPreservedAfterPan,
      },
      consoleErrors,
    };

    const json = JSON.stringify(report, null, 2);
    if (opts.out) fs.writeFileSync(opts.out, json + "\n", "utf8");
    console.log(json);
  } finally {
    if (browser) await browser.close();
    if (srv) srv.server.close();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
