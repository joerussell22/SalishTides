import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import trip from "../site/trip-pair.js";

const read = file => readFileSync(new URL("../site/" + file, import.meta.url), "utf8");
const waters = JSON.parse(read("data/waters.json"));
const place = id => trip.resolve({ kind: "water", id }, waters);

function storage() {
  const values = new Map();
  return { values, getItem: k => values.get(k), setItem: (k, v) => values.set(k, v), removeItem: k => values.delete(k) };
}
const selected = { isNow: false, targetMs: Date.parse("2027-01-06T07:25:00Z") };
const dates = trip.timing({ date: "2027-01-03" }, selected, null, selected.targetMs);
const primary = { ...place("ballinger-lake"), ...dates, lesson: "lakes" };
const backup = { ...place("green-river"), ...dates, lesson: "rivers" };

test("Trip date and forecast are separate Pacific selections, including midnight and DST", () => {
  assert.equal(dates.day, "2027-01-03");
  assert.equal(trip.timing({}, selected, null, selected.targetMs).day, "2027-01-05");
  assert.match(trip.when(primary), /Jan 3, 2027.*Jan 5, 2027.*11:25 PM PST/);
  const summer = trip.timing({}, { isNow: false, targetMs: Date.parse("2027-07-02T07:30:00Z") });
  assert.match(trip.when(summer), /Jul 2, 2027.*12:30 AM PDT/);
  assert.equal(trip.timing({month: "jul"}, {isNow: true}, null, Date.now()).day, null);
});

test("Independent primary and backup persist without conditions, coordinates, notes or private pins", () => {
  const db = storage();
  assert.equal(db.values.size, 0);
  trip.update(db, "primary", { ...primary, lat: 43, notes: "secret", wind: 18, rules: "open" });
  trip.update(db, "backup", backup);
  const loaded = trip.load(db);
  assert.equal(loaded.primary.name, "Ballinger Lake");
  assert.equal(loaded.backup.name, "Green / Duwamish River");
  assert.match(loaded.primary.access.address, /Lakeview Drive/);
  assert.equal(loaded.backup.access, undefined);
  assert.doesNotMatch(JSON.stringify(loaded), /secret|lat"|lon"|wind|rules|coordinates/);
  assert.equal(trip.lessonUrl(loaded.backup), "./read.html?from_map=1&spot=water%3Agreen-river&date=2027-01-03&at=1799220300000#ch-rivers");
  assert.equal(trip.chartUrl(loaded.backup), "./map?spot=water%3Agreen-river&date=2027-01-03&at=1799220300000");
  assert.equal(trip.resolve({kind: "water", id: "wp-private"}, waters), null);
  assert.equal(trip.resolve({kind: "water", id: "green-river", private: true}, waters), null);
  assert.equal(trip.resolve({kind: "place", id: "pier:47.123, -122.123"}, {}), null);
  assert.throws(() => trip.update(db, "backup", {...backup, lesson: "//untrusted"}));
  trip.update(db, "primary", null);
  assert.equal(trip.load(db).backup.name, backup.name);
});

test("Only site records from recognized agencies qualify as access sources", () => {
  const inventory = JSON.parse(read("data/places.geojson"));
  const pier = trip.resolve({kind: "place", id: "pier:Alki Beach Pier"}, inventory);
  assert.match(pier.access.source, /^https:\/\/gis\.ecology\.wa\.gov\//);
  assert.equal(pier.access.address, undefined);
  const tampered = {features: [{properties: {kind: "pier", name: "Test", source_url: "https://wdfw.wa.gov.example.org/"}}]};
  assert.equal(trip.resolve({kind: "place", id: "pier:Test"}, tampered).access, undefined);
});

test("My Water shows the saved pair and local chapter links offline without writing on load", () => {
  const db = storage();
  trip.update(db, "primary", primary);
  trip.update(db, "backup", backup);
  function node() {
    return {
      children: [], append(...nodes) { this.children.push(...nodes); }, replaceChildren(){this.children = [];},
      setAttribute(){}, addEventListener(){}
    };
  }
  const controls = { tripPair: node(), tripChoices: node(), tripNotice: node() };
  const document = { getElementById: id => controls[id], createElement: node };
  const window = {document, localStorage: {getItem: db.getItem}, navigator:{onLine:false}, addEventListener(){}};
  runInNewContext(read("trip-pair.js"), { window, URL, URLSearchParams });
  const serialized = JSON.stringify(controls.tripChoices.children);
  assert.match(serialized, /Ballinger Lake/);
  assert.match(serialized, /Green \/ Duwamish River/);
  assert.match(serialized, /Jan 3, 2027.*11:25 PM PST/);
  assert.match(serialized, /read\.html\?from_map=1&spot=water%3Aballinger-lake&date=2027-01-03&at=1799220300000#ch-lakes/);
  assert.match(serialized, /read\.html\?from_map=1&spot=water%3Agreen-river&date=2027-01-03&at=1799220300000#ch-rivers/);
  assert.doesNotMatch(serialized, /Directions|weather|predicted|open now/i);
});
