// Neah Bay: the offshore white steps persist on a loaded satellite image with Chart off.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { spawnSync } from "node:child_process";
const src = fs.readFileSync(new URL("../site/app.js", import.meta.url), "utf8");
function fn(name) {
  const start = src.indexOf("  function " + name + "(");
  assert.ok(start >= 0, name);
  return src.slice(start, src.indexOf("\n  }", start) + 4);
}

test("satellite keeps land and freshwater imagery, marine fill below chart and roads", () => {
  const order = ["water", "landuse_residential", "boundary_3", "label_town"];
  const layers = { water: { paint: { "fill-color": "#112233" } } }, sources = {};
  const map = {
    getSource: id => sources[id], addSource(id, def) { sources[id] = def; },
    getLayer: id => order.includes(id), getStyle: () => true,
    addLayer(def, before) { order.splice(order.indexOf(before), 0, def.id); layers[def.id] = def; },
    getPaintProperty: (id, k) => layers[id].paint[k],
    setPaintProperty(id, k, v) { if (layers[id]) layers[id].paint[k] = v; },
    setLayoutProperty(id, k, v) { (layers[id].layout ||= {})[k] = v; },
    getLayoutProperty: (id, k) => layers[id]?.layout?.[k],
    moveLayer(id, before) { order.splice(order.indexOf(id), 1); order.splice(order.indexOf(before), 0, id); }
  };
  const sb = { map, mapBooted: false, SAT: "usgs", satOn: true, roadsAdded: false,
    isSatOn: () => sb.satOn, landMaskAnchor: () => "landuse_residential" };
  vm.runInNewContext(["ensureSat", "syncWaterMask", "applyMapTheme"].map(fn).join("\n"), sb);
  sb.ensureSat();
  assert.deepEqual(Object.keys(sources), []);
  sb.mapBooted = true;
  sb.ensureSat(); sb.ensureSat();
  assert.deepEqual(Object.keys(sources), ["sat"]);
  assert.deepEqual(order, ["water", "landuse_residential", "sat", "sat-sea", "boundary_3", "label_town"]);
  const sea = layers["sat-sea"];
  assert.equal(sea.source, "openmaptiles");
  assert.equal(sea["source-layer"], "water");
  assert.equal(JSON.stringify(sea.filter), '["==",["get","class"],"ocean"]');
  assert.equal(JSON.stringify(sea.paint["fill-opacity"]), '["interpolate",["linear"],["zoom"],12,1,14,0]');
  sb.syncWaterMask();
  assert.equal(sea.layout.visibility, "visible");
  for (const mode of ["light", "dark"]) {
    sb.applyMapTheme(mode);
    assert.equal(sea.paint["fill-color"], layers.water.paint["fill-color"]);
  }
  sb.satOn = false;
  sb.syncWaterMask();
  assert.equal(sea.layout.visibility, "none");
  sb.satOn = true;
  order.push("chart", "bands", "contours");
  sb.syncWaterMask();
  assert.equal(sea.layout.visibility, "visible");
  assert.deepEqual(order.slice(2, 8), ["sat", "sat-sea", "chart", "bands", "contours", "boundary_3"]);
});

test("a zero-byte cache fallback cannot become a solid 512px land tile", async () => {
  const handlers = {};
  let renders = 0;
  const sb = { landTileTpl: "tile/{z}/{x}/{y}", maplibregl: { addProtocol(k, v) { handlers[k] = v; } },
    renderLandTile() { renders++; return Promise.resolve("png"); },
    fetch: async () => ({ ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(0) }) };
  sb.window = sb;
  vm.runInNewContext(src.slice(src.indexOf("  if (window.maplibregl && typeof maplibregl.addProtocol"), src.indexOf("  function isSatOn()")), sb);
  for (const mode of ["light", "dark"]) {
    const r = await handlers["st-land"]({ url: "st-land://" + mode + "/9/79/177" });
    assert.equal(r.data.byteLength, 0);
  }
  assert.equal(renders, 0);
});

