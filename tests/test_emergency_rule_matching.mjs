import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");

function loadEmergency(extraWindow = {}) {
  const window = { ...extraWindow };
  const code = readFileSync(resolve(ROOT, "site/emergency.js"), "utf8");
  vm.runInNewContext(code, { window, globalThis: window, URL, Intl, Date, Promise, console });
  return { window, api: window.SalishEmergency };
}

function loadReconWithEmergency(extraWindow = {}, extraGlobals = {}) {
  const window = { ...extraWindow };
  const document = extraGlobals.document || { createElement: () => ({}), head: { appendChild() {} } };
  const emergCode = readFileSync(resolve(ROOT, "site/emergency.js"), "utf8");
  const reconCode = readFileSync(resolve(ROOT, "site/recon.js"), "utf8");
  const ctx = { window, globalThis: window, document, URL, Intl, Date, Promise, console, setTimeout, clearTimeout, ...extraGlobals };
  vm.runInNewContext(emergCode, ctx);
  vm.runInNewContext(reconCode, ctx);
  return { window, emerg: window.SalishEmergency, recon: window.SalishRecon };
}

function parseRssViaPython(itemsXml, nowIso = "2026-12-28T18:00:00Z") {
  const py = `
import datetime as dt, json, sys
from pathlib import Path
sys.path.insert(0, str(Path(sys.argv[1]) / "scripts"))
import fetch_emergency_rules as fer
units = json.loads((Path(sys.argv[1]) / "site/data/units.json").read_text(encoding="utf-8"))["units"]
waters = [u["id"] for u in units if u["id"].startswith("water:") and "/" not in u["id"]]
now = dt.datetime.fromisoformat(sys.argv[2].replace("Z", "+00:00"))
raw = ("<rss version='2.0'><channel><title>WDFW</title>" + sys.argv[3] + "</channel></rss>").encode("utf-8")
rows = fer.parse(raw, now, waters)
out = {
    "generated_utc": fer.zulu(now),
    "fetched_ok_at": fer.zulu(now),
    "feed_url": fer.RSS,
    "source_url": fer.SOURCE,
    "coverage": "advisory_only",
    "status": "ok",
    "notices": rows,
    "snapshot_hash": fer.fingerprint(rows),
}
print(json.dumps(out))
`;
  const stdout = execFileSync("python", ["-B", "-c", py, ROOT, nowIso, itemsXml], { encoding: "utf8" });
  return JSON.parse(stdout);
}

function rssItem({ slug, title, body, pubDate = "Mon, 28 Dec 2026 08:00:00 -0800" }) {
  return `<item><guid>${slug}</guid><title>${title}</title>` +
    `<link>https://wdfw.wa.gov/fishing/regulations/emergency-rules/${slug}</link>` +
    `<pubDate>${pubDate}</pubDate><description><![CDATA[${body}]]></description></item>`;
}

const STAMP = "2026-12-28T18:00:00Z";
const NOW = Date.parse(STAMP);
const HASH = "sha256:" + "a".repeat(64);

function makeFeed(notices, overrides = {}) {
  return {
    status: "ok",
    coverage: "advisory_only",
    feed_url: "https://wdfw.wa.gov/fishing/regulations/emergency-rules/rss",
    fetched_ok_at: STAMP,
    snapshot_hash: HASH,
    notices,
    ...overrides
  };
}

function makeNotice(overrides = {}) {
  return {
    guid: "notice-1",
    title: "Emergency rule update",
    link: "https://wdfw.wa.gov/fishing/regulations/emergency-rules/notice-1",
    pub_date: STAMP,
    hash: "sha256:" + "b".repeat(64),
    effective_start: "2026-12-01",
    effective_end: "2026-12-31",
    scope: {
      unit_ids: ["ma:10"],
      water_ids: [],
      reach_ids: [],
      sub_area_ids: [],
      marine_area_codes: ["10"],
      wsr_numbers: [],
      scope_level: "marine_area",
      unresolved: false
    },
    flags: { units: ["ma:10"], species: ["chinook"] },
    ...overrides
  };
}

