// Fail-closed winners.json load and data-driven creel report dates (LOOP R1 Finding 4).
// Run: node --test scripts/test_derbies_fail_closed.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const derbiesJs = fs.readFileSync(path.join(ROOT, "site", "derbies.js"), "utf8");
const readJson = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, "site", "data", "derbies", p), "utf8"));
const records = readJson("records.json");
const winners = readJson("winners.json");
const derbies = readJson("derbies.json");
const contests = readJson("wdfw_contests.json");

function loadHelpers() {
  const sandbox = { window: {}, document: { getElementById: () => null }, localStorage: { getItem: () => null } };
  vm.runInNewContext(derbiesJs, sandbox);
  return sandbox.window.SalishDerbies;
}

function mkEl(id) {
  const el = {
    id: id || "",
    value: "",
    textContent: "",
    innerHTML: "",
    className: "",
    dataset: {},
    children: [],
    parentNode: null,
    attrs: {},
    onclick: null,
    onchange: null,
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return this.attrs[k]; },
    appendChild(c) { this.children.push(c); return c; },
    insertBefore(c, ref) {
      c.parentNode = this;
      const i = this.children.indexOf(ref);
      if (i < 0) this.children.push(c); else this.children.splice(i, 0, c);
      return c;
    },
    closest() { return null; }
  };
  return el;
}

function bootPage({ winnersMode }) {
  const ids = [
    "monthFilter", "speciesFilter", "familyBtn", "starterBtn", "planBtn", "resetBtn",
    "planCount", "planBreakdown", "calendarList", "pastSummary", "pastList", "pastFold", "derbyCount",
    "recordsBody", "creelBody", "quotaBody", "wdfwSummary", "wdfwList"
  ];
  const els = {};
  ids.forEach((id) => { els[id] = mkEl(id); });
  els.planBreakdown.hidden = true;
  els.pastFold.contains = () => false;
  els.pastFold.querySelector = () => mkEl("summary");
  const section = mkEl("calSection");
  els.calendarList.parentNode = section;
  section.children.push(els.calendarList);

  const document = {
    documentElement: { dataset: {} },
    getElementById(id) {
      if (els[id]) return els[id];
      const found = section.children.find((c) => c.id === id);
      return found || null;
    },
    createElement(tag) { return mkEl(tag); },
    addEventListener() {},
    querySelector() { return null; },
    querySelectorAll() { return []; }
  };

  const fetchImpl = (p) => {
    const url = String(p);
    const ok = (data) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(data) });
    if (url.indexOf("winners.json") >= 0) {
      if (winnersMode === "http") return Promise.resolve({ ok: false, status: 503, json: () => Promise.resolve([]) });
      if (winnersMode === "network") return Promise.reject(new Error("offline"));
      if (winnersMode === "not-array") return ok({ winners: [] });
      return ok(winners);
    }
    if (url.indexOf("derbies.json") >= 0) return ok(derbies);
    if (url.indexOf("records.json") >= 0) return ok(records);
    if (url.indexOf("wdfw_contests.json") >= 0) return ok(contests);
    return Promise.reject(new Error("unexpected fetch " + url));
  };

  const sandbox = {
    window: {},
    document,
    localStorage: { getItem: () => null, setItem() {} },
    fetch: fetchImpl,
    history: { state: null, replaceState() {} },
    location: { hash: "" },
    setTimeout: (fn) => fn(),
    Promise,
    JSON,
    Error,
    Array,
    Object,
    Number,
    String,
    Date,
    Set
  };
  sandbox.window = sandbox;
  sandbox.window.addEventListener = () => {};
  sandbox.window.history = sandbox.history;
  sandbox.window.location = sandbox.location;
  vm.runInNewContext(derbiesJs, sandbox);
  return { els, section, sandbox };
}

