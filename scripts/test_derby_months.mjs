// #255 / #262: use the date text on each card, never assume a date repeats next year.
// Run: node --test scripts/test_derby_months.mjs (the CI Python Playwright install).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const site = new URL("../site/", import.meta.url);
const read = path => fs.readFileSync(new URL(path, site), "utf8");
const ctx = { window: {} };
vm.runInNewContext(read("derbies.js"), ctx);
const months = dates => Array.from(ctx.window.SalishDerbies.derbyMonths({ dates }), m => m + 1);

test("match inclusive date ranges, discrete contests and abbreviated months", () => {
  for (const [text, expected] of [
    ["April 25 - October 31, 2026", [4, 5, 6, 7, 8, 9, 10]],
    ["July 30 - August 1, 2027", [7, 8]],
    ["Sept. 13–Oct. 31", [9, 10]],
    ["Nov 20, 2026 through Feb 1, 2027", [11, 12, 1, 2]],
    ["Mar. 2, May 1-2 (Potholes), May 15, Jul 10", [3, 5, 7]],
    ["Saturday, December 7 & 8", [12]],
    ["Rule: last Saturday of February (= Feb 27, 2027)", [2]],
    ["July 22-26, 2026 (awards Aug 8)", [7]],
    ["Season-long (details confirmed for 2021 season)", []],
    ["Marching band at the marina", []], [null, []]
  ]) assert.deepEqual(months(text), expected, text);
});

// Independent reading of the calendar. Each entry appears once in All months.
// A season without published months belongs in All months only.
const expected = {
  "brewster-king-salmon-derby": [7, 8],
  "everett-coho-derby": [9], "edmonds-coho-derby": [9],
  "resurrection-derby": [8], "gig-harbor-psa-salmon-derby": [8], "kingston-coho-derby": [9],
  "baker-lake-sockeye-derby": [7, 8], "wdfw-trout-derby": [4, 5, 6, 7, 8, 9, 10],
  "molson-ice-fishing-derby": [1], "bonaparte-lake-ice-derby": [1], "sclckj-kokanee-shootout": [2],
  "big-one-derby-cda": [7], "port-angeles-halibut-derby": [5], "westport-charterboat-derby": [],
  "westport-boat-basin-salmon-derby": [9, 10], "washington-salmon-classic": [7],
  "washington-tuna-classic": [7], "lipstick-salmon-slayers": [8], "rcaw-salmon-derby": [7],
  "black-lake-derby-ilwaco": [4], "bellingham-kids-derby": [5],
  "port-angeles-kids-derby": [4], "sequim-kids-fishing-day": [4], "joe-ward-kids-salmon-derby": [7],
  "lake-roosevelt-fish-fest": [6], "northwest-bass-circuit": [4, 5, 6, 7],
  "lake-stevens-kokanee-derby": [5]
};

test("the current calendar's 27 published schedules match their dates", () => {
  const rows = JSON.parse(read("data/derbies/derbies.json")).filter(d => d.status !== "past");
  assert.deepEqual(Object.fromEntries(rows.map(d => [d.id, months(d.dates)])), expected);
});