test("1. Strict MA 8 != 8-1 != 8-2, explicit ranges only, MA 8-3 rejected, and ma:8-2/tulalip-terminal != entire ma:8-2", () => {
  const { api } = loadEmergency();

  // Bare MA 8 NEVER silently expands to 8-1/8-2; MA 8-3 never maps to 3 or 8-1/8-2
  assert.deepEqual(Array.from(api.extractMarineAreasFromText("Marine Area 8 closed").marine_area_codes), ["8"]);
  assert.deepEqual(Array.from(api.extractMarineAreasFromText("Marine Area 8-1 closed").marine_area_codes), ["8-1"]);
  assert.deepEqual(Array.from(api.extractMarineAreasFromText("Marine Area 8-2 closed").marine_area_codes), ["8-2"]);
  assert.deepEqual(Array.from(api.extractMarineAreasFromText("MA 8-3 closed").marine_area_codes), []);
  assert.deepEqual(Array.from(api.extractMarineAreasFromText("MA 8-3 closed").unit_ids), []);
  assert.deepEqual(Array.from(api.extractMarineAreasFromText("Marine Areas 8-1 through 10 closed").unit_ids), ["ma:10", "ma:8-1", "ma:8-2", "ma:9"]);
  assert.deepEqual(Array.from(api.extractMarineAreasFromText("Marine Areas 8-2 to 10 closed").unit_ids), ["ma:10", "ma:8-2", "ma:9"]);
  assert.deepEqual(Array.from(api.extractMarineAreasFromText("Marine Areas 8-1\u201310 closed").unit_ids), ["ma:10", "ma:8-1", "ma:8-2", "ma:9"]);
  assert.deepEqual(Array.from(api.extractMarineAreasFromText("Marine Areas 2-1 through 4 closed").unit_ids), ["ma:2-1", "ma:2-2", "ma:3", "ma:4"]);
  assert.deepEqual(Array.from(api.extractMarineAreasFromText("Marine Area 0 and Marine Area 14").unit_ids), []);

  // End-to-end Python RSS -> JS matching (explicit WDFW Location: & Species affected: fields)
  const feed = parseRssViaPython(
    rssItem({ slug: "ma-8-bare", title: "Marine Area 8 chinook rule", body: "Effective date: Dec. 12 through Dec. 31, 2026.\nSpecies affected: Chinook salmon.\nLocation: Marine Area 8." }) +
    rssItem({ slug: "ma-8-1-only", title: "Marine Area 8-1 salmon rule", body: "Effective date: 2026-12-01 through 2026-12-31.\nSpecies affected: Salmon.\nLocation: Marine Area 8-1." }) +
    rssItem({ slug: "ma-8-3-bad", title: "MA 8-3 invalid code", body: "Species affected: Salmon.\nLocation: MA 8-3 test." }) +
    rssItem({ slug: "tulalip-only", title: "Tulalip Terminal Area (MA 8-2) closure", body: "Effective date: 2026-12-01 through 2026-12-31.\nSpecies affected: Salmon.\nLocation: Tulalip Terminal Area in Marine Area 8-2." })
  );
  const byGuid = Object.fromEntries(feed.notices.map(n => [n.guid, n]));

  // MA 8 != 8-1 != 8-2
  assert.deepEqual(byGuid["ma-8-bare"].scope.marine_area_codes, ["8"]);
  assert.equal(api.noticeMatchesTarget(byGuid["ma-8-bare"], { marine_area_code: "8" }), true);
  assert.equal(api.noticeMatchesTarget(byGuid["ma-8-bare"], { marine_area_code: "8-1" }), false);
  assert.equal(api.noticeMatchesTarget(byGuid["ma-8-bare"], { marine_area_code: "8-2" }), false);
  assert.equal(api.noticeMatchesTarget(byGuid["ma-8-1-only"], { marine_area_code: "8" }), false);
  assert.equal(api.noticeMatchesTarget(byGuid["ma-8-1-only"], { marine_area_code: "8-1" }), true);
  assert.equal(api.noticeMatchesTarget(byGuid["ma-8-1-only"], { marine_area_code: "8-2" }), false);

  // MA 8-3 maps to nothing (unmapped -> fails closed)
  assert.deepEqual(byGuid["ma-8-3-bad"].scope.marine_area_codes, []);
  assert.deepEqual(byGuid["ma-8-3-bad"].scope.unit_ids, []);

  // ma:8-2/tulalip-terminal is NOT entire ma:8-2
  assert.deepEqual(byGuid["tulalip-only"].scope.sub_area_ids, ["ma:8-2/tulalip-terminal"]);
  assert.deepEqual(byGuid["tulalip-only"].scope.marine_area_codes, []);
  assert.equal(api.noticeMatchesTarget(byGuid["tulalip-only"], { unit_id: "ma:8-2/tulalip-terminal" }), true);
  assert.equal(api.noticeMatchesTarget(byGuid["tulalip-only"], { unit_id: "ma:8-2" }), false);
  assert.equal(api.noticeMatchesTarget(byGuid["tulalip-only"], { marine_area_code: "8-2" }), false);
});

