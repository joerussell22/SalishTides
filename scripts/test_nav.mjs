// Zero-dependency unit tests for the global 48 px top bar (Run 3 lane Z1a). Run: node --test scripts/test_nav.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, "site", p), "utf8");
const PAGES = ["index.html", "read.html", "community.html", "charters.html", "sponsors.html", "coming-soon.html", "book.html", "my-water.html", "derbies.html", "privacy.html"];
const LINKS = [["Chart", "./map"], ["Book", "./book.html"], ["Dock", "./community.html"], ["My Water", "./my-water"]];

test("only chosen trip fields leave Home or return through Book, even after history restoration", () => {
  const nav = read("nav.js"), source = nav.slice(nav.indexOf("// Shared trip context."));
  function open(path, state = {}) {
    const location = new URL(path, "https://example.test/SalishTides/");
    const home = location.pathname.endsWith("/");
    const history = {state, replaceState(next) { this.state = next; }};
    const window = {addEventListener() {}, dispatchEvent() {}};
    const document = {
      querySelector: q => q === ".plan, #map, #bookSpread",
      getElementById: id => home && id === "planArea",
      querySelectorAll: () => []
    };
    vm.runInNewContext(source, {window, document, location, history, URL, URLSearchParams, CustomEvent:class {}});
    return {plan:window.SalishPlan, history};
  }
  const {plan,history} = open("./?area=private-point&lat=47&lon=-122#wp=private", {keep:true});
  assert.equal(plan.get().area, "edmonds");
  assert.equal(plan.get().mode, "shore");
  assert.equal(plan.get().skill, "weekend");
  assert.equal(plan.url("./map"), "./map");
  assert.equal(plan.url("./map#search"), "./map#search");
  assert.equal(plan.url("./book.html#ch-salt"), "./book.html#ch-salt");
  plan.set({month:"mar"});
  assert.equal(plan.url("./map"), "./map?month=mar");
  assert.deepEqual({...history.state.salishHome}, {month:"mar"});
  assert.equal(history.state.keep,true);
  const restored = open("./",history.state).plan;
  assert.equal(restored.url("./map"), "./map?month=mar");
  assert.equal(open(restored.url("./book.html")).plan.url("./map"), "./map?month=mar");
  restored.set({mode:"shore", area:"edmonds"});
  assert.equal(restored.url("./map"), "./map?mode=shore&month=mar&area=edmonds&activity=shore");
  const shared = open("./?area=kingston&skill=seasoned&lat=47&lon=-122").plan;
  assert.equal(shared.url("./map"), "./map?area=kingston&skill=seasoned");
});

test("every page has the same 48 px header, Home wordmark, four primary links and accessible Menu", () => {
  for (const p of PAGES) {
    const html = read(p);
    assert.match(html, /<header class="stnav">/, `${p} has the global bar`);
    assert.match(html, /class="stnav-brand" href="\.\/"/, `${p} wordmark links Home`);
    const menu = html.match(/id="stnavMenu"[^>]*>([\s\S]*?)<\/ul>/);
    assert.ok(menu,p);
    const links = [...menu[1].matchAll(/<a href="([^"]+)"(?: aria-current="page")?>([^<]+)<\/a>/g)];
    const expected = LINKS.map(([label,href]) => [label,p === "read.html" && label === "Book" ? "./read.html" : href]);
    assert.deepEqual(links.map(m => [m[2],m[1]]), expected, p + " primary navigation");
    const active = links.filter(m => m[0].includes('aria-current="page"'));
    const current = {"community.html":"Dock","book.html":"Book","read.html":"Book","my-water.html":"My Water"}[p];
    assert.deepEqual(active.map(m => m[2]),current ? [current] : [],p + " current destination");
    assert.match(html, /id="stnavBtn"[^>]*aria-controls="stnavMenu"/, `${p} Menu button controls the link list`);
    assert.ok(html.includes('href="./nav.css"') && html.includes('src="./nav.js"'), `${p} loads nav.css and nav.js`);
    assert.equal(html.includes('class="topbar"'), false, `${p} drops the old per-page header`);
  }
  assert.match(read("nav.css"), /\.stnav\{[^}]*\+ 48px\)/, "the bar is 48 px tall");
  assert.match(read("nav.js"), /menuBtn\.focus\(\)/, "Esc hands focus back to the Menu button");
});

