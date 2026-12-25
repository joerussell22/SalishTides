// Zero-dependency unit tests for the global 48 px top bar (Run 3 lane Z1a). Run: node --test scripts/test_nav.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, "site", p), "utf8");
const PAGES = ["index.html", "guides.html", "sponsors.html", "coming-soon.html", "gear.html", "charters.html", "my-water.html"];
const LINKS = [["Home", "./"], ["Live map", "./map"], ["Gear", "./gear"], ["Charters", "./charters"], ["My water", "./my-water"]];

test("every directory page carries the same bar: wordmark, Home, Live map, Field book, Gear, Charters, My water, Menu (48 px)", () => {
  for (const p of PAGES) {
    const html = read(p);
    assert.match(html, /<header class="stnav">/, `${p} has the global bar`);
    assert.match(html, /class="stnav-brand" href="\.\/"/, `${p} wordmark links Home`);
    for (const [label, href] of LINKS) assert.match(html, new RegExp(`href="${href.replace(/\./g, "\\.")}"( aria-current="page")?>${label}<`), `${p} links ${label}`);
    for (const [label, hash] of [["Field book", "#fish"]]) assert.match(html, new RegExp(`href="\\.\\/map${hash}">${label}<`), `${p} links ${label}`);
    assert.match(html, /id="stnavBtn"[^>]*aria-controls="stnavMenu"/, `${p} Menu button controls the link list`);
    assert.ok(html.includes('href="./nav.css"') && html.includes('src="./nav.js"'), `${p} loads nav.css and nav.js`);
    assert.equal(html.includes('class="topbar"'), false, `${p} drops the old per-page header`);
  }
  assert.match(read("nav.css"), /\.stnav\{[^}]*\+ 48px\)/, "the bar is 48 px tall");
  assert.match(read("nav.js"), /menuBtn\.focus\(\)/, "Esc hands focus back to the Menu button");
});

test("the map page carries the same bar, with Search and Layers at the right", () => {
  const map = read("map.html");
  assert.match(map, /<header class="stnav is-fixed">/, "the map's bar is fixed; the map has no page flow");
  assert.match(map, /class="stnav-brand" href="\.\/"/, "the wordmark leads Home");
  assert.match(map, /<a href="\.\/map" aria-current="page">Live map</, "Live map is the current page");
  assert.match(map, /<div class="stnav-tools">\s*<button id="searchBtn"[\s\S]*<button id="layersBtn"/, "Search and Layers sit at the right");
  assert.match(map, /<button id="fishBtn"[^>]*>Field book</, "Field book is the Fish guide button");
  assert.match(map, /<a href="\.\/my-water">My water</, "My water is its own page");
  assert.match(read("nav.js"), /h === "#water"\) openWater\(\)/, "an old #water link still opens the left drawer");
  assert.match(read("discover.js"), /brand = document\.querySelector\("#searchBtn"\)/, "search is wired to the bar's Search button");
  assert.match(read("nav.js"), /addEventListener\("hashchange"/, "#fish / #water links are followed");
});

test("/ is Home, /map is the live map, /home.html is a thin redirect to Home, and an old /#fish link hops to the map", () => {
  const home = read("index.html"), stub = read("home.html"), map = read("map.html");
  assert.equal(/id="map"|app\.js/.test(home), false, "Home loads neither the map canvas nor the map app");
  assert.ok(home.includes('<a class="cta" href="./map">Open the live map</a>'), "Home links the live map");
  assert.ok(home.includes('<script src="./redirect.js"></script>'), "Home hops an old map hash through the external redirect.js");
  assert.match(home, /Planning only — not for navigation\./, "Home keeps the safety line (DESIGN.md §25.11)");
  assert.ok(stub.includes('<script src="./redirect.js" data-to="./"></script>'), "/home.html delegates its redirect to external redirect.js");
  assert.match(read("redirect.js"), /location\.replace\(\(to \|\| "\.\/map"\) \+ location\.search \+ location\.hash\)/, "the hop keeps the query and the hash, to the map unless a page names its target");
  assert.equal(/app\.js|maplibre/.test(stub), false, "the redirect loads no map app or data");
  assert.ok(map.includes('<div id="map" aria-label="Fishing map of Puget Sound"></div>') && map.includes('src="./app.js"'), "the live map is /map (map.html)");
  assert.equal(JSON.parse(read("manifest.webmanifest")).start_url, "./map", "the PWA starts on the live map (relative: the site lives under /SalishTides/)");
  const sw = read("sw.js");
  assert.ok(sw.includes('"./index.html", "./map.html", "./app.css"'), "the service worker precaches Home and the live map");
  assert.match(sw, /const page = clean === root \? "\.\/index\.html" : clean === root \+ "map" \? "\.\/map\.html" : "";/, "the clean URLs / and /map are served their precached page by name");
  assert.match(sw, /fetch\(f, \{ cache: "reload" }\)[\s\S]{0,160}await cache\.put\(f, resp\)/, "the install precache skips the HTTP cache, so a returning visitor gets the new files");
});

test("Gear and Charters are Hold #1 pages: a plate slot and a Coming Soon badge; no form, products, prices or sponsors", () => {
  for (const [p, plate] of [["gear.html", "P11"], ["charters.html", "P12"], ["coming-soon.html", ""]]) {
    const soon = read(p);
    if (plate) assert.ok(soon.includes(`data-plate="${plate}"`) && soon.includes('<span class="hold-badge">Coming Soon</span>') && soon.includes('aria-current="page"'), `${p} plate slot and badge`);
    for (const bad of ["<form", "<input", "<select", "mailto:", "$", "price", "sponsor", "affiliate", "paypal"]) assert.equal(soon.toLowerCase().includes(bad), false, `${p} has no ${bad}`);
    assert.match(soon, plate ? /Planning only, not navigation/ : /Planning only — not for navigation\./, `${p} keeps the safety line (DESIGN.md §25.11)`);
  }
  assert.match(read("plate.js"), /classList\.add\("is-pending"\)/, "a missing plate leaves the slot's plain line, never a broken image");
});
