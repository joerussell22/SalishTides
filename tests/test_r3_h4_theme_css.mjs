// SalishTides EVOLVE R3 H4: Restored Light/Dark appearance, WCAG contrast & deterministic theme resolution.
// Run: node --test tests/test_r3_h4_theme_css.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readSite = (rel) => fs.readFileSync(path.join(ROOT, "site", rel), "utf8");

function parseHex(hex) {
  let h = hex.trim().replace(/^#/, "");
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  assert.match(h, /^[0-9a-f]{6}$/i, `expected 6-digit hex color, got ${hex}`);
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function relativeLuminance(hex) {
  const [r, g, b] = parseHex(hex).map((v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(hexA, hexB) {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

const round2 = (n) => Number(n.toFixed(2));

function parseThemeTokens(css) {
  const darkMatch = css.match(/:root,\s*html\[data-theme="dark"\]\s*\{([\s\S]*?)\}/);
  const lightMatch = css.match(/html\[data-theme="light"\]\s*\{([\s\S]*?)\}/);
  assert.ok(darkMatch && lightMatch, "tokens.css must define both dark and light theme blocks");

  const extract = (block) => {
    const map = {};
    for (const m of block.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)) {
      map[m[1]] = m[2].trim();
    }
    return map;
  };
  const darkRaw = extract(darkMatch[1]);
  const lightRaw = { ...darkRaw, ...extract(lightMatch[1]) };

  const resolve = (raw, expr, depth = 0) => {
    assert.ok(depth < 12, `cyclic token reference while resolving ${expr}`);
    const trimmed = String(expr || "").trim();
    if (trimmed.startsWith("--")) {
      return raw[trimmed] != null ? resolve(raw, raw[trimmed], depth + 1) : null;
    }
    const varMatch = trimmed.match(/^var\((--[a-z0-9-]+)(?:,\s*([\s\S]+))?\)$/i);
    if (varMatch) {
      const resolved = resolve(raw, varMatch[1], depth + 1);
      return resolved != null ? resolved : (varMatch[2] ? resolve(raw, varMatch[2], depth + 1) : null);
    }
    return trimmed.replace(/var\((--[a-z0-9-]+)(?:,\s*([^)]+))?\)/gi, (_, name, fb) => {
      const resolved = resolve(raw, name, depth + 1);
      return resolved != null ? resolved : (fb ? fb.trim() : "");
    });
  };

  return {
    dark: (expr) => resolve(darkRaw, expr),
    light: (expr) => resolve(lightRaw, expr),
  };
}

function extractColorFromShadow(shadowVal) {
  const m = String(shadowVal || "").match(/#[0-9a-f]{3,6}\b/i);
  return m ? m[0] : null;
}

const tokens = parseThemeTokens(readSite("tokens.css"));

test("H4-1: site/app.css eliminates undefined var(--mon) so Light-theme Run Calendar gridlines render", () => {
  const appCss = readSite("app.css");
  assert.doesNotMatch(appCss, /var\(--mon\)/, "undefined var(--mon) must not appear in site/app.css");

  const lightRules = [...appCss.matchAll(/html\[data-theme="light"\]\s+body\s+\.rc-body::before\{([^}]+)\}/g)];
  assert.ok(lightRules.length >= 1, "Light-theme .rc-body::before gridline rule must exist");
  const finalRule = lightRules[lightRules.length - 1][1];
  assert.match(
    finalRule,
    /background:\s*repeating-linear-gradient\(90deg,\s*var\(--line\)\s+0\s+1px,\s*transparent\s+1px\s+calc\(100%\s*\/\s*12\)\)/,
    "final Light-theme .rc-body::before rule must use valid 12-month calc(100% / 12) step with var(--line)"
  );
});

test("H4-2: .chip.wp uses existing inverted theme tokens and logs before/after contrast >= 4.5:1 in BOTH themes", () => {
  const discoverCss = readSite("discover.css");
  const m = discoverCss.match(/\.chip\.wp\{([^}]+)\}/);
  assert.ok(m, "site/discover.css must declare .chip.wp");
  const decl = m[1];
  const bgMatch = decl.match(/background\s*:\s*([^;]+)/);
  const fgMatch = decl.match(/color\s*:\s*([^;]+)/);
  assert.ok(bgMatch && fgMatch, ".chip.wp must declare background and color");
  assert.match(bgMatch[1], /var\(--st-inv-bg\b/, ".chip.wp background must use existing var(--st-inv-bg)");
  assert.match(fgMatch[1], /var\(--st-inv-ink\b/, ".chip.wp color must use existing var(--st-inv-ink)");

  const beforeAfter = { before: {}, after: {} };
  for (const theme of ["light", "dark"]) {
    const oldBg = tokens[theme]("--st-chalk-primary");
    const oldFg = tokens[theme]("--st-board-bg");
    const newBg = tokens[theme](bgMatch[1]);
    const newFg = tokens[theme](fgMatch[1]);
    const oldRatio = contrastRatio(oldFg, oldBg);
    const newRatio = contrastRatio(newFg, newBg);
    beforeAfter.before[theme] = { fg: oldFg, bg: oldBg, ratio: round2(oldRatio) };
    beforeAfter.after[theme] = { fg: newFg, bg: newBg, ratio: round2(newRatio) };
    assert.ok(
      newRatio >= 4.5,
      `${theme} .chip.wp contrast (${newFg} on ${newBg}) = ${newRatio.toFixed(2)}:1 must be >= 4.5:1`
    );
  }
  assert.ok(beforeAfter.before.light.ratio < 4.5, "baseline Light .chip.wp defect (< 4.5:1) confirmed");
  console.log("H4-2 .chip.wp before/after contrast:", JSON.stringify(beforeAfter));
});

test("H4-3: zero hardcoded #fff focus rings; before/after contrast >= 3.0:1 across BOTH themes and BOTH base extremes", () => {
  const appCss = readSite("app.css");
  const discoverCss = readSite("discover.css");

  for (const [name, css] of [["site/app.css", appCss], ["site/discover.css", discoverCss]]) {
    for (const line of css.split(/\r?\n/)) {
      if (/:focus-visible/.test(line)) {
        assert.doesNotMatch(
          line,
          /outline(?:-color)?\s*:[^;]*(?:#fff(?:fff)?\b|\bwhite\b)/i,
          `${name} must not hardcode #fff/white focus outline: ${line.trim()}`
        );
      }
    }
  }

  const requiredRules = [
    /\.card-snap-btn:focus-visible\{[^}]*outline:2px solid var\(--st-focus-ring[^}]*box-shadow:var\(--st-focus-halo/,
    /\.card-ctrls \.x:focus-visible,\.card-ctrls \.card-max:focus-visible\{[^}]*outline:2px solid var\(--st-focus-ring[^}]*box-shadow:var\(--st-focus-halo/,
    /\.wxstrip:focus-visible,\.wxpanel button:focus-visible,\.wxalert summary:focus-visible\{[^}]*outline:2px solid var\(--st-focus-ring[^}]*box-shadow:var\(--st-focus-halo/,
    /\.rc-wbtn:focus-visible,\.wl-open:focus-visible,\.ws-map:focus-visible,\.w-listbtn:focus-visible,\.wpill:focus-visible\{[^}]*outline:2px solid var\(--st-focus-ring[^}]*box-shadow:var\(--st-focus-halo/,
  ];
  for (const re of requiredRules) {
    assert.match(appCss, re, `site/app.css must tokenize focus rule matching ${re}`);
  }

  const darkRing = tokens.dark("--st-focus-ring");
  const lightRing = tokens.light("--st-focus-ring");
  const lightHalo = extractColorFromShadow(tokens.light("--st-focus-halo"));
  assert.ok(darkRing && lightRing && lightHalo, "existing --st-focus-ring and Light --st-focus-halo tokens must resolve");

  // Surface sets covering BOTH base extremes (lightest & darkest surface pairs) in BOTH themes.
  const darkExtremes = {
    darkestCanvasWater: tokens.dark("--st-canvas-water"),
    darkestMapWater: tokens.dark("--st-map-water"),
    boardBg: tokens.dark("--st-board-bg"),
    boardElevated: tokens.dark("--st-board-elevated"),
    mapLand: tokens.dark("--st-map-land"),
    lightestBoardPill: tokens.dark("--st-board-pill"),
  };
  const lightLightestExtremes = {
    lightestWhite: "#FFFFFF",
    boardElevatedParchment: tokens.light("--st-board-elevated"),
    controlIvory: tokens.light("--st-control-ivory"),
    mapLand: tokens.light("--st-map-land"),
  };
  const lightDarkestExtremes = {
    darkestButton: "#0A0E13",
    darkestPineCanvas: tokens.light("--st-canvas-obsidian"),
    mapWater: tokens.light("--st-map-water"),
  };

  const before = { dark: {}, lightOnLightest: {}, lightOnDarkest: {} };
  const after = { dark: {}, lightRingOnLightest: {}, lightHaloOnDarkest: {}, lightRingVsHalo: 0 };

  for (const [k, bg] of Object.entries(darkExtremes)) {
    before.dark[k] = round2(contrastRatio("#FFFFFF", bg));
    const r = contrastRatio(darkRing, bg);
    after.dark[k] = round2(r);
    assert.ok(r >= 3.0, `Dark focus ring ${darkRing} on ${k} (${bg}) = ${r.toFixed(2)}:1 >= 3:1`);
  }
  for (const [k, bg] of Object.entries(lightLightestExtremes)) {
    before.lightOnLightest[k] = round2(contrastRatio("#FFFFFF", bg));
    const r = contrastRatio(lightRing, bg);
    after.lightRingOnLightest[k] = round2(r);
    assert.ok(before.lightOnLightest[k] < 3.0, `baseline #fff fails on Light ${k} (${bg})`);
    assert.ok(r >= 3.0, `Light focus ring ${lightRing} on ${k} (${bg}) = ${r.toFixed(2)}:1 >= 3:1`);
  }
  // WCAG C40 two-color indicator: ring vs halo AND halo vs darkest Light surfaces must both clear >= 3:1.
  const ringVsHalo = contrastRatio(lightRing, lightHalo);
  after.lightRingVsHalo = round2(ringVsHalo);
  assert.ok(ringVsHalo >= 3.0, `Light focus ring ${lightRing} vs halo ${lightHalo} = ${ringVsHalo.toFixed(2)}:1 >= 3:1`);
  for (const [k, bg] of Object.entries(lightDarkestExtremes)) {
    before.lightOnDarkest[k] = round2(contrastRatio("#FFFFFF", bg));
    const r = contrastRatio(lightHalo, bg);
    after.lightHaloOnDarkest[k] = round2(r);
    assert.ok(r >= 3.0, `Light focus halo ${lightHalo} on ${k} (${bg}) = ${r.toFixed(2)}:1 >= 3:1`);
  }
  console.log("H4-3 focus before/after contrast:", JSON.stringify({ tokens: { darkRing, lightRing, lightHalo }, before, after }));
});

test("H4-4: deterministic theme resolution via single theme.js source (no duplicate logic in derbies.js or non-book HTML)", () => {
  const themeJs = readSite("theme.js");
  const derbiesJs = readSite("derbies.js");
  const derbiesHtml = readSite("derbies.html");

  // derbies.html loads theme.js before tokens.css; derbies.js reuses theme.js cleanly instead of duplicating/overwriting theme state.
  assert.ok(
    derbiesHtml.includes('<script src="./theme.js"></script>') &&
      derbiesHtml.indexOf("./theme.js") < derbiesHtml.indexOf("./tokens.css"),
    "derbies.html must load theme.js before tokens.css"
  );
  assert.doesNotMatch(
    derbiesJs,
    /st-theme|st_theme|dataset\.theme/,
    "derbies.js must reuse theme.js cleanly instead of duplicating or overwriting theme resolution"
  );

  // Check all non-book HTML pages: content pages load theme.js before tokens.css; none have inline st_theme/st-theme scripts.
  const htmlFiles = fs.readdirSync(path.join(ROOT, "site")).filter((f) => f.endsWith(".html") && f !== "book.html");
  for (const file of htmlFiles) {
    const html = readSite(file);
    assert.doesNotMatch(
      html,
      /<script(?:\s[^>]*)?>[\s\S]*?(?:st_theme|st-theme|dataset\.theme)[\s\S]*?<\/script>/i,
      `${file} must not contain an inconsistent inline theme-init script`
    );
    if (html.includes('href="./tokens.css"')) {
      assert.ok(
        html.includes('<script src="./theme.js"></script>') &&
          html.indexOf("./theme.js") < html.indexOf("./tokens.css"),
        `${file} must load ./theme.js before ./tokens.css`
      );
    }
  }

  function makeEnv(storeSpec) {
    const root = { dataset: {} };
    let metaColor = "#0B0E13";
    const metaEl = { setAttribute(k, v) { if (k === "content") metaColor = v; } };
    const ctx = {
      window: {},
      document: {
        documentElement: root,
        querySelector: (sel) => (sel === 'meta[name="theme-color"]' ? metaEl : null),
        getElementById: () => null,
        addEventListener() {},
      },
    };
    if (storeSpec === "getter-throws") {
      Object.defineProperty(ctx, "localStorage", {
        get() { throw new Error("SecurityError: storage denied"); },
      });
    } else if (storeSpec === "getitem-throws") {
      ctx.localStorage = { getItem() { throw new Error("SecurityError: getItem denied"); } };
    } else {
      ctx.localStorage = { getItem: (k) => (Object.prototype.hasOwnProperty.call(storeSpec, k) ? storeSpec[k] : null) };
    }
    return { ctx, root, getMetaColor: () => metaColor };
  }

  const cases = [
    { name: 'st_theme="light" beats st-theme="dark"', store: { st_theme: "light", "st-theme": "dark" }, expected: "light" },
    { name: 'st_theme="dark" beats st-theme="light"', store: { st_theme: "dark", "st-theme": "light" }, expected: "dark" },
    { name: 'invalid st_theme falls back to valid st-theme="dark"', store: { st_theme: "sepia", "st-theme": "dark" }, expected: "dark" },
    { name: 'empty st_theme falls back to valid st-theme="dark"', store: { st_theme: "", "st-theme": "dark" }, expected: "dark" },
    { name: 'invalid st_theme falls back to valid st-theme="light"', store: { st_theme: "auto", "st-theme": "light" }, expected: "light" },
    { name: 'valid st_theme="dark" with absent st-theme', store: { st_theme: "dark" }, expected: "dark" },
    { name: 'absent st_theme with valid st-theme="dark"', store: { "st-theme": "dark" }, expected: "dark" },
    { name: "both invalid fall back to default light", store: { st_theme: "neon", "st-theme": "midnight" }, expected: "light" },
    { name: "both absent fall back to default light", store: {}, expected: "light" },
    { name: "throwing localStorage.getItem falls back to default light without throwing", store: "getitem-throws", expected: "light" },
    { name: "throwing localStorage getter falls back to default light without throwing", store: "getter-throws", expected: "light" },
    { name: "corrupt st-derby-plan JSON does not break derbies page boot", store: { st_theme: "dark", "st-theme": "light", "st-derby-plan": "{corrupt" }, expected: "dark" },
  ];

  for (const c of cases) {
    const expectedMeta = c.expected === "light" ? "#1C343A" : "#0B0E13";

    // 1. theme.js standalone
    const envThemeOnly = makeEnv(c.store);
    vm.runInNewContext(themeJs, envThemeOnly.ctx);
    assert.equal(envThemeOnly.root.dataset.theme, c.expected, `theme.js alone: ${c.name}`);
    assert.equal(envThemeOnly.getMetaColor(), expectedMeta, `theme.js meta theme-color: ${c.name}`);

    // 2. Full derbies.html boot sequence: theme.js followed by derbies.js
    const envCombined = makeEnv(c.store);
    vm.runInNewContext(themeJs, envCombined.ctx);
    vm.runInNewContext(derbiesJs, envCombined.ctx);
    assert.equal(envCombined.root.dataset.theme, c.expected, `theme.js -> derbies.js: ${c.name}`);
    assert.equal(envCombined.getMetaColor(), expectedMeta, `theme.js -> derbies.js meta theme-color: ${c.name}`);
  }
});