test("no page carries a Beta pill, Runs is icon-only and Layers keeps its label at desktop widths", () => {
  for (const p of [...PAGES, "map.html", "derbies.html", "privacy.html"]) {
    assert.equal(read(p).includes(">Beta<"), false, `${p} drops the Beta pill`);
    assert.match(read(p), /<span>Salish Tides<\/span><\/a>/, `${p} wordmark`);
  }
  assert.doesNotMatch(read("nav.css"), /\.stnav-brand \.pill/, "no rule left for the pill");
  assert.match(read("nav.css"), /@media \(min-width:1100px\)\{\.stnav\.is-fixed \.btn:not\(#searchBtn\):not\(#layersBtn\)>span\{display:none\}\}/, "Only Runs folds across all desktop widths");
  assert.match(read("map-modes.css"), /#layersBtn>span\{display:inline/);
  // Both stay in the bar as controls, exactly as at 1440: nothing is lost.
  assert.match(read("map.html"), /<button id="runsBtn"[^>]*aria-label="Run calendar"/);
  assert.match(read("map.html"), /<button id="layersBtn"[^>]*aria-label="Map layers"/);
});

test("on the narrowest phones the pill is its icons until it fits beside the wordmark and Search (under 360 px)", () => {
  const css = read("nav.css");
  // Measured 2026-12-25: wordmark 157 px + Search 44 px + the labelled pill 132 px + the bar's padding and gaps fit from 349 px (from 340 the labels used to come back and the header overflowed by up to 9 px);
  // On the narrowest map headers, tighten the gaps to retain Layers and the theme pill.
  assert.match(css, /@media \(max-width:359px\)\{[^}]*\.stnav-theme button span\{display:none\}/);
  assert.match(css, /@media \(max-width:352px\)\{[^}]*\.stnav\.is-fixed\{padding-inline:4px;gap:0\}/);
  assert.doesNotMatch(css, /#layersBtn\{display:none\}/);
});

test("the map page carries the same bar, with Search and Layers at the right", () => {
  const map = read("map.html");
  assert.match(map, /<header class="stnav is-fixed">/, "the map's bar is fixed; the map has no page flow");
  assert.match(map, /class="stnav-brand" href="\.\/"/, "the wordmark leads Home");
  assert.match(map, /<a href="\.\/map" aria-current="page">Chart</, "Chart is the current page");
  assert.match(map, /<div class="stnav-tools">\s*<button id="searchBtn"[\s\S]*<button id="layersBtn"/, "Search and Layers sit at the right");
  assert.match(map, /<li><a href="\.\/book\.html\?from_map=1">Book<\/a><\/li><li hidden><button id="fishBtn"/, "Book has its direct fallback (query before any #fragment); the Fish guide button stays for #fish links");
  assert.match(map, /<a href="\.\/my-water">My Water<\/a><\/li><li hidden><button id="navWater"[^>]*aria-controls="sheet">Typical runs</, "My Water is separate from the legacy #water drawer");
  assert.match(read("discover.js"), /brand = document\.querySelector\("#searchBtn"\)/, "search is wired to the bar's Search button");
  assert.match(read("nav.js"), /addEventListener\("hashchange"/, "#fish / #water links are followed");
});

test("/ is Home, /map is the live map, /home.html is a thin redirect to Home, and an old /#fish link hops to the map", () => {
  const home = read("index.html"), stub = read("home.html"), map = read("map.html");
  assert.equal(/id="map"|app\.js/.test(home), false, "Home loads neither the map canvas nor the map app");
  assert.ok(home.includes('<a class="cta" id="planMap" href="./map">Open the chart</a>'), "Home links the live map");
  assert.ok(home.includes('<script src="./redirect.js"></script>'), "Home hops an old map hash through the external redirect.js");
  assert.match(home, /Planning only · Not for navigation · Verify <a href="https:\/\/wdfw\.wa\.gov\/fishing\/regulations"[^>]*>WDFW rules/, "Home keeps the safety line, in the master design's form with the live WDFW link (§4.3 #4; DESIGN.md §25.11)");
  assert.ok(stub.includes('<script src="./redirect.js" data-to="./"></script>'), "/home.html delegates its redirect to external redirect.js");
  assert.match(read("redirect.js"), /location\.replace\(\(to \|\| "\.\/map"\) \+ location\.search \+ location\.hash\)/, "the hop keeps the query and the hash, to the map unless a page names its target");
  assert.equal(/app\.js|maplibre/.test(stub), false, "the redirect loads no map app or data");
  assert.ok(map.includes('<div id="map" aria-label="Fishing map of Washington"></div>') && map.includes('src="./app.js"'), "the live map is /map (map.html)");
  assert.equal(JSON.parse(read("manifest.webmanifest")).start_url, "./map", "the PWA starts on the live map (relative: the site lives under /SalishTides/)");
  const sw = read("sw.js");
  const precache = JSON.parse(sw.match(/const FILES = (\[[\s\S]*?\]);/)[1]);
  for (const page of ["index", "map", "read", "book", "community", "my-water"]) {
    assert.ok(precache.includes("./" + page + ".html"), "must install " + page);
  }
  assert.ok(sw.includes('clean === root ? "./index.html"') && sw.includes('test(slug) ? "./" + slug + ".html"'), "clean URLs share installed shell pages");
  // Required shell: scoped to the install handler. The fetch URL may be wrapped (htmlFetchUrl) for clean HTML paths.
  const install = sw.match(/self\.addEventListener\("install", e => e\.waitUntil\(\(async \(\) => \{[\s\S]*?\n\}\)\(\)\)\);/);
  assert.ok(install, "the service worker has an install handler");
  assert.match(install[0], /fetch\((?:htmlFetchUrl\(f\)|f), \{ cache: "no-cache", credentials: "omit" }\)[\s\S]{0,160}await cache\.put\(f, resp\)/, "the install revalidates public files anonymously");
  // Optional shell warmed during activation: a separate check, anonymous as well.
  const warm = sw.match(/async function warmOne\(cache, f, timeoutMs\) \{[\s\S]*?\n\}\n/);
  assert.ok(warm, "the service worker has an optional warm-up step");
  assert.match(warm[0], /fetch\(f, \{ cache: "reload", credentials: "omit", signal: ctl\.signal }\)/, "the optional warm-up fetches public files anonymously");

});

test("the desktop bar follows master design §4.1: four centred tabs, the current one ruled in the accent, Search and the Light | Dark pill at the right", () => {
  const css = read("nav.css"), js = read("nav.js");
  for (const rule of [".stnav>nav{position:absolute;left:50%", ".stnav-brand>span:first-of-type{font-family:var(--st-font-display", ".stnav-list [aria-current=\"page\"]::after{", '.stnav-theme button::after{content:"";position:absolute;left:0;right:0;top:-6px;bottom:-6px}', '.stnav-theme button[aria-pressed="true"]{background:var(--nav-pill)', '.stnav{--nav-pill:var(--brass-fill);--nav-pill-ink:var(--brass-ink)}', ".stnav-search{"]) assert.ok(css.includes(rule), `nav.css has ${rule}`);
  assert.match(js, /pill\.className = "stnav-theme"; pill\.setAttribute\("role", "group"\)/, "the toggle is a two-half pill");
  assert.match(js, /sLink\.href = local\("\.\/map#search"\)/, "Search on the other pages links to the map with its search open");
  assert.match(js, /\(e\.ctrlKey \|\| e\.metaKey\) && !e\.altKey && !e\.shiftKey && e\.key\.toLowerCase\(\) === "k"/, "Ctrl+K opens search");
  assert.match(js, /h !== "#fish" && h !== "#water" && h !== "#search"/, "#search is followed on the map");
  assert.match(js, /aria-label="Light theme"/, "each half keeps its name where the words are hidden");
  assert.equal(/#[0-9A-Fa-f]{6}\b/.test(css), false, "nav.css names no hex: the pill's colours come from tokens");
});

test("phones get the dual bar of master design §4.1: a header with Search and the pill, the five-icon dock, and its More sheet", () => {
  const css = read("nav.css"), js = read("nav.js");
  for (const rule of [".zdock{position:fixed;left:0;right:0;bottom:0;z-index:9;grid-template-columns:repeat(5,minmax(0,1fr))", ".zdock a,.zdock button{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-height:44px", ".zdock svg,.zmore svg{width:22px;height:22px;flex:none}", ".zdock [aria-current=\"page\"]", ".zmore-sh a,.zmore-sh button{display:flex;align-items:center;gap:12px;width:100%;min-height:48px", ".stnav-menu,.stnav>nav{display:none}", "html body #phoneDock{display:none}", "html body.zdock-body{padding-bottom:", ".zmore[hidden]{display:none}"]) assert.ok(css.includes(rule), `nav.css has ${rule}`);
  const dock = js.slice(js.indexOf("  dock.innerHTML ="),js.indexOf("  document.body.appendChild(dock);"));
  assert.deepEqual([...dock.matchAll(/<span>([^<]+)<\/span>/g)].map(m => m[1]), ["Chart", "Book", "Dock", "My Water", "More"]);
  assert.match(js, /'<a href="\.\/read\.html' \+ \(MAP \? "\?from_map=1" : ""\)/, "the dock's Book opens /read on every page, ?from_map=1 from the map");
  assert.match(js, /<a href="\.\/my-water"[^;]*<span>My Water<\/span>/, "The dock opens saved water");
  for (const row of ["Home", "Derbies", "Charters", "Gear &amp; Tackle", "Run calendar", "Layers", "Light theme", "Dark theme"]) assert.ok(js.includes(`<span>${row}</span>`), `More holds ${row}`);
  assert.match(js, /more\.setAttribute\("role", "dialog"\); more\.setAttribute\("aria-modal", "true"\)/, "the sheet is a modal dialog");
  assert.match(js, /e\.key === "Escape"\) \{ e\.stopPropagation\(\); return setMore\(false\); \}/, "Esc closes it and focus goes back to More");
  assert.match(js, /dock\.className = "zdock"; dock\.setAttribute\("aria-label", "Sections"\)/, "the dock is a landmark");
});

test("Charters and Gear keep their secondary routes and Field Book links", () => {
  for (const page of ["derbies.html","privacy.html","sponsors.html"]) {
    const menu = read(page).match(/<footer[^>]*>([\s\S]*?)<\/footer>/);
    assert.ok(menu, page);
    assert.ok(menu[1].includes('href="./charters.html"'),page);
    assert.ok(menu[1].includes('href="./coming-soon.html"'),page);
  }
  assert.ok(read("charters.html").includes('href="./book.html#ch-charters"'));
  assert.ok(read("book.html").includes('href="./charters.html"'));
  const nav = read("nav.js");
  assert.match(nav, /<a href="\.\/charters\.html".*<span>Charters<\/span>/);
  assert.match(nav, /<a href="\.\/gear\.html".*<span>Gear &amp; Tackle<\/span>/);
  assert.match(read("charters.html"), /id="directoryHeading">Verified directory<\/h2>/);
});

test("phone More selects Charters only on the directory page", () => {
  const nav = read("nav.js");
  const markup = nav.slice(nav.indexOf("  var MAP = "), nav.indexOf("  var moreBtn = "));
  for (const page of [...PAGES, "map", "book.html", "derbies.html", "privacy.html"]) {
    const document = {
      getElementById: id => id === "map" && page === "map",
      createElement: () => ({ setAttribute() {} }),
      body: { appendChild() {}, classList: { add() {} } }, documentElement: { dataset: {} }
    };
    const href = "https://example.test/SalishTides/" + page;
    let bookTarget;
    const header = {querySelector: () => ({setAttribute(name,v){ if (name === "href") bookTarget = v; }})};
    const ctx = { nav:header, URL, base: new URL("./",href), local: x => x, nested:false, location: new URL(href), document, SUN: "", MOON: "", syncTheme() {} };
    vm.runInNewContext(markup, ctx);
    assert.equal(bookTarget, "./read.html" + (page === "map" ? "?from_map=1" : ""));
    assert.ok(ctx.dock.innerHTML.includes('href="' + bookTarget + '"'));
    const current = page === "charters.html" ? ' aria-current="page"' : "";
    assert.ok(ctx.more.innerHTML.includes('<a href="./charters.html"' + current + '>'), page);
    if (current) {
      assert.equal((ctx.more.innerHTML.match(/aria-current="page"/g) || []).length, 1);
      assert.doesNotMatch(ctx.dock.innerHTML, /aria-current="page"/);
    }
  }
});

test("Gear links to packing and rig guides without forms, prices or sponsors", () => {
  const soon = read("coming-soon.html");
  assert.match(soon, /<h1>Gear &amp; tackle<\/h1>/);
  assert.ok(soon.includes('href="./book.html#ch-tackle"') && soon.includes('href="./book.html#ch-rigs"'));
  assert.ok(soon.includes('href="./charters.html"'));
  for (const bad of ["<form", "<input", "mailto:", "$", "price", "sponsor", "affiliate", "paypal"]) assert.equal(soon.toLowerCase().includes(bad), false, `coming-soon.html has no ${bad}`);
  assert.match(soon, /Planning only — not for navigation\./, "Gear keeps the safety line (DESIGN.md §25.11)");
});

test("Z1a theme default (AO-028.8 §1): if theme.js has not run, the pill and the More sheet fall back to Light, the first visit's default", () => {
  const js = read("nav.js");
  assert.equal((js.match(/dataset\.theme \|\| "light"/g) || []).length, 2, "both syncTheme calls fall back to light");
  assert.equal(js.includes('|| "dark"'), false, "no dark fallback is left in the bar");
});

test("global registration, desktop Search, Ctrl+K, phone dock and More resolve from nav.js on nested pages", () => {
  const nav = read("nav.js");
  const source = nav.slice(nav.indexOf("(function () {"),nav.indexOf("  var moreBtn = "))+"})();";
  for (const root of ["https://example.test/", "https://example.test/SalishTides/"]) {
    for (const page of ["spots/jefferson-head/", "access/edmonds/", "topics/tides-vs-currents-50-min-rule/"]) {
      const location = new URL(page, root);
      const links = [], registrations = [], events = {};
      const element = () => ({children:[], setAttribute(){},addEventListener(){},appendChild(){},
        insertBefore(el) { links.push(el.href); },querySelectorAll() {
          return [...this.innerHTML.matchAll(/<a href="([^"]+)"/g)].map(([,href]) => ({
            getAttribute: () => href, setAttribute(key, value) { links.push(value); }
          }));
        }});
      const header = {...element(),querySelector: s => s === ".stnav-tools" ? element() : null,
        querySelectorAll: () => [{pathname:new URL("book.html",root).pathname,setAttribute(k,v){links.push(v);}}]};
      const document = {
        currentScript: {src: root+"nav.js"}, querySelector: () => header, querySelectorAll: () => [],
        getElementById: id => id === "stnavBtn" ? element() : null, createElement:element,
        addEventListener: (k,fn) => { events[k]=fn; }, documentElement:{dataset:{}},
        body: { appendChild(){}, classList: { add(){} } }
      };
      const navigator = { serviceWorker: { async register(url, options) { registrations.push([url,options.scope]); } } };
      vm.runInNewContext(source, {location, navigator, document, URL, window:{addEventListener(){}}});
      assert.deepEqual(registrations, [[root+"sw.js",new URL(root).pathname]]);
      assert.deepEqual(links, ["map#search","map","read.html","community.html","my-water","",
        "derbies.html","charters.html","gear.html","read.html"].map(f => root+f));
      events.keydown({ctrlKey:true,key:"k",preventDefault(){}});
      assert.equal(location.href,root+"map#search");
    }
  }
});
