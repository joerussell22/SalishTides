// Zero-dependency unit tests for the global 48 px top bar and the / vs /map split (Run 3 lane Z1a).
// (Relative paths and the untouched service-worker SHELL line are already enforced by scripts/check_repo.py.)
// Run: node --test scripts/test_nav.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, "site", p), "utf8");
const PAGES = ["index.html", "map.html", "coming-soon.html", "guides.html", "sponsors.html"];
const LINKS = [["Home", "./index.html"], ["Live map", "./map.html"], ["Gear", "./coming-soon.html"], ["Charters", "./coming-soon.html"]];

test("every page carries the same bar: wordmark, Home, Live map, Field book, Gear, Charters, My water, Menu (48 px)", () => {
  for (const p of PAGES) {
    const html = read(p);
    assert.match(html, /<header class="stnav[ "]/, `${p} has the global bar`);
    assert.match(html, /class="stnav-brand" href="\.\/index\.html"/, `${p} wordmark links Home`);
    for (const [label, href] of LINKS) assert.match(html, new RegExp(`href="${href.replace(/\./g, "\\.")}"( aria-current="page")?>${label}<`), `${p} links ${label}`);
    for (const label of ["Field book", "My water"]) assert.match(html, new RegExp(`>${label}</`), `${p} has ${label}`);
    assert.match(html, /id="stnavBtn"[^>]*aria-controls="stnavMenu"/, `${p} Menu button controls the link list`);
    assert.ok(html.includes('href="./nav.css"') && html.includes('src="./nav.js"'), `${p} loads nav.css and nav.js`);
  }
  assert.match(read("nav.css"), /\.stnav\{[^}]*\+ 48px\)/, "the bar is 48 px tall");
});

test("/ is a light Home page, /map is the map, and the PWA starts on the map", () => {
  const home = read("index.html"), map = read("map.html");
  assert.ok(map.includes('<div id="map" aria-label="Fishing map of Puget Sound"></div>'), "map.html holds the map");
  assert.equal(/id="map"|app\.js/.test(home), false, "Home loads neither the map canvas nor the map app");
  assert.ok(home.includes('<a class="cta" href="./map.html">Open the live map</a>'), "Home links the live map");
  assert.match(map, /<a href="\.\/map\.html" aria-current="page">Live map</, "the map marks Live map as the current page");
  assert.match(map, /<div class="stnav-tools">\s*<button id="searchBtn"[\s\S]*<button id="layersBtn"/, "Search and Layers sit at the right on the map");
  assert.equal(JSON.parse(read("manifest.webmanifest")).start_url, "./map.html", "PWA start_url opens the map");
});

test("Gear and Charters lead to a plain Coming soon page: no form, products, prices or sponsors", () => {
  const soon = read("coming-soon.html");
  assert.match(soon, /<h1>Coming soon<\/h1>/);
  for (const bad of ["<form", "<input", "mailto:", "$", "price", "sponsor", "affiliate", "paypal"]) assert.equal(soon.toLowerCase().includes(bad), false, `coming-soon.html has no ${bad}`);
  for (const p of ["index.html", "coming-soon.html"]) assert.match(read(p), /Planning only — not for navigation\./, `${p} keeps the safety line (DESIGN.md §25.11)`);
  for (const p of ["guides.html", "sponsors.html"]) assert.equal(/href="\.\/index\.html">Live map</.test(read(p)), false, `${p} no longer calls Home "Live map"`);
});
