import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = name => readFileSync(new URL("../site/" + name, import.meta.url), "utf8");
const css = read("discover.css");
const app = read("app.css");
const tokens = read("tokens.css");

test("Native search status, close arrow and bare preview results share the Light search surface before MapLibre", () => {
  const html = read("map.html");
  assert.match(html, /id="searchWait"[^>]*popover="auto"[\s\S]*?class="ds-back"[^>]*><svg[^>]*stroke="currentColor"[\s\S]*?id="searchStatus"/);
  assert.match(html, /map-start\.js"><\/script>[\s\S]*?nav\.js"><\/script>[\s\S]*?maplibre-gl\.js"><\/script>/);
  assert.match(read("map-start.js"), /b\.className = "ds-item";\s*b\.textContent = row\[1\]/);
  assert.match(css, /#searchWait:popover-open:has\(input\)\{[^}]*background:var\(--st-board-bg\);color:var\(--st-chalk-primary\)/);
  assert.match(css, /html\[data-theme="light"\] #searchWait:popover-open:has\(input\)\{background:var\(--card\)\}/);
  assert.match(css, /\.ds-item\{[^}]*background:transparent;color:var\(--st-chalk-primary/);
  assert.match(app, /html\[data-theme="light"\] body \.ds-back,[^}]*background:rgba\(18,32,43,\.06\)[^}]*color:var\(--text\)/);
  assert.match(read("polish.css"), /\.ds-item:focus-visible,[^}]*background:var\(--st-board-pill\)/);
});

// WCAG sRGB token checks, including the close button's alpha over the sheet.
const rgb = hex => hex.match(/../g).map(s => parseInt(s,16));
function luminance(color) {
  return color.reduce((sum, channel, i) => {
    const x = channel / 255;
    return sum + [0.2126,0.7152,0.0722][i] * (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
  }, 0);
}
for (const light of [true, false]) {
  const theme = light ? "light" : "dark";
  test(theme + " status, preview, focus and close arrow have at least 4.5:1 contrast", () => {
    const body = tokens.split('html[data-theme="' + theme + '"] {')[1].split("}")[0];
    const resolve = name => {
      const value = body.match(new RegExp("--" + name + ":\\s*([^;]+);"))?.[1];
      assert.ok(value, name);
      return value.startsWith("var(") ? resolve(value.slice(6,-1)) : rgb(value.slice(1));
    };
    const sheet = resolve(light ? "card" : "st-board-bg");
    const button = light ? sheet.map((v,i) => v * 0.94 + [18,32,43][i] * 0.06) : resolve("st-board-elevated");
    for (const [name, bg] of Object.entries({statusAndPreview:sheet, close:button, focus:resolve("st-board-pill")})) {
      const fg = resolve(light && name === "close" ? "text" : "st-chalk-primary");
      const a = luminance(fg), b = luminance(bg);
      const ratio = (Math.max(a,b)+0.05)/(Math.min(a,b)+0.05);
      assert.ok(ratio >= 4.5, name + " has contrast " + ratio.toFixed(3));
    }
  });
}
