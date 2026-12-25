import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, "site", p), "utf8");
const PAGES = ["index.html", "home.html", "derbies.html", "guides.html", "sponsors.html", "coming-soon.html", "privacy.html"];

test("S1: tokens.css defines Dark/Light palettes, inverted pairs, and zero #11161F", () => {
  const css = read("tokens.css");
  for (const t of ["#0B0E13", "#0F1622", "#E2E8F0", "#F1F5F9", "#22D3EE", "#1C343A", "#F3EFE4", "#1A2B2A", "#14595C", "#7C4700", "--st-inv-bg", "--st-inv-ink", "--st-toggle-on-bg", "--st-toggle-on-knob"]) assert.ok(css.includes(t), t);
  for (const f of fs.readdirSync(path.join(ROOT, "site")).filter((n) => n.endsWith(".css"))) assert.equal(/11161f/i.test(read(f)), false, f);
});

test("S1: pre-paint theme.js + tokens.css on all 7 pages, default dark, try/catch storage, sw.js untouched", () => {
  for (const p of PAGES) {
    const h = read(p);
    assert.ok(h.includes('<script src="./theme.js"></script>') && h.includes('href="./tokens.css"') && h.indexOf("./theme.js") < h.indexOf("./tokens.css"), p);
  }
  assert.match(read("theme.js"), /var t = "dark"[\s\S]*try\s*\{[\s\S]*localStorage\.getItem/);
  assert.ok(read("sw.js").includes('const SHELL = "st-shell-__BUILD__";'), "site/sw.js untouched");
});
