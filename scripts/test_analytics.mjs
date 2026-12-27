// Zero-dependency unit tests for privacy-first Cloudflare Web Analytics & privacy.html.
// Run: node --test scripts/test_analytics.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const configJs = fs.readFileSync(path.join(ROOT, "site", "config.js"), "utf8");
const analyticsJs = fs.readFileSync(path.join(ROOT, "site", "analytics.js"), "utf8");

function runAnalytics(tokenOverride) {
  const appended = [];
  const doc = {
    readyState: "complete",
    head: { appendChild(el) { appended.push(el); return el; } },
    createElement(tag) {
      const attrs = {};
      return {
        tagName: tag.toUpperCase(),
        defer: false,
        src: "",
        attrs,
        setAttribute(k, v) { attrs[k] = String(v); },
        getAttribute(k) { return attrs[k] ?? null; },
      };
    },
    querySelector(sel) {
      return appended.find((el) => sel === `script[src="${el.src}"]`) || null;
    },
    addEventListener() {},
  };
  const ctx = { console, Object, Array, String, RegExp, JSON, document: doc, window: null };
  ctx.window = ctx;
  vm.runInNewContext(configJs, ctx, { filename: "site/config.js" });
  if (tokenOverride !== undefined) ctx.SALISH_CONFIG.cloudflareBeaconToken = tokenOverride;
  vm.runInNewContext(analyticsJs, ctx, { filename: "site/analytics.js" });
  return { ctx, appended };
}

test("site/config.js ships empty token and analytics.js fails closed with no beacon", () => {
  const { ctx, appended } = runAnalytics();
  assert.equal(ctx.SALISH_CONFIG.cloudflareBeaconToken, "");
  assert.equal(appended.length, 0, "beacon must be absent when token is empty");

  for (const bad of ["   ", null, "bad token!", "<script>"]) {
    const res = runAnalytics(bad);
    assert.equal(res.appended.length, 0, `beacon must stay absent for ${JSON.stringify(bad)}`);
  }
});

test("analytics.js injects deferred Cloudflare beacon exactly once when token is set", () => {
  const token = "0123456789abcdef0123456789abcdef";
  const { ctx, appended } = runAnalytics(token);
  assert.equal(appended.length, 1, "beacon must be present once when token is set");
  assert.equal(appended[0].tagName, "SCRIPT");
  assert.equal(appended[0].defer, true);
  assert.equal(appended[0].src, "https://static.cloudflareinsights.com/beacon.min.js");
  assert.equal(appended[0].getAttribute("data-cf-beacon"), JSON.stringify({ token }));

  // Calling initAnalytics again must not duplicate the beacon.
  assert.equal(ctx.SalishAnalytics.initAnalytics(token), null);
  assert.equal(appended.length, 1, "beacon must never be injected twice");
});

test("analytics.js uses no cookies, localStorage, fingerprinting, or geolocation", () => {
  for (const forbidden of ["document.cookie", "localStorage", "sessionStorage", "geolocation"]) {
    assert.equal(analyticsJs.includes(forbidden), false, `analytics.js must not touch ${forbidden}`);
  }
});

test("every public site page wires config.js + analytics.js and links to privacy.html", () => {
  const pages = ["index.html", "home.html", "coming-soon.html", "gear.html", "my-water.html", "map.html", "derbies.html", "guides.html", "charters.html", "sponsors.html", "privacy.html"];
  const loaderJs = fs.readFileSync(path.join(ROOT, "site", "loader.js"), "utf8");
  for (const page of pages) {
    const html = fs.readFileSync(path.join(ROOT, "site", page), "utf8");
    const wire = page === "map.html" ? html + "\n" + loaderJs : html;
    if (page === "map.html") assert.ok(html.includes('src="./loader.js"'), "map.html loads ./loader.js");
    assert.ok(wire.includes("./config.js"), `${page} includes ./config.js`);
    assert.ok(wire.includes("./analytics.js"), `${page} includes ./analytics.js`);
    assert.ok(html.includes('href="./privacy.html"'), `${page} links to ./privacy.html`);
  }
  const mapHtml = fs.readFileSync(path.join(ROOT, "site", "map.html"), "utf8");
  const sourcesBlock = mapHtml.slice(mapHtml.indexOf('id="sheetSources"'));
  assert.ok(sourcesBlock.includes('href="./privacy.html"'), "map.html sources area links to ./privacy.html");
});

test("site/privacy.html uses §25 directory.css and covers all plain-language privacy disclosures", () => {
  const html = fs.readFileSync(path.join(ROOT, "site", "privacy.html"), "utf8");
  const css = fs.readFileSync(path.join(ROOT, "site", "directory.css"), "utf8");
  assert.ok(html.includes('href="./directory.css"'));
  assert.ok(html.includes('href="./nav.css"'));
  assert.ok(html.includes('src="./nav.js"'));
  assert.ok(html.includes('<header class="stnav">'));
  assert.equal(html.includes('class="topbar"'), false, "privacy.html uses global .stnav, not retired .topbar");
  assert.equal(html.includes("aria-current"), false, "Privacy is not in .stnav, so no aria-current");
  assert.ok(html.includes("Cloudflare Web Analytics"));
  assert.ok(html.includes("no cookies"));
  assert.ok(html.includes("No accounts"));
  assert.ok(html.includes("No personal data"));
  assert.equal(html.includes("IP logs"), false, "privacy.html must not claim host/CDN never logs IPs");
  assert.ok(html.includes("Our host (GitHub Pages) sees your IP address like any web server, and so does Cloudflare when visitor counting is on; SalishTides never receives or stores it."));
  assert.ok(html.includes("https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement"));
  assert.ok(html.includes("https://www.cloudflare.com/privacypolicy/"));
  assert.ok(html.includes("GPS stays on your device"));
  assert.ok(html.includes("go to NWS (api.weather.gov)"), "weather lookups name the host they go to");
  assert.ok(html.includes("Paid link"));
  assert.ok(html.includes("Planning only — not for navigation."));
  assert.ok(/\.foot-links a\s*\{[^}]*min-height:\s*44px/.test(css), ".foot-links a has 44px tap target");
});

test("privacy.html says visitor counting is off exactly while config.js has no beacon token (AO-035 §2)", () => {
  const html = fs.readFileSync(path.join(ROOT, "site", "privacy.html"), "utf8");
  const cfg = fs.readFileSync(path.join(ROOT, "site", "config.js"), "utf8");
  const token = (/cloudflareBeaconToken:\s*"([^"]*)"/.exec(cfg) || [])[1];
  assert.notEqual(token, undefined, "config.js names cloudflareBeaconToken");
  const saysOff = /id="countingState">It is off right now/.test(html);
  assert.equal(saysOff, token.trim() === "", token.trim() ? "a token is set: privacy.html must stop saying counting is off" : "no token: privacy.html must say counting is off");
  assert.ok(html.includes("static.cloudflareinsights.com"), "privacy.html names the host the beacon loads from");
});
