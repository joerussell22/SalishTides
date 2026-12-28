// Offline estimates, never a claim that a route is open or a beach accessible.
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";

const read = name => readFileSync(new URL("../site/" + name, import.meta.url), "utf8");
const source = read("drive-screen.js");
const scope = {window:{}};
vm.runInNewContext(read("towns.js"),scope);
vm.runInNewContext(source,scope);
const {estimate} = scope.window.SalishDrive;
const point = (lat,lon) => ({lat,lon});
const towns = new Map(scope.window.SalishTowns.map(([name,lat,lon]) => [name,point(lat,lon)]));
const trip = (from,to) => estimate(towns.get(from),towns.get(to));
const places = JSON.parse(read("data/places.geojson")).features.map(f => ({
  ...point(f.geometry.coordinates[1],f.geometry.coordinates[0]),name:f.properties.name
}));
const waters = JSON.parse(read("data/waters.json")).waters;
const water = name => waters.find(w => w.name === name);
const place = name => places.find(p => p.name === name);
const sea = point(47.45,-122.31), sequim = point(48.079,-123.103), chelan = water("Lake Chelan");

test("SeaTac screens real places and waters at 30, 90 and 180 minutes", () => {
  for (const records of [places,waters]) {
    const times = records.map(p => estimate(sea,p)?.minutes);
    const counts = [30,90,180].map(max => times.filter(t => t <= max).length);
    assert.ok(counts[0] > 0 && counts[1] > counts[0] && counts[2] > counts[1], counts.join(","));
  }
  assert.ok(estimate(sea,place("Des Moines Marina Pier")).minutes <= 30);
  assert.ok(estimate(sea,water("Lake Washington")).minutes <= 30);
  assert.ok(estimate(sequim,water("Dungeness River")).minutes <= 30);
});

test("Olympic Peninsula and Kitsap trips pay for their road crossings", () => {
  const trip = estimate(sea,sequim);
  assert.ok(trip.minutes > 90 && trip.minutes <= 180);
  assert.match(trip.via,/Tacoma Narrows/);
  assert.match(trip.via,/Hood Canal Bridge/);
  const bremerton = estimate(sea,place("Bremerton Marina Public Dock"));
  assert.match(bremerton.via,/Tacoma Narrows/);
  assert.ok(bremerton.minutes > 30 && bremerton.minutes <= 90);
  const kingston = estimate(point(47.811,-122.37),place("Kingston Marina"));
  assert.match(kingston.via,/Tacoma Narrows/);
  assert.ok(kingston.minutes > 90);
  const bainbridge = estimate(point(47.606,-122.333),place("Fay Bainbridge Park"));
  assert.match(bainbridge.via,/Agate Pass/);
  assert.match(bainbridge.via,/Tacoma Narrows/);
});

test("no ferry shortcuts to Whidbey or the San Juans", () => {
  const whidbey = estimate(point(47.943,-122.30),place("South Whidbey State Park"));
  assert.match(whidbey.via,/Deception Pass/);
  assert.ok(whidbey.minutes > 90);
  for (const island of [point(48.535,-123.017),point(48.696,-122.907),
    place("Vashon Highway Access Point"),place("Maury Island Marine Park"),place("Anderson Island Ferry Dock")]) {
    assert.ok(island);
    assert.equal(estimate(sea,island),null);
    assert.equal(estimate(island,sea),null);
  }
});

test("Lake Chelan uses a named area proxy and the I-90 crossing, never a generic lake road", () => {
  const route = estimate(sea,chelan);
  assert.ok(route.minutes > 180);
  assert.match(route.via,/Snoqualmie.*Blewett/);
  assert.match(route.via,/Chelan area only/);
  assert.ok(estimate(chelan,point(47.842,-120.017)).minutes <= 30);
  assert.ok(estimate(chelan,water("Lake Wenatchee")).minutes <= 180);
  assert.ok(estimate(chelan,water("Banks Lake")).minutes <= 180);
  assert.equal(estimate(sea,point(48.31,-120.66)),null); // upper lake near Stehekin
});

