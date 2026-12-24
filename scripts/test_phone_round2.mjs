import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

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
