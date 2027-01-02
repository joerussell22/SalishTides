// Zero-dependency tests for Run 2 Lane 10a: SalishState helper, offline bar & directory fail-closed states.
// Run: node --test scripts/test_states.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const fetchJs = read("site/fetch.js");
const guidesJs = read("site/guides.js");
const sponsorsJs = read("site/sponsors.js");
const polishCss = read("site/polish.css");

function loadFetchApi(online = true) {
  const ctx = {
    window: null, console, URL, location: { href: "https://example.test/" },
    navigator: { onLine: online },
    document: { readyState: "complete", addEventListener() {}, body: null },
    addEventListener() {}, dispatchEvent() {}, Event: class {}
  };
  ctx.window = ctx;
  vm.runInNewContext(fetchJs, ctx, { filename: "site/fetch.js" });
  return ctx.SalishState;
}

test("SalishState.box renders escaped, accessible calm states with ↗ external links", () => {
  const S = loadFetchApi(false);
  assert.equal(S.isOffline(), true);
  const html = S.box({
    kind: "error", title: "Feed <unavailable>", detail: "Check connection.",
    retryLabel: "Retry", link: { href: "https://tidesandcurrents.noaa.gov/", label: "NOAA CO-OPS" }
  });
  assert.ok(html.includes('role="alert"') && html.includes("st-state-error"));
  assert.ok(html.includes("Feed &lt;unavailable&gt;"));
  assert.ok(html.includes('data-st-retry="1">Retry</button>'));
  assert.ok(html.includes("NOAA CO-OPS ↗</a>"));
  assert.equal(S.box({ link: { href: "javascript:alert(1)", label: "Bad" } }).includes("javascript:"), false);
});

test("guides.js and sponsors.js fail closed on fetch error instead of showing empty directory", () => {
  assert.ok(guidesJs.includes("Verified guide directory unavailable right now"));
  assert.ok(guidesJs.includes('countEl.textContent = state.error'));
  assert.ok(sponsorsJs.includes("Sponsor list unavailable right now"));
  assert.ok(sponsorsJs.includes("renderSponsors(null, true)"));
});

test("state CSS stays strictly on §25 font-size scale", () => {
  // Test the state and offline rules, including later theme/media overrides.
  // Unrelated widgets such as the layer legend share this stylesheet.
  const css = polishCss.replace(/\/\*[\s\S]*?\*\//g, "");
  const allowed = new Set([12, 14, 16, 20, 28]);
  const checked = new Set();
  for (const [, selector, declarations] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!/\.st-(?:state|offline-bar|skel)\b/.test(selector)) continue;
    for (const [, size] of declarations.matchAll(/font-size:\s*([0-9.]+)px/g)) {
      assert.ok(allowed.has(Number(size)), `off-scale font-size: ${selector.trim()} uses ${size}px`);
      for (const [, name] of selector.matchAll(/\.(st-[\w-]+)/g)) checked.add(name);
    }
  }
  for (const name of ["st-state", "st-state-title", "st-state-detail", "st-state-retry", "st-state-link", "st-offline-bar"])
    assert.ok(checked.has(name), `missing font rule for .${name}`);
});
