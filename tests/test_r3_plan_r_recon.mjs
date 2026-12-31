import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const reconSrc = fs.readFileSync(path.join(ROOT, "site", "recon.js"), "utf8");
const NOW_MS = Date.parse("2026-12-27T18:00:00Z");

function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function flushMicrotasks(turns = 6) {
  for (let i = 0; i < turns; i++) {
    await new Promise((r) => setImmediate(r));
  }
}

function matchesSelector(el, sel) {
  if (sel === "[data-rb-wind-chip]") return el.hasAttribute("data-rb-wind-chip");
  if (sel === "[data-rb-cond-wind]") return el.hasAttribute("data-rb-cond-wind");
  if (sel === "[data-recon-brief]") return el.hasAttribute("data-recon-brief");
  if (sel === "[data-rb-now]") return el.hasAttribute("data-rb-now");
  if (sel === '[data-slot="now"]') return el.getAttribute("data-slot") === "now";
  if (sel === "[data-rb-wind]") return el.hasAttribute("data-rb-wind");
  if (sel === '[data-slot="sources"]') return el.getAttribute("data-slot") === "sources";
  if (sel === "[data-rb-src-list]") return el.hasAttribute("data-rb-src-list");
  if (sel === "details > summary") return el.tagName === "SUMMARY";
  if (sel === ".wxcard") return (el.getAttribute("class") || "").split(/\s+/).includes("wxcard");
  if (sel === ".rb-body") return (el.getAttribute("class") || "").split(/\s+/).includes("rb-body");
  if (sel === "[data-rb-ma]") return el.hasAttribute("data-rb-ma");
  if (sel === "[data-rb-biotoxin]") return el.hasAttribute("data-rb-biotoxin");
  if (sel === "[data-rb-fb]") return el.hasAttribute("data-rb-fb");
  if (sel === '[data-slot="stocked"]') return el.getAttribute("data-slot") === "stocked";
  if (sel === "[data-rb-creel]") return el.hasAttribute("data-rb-creel");
  const hrefMatch = /^a\[href="([^"]+)"\]$/.exec(sel);
  if (hrefMatch) {
    return el.tagName === "A" && (el.href === hrefMatch[1] || el.getAttribute("href") === hrefMatch[1]);
  }
  return false;
}

function makeNode(tag, attrs = {}, parent = null) {
  const node = {
    tagName: tag.toUpperCase(),
    attrs: { ...attrs },
    children: [],
    parentNode: parent,
    hidden: Object.prototype.hasOwnProperty.call(attrs, "hidden"),
    href: attrs.href || "",
    _text: "",
    get textContent() {
      return this.children.length ? this.children.map((c) => c.textContent).join("") : this._text;
    },
    set textContent(v) {
      this._text = String(v == null ? "" : v);
      this.children = [];
    },
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur._isRootDoc) return true;
        cur = cur.parentNode;
      }
      return false;
    },
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    },
    getAttribute(k) {
      return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null;
    },
    setAttribute(k, v) {
      this.attrs[k] = String(v);
      if (k === "hidden") this.hidden = true;
      if (k === "href") this.href = String(v);
    },
    removeAttribute(k) {
      delete this.attrs[k];
      if (k === "hidden") this.hidden = false;
    },
    hasAttribute(k) {
      return Object.prototype.hasOwnProperty.call(this.attrs, k);
    },
    appendChild(ch) {
      ch.parentNode = this;
      this.children.push(ch);
      return ch;
    },
    addEventListener() {},
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    },
    querySelectorAll(sel) {
      const out = [];
      const walk = (el) => {
        for (const c of el.children) {
          if (matchesSelector(c, sel)) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }
  };
  return node;
}

