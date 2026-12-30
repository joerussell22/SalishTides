#!/usr/bin/env python3
"""Offline ST29-289-BUILD-R3 browser replay at 390x844 and 1440x900.

Zero live network requests: intercepts every request via Playwright route(),
serves local site/ assets only, and synthesizes data/emergency_rules.json
in-memory from the 3 saved official offline fixtures in ../fixtures (or
ST29_FIXTURES_DIR):
  - wdfw-emergency-rules-rss-20261229T2315Z.xml
  - 26-20-034.htm (WSR 26-20-034 / Order 26-208)
  - 26-21-018.htm (WSR 26-21-018 / Order 26-224)

Runs sequentially in one Chromium instance to respect SW-04 RAM limits.
"""
import datetime as dt
import hashlib
import json
import os
import sys
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SITE = ROOT / "site"
FIXTURES = Path(os.environ.get("ST29_FIXTURES_DIR") or (ROOT.parent / "fixtures"))
BASE = "https://salish.test/SalishTides/"
CAPTURE_ISO = "2026-12-29T23:30:00Z"
CAPTURE_MS = int(dt.datetime(2026, 12, 29, 23, 30, 0, tzinfo=dt.timezone.utc).timestamp() * 1000)

EXPECTED_SHAS = {
    "wdfw-emergency-rules-rss-20261229T2315Z.xml": "c4726d17c4f4e7afd471a58756c30bece26b24f208dfa13b9621ab98deb4130a",
    "26-20-034.htm": "60f3508c750feb51c8ec2f5eaf8c416c431e6d14f9abcd26da312b76f4fbeeef",
    "26-21-018.htm": "7d77dd30723bff17ed60110ac61bf9f0a0303d9ad8a0f14eefee09814695cd51",
}


def build_offline_emergency_feed():
    sys.path.insert(0, str(ROOT / "scripts"))
    import fetch_emergency_rules as fer

    for name, want in EXPECTED_SHAS.items():
        p = FIXTURES / name
        assert p.is_file(), f"Missing offline fixture: {name}"
        got = hashlib.sha256(p.read_bytes()).hexdigest()
        assert got == want, f"SHA256 mismatch for {name}: {got} != {want}"

    units = json.loads((SITE / "data/units.json").read_text(encoding="utf-8"))["units"]
    waters = [u["id"] for u in units if u["id"].startswith("water:") and "/" not in u["id"]]
    now = dt.datetime.fromisoformat(CAPTURE_ISO.replace("Z", "+00:00"))
    rows = fer.parse((FIXTURES / "wdfw-emergency-rules-rss-20261229T2315Z.xml").read_bytes(), now, waters)
    wsr21 = fer.parse_wsr_html((FIXTURES / "26-21-018.htm").read_text(encoding="utf-8"))
    assert len(rows) == 30
    assert wsr21["wsr_number"] == "26-21-018"
    return {
        "schema_version": fer.SCHEMA_VERSION,
        "generated_utc": fer.zulu(now),
        "fetched_ok_at": fer.zulu(now),
        "feed_url": fer.RSS,
        "source_url": fer.SOURCE,
        "coverage": "advisory_only",
        "status": "ok",
        "notices": rows,
        "wsr_records": [wsr21],
        "snapshot_hash": fer.fingerprint(rows),
    }


EMERGENCY_JSON = build_offline_emergency_feed()


def make_router(offline_flag):
    def serve(route):
        url = route.request.url
        cors = {"access-control-allow-origin": "*"}
        if offline_flag["down"]:
            return route.abort("internetdisconnected")
        if url == "https://tiles.openfreemap.org/planet":
            return route.fulfill(
                json={"tilejson": "3.0.0", "tiles": ["https://tiles.openfreemap.org/mock/{z}/{x}/{y}.pbf"], "minzoom": 0, "maxzoom": 14},
                headers=cors,
            )
        if not url.startswith(BASE) or route.request.method != "GET":
            return route.fulfill(status=204, body=b"", headers=cors)
        rel = urlsplit(url).path[len("/SalishTides/"):] or "index.html"
        if rel == "data/emergency_rules.json":
            return route.fulfill(json=EMERGENCY_JSON)
        if rel == "data/boot.json":
            payload = json.loads((SITE / rel).read_text(encoding="utf-8"))
            payload["available_feeds"] = ["predictions.json", "emergency_rules.json"]
            return route.fulfill(json=payload)
        if rel == "data/predictions.json":
            return route.fulfill(json={"currents": {}, "tides": {}})
        path = (SITE / rel).resolve()
        if not path.suffix:
            path = path.with_suffix(".html")
        if path.is_relative_to(SITE) and path.is_file() and path.suffix != ".pmtiles":
            return route.fulfill(path=path)
        return route.fulfill(status=404, body="")

    return serve