test("Home to Derbies, all twelve filters, August status and reset on phone and desktop", () => {
  // Fulfill browser requests directly from the checkout. No live data or external navigation.
  const script = String.raw`
import json, sys
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect, sync_playwright

root = Path(sys.argv[1]).resolve()
origin = "http://127.0.0.1:8123"
def serve(route):
    url = urlsplit(route.request.url)
    path = (root / (url.path.lstrip("/") or "index.html")).resolve()
    if route.request.method == "GET" and route.request.url.startswith(origin + "/") and path.is_relative_to(root) and path.is_file():
        route.fulfill(path=str(path))
    else:
        route.abort()

results = {}
with sync_playwright() as pw:
    browser = pw.chromium.launch()
    for width in (390, 1440):
        phone = width == 390
        page = browser.new_page(viewport={"width":width, "height":844}, is_mobile=phone,
                                has_touch=phone, service_workers="block")
        page.set_default_timeout(4000)
        page.route("**/*", serve)
        page.goto(origin + "/")
        link = page.locator("footer").get_by_role("link", name="Derbies", exact=True)
        (link.tap if phone else link.click)()
        expect(page).to_have_url(origin + "/derbies.html")
        cards = page.locator("#calendarList [data-derby-id]")
        expect(cards.first).to_be_visible()
        def ids():
            return sorted(cards.evaluate_all("els => els.map(e => e.dataset.derbyId)"))
        start = ids()
        rows = []
        for month in range(12):
            page.locator("#monthFilter").select_option(str(month))
            shown = ids()
            expect(page.locator("#derbyCount")).to_have_text(f"{len(shown)} derbies shown")
            if shown:
                group = page.locator("#calendarList .month-grp > h3 > span:first-child")
                if not page.locator("#calendarList [data-section]").count():  # #239 groups by confirmation status
                    expect(group).to_have_text(page.locator("#monthFilter option:checked").text_content())
            else:
                expect(page.locator("#calendarList .empty")).to_be_visible()
            if month == 7:
                for event in ("baker-lake-sockeye-derby", "wdfw-trout-derby", "brewster-king-salmon-derby"):
                    stamp = page.locator(f'#calendarList [data-derby-id="{event}"] .fb-stamp-status')
                    expect(stamp).to_have_text("2027 confirmed" if event.startswith("brewster-") else "2026 dates · 2027 not announced yet")
            rows.append(shown)
        reset = page.locator("#resetBtn")
        (reset.tap if phone else reset.click)()
        expect(page.locator("#monthFilter")).to_have_value("")
        results[width] = [start, rows, ids()]
        # Two visits in one tab must keep independent filters across Back and Forward.
        def tap(selector):
            el = page.locator(selector)
            (el.tap if phone else el.click)()
        def check_filters(month, species, water, pressed, expected_ids):
            expect(page.locator("#monthFilter")).to_have_value(month)
            expect(page.locator("#speciesFilter")).to_have_value(species)
            expect(page.locator('.seg [aria-pressed="true"]')).to_have_attribute("data-water", water)
            for key in ("family", "starter", "plan"):
                expect(page.locator("#" + key + "Btn")).to_have_attribute("aria-pressed", str(key in pressed).lower())
            expect(page.locator("#derbyCount")).to_have_text(f"{len(expected_ids)} derbies shown")
            assert ids() == expected_ids
        page.locator("#monthFilter").select_option("7")
        tap('footer a[href="./privacy.html"]')
        page.wait_for_url(origin + "/privacy.html", wait_until="load")
        tap('footer a[href="./derbies.html"]')
        page.wait_for_url(origin + "/derbies.html", wait_until="load")
        check_filters("", "", "", (), start)
        page.locator("#monthFilter").select_option("8")
        page.locator("#speciesFilter").select_option("coho")
        tap('[data-water="salt"]')
        tap("#familyBtn")
        tap("#starterBtn")
        tap('#calendarList [data-plan-id="everett-coho-derby"]')
        tap("#planBtn")
        page.go_back()
        page.go_back()
        check_filters("7", "", "", (), rows[7])
        page.go_forward()
        page.go_forward()
        check_filters("8", "coho", "salt", ("family", "starter", "plan"), ["everett-coho-derby"])
        tap("#resetBtn")
        tap('footer a[href="./privacy.html"]')
        page.wait_for_url(origin + "/privacy.html", wait_until="load")
        page.go_back()
        check_filters("", "", "", (), start)
        expect(page.locator("#planCount")).to_have_text("1")
        page.close()
    browser.close()
print(json.dumps(results))
`;
  const result = JSON.parse(execFileSync(process.platform === "win32" ? "python" : "python3",
    ["-c", script, fileURLToPath(site)], { encoding: "utf8", timeout: 60000 }));
  for (const width of [390, 1440]) {
    const [start, rows, reset] = result[width];
    assert.deepEqual(start, Object.keys(expected).sort());
    assert.deepEqual(reset, start);
    assert.equal(rows.length, 12);
    for (const [i, shown] of rows.entries()) {
      const matches = Object.keys(expected).filter(id => expected[id].includes(i + 1)).sort();
      assert.deepEqual(shown, matches, width + "px month " + (i + 1));
    }
    console.log("DERBY MONTHS", JSON.stringify({ width, counts: rows.map(r => r.length), august: rows[7] }));
  }
});
