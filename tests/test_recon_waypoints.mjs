// No network, real clipboard or local storage. Exercise both Recon button variants.
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source = fs.readFileSync(new URL("../site/recon.js", import.meta.url), "utf8");
const other = { id: "test-other", lat: 48, lon: -122, name: "PRIVATE_FIXTURE", notes: "DO_NOT_SHARE" };
const key = "st-waypoints";

function fixture(kind, present) {
  const spec = {kind, id: kind + ":test", name: "Example", lat: 47, lon: -122};
  let raw = JSON.stringify(present ? [other, spec] : [other]);
  let mode = "ok", click, wrote = false;
  const events = [], trace = [], timers = new Set(), outbound = [];
  const denied = name => Object.assign(new Error("DO_NOT_SHARE"), {name});
  const localStorage = {
    getItem(k) {
      trace.push(["read",k]);
      if (mode === "read-denied" || (wrote && mode === "readback-denied")) throw denied("SecurityError");
      return raw;
    },
    setItem(k, v) {
      trace.push(["write",k]);
      if (mode === "quota") throw denied("QuotaExceededError");
      if (mode === "denied") throw denied("SecurityError");
      if (mode === "ignored") return;
      wrote = true;
      raw = v;
    }
  };
  const document = {head:{appendChild(){}}, createElement:()=>({})};
  const window = { dispatchEvent(e) { trace.push(["event",e.type]); events.push(e); } };
  const sandbox = vm.createContext({
    window, document, localStorage,
    navigator: {clipboard:{writeText:v=>outbound.push(v)},share:v=>outbound.push(v)},
    CustomEvent: class { constructor(type,init) { this.type = type; this.detail = init?.detail; } },
    setTimeout(fn) { timers.add(fn); return fn; },
    clearTimeout(fn) { timers.delete(fn); }
  });
  vm.runInContext(source, sandbox, {filename:"site/recon.js"});
  const R = window.SalishRecon;
  function mount() {
    const html = R.render(spec);
    const mark = html.match(/data-rb-wp="1" aria-pressed="(true|false)">([^<]+)<\/button>/);
    assert.ok(mark, "a waypoint button is rendered");
    const node = () => ({attrs:{}, setAttribute(k,v){this.attrs[k]=v;}, getAttribute(k){return this.attrs[k] ?? null;}});
    const host=node(),root=node(),button=node(),status={hidden:true,textContent:""},notice={textContent:""};
    button.textContent = mark[2];
    button.setAttribute("aria-pressed",mark[1]);
    button.on = mark[1] === "true";
    button.classList = {toggle(k,v){assert.equal(k,"on"); button.on=v;}};
    button.closest = s => s === "[data-rb-wp]" ? button : null;
    const nodes = {"[data-rb-wp]":button, "[data-rb-fb]":status, "[data-rb-wp-error]":notice};
    root.querySelector = s => nodes[s] || null;
    root.addEventListener = (type,fn) => { if (type==="click") click=fn; };
    host.querySelector = s => s === "[data-recon-brief]" ? root : null;
    R.wire(host,spec);
    trace.length = 0;
    return {button, status, notice, html};
  }
  return {
    ...mount(), mount, events, trace, outbound,
    set mode(value) { mode=value; wrote=false; },
    get raw() { return raw; }, set raw(value) { raw=value; },
    click() { click({target:this.button}); },
    expire() { for (const fn of timers) fn(); timers.clear(); }
  };
}

for (const kind of ["hole","lake"]) for (const present of [false,true]) {
  const action = present ? "remove" : "save";
  test(kind + " " + action + " preserves the list and button on failed writes, then allows a verified retry", () => {
    for (const mode of ["denied","quota","ignored","read-denied"]) {
      const f=fixture(kind,present);
      assert.match(f.html,/data-rb-wp-error role="alert" aria-atomic="true"><\/div>/);
      assert.doesNotMatch(f.html,/PRIVATE_FIXTURE|DO_NOT_SHARE/);
      const before=f.raw, label=f.button.textContent;
      f.mode=mode;
      f.click();
      f.expire();
      assert.equal(f.raw,before,mode);
      assert.equal(f.button.getAttribute("aria-pressed"),String(present),mode);
      assert.equal(f.button.on,present,mode);
      assert.equal(f.button.textContent,label,mode);
      assert.equal(f.events.length,0,mode);
      assert.equal(f.status.hidden,true);
      assert.doesNotMatch(f.status.textContent,/Waypoint saved|Waypoint removed/);
      assert.match(f.notice.textContent,/storage|Check My Water/i,mode);
      assert.doesNotMatch(f.notice.textContent,/PRIVATE_FIXTURE|DO_NOT_SHARE|Waypoint saved|Waypoint removed/);
      if (mode==="quota") assert.match(f.notice.textContent,/Free up browser storage/);
      if (mode==="read-denied") assert.deepEqual(f.trace,[["read",key]]);
      f.mode="ok";
      f.trace.length=0;
      f.click();
      assert.deepEqual(f.trace,[["read",key],["write",key],["read",key],["event","salish:waypoints"]]);
      assert.equal(f.events.length,1);
      assert.doesNotMatch(JSON.stringify(f.events),/PRIVATE_FIXTURE|DO_NOT_SHARE|lat|lon/);
      assert.equal(f.button.getAttribute("aria-pressed"),String(!present));
      assert.equal(f.button.on,!present);
      assert.equal(f.notice.textContent,"");
      assert.equal(f.status.hidden,false);
      assert.equal(f.status.textContent,present?"Waypoint removed":"Waypoint saved");
      assert.deepEqual(f.outbound,[]);
      const saved=JSON.parse(f.raw);
      assert.equal(saved.length,present?1:2);
      assert.deepEqual(saved[0],other);
      if (!present) assert.equal(saved[1].id,kind+":test");
      assert.equal(f.mount().button.getAttribute("aria-pressed"),String(!present),"persists on reopen");
    }
  });
}
test("a failed readback cannot announce a change and retry never reverses an unconfirmed write", () => {
  for (const present of [true,false]) {
    const f=fixture("hole",present);
    f.mode="readback-denied";
    f.click();
    assert.equal(f.button.on,present);
    assert.match(f.notice.textContent,/confirm/);
    assert.equal(f.events.length,0);
    const beforeRetry=f.raw;
    f.mode="ok";
    f.trace.length=0;
    f.click();
    assert.equal(f.raw,beforeRetry);
    assert.deepEqual(f.trace,[["read",key]]);
    assert.equal(f.button.on,!present);
    assert.equal(f.notice.textContent,"");
    assert.equal(f.status.textContent,"Waypoint list refreshed");
    assert.deepEqual(f.outbound,[]);
  }
});
test("a malformed list is never overwritten and an absent key starts an empty list", () => {
  const f=fixture("lake",false);
  for (const corrupt of ["","[","null","{}"]) {
    f.raw=corrupt;
    f.trace.length=0;
    f.click();
    assert.equal(f.raw,corrupt);
    assert.deepEqual(f.trace,[["read",key]]);
    assert.equal(f.events.length,0);
    assert.match(f.notice.textContent,/read My Water/);
  }
  f.raw=null;
  f.click();
  assert.equal(JSON.parse(f.raw).length,1);
  assert.equal(f.events.length,1);
  assert.equal(f.status.textContent,"Waypoint saved");
  f.mode="quota";
  f.click();
  assert.equal(f.events.length,1);
  assert.equal(f.status.hidden,true,"a previous success is cleared");
  assert.match(f.notice.textContent,/remove/);
  f.expire();
  assert.match(f.notice.textContent,/remove/);
});
