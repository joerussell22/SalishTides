import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, "site", p), "utf8");
const PAGES = ["index.html", "home.html", "derbies.html", "guides.html", "sponsors.html", "coming-soon.html", "privacy.html"];

test("S1: tokens.css defines locked Dark and Light palettes and purges #11161F", () => {
  const css = read("tokens.css");
  for (const hex of ["#0B0E13", "#0F1622", "#E2E8F0", "#F1F5F9", "#CBD5E1", "#B0BFCF", "#94A3B8", "#22D3EE", "#F59E0B", "#F87171",
    "#1C343A", "#3A4C46", "#F3EFE4", "#EFEAD8", "#1A2B2A", "#475A56", "#F5F2E8", "#C9D3CD", "#6EC2C4", "#1D6B6E", "#76857F", "#9A5B04", "#B42318"]) {
    assert.ok(css.includes(hex), `token ${hex} present`);
  }
  assert.match(css, /html\[data-theme="dark"\]/);
  assert.match(css, /html\[data-theme="light"\]/);
  for (const f of fs.readdirSync(path.join(ROOT, "site")).filter((n) => n.endsWith(".css"))) {
    assert.equal(/11161f/i.test(read(f)), false, `${f} has no #11161F drift`);
  }
});

test("S1: all pages load tokens.css, theme defaults from prefers-color-scheme, localStorage wrapped in try/catch, sw.js untouched", () => {
  for (const p of PAGES) assert.ok(read(p).includes('href="./tokens.css"'), `${p} loads tokens.css`);
  for (const js of ["nav.js", "app.js"]) {
    const src = read(js);
    assert.match(src, /prefers-color-scheme:\s*light/, `${js} defaults from prefers-color-scheme`);
    assert.match(src, /try\s*\{[^}]*localStorage\.getItem/, `${js} wraps localStorage.getItem in try/catch`);
  }
  assert.ok(read("sw.js").includes('const SHELL = "st-shell-__BUILD__";'), "site/sw.js untouched");
});