function decodeHtml(s) {
  return String(s || "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function mountRenderedCard(cardEl, html) {
  for (const old of cardEl.children) old.parentNode = null;
  cardEl.children = [];

  const placeId = decodeHtml((html.match(/data-rb-place-id="([^"]+)"/) || [])[1] || "");
  const kind = decodeHtml((html.match(/data-recon-brief="([^"]+)"/) || [])[1] || "");
  const root = makeNode("div", { class: "rb-card", "data-recon-brief": kind, "data-rb-place-id": placeId }, cardEl);
  const body = makeNode("div", { class: "rb-body" }, root);

  const nowHidden = /<section class="rb-slot" data-slot="now"[^>]*hidden/.test(html);
  const secNow = makeNode(
    "section",
    nowHidden ? { class: "rb-slot", "data-slot": "now", hidden: "" } : { class: "rb-slot", "data-slot": "now" },
    body
  );
  const ulNow = makeNode("ul", { class: "rb-now", "data-rb-now": "" }, secNow);
  const nowListMatch = html.match(/<ul class="rb-now" data-rb-now>([\s\S]*?)<\/ul>/);
  if (nowListMatch) {
    for (const m of nowListMatch[1].matchAll(/<li([^>]*)>([\s\S]*?)<\/li>/g)) {
      const clsMatch = /class="([^"]+)"/.exec(m[1]);
      const li = makeNode("li", clsMatch ? { class: clsMatch[1] } : {}, ulNow);
      li.textContent = decodeHtml(m[2].replace(/<[^>]+>/g, ""));
      ulNow.appendChild(li);
    }
  }
  secNow.appendChild(ulNow);

  const secSrc = makeNode("section", { class: "rb-slot", "data-slot": "sources", hidden: "" }, body);
  const det = makeNode("details", {}, secSrc);
  const sum = makeNode("summary", {}, det);
  sum.textContent = "Sources (0)";
  const ulSrc = makeNode("ul", { "data-rb-src-list": "" }, det);
  det.appendChild(sum);
  det.appendChild(ulSrc);
  secSrc.appendChild(det);

  const wxHidden = /<div class="wxcard" hidden>/.test(html);
  const wx = makeNode("div", wxHidden ? { class: "wxcard", hidden: "" } : { class: "wxcard" }, body);

  body.appendChild(secNow);
  if (kind === "hole") {
    body.appendChild(makeNode("span", {"data-rb-wind-chip": ""}));
    body.appendChild(makeNode("dd", {"data-rb-cond-wind": ""}));
  }
  body.appendChild(secSrc);
  body.appendChild(wx);
  root.appendChild(body);
  cardEl.appendChild(root);

  return { root, body, secNow, ulNow, secSrc, ulSrc, wx, html };
}

function createHarness(hoursImpl) {
  const cardEl = makeNode("div", { id: "card" });
  cardEl._isRootDoc = true;
  const winListeners = new Map();
  const docListeners = new Map();
  const navigatorObj = { onLine: true };
  let currentMount = null;

  const win = {
    SalishTime: { now: () => NOW_MS },
    SalishOpenCard(html) {
      currentMount = mountRenderedCard(cardEl, html);
    },
    SalishWeather: {
      hours(lat, lon) {
        return hoursImpl(lat, lon);
      }
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    dispatchEvent(type) {
      for (const fn of winListeners.get(type) || []) fn({ type });
    }
  };
  win.window = win;

  const doc = {
    hidden: false,
    visibilityState: "visible",
    head: { appendChild() {} },
    getElementById(id) {
      return id === "card" ? cardEl : null;
    },
    createElement(tag) {
      return makeNode(tag);
    },
    createTextNode(t) {
      const n = makeNode("#text");
      n._text = String(t);
      return n;
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    dispatchEvent(type) {
      for (const fn of docListeners.get(type) || []) fn({ type });
    }
  };

  vm.runInNewContext(reconSrc, { window: win, document: doc, navigator: navigatorObj });

  return {
    win,
    doc,
    navigator: navigatorObj,
    cardEl,
    get mount() {
      return currentMount;
    }
  };
}

const PLACE_A = {
  id: "beach:Alki Beach Park - Northeast",
  kind: "beach",
  name: "Alki Beach Park - Northeast",
  marineArea: "10",
  meta: "MA 10",
  lat: 47.594103,
  lon: -122.383711
};

const PLACE_B = {
  id: "beach:Browns Point Lighthouse Park",
  kind: "beach",
  name: "Browns Point Lighthouse Park",
  marineArea: "11",
  meta: "MA 11",
  lat: 47.305406,
  lon: -122.442623
};

test("both Jefferson Head forecast slots track +18h without an extra request and clear outside coverage", async () => {
  let calls = 0, ms = NOW_MS, onChange;
  const h = createHarness(async () => {
    calls++;
    return {hours:[{t:NOW_MS,kt:3},{t:NOW_MS+18*3600000,kt:18}]};
  });
  h.win.SalishTime = {now:()=>ms, live:()=>ms===NOW_MS, onChange:fn=>{onChange=fn;}};
  h.win.SalishRecon.open({...PLACE_A,kind:"hole",id:"hole:jefferson",name:"Jefferson Head"});
  await flushMicrotasks();
  const chip = h.mount.root.querySelector("[data-rb-wind-chip]");
  const cond = h.mount.root.querySelector("[data-rb-cond-wind]");
  assert.match(chip.innerHTML,/3 kt.*NWS forecast.*Sun.*PT/);
  assert.match(cond.textContent,/NWS forecast.*Sun.*3 kt/);
  ms += 18*3600000;
  onChange();
  assert.match(chip.innerHTML,/18 kt.*NWS forecast.*Mon.*PT/);
  assert.match(cond.textContent,/NWS forecast.*Mon.*18 kt/);
  ms += 3600000;
  onChange();
  assert.doesNotMatch(chip.innerHTML,/18 kt/);
  assert.equal(cond.textContent,"Forecast unavailable");
  ms = NOW_MS;
  onChange();
  assert.match(cond.textContent,/3 kt/);
  assert.equal(calls,1);
});

function countUnavailable(mount) {
  if (mount.secNow.hidden) return 0;
  const txt = mount.ulNow.children.map((c) => c.textContent).join("\n");
  return (txt.match(/Forecast unavailable/g) || []).length;
}

test("HTTP 500, rejection, synchronous throw, empty/unusable hours, and degraded-without-asOf show Forecast unavailable once", async () => {
  const failureCases = [
    ["HTTP 500 rejection", () => Promise.reject(new Error("HTTP 500"))],
    ["Network rejection", () => Promise.reject(new Error("Failed to fetch"))],
    ["Synchronous throw", () => { throw new Error("sync failure"); }],
    ["Null payload", () => Promise.resolve(null)],
    ["Empty hours array", () => Promise.resolve({ hours: [] })],
    ["Null kt hour", () => Promise.resolve({ hours: [{ t: NOW_MS, kt: null }] })],
    ["NaN kt hour", () => Promise.resolve({ hours: [{ t: NOW_MS, kt: Number.NaN }] })],
    ["Negative kt hour", () => Promise.resolve({ hours: [{ t: NOW_MS, kt: -4 }] })],
    ["Out-of-window hour (>90m)", () => Promise.resolve({ hours: [{ t: NOW_MS + 3 * 3600000, kt: 11 }] })],
    ["Degraded without asOf", () => Promise.resolve({ hours: [{ t: NOW_MS, kt: 9, dir: 180 }], degraded: true, asOf: "" })]
  ];

  for (const [label, fn] of failureCases) {
    const h = createHarness(fn);
    h.win.SalishRecon.open(PLACE_B, [PLACE_B.lon, PLACE_B.lat]);
    await flushMicrotasks();

    const m = h.mount;
    assert.equal(m.wx.hidden, true, `${label}: hidden .wxcard sentinel stays hidden`);
    assert.equal(m.secNow.hidden, false, `${label}: existing NOW slot becomes visible`);
    assert.equal(m.ulNow.querySelectorAll("[data-rb-wind]").length, 1, `${label}: single wind slot item`);
    assert.equal(countUnavailable(m), 1, `${label}: Forecast unavailable appears exactly once`);
    assert.equal(m.ulNow.querySelector("[data-rb-wind]").textContent, "Forecast unavailable", `${label}: exact fallback text`);
    assert.equal(m.ulSrc.children.length, 0, `${label}: NWS source is not appended on unavailable`);
  }
});

test("H5 Journey A: parked Place A (Alki) -> switch to Place B (Browns Point MA 11) fails -> late Place A cannot bleed into Place B", async () => {
  const reqA = deferred();
  const h = createHarness((lat) => {
    if (Math.abs(lat - PLACE_A.lat) < 0.01) return reqA.promise;
    return Promise.reject(new Error("HTTP 500"));
  });

  h.win.SalishRecon.open(PLACE_A, [PLACE_A.lon, PLACE_A.lat]);
  h.win.SalishRecon.open(PLACE_B, [PLACE_B.lon, PLACE_B.lat]);
  await flushMicrotasks();

  const mB = h.mount;
  assert.match(mB.html, /MA 11/, "Place B renders visible MA 11");
  assert.equal(mB.secNow.hidden, false);
  assert.equal(countUnavailable(mB), 1);
  assert.equal(mB.ulNow.querySelector("[data-rb-wind]").textContent, "Forecast unavailable");

  // Delayed Place A resolves with valid wind while Place B is still open
  reqA.resolve({ hours: [{ t: NOW_MS, kt: 16, dir: 210, gust: 22 }] });
  await flushMicrotasks();

  assert.equal(h.mount, mB);
  assert.equal(mB.ulNow.querySelectorAll("[data-rb-wind]").length, 1);
  assert.equal(countUnavailable(mB), 1);
  assert.equal(mB.ulNow.querySelector("[data-rb-wind]").textContent, "Forecast unavailable");
  assert.doesNotMatch(mB.ulNow.textContent, /16 kt/, "Zero Place A bleed-through into Place B");
});

test("Reopen sequence A -> B -> A: delayed B failure and delayed A1 failure/success cannot clobber reopened A2", async () => {
  const reqA1 = deferred();
  const reqB = deferred();
  const reqA2 = deferred();
  let aCalls = 0;

  const h = createHarness((lat) => {
    if (Math.abs(lat - PLACE_A.lat) < 0.01) {
      aCalls++;
      return aCalls === 1 ? reqA1.promise : reqA2.promise;
    }
    return reqB.promise;
  });

  h.win.SalishRecon.open(PLACE_A, [PLACE_A.lon, PLACE_A.lat]);
  h.win.SalishRecon.open(PLACE_B, [PLACE_B.lon, PLACE_B.lat]);
  h.win.SalishRecon.open(PLACE_A, [PLACE_A.lon, PLACE_A.lat]);

  // Reopened A2 succeeds first
  reqA2.resolve({ hours: [{ t: NOW_MS, kt: 7, dir: 180 }] });
  await flushMicrotasks();

  const mA2 = h.mount;
  assert.equal(mA2.secNow.hidden, false);
  assert.match(mA2.ulNow.querySelector("[data-rb-wind]").textContent, /^Wind S 7 kt \(NWS fcst\)/);
  assert.equal(countUnavailable(mA2), 0);

  // Now delayed B rejects (HTTP 500) and delayed A1 rejects (timeout)
  reqB.reject(new Error("HTTP 500"));
  reqA1.reject(new Error("AbortError"));
  await flushMicrotasks();

  assert.equal(mA2.ulNow.querySelectorAll("[data-rb-wind]").length, 1);
  assert.match(mA2.ulNow.querySelector("[data-rb-wind]").textContent, /^Wind S 7 kt \(NWS fcst\)/);
  assert.equal(countUnavailable(mA2), 0, "Delayed B / A1 failures must not clobber reopened A2");
});

test("Same-card newest-request-wins guard protects BOTH success and failure against older in-flight responses", async () => {
  // Direction 1: older parked failure settles AFTER newer reconnect success
  {
    const req1 = deferred();
    const req2 = deferred();
    let calls = 0;
    const h = createHarness(() => (++calls === 1 ? req1.promise : req2.promise));

    h.win.SalishRecon.open(PLACE_B, [PLACE_B.lon, PLACE_B.lat]);
    h.win.dispatchEvent("online"); // supersedes pending req1 with req2
    assert.equal(calls, 2);

    req2.resolve({ hours: [{ t: NOW_MS, kt: 11, dir: 90 }] });
    await flushMicrotasks();
    assert.match(h.mount.ulNow.querySelector("[data-rb-wind]").textContent, /^Wind E 11 kt \(NWS fcst\)/);

    req1.reject(new Error("HTTP 500"));
    await flushMicrotasks();
    assert.equal(h.mount.ulNow.querySelectorAll("[data-rb-wind]").length, 1);
    assert.match(h.mount.ulNow.querySelector("[data-rb-wind]").textContent, /^Wind E 11 kt \(NWS fcst\)/);
    assert.equal(countUnavailable(h.mount), 0);
  }

  // Direction 2: older parked success settles AFTER newer reconnect failure
  {
    const req1 = deferred();
    const req2 = deferred();
    let calls = 0;
    const h = createHarness(() => (++calls === 1 ? req1.promise : req2.promise));

    h.win.SalishRecon.open(PLACE_B, [PLACE_B.lon, PLACE_B.lat]);
    h.win.dispatchEvent("online");
    assert.equal(calls, 2);

    req2.reject(new Error("HTTP 500"));
    await flushMicrotasks();
    assert.equal(countUnavailable(h.mount), 1);

    req1.resolve({ hours: [{ t: NOW_MS, kt: 19, dir: 270 }] });
    await flushMicrotasks();
    assert.equal(h.mount.ulNow.querySelectorAll("[data-rb-wind]").length, 1);
    assert.equal(countUnavailable(h.mount), 1);
    assert.equal(h.mount.ulNow.querySelector("[data-rb-wind]").textContent, "Forecast unavailable");
  }
});

test("Confirmed recovery cleanly replaces Forecast unavailable once (even with existing tide line) and repeated failures never duplicate", async () => {
  let attempt = 0;
  const h = createHarness(() => {
    attempt++;
    if (attempt <= 2) return Promise.reject(new Error("HTTP 500"));
    return Promise.resolve({ hours: [{ t: NOW_MS, kt: 9, dir: 315, gust: 14 }] });
  });

  const launchSpec = {
    id: "launch:Point Defiance",
    kind: "launch",
    name: "Point Defiance Boat Launch",
    marineArea: "11",
    meta: "MA 11 · 4 lanes",
    lat: 47.3065,
    lon: -122.5142,
    answer: "Check current launch status before you go",
    nowLines: [{ text: "Tide · Tacoma +4.2 ft · above +1.0 ft limit", tone: "active" }],
    fish: { species: [{ label: "Chinook" }], rigs: ["downrigger-trolling"] },
    recon: { facts: [{ k: "Caution", v: "Strong ebb near tip" }, { k: "Lanes", v: "4 concrete lanes" }] },
    when: { banner: { closed: true, title: "Notice", text: "Ramp repair in progress" } }
  };

  h.win.SalishRecon.open(launchSpec, [launchSpec.lon, launchSpec.lat]);
  await flushMicrotasks();

  const m = h.mount;
  // Warnings and other card facts preserved
  assert.match(m.html, /Ramp repair in progress/);
  assert.match(m.html, /Strong ebb near tip/);
  assert.match(m.html, /4 concrete lanes/);
  assert.match(m.html, /Chinook/);
  // Existing tide line + single Forecast unavailable
  assert.equal(m.ulNow.children.length, 2);
  assert.equal(m.ulNow.children[0].textContent, "Tide · Tacoma +4.2 ft · above +1.0 ft limit");
  assert.equal(m.ulNow.children[1].textContent, "Forecast unavailable");
  assert.equal(countUnavailable(m), 1);

  // Offline reconnect should be ignored
  h.navigator.onLine = false;
  h.win.dispatchEvent("online");
  await flushMicrotasks();
  assert.equal(attempt, 1);

  // First online retry fails -> still exactly one Forecast unavailable (no duplicate)
  h.navigator.onLine = true;
  h.win.dispatchEvent("online");
  await flushMicrotasks();
  assert.equal(attempt, 2);
  assert.equal(m.ulNow.children.length, 2);
  assert.equal(m.ulNow.querySelectorAll("[data-rb-wind]").length, 1);
  assert.equal(countUnavailable(m), 1);

  // Confirmed recovery on salish:online -> replaces Forecast unavailable cleanly in place
  h.win.dispatchEvent("salish:online");
  await flushMicrotasks();
  assert.equal(attempt, 3);
  assert.equal(m.ulNow.children.length, 2, "Preserves tide line + single wind row (<=2 lines)");
  assert.equal(m.ulNow.children[0].textContent, "Tide · Tacoma +4.2 ft · above +1.0 ft limit");
  assert.equal(m.ulNow.querySelectorAll("[data-rb-wind]").length, 1);
  assert.equal(countUnavailable(m), 0, "Forecast unavailable replaced cleanly on recovery");
  assert.match(m.ulNow.children[1].textContent, /^Wind NW 9 kt \(NWS fcst\), gusts 14 kt/);
  assert.equal(m.ulSrc.children.length, 1, "NWS forecast source appended on confirmed recovery");
});

test("Preserves genuine calm 0 kt wind and proper saved/cached labels without false unavailable", async () => {
  // Calm 0 kt wind (with and without dir)
  for (const hr of [
    { t: NOW_MS, kt: 0, dir: 0, gust: null },
    { t: NOW_MS, kt: 0, dir: null, gust: null }
  ]) {
    const h = createHarness(() => Promise.resolve({ hours: [hr] }));
    h.win.SalishRecon.open(PLACE_B, [PLACE_B.lon, PLACE_B.lat]);
    await flushMicrotasks();
    const txt = h.mount.ulNow.querySelector("[data-rb-wind]").textContent;
    assert.equal(countUnavailable(h.mount), 0);
    assert.match(txt, /^Wind (N )?0 kt \(NWS fcst\)/);
  }

  // Degraded / cached forecast with valid asOf timestamp preserves saved label
  const hSaved = createHarness(() =>
    Promise.resolve({
      hours: [{ t: NOW_MS, kt: 8, dir: 225, gust: 12 }],
      degraded: true,
      asOf: "10:15 AM"
    })
  );
  hSaved.win.SalishRecon.open(PLACE_B, [PLACE_B.lon, PLACE_B.lat]);
  await flushMicrotasks();
  const savedTxt = hSaved.mount.ulNow.querySelector("[data-rb-wind]").textContent;
  assert.equal(countUnavailable(hSaved.mount), 0);
  assert.match(savedTxt, /^Wind SW 8 kt \(NWS fcst\), gusts 12 kt · .* \(saved 10:15 AM\)$/);
});
