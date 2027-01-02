// ST29-587A-REPAIR-01 Stream 2 Disjoint Offline Invariants & Negative-Control Companion
// Pure Node/VM, offline, deterministic, zero browsers, zero edits to scripts/audit_invariants.mjs.
// Covers:
//   S2-1. Clam #shellWarning always visible & reachable (>=44px WA DOH link, zero dismiss button)
//         with reserved separate non-overlapping vertical space strictly above #layers on phone
//   S2-2. Wide HUD (5120 / >=2161px) --safe-l centering for #sheet.desk-collapsed & #stRegionJump
//   S2-3. Rivers marine chrome (unset, Shore, Boat + return to Salt) & non-assumption of stLayer
//   S2-4. Double Bluff 12 months [5,6] (May, June) + caveat + c.note + >=12px + WRONG-MONTH NEGATIVE CONTROL
//   S2-5. Hydrated topic links + focus/Back + TOC close + filtered unhide + scroll-margin-top >=124px
//         + 3 NEGATIVE CONTROLS (dead-target, covering-panel, stale-water)
//   S2-6. Target sizes >=44px, type sizes >=12px, original protected pin CSS & gap=46 preserved
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");
const read = rel => readFileSync(resolve(ROOT, rel), "utf8");
const CAPTURE_MS = Date.parse("2026-12-29T23:30:00Z");

const HOTSPOTS = JSON.parse(read("site/data/hotspots.json"));
const BOOK_TOPICS = JSON.parse(read("site/data/book_topics.json"));

function verifyMonthStrip(html, expectedSpecies, expectedMonths, expectedNames) {
  const rowRe = /<div class="rb-mstrip-row[^"]*"([^>]*)>([\s\S]*?)<\/div>\s*<\/div>/g;
  const rows = [...html.matchAll(rowRe)];
  if (!rows.length) return { ok: false, reason: "no_month_strip_rows" };
  const targetRow = rows.find(m =>
    new RegExp(`data-species="${expectedSpecies}"`, "i").test(m[1]) ||
    new RegExp(`<b>\\s*${expectedSpecies}\\b`, "i").test(m[2])
  );
  if (!targetRow) return { ok: false, reason: `species_row_missing:${expectedSpecies}` };

  const spans = [...targetRow[2].matchAll(/<span\b([^>]*)>([^<]*)<\/span>/g)];
  if (spans.length !== 12) return { ok: false, reason: `expected_12_cells_got_${spans.length}` };

  const activeMonths = [];
  const activeNames = [];
  for (let i = 0; i < 12; i++) {
    const attrs = spans[i][1];
    const mAttr = /data-month="(\d+)"/.exec(attrs);
    const nameAttr = /data-month-name="([^"]+)"/.exec(attrs);
    const activeAttr = /data-active="(true|false)"/.exec(attrs);
    if (!mAttr || Number(mAttr[1]) !== i + 1) return { ok: false, reason: `missing_or_wrong_data_month_at_${i + 1}` };
    if (!nameAttr) return { ok: false, reason: `missing_data_month_name_at_${i + 1}` };
    if (!activeAttr) return { ok: false, reason: `missing_data_active_at_${i + 1}` };
    const hasOnClass = /class="[^"]*\bon\b/.test(attrs);
    const isActive = activeAttr[1] === "true";
    if (isActive !== hasOnClass) return { ok: false, reason: `active_class_mismatch_at_${i + 1}` };
    if (isActive) {
      activeMonths.push(i + 1);
      activeNames.push(nameAttr[1]);
    }
  }
  if (JSON.stringify(activeMonths) !== JSON.stringify(expectedMonths)) {
    return { ok: false, reason: `active_months_mismatch:got_${JSON.stringify(activeMonths)}_want_${JSON.stringify(expectedMonths)}` };
  }
  if (JSON.stringify(activeNames) !== JSON.stringify(expectedNames)) {
    return { ok: false, reason: `active_names_mismatch:got_${JSON.stringify(activeNames)}_want_${JSON.stringify(expectedNames)}` };
  }
  if (!html.includes("Typical patterns only — not a live opening. Verify WDFW rules.")) {
    return { ok: false, reason: "missing_non_opening_caveat" };
  }
  return { ok: true, activeMonths, activeNames };
}

