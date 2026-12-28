// Exercise the real Places provider with overlapping map hits and out-of-order camera events.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'site');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const records = JSON.parse(read('data/places.geojson')).features;
const source = read('discover.js');
const hook = 'window.SalishSearch = {';
assert.ok(source.includes(hook));
const harness = new vm.Script(read('search-match.js') + '\n' + source.replace(hook,
  'lists.places = window.records; window.places = providers.find(p => p.name==="Places"); ' + hook));

function projected(f) {
  const [lon, lat] = f.geometry.coordinates, size = (2 ** 14) * 512;
  return [lon * size / 360, Math.asinh(Math.tan(lat * Math.PI / 180)) * size / (2 * Math.PI)];
}
const pts = records.map(projected);
const pairs = [];
for (const [i, [x, y]] of pts.entries()) {
  for (let j = i + 1; j < pts.length; j++) {
    if (Math.hypot(x - pts[j][0], y - pts[j][1]) <= 20) pairs.push([records[i], records[j]]);
  }
}
function make({instant = false, ready = true} = {}) {
  const frames = new Set(), timers = new Set(), opened = [], events = new Map(), boxes = new Map();
  const finish = () => { for (const f of Array.from(frames)) { frames.delete(f); f(); } };
  const tick = () => { for (const t of Array.from(timers)) { timers.delete(t); t(); } };
  const renderer = { openFeature(f) { opened.push(f); return f.properties.name; } };
  const notice = { count: 0, showPopover() { this.count++; } };
  const map = {
    once(name, fn) { assert.equal(name, 'moveend'); frames.add(fn); },
    off(name, fn) { assert.equal(name, 'moveend'); frames.delete(fn); },
    isMoving() { return !!this.moving; },
    stop() { this.moving = false; finish(); },
    flyTo({center, zoom}) { this.center = center; assert.equal(zoom, 14); this.moving = true; if (instant) this.stop(); },
    project() { return { x: 10, y: 5 }; },
    getLayer() { return true; },
    queryRenderedFeatures() { return records; },
    getCanvas() { return {getBoundingClientRect: () => ({left:0, top:0})}; },
    fire() { this.synthetic = true; }
  };
  const window = {
    records, innerWidth: 390, SalishMap: map, SalishPlaces: ready ? renderer : null,
    addEventListener(type, cb) { if (!events.has(type)) events.set(type, []); events.get(type).push(cb); },
    matchMedia() { return {matches: instant}; }, maplibregl: { MapMouseEvent: class {} }
  };
  const document = {
    readyState: 'loading', addEventListener() {}, querySelectorAll() { return []; },
    querySelector(sel) {
      if (!sel.startsWith('input[data-place=')) return null;
      if (!boxes.has(sel)) boxes.set(sel, {checked:false,dispatchEvent() {}});
      return boxes.get(sel);
    },
    getElementById(id) { return id === 'searchWait' ? notice : null; }
  };
  harness.runInNewContext({window, document, location: {href:''}, console, Event: class {}, MouseEvent: class {},
    maplibregl:window.maplibregl, localStorage:{getItem:()=>null}, requestAnimationFrame(){},
    setTimeout(fn) { timers.add(fn); return fn; }, clearTimeout(fn) { timers.delete(fn); }
  });
  const select = f => {
    const {name, kind} = f.properties;
    const result = window.places.search(name).find(r => r.title === name && r.icon === kind);
    assert.ok(result, name);
    result.action();
    assert.deepEqual(map.center, f.geometry.coordinates);
    assert.equal(boxes.get('input[data-place="' + kind + '"]').checked, true);
  };
  return { select, opened, finish, tick, timers, frames, notice, map,
    ready() { window.SalishPlaces = renderer; },
    emit(type) { for (const fn of events.get(type) || []) fn({}); }
  };
}

for (const instant of [true,false]) {
  test('Every overlapping pair selects its exact record in both directions, instant=' + instant, () => {
    assert.equal(records.length, 530);
    assert.equal(pairs.length, 36);
    assert.equal(new Set(pairs.flat()).size, 68);
    const page = make({instant});
    for (const [a,b] of pairs) for (const [from,to] of [[a,b],[b,a]]) {
      for (const f of [from,to]) {
        page.select(f);
        page.finish(); page.tick();
        assert.equal(page.map.synthetic, undefined, 'No coordinate click for ' + f.properties.name);
        assert.equal(page.opened.length, 1);
        assert.equal(page.opened.pop(), f);
      }
    }
  });
}
test('A superseding search cancels the old flight and any queued callbacks', () => {
  const page = make();
  const [a,b] = pairs[0];
  page.select(a);
  const oldCallbacks = [...page.frames, ...page.timers];
  page.select(b);
  oldCallbacks.forEach(fn => fn());
  assert.equal(page.opened.length, 0);
  page.finish(); page.tick();
  assert.deepEqual(page.opened, [b]);
  assert.equal(page.frames.size + page.timers.size, 0);
});
test('Renderer can arrive late and a missing moveend cannot drop or double-open a card', () => {
  const page = make({ready:false});
  const [f] = pairs[1];
  page.select(f); page.tick(); page.finish();
  assert.equal(page.opened.length, 0);
  page.ready(); page.tick(); page.finish();
  assert.deepEqual(page.opened, [f]);
  assert.equal(page.frames.size + page.timers.size, 0);
});
test('Leaving the page or opening a different card suppresses delayed callbacks', () => {
  for (const event of ['pagehide', 'salish:card']) {
    const page = make();
    page.select(pairs[0][0]); page.emit(event);
    page.tick(); page.finish();
    assert.deepEqual(page.opened, []);
    assert.equal(page.frames.size + page.timers.size, 0);
  }
});
test('A permanently unavailable renderer stops retrying and reports a single failure', () => {
  const page = make({instant:true, ready:false});
  page.select(pairs[0][0]);
  for (let i = 0; i < 30; i++) page.tick();
  assert.equal(page.notice.count, 1);
  assert.equal(page.frames.size + page.timers.size, 0);
  assert.deepEqual(page.opened, []);
});

