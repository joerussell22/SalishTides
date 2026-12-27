// The Checks workflow installs Python Playwright and Chromium before node --test.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import test from "node:test";

test("West Point station and beach keep the full 2:1 frame after the card resizes", () => {
  const py = String.raw`
from pathlib import Path
import re
from playwright.sync_api import sync_playwright

site = Path("site")
def read(name):
    return (site / name).read_text(encoding="utf8")

def function(source, name):
    start = source.index("  function " + name + "(")
    return source[start:source.index("\n  }", start) + 4]

with sync_playwright() as pw:
    browser = pw.chromium.launch()
    page = browser.new_page(offline=True)
    page.set_content("""<article class="card open" id="card" style="transition:none">
        <div class="card-dragbar"></div>
        <div class="card-ctrls"><button class="card-max"></button><button class="x">×</button></div>
        <div class="card-scroll"></div></article>""")
    for sheet in re.findall(r'<link rel="stylesheet" href="\./([^"]+)"', read("map.html")):
        if not sheet.startswith("vendor/"):
            page.add_style_tag(content=read(sheet))
    # Same order as the map. Recon injects its own fixed-height rules after polish.css.
    page.add_script_tag(content=read("recon.js"))
    app = read("app.js")
    page.add_script_tag(content="function esc(s){return s;}\n" + function(app, "heroURL") + "\n" +
                        function(app, "hero") + "\n" + function(read("places.js"), "heroURL").replace("heroURL", "beachURL"))
    page.evaluate("""() => {
        const beach = {kind:'beach', name:'Discovery Park/West Point Lighthouse',
                       lat:47.661773, lon:-122.434707, heroUrl:beachURL(47.661773,-122.434707)};
        window.samples = [
            hero(47.662071,-122.441681,'slack','NEAR SLACK','West Point'),
            hero(47.662,-122.435,'wind','WIND','West Point WA (C-MAN)'),
            SalishRecon.render(beach),
            SalishRecon.render({...beach, heroSvg:'<svg></svg>'}),
            SalishRecon.render({...beach, heroUrl:''}),
            hero(47,-122,'slack','SLACK','Short').replace('class="hero"', 'class="hero st-short"')
        ];
    }""")
    for viewport, width in [(345,345),(390,390),(1280,350),(1280,614),(1440,704),(5120,480),(5120,2544)]:
        page.set_viewport_size({"width":viewport, "height":900})
        for theme in ["light", "dark"]:
            for index in range(6):
                failure = page.evaluate("""([w,theme,i]) => {
                    document.documentElement.dataset.theme = theme;
                    const card = document.querySelector('#card'), sc = card.querySelector('.card-scroll');
                    card.style.width = w + 'px';
                    sc.innerHTML = samples[i];
                    sc.querySelector('.x').remove();
                    const h = sc.querySelector('.hero,.rb-head-hero'), img = getComputedStyle(h.querySelector('.img'));
                    if (i >= 3) return getComputedStyle(h).aspectRatio !== 'auto' && 'unrelated card changed';
                    const box = h.getBoundingClientRect(), parent = sc.getBoundingClientRect();
                    const text = h.querySelector('.title,.rb-htitle').getBoundingClientRect();
                    const close = card.querySelector('.card-ctrls .x').getBoundingClientRect();
                    if (Math.abs(box.width - Math.min(sc.clientWidth,800)) > 1 ||
                        Math.abs(box.width - 2 * box.height) > 1) return 'incorrect photo dimensions';
                    if (Math.abs(2 * (box.left - parent.left) + box.width - sc.clientWidth) > 1) return 'off-center';
                    if (img.animationName !== 'none' || img.transform !== 'none' || img.backgroundSize !== 'contain') return 'moving or cropped';
                    if (text.top < close.bottom || text.bottom > box.bottom || close.width < 44) return 'obscured heading or close button';
                    const pin = h.querySelector('.pin');
                    if (pin && Math.abs(pin.getBoundingClientRect().x + 9 - box.x - box.width/2) > 1) return 'pin moved';
                }""", [width,theme,index])
                assert not failure, (viewport, width, theme, index, failure)
    browser.close()
`;
  const run = spawnSync(process.platform === "win32" ? "python" : "python3", ["-c", py], {
    cwd: fileURLToPath(new URL("..", import.meta.url)), encoding: "utf8", timeout: 60000
  });
  assert.equal(run.status, 0, run.error?.message || run.stderr);
});