async function flush() {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

test("derbies.js does not swallow winners.json failures into [] or hardcode a 2025 creel fallback", () => {
  assert.equal(derbiesJs.includes('winners.json").catch(function () { return []; })'), false);
  assert.equal(/Feb\. 1, 2026/.test(derbiesJs), false);
  assert.equal(derbiesJs.includes('"Nov 25, 2025"'), false);
  assert.equal(derbiesJs.includes("'Nov 25, 2025'"), false);
  assert.match(derbiesJs, /Date unavailable/);
  assert.match(derbiesJs, /Past winners unavailable/);
});

test("creelReportDate reads published_date, as_of, or a published date in measures, and fails closed otherwise", () => {
  const { creelReportDate } = loadHelpers();
  assert.equal(typeof creelReportDate, "function");

  for (const row of records.creel_estimates) {
    const got = creelReportDate(row);
    assert.notEqual(got, "Date unavailable", "current creel rows must keep a sourced published date");
    if (/Feb\. 1, 2026/.test(row.measures)) assert.equal(got, "Feb 1, 2026");
    else if (/Nov\. 25, 2025/.test(row.measures)) assert.equal(got, "Nov 25, 2025");
    else assert.fail("unexpected current measures date: " + row.measures);
  }

  assert.equal(creelReportDate({ published_date: "2027-03-15", measures: "ignored" }), "Mar 15, 2027");
  assert.equal(creelReportDate({ as_of: "2028-11-02" }), "Nov 2, 2028");
  assert.equal(
    creelReportDate({ measures: 'WDFW Draft 2027 Summer Report (published Mar. 4, 2027). Creel survey estimates.' }),
    "Mar 4, 2027"
  );
  assert.equal(
    creelReportDate({ measures: "WDFW Draft 2026-2027 Winter Report (published 2027-12-01)." }),
    "Dec 1, 2027"
  );

  const unlabeled = creelReportDate({ measures: "Season opened Jul 1, 2025 and closed Aug 12, 2025." });
  assert.equal(unlabeled, "Date unavailable");
  assert.notEqual(unlabeled, "Nov 25, 2025");

  const futureNoDate = creelReportDate({ measures: "WDFW Draft 2028 Summer Report. Estimates from creel surveys." });
  assert.equal(futureNoDate, "Date unavailable");
  assert.notEqual(futureNoDate, "Nov 25, 2025");
  assert.equal(creelReportDate({}), "Date unavailable");
  assert.equal(creelReportDate(null), "Date unavailable");
});

test("winners.json HTTP failure is not treated as an empty winners list and surfaces an unavailable notice", async () => {
  const { els, section } = bootPage({ winnersMode: "http" });
  await flush();
  assert.match(els.calendarList.innerHTML, /Past winners unavailable/);
  assert.match(els.calendarList.innerHTML, /role="status"/);
  assert.doesNotMatch(els.calendarList.innerHTML, /Past winners \(/);
  assert.doesNotMatch(els.calendarList.innerHTML, /Could not load derby data/);
  assert.match(els.derbyCount.textContent, /derbies shown/);
  const notice = section.children.find((c) => c.id === "winnersNotice");
  assert.ok(notice, "page-level winners notice is inserted");
  assert.equal(notice.attrs.role, "status");
  assert.match(notice.textContent, /Past winners could not be loaded/);
  assert.match(els.creelBody.innerHTML, /Feb 1, 2026/);
  assert.match(els.creelBody.innerHTML, /Nov 25, 2025/);
});

test("winners.json network failure surfaces the same unavailable state", async () => {
  const { els, section } = bootPage({ winnersMode: "network" });
  await flush();
  assert.match(els.calendarList.innerHTML, /Past winners unavailable/);
  assert.ok(section.children.find((c) => c.id === "winnersNotice"));
  assert.doesNotMatch(els.calendarList.innerHTML, /Could not load derby data/);
});

test("winners.json success keeps normal Past winners rendering and no unavailable notice", async () => {
  const { els, section } = bootPage({ winnersMode: "ok" });
  await flush();
  assert.match(els.calendarList.innerHTML, /Past winners \(/);
  assert.doesNotMatch(els.calendarList.innerHTML, /Past winners unavailable/);
  assert.equal(section.children.find((c) => c.id === "winnersNotice"), undefined);
  assert.match(els.creelBody.innerHTML, /Feb 1, 2026/);
  assert.match(els.creelBody.innerHTML, /Nov 25, 2025/);
  assert.doesNotMatch(els.creelBody.innerHTML, /Date unavailable/);
});
