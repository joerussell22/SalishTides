import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { spawnSync } from "node:child_process";

const ROOT = path.resolve(import.meta.dirname, "..");
const read = rel => fs.readFileSync(path.join(ROOT, rel), "utf8");
const readJson = rel => JSON.parse(read(rel));

function loadDockApi() {
  const src = read("site/community.js");
  const windowObj = {
    location: { href: "https://joerussell22.github.io/SalishTides/community.html" }
  };
  const ctx = {
    window: windowObj,
    location: windowObj.location,
    URL,
    Promise,
    console,
    navigator: {},
    document: {
      getElementById: () => null,
      readyState: "complete",
      addEventListener: () => {}
    }
  };
  vm.createContext(ctx);
  vm.runInContext(src, ctx, { filename: "community.js" });
  return windowObj.SalishDock;
}

function getCsp(html) {
  const m = html.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]+)"/i);
  assert.ok(m, "CSP meta tag missing");
  return m[1];
}

test("community.html CSP matches index.html verbatim and forbids forms/iframes/inline scripts", () => {
  const indexHtml = read("site/index.html");
  const dockHtml = read("site/community.html");
  assert.equal(getCsp(dockHtml), getCsp(indexHtml));
  assert.match(getCsp(dockHtml), /form-action 'none'/);
  assert.match(getCsp(dockHtml), /frame-src 'none'/);
  assert.doesNotMatch(dockHtml, /<form\b/i, "community.html must not use <form>");
  assert.doesNotMatch(dockHtml, /<iframe\b/i, "community.html must not use <iframe>");
  assert.doesNotMatch(dockHtml, /\son[a-z]+\s*=/i, "no inline event handlers allowed");
  const inlineScripts = [...dockHtml.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
    .filter(m => !/\bsrc=/.test(m[1]) && m[2].trim().length > 0);
  assert.equal(inlineScripts.length, 0, "no inline scripts allowed");
  assert.doesNotMatch(dockHtml, /(?:src|href)\s*=\s*["']\/(?!\/)/i, "no root-absolute local paths");
});

test("community.html has standard 4-destination stnav header and all 6 sections in order", () => {
  const html = read("site/community.html");
  const navMatch = html.match(/<ul class="stnav-list"[^>]*>([\s\S]*?)<\/ul>/);
  assert.ok(navMatch, "stnav-list missing");
  const links = [...navMatch[1].matchAll(/<a[^>]*href="([^"]+)"([^>]*)>([^<]+)<\/a>/g)]
    .map(m => ({ href: m[1], attrs: m[2], label: m[3].trim() }));
  assert.deepEqual(links.map(l => l.label), ["Chart", "Book", "Dock", "My Water"]);
  const dockLink = links.find(l => l.label === "Dock");
  assert.match(dockLink.attrs, /aria-current="page"/);

  const ids = ["week", "reports", "report", "directory", "share", "rules"];
  const positions = ids.map(id => html.indexOf(`id="${id}"`));
  positions.forEach((pos, idx) => assert.ok(pos > -1, `section #${ids[idx]} missing`));
  for (let i = 1; i < positions.length; i++) {
    assert.ok(positions[i] > positions[i - 1], `section #${ids[i]} must follow #${ids[i - 1]}`);
  }
  assert.match(html, /https:\/\/github\.com\/joerussell22\/SalishTides\/issues\/new\?template=trip-report\.yml/);
  assert.match(html, /Warn before leaving/i);
  assert.match(html, /Planning only — not for navigation/);
});

test("dock data files ship honest empty reports, sourced digest, and no fake counts", () => {
  const reports = readJson("site/data/dock_reports.json");
  assert.deepEqual(reports.reports, []);
  assert.deepEqual(reports.regions, ["Puget Sound", "Coast & Strait", "Rivers", "Lakes"]);

  const digest = readJson("site/data/dock_digest.json");
  assert.ok(Array.isArray(digest.items));
  for (const item of digest.items) {
    assert.ok(item.url && /^https:\/\//.test(item.url), `digest item ${item.id} needs https source URL`);
    assert.ok(item.source_name, `digest item ${item.id} needs source_name`);
    if (item.category === "confirmed_event") {
      assert.match(String(item.date_checked || ""), /^\d{4}-\d{2}-\d{2}$/);
    }
  }

  const dir = readJson("site/data/dock_directory.json");
  const dirText = JSON.stringify(dir);
  assert.doesNotMatch(dirText, /\b(?:34K|35K|20K|28K|805K|505K|101K|30,000\+|5,000\s+reports)\b/i, "no unconfirmed subscriber/member counts");
  assert.ok(dir.groups.length >= 10);
  for (const g of dir.groups) {
    assert.match(g.url, /^https?:\/\//);
    assert.ok(g.source_ref, `directory entry ${g.id} must cite its source`);
  }
});

test("SalishDock privacy scrubber blocks/redacts GPS, email, phone, minors, and private markers", () => {
  const dock = loadDockApi();
  assert.ok(dock, "SalishDock API missing");

  // Clean general-water text including ISO date and generic "kids' derby" passes.
  const clean = dock.scrubPrivacy("Point No Point on 2027-01-16. Light SE wind, early flood. Saw signs for the annual kids' derby.");
  assert.equal(clean.ok, true);
  assert.equal(clean.blocked, false);

  // Decimal degrees GPS
  const dd = dock.scrubPrivacy("Caught near 47.9051, -122.5210 off the point.");
  assert.equal(dd.blocked, true);
  assert.equal(dd.redactable, true);
  assert.match(dd.redacted, /\[REDACTED GPS\]/);

  // Degrees decimal minutes GPS
  const ddm = dock.scrubPrivacy("Drop at 47° 54.300' N, 122° 31.260' W.");
  assert.equal(ddm.blocked, true);
  assert.match(ddm.redacted, /\[REDACTED GPS\]/);

  // Degrees minutes seconds GPS
  const dms = dock.scrubPrivacy("Mark 47°54'18\"N 122°31'16\"W");
  assert.equal(dms.blocked, true);
  assert.match(dms.redacted, /\[REDACTED GPS\]/);

  // Email
  const email = dock.scrubPrivacy("Reach me at angler@example.com for details.");
  assert.equal(email.blocked, true);
  assert.match(email.redacted, /\[REDACTED EMAIL\]/);

  // Phone
  const phone = dock.scrubPrivacy("Call (206) 555-0142 for tide tips.");
  assert.equal(phone.blocked, true);
  assert.match(phone.redacted, /\[REDACTED PHONE\]/);

  // Minor name
  const minor = dock.scrubPrivacy("Took my son Tyler out to the pier.");
  assert.equal(minor.blocked, true);
  assert.ok(minor.issues.some(i => /minor/i.test(i)));

  // Private note / license marker
  const priv = dock.scrubPrivacy("Private note: gate code 4321");
  assert.equal(priv.blocked, true);

  // Report text includes #SalishTides
  const txt = dock.buildReportText({
    region: "Puget Sound",
    water: "Point No Point",
    date: "2027-01-16",
    conditions: "Early flood, light chop",
    notes: "Quiet morning on the edge.",
    attested: true
  });
  assert.match(txt, /#SalishTides/);
});

test("SalishDock share payloads emit plain links and never leak GPS/email/localStorage", () => {
  const dock = loadDockApi();
  const payload = dock.buildSharePayload({
    title: "Point No Point & Skunk Bay",
    summary: "90–150 ft MLLW · Marine Area 9.",
    relHref: "./spots/point-no-point/"
  }, "https://joerussell22.github.io/SalishTides/community.html");
  assert.equal(payload.blocked, false);
  assert.equal(payload.url, "https://joerussell22.github.io/SalishTides/spots/point-no-point/");
  assert.match(payload.links.x, /^https:\/\/x\.com\/intent\/tweet\?/);
  assert.match(payload.links.facebook, /^https:\/\/www\.facebook\.com\/sharer\/sharer\.php\?/);
  assert.match(payload.links.whatsapp, /^https:\/\/wa\.me\/\?/);
  assert.match(payload.links.sms, /^sms:/);
  assert.match(payload.links.email, /^mailto:/);

  const leaky = dock.buildSharePayload({
    title: "Test spot 47.9051, -122.5210",
    summary: "Email me@example.com",
    relHref: "./spots/test/"
  }, "https://joerussell22.github.io/SalishTides/community.html");
  assert.equal(leaky.blocked, true);

  const js = read("site/community.js");
  assert.doesNotMatch(js, /localStorage/, "community.js must never read or share localStorage");
});

test("SalishDock renderDigest and renderReports show honest empty states", () => {
  const dock = loadDockApi();
  const box = { innerHTML: "" };
  const note = { textContent: "old" };
  dock.renderDigest(box, note, { items: [] });
  assert.match(box.innerHTML, /No verified weekly digest items published yet/);
  assert.equal(note.textContent, "");

  dock.renderReports(box, { reports: [] }, "All");
  assert.match(box.innerHTML, /No verified angler reports published yet/);
  assert.match(box.innerHTML, /import_dock_report\.py --approve/);

  dock.renderReports(box, { reports: [] }, "Rivers");
  assert.match(box.innerHTML, /for Rivers/);
});

test("trip-report.yml issue template requires general water, date, region, conditions, source, and privacy attestation", () => {
  const yml = read(".github/ISSUE_TEMPLATE/trip-report.yml");
  for (const id of ["region", "water", "trip_date", "conditions", "notes", "source", "privacy_attestation"]) {
    assert.match(yml, new RegExp(`id:\\s*${id}\\b`));
  }
  assert.match(yml, /Do \*\*not\*\* include GPS coordinates/i);
  assert.match(yml, /names of minors/i);
});

test("import_dock_report.py enforces dry-run default, explicit --approve, and privacy rejection", () => {
  const script = path.join(ROOT, "scripts", "import_dock_report.py");
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "st-dock-test-"));
  const target = path.join(tmpDir, "dock_reports.json");
  fs.copyFileSync(path.join(ROOT, "site", "data", "dock_reports.json"), target);

  const helpRes = spawnSync("python", [script, "--help"], { encoding: "utf8" });
  assert.equal(helpRes.status, 0);
  assert.match(helpRes.stdout, /--approve/);

  const validCand = path.join(tmpDir, "valid.json");
  fs.writeFileSync(validCand, JSON.stringify({
    region: "Puget Sound",
    water: "Point No Point",
    date: "2027-01-16",
    conditions: "Moderate ebb, light SE wind",
    method: "Trolling",
    species: ["Chinook (hatchery)"],
    notes: "Steady bait marks on the outer edge before slack.",
    source: "Firsthand public report via GitHub issue",
    privacy_attested: true
  }));

  // Dry-run must NOT modify target.
  const dryRes = spawnSync("python", [script, validCand, "--target", target], { encoding: "utf8" });
  assert.equal(dryRes.status, 0, dryRes.stderr);
  assert.match(dryRes.stdout, /DRY RUN/);
  assert.equal(JSON.parse(fs.readFileSync(target, "utf8")).reports.length, 0);

  // Explicit --approve writes cleanly.
  const approveRes = spawnSync("python", [script, validCand, "--target", target, "--approve"], { encoding: "utf8" });
  assert.equal(approveRes.status, 0, approveRes.stderr);
  const after = JSON.parse(fs.readFileSync(target, "utf8"));
  assert.equal(after.reports.length, 1);
  assert.equal(after.reports[0].water, "Point No Point");
  assert.ok(after.reports[0].approved_utc);
  assert.ok(after.generated_utc);

  // Duplicate ID must be rejected.
  const dupRes = spawnSync("python", [script, validCand, "--target", target, "--approve"], { encoding: "utf8" });
  assert.notEqual(dupRes.status, 0);

  // Privacy/schema rejections.
  const badCases = [
    ["gps-dd", { notes: "47.9051, -122.5210 was hot" }],
    ["gps-ddm", { notes: "47° 54.300' N 122° 31.260' W" }],
    ["gps-dms", { notes: "47°54'18\"N 122°31'16\"W" }],
    ["email", { notes: "Email me at angler@example.com" }],
    ["phone", { notes: "Text 206-555-0199" }],
    ["minor", { notes: "My daughter Maya caught one" }],
    ["no-attest", { privacy_attested: false }],
    ["forbidden-lat", { lat: 47.9 }]
  ];

  const base = JSON.parse(fs.readFileSync(validCand, "utf8"));
  for (const [name, patch] of badCases) {
    const p = path.join(tmpDir, `${name}.json`);
    fs.writeFileSync(p, JSON.stringify({ ...base, id: `bad-${name}`, ...patch }));
    const res = spawnSync("python", [script, p, "--target", target, "--approve"], { encoding: "utf8" });
    assert.notEqual(res.status, 0, `expected rejection for ${name}`);
  }
  assert.equal(JSON.parse(fs.readFileSync(target, "utf8")).reports.length, 1, "rejected items must not be written");
  fs.rmSync(tmpDir, { recursive: true, force: true });
});