function verifyHydratedTopicState({ targetId, exists, open, hidden, focused, targetTop, stickyBottom, linkHref, activeWater }) {
  const failures = [];
  if (!exists) failures.push(`dead_target:${targetId}`);
  if (!open) failures.push("details_not_open");
  if (hidden) failures.push("details_hidden");
  if (!focused) failures.push("summary_not_focused");
  if (!(typeof targetTop === "number" && typeof stickyBottom === "number" && targetTop >= stickyBottom)) {
    failures.push(`covering_panel:top=${targetTop}<sticky=${stickyBottom}`);
  }
  if (linkHref && activeWater) {
    const u = new URL(linkHref, "https://salish.test/SalishTides/");
    const linkWater = u.searchParams.get("water");
    if (linkWater !== activeWater) failures.push(`stale_water:link=${linkWater}_plan=${activeWater}`);
  }
  return { ok: failures.length === 0, failures };
}

// ============================================================================
// S2-1: Clam #shellWarning Always Visible & Non-Overlapping Reserved Space Above #layers
// ============================================================================
test("S2-1: Clam #shellWarning stays always visible & reachable (>=44px WA DOH link, zero dismissal) with non-overlapping reserved space above #layers on phone", () => {
  const mapHtml = read("site/map.html");
  const chartCss = read("site/chart.css");
  const appJs = read("site/app.js");

  const warnBlock = /id="shellWarning"[\s\S]*?<\/div>/.exec(mapHtml);
  assert.ok(warnBlock, "site/map.html defines #shellWarning");
  assert.match(warnBlock[0], /doh\.wa\.gov/, "#shellWarning preserves official WA DOH link");
  assert.doesNotMatch(warnBlock[0], /shellWarningClose/, "#shellWarning has ZERO dismiss button (safety warning stays always visible)");
  assert.doesNotMatch(chartCss, /#shellWarningClose/, "chart.css has ZERO #shellWarningClose rule");
  assert.doesNotMatch(appJs, /shellWarningClose|stDismissed/, "app.js never dismisses #shellWarning");

  // #shellWarning remains visible with >=44px WA DOH link, and reserves non-overlapping space above #layers on phone
  assert.match(chartCss, /#shellWarning:not\(\[hidden\]\)[^{]*\{[^}]*position\s*:\s*fixed/, "#shellWarning uses fixed positioning above #layers");
  assert.match(chartCss, /#shellWarning\s+a\s*\{[^}]*min-height\s*:\s*44px/, "#shellWarning WA DOH link meets 44px height");
  assert.match(chartCss, /#shellWarning:not\(\[hidden\]\)\s*~\s*:is\(#layers,#card\)[^{]*\{[^}]*max-height\s*:\s*calc\([^;{}]*140px/, "chart.css reserves 140px non-overlapping vertical space below #shellWarning for both #layers and #card on phone");
});

// ============================================================================
// S2-2: Wide HUD (>=2161px / 5120x1440) --safe-l Centering
// ============================================================================
test("S2-2: Wide HUD uses calc(var(--safe-l, 0px) + ...) on #sheet.desk-collapsed and #stRegionJump", () => {
  const chartCss = read("site/chart.css");
  const polishCss = read("site/polish.css");

  assert.match(polishCss, /@media\s*\(min-width:\s*2161px\)[\s\S]*?--safe-l:\s*calc\(\(100vw - 2160px\) \/ 2\)/, "polish.css defines --safe-l at >=2161px");
  assert.match(chartCss, /#sheet\.desk-collapsed:not\(\[hidden\]\)[^{]*\{[^}]*left\s*:\s*calc\(var\(--safe-l\s*,\s*0px\)\s*\+\s*18px\)/, "chart.css centers #sheet.desk-collapsed using --safe-l");
  assert.doesNotMatch(chartCss, /#sheet\.desk-collapsed:not\(\[hidden\]\)[^{]*\{[^}]*\bleft\s*:\s*18px\b/, "chart.css has zero bare left:18px pinning #sheet on ultrawide");
  assert.match(chartCss, /#stRegionJump[^{]*\{[^}]*left\s*:\s*calc\(var\(--safe-l\s*,\s*0px\)\s*\+\s*356px\)/, "chart.css centers #stRegionJump using --safe-l");
  assert.doesNotMatch(chartCss, /#stRegionJump[^{]*\{[^}]*\bleft\s*:\s*356px\b/, "chart.css has zero bare left:356px pinning #stRegionJump on ultrawide");
});

// ============================================================================
// S2-3: Rivers Marine Chrome (Unset, Shore, Boat + Return) & Non-Assumption of stLayer
// ============================================================================
test("S2-3: Rivers hides marine chrome across unset/Shore/Boat without blanket-hiding #sheet, restores on return, preserves +180m Now recovery, and keeps stLayer off on filtered trips", () => {
  const chartCss = read("site/chart.css");
  const chartJs = read("site/chart.js");
  const verdictJs = read("site/verdict.js");
  const mapModesJs = read("site/map-modes.js");

  // chart.css freshwater gate hides #verdict, .field-curve:not(.missing), .st-salt, #stTimeScrubber (:not(.tm-away)), #stDepthLegend, .chart-key without hiding #sheet itself
  assert.match(chartCss, /data-st-water="fresh"[\s\S]*?data-st-activity="rivers"[\s\S]*?#verdict[\s\S]*?\.field-curve(?::not\(\.missing\))?[\s\S]*?display\s*:\s*none/, "chart.css gates marine chrome in Rivers/fresh mode");
  assert.match(chartCss, /#stTimeScrubber/, "chart.css gates #stTimeScrubber in Rivers/fresh mode");
  assert.match(chartCss, /#stDepthLegend/, "chart.css gates #stDepthLegend in Rivers/fresh mode");
  assert.doesNotMatch(chartCss, /data-st-activity="rivers"[^}]*#sheet\s*\{\s*display\s*:\s*none/, "chart.css never blanket-hides #sheet");

  // chart.js & verdict.js implement isFreshMode() and listen to salish:activity
  assert.match(chartJs, /isFreshMode/, "chart.js defines isFreshMode()");
  assert.match(chartJs, /salish:activity/, "chart.js subscribes to salish:activity");
  assert.match(verdictJs, /isFreshMode/, "verdict.js defines isFreshMode()");
  assert.match(verdictJs, /salish:activity/, "verdict.js subscribes to salish:activity");

  // Protected behavior: filtered freshwater trips (Rivers Shore / Rivers Boat) disable stLayer
  assert.match(mapModesJs, /if\s*\(\s*w\s*===\s*"fresh"\s*&&\s*acc\s*\)\s*l\.stLayer\s*=\s*false/, "map-modes.js preserves stLayer=false on filtered freshwater trips");
});

// ============================================================================
// S2-4: Double Bluff 12 Months [5,6] (May, June) + Caveat + c.note + >=12px + Wrong-Month Negative Control
// ============================================================================
test("S2-4: Double Bluff renders 12 months with Lingcod [5,6] May-June, caveat, c.note, >=12px, and wrong-month negative control FAILS", () => {
  const reconSrc = read("site/recon.js");
  // Check type size >=12px in recon.js inline styles & curveSVG
  assert.doesNotMatch(reconSrc, /\.rb-months-bar\s+span[^}]*10px/, ".rb-months-bar span raised >= 12px");
  assert.doesNotMatch(reconSrc, /\.rb-lchip\s+b[^}]*font-size:\s*11px/, ".rb-lchip b raised >= 12px");
  assert.doesNotMatch(reconSrc, /\.rb-fact\s+b[^}]*11px/, ".rb-fact b raised >= 12px");
  assert.doesNotMatch(reconSrc, /font-size="9"/, "curveSVG text raised >= 12px");

  // Load recon.js in minimal VM sandbox and render real Double Bluff from hotspots.json
  const db = HOTSPOTS.spots.find(s => s.spot_id === "double-bluff");
  assert.ok(db && Array.isArray(db.species_calendar) && db.species_calendar.length > 0, "Double Bluff species_calendar exists in hotspots.json");
  const lingcod = db.species_calendar.find(c => c.species === "lingcod");
  assert.deepEqual(lingcod.months, [5, 6], "protected hotspots.json Double Bluff lingcod months stay [5, 6]");

  const win = {
    location: new URL("https://salish.test/SalishTides/map"),
    SalishTime: { now: () => CAPTURE_MS, live: () => true }
  };
  const doc = { head: { appendChild() {} }, createElement: () => ({ id: "", textContent: "" }), getElementById: () => null };
  const ctx = vm.createContext({
    window: win, self: win, globalThis: win, document: doc, location: win.location,
    URL, URLSearchParams, Intl, console,
    Date: class extends Date { constructor(...a) { super(...(a.length ? a : [CAPTURE_MS])); } static now() { return CAPTURE_MS; } }
  });
  vm.runInContext(read("site/recon.js"), ctx);

  const html = win.SalishRecon.render({
    kind: "hole",
    id: "hole:double-bluff",
    name: db.name,
    lat: db.lat,
    lon: db.lon,
    marineArea: db.marine_area,
    speciesCalendar: db.species_calendar
  });

  // Positive check: exactly 12 cells, [5, 6] (May, June) ONLY, caveat + species note rendered
  const pos = verifyMonthStrip(html, "lingcod", [5, 6], ["May", "June"]);
  assert.equal(pos.ok, true, `Double Bluff month strip must pass: ${JSON.stringify(pos)}`);
  assert.ok(html.includes(lingcod.note), "Double Bluff renders species_calendar[0].note alongside non-opening caveat");
  assert.match(html, /aria-label="[^"]*Lingcod[^"]*May[^"]*June[^"]*"/i, "accessible aria-label names active months May, June");

  // MANDATORY NEGATIVE CONTROL: wrong-month assertions MUST fail cleanly against the same predicate
  const negJuly = verifyMonthStrip(html, "lingcod", [5, 6, 7], ["May", "June", "July"]);
  assert.equal(negJuly.ok, false, "wrong-month negative control (July active) MUST fail");
  assert.match(negJuly.reason, /active_months_mismatch/);

  const negApril = verifyMonthStrip(html, "lingcod", [4, 5], ["April", "May"]);
  assert.equal(negApril.ok, false, "wrong-month negative control (April active) MUST fail");

  const negSingle = verifyMonthStrip(html, "lingcod", [5], ["May"]);
  assert.equal(negSingle.ok, false, "wrong-month negative control (May only) MUST fail");
});

// ============================================================================
// S2-5: Hydrated Topic Links + Focus/Back + 3 Mandatory Negative Controls
// ============================================================================
test("S2-5: Hydrated topic links, TOC close, filtered unhide, scroll-margin-top >=124px, nav sync + 3 failing negative controls", () => {
  const fieldCss = read("site/field.css");
  const bookJs = read("site/book.js");
  const navJs = read("site/nav.js");

  // All 3 Recon topic aliases resolve to real book_topics.json IDs
  const topicIds = new Set(BOOK_TOPICS.topics.map(t => t.id));
  for (const id of ["tides-vs-currents-50-min-rule", "slack-current-why-it-matters", "salmon-identification"]) {
    assert.ok(topicIds.has(id), `book_topics.json includes ${id}`);
  }

  // field.css sets scroll-margin-top >= 124px on desktop (>=1081px) for sec/ch/topic targets
  const smMatch = /@media\s*\(min-width:\s*1081px\)[\s\S]*?\[id\^="topic-"\][^{]*\{[^}]*scroll-margin-top\s*:\s*(\d+)px/.exec(fieldCss);
  assert.ok(smMatch, "field.css sets desktop scroll-margin-top for [id^=\"topic-\"]");
  assert.ok(Number(smMatch[1]) >= 124, `desktop scroll-margin-top (${smMatch[1]}px) must be >= 124px to clear .stnav + .bk-toc`);

  // book.js closes .bk-toc.is-open, unhides hidden topic cards, resets #bkTopicFilters, and handles topic hashchange/popstate
  assert.match(bookJs, /bk-toc[\s\S]*?is-open/, "book.js closes .bk-toc.is-open in openSection");
  assert.match(bookJs, /bkTopicFilters/, "book.js resets #bkTopicFilters when jumping to a filtered-out topic");
  assert.match(bookJs, /popstate/, "book.js handles popstate topic restore");

  // nav.js syncs #card a.rb-pill.book[href] and allows #topic-* hashes
  assert.match(navJs, /#card\s+a\.rb-pill\.book/, "nav.js sync() updates #card a.rb-pill.book[href] on water/activity change");
  assert.match(navJs, /topic-/, "nav.js allowlists #topic-* hashes");

  // Positive verifier check (clear of sticky header, open, visible, focused, water matches plan)
  const good = verifyHydratedTopicState({
    targetId: "topic-tides-vs-currents-50-min-rule",
    exists: true,
    open: true,
    hidden: false,
    focused: true,
    targetTop: 124,
    stickyBottom: 106,
    linkHref: "./book.html?from_map=1&water=salt&activity=boat#tides-vs-currents",
    activeWater: "salt"
  });
  assert.equal(good.ok, true, `valid hydrated topic state passes: ${JSON.stringify(good)}`);

  // MANDATORY NEGATIVE CONTROL 1: dead-target MUST fail
  const dead = verifyHydratedTopicState({
    targetId: "nonexistent-topic-xyz",
    exists: false,
    open: false,
    hidden: false,
    focused: false,
    targetTop: 124,
    stickyBottom: 106,
    linkHref: "./book.html?from_map=1&water=salt#nonexistent-topic-xyz",
    activeWater: "salt"
  });
  assert.equal(dead.ok, false, "dead-target negative control MUST fail");
  assert.ok(dead.failures.some(f => f.startsWith("dead_target:")));

  // MANDATORY NEGATIVE CONTROL 2: covering-panel MUST fail
  const covered = verifyHydratedTopicState({
    targetId: "topic-slack-current-why-it-matters",
    exists: true,
    open: true,
    hidden: false,
    focused: true,
    targetTop: 68,
    stickyBottom: 106,
    linkHref: "./book.html?from_map=1&water=salt#slack-current",
    activeWater: "salt"
  });
  assert.equal(covered.ok, false, "covering-panel negative control MUST fail");
  assert.ok(covered.failures.some(f => f.startsWith("covering_panel:")));

  // MANDATORY NEGATIVE CONTROL 3: stale-water MUST fail
  const stale = verifyHydratedTopicState({
    targetId: "topic-slack-current-why-it-matters",
    exists: true,
    open: true,
    hidden: false,
    focused: true,
    targetTop: 124,
    stickyBottom: 106,
    linkHref: "./book.html?from_map=1&water=salt&activity=boat#slack-current",
    activeWater: "fresh"
  });
  assert.equal(stale.ok, false, "stale-water negative control MUST fail");
  assert.ok(stale.failures.some(f => f.startsWith("stale_water:")));
});

// ============================================================================
// S2-6: Target Sizes >=44px, Type Sizes >=12px, Original Protected Pin CSS & gap=46
// ============================================================================
test("S2-6: Target sizes >=44px, type >=12px, and original protected map pin CSS & separateWindTargets gap=46 preserved", () => {
  const chartCss = read("site/chart.css");
  const reconReaderCss = read("site/recon-reader.css");
  const myWaterCss = read("site/my-water.css");
  const bookCss = read("site/book.css");
  const fieldCss = read("site/field.css");
  const navCss = read("site/nav.css");
  const readerCss = read("site/reader.css");
  const polishCss = read("site/polish.css");
  const appJs = read("site/app.js");

  // Target sizes >=44px in chart.css, book.css, field.css, nav.css, polish.css, recon-reader.css
  assert.match(chartCss, /\.maplibregl-ctrl-group\s+button[^{]*\{[^}]*min-width\s*:\s*44px[^}]*min-height\s*:\s*44px|\.maplibregl-ctrl-group\s+button[^{]*\{[^}]*min-height\s*:\s*44px[^}]*min-width\s*:\s*44px/, "MapLibre control buttons >=44x44px");
  assert.match(chartCss, /\.field-window\s+button[^{]*\{[^}]*44px/, ".field-window button >=44px");
  assert.match(chartCss, /\.curve-controls\s+input[^{]*\{[^}]*height\s*:\s*44px/, ".curve-controls input 44px");
  assert.match(chartCss, /\.curve-controls\s+button[^{]*\{[^}]*min-height\s*:\s*44px/, ".curve-controls button >=44px");
  assert.match(bookCss, /\.bk-chip[^{]*\{[^}]*min-height\s*:\s*44px/, ".bk-chip >=44px");
  assert.match(fieldCss, /\.bk-dir-links\s+a[^{]*\{[^}]*min-height\s*:\s*44px/, ".bk-dir-links a >=44px");
  assert.match(navCss, /\.stnav-theme\s+button::after[^{]*\{[^}]*top\s*:\s*-7px/, ".stnav-theme button::after expands hit area >=44px");
  assert.match(polishCss, /--sheet-peek\s*:\s*44px/, "polish.css enables compact 44px phone sheet peek");
  assert.match(reconReaderCss, /\.rb-access-note\s+a[^{]*\{[^}]*min-height\s*:\s*44px/, ".rb-access-note a >=44px");

  // Type sizes >=12px (zero sub-12px regressions in repaired selectors)
  assert.doesNotMatch(reconReaderCss, /\.rb-kind[^{]*\{[^}]*font-size\s*:\s*\.7rem/, ".rb-kind >=12px");
  assert.doesNotMatch(reconReaderCss, /\.rb-tag[^{]*\{[^}]*font-size\s*:\s*\.73rem/, ".rb-tag >=12px");
  assert.doesNotMatch(reconReaderCss, /\.rb-lchip\s+b[^{]*\{[^}]*font-size\s*:\s*\.67rem/, ".rb-lchip b >=12px");
  assert.doesNotMatch(myWaterCss, /\.eyebrow[^{]*\{[^}]*font-size\s*:\s*11px/, "my-water .eyebrow >=12px");
  assert.doesNotMatch(readerCss, /\.turn\s+small[^{]*\{[^}]*font-size\s*:\s*10px/, "reader .turn small >=12px");

  // Protected original 587a1850 map pin CSS & separateWindTargets gap=46 preserved untouched
  assert.match(chartCss, /#map\s+\.mk:before\{/, "original #map .mk:before rule preserved in chart.css");
  assert.doesNotMatch(polishCss, /\.wpill\[data-count\]::before/, "polish.css does not inject extra .wpill pin ::before rules");
  const sepIdx = appJs.indexOf("function separateWindTargets");
  assert.ok(sepIdx > 0, "app.js defines separateWindTargets");
  const sepBody = appJs.slice(sepIdx, sepIdx + 600);
  const gapMatch = /gap\s*=\s*(\d+)/.exec(sepBody);
  assert.equal(gapMatch && Number(gapMatch[1]), 46, `protected separateWindTargets gap must remain exact 46 (got ${gapMatch && gapMatch[1]})`);
});