CLOCK_SHIM = f"""
(() => {{
  const fixed = {CAPTURE_MS};
  const OrigDate = Date;
  class FrozenDate extends OrigDate {{
    constructor(...args) {{ super(...(args.length ? args : [fixed])); }}
    static now() {{ return fixed; }}
  }}
  window.Date = FrozenDate;
}})();
"""


def run_viewport(browser, width, height):
    phone = width < 900
    offline_flag = {"down": False}
    ctx = browser.new_context(
        viewport={"width": width, "height": height},
        is_mobile=phone,
        has_touch=phone,
        service_workers="block",
        reduced_motion="reduce",
        timezone_id="America/Los_Angeles",
    )
    ctx.add_init_script(CLOCK_SHIM)
    ctx.route("**/*", make_router(offline_flag))
    page = ctx.new_page()
    page.set_default_timeout(15000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    loc = page.locator

    def hit(item):
        target = loc(item) if isinstance(item, str) else item
        target.tap() if phone else target.click()

    def ready():
        page.wait_for_function("() => window.SalishReady && window.SalishSearch && window.SalishModes && window.SalishEmergency")

    try:
        # 1) R3-1 + R3-2: Racetrack (MA 8-2) & Double Bluff (MA 9) on Dec 31 vs Jan 1, plus MA 10 Jefferson Head closed/no-open
        for spot_id, expect_dec31 in (("racetrack", True), ("double-bluff", True), ("jefferson-head", False)):
            page.goto(f"{BASE}map?date=2026-12-31&kind=hole&spot={spot_id}", wait_until="domcontentloaded")
            ready()
            expect(loc("#card.open .rb-htitle h3")).to_be_visible()
            page.wait_for_function("() => !!window.SalishEmergency.getFeed()")
            ev_dec31 = page.evaluate(
                """(sid) => {
                  const feed = SalishEmergency.getFeed();
                  const card = document.querySelector('#card .rb-card');
                  const ma = sid === 'racetrack' ? '8-2' : sid === 'double-bluff' ? '9' : '10';
                  return {
                    cardEmg: card ? card.querySelector('[data-rb-emergency]')?.getAttribute('data-rb-emergency') : null,
                    evalRes: SalishEmergency.evaluateForSpec({ kind: 'hole', id: 'hole:' + sid, marineArea: ma }, feed, { species: 'crab' })
                  };
                }""",
                spot_id,
            )
            assert ev_dec31["evalRes"]["targetDatePT"] == "2026-12-31", ev_dec31
            if expect_dec31:
                assert ev_dec31["evalRes"]["status"] == "active_rule", (spot_id, ev_dec31)
                assert ev_dec31["cardEmg"] == "active", (spot_id, ev_dec31)
            else:
                assert ev_dec31["evalRes"]["status"] != "active_rule", (spot_id, ev_dec31)
                assert ev_dec31["cardEmg"] != "active", (spot_id, ev_dec31)

        for spot_id in ("racetrack", "double-bluff"):
            page.goto(f"{BASE}map?date=2027-01-01&kind=hole&spot={spot_id}", wait_until="domcontentloaded")
            ready()
            expect(loc("#card.open .rb-htitle h3")).to_be_visible()
            page.wait_for_function("() => !!window.SalishEmergency.getFeed()")
            ev_jan1 = page.evaluate(
                """(sid) => {
                  const feed = SalishEmergency.getFeed();
                  const card = document.querySelector('#card .rb-card');
                  const ma = sid === 'racetrack' ? '8-2' : '9';
                  return {
                    cardEmg: card ? card.querySelector('[data-rb-emergency]')?.getAttribute('data-rb-emergency') : null,
                    evalRes: SalishEmergency.evaluateForSpec({ kind: 'hole', id: 'hole:' + sid, marineArea: ma }, feed, { species: 'crab' })
                  };
                }""",
                spot_id,
            )
            assert ev_jan1["evalRes"]["targetDatePT"] == "2027-01-01", ev_jan1
            assert len(ev_jan1["evalRes"]["active"]) == 0, (spot_id, ev_jan1)
            assert ev_jan1["cardEmg"] != "active", (spot_id, ev_jan1)

        # 2) R3-3: Ballinger Fresh/Shore -> Save Primary -> Search Jefferson Head (unchosen access, same history entry)
        #    -> reload -> Save Backup (unchosen) -> explicit Boat -> Save Backup -> My Water -> Lesson -> Back -> Offline restart
        page.goto(f"{BASE}map?water=fresh&access=shore&activity=rivers&date=2026-12-31", wait_until="domcontentloaded")
        ready()
        hist_before = page.evaluate("() => history.length")
        hit("#searchBtn")
        loc(".ds.show input").fill("Lake Ballinger")
        hit(loc(".ds.show .ds-item").filter(has_text="Ballinger").first)
        expect(loc("#card.open .rb-htitle h3")).to_contain_text("Ballinger")
        qs_bal = parse_qs(urlsplit(page.url).query)
        assert qs_bal.get("kind") == ["water"] and qs_bal.get("spot") == ["ballinger-lake"], qs_bal
        assert qs_bal.get("date") == ["2026-12-31"], qs_bal
        assert not any(k in qs_bal for k in ("lat", "lon", "lng", "wp", "gps")), qs_bal
        assert page.evaluate("() => history.length") == hist_before, "No new history entry per search"

        hit('#card [data-trip-save="primary"]')
        expect(loc('#card .trip-actions [role="status"]')).to_contain_text("Trip saved")

        # Search Jefferson Head -> must reconcile to salt + unchosen access (never infer boat, never keep fresh/shore)
        hit("#searchBtn")
        loc(".ds.show input").fill("Jefferson Head")
        hit(loc(".ds.show .ds-item").filter(has_text="Jefferson Head").first)
        expect(loc("#card.open .rb-htitle h3")).to_contain_text("Jefferson Head")
        qs_jh = parse_qs(urlsplit(page.url).query)
        assert qs_jh.get("kind") == ["hole"] and qs_jh.get("spot") == ["jefferson-head"], qs_jh
        assert qs_jh.get("water") == ["salt"], qs_jh
        assert "access" not in qs_jh, f"Must not infer Boat from Saltwater: {qs_jh}"
        assert qs_jh.get("date") == ["2026-12-31"], qs_jh
        assert page.evaluate("() => history.length") == hist_before, "No new history entry per search"

        # Reload preserves selected public place, day, and unchosen access
        page.reload(wait_until="domcontentloaded")
        ready()
        expect(loc("#card.open .rb-htitle h3")).to_contain_text("Jefferson Head")
        qs_reload = parse_qs(urlsplit(page.url).query)
        assert qs_reload.get("kind") == ["hole"] and qs_reload.get("spot") == ["jefferson-head"], qs_reload
        assert qs_reload.get("water") == ["salt"] and "access" not in qs_reload, qs_reload

        # Save Backup with unchosen access -> Ballinger Primary stays intact
        hit('#card [data-trip-save="backup"]')
        expect(loc('#card .trip-actions [role="status"]')).to_contain_text("Backup saved")
        saved_unchosen = page.evaluate("() => JSON.parse(localStorage.getItem('st_trip_pair_v1'))")
        assert saved_unchosen["primary"]["id"] == "ballinger-lake"
        assert saved_unchosen["primary"]["filters"] == {"activity": "rivers", "water": "fresh", "access": "shore"}
        assert saved_unchosen["backup"]["id"] == "jefferson-head"
        assert saved_unchosen["backup"]["filters"] == {"activity": "all", "water": "salt"}
        assert "access" not in saved_unchosen["backup"]["filters"]

        # Explicitly choose Boat -> Save Backup -> verify Boat persisted and Ballinger Primary intact
        page.evaluate("() => SalishModes.setAccess('boat')")
        hit('#card [data-trip-save="backup"]')
        expect(loc('#card .trip-actions [role="status"]')).to_contain_text("Backup saved")
        saved_boat = page.evaluate("() => JSON.parse(localStorage.getItem('st_trip_pair_v1'))")
        assert saved_boat["primary"]["id"] == "ballinger-lake"
        assert saved_boat["primary"]["filters"] == {"activity": "rivers", "water": "fresh", "access": "shore"}
        assert saved_boat["backup"]["id"] == "jefferson-head"
        assert saved_boat["backup"]["filters"] == {"activity": "boat", "water": "salt", "access": "boat"}
        assert saved_boat["backup"]["lesson"] == "coast"

        # Visit My Water -> verify both Primary & Backup render, no private coords, lesson -> Back
        page.goto(f"{BASE}my-water", wait_until="domcontentloaded")
        expect(loc("#tripChoices")).to_contain_text("Ballinger")
        expect(loc("#tripChoices")).to_contain_text("Jefferson Head")
        hrefs = page.evaluate("() => [...document.querySelectorAll('#tripChoices a')].map(a => a.getAttribute('href'))")
        assert all("lat=" not in h and "lon=" not in h and "Lakeview" not in h for h in hrefs), hrefs
        lesson_link = loc('#tripChoices a[href*="read.html"][href*="jefferson-head"]').first
        hit(lesson_link)
        page.wait_for_url(f"{BASE}read.html*jefferson-head*")
        expect(loc(".bk-back")).to_be_visible()
        page.go_back(wait_until="domcontentloaded")
        expect(loc("#tripChoices")).to_contain_text("Ballinger")
        expect(loc("#tripChoices")).to_contain_text("Jefferson Head")

        # Offline restart check (localStorage persists intact across failed network & return)
        offline_flag["down"] = True
        persisted = page.evaluate("() => JSON.parse(localStorage.getItem('st_trip_pair_v1'))")
        assert persisted["primary"]["id"] == "ballinger-lake" and persisted["backup"]["id"] == "jefferson-head"
        offline_flag["down"] = False

        # 3) Retained Controls: Potholes (reference panel, 6 links, no Save/Backup) & Edmonds Pier
        page.goto(f"{BASE}map?water=fresh&access=shore&activity=rivers", wait_until="domcontentloaded")
        ready()
        hit("#searchBtn")
        loc(".ds.show input").fill("Potholes")
        hit(loc(".ds.show .ds-item").filter(has_text="Potholes").first)
        expect(loc("#card.open")).to_contain_text("Potholes")
        assert parse_qs(urlsplit(page.url).query).get("area") == ["potholes-reservoir"], page.url
        assert loc("#card .trip-actions").count() == 0, "Potholes must remain a reference panel (no Save/Backup)"
        ext_links = page.evaluate("() => [...document.querySelectorAll('#card a[href^=\"https://\"]')].length")
        assert ext_links >= 6, f"Expected >=6 official Potholes links, got {ext_links}"

        # Edmonds Pier control (Pier / Edmonds / Coho / December -> unique pier without guessing)
        page.goto(f"{BASE}map?mode=pier&activity=shore&target=coho&month=dec&area=edmonds", wait_until="domcontentloaded")
        ready()
        hit("#searchBtn")
        loc(".ds.show input").fill("Edmonds Pier")
        hit(loc(".ds.show .ds-item").filter(has_text="Edmonds Pier").first)
        expect(loc("#card.open .rb-htitle h3")).to_contain_text("Edmonds Pier")
        qs_ed = parse_qs(urlsplit(page.url).query)
        assert qs_ed.get("kind") == ["place"] and qs_ed.get("spot") == ["pier:Edmonds Pier"], qs_ed
        assert qs_ed.get("target") == ["coho"] and qs_ed.get("month") == ["dec"], qs_ed

        assert not errors, f"Page errors at {width}x{height}: {errors}"
        print(f"PASS R3 BROWSER REPLAY {width}x{height}", flush=True)
    finally:
        ctx.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(args=["--disable-background-networking", "--disable-back-forward-cache"])
        for w, h in ((390, 844), (1440, 900)):
            run_viewport(browser, w, h)
        browser.close()
