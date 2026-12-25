import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, "site", p), "utf8");
const PAGES = ["index.html", "map.html", "derbies.html", "guides.html", "sponsors.html", "coming-soon.html", "privacy.html"]; // home.html is a redirect stub

test("S1: tokens.css matches Blueprint §3 Dark & §3B Light palettes, self-hosted fonts, inverted pairs, zero #11161F", () => {
  const css = read("tokens.css");
  for (const t of ["#0B0E13", "#0F1622", "#E2E8F0", "#F1F5F9", "#CBD5E1", "#B0BFCF", "#94A3B8", "#22D3EE", "#F59E0B", "#F87171",
    "#1C343A", "#3A4C46", "#F3EFE4", "#EFEAD8", "#1A2B2A", "#475A56", "#F5F2E8", "#C9D3CD", "#6EC2C4", "#1D6B6E", "#76857F", "#9A5B04", "#B42318",
    "--st-inv-bg", "--st-inv-ink", "--st-toggle-on-bg", "--st-toggle-on-knob", "--st-paper-grain"]) assert.ok(css.includes(t), t);
  for (const f of ["fraunces-700.woff2", "inter-var.woff2", "jetbrains-mono-var.woff2"]) {
    assert.ok(fs.existsSync(path.join(ROOT, "site", "fonts", f)), `self-hosted font ${f} exists`);
    assert.ok(css.includes(`./fonts/${f}`), `tokens.css loads ${f}`);
  }
  for (const f of fs.readdirSync(path.join(ROOT, "site")).filter((n) => n.endsWith(".css"))) assert.equal(/11161f/i.test(read(f)), false, f);
});

test("S1: pre-paint theme.js + tokens.css on all 7 pages, prefers-color-scheme default, try/catch storage, sw.js untouched", () => {
  for (const p of PAGES) {
    const h = read(p);
    assert.ok(h.includes('<script src="./theme.js"></script>') && h.includes('href="./tokens.css"') && h.indexOf("./theme.js") < h.indexOf("./tokens.css"), p);
  }
  assert.match(read("theme.js"), /try\s*\{[\s\S]*localStorage\.getItem[\s\S]*prefers-color-scheme:\s*light/);
  assert.ok(read("sw.js").includes('const SHELL = "st-shell-__BUILD__";'), "site/sw.js untouched");
});

test("S1b: light-theme drawer tokens defined in both themes and wired in app.css/species.js", () => {
  const [dark, light] = read("tokens.css").split('html[data-theme="light"]');
  for (const tok of ["--st-sp-ink-mix", "--st-rig-ink", "--st-riglink-ink", "--st-live-ink", "--st-fresh-ink", "--st-lv-beg-ink", "--st-lv-pro-ink", "--st-chip-on-ink"]) {
    assert.ok(dark.includes(tok), "dark " + tok);
    assert.ok(light.includes(tok), "light " + tok);
  }
  const app = read("app.css");
  for (const s of ["var(--st-sp-ink-mix", "var(--st-rig-ink", "var(--st-riglink-ink", "var(--st-fresh-ink", "var(--st-lv-beg-ink", "var(--st-chip-on-ink", "var(--st-font-display)"]) assert.ok(app.includes(s), s);
  assert.ok(!light.includes("#115E3C"), "light tokens stay on Blueprint §3B palette");
  assert.ok(read("species.js").includes("var(--st-live-ink") && !read("species.js").includes("color:#0E7490"), "species.js tokenized");
});
