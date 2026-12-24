import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const ROOT = path.resolve(import.meta.dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

function computeSnap(H, topLim, dockH) {
  const avail = Math.max(160, Math.round(H - topLim - dockH));
  const full = avail;
  const peek = Math.min(88, Math.max(64, Math.round(avail * 0.34)));
  const half = Math.min(full, Math.max(peek + 48, Math.min(full - 44, Math.round(full * 0.56))));
  return { peek, half, full, avail };
}

test("snapMetrics scales cleanly on portrait (360/390/430) and landscape (844x390, 667x375)", () => {
  const cases = [
    { name: "360x800 portrait", H: 800, topLim: 112, dockH: 53 },
    { name: "390x844 portrait", H: 844, topLim: 112, dockH: 53 },
    { name: "430x932 portrait", H: 932, topLim: 112, dockH: 53 },
    { name: "844x390 landscape", H: 390, topLim: 56, dockH: 48 },
    { name: "667x375 landscape", H: 375, topLim: 56, dockH: 48 }
  ];
  for (const c of cases) {
    const m = computeSnap(c.H, c.topLim, c.dockH);
    assert.ok(m.full <= m.avail, `${c.name}: full (${m.full}) <= avail (${m.avail})`);
    assert.ok(m.peek >= 64 && m.peek <= 88, `${c.name}: peek (${m.peek}) in [64, 88]`);
    assert.ok(m.half > m.peek && m.half <= m.full, `${c.name}: peek < half <= full`);
    assert.ok(m.full - m.half >= 0, `${c.name}: card-y non-negative`);
  }
});

test("species chip row has tappable phone scroll cue (.spm-more) and desktop hides it", () => {
  const sp = read("site/species.js");
  const css = read("site/polish.css");
  assert.ok(sp.includes('class="spm-more"'), "species.js renders .spm-more button");
  assert.ok(sp.includes("row.scrollBy("), "clicking .spm-more scrolls .sp-tabs smoothly");
  assert.ok(sp.includes("moreBtn.hidden = !hasRight"), "scroll cue hides when scrolled to end");
  assert.ok(css.includes(".phone-dock,.spm-more{display:none}"), "desktop (>=900px) hides .spm-more");
  assert.ok(css.includes("html body .spm.fade-r .sp-tabs"), "phone adds right-edge fade when overflowed");
});

test("phone CSS covers safe-area-inset-left/right, 44px grip, 360px narrow, and landscape <=500px", () => {
  const css = read("site/polish.css");
  assert.ok(css.includes("env(safe-area-inset-left,0px)"), "safe-area-inset-left defined");
  assert.ok(css.includes("env(safe-area-inset-right,0px)"), "safe-area-inset-right defined");
  assert.ok(css.includes("html body .grip{height:44px;min-height:44px}"), "sheet grip meets 44px touch target floor");
  assert.ok(css.includes("@media (max-width:380px)"), "360px narrow phone rules present");
  assert.ok(css.includes("@media (max-height:500px)"), "phone landscape rules present");
  assert.ok(css.includes("flex-direction:row-reverse"), "landscape lays map controls horizontally to prevent top clipping");
});

test("app.js uses responsive snapMetrics without hardcoded 320px floor that breaks landscape", () => {
  const js = read("site/app.js");
  assert.equal(js.includes("Math.max(320, Math.round(H - topLim - dockH))"), false, "no hardcoded 320px full floor");
  assert.ok(js.includes("var avail = Math.max(160, Math.round(H - topLim - dockH))"), "uses avail height floor");
  assert.ok(js.includes('mode === "full" ? "Collapse sheet" : mode === "half" ? "Expand sheet" : "Show more"'), "sheet grip aria-label reflects half/full state");
});

test("long NWS alert wraps or ellipsizes cleanly at 390 and 430 without clipping chevron", () => {
  const css = read("site/polish.css");
  assert.ok(css.includes("html body .wxstrip.alert{height:auto;min-height:44px;flex-wrap:wrap;overflow:visible;"), "phone alert strip wraps instead of clipping");
  assert.ok(css.includes("html body .wxstrip.alert .wx-advt{flex:1 1 140px;min-width:0;white-space:normal;"), "alert text wraps cleanly on phone portrait");
  assert.ok(read("site/weather.js").includes('+ (top ? ", " + top.event : "")'), "aria-label keeps full alert event name");
  const alertTxt = "Small Craft Advisory for Hazardous Seas +1";
  const py = `
import json, pathlib, sys
from playwright.sync_api import sync_playwright
root = pathlib.Path(sys.argv[1])
html = f"""<!doctype html><html><head><link rel="stylesheet" href="{(root/'site/app.css').as_uri()}"><link rel="stylesheet" href="{(root/'site/polish.css').as_uri()}"></head><body>
<button id="wxStrip" class="wxstrip alert" type="button" aria-label="Today near Kingston: Rain, wind SSE 4-13 kt, rain chance 90%, ${alertTxt}. Show 7 days.">
  <span class="wx-t"><b>46°</b><span class="lo">43°</span></span><span class="wx-sep"></span>
  <span class="wx-w"><b>SSE</b> 4–13 kt</span><span class="wx-sep"></span>
  <span class="wx-adv amber"></span><span class="wx-advt">${alertTxt}</span>
  <svg class="wchev" viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg>
</button></body></html>"""
out = {}
with sync_playwright() as p:
  b = p.chromium.launch()
  for w, h in [(390, 844), (430, 932)]:
    pg = b.new_page(viewport={"width": w, "height": h})
    pg.set_content(html)
    out[str(w)] = pg.evaluate("""() => {
      const s = document.getElementById('wxStrip'), t = s.querySelector('.wx-advt'), c = s.querySelector('.wchev');
      const cs = getComputedStyle(t), sr = s.getBoundingClientRect(), tr = t.getBoundingClientRect(), cr = c.getBoundingClientRect();
      return { srRight: sr.right, srH: sr.height, trRight: tr.right, trScrollW: t.scrollWidth, trClientW: t.clientWidth,
        crRight: cr.right, ws: cs.whiteSpace, to: cs.textOverflow, ov: cs.overflow, aria: s.getAttribute('aria-label') };
    }""")
  b.close()
print(json.dumps(out))`;
  const res = JSON.parse(execFileSync("python", ["-c", py, ROOT], { encoding: "utf8" }));
  for (const w of [390, 430]) {
    const r = res[String(w)];
    assert.ok(r.aria.includes(alertTxt), `${w}px: aria-label includes full alert`);
    assert.ok(r.srRight <= w + 1, `${w}px: strip fits viewport (${r.srRight} <= ${w})`);
    assert.ok(r.crRight <= r.srRight + 1, `${w}px: chevron not clipped (${r.crRight} <= ${r.srRight})`);
    const wrapped = r.ws !== "nowrap" && r.trScrollW <= r.trClientW + 1 && r.trRight <= r.srRight + 1;
    const ellipsized = r.to === "ellipsis" && r.ov === "hidden" && r.trRight <= r.srRight + 1;
    assert.ok(wrapped || ellipsized, `${w}px: alert must wrap or ellipsize, never clip (${JSON.stringify(r)})`);
  }
});