test("private inputs stay on device and unsupported locations stay unknown", () => {
  assert.doesNotMatch(source,/\b(?:navigator|geolocation|localStorage|sessionStorage|fetch|XMLHttpRequest|sendBeacon)\b/);
  for (const bad of [null,{},point("47.45",-122.31),point(47.44,NaN),point(Infinity,1),point(49.28,-123.12)]) {
    assert.equal(estimate(bad,sea),null);
    assert.equal(estimate(sea,bad),null);
  }
  for (const p of [...places,...waters]) {
    const a = estimate(sea,p), b = estimate(p,sea);
    assert.equal(a?.minutes,b?.minutes);
    if (a) {
      assert.ok(a.minutes > 0 && a.minutes % 5 === 0 && a.via.length > 0);
      assert.deepEqual(Object.keys(a).sort(),["minutes","via"]);
    }
  }
});

test("the current town catalog is connected except two ferry origins and a border crossing", () => {
  const unsupported = ["Friday Harbor","Point Roberts","Vashon"];
  assert.equal(towns.size,95);
  assert.deepEqual([...towns.keys()].filter(name => !trip(name,"SeaTac")).sort(),unsupported);
  for (const a of towns.keys()) {
    for (const b of towns.keys()) {
      const route = trip(a,b);
      if (unsupported.includes(a) || unsupported.includes(b)) {
        assert.equal(route,null);
      } else {
        assert.ok(route && route.minutes >= 5 && route.minutes % 5 === 0 && route.via, a+" to "+b);
        assert.equal(route.minutes,trip(b,a).minutes);
      }
    }
  }
  assert.match(trip("Bremerton","Bremerton").via,/Bremerton local roads/);
  assert.match(trip("Mukilteo","Langley").via,/Deception Pass/);
});

test("inland trips use highways, crossings, and a labeled Banks Lake proxy", () => {
  const banks = estimate(towns.get("Spokane"),water("Banks Lake"));
  assert.ok(banks.minutes > 90 && banks.minutes <= 180);
  assert.match(banks.via,/US 2 .*SR 174.*SR 155.*Electric City area only/);
  assert.match(trip("Spokane","SeaTac").via,/Snoqualmie Pass/);
  assert.match(trip("Spokane","Clarkston").via,/Lewiston, ID/);
  assert.match(trip("Spokane","Moses Lake").via,/I-90/);
  assert.match(trip("Pasco","Kennewick").via,/Blue Bridge/);
  assert.match(trip("Chehalis","Yakima").via,/White Pass/);
  assert.match(trip("Omak","Winthrop").via,/Loup Loup Pass/);
  assert.match(trip("Monroe","Leavenworth").via,/Stevens Pass/);
  assert.ok(trip("Spokane","Pullman").minutes <= 90);
  assert.ok(trip("Spokane","Cheney").minutes <= 30);
});

test("opposite shores of Grays Harbor require a drive through Aberdeen", () => {
  const tripWest = trip("Westport","Ocean Shores");
  assert.match(tripWest.via,/SR 105.*US 101.*SR 109.*SR 115/);
  assert.ok(tripWest.minutes >= 65);
  assert.match(trip("Port Angeles","Neah Bay").via,/SR 112/);
  assert.match(trip("Hoquiam","Forks").via,/US 101/);
  assert.match(trip("Longview","Long Beach").via,/SR 4.*US 101.*SR 103/);
  for (const [hub,river] of [["Forks","Sol Duc River"],["Forks","Bogachiel River"],
    ["Forks","Calawah River"],["Aberdeen","Chehalis River (with Satsop and Wynoochee)"],
    ["Kelso","Cowlitz River"],["Monroe","Snoqualmie River"],["Monroe","Skykomish River"],
    ["Hoodsport","Hoodsport Hatchery (Finch Creek)"]]) {
    assert.ok(estimate(towns.get(hub),water(river)).via.includes(hub+" area only"),river);
  }
});

test("new hubs match exact coordinates only and older offline pages still work", () => {
  for (const name of ["Westport","Ocean Shores","Spokane","Forks","Neah Bay"]) {
    const {lat,lon} = towns.get(name);
    assert.equal(estimate({name,lat:lat + 0.0001,lon},sea),null);
  }
  const legacy = {window:{}};
  vm.runInNewContext(source,legacy);
  assert.match(legacy.window.SalishDrive.estimate(sea,sequim).via,/Hood Canal Bridge/);
  assert.equal(legacy.window.SalishDrive.estimate(sea,towns.get("Spokane")),null);
  assert.equal(legacy.window.SalishDrive.estimate(sea,water("Cowlitz River")),null);
});
