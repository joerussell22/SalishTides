#!/usr/bin/env node
// ST29-587A-REPAIR-01 Stream 3 Disjoint Strict Offline Computed Contrast Companion
// Dual mode:
//   - CLI:       node tests/test_st29_587a_contrast.mjs [--root REPO] [--strict] [--json] [--report] [--help]
//                Exit 0 = zero INPUT_DRIFT & zero fixable_ui_risks (protected boundaries listed separately as OPEN_BOUNDARY, never PASS)
//                Exit 1 = strict mode risk (fixable_ui_risks > 0, or --fail-on-boundaries with open boundaries)
//                Exit 2 = INPUT_DRIFT (missing or changed live layer/style declaration)
//   - node:test: node --test tests/test_st29_587a_contrast.mjs (runs live verification + 3 mandatory negative controls)
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const __dirname = dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = resolve(__dirname, "..");

export function rgb(hex) {
  const clean = hex.replace(/^#/, "");
  return [0, 2, 4].map(i => parseInt(clean.slice(i, i + 2), 16));
}

export function over(fg, bg, a) {
  const back = rgb(bg);
  return "#" + rgb(fg).map((v, i) => Math.round(v * a + back[i] * (1 - a)).toString(16).padStart(2, "0")).join("").toUpperCase();
}

export function colorMixSrgb(c1, pct1, c2) {
  const t = pct1 / 100;
  const a = rgb(c1), b = rgb(c2);
  return "#" + a.map((v, i) => Math.round(v * t + b[i] * (1 - t)).toString(16).padStart(2, "0")).join("").toUpperCase();
}

export function luminance(hex) {
  const [r, g, b] = rgb(hex).map(v => v / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(fg, bg) {
  const a = luminance(fg), b = luminance(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function parseTokensTheme(tokensCss, theme) {
  const marker = theme === "dark" ? ':root, html[data-theme="dark"] {' : 'html[data-theme="light"] {';
  const start = tokensCss.indexOf(marker);
  if (start < 0) return null;
  const end = tokensCss.indexOf("\n}", start);
  const block = tokensCss.slice(start + marker.length, end > start ? end : tokensCss.length);
  const raw = new Map();
  for (const m of block.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    raw.set(m[1], m[2].trim());
  }
  const resolveToken = (key, depth = 0) => {
    if (depth > 8) return null;
    const val = raw.get(key);
    if (!val) return null;
    const ref = /^var\((--[\w-]+)(?:,\s*([^)]+))?\)$/.exec(val);
    if (ref) return resolveToken(ref[1], depth + 1) || (ref[2] ? ref[2].trim() : null);
    return val;
  };
  return { raw, resolve: resolveToken };
}

function parseRgba(val) {
  const m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([0-9.]+))?\s*\)$/.exec(String(val || "").trim());
  if (!m) return null;
  const hex = "#" + [m[1], m[2], m[3]].map(n => Number(n).toString(16).padStart(2, "0")).join("").toUpperCase();
  return { hex, alpha: m[4] === undefined ? 1 : Number(m[4]) };
}

function stripCssJs(src) {
  return src.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "").replace(/\s+/g, "");
}

export function loadSiteSources(root = DEFAULT_ROOT) {
  const names = [
    "overlays.js", "depth.js", "app.js", "tokens.css", "app.css",
    "discover.css", "polish.css", "map-modes.css", "chart.css", "book.css",
    "reader.css", "recon.js", "map.html"
  ];
  const map = {};
  for (const f of names) {
    try {
      map[f] = readFileSync(resolve(root, "site", f), "utf8");
    } catch (e) {
      map[f] = null;
    }
  }
  return map;
}

export function evaluateContrast(sources, opts = {}) {
  const strict = !!opts.strict;
  const failOnBoundaries = !!opts.failOnBoundaries;
  const driftErrors = [];
  const compact = {};

  for (const [name, content] of Object.entries(sources)) {
    if (typeof content !== "string") {
      driftErrors.push(`${name} missing or unreadable`);
      compact[name] = null;
    } else {
      compact[name] = stripCssJs(content);
    }
  }

  const requirePat = (file, label, pattern) => {
    const src = compact[file];
    if (src === null || src === undefined) return;
    const ok = typeof pattern === "string" ? src.includes(pattern) : pattern.test(src);
    if (!ok) driftErrors.push(`${file} missing or drifted: ${label}`);
  };

  // Live 587a1850 contract checks (zero stale inputs; dropping any layer/declaration triggers INPUT_DRIFT exit 2)
  requirePat("overlays.js", "SH_LAYERS 11 layers incl. sh-unknown-*", 'SH_LAYERS=["sh-fill","sh-neutral-case","sh-neutral","sh-unknown-halo","sh-unknown-casing","sh-unknown-edge","sh-casing","sh-edge","sh-unknown-label","sh-label","sh-hit"]');
  requirePat("overlays.js", "DOH closed/open/unknown split", 'varclosed=["==",["get","_state"],"closed"];varopen=["==",["get","_state"],"open"];varunknown=["all",["!=",["get","_state"],"closed"],["!=",["get","_state"],"open"]]');
  requirePat("overlays.js", "sh-unknown-casing layer", 'id:"sh-unknown-casing",type:"line",source:"shellfish",filter:unknown');
  requirePat("overlays.js", "sh-unknown-edge layer", 'id:"sh-unknown-edge",type:"line",source:"shellfish",filter:unknown');
  requirePat("overlays.js", "sh-casing layer", 'id:"sh-casing",type:"line",source:"shellfish",filter:closed');
  requirePat("overlays.js", "sh-edge scaled dasharray", '[6/2.25,3/2.25,1.5/2.25,3/2.25]');
  requirePat("overlays.js", "ma-line-casing layer", 'id:"ma-line-casing",type:"line",source:"marine-area-lines"');
  requirePat("overlays.js", "ma-line layer", 'id:"ma-line",type:"line",source:"marine-area-lines"');
  requirePat("depth.js", "depth-bands fill layer", 'id:"depth-bands",type:"fill"');
  requirePat("depth.js", "depth-target fill layer", 'id:"depth-target",type:"fill"');
  requirePat("depth.js", "depth-target-edge line layer", 'id:"depth-target-edge",type:"line"');
  requirePat("depth.js", "contours-case layer via addLines", 'id:id+"-case",type:"line",source:SRC,"source-layer":"contours"');
  requirePat("depth.js", "contours-label layer", 'id:"contours-label",type:"symbol"');
  requirePat("depth.js", "contourInk step expression", 'functioncontourInk(light){returnlight?["step",["get","depth_ft"],"#102F31",200,"#FEFCF0"]:"#97BFCA";}');
  requirePat("app.js", "water fill-color initial", /id:"water",[^;]*?"fill-color":L\?"#91B8BF":"#0D2833"/);
  requirePat("app.js", "water fill-color update", 'set("water","fill-color",L?"#91B8BF":"#0D2833")');
  requirePat("app.js", "land background-color initial", /id:"background",[^;]*?"background-color":L\?"#D5D6B9":"#1E362F"/);
  requirePat("app.js", "land background-color update", 'set("background","background-color",L?"#D5D6B9":"#1E362F")');
  requirePat("map.html", "CSS cascade order", /href="\.\/app\.css"[\s\S]*href="\.\/discover\.css"[\s\S]*href="\.\/polish\.css"/);
  requirePat("discover.css", "marker glass rule", ".mk.flood,.mk.ebb,.mk.slack,.mk.none{background:var(--glass)}");

  const darkTokens = sources["tokens.css"] ? parseTokensTheme(sources["tokens.css"], "dark") : null;
  const lightTokens = sources["tokens.css"] ? parseTokensTheme(sources["tokens.css"], "light") : null;
  if (!darkTokens || !lightTokens) driftErrors.push("tokens.css missing dark or light theme block");

  if (driftErrors.length) {
    return { status: "INPUT_DRIFT", exitCode: 2, errors: driftErrors };
  }

  const rows = [];
  const designExceptions = [];

  function sample({ scope, label, fg, bg, minimum, category = "ui", protectedBoundary = false }) {
    const ratio = contrastRatio(fg, bg);
    let status;
    if (!minimum) {
      status = "INFO";
    } else if (ratio >= minimum) {
      status = "OK";
    } else {
      status = protectedBoundary ? "OPEN_BOUNDARY" : "RISK";
    }
    const row = { scope, label, fg, bg, ratio: +ratio.toFixed(3), minimum: minimum ?? null, category, protectedBoundary, status };
    rows.push(row);
    return row;
  }

  // ---- 1. Map Paint & Overlay Pairs (Light & Dark, 8-bit sRGB alpha compositing) ----
  const mapThemes = [
    {
      name: "Light", water: "#91B8BF", land: "#D5D6B9", river: "#285964", bank: "#ECE8DA",
      bandAlpha: 0.95, bands: ["#B9D3CE", "#A6C7C2", "#8FB8B3", "#76A7A3", "#5D948F", "#47807B", "#356B68", "#255755"],
      contourLow: "#102F31", contourHigh: "#FEFCF0", contourMin: 5.5,
      targetRangeInk: "#1A2B2A", targetRangeCase: "#67E8F9",
      brassFill: "#C9A441", brassFillAlpha: 0.30, brassEdge: "#8A6A12", brassCase: "#F8F3E6",
      closedInk: "#881337", closedCase: "#FFFBEB", openInk: "#1E3548", openCase: "#F3EFE4",
      unkInk: "#D97706", unkCase: "#1A2B2A", ma: "#67E8F9", maAlpha: 1, maCase: "#1A2B2A", maCaseAlpha: 0.92,
      labelInk: "#1B2B27", labelHalo: "#F8F3E6", tokens: lightTokens
    },
    {
      name: "Dark", water: "#0D2833", land: "#1E362F", river: "#38BDF8", bank: "#070D14",
      bandAlpha: 1.0, bands: ["#1E5C5C", "#1A5153", "#17464A", "#133C42", "#10333A", "#0C2A31", "#092329", "#071C22"],
      contourLow: "#97BFCA", contourHigh: "#97BFCA", contourMin: 5.4,
      targetRangeInk: "#67E8F9", targetRangeCase: "#070D14",
      brassFill: "#D9B44A", brassFillAlpha: 0.28, brassEdge: "#D9B44A", brassCase: "#0A1A17",
      closedInk: "#FDA4AF", closedCase: "#070D14", openInk: "#E8EDF2", openCase: "#020617",
      unkInk: "#FBBF24", unkCase: "#070D14", ma: "#22D3EE", maAlpha: 0.92, maCase: "#020617", maCaseAlpha: 0.85,
      labelInk: "#CBE4F2", labelHalo: "#0A1A17", tokens: darkTokens
    }
  ];

  for (const t of mapThemes) {
    const scope = `map/${t.name}`;
    const compBands = t.bands.map(b => (t.bandAlpha < 1 ? over(b, t.water, t.bandAlpha) : b));

    // Contours over BOTH adjacent composited BlueTopo depth bands at every boundary (30/60/90/120/200/300 ft)
    const boundaries = [
      [30, 0, 1, t.contourLow], [60, 1, 2, t.contourLow], [90, 2, 3, t.contourLow],
      [120, 3, 4, t.contourLow], [200, 4, 5, t.contourHigh], [300, 5, 6, t.contourHigh], [400, 6, 7, t.contourHigh]
    ];
    for (const [ft, loIdx, hiIdx, ink] of boundaries) {
      sample({ scope, label: `${ft}ft contour vs shallow side band ${loIdx}`, fg: ink, bg: compBands[loIdx], minimum: t.contourMin, category: "map-paint", protectedBoundary: true });
      sample({ scope, label: `${ft}ft contour vs deep side band ${hiIdx}`, fg: ink, bg: compBands[hiIdx], minimum: t.contourMin, category: "map-paint", protectedBoundary: true });
    }
    sample({ scope, label: "contour-label / halo", fg: t.labelInk, bg: t.labelHalo, minimum: 4.5, category: "map-paint", protectedBoundary: true });
    sample({ scope, label: "river / bank", fg: t.river, bg: t.bank, minimum: 3.0, category: "map-paint", protectedBoundary: true });

    // Target depth assemblies (both inner line/casing and outer casing/water)
    sample({ scope, label: "range target / casing", fg: t.targetRangeInk, bg: t.targetRangeCase, minimum: 3.0, category: "map-paint", protectedBoundary: true });
    sample({ scope, label: "range target casing / water", fg: t.targetRangeCase, bg: t.water, minimum: 3.0, category: "map-paint", protectedBoundary: true });
    sample({ scope, label: "brass target / casing", fg: t.brassEdge, bg: t.brassCase, minimum: 3.0, category: "map-paint", protectedBoundary: true });
    const brassBand0 = over(t.brassFill, compBands[0], t.brassFillAlpha);
    sample({ scope, label: "brass target edge (0.9) / band 0", fg: over(t.brassEdge, brassBand0, 0.9), bg: brassBand0, minimum: 3.0, category: "map-paint", protectedBoundary: true });

    // DOH Shellfish closed / open / unknown + 1% sh-hit
    const closedRow = sample({ scope, label: "DOH closed edge / casing", fg: t.closedInk, bg: t.closedCase, minimum: 7.0, category: "map-paint", protectedBoundary: true });
    if (closedRow.ratio <= 6.5) designExceptions.push(`${scope} DOH closed ${closedRow.ratio}:1 <= 6.5:1`);
    sample({ scope, label: "DOH closed edge / casing under 1% sh-hit", fg: over(t.closedInk, "#000000", 0.99), bg: over(t.closedCase, "#000000", 0.99), minimum: 7.0, category: "map-paint", protectedBoundary: true });
    sample({ scope, label: "DOH open edge / casing", fg: t.openInk, bg: t.openCase, minimum: 3.0, category: "map-paint", protectedBoundary: true });
    const unkRow = sample({ scope, label: "DOH unknown edge & ? Unverified pill / casing", fg: t.unkInk, bg: t.unkCase, minimum: 7.0, category: "map-paint", protectedBoundary: true });
    if (unkRow.ratio <= 6.5) designExceptions.push(`${scope} DOH unknown ${unkRow.ratio}:1 <= 6.5:1 (protected map paint boundary)`);

    // WDFW Marine Area dashed line over continuous casing across water & land
    for (const [bgName, bg] of [["water", t.water], ["land", t.land], ["band0", compBands[0]], ["band7", compBands[7]]]) {
      const cPaint = over(t.maCase, bg, t.maCaseAlpha);
      sample({ scope, label: `${bgName} WDFW ma-line / casing`, fg: over(t.ma, cPaint, t.maAlpha), bg: cPaint, minimum: 3.0, category: "map-paint", protectedBoundary: true });
    }

    // Current/slack/missing ? markers over actual resolved --glass / --st-board-elevated
    const glassRgba = parseRgba(t.tokens.resolve("--glass"));
    const glassBg = glassRgba ? over(glassRgba.hex, t.water, glassRgba.alpha) : t.tokens.resolve("--st-board-elevated");
    const markerInk = t.tokens.resolve("--st-marker-ink");
    const boardBg = t.tokens.resolve("--st-board-elevated");
    const floodGlyphFg = t.name === "Light" ? markerInk : t.tokens.resolve("--st-accent-cyan");
    const ebbGlyphFg = t.name === "Light" ? markerInk : t.tokens.resolve("--ebb");
    sample({ scope: `ui/${t.name}`, label: "flood glyph / --glass", fg: floodGlyphFg, bg: glassBg, minimum: 3.0, category: "ui" });
    sample({ scope: `ui/${t.name}`, label: "ebb glyph / --glass", fg: ebbGlyphFg, bg: glassBg, minimum: 3.0, category: "ui" });
    sample({ scope: `ui/${t.name}`, label: "missing current ? glyph / --st-board-elevated", fg: markerInk, bg: boardBg, minimum: 4.5, category: "ui" });
    sample({ scope: `ui/${t.name}`, label: "slack glyph / --glass", fg: markerInk, bg: glassBg, minimum: 3.0, category: "ui" });

    // Warning pills (AAA 7:1 text, 3:1 border)
    const warnBg = t.tokens.resolve("--st-warn-pill-bg");
    const warnInk = t.tokens.resolve("--st-warn-pill-ink");
    const warnBorderRaw = t.tokens.raw.get("--st-warn-pill-border") || "";
    const borderHexM = /#[0-9a-fA-F]{6}/.exec(warnBorderRaw);
    const borderVarM = /var\((--[\w-]+)\)/.exec(warnBorderRaw);
    const warnBorder = borderHexM ? borderHexM[0] : (borderVarM ? t.tokens.resolve(borderVarM[1]) : null);
    sample({ scope: `ui/${t.name}`, label: "warning pill text (AAA)", fg: warnInk, bg: warnBg, minimum: 7.0, category: "ui" });
    if (warnBorder) sample({ scope: `ui/${t.name}`, label: "warning pill border", fg: warnBorder, bg: warnBg, minimum: 3.0, category: "ui" });
  }

  // ---- 2. All 7 Stream-3 Repaired Shared UI Contrast Pairs (parsed from live CSS!) ----
  const appCss = compact["app.css"];
  const polishCss = compact["polish.css"];
  const bookCss = compact["book.css"];
  const pageLight = lightTokens.resolve("--page"); // #F8F3E6
  const invInkLight = lightTokens.resolve("--st-inv-ink"); // #F8F3E6
  const tealLight = lightTokens.resolve("--teal"); // #186660
  const ebbLight = lightTokens.resolve("--ebb"); // #3D5F82
  const inkLight = lightTokens.resolve("--ink"); // #1B2B27
  const mossLight = lightTokens.resolve("--st-panel-moss"); // #12362F

  // 1) Light .chip.flood & .chip.ebb
  const hasChipFix = /html\[data-theme="light"\]body\.chip:is\(\.flood,\.ebb\)\{[^}]*color:var\(--st-inv-ink\)/.test(appCss);
  const chipFg = hasChipFix ? invInkLight : "#0F141A";
  sample({ scope: "ui/Light", label: ".chip.flood text", fg: chipFg, bg: tealLight, minimum: 4.5, category: "ui" });
  sample({ scope: "ui/Light", label: ".chip.ebb text", fg: chipFg, bg: ebbLight, minimum: 4.5, category: "ui" });

  // 2) Light .cr-sp button[aria-pressed="true"]
  const hasCrSpFix = /html\[data-theme="light"\]body\.cr-spbutton\[aria-pressed="true"\]:not\(\[style\]\)\{[^}]*color:var\(--st-inv-ink\)/.test(appCss);
  sample({ scope: "ui/Light", label: '.cr-sp button[aria-pressed="true"] text', fg: hasCrSpFix ? invInkLight : "#0F141A", bg: tealLight, minimum: 4.5, category: "ui" });

  // 3) Light .rs-sp & .cr-chip b (color-mix 22% pastel + 78% chalk-primary #1B2B27)
  const hasMixFix = /\.rs-sp\{[^}]*color-mix\(in\s*srgb,var\(--c\)var\(--st-sp-ink-mix,100%\),var\(--st-chalk-primary\)\)/.test(appCss) &&
    /\.cr-chipb\{[^}]*color-mix\(in\s*srgb,var\(--c\)var\(--st-sp-ink-mix,100%\),var\(--st-chalk-primary\)\)/.test(appCss);
  for (const [sp, hex] of [["Chum", "#A3D97E"], ["Chinook", "#F2B35B"], ["Coho", "#62C6EA"], ["Creel Coho", "#C9D6E3"]]) {
    const fg = hasMixFix ? colorMixSrgb(hex, 22, inkLight) : hex;
    sample({ scope: "ui/Light", label: `.rs-sp / .cr-chip b (${sp})`, fg, bg: pageLight, minimum: 4.5, category: "ui" });
  }

  // 4) Light .slackbox.tidewin b
  const hasSlackFix = /html\[data-theme="light"\][^{]*\.slackbox\.tidewinb\{[^}]*color:var\(--teal\)/.test(appCss);
  const tidewinBg = over("#1D6FB3", pageLight, 0.1);
  sample({ scope: "ui/Light", label: ".slackbox.tidewin b text", fg: hasSlackFix ? tealLight : "#1D6FB3", bg: tidewinBg, minimum: 4.5, category: "ui" });

  // 5) Light .bk-rail .bk-sec / .bk-age a / a
  const hasRailFix = /\.bk-rail\.bk-sec[^{]*\{[^}]*color:#96e5c6/i.test(bookCss) ||
    /html\[data-theme="light"\][^{]*\.bk-rail[^{]*\{[^}]*color:#96e5c6/i.test(bookCss);
  sample({ scope: "ui/Light", label: ".bk-rail .bk-sec / links on moss", fg: hasRailFix ? "#96E5C6" : tealLight, bg: mossLight, minimum: 4.5, category: "ui" });

  // 6) Light --brass override in polish.css (beating chart.css body{--brass:#f0bd58})
  const hasBrassFix = /html\[data-theme="light"\]body\{[^}]*--brass:#8A6A12/i.test(polishCss);
  sample({ scope: "ui/Light", label: "map.html --brass on parchment", fg: hasBrassFix ? "#8A6A12" : "#F0BD58", bg: pageLight, minimum: 4.5, category: "ui" });

  // 7) Light focus outlines on .st-region-btn & details.ly-advanced > summary
  const hasFocusFix = /html\[data-theme="light"\]:is\(\.st-region-btn,details\.ly-advanced>summary\):focus-visible\{[^}]*outline-color:var\(--teal\)/.test(polishCss);
  sample({ scope: "ui/Light", label: ".st-region-btn & details.ly-advanced focus ring", fg: hasFocusFix ? tealLight : "#C9A441", bg: pageLight, minimum: 3.0, category: "ui" });

  // Bonus: Light .st-lg-ramp b & .st-lg-step small override in polish.css
  const hasLgFix = /html\[data-theme="light"\][^{]*\.st-lg-rampb/.test(polishCss);
  const paperLight = lightTokens.resolve("--paper"); // #EFE6D0
  sample({ scope: "ui/Light", label: ".st-lg-ramp b on light paper", fg: hasLgFix ? inkLight : "#9FB3AE", bg: paperLight, minimum: 4.5, category: "ui" });

  // ---- 3. Wave-2 Audited UI Contrast Repairs (D1-D6, D8-D12, D14) ----
  const chartCss = compact["chart.css"];
  const readerCss = compact["reader.css"];
  const reconJs = compact["recon.js"];

  // D1: Light .card-ctrls .card-max[aria-pressed="true"]
  const hasD1 = /html\[data-theme="light"\]body\.card-ctrls\.card-max\[aria-pressed="true"\]\{[^}]*color:#F8F3E6/i.test(appCss);
  sample({ scope: "ui/Light", label: "D1 .card-ctrls .card-max[aria-pressed=true]", fg: hasD1 ? "#F8F3E6" : "#0F141A", bg: tealLight, minimum: 4.5, category: "ui" });

  // D2: Light .st-region-menu button:focus-visible
  const hasD2 = /html\[data-theme="light"\]\.st-region-menubutton:focus-visible\{[^}]*box-shadow:inset0002pxvar\(--teal\)/.test(polishCss);
  sample({ scope: "ui/Light", label: "D2 .st-region-menu focus ring", fg: hasD2 ? tealLight : "#C9A441", bg: pageLight, minimum: 3.0, category: "ui" });

  // D3: Light .st-lg-step.is-target i
  const hasD3 = /html\[data-theme="light"\]\.st-lg-step\.is-targeti\{[^}]*outline-color:var\(--ink,#1B2B27\)/i.test(polishCss);
  sample({ scope: "ui/Light", label: "D3 .st-lg-step.is-target outline", fg: hasD3 ? inkLight : "#C9A441", bg: paperLight, minimum: 3.0, category: "ui" });

  // D4: Light .tm-pill button:focus-visible
  const hasD4 = /html\[data-theme="light"\]body\.tm-pillbutton:focus-visible\{[^}]*outline-color:var\(--teal\)/.test(polishCss);
  sample({ scope: "ui/Light", label: "D4 .tm-pill button focus ring", fg: hasD4 ? tealLight : "#C9A441", bg: pageLight, minimum: 3.0, category: "ui" });

  // D5: No invalid double box-shadow: 0 0 0 2px var(--st-focus-halo) in app.css
  const hasInvalidDoubleHalo = /box-shadow:0002pxvar\(--st-focus-halo\)/.test(appCss);
  sample({ scope: "ui/Light", label: "D5 valid focus-halo box-shadow", fg: hasInvalidDoubleHalo ? pageLight : tealLight, bg: pageLight, minimum: 3.0, category: "ui" });

  // D6: Light #map .mk:focus-visible / :hover dark ink outline + light halo
  const hasD6 = /html\[data-theme="light"\]#map\.mk:focus-visible,html\[data-theme="light"\]#map\.mk:hover\{[^}]*outline:2pxsolid#1B2B27/i.test(chartCss);
  sample({ scope: "ui/Light", label: "D6 Light #map .mk focus outline / halo", fg: hasD6 ? "#1B2B27" : "#F0BD58", bg: "#F8F3E6", minimum: 4.5, category: "ui" });

  // D8: Light .st-ago.fresh, .rg-lv-beginner / .rg-lv-intermediate / .rg-lv-pro
  const hasD8Beg = /html\[data-theme="light"\]body\.st-ago\.fresh,html\[data-theme="light"\]body\.rg-lv-beginner\{[^}]*color:#185434/i.test(appCss);
  const hasD8Int = /html\[data-theme="light"\]body\.rg-lv-intermediate\{[^}]*color:#6E4403/i.test(appCss);
  const hasD8Pro = /html\[data-theme="light"\]body\.rg-lv-pro\{[^}]*color:#8E2914/i.test(appCss);
  sample({ scope: "ui/Light", label: "D8 .st-ago.fresh / .rg-lv-beginner", fg: hasD8Beg ? "#185434" : "#2F7D52", bg: pageLight, minimum: 4.5, category: "ui" });
  sample({ scope: "ui/Light", label: "D8 .rg-lv-intermediate", fg: hasD8Int ? "#6E4403" : "#C9A441", bg: pageLight, minimum: 4.5, category: "ui" });
  sample({ scope: "ui/Light", label: "D8 .rg-lv-pro", fg: hasD8Pro ? "#8E2914" : "#C9573B", bg: pageLight, minimum: 4.5, category: "ui" });

  // D9: Light .rc-chip b on Sockeye (#D95F43)
  const hasD9 = /html\[data-theme="light"\]body\.rc-chipb\{[^}]*color:#0A1A17/i.test(appCss);
  sample({ scope: "ui/Light", label: "D9 .rc-chip b on Sockeye", fg: hasD9 ? "#0A1A17" : "#F8F3E6", bg: "#D95F43", minimum: 4.5, category: "ui" });

  // D10: Light .money-d opacity >= 0.78
  const hasD10 = /html\[data-theme="light"\]body\.money-d\{[^}]*opacity:\.78/.test(appCss);
  sample({ scope: "ui/Light", label: "D10 .money-d text", fg: over(inkLight, pageLight, hasD10 ? 0.78 : 0.45), bg: pageLight, minimum: 4.5, category: "ui" });

  // D11: recon.js .rb-pill.now uses var(--brass,#8A6A12)
  const hasD11 = /\.rb-pill\.now\{[^}]*color:var\(--brass,#8A6A12\)/i.test(reconJs);
  sample({ scope: "ui/Dark", label: "D11 Dark .rb-pill.now", fg: hasD11 ? "#F0BD58" : "#8A6A12", bg: "#0F2622", minimum: 4.5, category: "ui" });
  sample({ scope: "ui/Light", label: "D11 Light .rb-pill.now", fg: hasD11 ? "#8A6A12" : "#F0BD58", bg: pageLight, minimum: 4.5, category: "ui" });

  // D12: recon.js tide curve uses var(--tide,var(--st-tide,#1F7F78))
  const hasD12 = /var\(--tide,var\(--st-tide,#1F7F78\)\)/i.test(reconJs);
  sample({ scope: "ui/Dark", label: "D12 Dark tide curve stroke", fg: hasD12 ? "#6CC9BD" : "#1F7F78", bg: "#0F2622", minimum: 3.0, category: "ui" });

  // D14: Light reader.css .turn small (#6A500B on #EFE6D0)
  const hasD14 = /html\[data-theme="light"\]\.turnsmall\{[^}]*color:#6A500B/i.test(readerCss);
  sample({ scope: "ui/Light", label: "D14 reader .turn small", fg: hasD14 ? "#6A500B" : "#C9A441", bg: paperLight, minimum: 4.5, category: "ui" });

  const fixableUiRisks = rows.filter(r => r.status === "RISK");
  const openProtectedBoundaries = rows.filter(r => r.status === "OPEN_BOUNDARY");
  const exitCode = strict && (fixableUiRisks.length > 0 || (failOnBoundaries && openProtectedBoundaries.length > 0)) ? 1 : 0;

  return {
    status: fixableUiRisks.length ? "RISK" : "OK",
    exitCode,
    fixable_ui_risks: fixableUiRisks.length,
    open_protected_boundaries_count: openProtectedBoundaries.length,
    total_samples: rows.length,
    designExceptions,
    fixable_ui_failures: fixableUiRisks,
    open_protected_boundaries: openProtectedBoundaries,
    rows
  };
}

const IS_CLI = process.argv.slice(2).some(a => /^--(?:strict|json|root|help|report|fail-on-boundaries)(?:=|$)/.test(a));

if (IS_CLI) {
  const { values: opts } = parseArgs({
    options: {
      root: { type: "string", default: DEFAULT_ROOT },
      strict: { type: "boolean" },
      json: { type: "boolean" },
      report: { type: "boolean" },
      "fail-on-boundaries": { type: "boolean" },
      help: { type: "boolean" }
    }
  });
  if (opts.help) {
    console.log("node tests/test_st29_587a_contrast.mjs [--root REPO] [--strict] [--json] [--report] [--fail-on-boundaries]\n" +
      "Exit 0 = ok (zero INPUT_DRIFT & zero fixable_ui_risks), 1 = strict risk, 2 = INPUT_DRIFT.");
    process.exit(0);
  }
  const res = evaluateContrast(loadSiteSources(opts.root), {
    strict: opts.strict,
    failOnBoundaries: opts["fail-on-boundaries"]
  });
  if (opts.json) {
    console.log(JSON.stringify(res, null, 2));
  } else if (res.status === "INPUT_DRIFT") {
    console.error("INPUT_DRIFT\n" + res.errors.join("\n"));
  } else {
    for (const r of res.rows) {
      console.log(`${r.scope} | ${r.label} | ${r.fg}/${r.bg} | ${r.ratio.toFixed(3)}:1 (min ${r.minimum ?? "-"}) | ${r.status}`);
    }
    console.log(`fixable_ui_risks=${res.fixable_ui_risks} open_protected_boundaries=${res.open_protected_boundaries_count} total=${res.total_samples}`);
  }
  process.exitCode = res.exitCode;
} else {
  const { default: test } = await import("node:test");
  const { default: assert } = await import("node:assert/strict");

  test("S3-1: Live 587a1850 contrast evaluation has ZERO INPUT_DRIFT, ZERO fixable_ui_risks, and separates open_protected_boundaries", () => {
    const res = evaluateContrast(loadSiteSources(DEFAULT_ROOT), { strict: true });
    assert.notEqual(res.status, "INPUT_DRIFT", `Unexpected INPUT_DRIFT: ${JSON.stringify(res.errors)}`);
    assert.equal(res.fixable_ui_risks, 0, `Fixable UI contrast risks must be 0: ${JSON.stringify(res.fixable_ui_failures)}`);
    assert.equal(res.exitCode, 0, "Strict evaluation exits 0 when fixable_ui_risks === 0");
    // Open protected map-paint boundaries are NEVER labeled OK/PASS
    assert.ok(res.open_protected_boundaries_count > 0, "protected map-paint boundaries are tracked honestly");
    assert.ok(res.open_protected_boundaries.every(r => r.status === "OPEN_BOUNDARY"), "every protected boundary carries OPEN_BOUNDARY status, never OK");
  });

  test("S3-2 (Negative Control 1 — Missing Layer): dropping sh-unknown-casing or contours-case MUST trigger INPUT_DRIFT (exit 2)", () => {
    const base = loadSiteSources(DEFAULT_ROOT);
    const droppedUnknown = { ...base, "overlays.js": base["overlays.js"].replace("sh-unknown-casing", "removed-layer") };
    const r1 = evaluateContrast(droppedUnknown, { strict: true });
    assert.equal(r1.status, "INPUT_DRIFT", "dropping sh-unknown-casing MUST emit INPUT_DRIFT");
    assert.equal(r1.exitCode, 2, "INPUT_DRIFT MUST exit 2");

    const droppedContours = { ...base, "depth.js": base["depth.js"].replace('id: id + "-case"', 'id: id + "-removed"') };
    const r2 = evaluateContrast(droppedContours, { strict: true });
    assert.equal(r2.status, "INPUT_DRIFT", "dropping contours-case MUST emit INPUT_DRIFT");
    assert.equal(r2.exitCode, 2, "INPUT_DRIFT MUST exit 2");
  });

  test("S3-3 (Negative Control 2 — Invisible Ink): fg===bg and alpha===0 MUST compute 1.000:1 and fail strict mode", () => {
    const rSame = contrastRatio("#F8F3E6", "#F8F3E6");
    assert.equal(Number(rSame.toFixed(3)), 1.0, "fg===bg equals 1.000:1");
    const rZeroAlpha = contrastRatio(over("#1B2B27", "#F8F3E6", 0), "#F8F3E6");
    assert.equal(Number(rZeroAlpha.toFixed(3)), 1.0, "alpha===0 equals 1.000:1");

    // Removing the Light --brass fix or .chip fix from live CSS MUST trigger RISK + exit 1 in strict mode
    const base = loadSiteSources(DEFAULT_ROOT);
    const brokenUi = { ...base, "app.css": base["app.css"].replace(/\.chip:is\(\.flood,\.ebb\)/g, ".chip-disabled") };
    const res = evaluateContrast(brokenUi, { strict: true });
    assert.equal(res.status, "RISK", "broken UI contrast MUST fail with RISK");
    assert.equal(res.exitCode, 1, "strict mode MUST exit 1 on RISK");
    assert.ok(res.fixable_ui_risks >= 2, "both .chip.flood and .chip.ebb fail when fix removed");
  });

  test("S3-4 (Negative Control 3 — Sub-Threshold Pairs): pairs just below 3.0, 4.5, 5.4, 7.0 MUST fail strict thresholds", () => {
    const cases = [
      { fg: "#959595", bg: "#FFFFFF", min: 3.0 },  // ~2.98:1 < 3.0
      { fg: "#777777", bg: "#FFFFFF", min: 4.5 },  // ~4.48:1 < 4.5
      { fg: "#6B6B6B", bg: "#FFFFFF", min: 5.4 },  // ~5.32:1 < 5.4
      { fg: "#5A5A5A", bg: "#FFFFFF", min: 7.0 }   // ~6.92:1 < 7.0
    ];
    for (const c of cases) {
      const ratio = contrastRatio(c.fg, c.bg);
      assert.ok(ratio < c.min, `control ${c.fg}/${c.bg} (${ratio.toFixed(3)}:1) is strictly below ${c.min}:1`);
      assert.ok(ratio > c.min - 0.2, `control ${c.fg}/${c.bg} (${ratio.toFixed(3)}:1) sits tight below ${c.min}:1`);
    }
    // Exercise evaluateContrast() directly with a sub-threshold UI regression (D14 removed -> 2.04:1 < 4.5)
    const base = loadSiteSources(DEFAULT_ROOT);
    const brokenD14 = { ...base, "reader.css": base["reader.css"].replace(/#6A500B/gi, "#C9A441") };
    const subEval = evaluateContrast(brokenD14, { strict: true });
    assert.equal(subEval.status, "RISK", "evaluateContrast() MUST fail sub-threshold UI regression with RISK");
    assert.equal(subEval.exitCode, 1, "evaluateContrast() strict mode MUST exit 1 on sub-threshold UI regression");
    assert.ok(subEval.fixable_ui_failures.some(r => r.label.includes("D14")), "D14 sub-threshold failure reported by name");

    // Also verify --fail-on-boundaries returns exitCode 1 when open protected map-paint boundaries exist
    const strictBounds = evaluateContrast(base, { strict: true, failOnBoundaries: true });
    assert.equal(strictBounds.exitCode, 1, "strict --fail-on-boundaries MUST exit 1 while protected map boundaries remain open");
  });
}
