// Security Lane S2 regression tests: CSP meta, referrer meta, frame-buster,
// no inline executable scripts, rel="noopener noreferrer", and https-only derby links.
// Run: node --test scripts/test_security_headers.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITE = path.join(ROOT, "site");
const HTML_FILES = fs.readdirSync(SITE).filter((f) => f.endsWith(".html")).sort();

const EXPECTED_CSP =
  "default-src 'self'; script-src 'self' https://static.cloudflareinsights.com; style-src 'self' 'unsafe-inline'; " +
  "img-src 'self' data: blob: https://tiles.openfreemap.org https://basemap.nationalmap.gov https://gis.charttools.noaa.gov https://commons.wikimedia.org https://upload.wikimedia.org https://thumb.wikimedia.org; " +
  "connect-src 'self' https://api.weather.gov https://tiles.openfreemap.org https://basemap.nationalmap.gov https://gis.charttools.noaa.gov https://cloudflareinsights.com; " +
  "font-src 'self'; worker-src 'self' blob:; child-src 'self' blob:; manifest-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'self'; form-action 'none'; upgrade-insecure-requests";

const ALL_HTML_FILES = [
  ...HTML_FILES.map((f) => ({ rel: f, fbSrc: "./frame-bust.js" })),
  { rel: path.join("emblems", "preview.html"), fbSrc: "../frame-bust.js" },
];

test("every site HTML page (including emblems/preview.html) has the tested meta CSP, referrer policy, frame-buster, and no inline executable scripts", () => {
  assert.ok(HTML_FILES.length >= 8, "expected at least 8 site/*.html pages");
  for (const { rel, fbSrc } of ALL_HTML_FILES) {
    const html = fs.readFileSync(path.join(SITE, rel), "utf8");
    assert.ok(
      html.includes(`<meta http-equiv="Content-Security-Policy" content="${EXPECTED_CSP}">`),
      `${rel} must include exact tested meta CSP`
    );
    assert.ok(
      html.includes('<meta name="referrer" content="strict-origin-when-cross-origin">'),
      `${rel} must include strict-origin-when-cross-origin referrer meta`
    );
    assert.ok(
      html.includes(`<script src="${fbSrc}"></script>`),
      `${rel} must load ${fbSrc}`
    );
    const scriptTags = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
    for (const [, attrs, body] of scriptTags) {
      if (/\bsrc\s*=/i.test(attrs)) continue;
      if (/type\s*=\s*["']application\/ld\+json["']/i.test(attrs)) continue;
      assert.equal(body.trim(), "", `${rel} must not contain inline executable <script>`);
    }
  }
});

test("frame-bust.js checks window.top !== window.self and uses window.top.location.replace", () => {
  const js = fs.readFileSync(path.join(SITE, "frame-bust.js"), "utf8");
  assert.ok(js.includes("window.top === window.self") || js.includes("window.top !== window.self"));
  assert.ok(js.includes("window.top.location.replace(window.location.href)"));
});

test("app.js sets rel=noopener noreferrer on MapLibre attribution links after map load", () => {
  const js = fs.readFileSync(path.join(SITE, "app.js"), "utf8");
  assert.ok(js.includes('.maplibregl-ctrl-attrib a'));
  assert.ok(js.includes('a.rel = "noopener noreferrer"'));
});

test("every target=_blank link in site/*.html and site/*.js carries noopener and noreferrer", () => {
  const files = fs.readdirSync(SITE).filter((f) => (f.endsWith(".html") || f.endsWith(".js")) && f !== "sw.js");
  for (const file of files) {
    const lines = fs.readFileSync(path.join(SITE, file), "utf8").split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!line.includes("_blank")) continue;
      if (/\.target\s*=\s*["']_blank["']/.test(line)) {
        const next = lines[i + 1] || "";
        assert.match(next, /noopener noreferrer/, `${file}:${i + 1} DOM target=_blank must set rel="noopener noreferrer"`);
        continue;
      }
      if (line.includes("window.open(")) {
        assert.ok(line.includes("noopener") && line.includes("noreferrer"), `${file}:${i + 1} window.open must pass noopener,noreferrer`);
        continue;
      }
      if (file === "guides.js" && line.includes("rel=\"' + rel")) continue;
      assert.ok(
        line.includes("noopener") && line.includes("noreferrer"),
        `${file}:${i + 1} target=_blank must include rel="...noopener noreferrer..."`
      );
    }
  }
});

test("derbies data has zero http:// links and derbies.js only permits https://", () => {
  const derbiesJs = fs.readFileSync(path.join(SITE, "derbies.js"), "utf8");
  assert.ok(derbiesJs.includes("/^https:\\/\\//i"), "derbies.js safeUrl must enforce https://");
  assert.equal(derbiesJs.includes("https?:\\/\\/"), false, "derbies.js must not allow http://");
  const derbyDir = path.join(SITE, "data", "derbies");
  for (const file of fs.readdirSync(derbyDir).filter((f) => f.endsWith(".json"))) {
    const text = fs.readFileSync(path.join(derbyDir, file), "utf8");
    assert.equal(text.includes("http://"), false, `site/data/derbies/${file} must not contain http:// links`);
  }
});