test("2. Green River vs Green Lake, Carbon River != Puyallup, and exact pier:edmonds preserved with marineArea 9", () => {
  const { api } = loadEmergency();
  const feed = parseRssViaPython(
    rssItem({ slug: "green-river-rule", title: "Green River steelhead closure", body: "Effective date: 2026-12-01 through 2026-12-31.\nSpecies affected: Steelhead.\nLocation: Green River." }) +
    rssItem({ slug: "green-lake-rule", title: "Green Lake trout rule", body: "Effective date: 2026-12-01 through 2026-12-31.\nSpecies affected: Trout.\nLocation: Green Lake." }) +
    rssItem({ slug: "carbon-river-rule", title: "Carbon River closure", body: "Effective date: 2026-12-01 through 2026-12-31.\nSpecies affected: Salmon.\nLocation: Carbon River." }) +
    rssItem({ slug: "edmonds-pier-rule", title: "Edmonds Fishing Pier closure", body: "Effective date: 2026-12-01 through 2026-12-31.\nSpecies affected: Salmon.\nLocation: Edmonds Fishing Pier." })
  );
  const byGuid = Object.fromEntries(feed.notices.map(n => [n.guid, n]));

  // Green River != Green Lake
  assert.equal(api.noticeMatchesTarget(byGuid["green-river-rule"], { water_id: "green-river" }), true);
  assert.equal(api.noticeMatchesTarget(byGuid["green-river-rule"], { water_id: "green-lake" }), false);
  assert.equal(api.noticeMatchesTarget(byGuid["green-lake-rule"], { water_id: "green-lake" }), true);
  assert.equal(api.noticeMatchesTarget(byGuid["green-lake-rule"], { water_id: "green-river" }), false);

  // Carbon River must NOT match all Puyallup River
  assert.deepEqual(byGuid["carbon-river-rule"].scope.water_ids, ["carbon-river"]);
  assert.equal(api.noticeMatchesTarget(byGuid["carbon-river-rule"], { water_id: "carbon-river" }), true);
  assert.equal(api.noticeMatchesTarget(byGuid["carbon-river-rule"], { water_id: "puyallup-river" }), false);

  // Preserve exact pier:edmonds even when marineArea: "9" is present on Recon spec
  const edmondsTarget = api.targetFromReconSpec({ id: "pier:edmonds", kind: "pier", marineArea: "9" });
  assert.equal(edmondsTarget.unit_id, "pier:edmonds");
  assert.equal(edmondsTarget.marine_area_code, "9");
  assert.equal(api.noticeMatchesTarget(byGuid["edmonds-pier-rule"], edmondsTarget), true);
  assert.equal(api.noticeMatchesTarget(byGuid["edmonds-pier-rule"], { marine_area_code: "9" }), false);
  assert.equal(api.noticeMatchesTarget(byGuid["edmonds-pier-rule"], { unit_id: "pier:mukilteo", marine_area_code: "9" }), false);
});

