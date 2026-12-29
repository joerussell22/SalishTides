import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const site = name => readFileSync(new URL("../site/" + name, import.meta.url), "utf8");
function escape(isComposing = false) {
  return {
    key: "Escape", isComposing, defaultPrevented: false, stopped: false,
    preventDefault() { this.defaultPrevented = true; },
    stopPropagation() { this.stopped = true; }
  };
}

test("early search dismisses before the map loads and returns focus", () => {
  let open = true, focused = false, onKey;
  const wait = { hidePopover() { open = false; }, matches(s) { return s === ":popover-open" && open; } };
  const button = { focus() { focused = true; } };
  const document = {
    getElementById(id) { return id === "searchWait" ? wait : id === "searchBtn" ? button : null; },
    addEventListener(name, fn) { if (name === "keydown") onKey = fn; }
  };
  vm.runInNewContext(site("map-start.js"), { window: {}, document });
  onKey(escape(true));
  assert.equal(open, true);
  const key = escape();
  onKey(key);
  assert.ok(key.defaultPrevented && !open && focused);
});

function search() {
  const frames = [], timers = [], sheets = [];
  function element() {
    const classes = new Set(), fields = {};
    return {
      events: {}, attrs: {}, value: "", isConnected: true,
      classList: {
        add: x => classes.add(x), contains: x => classes.has(x), remove: x => classes.delete(x)
      },
      addEventListener(name, listener) { this.events[name] = listener; },
      setAttribute(k, v) { this.attrs[k] = v; },
      querySelector(sel) { return fields[sel] ||= element(); },
      querySelectorAll() { return []; },
      focus() { document.activeElement = this; },
      remove() { this.isConnected = false; }
    };
  }
  const button = element();
  const document = {
    activeElement: button, readyState: "complete", addEventListener() {},
    body: { appendChild(el) { sheets.push(el); } },
    getElementById() { return null; }, createElement: element,
    querySelector(sel) { return sel === "#searchBtn" ? button : null; }
  };
  const window = { addEventListener() {} };
  vm.runInNewContext(site("discover.js"), {
    document, window, fetch: async () => ({ok: false}),
    requestAnimationFrame: fn => frames.push(fn), setTimeout: fn => timers.push(fn),
    setInterval() {}, clearInterval() {}
  });
  return { document, button, frames, timers, sheets, api: window.SalishSearch };
}

test("Escape on the full sheet dismisses only search and restores focus before exit finishes", () => {
  const { document, button, frames, timers, sheets } = search();
  button.events.click();
  frames.shift()();
  const sheet = sheets[0];
  assert.equal(document.activeElement, sheet.querySelector("input"));
  sheet.events.keydown(escape(true));
  assert.equal(button.attrs["aria-expanded"], "true");
  const key = escape();
  sheet.events.keydown(key);
  assert.ok(key.stopped && key.defaultPrevented && sheet.inert);
  assert.equal(document.activeElement, button);
  assert.equal(button.attrs["aria-expanded"], "false");
  assert.equal(sheet.classList.contains("show"), false);
  timers.shift()();
  assert.equal(sheet.isConnected, false);
});

test("a queued show frame cannot resurrect a canceled search or focus its replacement", () => {
  const { api, document, button, sheets, frames, timers } = search();
  api.open();
  api.close();
  api.open();
  frames.shift()();
  assert.equal(sheets[0].classList.contains("show"), false);
  assert.equal(document.activeElement, button);
  frames.shift()();
  timers.shift()();
  assert.equal(document.activeElement, sheets[1].querySelector("input"));
  assert.ok(sheets[1].isConnected && sheets[1].classList.contains("show"));
});
