import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const ROOT = path.resolve(import.meta.dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("R1-A: current arrows and slack dots use theme token (never hardcoded #fff)", () => {
  const appJs = read("site/app.js");
  const appCss = read("site/app.css");
  assert.match(appJs, /function arrow\(deg\)[\s\S]*?fill="currentColor"/, "arrow() uses currentColor");
  assert.doesNotMatch(appJs, /function arrow\(deg\)[\s\S]*?fill="#fff"/, "arrow() has no hardcoded #fff");
  assert.match(appJs, /circle cx="12" cy="12" r="5" fill="currentColor"/, "slack dot uses currentColor");
  assert.match(appCss, /--st-marker-ink:var\(--st-chalk-primary\)/, "--st-marker-ink theme token defined");
  assert.match(appCss, /\.mk\{[^}]*border:2\.5px solid var\(--st-tide,#1F7F78\);color:var\(--st-marker-ink\)/, ".mk uses --st-marker-ink");
  assert.match(appCss, /html body \.mk\.cl\{color:var\(--st-marker-ink\)/, ".mk.cl uses --st-marker-ink");
});

function contrast(a, b) {
  const luminance = color => color.slice(1).match(/../g).reduce((sum, hex, i) => {
    const x = Number.parseInt(hex, 16) / 255;
    return sum + [0.2126,0.7152,0.0722][i] * (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
  }, 0);
  const x = luminance(a), y = luminance(b);
  return (Math.max(x,y)+0.05)/(Math.min(x,y)+0.05);
}

test("missing current paints an accessible question mark, distinct from slack in both themes", () => {
  const app = read("site/app.js"), css = read("site/app.css"), tokens = read("site/tokens.css");
  const classes = new Set(), el = {
    classList:{add:(...names)=>names.forEach(n=>classes.add(n)), remove:(...names)=>names.forEach(n=>classes.delete(n))},
    setAttribute(k,v) { this[k] = v; }
  };
  let phase;
  const ctx = {currentEls:{A:el}, predData:{currents:{A:{spot:"West Point", flood_dir_deg:60}}},
    currentState:()=>({phase}), NOW:()=>0, predictionDepth:()=>"", arrow:dir=>"arrow "+dir};
  vm.runInNewContext(app.slice(app.indexOf("  function paintMarker("),app.indexOf("  function stationBtn(")),ctx);
  assert.match(css,/html\[data-theme\] body \.mk\.none\{background:var\(--st-board-elevated\);color:var\(--st-marker-ink\)/);
  for (const theme of ["dark","light"]) {
    const block = tokens.split('html[data-theme="'+theme+'"] {')[1].split("}")[0];
    const colors = new Map([...block.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(m=>[m[1],m[2]]));
    const resolve = key => {
      const value = colors.get(key);
      const ref = /^var\((--[\w-]+)\)$/.exec(value);
      if (ref) return resolve(ref[1]);
      assert.match(value,/^#[0-9a-f]{6}$/i);
      return value;
    };
    assert.ok(contrast(resolve("--st-marker-ink"),resolve("--st-board-elevated"))>=4.5, theme);
    phase="none"; ctx.paintMarker("A");
    assert.ok(classes.has("none"));
    assert.match(el.innerHTML, /aria-hidden="true".*fill="currentColor">\?<\/text>/);
    assert.equal(el["aria-label"], "West Point current station, no prediction loaded");
    phase="slack"; ctx.paintMarker("A");
    assert.ok(classes.has("slack") && !classes.has("none"));
    assert.match(el.innerHTML, /<circle/);
    assert.doesNotMatch(el.innerHTML, /\?/);
    phase="flood"; ctx.paintMarker("A");
    assert.equal(el.innerHTML,"arrow 60");
  }
});

test("R1-A: roads obey DESIGN.md §25.1 widths and light theme has no orange motorways", () => {
  const appJs = read("site/app.js");
  assert.match(appJs, /id:\s*"st-road-highway-casing"[\s\S]*?7\.5,\s*1\.0,\s*9,\s*1\.0,\s*10,\s*1\.5,\s*12,\s*1\.5/, "highway casing matches §25.1 widths");
  assert.match(appJs, /id:\s*"st-road-motorway-casing"[\s\S]*?6,\s*1\.0,\s*9,\s*1\.0,\s*10,\s*1\.5,\s*12,\s*1\.5/, "motorway casing matches §25.1 widths");
  assert.doesNotMatch(appJs, /#F2BE63|#B88438|#F8E3AE/, "no orange/amber motorways or highways in light theme");
});

test("AO-038.6: opaque surveyed lines, separate surveyed depth polygons, endpoint-inclusive range highlights and theme changes", () => {
  const layers = new Map(), listeners = {};
  const window = { __pmtilesProtocol: {}, addEventListener: (name, cb) => listeners[name] = cb, requestIdleCallback: cb => cb() };
  const document = { documentElement: { dataset: { theme: "dark" } }, querySelector: () => null };
  const map = {
    getStyle: () => ({layers: []}), addSource() {},
    addLayer: l => layers.set(l.id, l), getLayer: id => layers.get(id),
    setPaintProperty(id, k, v) { layers.get(id).paint[k] = v; },
    setLayoutProperty(id, k, v) { (layers.get(id).layout ??= {})[k] = v; }
  };
  vm.runInNewContext(read("site/depth.js"), {window, document});
  const depth = window.SalishDepth;
  depth.add(map);
  assert.equal(layers.get("contours-label").minzoom, 11);
  assert.equal(layers.get("contours").minzoom, 8);
  assert.equal(layers.get("contours-minor").minzoom, 11);
  const ranges = [[30, 60], [120, 150]];
  depth.highlightRanges(ranges);
  const hit = ["any", ...ranges.map(([lo,hi]) => ["all", [">=", ["get","depth_ft"],lo], ["<=", ["get","depth_ft"],hi]])];
  for (const [theme,base,target,caseInk,width] of [
    ["dark","#97BFCA","#67E8F9","#070D14",2],
    ["light",["step",["get","depth_ft"],"#102F31",200,"#FEFCF0"],"#1A2B2A","#67E8F9",2]
  ]) {
    document.documentElement.dataset.theme = theme;
    listeners["salish:theme"]();
    for (const visible of [false,true]) {
      depth.setVisible(visible);
      assert.ok([...layers.values()].filter(l=>l.id.startsWith("contours")).every(l => l.type !== "fill" && l["source-layer"] === "contours"));
      assert.deepEqual([...layers.values()].filter(l=>l.type==="fill").map(l=>l.id),["depth-bands","depth-target"]);
      assert.equal(layers.get("depth-bands")["source-layer"],"bands");
      for (const id of ["contours","contours-minor"]) {
        const line = layers.get(id), halo = layers.get(id+"-case");
        assert.equal(halo.minzoom, line.minzoom);
        assert.deepEqual(halo.filter, line.filter);
        assert.equal(line.paint["line-opacity"], 1);
        assert.equal(line.paint["line-dasharray"], undefined);
        assert.ok(contrast(target, caseInk) >= 3, theme + " solid target vs casing");
        assert.equal(halo.paint["line-width"], width+2);
        assert.equal(halo.paint["line-color"], caseInk);
        const paint = structuredClone(line.paint);
        assert.deepEqual(paint["line-width"], visible ? ["case",hit,width,id==="contours"?1:.7] : (id==="contours"?1:.7));
        assert.deepEqual(paint["line-color"], visible ? ["case",hit,target,base] : base);
        assert.deepEqual(structuredClone(halo.paint["line-opacity"]), visible ? ["case",hit,1,0] : 0);
      }
    }
  }
  depth.setDepth(false);
  assert.ok([...layers.values()].every(l => l.layout.visibility === (l.id.startsWith("depth-target") ? "none" : "visible")), "highlight on without a selected target");
  depth.setVisible(false);
  assert.ok([...layers.values()].every(l => l.layout.visibility === "none"), "both switches off");
  assert.ok(read("site/sw.js").includes('const SHELL = "st-shell-__BUILD__";'), "site/sw.js untouched");
});

test("AO-038.12: the cased hazard dash, hatch and CLOSED label are filtered together", () => {
  const js = read("site/overlays.js"), layers = {}, images = {};
  const canvas = {
    beginPath() {}, arc() {}, closePath() {}, fill() {},
    fillText(text) { this.text = text; },
    getImageData() { return { text: this.text, color: this.fillStyle }; }
  };
  const map = {
    getSource: () => null, addSource() {},
    addLayer: l => layers[l.id] = l, getLayer: id => layers[id],
    hasImage: id => id in images, addImage: (id, tile) => images[id] = tile,
    setPaintProperty(id,k,v) { layers[id].paint[k] = v; },
    setLayoutProperty(id,k,v) { layers[id].layout[k] = v; }
  };
  const document = { documentElement: { dataset: { theme: "dark" } }, createElement: () => ({getContext: () => canvas}) };
  const env = { window: { SalishMap: map }, document, shell: {}, tap() {} };
  vm.runInNewContext(js.slice(js.indexOf("  function isLight()"), js.indexOf("  function addMarine(")), env);
  env.addShell(map);
  const fill = layers["sh-fill"], edge = layers["sh-edge"].paint, casing = layers["sh-casing"].paint;
  for (const id of ["sh-fill","sh-edge","sh-casing","sh-label"]) {
    assert.deepEqual(structuredClone(layers[id].filter), ["==", ["get", "_state"], "closed"]);
  }
  assert.equal(layers["sh-label"].minzoom, 10.5);
  assert.deepEqual(structuredClone(edge["line-dasharray"]).map(d => d * edge["line-width"]), [6,3,1.5,3]);
  assert.equal(edge["line-width"], 2.25);
  assert.equal(casing["line-width"], 4.5);
  assert.equal(edge["line-opacity"], 1);
  assert.equal(casing["line-opacity"], 1);
  assert.equal(fill.paint["fill-opacity"], 0.18);
  for (const [theme, ink, outer, rgb] of [["dark","#FDA4AF","#070D14",[253,164,175]],["light","#881337","#FFFBEB",[136,19,55]]]) {
    document.documentElement.dataset.theme = theme;
    env.applyTheme();
    const label = images[layers["sh-label"].layout["icon-image"]];
    assert.equal(label.text, "CLOSED");
    assert.equal(label.color, ink);
    const tile = images[fill.paint["fill-pattern"]];
    assert.equal(tile.width, 8);
    assert.equal(tile.height, 8);
    for(let y=0;y<8;y++) for(let x=0;x<8;x++) {
      const start=(8*y+x)*4;
      assert.deepEqual([...tile.data.slice(start,start+4)], (x+y)%8<2 ? [...rgb,255] : [0,0,0,0]);
    }
    assert.equal(casing["line-color"], outer);
    assert.equal(edge["line-color"], ink);
  }
  const unsupported = {hasImage: () => false, addImage() { throw Error("unsupported texture"); }};
  assert.equal(env.shellHatch(unsupported), null);
});

test("AO-038.8: Green / Duwamish and Cedar use actual DOM widths and regain labels after a pan", () => {
  const js = read("site/waters.js");
  const pill = (name, left, width) => {
    const flags = new Set();
    return { name, left, style: {}, classList: { add: c => flags.add(c), remove: (...names) => names.forEach(n => flags.delete(n)), contains: c => flags.has(c) },
      getBoundingClientRect() {
        const w = flags.has("hud-dot") ? 16 : width;
        return { left:this.left, right:this.left+w, top:260, bottom:284, width:w, height:24 };
      }
    };
  };
  const green = pill("Green / Duwamish River", 320, 166), cedar = pill("Cedar River", 410, 95);
  const env = { window:{ innerWidth:1440 }, markers:[green,cedar].map(el => ({ getElement: () => el })), hudRects: () => [], groupWaters() {} };
  vm.runInNewContext(js.slice(js.indexOf("  function rectsOverlap("),js.indexOf("  function groupWaters(")),env);
  for (const [x, expected] of [[410,true], [491,true], [492,false]]) {
    cedar.left = x;
    env.syncPillClearance();
    assert.equal(green.classList.contains("hud-dot"), expected);
    assert.equal(cedar.classList.contains("hud-dot"), false);
  }
  assert.match(read("site/app.css"), /\.wpill\.hud-dot span\{display:none\}/);
});