test("3. Green River WSR 26-23-013 Kent S 212th except Hwy 18 EB & unknown bridges unresolved -> unverified", () => {
  const { api } = loadEmergency();

  // Kent S 212th except Hwy 18 EB: NEVER both reaches
  const feed = parseRssViaPython(
    rssItem({
      slug: "green-river-kent-except-18",
      title: "Green River closure (WSR 26-23-013)",
      body: "Action: WSR 26-23-013 closes salmon fishing.\nEffective date: Dec. 12 through Dec. 31, 2026.\nSpecies affected: Salmon.\nLocation: Green River at Kent S 212th St Bridge except Hwy 18 EB."
    })
  );
  const notice = feed.notices[0];
  assert.deepEqual(notice.scope.reach_ids, ["water:green-river/kent-s-212th"]);
  assert.equal(notice.effective_start, "2026-12-12");
  assert.equal(notice.effective_end, "2026-12-31");

  // Matches Kent S 212th
  const kentHit = api.evaluate({ water_id: "green-river", reach_id: "kent-s-212th" }, feed, { now: NOW });
  assert.equal(kentHit.status, "active_rule");
  assert.equal(kentHit.suppressOpen, true);

  // NEVER matches Hwy 18 EB
  const hwy18 = api.evaluate({ water_id: "green-river", reach_id: "hwy-18-eb" }, feed, { now: NOW });
  assert.equal(hwy18.status, "clear");
  assert.equal(hwy18.suppressOpen, false);

  // Kent S 212th specific notice cannot apply to generic river, and generic river MUST NOT report clear -> unverified
  assert.equal(api.noticeMatchesTarget(notice, { water_id: "green-river" }), false);
  const genericRiver = api.evaluate({ water_id: "green-river" }, feed, { now: NOW });
  assert.equal(genericRiver.status, "unverified");
  assert.equal(genericRiver.suppressOpen, true);
  assert.equal(genericRiver.label, "Emergency rules unverified \u2014 check WDFW \u2197");

  // Green River between unknown bridges must NOT cover whole river -> unresolved -> unverified
  const unknownBridgeFeed = parseRssViaPython(
    rssItem({
      slug: "green-river-unknown-bridges",
      title: "Green River bridge reach closure",
      body: "Effective date: Dec. 12 through Dec. 31, 2026.\nSpecies affected: Salmon.\nLocation: Green River between Flaming Geyser Bridge and Maple Valley Bridge."
    })
  );
  const ubNotice = unknownBridgeFeed.notices[0];
  assert.equal(ubNotice.scope.unresolved, true);
  assert.equal(ubNotice.scope.scope_level, "unverified");
  assert.deepEqual(ubNotice.scope.unit_ids, []);
  const ubEval = api.evaluate({ water_id: "green-river" }, unknownBridgeFeed, { now: NOW });
  assert.equal(ubEval.status, "unverified");
  assert.equal(ubEval.suppressOpen, true);
});

