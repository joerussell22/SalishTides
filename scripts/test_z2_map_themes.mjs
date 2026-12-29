import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const ROOT = path.resolve(import.meta.dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

function rgb(hex) {
  const h = hex.replace("#", "");
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}
function lum(c) {
  const [r, g, b] = c.map((v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(c1, c2) {
  const l1 = lum(c1), l2 = lum(c2);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

test("Z2: light basemap uses parchment/pine palette (no old pale blue #C6DCE9 or #EFF1ED)", () => {
  const app = read("site/app.js");
  assert.doesNotMatch(app, /#C6DCE9|#EFF1ED/, "old pale-blue light basemap removed");
  assert.match(app, /"water",\s*"fill-color",\s*L \? "#91B8BF" : "#0D2833"/);
  assert.match(app, /"background",\s*"background-color",\s*L \? "#D5D6B9" : "#1E362F"/);
  assert.match(app, /LAND_BG\s*=\s*\{\s*dark:\s*"#1E362F",\s*light:\s*"#D5D6B9"\s*\}/);
  assert.match(app, /PARK_BG\s*=\s*\{\s*dark:\s*"#234A35",\s*light:\s*"#8DB391"\s*\}/);
  assert.match(app, /lightOp\s*=\s*0\.55;/, "regional roads 55%");
  assert.match(app, /"st-road-highway", "line-color", L \? "#989C8A"/);
});

test("AO-038.6: land masks and imagery never bury the shoreline or the river casing", () => {
  const app = read("site/app.js");
  const fn = name => app.match(new RegExp("  function " + name + "\\([^]*?" + (name === "panelMaxW" ? "; }" : "\\n  }")))[0];
  const code = ["buildBaseStyle", "landMaskAnchor", "syncWaterMask", "panelMaxW"].map(fn).join("\n");
  for (const theme of ["light", "dark"]) {
    let sat = false;
    const layout = {}, order = [];
    const map = {
      getStyle: () => ({}),
      getLayer: id => order.includes(id),
      getLayoutProperty: id => layout[id],
      setLayoutProperty: (id, k, value) => layout[id] = value,
      moveLayer(id, before) {
        assert.ok(order.includes(id) && order.includes(before));
        order.splice(order.indexOf(id),1);
        order.splice(order.indexOf(before),0,id);
      }
    };
    const env = { map, theme, isSatOn: () => sat, ensureLandMaskLayer() {}, PLACE_TEXT: [], glyphs: "", OPENMAPTILES_URL: "", window: { innerWidth: 5120 }, PANEL_MIN_W: 320 };
    vm.runInNewContext(code, env);
    const style = env.buildBaseStyle(theme);
    order.push(...style.layers.map(l => l.id));
    const paint = id => style.layers.find(l => l.id === id).paint;
    assert.equal(paint("st-shoreline")["line-width"], 1.25);
    assert.equal(paint("waterway")["line-color"], theme === "light" ? "#285964" : "#38BDF8");
    assert.equal(paint("waterway-casing")["line-color"], theme === "light" ? "#ECE8DA" : "#070D14");
    assert.equal(paint("waterway")["line-width"][4], 2);
    assert.equal(paint("waterway-casing")["line-width"][4], 4);
    const waterLabel = style.layers.find(l => l.id === "water_name").layout;
    assert.equal(waterLabel["text-allow-overlap"], false);
    assert.equal(waterLabel["text-padding"], 6);
    assert.equal(env.panelMaxW(), 1064);
    order.splice(order.indexOf("boundary_3"),0,"sat");
    const survey = ["chart", "contours-minor-case", "contours-minor", "contours-case", "contours"];
    order.push("st-land-dark", "st-land-light", ...survey);
    for (sat of [false, true, false]) {
      env.syncWaterMask();
      const expected = [...(sat ? ["sat"] : []), ...survey, ...(sat ? [] : ["st-land-"+theme, "landuse_residential"]), "st-shoreline", "waterway-casing", "waterway", "boundary_3"];
      assert.deepEqual(order.filter(id => expected.includes(id)), expected);
      assert.equal(layout["st-land-"+theme], sat ? "none" : "visible");
    }
  }
});

test("AO-038.6: opaque contours, cased targets and boundaries, themed currents and 2160px HUD", () => {
  const depth = read("site/depth.js");
  const overlays = read("site/overlays.js");
  const css = read("site/app.css");
  const polish = read("site/polish.css");
  assert.match(depth, /lineColor\s*=\s*contourInk\(light\)/);
  assert.ok(depth.includes('["step", ["get", "depth_ft"], "#102F31", 200, "#FEFCF0"] : "#97BFCA"'));
  for (const band of ["#B9D3CE","#A6C7C2","#8FB8B3","#76A7A3","#5D948F","#91B8BF"]) assert.ok(contrast(rgb("#102F31"),rgb(band)) >= 3, band);
  for (const band of ["#5D948F","#47807B","#356B68","#255755"]) assert.ok(contrast(rgb("#FEFCF0"),rgb(band)) >= 3, band);
  for (const band of ["#1E5C5C","#0D2833"]) assert.ok(contrast(rgb("#97BFCA"),rgb(band)) >= 3, band);
  assert.ok(contrast(rgb("#1A2B2A"), rgb("#67E8F9")) >= 10);
  assert.ok(contrast(rgb("#67E8F9"), rgb("#070D14")) >= 13);
  assert.match(overlays, /id:\s*"ma-line-casing"/, "Marine Area casing layer present");
  assert.match(overlays, /isLight\(\) \? "#1A2B2A" : "#020617"/, "MA casing colors");
  assert.match(overlays, /isLight\(\) \? "#67E8F9" : "#22D3EE"/, "MA line colors");
  assert.match(overlays, /"line-dasharray":\s*\[6,\s*4\]/, "MA [6,4] dash");
  assert.ok(contrast(rgb("#67E8F9"), rgb("#1A2B2A")) >= 4.5, "light marine boundary against its casing");
  assert.match(css, /\.mk\.flood\{[^}]*color:var\(--st-accent-cyan/, "dark flood arrow cyan ink on dark glass");
  assert.match(css, /html\[data-theme="light"\] body \.mk\.flood\{[^}]*#98E4E6/, "light flood #98E4E6");
  assert.ok(contrast(rgb("#1B2B27"), rgb("#91B8BF")) >= 4.5, "light current border against the base water");
  assert.ok(contrast(rgb("#1A2B2A"), rgb("#98E4E6")) >= 10.0, "light current ink #1A2B2A on #98E4E6 = 10.24:1");
  assert.match(polish, /100vw - 2160px/, "2160px ultrawide HUD safe-zone");
  assert.ok(read("site/sw.js").includes('const SHELL = "st-shell-__BUILD__";'), "sw.js untouched");
});
