// AO-038.13 Step 2D W4: mobile a11y, dialog focus-trap, Escape focus-return,
// short-phone display clearance (320px wind, 375px Creel/Stocking dock), and WCAG 1.4.11 token contrast.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, "site", p), "utf8");

function makeClassList(initial = []) {
  const set = new Set(initial);
  return {
    add: (...c) => c.forEach((x) => set.add(x)),
    remove: (...c) => c.forEach((x) => set.delete(x)),
    contains: (x) => set.has(x),
    toggle: (x, force) => (force === undefined ? (set.has(x) ? (set.delete(x), false) : (set.add(x), true)) : (force ? (set.add(x), true) : (set.delete(x), false)))
  };
}

function createHarness() {
  const docListeners = { capture: new Map(), bubble: new Map() };
  const winListeners = { capture: new Map(), bubble: new Map() };
  const add = (bucket, type, fn, opts) => {
    const phase = (opts === true || (opts && opts.capture)) ? "capture" : "bubble";
    if (!bucket[phase].has(type)) bucket[phase].set(type, []);
    bucket[phase].get(type).push(fn);
  };
  const allEls = [];

  class El {
    constructor(tag, { id = "", classes = [], attrs = {}, hidden = false, zIndex = "auto", parent = null } = {}) {
      this.tagName = tag.toUpperCase();
      this.nodeType = 1;
      this.id = id;
      this.classList = makeClassList(classes);
      this._attrs = new Map(Object.entries(attrs));
      this.hidden = hidden;
      this._zIndex = String(zIndex);
      this.children = [];
      this.parentElement = null;
      this.isConnected = true;
      allEls.push(this);
      if (parent) parent.appendChild(this);
    }
    appendChild(child) {
      child.parentElement = this;
      child.isConnected = this.isConnected;
      this.children.push(child);
      return child;
    }
    remove() {
      this.isConnected = false;
      if (this.parentElement) {
        this.parentElement.children = this.parentElement.children.filter((c) => c !== this);
        this.parentElement = null;
      }
    }
    getAttribute(k) { return this._attrs.has(k) ? this._attrs.get(k) : null; }
    setAttribute(k, v) { this._attrs.set(k, String(v)); }
    hasAttribute(k) { return this._attrs.has(k); }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    matches(sel) {
      return sel.split(",").some((part) => {
        const s = part.trim();
        if (!s) return false;
        if (s === 'dialog[open]') return this.tagName === "DIALOG" && !!this.open;
        if (s === '[role="dialog"]') return this.getAttribute("role") === "dialog";
        if (s === '[aria-modal="true"]') return this.getAttribute("aria-modal") === "true";
        if (s === ".modal") return this.classList.contains("modal");
        if (s === ".sheet-dialog") return this.classList.contains("sheet-dialog");
        if (s === "[hidden]") return this.hidden;
        if (s === '[aria-hidden="true"]') return this.getAttribute("aria-hidden") === "true";
        if (s === "[inert]") return this.hasAttribute("inert");
        if (s === "details:not([open])") return this.tagName === "DETAILS" && !this.hasAttribute("open");
        if (s === "a[href]") return this.tagName === "A" && this.hasAttribute("href");
        if (s === "area[href]") return this.tagName === "AREA" && this.hasAttribute("href");
        if (s === "button:not([disabled])") return this.tagName === "BUTTON" && !this.hasAttribute("disabled");
        if (s === 'input:not([disabled]):not([type="hidden"])') return this.tagName === "INPUT" && !this.hasAttribute("disabled") && this.getAttribute("type") !== "hidden";
        if (s === "select:not([disabled])") return this.tagName === "SELECT" && !this.hasAttribute("disabled");
        if (s === "textarea:not([disabled])") return this.tagName === "TEXTAREA" && !this.hasAttribute("disabled");
        if (s === "summary") return this.tagName === "SUMMARY";
        if (s === "iframe") return this.tagName === "IFRAME";
        if (s === '[tabindex]:not([tabindex="-1"])') return this.hasAttribute("tabindex") && this.getAttribute("tabindex") !== "-1";
        if (s === '[contenteditable="true"]') return this.getAttribute("contenteditable") === "true";
        if (s === ".stm-help") return this.classList.contains("stm-help");
        if (s === ".stnav a[href]") return this.tagName === "A" && this.hasAttribute("href") && !!this.closest(".stnav");
        if (s === ".stnav button") return this.tagName === "BUTTON" && !!this.closest(".stnav");
        if (s === ".stnav") return this.classList.contains("stnav");
        if (s === "button") return this.tagName === "BUTTON";
        if (s === "input") return this.tagName === "INPUT";
        if (s === "select") return this.tagName === "SELECT";
        if (s === "textarea") return this.tagName === "TEXTAREA";
        if (s === "[tabindex]") return this.hasAttribute("tabindex");
        return false;
      });
    }
    closest(sel) {
      let cur = this;
      while (cur) {
        if (cur.matches(sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => {
        for (const ch of node.children) {
          if (ch.matches(sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
    focus() {
      document.activeElement = this;
      dispatchFocusIn(this);
    }
  }

  const documentElement = new El("html");
  const body = new El("body", { parent: documentElement });
  const document = {
    documentElement,
    body,
    activeElement: body,
    getElementById: (id) => allEls.find((e) => e.isConnected && e.id === id) || null,
    querySelector: (sel) => documentElement.querySelectorAll(sel)[0] || null,
    querySelectorAll: (sel) => documentElement.querySelectorAll(sel),
    addEventListener: (type, fn, opts) => add(docListeners, type, fn, opts)
  };
  const window = {
    addEventListener: (type, fn, opts) => add(winListeners, type, fn, opts),
    getComputedStyle: (el) => ({ display: el.hidden ? "none" : "block", visibility: "visible", zIndex: el._zIndex })
  };

  function dispatchFocusIn(target) {
    const ev = { type: "focusin", target };
    for (const fn of (docListeners.bubble.get("focusin") || [])) fn(ev);
  }
  function dispatchKey(key, { shiftKey = false } = {}) {
    const ev = {
      key,
      shiftKey,
      defaultPrevented: false,
      preventDefault() { this.defaultPrevented = true; },
      stopPropagation() {}
    };
    for (const fn of (winListeners.capture.get("keydown") || [])) fn(ev);
    for (const fn of (docListeners.capture.get("keydown") || [])) fn(ev);
    for (const fn of (docListeners.bubble.get("keydown") || [])) fn(ev);
    for (const fn of (winListeners.bubble.get("keydown") || [])) fn(ev);
    return ev;
  }

  const navSrc = read("nav.js");
  const start = navSrc.indexOf("// AO-038.13 universal modal dialog focus-trap");
  const end = navSrc.indexOf("// Shared trip context.");
  assert.ok(start > 0 && end > start, "nav.js contains the universal modal dialog focus-trap block");
  vm.runInNewContext(navSrc.slice(start, end), { window, document, WeakMap, parseInt, isNaN });

  return { El, body, document, window, dispatchKey };
}

test("universal dialog focus-trap keeps Tab and Shift+Tab inside Stocking, Creel, Search, Welcome, and Waters dialogs", () => {
  const { El, body, document, window, dispatchKey } = createHarness();
  const searchBtn = new El("button", { id: "searchBtn", parent: body });
  searchBtn.focus();

  const cases = [
    { name: "Stocking", wrap: () => new El("section", { classes: ["st-list", "open"], attrs: { role: "dialog", "aria-modal": "true" }, zIndex: 7, parent: body }) },
    { name: "Creel", wrap: () => new El("section", { classes: ["cr-list", "open"], attrs: { role: "dialog", "aria-modal": "true" }, zIndex: 7, parent: body }) },
    { name: "Search", wrap: () => new El("div", { classes: ["ds", "show"], attrs: { role: "dialog", "aria-modal": "true" }, zIndex: 40, parent: body }) },
    {
      name: "Welcome",
      wrap: () => {
        const dw = new El("div", { classes: ["dw", "show"], zIndex: 35, parent: body });
        return new El("div", { classes: ["dw-in"], attrs: { role: "dialog", "aria-modal": "true" }, parent: dw });
      }
    },
    { name: "Waters", wrap: () => new El("section", { id: "waters", classes: ["rc", "wl", "open"], attrs: { role: "dialog", "aria-modal": "true" }, zIndex: 20, parent: body }) }
  ];

  for (const c of cases) {
    const dlg = c.wrap();
    const first = new El("button", { parent: dlg });
    const mid = new El("input", { parent: dlg });
    const last = new El("a", { attrs: { href: "https://wdfw.wa.gov/" }, parent: dlg });
    assert.equal(window.SalishDialogA11y.getTopDialog(), dlg, `${c.name} detected as active dialog`);

    first.focus();
    const shiftTab = dispatchKey("Tab", { shiftKey: true });
    assert.equal(shiftTab.defaultPrevented, true, `${c.name} traps Shift+Tab on first focusable`);
    assert.equal(document.activeElement, last, `${c.name} wraps Shift+Tab to last focusable`);

    const tab = dispatchKey("Tab");
    assert.equal(tab.defaultPrevented, true, `${c.name} traps Tab on last focusable`);
    assert.equal(document.activeElement, first, `${c.name} wraps Tab to first focusable`);

    mid.focus();
    const midTab = dispatchKey("Tab");
    assert.equal(midTab.defaultPrevented, false, `${c.name} lets Tab move normally from middle element`);

    // Escaping via focusin is pulled back into the open modal dialog
    searchBtn.focus();
    assert.equal(document.activeElement, first, `${c.name} pulls escaped focusin back inside modal`);

    // Clean up dialog (simulate close)
    if (dlg.parentElement && dlg.parentElement.classList.contains("dw")) dlg.parentElement.remove();
    else dlg.remove();
    searchBtn.focus();
  }
});

test("Escape from #wxPanel restores focus to #wxStrip instead of document.body, and Welcome Escape falls back when trigger is removed", () => {
  const { El, body, document, dispatchKey } = createHarness();
  const searchBtn = new El("button", { id: "searchBtn", parent: body });
  const wxStrip = new El("button", { id: "wxStrip", parent: body });
  const wxPanel = new El("section", { id: "wxPanel", hidden: false, parent: body });
  const wxClose = new El("button", { parent: wxPanel });

  // Simulate weather.js document bubble Escape handler closing #wxPanel without restoring focus
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !wxPanel.hidden) {
      wxPanel.hidden = true;
      document.activeElement = body;
    }
  });

  wxClose.focus();
  dispatchKey("Escape");
  assert.equal(wxPanel.hidden, true, "#wxPanel closed on Escape");
  assert.equal(document.activeElement, wxStrip, "Escape from #wxPanel restores focus to #wxStrip");

  // Welcome dialog opened from #welcomePill, which is removed on close
  const welcomePill = new El("button", { id: "welcomePill", parent: body });
  welcomePill.focus();
  const dw = new El("div", { classes: ["dw", "show"], zIndex: 35, parent: body });
  const dwIn = new El("div", { classes: ["dw-in"], attrs: { role: "dialog", "aria-modal": "true" }, parent: dw });
  const dwClose = new El("button", { parent: dwIn });
  dwClose.focus();

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && dw.classList.contains("show")) {
      dw.classList.remove("show");
      welcomePill.remove();
      document.activeElement = body;
    }
  });

  dispatchKey("Escape");
  assert.equal(document.activeElement, searchBtn, "Welcome Escape restores focus to visible fallback #searchBtn when #welcomePill is removed");
});

test("short-phone CSS: 320px wind-label clearance and 375px Creel/Stocking mobile dock clearance", () => {
  const modes = read("map-modes.css");
  const polish = read("polish.css");

  // 320px wind label clearance in #stModes .wxstrip
  assert.match(modes, /@media \(max-width:360px\)\{\s*\.stm-views \.stm-pill\[aria-checked\]\{padding:0 3px\}\s*\.stm-sel\{[^}]*max-width:94px/, "360px narrows .stm-sel to give wind label >= 9px more room");
  assert.match(modes, /html body #stModes \.wxstrip:has\(\.wx-warn-off\):has\(\.wx-obs,\.wx-w\)\{flex-direction:column;justify-content:center;gap:0\}/, "stacks offline status and wind into two 12px rows inside 44px pill");
  assert.match(modes, /html body #stModes \.wxstrip:has\(\.wx-warn-ok\):has\(\.wx-obs,\.wx-w\)\{flex-direction:column;justify-content:center;gap:0\}/, "stacks advisory/ok status and wind into two 12px rows inside 44px pill");

  // Standalone .wxstrip <= 380px rule appears AFTER <= 599px rule in polish.css
  const i599 = polish.lastIndexOf("@media (max-width:599px)");
  const i380 = polish.lastIndexOf("@media (max-width:380px)");
  assert.ok(i599 > 0 && i380 > i599, "polish.css @media (max-width:380px) overrides @media (max-width:599px) for standalone .wxstrip");

  // 375px Creel & Stocking .zdock clearance (portrait 53px + landscape 49px)
  assert.match(polish, /html body \.cr-list,html body \.st-list\{bottom:calc\(53px \+ var\(--safe-b,env\(safe-area-inset-bottom,0px\)\)\)/, "Creel and Stocking sit cleanly above 53px mobile dock");
  assert.match(polish, /html body \.cr-list,html body \.st-list\{bottom:calc\(49px \+ var\(--safe-b,env\(safe-area-inset-bottom,0px\)\)\)/, "Creel and Stocking sit cleanly above 49px landscape mobile dock");
  assert.match(polish, /scroll-padding-bottom:24px/, "Creel and Stocking reserve scroll-padding-bottom for footer links");

  // Centered 2160px ultrawide HUD safe-zone preserved
  assert.match(modes, /@media \(min-width:2161px\)\{[\s\S]*max-width:2160px/, "map-modes.css preserves 2160px centered HUD safe-zone");
  assert.match(polish, /@media \(min-width:2161px\)\{[\s\S]*--safe-l:calc\(\(100vw - 2160px\) \/ 2\)/, "polish.css preserves 2160px centered HUD safe-zone");
});

test("locked contour and closure tokens meet WCAG 1.4.11 (>= 3:1) in Dark and Light themes", () => {
  const tokens = read("tokens.css");
  const polish = read("polish.css");

  const lum = (hex) => {
    const n = parseInt(hex.slice(1), 16);
    const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
  };
  const ratio = (a, b) => {
    const l1 = lum(a), l2 = lum(b);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  };

  assert.match(tokens, /--m-water:\s*#0D2833;/, "Dark Cover water token locked");
  assert.match(tokens, /--m-water:\s*#91B8BF;/, "Light Paper water token locked");
  assert.match(tokens, /--st-closure-edge:\s*#F08A6C;\s*--st-closure-case:\s*#0A1A17;/, "Dark Cover closure tokens locked");
  assert.match(tokens, /--st-closure-edge:\s*#881337;\s*--st-closure-case:\s*#FFFBEB;/, "Light Paper closure tokens locked");
  assert.match(polish, /html body \.ly-depth\{height:1px;background:#97BFCA;box-shadow:0 0 0 2px #0D2833\}/, "Dark contour #97BFCA locked");
  assert.match(polish, /html\[data-theme="light"\] body \.ly-depth\{background:#102F31;box-shadow:0 0 0 2px #91B8BF\}/, "Light contour #102F31 locked");

  assert.ok(ratio("#97BFCA", "#0D2833") >= 3, "Dark contour #97BFCA on Cover water #0D2833 >= 3:1");
  assert.ok(ratio("#F08A6C", "#0A1A17") >= 3, "Dark coral closure #F08A6C on Cover case #0A1A17 >= 3:1");
  assert.ok(ratio("#102F31", "#91B8BF") >= 3, "Light contour #102F31 on #91B8BF >= 3:1");
  assert.ok(ratio("#FDA4AF", "#070D14") >= 3, "Dark closure #FDA4AF on #070D14 >= 3:1");
  assert.ok(ratio("#881337", "#FFFBEB") >= 3, "Light closure #881337 on #FFFBEB >= 3:1");
});