test("4. PT inclusive dates, Scheduled rule change, partial/absent dates -> unverified, scrubber vs Date.now() & Python <24h Age", () => {
  const { api } = loadEmergency();
  const endDec31 = makeNotice({
    guid: "dec-31-rule",
    effective_start: "2026-12-12",
    effective_end: "2026-12-31"
  });

  // 2026-12-31 23:59:59 PT = 2027-01-01T07:59:59Z -> ACTIVE
  const endOfDec31PT = Date.parse("2027-01-01T07:59:59Z");
  assert.equal(api.ptDate(endOfDec31PT), "2026-12-31");
  const feedAtEnd = makeFeed([endDec31], { fetched_ok_at: "2027-01-01T07:00:00Z" });
  assert.equal(api.evaluate({ marine_area_code: "10" }, feedAtEnd, { now: endOfDec31PT }).status, "active_rule");

  // 2027-01-01 00:00:00 PT = 2027-01-01T08:00:00Z -> EXPIRED
  const startOfJan1PT = Date.parse("2027-01-01T08:00:00Z");
  assert.equal(api.ptDate(startOfJan1PT), "2027-01-01");
  const expiredRes = api.evaluate({ marine_area_code: "10" }, feedAtEnd, { now: startOfJan1PT });
  assert.equal(expiredRes.status, "clear");
  assert.equal(expiredRes.expiredCount, 1);

  // Future effective date -> "Scheduled rule change"
  const futureFeed = makeFeed([makeNotice({
    guid: "jan-5-rule",
    effective_start: "2027-01-05",
    effective_end: "2027-03-31"
  })]);
  const schedRes = api.evaluate({ marine_area_code: "10" }, futureFeed, { now: NOW });
  assert.equal(schedRes.status, "scheduled_change");
  assert.equal(schedRes.label, "Scheduled rule change");
  assert.equal(schedRes.suppressOpen, false);

  // Partial or absent date ranges MUST be unverified, NEVER clear
  for (const badDates of [
    { effective_start: null, effective_end: null },
    { effective_start: "2026-12-01", effective_end: null },
    { effective_start: null, effective_end: "2026-12-31" },
    { effective_start: "2026-12-31", effective_end: "2026-12-01" },
    { effective_start: "2026-02-30", effective_end: "2026-03-01" }
  ]) {
    const res = api.evaluate({ marine_area_code: "10" }, makeFeed([makeNotice(badDates)]), { now: NOW });
    assert.equal(res.status, "unverified");
    assert.equal(res.suppressOpen, true);
  }

  // Strict <24h freshness in JS (86399000 pass, 86400000 fail)
  const almost24h = makeFeed([endDec31], { fetched_ok_at: new Date(NOW - 86399000).toISOString().replace(".000Z", "Z") });
  const exact24h = makeFeed([endDec31], { fetched_ok_at: new Date(NOW - 86400000).toISOString().replace(".000Z", "Z") });
  assert.equal(api.isFeedFresh(almost24h, NOW), true);
  assert.equal(api.isFeedFresh(exact24h, NOW), false);

  // Strict <24h Age header in Python download() (Age: 86400 rejected!)
  const pyAgeCheck = execFileSync("python", ["-B", "-c", `
import io, sys
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0, str(Path(sys.argv[1]) / "scripts"))
import fetch_emergency_rules as fer
r = io.BytesIO(b"<rss/>")
r.status, r.headers, r.geturl = 200, {"Age": "86400"}, lambda: fer.RSS
with patch.object(fer.urllib.request, "urlopen", return_value=r):
    try:
        fer.download()
        print("ALLOWED")
    except ValueError:
        print("REJECTED")
`, ROOT], { encoding: "utf8" }).trim();
  assert.equal(pyAgeCheck, "REJECTED");

  // Scrubber SalishTime.now() applies to targetDate ONLY; feed freshness uses true Date.now()
  const realNow = Date.now();
  const realFreshFeed = makeFeed([makeNotice({
    effective_start: "2027-01-05",
    effective_end: "2027-01-20"
  })], { fetched_ok_at: new Date(realNow - 60000).toISOString().replace(/\.\d+Z$/, "Z") });
  const { api: scrubApi } = loadEmergency({ SalishTime: { now: () => Date.parse("2027-01-10T18:00:00Z") } });
  const scrubbedRes = scrubApi.evaluateForSpec({ marineArea: "10" }, realFreshFeed);
  assert.equal(scrubbedRes.targetDatePT, "2027-01-10");
  assert.equal(scrubbedRes.status, "active_rule");
  assert.equal(scrubbedRes.verified, true);
});

