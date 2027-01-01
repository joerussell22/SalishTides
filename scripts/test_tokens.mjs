import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, "site", p), "utf8");
const PAGES = ["index.html", "map.html", "derbies.html", "charters.html", "sponsors.html", "coming-soon.html", "privacy.html"]; // home.html is a redirect stub

test("S1: Field Book Cover and Paper palettes, local fonts and inverted pairs", () => {
  const css = read("tokens.css");
  for (const t of ["#0E1F1B", "#132A24", "#F3EFE4", "#D4CEBE", "#6CC9BD", "#D9B44A", "#F07A70",
    "#142822", "#1E3B33", "#F8F3E6", "#E8E1CF", "#7D5E0E", "#C9A441", "#186660", "#B6CBC0", "#A9C2B6", "#1F7F78", "#9A5B04", "#B3261E",
    "--st-inv-bg", "--st-inv-ink", "--st-toggle-on-bg", "--st-toggle-on-knob", "--st-paper-grain"]) assert.ok(css.includes(t), t);
  for (const f of ["fraunces-700.woff2", "inter-var.woff2", "source-serif-4-var.woff2"]) {
    assert.ok(fs.existsSync(path.join(ROOT, "site", "fonts", f)), `self-hosted font ${f} exists`);
    assert.ok(css.includes(`./fonts/${f}`), `tokens.css loads ${f}`);
  }
  assert.match(css, /--mono: ui-monospace, [^;]*monospace;/);
  for (const f of fs.readdirSync(path.join(ROOT, "site")).filter((n) => n.endsWith(".css"))) assert.equal(/11161f/i.test(read(f)), false, f);
});

test("S1: pre-paint theme.js + tokens.css on all 7 pages; a first visit opens Light and the OS preference is not followed (AO-028.8 §1); try/catch storage; sw.js untouched", () => {
  for (const p of PAGES) {
    const h = read(p);
    assert.ok(h.includes('<script src="./theme.js"></script>') && h.includes('href="./tokens.css"') && h.indexOf("./theme.js") < h.indexOf("./tokens.css"), p);
  }
  const boot = (store, osPrefers) => { // theme.js in a sandbox: store is what localStorage holds (or "throws"), osPrefers is what the OS asks for
    const root = { dataset: {} };
    vm.runInNewContext(read("theme.js"), { document: { documentElement: root, querySelector: () => null, addEventListener() {} },
      localStorage: store === "throws" ? { getItem() { throw new Error("blocked"); } } : { getItem: (k) => (k in store ? store[k] : null) },
      window: { matchMedia: () => ({ matches: osPrefers === "light" }) } });
    return root.dataset.theme;
  };
  assert.deepEqual([boot({}, "dark"), boot({}, "light")], ["light", "light"]); // no saved theme: Light, whatever the OS prefers
  assert.deepEqual([boot({ st_theme: "dark" }, "light"), boot({ "st-theme": "dark" }, "light")], ["dark", "dark"]); // a saved theme wins, the old key too
  assert.deepEqual([boot({ st_theme: "blue" }, "dark"), boot("throws", "dark")], ["light", "light"]); // a bad value or blocked storage falls back to Light
  for (const f of ["theme.js", "app.js", "nav.js"]) assert.equal(/prefers-color-scheme/.test(read(f)), false, `${f} no longer follows the OS theme`);
  assert.match(read("app.js"), /if \(saved === "light" \|\| saved === "dark"\) return saved;\s*\} catch \(e\) \{\}\s*return "light";/, "app.js's own copy of the rule agrees with theme.js");
  assert.match(read("theme.js"), /try\s*\{\s*var v = localStorage\.getItem/);
  assert.ok(read("sw.js").includes('const SHELL = "st-shell-__BUILD__";'), "site/sw.js untouched");
});

test("S1b: light-theme drawer tokens defined in both themes and wired in app.css/species.js", () => {
  const [dark, light] = read("tokens.css").split('html[data-theme="light"]');
  for (const tok of ["--st-sp-ink-mix", "--st-rig-ink", "--st-riglink-ink", "--st-live-ink", "--st-fresh-ink", "--st-lv-beg-ink", "--st-lv-pro-ink", "--st-chip-on-ink"]) {
    assert.ok(dark.includes(tok), "dark " + tok);
    assert.ok(light.includes(tok), "light " + tok);
  }
  const app = read("app.css");
  for (const s of ["var(--st-sp-ink-mix", "var(--st-rig-ink", "var(--st-riglink-ink", "var(--st-fresh-ink", "var(--st-lv-beg-ink", "var(--st-chip-on-ink", "var(--st-font-display)"]) assert.ok(app.includes(s), s);
  assert.ok(!light.includes("#115E3C"), "light tokens stay on Blueprint §3B palette");
  assert.ok(read("species.js").includes("var(--st-live-ink") && !read("species.js").includes("color:#0E7490"), "species.js tokenized");
});