test("MapLibre covers white ocean imagery and preserves land and lake pixels", (t) => {
  // CI already provides Python Playwright. Intercept every request in the browser
  // context, including the worker's vector tiles. No tile servers or Pillow needed.
  const py = String.raw`
import base64, sys
from playwright.sync_api import sync_playwright

# One z0 MVT with a water layer, extent 4096. Ocean covers the western half.
# A freshwater lake spans x=3200..3900 and y=2560..3660 in the southeast.
water = bytes.fromhex(
    "1a560a0577617465721216120200001803220e0900001a802000008040ff1f000f"
    "1218120200011803221009803280281af80a00009811f70a000f1a05636c617373"
    "22070a056f6365616e22060a046c616b652880207802")
root = "https://fixture.invalid/"

def route(r):
    url = r.request.url
    if url == root:
        return r.fulfill(content_type="text/html", body='<!doctype html><body style="margin:0"><div id="m" style="width:512px;height:512px"></div>')
    if url.startswith(root + "water/"):
        return r.fulfill(content_type="application/x-protobuf", body=water)
    if url.startswith(root + "sat/"):
        return r.fulfill(content_type="image/png", body=photo)
    r.abort()

with sync_playwright() as pw:
    browser = pw.chromium.launch(headless=True, args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
    page = browser.new_page(viewport={"width":512, "height":512}, device_scale_factor=1, service_workers="block")
    page.context.route("**/*", route)
    page.goto(root)
    page.add_style_tag(path="site/vendor/maplibre-gl.css")
    page.add_script_tag(path="site/vendor/maplibre-gl.js")
    page.add_script_tag(content=sys.stdin.read())

    # At map zoom 0, four 256px satellite tiles repeat a white / green pattern.
    photo = base64.b64decode(page.evaluate("""() => {
      const c = document.createElement("canvas");
      c.width = c.height = 256;
      const g = c.getContext("2d");
      g.fillStyle = "white"; g.fillRect(0, 0, 128, 256);
      g.fillStyle = "#46752d"; g.fillRect(128, 0, 128, 256);
      return c.toDataURL().split(",")[1];
    }"""))
    page.evaluate("""async () => {
      Object.assign(window, { OPENMAPTILES_URL: "", PLACE_TEXT: ["get","name"], mapBooted: true,
        satOn: true, roadsAdded: false, SAT: location.href + "sat/{z}/{y}/{x}.png", errors: [] });
      const style = buildBaseStyle("dark");
      delete style.glyphs;
      style.layers = style.layers.filter(l => ["background", "water", "boundary_3"].includes(l.id));
      style.sources.openmaptiles = { type: "vector", tiles: [location.href + "water/{z}/{x}/{y}.pbf"], maxzoom: 0 };
      window.map = new maplibregl.Map({ container: "m", style, center: [0,0], zoom: 0,
        renderWorldCopies: false, interactive: false, attributionControl: false, fadeDuration: 0 });
      map.on("error", e => errors.push(String(e.error)));
      await map.once("load");
    }""")

    def check(stage, expected):
        png = page.locator("canvas.maplibregl-canvas").screenshot()
        rgb = page.evaluate("""async data => {
          const im = new Image();
          im.src = "data:image/png;base64," + data;
          await im.decode();
          const c = document.createElement("canvas");
          c.width = c.height = 512;
          const g = c.getContext("2d");
          g.drawImage(im, 0, 0);
          // Ocean over white, ocean over green, land, lake.
          return [[64,100],[192,100],[448,100],[448,384]].map(([x,y]) =>
            [...g.getImageData(x, y, 1, 1).data].slice(0,3));
        }""", base64.b64encode(png).decode())
        errors = page.evaluate("errors")
        assert not errors, (stage, errors)
        assert all(abs(a-b) <= 2 for pixel,want in zip(rgb,expected) for a,b in zip(pixel,want)), (stage,rgb,expected)

    dark, light, green = [17,34,51], [62,107,118], [70,117,45]
    check("base", [dark, dark, [11,14,19], dark])
    page.evaluate("""async () => {
      ensureSat();
      map.setPaintProperty("sat", "raster-fade-duration", 0);
      map.setLayoutProperty("sat-sea", "visibility", "none");
      await map.once("idle");
    }""")
    check("unmasked", [[255,255,255], green, green, green])
    page.evaluate("""async () => {
      map.setLayoutProperty("sat-sea", "visibility", "visible");
      await map.once("idle");
    }""")
    check("dark", [dark, dark, green, green])
    page.evaluate('async () => { applyMapTheme("light"); await map.once("idle"); }')
    check("light", [light, light, green, green])
    # Center one z16 photo tile in the western ocean. Its green half is the
    # stand-in for a pier or marina absent from the coastline vector. Force
    # the old fill once as a positive control at precisely the same camera.
    page.evaluate("""async () => {
      map.jumpTo({center:[-90 + 180/65536, -180/65536], zoom:16});
      await map.once("idle");
    }""")
    check("pier visible", [[255,255,255], [255,255,255], green, green])
    page.evaluate("""async () => {
      map.setPaintProperty("sat-sea", "fill-opacity-transition", {duration:0});
      map.setPaintProperty("sat-sea", "fill-opacity", 1);
      await map.once("idle");
    }""")
    check("old mask hid pier", [light, light, light, light])
    browser.close()
`;
  const r = spawnSync(process.platform === "win32" ? "python" : "python3", ["-B", "-c", py], {
    cwd: new URL("..", import.meta.url), encoding: "utf8", timeout: 45000,
    input: ["buildBaseStyle", "ensureSat", "applyMapTheme"].map(fn).join("\n")
  });
  if (!process.env.CI && (r.error?.code === "ENOENT" || /No module named 'playwright'|Executable doesn't exist/.test(r.stderr))) {
    return t.skip("Requires Python Playwright and Chromium");
  }
  assert.equal(r.status, 0, String(r.error || r.stderr || r.stdout));
});