test("5. loadFeed gates on boot.available_feeds (zero 404s) and UTF-8 copy is exact (no '?' corruption)", async () => {
  const { api } = loadEmergency();
  assert.equal(api.UNVERIFIED_COPY, "Emergency rules unverified \u2014 check WDFW \u2197");
  assert.equal(api.UNVERIFIED_COPY.includes("?"), false);

  // When boot.available_feeds omits emergency_rules.json, emergency_rules.json MUST NOT be fetched
  const requestedUrls = [];
  const fakeFetch = async (url) => {
    requestedUrls.push(url);
    if (url.endsWith("boot.json")) {
      return { status: 200, redirected: false, headers: new Map(), json: async () => ({ available_feeds: ["finder.json"] }) };
    }
    throw new Error("Should not fetch " + url);
  };
  const loaded = await api.loadFeed(fakeFetch);
  assert.equal(loaded, null);
  assert.deepEqual(requestedUrls, ["./data/boot.json"]);

  // Fail closed with unverified copy
  const unv = api.summarizeForFinder({ marine_area_code: "9" }, loaded, { now: NOW });
  assert.equal(unv.allowOpen, false);
  assert.equal(unv.message, "Emergency rules unverified \u2014 check WDFW \u2197");
});

test("6. site/recon.js emergency hook suppresses Open AND downloadGPX works cleanly with site/emergency.js loaded", () => {
  let createdBlob = null;
  let clickedAnchor = null;
  const fakeAnchor = {
    click() { clickedAnchor = this; },
    remove() {}
  };
  const fakeDoc = {
    createElement: (tag) => (tag === "a" ? Object.create(fakeAnchor) : {}),
    head: { appendChild() {} },
    body: { appendChild() {} }
  };
  class FakeBlob {
    constructor(parts, opts) { this.parts = parts; this.opts = opts; createdBlob = this; }
  }
  const fakeURL = Object.assign(function (u) { return new URL(u); }, {
    createObjectURL: () => "blob:test-gpx",
    revokeObjectURL: () => {}
  });

  const { recon } = loadReconWithEmergency(
    { SalishTime: { now: () => NOW } },
    { document: fakeDoc, Blob: FakeBlob, URL: fakeURL }
  );

  // Missing feed suppresses "Open" and surfaces exact UTF-8 unverified copy
  const unverifiedHtml = recon.render({
    kind: "pier",
    id: "pier:edmonds",
    name: "Edmonds Fishing Pier",
    marineArea: "9",
    answer: "Open for coho",
    lat: 47.81,
    lon: -122.39,
    emergencyFeed: null
  });
  assert.doesNotMatch(unverifiedHtml, /Open for coho/);
  assert.match(unverifiedHtml, /Emergency rules unverified \u2014 check WDFW \u2197/);

  // Exercise downloadGPX via recon.wire click on [data-rb-gpx] with site/emergency.js loaded
  let clickHandler = null;
  const rootEl = {
    isConnected: false,
    _rbWired: false,
    setAttribute() {},
    getAttribute() { return ""; },
    querySelector() { return null; },
    addEventListener(evt, fn) { if (evt === "click") clickHandler = fn; }
  };
  const cardEl = {
    isConnected: false,
    setAttribute() {},
    getAttribute() { return ""; },
    contains() { return true; },
    querySelector(sel) { return sel === "[data-recon-brief]" ? rootEl : null; }
  };
  recon.wire(cardEl, { kind: "pier", id: "pier:edmonds", name: "Edmonds Fishing Pier", lat: 47.81, lon: -122.39 });
  assert.equal(typeof clickHandler, "function");
  assert.doesNotThrow(() => {
    clickHandler({
      target: {
        closest(sel) { return sel === "[data-rb-gpx]" ? {} : null; }
      }
    });
  });
  assert.ok(createdBlob && createdBlob.opts.type === "application/gpx+xml");
  assert.match(createdBlob.parts.join(""), /Edmonds Fishing Pier/);
  assert.ok(clickedAnchor && clickedAnchor.download === "pier-edmonds.gpx");
});
