import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, "site", p), "utf8");
const OWNED_HTML = ["index.html", "my-water.html", "coming-soon.html", "charters.html"];

function lum(hex) {
  hex = hex.replace("#", "");
  const rgb = [0, 2, 4]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}
function contrast(a, b) {
  const la = lum(a), lb = lum(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

test("tokens.css defines unified Paper (light) & Cover (dark) palette, 8-step depth ramp, and required amber tokens", () => {
  const css = read("tokens.css");
  const [dark, light] = css.split('html[data-theme="light"] {');
  assert.ok(dark && light, "has dark and light theme blocks");

  for (const hex of ["#0A1A17", "#0F2622", "#EFE7D3", "#D9B44A", "#6CC9BD", "#93B0CC", "#F08A6C", "#7BD0A2"]) {
    assert.ok(dark.includes(hex), `dark block contains ${hex}`);
  }
  for (const hex of ["#F8F3E6", "#EFE6D0", "#12362F", "#1B2B27", "#C9A441", "#8A6A12", "#1F7F78", "#5C7FA3", "#C9573B", "#2F7D52"]) {
    assert.ok(light.includes(hex), `light block contains ${hex}`);
  }
  for (let i = 1; i <= 8; i++) {
    assert.match(dark, new RegExp(`--m-depth-${i}:\\s*#[0-9A-Fa-f]{6}`), `dark --m-depth-${i}`);
    assert.match(light, new RegExp(`--m-depth-${i}:\\s*#[0-9A-Fa-f]{6}`), `light --m-depth-${i}`);
  }
  assert.ok(light.includes("--st-amber-ink: #92400E;"), "light retains --st-amber-ink: #92400E");
  assert.ok(light.includes("--st-warn-pill-border: 1.5px solid #B45309;"), "light retains --st-warn-pill-border");
  assert.equal(/#B45309/i.test(dark), false, "no retired #B45309 in dark block");
  assert.equal((light.match(/#B45309/gi) || []).length, 1, "exactly one #B45309 in light block");

  for (const alias of ["--st-canvas-obsidian", "--st-board-elevated", "--st-ink-chalk", "--st-ink-display", "--st-accent-cyan", "--st-signal-active", "--st-cta-bg", "--st-focus-ring", "--bg", "--card", "--text", "--muted", "--teal", "--gold"]) {
    assert.ok(dark.includes(alias), `dark alias ${alias}`);
    assert.ok(light.includes(alias), `light alias ${alias}`);
  }
});

test("Fraunces 700 display font in BOTH themes, tabular Inter on data, 12px radii, round pills, no JetBrains Mono", () => {
  const css = read("tokens.css");
  const [dark, light] = css.split('html[data-theme="light"] {');
  assert.ok(css.includes('./fonts/fraunces-700.woff2'), "self-hosted Fraunces 700");
  assert.ok(css.includes('./fonts/inter-var.woff2'), "self-hosted Inter");
  assert.equal(/JetBrains Mono/i.test(css), false, "no JetBrains Mono in tokens.css");
  assert.ok(dark.includes("--st-font-display: var(--serif);"), "Fraunces display in dark");
  assert.ok(light.includes("--st-font-display: var(--serif);"), "Fraunces display in light");
  assert.ok(css.includes("tabular-nums"), "tabular numerals helper present");
  for (const tok of ["--st-radius-panel: 12px;", "--st-radius-card: 12px;", "--st-radius-control: 12px;", "--st-radius-pill: 9999px;"]) {
    assert.ok(dark.includes(tok), `dark ${tok}`);
    assert.ok(light.includes(tok), `light ${tok}`);
  }
  assert.equal(/--st-font-mono/.test(read("home.css")), false, "home.css uses tabular Inter instead of mono for data");
  assert.match(read("my-water.css"), /\.mw-pos\s*\{[^}]*font-family:\s*var\(--mono\)/, "my-water.css keeps mono strictly for coordinates");
});

test("core Paper and Cover text pairings clear WCAG AA (4.5:1)", () => {
  const checks = [
    ["light ink/page", "#1B2B27", "#F8F3E6"],
    ["light ink/paper", "#1B2B27", "#EFE6D0"],
    ["light ink-2/paper", "#44564F", "#EFE6D0"],
    ["light brass/page", "#8A6A12", "#F8F3E6"],
    ["light brass-ink/brass-fill", "#1C1505", "#C9A441"],
    ["light tide-ink/page", "#186660", "#F8F3E6"],
    ["light coral-ink/page", "#A63D24", "#F8F3E6"],
    ["light go/page", "#2F7D52", "#F8F3E6"],
    ["light nav ink/green", "#DCE9DF", "#12362F"],
    ["light nav accent/green", "#D9B44A", "#12362F"],
    ["dark ink/page", "#EFE7D3", "#0F2622"],
    ["dark ink/paper", "#EFE7D3", "#0A1A17"],
    ["dark ink-2/page", "#C9C3AF", "#0F2622"],
    ["dark brass/page", "#D9B44A", "#0F2622"],
    ["dark brass-ink/brass-fill", "#1C1505", "#D9B44A"],
    ["dark tide/page", "#6CC9BD", "#0F2622"],
    ["dark ebb/page", "#93B0CC", "#0F2622"],
    ["dark coral/page", "#F08A6C", "#0F2622"],
    ["dark go/page", "#7BD0A2", "#0F2622"],
  ];
  for (const [label, fg, bg] of checks) {
    assert.ok(contrast(fg, bg) >= 4.5, `${label} (${fg} on ${bg}) = ${contrast(fg, bg).toFixed(2)}:1 < 4.5:1`);
  }
});

test("theme.js updates theme-color (#12362F light, #0A1A17 dark) and defaults to light", () => {
  const src = read("theme.js");
  const run = (store, osPref) => {
    const root = { dataset: {} };
    let metaContent = "";
    const meta = { setAttribute: (k, v) => { if (k === "content") metaContent = v; } };
    vm.runInNewContext(src, {
      document: {
        documentElement: root,
        querySelector: (q) => (q === 'meta[name="theme-color"]' ? meta : null),
        addEventListener() {},
      },
      localStorage: store === "throws"
        ? { getItem() { throw new Error("blocked"); } }
        : { getItem: (k) => (k in store ? store[k] : null) },
      window: { matchMedia: () => ({ matches: osPref === "dark" }) },
    });
    return { theme: root.dataset.theme, metaContent };
  };
  assert.deepEqual(run({}, "dark"), { theme: "light", metaContent: "#12362F" });
  assert.deepEqual(run({ st_theme: "dark" }, "light"), { theme: "dark", metaContent: "#0A1A17" });
  assert.deepEqual(run({ "st-theme": "dark" }, "light"), { theme: "dark", metaContent: "#0A1A17" });
  assert.deepEqual(run("throws", "dark"), { theme: "light", metaContent: "#12362F" });
});

test("icon.svg is a solid cover-green roundel with two brass tide lines and a brass angler dot", () => {
  const svg = read("icon.svg");
  assert.match(svg, /<circle[^>]*r="32"[^>]*fill="#12362F"/, "solid #12362F roundel background");
  const tidePaths = svg.match(/<path[^>]*stroke="#C9A441"/g) || [];
  assert.equal(tidePaths.length, 2, "two brass tide lines");
  assert.match(svg, /<circle[^>]*cx="32"[^>]*cy="20"[^>]*fill="#C9A441"/, "brass angler dot");
});

test("nav.js & nav.css expose Salish Tides wordmark, 4 primary destinations, phone dock, Search Ctrl+K, theme toggle, deep links & legacy routes", () => {
  const css = read("nav.css");
  const js = read("nav.js");
  assert.equal(/#[0-9A-Fa-f]{6}\b/.test(css), false, "nav.css has zero hex literals");
  assert.match(css, /\.stnav-brand[\s\S]*var\(--st-font-display/, "wordmark uses Fraunces display font");
  assert.match(css, /\.stnav-brand>span:first-of-type\{[^}]*text-transform:none/, "wordmark is title case, not all-caps");

  for (const label of ["Chart", "Book", "Dock", "My Water", "More"]) {
    assert.ok(js.includes(`<span>${label}</span>`), `phone dock includes ${label}`);
  }
  for (const route of ["./map", "./book.html", "./community.html", "./my-water", "./derbies.html", "./charters.html", "./coming-soon.html", "./map#search"]) {
    assert.ok(js.includes(route), `nav.js preserves route ${route}`);
  }
  for (const deep of ["#fish", "#water", "#search", "#rigs"]) {
    assert.ok(js.includes(`"${deep}"`), `nav.js preserves deep link ${deep}`);
  }
  assert.ok(js.includes('data-z="runs"') && js.includes('data-z="layers"'), "map tools Runs and Layers preserved in More sheet");
  assert.ok(js.includes('"#12362F"') && js.includes('"#0A1A17"'), "nav.js theme-color values match theme.js");
  assert.ok(js.includes('e.key.toLowerCase() === "k"'), "Ctrl+K shortcut preserved");
});

test("owned HTML pages preserve CSP, relative paths, theme-color, 4-destination nav & Salish Tides wordmark", () => {
  for (const p of OWNED_HTML) {
    const h = read(p);
    assert.ok(h.includes("form-action 'none'"), `${p} keeps form-action 'none'`);
    assert.ok(h.includes("frame-src 'none'"), `${p} keeps frame-src 'none'`);
    assert.ok(h.includes('<meta name="theme-color" content="#12362F">'), `${p} sets theme-color #12362F`);
    assert.ok(h.includes('<span>Salish Tides</span>'), `${p} uses two-word Salish Tides wordmark`);
    for (const [href, label] of [["./map", "Chart"], ["./book.html", "Book"], ["./community.html", "Dock"], ["./my-water", "My Water"]]) {
      const re = new RegExp(`href="${href.replace(/\./g, "\\.")}"(?: aria-current="page")?>${label}</a>`);
      assert.match(h, re, `${p} links ${label} -> ${href}`);
    }
    const menu = h.match(/id="stnavMenu">([\s\S]*?)<\/ul>/);
    assert.ok(menu, `${p} has #stnavMenu`);
    assert.equal((menu[1].match(/<li>/g) || []).length, 4, `${p} has exactly 4 primary nav destinations`);
    assert.equal(/(?:src|href)=["']\/(?!\/)/.test(h), false, `${p} has no absolute /... paths`);
  }
});

test("index.html makes Chart the hero while keeping planner, fresh/salt, regional access & My Water; Gear/Charters bridge to Book; config.js stays domain-agnostic", () => {
  const index = read("index.html");
  const homeCss = read("home.css");
  assert.match(homeCss, /\.peek\s*\{[^}]*order:\s*1/, "Chart peek rendered first visually");
  assert.match(homeCss, /\.plan\s*\{[^}]*order:\s*2/, "Planner sits secondary beside/below Chart");
  for (const id of ["planMode", "planTarget", "planMonth", "planArea", "showPlan", "tripResult", "legalFinder", "peekSvg", "peekMap", "planMap", "planBook"]) {
    assert.ok(index.includes(`id="${id}"`), `index.html preserves #${id}`);
  }
  for (const href of ["./book.html#ch-salt", "./book.html#ch-coast", "./book.html#ch-rivers", "./book.html#ch-lakes", "./book.html#ch-tackle", "./my-water", "./community.html"]) {
    assert.ok(index.includes(href), `index.html links ${href}`);
  }
  assert.ok(index.includes("Planning only · Not for navigation"), "index.html keeps safety notice");

  const gear = read("coming-soon.html");
  assert.ok(gear.includes("./book.html#ch-tackle") && gear.includes("./book.html#ch-rigs"), "Gear page bridges to Book Tackle & Rigs");
  for (const bad of ["<form", "<input", "mailto:", "$", "price", "sponsor", "affiliate", "paypal"]) {
    assert.equal(gear.toLowerCase().includes(bad), false, `coming-soon.html has no ${bad}`);
  }

  const charters = read("charters.html");
  assert.ok(charters.includes("./book.html#ch-charters"), "Charters bridges to Book Charters chapter");
  assert.ok(charters.includes('id="directoryHeading">Verified directory</h2>'), "Charters preserves verified directory");

  const cfg = read("config.js");
  assert.ok(cfg.includes('basePath: "./"'), "config.js keeps relative basePath");
  assert.ok(cfg.includes('siteUrl: ""'), "config.js keeps siteUrl empty/configurable");
  assert.equal(/salishvibes\.com/i.test(cfg), false, "config.js does not hardcode an unconfigured domain");
});
