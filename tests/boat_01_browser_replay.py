#!/usr/bin/env python3
"""Offline ST29-289-BOAT-01 browser replay at 390x844 and 1440x900.

Zero live network requests: intercepts every request via Playwright route(),
serves local site/ assets only, simulates cached Service Worker shell responses
from site/sw.js during offline reload checks, and synthesizes
data/emergency_rules.json in-memory from the 3 frozen official offline fixtures
in ../fixtures (or ST29_FIXTURES_DIR):
  - wdfw-emergency-rules-rss-20261229T2315Z.xml
  - 26-20-034.htm (WSR 26-20-034 / Order 26-208)
  - 26-21-018.htm (WSR 26-21-018 / Order 26-224)

Runs sequentially in one Chromium instance across 390x844 and 1440x900 to
respect SW-04 RAM limits.
"""
import datetime as dt
import hashlib
import json
import os
import re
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


def load_sw_cached_paths():
    """Extract cached FILES and OPTIONAL_SHELL relative paths from site/sw.js (read-only)."""
    src = (SITE / "sw.js").read_text(encoding="utf-8")
    cached = set()
    for name in ("FILES", "OPTIONAL_SHELL"):
        m = re.search(rf"const\s+{name}\s*=\s*\[(.*?)\];", src, re.S)
        assert m, f"Could not read {name} from site/sw.js"
        for entry in re.findall(r'"\.\/([^"]+)"', m.group(1)):
            cached.add(entry)
    return cached


SW_CACHED_FILES = load_sw_cached_paths()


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
    wsr20 = fer.parse_wsr_html((FIXTURES / "26-20-034.htm").read_text(encoding="utf-8"))
    wsr21 = fer.parse_wsr_html((FIXTURES / "26-21-018.htm").read_text(encoding="utf-8"))
    assert len(rows) == 30
    assert wsr20["wsr_number"] == "26-20-034"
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


def build_offline_predictions():
    """Deterministic offline NOAA prediction fixture covering CAPTURE_ISO +/- 12h."""
    base = dt.datetime(2026, 12, 29, 23, 30, 0, tzinfo=dt.timezone.utc)
    iso = lambda delta_m: (base + dt.timedelta(minutes=delta_m)).strftime("%Y-%m-%dT%H:%M:%SZ")
    series_kt = [[iso(m), round(0.9 * (1 if m < 0 else -1 if m > 60 else 0.2), 2)] for m in range(-360, 420, 30)]
    events = [
        {"type": "flood", "time_utc": iso(-180), "speed_kt": 1.1},
        {"type": "slack", "time_utc": iso(30), "label": "before ebb", "win_start_utc": iso(0), "win_end_utc": iso(60)},
        {"type": "ebb", "time_utc": iso(210), "speed_kt": 1.2},
        {"type": "slack", "time_utc": iso(390), "label": "before flood", "win_start_utc": iso(360), "win_end_utc": iso(420)},
    ]
    tide_series = [[iso(m), round(6.0 + 3.0 * (m / 360.0), 2)] for m in range(-360, 420, 30)]
    tide_events = [
        {"type": "low", "time_utc": iso(-180), "height_ft_mllw": 2.4},
        {"type": "high", "time_utc": iso(180), "height_ft_mllw": 10.6},
    ]
    return {
        "generated_utc": CAPTURE_ISO,
        "currents": {
            "PUG1509": {
                "status": "ok",
                "station_id": "PUG1509",
                "spot": "Jefferson Head",
                "station_name": "Point Jefferson, East of",
                "lat": 47.744469,
                "lon": -122.468018,
                "depth_ft": 15,
                "flood_dir_deg": 217,
                "ebb_dir_deg": 31,
                "events": events,
                "series_kt": series_kt,
            }
        },
        "tides": {
            "9447130": {
                "status": "ok",
                "station_id": "9447130",
                "name": "Seattle",
                "lat": 47.6026,
                "lon": -122.3393,
                "events": tide_events,
                "series_ft": tide_series,
            }
        },
    }


EMERGENCY_JSON = build_offline_emergency_feed()
PREDICTIONS_JSON = build_offline_predictions()

LIVE_ONLY_FEEDS = {
    "data/boot.json",
    "data/predictions.json",
    "data/emergency_rules.json",
    "data/shellfish.json",
    "data/shellfish_zones.geojson",
    "data/live_obs.json",
    "data/stocking.json",
}


def make_router(state):
    def serve(route):
        url = route.request.url
        cors = {"access-control-allow-origin": "*"}
        if state["offline"]:
            if not url.startswith(BASE) or route.request.method != "GET":
                return route.abort("internetdisconnected")
            rel = urlsplit(url).path[len("/SalishTides/"):] or "index.html"
            if rel in LIVE_ONLY_FEEDS:
                return route.abort("internetdisconnected")
            target_rel = rel if Path(rel).suffix else f"{rel}.html"
            if target_rel in SW_CACHED_FILES:
                path = (SITE / target_rel).resolve()
                if path.is_relative_to(SITE) and path.is_file():
                    return route.fulfill(
                        path=path,
                        headers={"x-st-from-cache": "1", "X-Salish-Cached": "1"},
                    )
            return route.abort("internetdisconnected")

        if url == "https://tiles.openfreemap.org/planet":
            return route.fulfill(
                json={"tilejson": "3.0.0", "tiles": ["https://tiles.openfreemap.org/mock/{z}/{x}/{y}.pbf"], "minzoom": 0, "maxzoom": 14},
                headers=cors,
            )
        if not url.startswith(BASE) or route.request.method != "GET":
            return route.fulfill(status=204, body=b"", headers=cors)
        rel = urlsplit(url).path[len("/SalishTides/"):] or "index.html"
        if rel == "data/places.geojson" and state.get("hold_places"):
            state["held_places"].append(route)
            return
        if rel == "data/emergency_rules.json":
            return route.fulfill(json=EMERGENCY_JSON)
        if rel == "data/boot.json":
            payload = json.loads((SITE / rel).read_text(encoding="utf-8"))
            payload["available_feeds"] = ["predictions.json", "emergency_rules.json"]
            return route.fulfill(json=payload)
        if rel == "data/predictions.json":
            return route.fulfill(json=PREDICTIONS_JSON)
        path = (SITE / rel).resolve()
        if not path.suffix:
            path = path.with_suffix(".html")
        if path.is_relative_to(SITE) and path.is_file() and path.suffix != ".pmtiles":
            return route.fulfill(path=path)
        return route.fulfill(status=404, body="")

    return serve


CLOCK_AND_OFFLINE_SHIM = f"""
(() => {{
  const fixed = {CAPTURE_MS};
  const OrigDate = Date;
  class FrozenDate extends OrigDate {{
    constructor(...args) {{ super(...(args.length ? args : [fixed])); }}
    static now() {{ return fixed; }}
  }}
  window.Date = FrozenDate;
  try {{
    Object.defineProperty(Navigator.prototype, 'onLine', {{
      get() {{
        try {{ return sessionStorage.getItem('__st_test_offline') !== '1'; }}
        catch {{ return true; }}
      }},
      configurable: true
    }});
  }} catch {{}}
}})();
"""


def new_offline_context(browser, width, height, router_state):
    phone = width < 900
    ctx = browser.new_context(
        viewport={"width": width, "height": height},
        is_mobile=phone,
        has_touch=phone,
        service_workers="block",
        reduced_motion="reduce",
        timezone_id="America/Los_Angeles",
    )
    ctx.add_init_script(CLOCK_AND_OFFLINE_SHIM)
    ctx.route("**/*", make_router(router_state))
    return ctx


def run_viewport(browser, width, height):
    phone = width < 900
    router_state = {"offline": False, "hold_places": False, "held_places": []}
    ctx = new_offline_context(browser, width, height, router_state)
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

    def choose_filter(kind, value):
        """Interact ONLY through the real visible UI controls (pills at 1440px, <select> at 390px)."""
        if phone:
            sel = loc("#stModes .stm-sel")
            expect(sel).to_be_visible()
            opt_val = "rivers" if (kind == "water" and value == "fresh") else value
            sel.select_option(opt_val)
        else:
            if kind == "water":
                hit(f'#stModes .stm-waters [data-water="{value}"]')
            else:
                hit(f'#stModes .stm-acts [data-activity="{value}"]')

    def search_and_pick(query_text, item_filter_text):
        hit("#searchBtn")
        expect(loc(".ds.show input")).to_be_visible()
        loc(".ds.show input").fill(query_text)
        hit(loc(".ds.show .ds-item").filter(has_text=item_filter_text).first)

    try:
        # =====================================================================
        # (a) Save Lake Ballinger Fresh/Shore as Primary
        # =====================================================================
        page.goto(f"{BASE}map?water=fresh&access=shore&activity=rivers&date=2026-12-31", wait_until="domcontentloaded")
        ready()
        search_and_pick("Lake Ballinger", "Ballinger")
        expect(loc("#card.open .rb-htitle h3")).to_contain_text("Ballinger")
        hit('#card [data-trip-save="primary"]')
        expect(loc('#card .trip-actions [role="status"]')).to_contain_text("Trip saved")
        saved_primary = page.evaluate("() => JSON.parse(localStorage.getItem('st_trip_pair_v1'))")
        assert saved_primary["primary"]["id"] == "ballinger-lake", saved_primary
        assert saved_primary["primary"]["filters"] == {"activity": "rivers", "water": "fresh", "access": "shore"}, saved_primary

        # =====================================================================
        # (b) Search Jefferson Head (unchosen access) -> choose Boat via REAL control
        #     -> address bar preserves kind+spot+date+water+access BEFORE any Save
        #     -> clean fresh browser context reload preserves Jefferson Head + Boat!
        # =====================================================================
        search_and_pick("Jefferson Head", "Named hole")
        expect(loc("#card.open .rb-htitle h3")).to_contain_text("Jefferson Head")
        qs_unchosen = parse_qs(urlsplit(page.url).query)
        assert qs_unchosen.get("kind") == ["hole"] and qs_unchosen.get("spot") == ["jefferson-head"], qs_unchosen
        assert qs_unchosen.get("water") == ["salt"] and "access" not in qs_unchosen, qs_unchosen
        assert qs_unchosen.get("date") == ["2026-12-31"], qs_unchosen
        expect(loc('#card .rb-reading')).to_have_attribute("data-rb-chapter", "salt")

        if phone:
            sel = loc("#stModes .stm-sel")
            expect(sel).to_be_visible()
            box = sel.bounding_box()
            assert box and box["height"] >= 44, f"Mobile select must be >=44px tall, got {box}"
            assert sel.input_value() == "summary", f"Expected summary selected on Salt+All, got {sel.input_value()}"
            aria = sel.get_attribute("aria-label") or ""
            assert "Water and access." in aria and "Salt" in aria, aria
            sel.select_option("boat")
            assert "Salt · Boat" in (sel.get_attribute("aria-label") or ""), sel.get_attribute("aria-label")
        else:
            boat_pill = loc('#stModes .stm-acts [data-activity="boat"]')
            expect(boat_pill).to_be_visible()
            expect(loc('#stModes .stm-acts [data-activity="all"]')).to_have_attribute("aria-checked", "true")
            hit(boat_pill)
            expect(boat_pill).to_have_attribute("aria-checked", "true")
            expect(boat_pill).to_have_attribute("tabindex", "0")

        boat_url = page.url
        qs_boat = parse_qs(urlsplit(boat_url).query)
        assert qs_boat.get("kind") == ["hole"] and qs_boat.get("spot") == ["jefferson-head"], qs_boat
        assert qs_boat.get("water") == ["salt"] and qs_boat.get("access") == ["boat"], qs_boat
        assert qs_boat.get("activity") == ["boat"] and qs_boat.get("date") == ["2026-12-31"], qs_boat
        expect(loc("#card.open .rb-htitle h3")).to_contain_text("Jefferson Head")
        expect(loc('#card .rb-reading')).to_have_attribute("data-rb-chapter", "coast")
        assert "#ch-coast" in (loc('#card .rb-reading').get_attribute("href") or "")

        # Clean fresh browser context reload (empty localStorage, empty sessionStorage, fresh history.state!)
        clean_ctx = new_offline_context(browser, width, height, {"offline": False, "hold_places": False, "held_places": []})
        try:
            clean_page = clean_ctx.new_page()
            clean_page.set_default_timeout(15000)
            clean_errors = []
            clean_page.on("pageerror", lambda e: clean_errors.append(str(e)))
            clean_page.goto(boat_url, wait_until="domcontentloaded")
            clean_page.wait_for_function("() => window.SalishReady && window.SalishModes")
            expect(clean_page.locator("#card.open .rb-htitle h3")).to_contain_text("Jefferson Head")
            clean_qs = parse_qs(urlsplit(clean_page.url).query)
            assert clean_qs.get("kind") == ["hole"] and clean_qs.get("spot") == ["jefferson-head"], clean_qs
            assert clean_qs.get("water") == ["salt"] and clean_qs.get("access") == ["boat"], clean_qs
            assert clean_qs.get("date") == ["2026-12-31"], clean_qs
            clean_modes = clean_page.evaluate("() => SalishModes.get()")
            assert clean_modes["water"] == "salt" and clean_modes["access"] == "boat", clean_modes
            assert not clean_errors, clean_errors
        finally:
            clean_ctx.close()

        # =====================================================================
        # (c) Same-session reload before Save -> Back/Forward -> Primary intact
        #     -> Save Backup (unchosen vs Boat) -> #ch-coast lesson -> return
        #     -> My Water -> REAL offline reload (cached SW shell + blocked feeds)
        # =====================================================================
        page.reload(wait_until="domcontentloaded")
        ready()
        expect(loc("#card.open .rb-htitle h3")).to_contain_text("Jefferson Head")
        qs_same_reload = parse_qs(urlsplit(page.url).query)
        assert qs_same_reload.get("kind") == ["hole"] and qs_same_reload.get("spot") == ["jefferson-head"], qs_same_reload
        assert qs_same_reload.get("access") == ["boat"] and qs_same_reload.get("water") == ["salt"], qs_same_reload

        # Back to unchosen-access Jefferson Head -> card stays open, lesson returns to #ch-salt, Save Backup (unchosen)
        page.go_back()
        page.wait_for_function("() => !new URLSearchParams(location.search).has('access')")
        expect(loc("#card.open .rb-htitle h3")).to_contain_text("Jefferson Head")
        expect(loc('#card .rb-reading')).to_have_attribute("data-rb-chapter", "salt")
        hit('#card [data-trip-save="backup"]')
        page.wait_for_function(
            "() => { const p = JSON.parse(localStorage.getItem('st_trip_pair_v1') || '{}'); return p.backup?.id === 'jefferson-head' && !p.backup?.filters?.access; }"
        )
        saved_unchosen = page.evaluate("() => JSON.parse(localStorage.getItem('st_trip_pair_v1'))")
        assert saved_unchosen["primary"]["id"] == "ballinger-lake"
        assert saved_unchosen["primary"]["filters"] == {"activity": "rivers", "water": "fresh", "access": "shore"}
        assert saved_unchosen["backup"]["filters"] == {"activity": "all", "water": "salt"}
        assert saved_unchosen["backup"]["lesson"] == "salt"

        # Forward to explicit-Boat Jefferson Head -> card stays open, lesson syncs to #ch-coast, Save Backup (Boat)
        page.go_forward()
        page.wait_for_function("() => new URLSearchParams(location.search).get('access') === 'boat'")
        expect(loc("#card.open .rb-htitle h3")).to_contain_text("Jefferson Head")
        expect(loc('#card .rb-reading')).to_have_attribute("data-rb-chapter", "coast")
        hit('#card [data-trip-save="backup"]')
        page.wait_for_function(
            "() => { const p = JSON.parse(localStorage.getItem('st_trip_pair_v1') || '{}'); return p.backup?.filters?.access === 'boat'; }"
        )
        saved_boat = page.evaluate("() => JSON.parse(localStorage.getItem('st_trip_pair_v1'))")
        assert saved_boat["primary"]["id"] == "ballinger-lake"
        assert saved_boat["primary"]["filters"] == {"activity": "rivers", "water": "fresh", "access": "shore"}
        assert saved_boat["backup"]["filters"] == {"activity": "boat", "water": "salt", "access": "boat"}
        assert saved_boat["backup"]["lesson"] == "coast"

        # Keyboard Boat activation check at desktop (focus + Space/Enter) and mobile ArrowDown check
        if not phone:
            page.go_back()
            page.wait_for_function("() => !new URLSearchParams(location.search).has('access')")
            boat_pill = loc('#stModes .stm-acts [data-activity="boat"]')
            boat_pill.focus()
            page.keyboard.press("Space")
            page.wait_for_function("() => new URLSearchParams(location.search).get('access') === 'boat'")
            assert parse_qs(urlsplit(page.url).query).get("spot") == ["jefferson-head"]
        else:
            page.go_back()
            page.wait_for_function("() => !new URLSearchParams(location.search).has('access')")
            sel = loc("#stModes .stm-sel")
            assert sel.input_value() == "summary"
            sel.focus()
            page.keyboard.press("ArrowDown")
            page.wait_for_function("() => document.querySelector('#stModes .stm-sel')?.value !== 'summary'")
            assert sel.input_value() != "salt", "ArrowDown must not loop back onto Salt"

        # Visit My Water -> verify both Primary & Backup render, #ch-coast lesson link, zero coords -> Lesson -> Back
        page.goto(f"{BASE}my-water", wait_until="domcontentloaded")
        expect(loc("#tripChoices")).to_contain_text("Ballinger")
        expect(loc("#tripChoices")).to_contain_text("Jefferson Head")
        hrefs = page.evaluate("() => [...document.querySelectorAll('#tripChoices a')].map(a => a.getAttribute('href') || '')")
        assert all("lat=" not in h and "lon=" not in h and "47." not in h and "122." not in h for h in hrefs), hrefs
        lesson_link = loc('#tripChoices a[href*="read.html"][href*="jefferson-head"][href*="#ch-coast"]').first
        expect(lesson_link).to_be_visible()
        hit(lesson_link)
        page.wait_for_url(f"{BASE}read.html*jefferson-head*#ch-coast")
        expect(loc(".bk-back")).to_be_visible()
        page.go_back(wait_until="domcontentloaded")
        expect(loc("#tripChoices")).to_contain_text("Ballinger")
        expect(loc("#tripChoices")).to_contain_text("Jefferson Head")

        # REAL offline reload (cached SW shell served with x-st-from-cache: 1, live feeds aborted, navigator.onLine=false)
        router_state["offline"] = True
        page.evaluate("() => sessionStorage.setItem('__st_test_offline', '1')")
        page.reload(wait_until="domcontentloaded")
        assert page.evaluate("() => navigator.onLine") is False, "navigator.onLine must be false during offline reload"
        expect(loc("#tripChoices")).to_contain_text("Ballinger")
        expect(loc("#tripChoices")).to_contain_text("Jefferson Head")
        mw_text = loc("#tripChoices").inner_text()
        assert "WDFW emergency rule active" not in mw_text, f"Offline My Water must fail closed: {mw_text}"

        page.goto(f"{BASE}read.html?from_map=1&spot=hole:jefferson-head&date=2026-12-31&activity=boat&water=salt&access=boat#ch-coast", wait_until="domcontentloaded")
        expect(loc(".bk-back")).to_be_visible()

        page.goto(f"{BASE}map?date=2026-12-31&kind=hole&spot=racetrack", wait_until="domcontentloaded")
        ready()
        expect(loc("#card.open .rb-htitle h3")).to_contain_text("Racetrack")
        page.wait_for_timeout(200)
        assert loc('#card [data-rb-emergency="active"]').count() == 0, "Offline map Recon card must fail closed (no active notice)"

        router_state["offline"] = False
        page.evaluate("() => sessionStorage.removeItem('__st_test_offline')")

        # =====================================================================
        # (d) Close card (Escape & .card-ctrls .x -> focus returns to #searchBtn)
        #     then click Boat (must NOT reopen card or resurrect kind/spot)
        #     + Incompatible filter (Fresh & Shore on Jefferson Head) closes card & clears kind/spot
        # =====================================================================
        page.goto(f"{BASE}map?water=salt&activity=all&date=2026-12-31", wait_until="domcontentloaded")
        ready()
        search_and_pick("Jefferson Head", "Named hole")
        expect(loc("#card.open .rb-htitle h3")).to_contain_text("Jefferson Head")
        page.keyboard.press("Escape")
        assert page.evaluate("() => document.activeElement?.id") == "searchBtn", "Escape from card must return focus to #searchBtn, never body"
        # Immediately choose Boat (within <260ms close fade!) -> must NOT resurrect kind/spot or reopen card
        choose_filter("activity", "boat")
        page.wait_for_timeout(350)
        expect(loc("#card")).to_be_hidden()
        qs_after_close_boat = parse_qs(urlsplit(page.url).query)
        assert "spot" not in qs_after_close_boat and "kind" not in qs_after_close_boat, qs_after_close_boat

        # Repeat with .card-ctrls .x button close
        search_and_pick("Jefferson Head", "Named hole")
        expect(loc("#card.open .rb-htitle h3")).to_contain_text("Jefferson Head")
        hit("#card .card-ctrls .x")
        assert page.evaluate("() => document.activeElement?.id") == "searchBtn", "Closing card via .x must return focus to #searchBtn"
        choose_filter("activity", "boat")
        page.wait_for_timeout(350)
        expect(loc("#card")).to_be_hidden()
        assert "spot" not in parse_qs(urlsplit(page.url).query)

        # Incompatible filters on boat-only Jefferson Head: Fresh AND Shore both close card & clear kind/spot
        for filt_kind, filt_val in (("water", "fresh"), ("activity", "shore")):
            search_and_pick("Jefferson Head", "Named hole")
            expect(loc("#card.open .rb-htitle h3")).to_contain_text("Jefferson Head")
            choose_filter(filt_kind, filt_val)
            expect(loc("#card")).to_be_hidden()
            qs_incompat = parse_qs(urlsplit(page.url).query)
            assert "spot" not in qs_incompat and "kind" not in qs_incompat, (filt_val, qs_incompat)

        # =====================================================================
        # (e) Delayed catalog response yields to newer filter/close
        # =====================================================================
        router_state["held_places"].clear()
        router_state["hold_places"] = True
        page.goto(f"{BASE}map?water=salt&activity=all&date=2026-12-31", wait_until="domcontentloaded")
        ready()
        page.wait_for_function("() => !!window.SalishPlaces")
        page.evaluate("() => { window.SalishPlaces.openById('pier:Edmonds Pier'); }")
        for _ in range(40):
            if router_state["held_places"]:
                break
            page.wait_for_timeout(50)
        assert len(router_state["held_places"]) >= 1, "Expected held places.geojson request"
        # User chooses Boat before delayed places.geojson arrives -> cancels pending lookup!
        choose_filter("activity", "boat")
        router_state["hold_places"] = False
        while router_state["held_places"]:
            router_state["held_places"].pop(0).fulfill(path=SITE / "data/places.geojson")
        page.wait_for_timeout(350)
        expect(loc("#card")).to_be_hidden()
        assert "Edmonds" not in page.url and "spot" not in parse_qs(urlsplit(page.url).query), page.url

        # =====================================================================
        # (f) Private marker/waypoint after public place clears kind/spot, strips #wp=, zero coords in URL/links
        # =====================================================================
        page.evaluate(
            """() => localStorage.setItem('st-waypoints', JSON.stringify([
              { id: 'wp-secret-1', name: 'Secret Cove', lat: 47.74512, lon: -122.49123, t: '2026-12-29T20:00:00Z' }
            ]))"""
        )
        page.goto(f"{BASE}map?date=2026-12-31&kind=hole&spot=jefferson-head", wait_until="domcontentloaded")
        ready()
        expect(loc("#card.open .rb-htitle h3")).to_contain_text("Jefferson Head")
        page.wait_for_selector(".wp-pin", state="attached")
        loc(".wp-pin").first.click(force=True)
        expect(loc("#card.open")).to_contain_text("Secret Cove")
        qs_wp = parse_qs(urlsplit(page.url).query)
        assert "spot" not in qs_wp and "kind" not in qs_wp, f"Private waypoint must clear public spot/kind: {qs_wp}"
        assert "#wp=" not in page.url and "47.745" not in page.url and "122.491" not in page.url, page.url

        # Direct #wp= hash visit also strips #wp= from location.hash
        page.goto(f"{BASE}map?date=2026-12-31&kind=hole&spot=jefferson-head#wp=wp-secret-1", wait_until="domcontentloaded")
        ready()
        page.wait_for_function("() => !location.hash.startsWith('#wp=')")
        assert "#wp=" not in page.url, page.url
        page.evaluate("() => localStorage.removeItem('st-waypoints')")

        # =====================================================================
        # (g) Search public current station (PUG1509) after lake (Ballinger) AND after hole (Jefferson Head)
        # =====================================================================
        page.goto(f"{BASE}map?water=fresh&access=shore&activity=rivers&date=2026-12-31&kind=water&spot=ballinger-lake", wait_until="domcontentloaded")
        ready()
        page.wait_for_function("() => !!window.SalishPredictions?.currents?.PUG1509")
        expect(loc("#card.open .rb-htitle h3")).to_contain_text("Ballinger")
        search_and_pick("PUG1509", "Current station")
        expect(loc("#card.open")).to_contain_text("NOAA CO-OPS")
        qs_st_lake = parse_qs(urlsplit(page.url).query)
        assert qs_st_lake.get("kind") == ["station"] and qs_st_lake.get("spot") == ["PUG1509"], qs_st_lake
        assert qs_st_lake.get("water") == ["salt"], qs_st_lake

        # Station after hole (Jefferson Head)
        search_and_pick("Jefferson Head", "Named hole")
        expect(loc('#card.open [data-recon-brief="hole"] .rb-htitle h3')).to_contain_text("Jefferson Head")
        search_and_pick("PUG1509", "Current station")
        expect(loc("#card.open")).to_contain_text("NOAA CO-OPS")
        qs_st_hole = parse_qs(urlsplit(page.url).query)
        assert qs_st_hole.get("kind") == ["station"] and qs_st_hole.get("spot") == ["PUG1509"], qs_st_hole

        # =====================================================================
        # (h) BOTH Recon notice card branches across impossible, malformed, empty,
        #     duplicate, absent, and valid (Dec 31 & Jan 1) dates
        # =====================================================================
        bad_date_queries = [
            ("impossible", "date=2026-02-30", "2026-02-30"),
            ("malformed", "date=bad%3Cscript%3E", "bad<script>"),
            ("empty", "date=", None),
            ("duplicate", "date=2026-12-31&date=2027-01-01", "2027-01-01"),
        ]
        for label, dqs, forbidden_echo in bad_date_queries:
            for branch_qs, expected_name in (
                ("kind=hole&spot=racetrack", "Racetrack"),
                ("kind=place&spot=pier%3AEdmonds+Pier", "Edmonds Pier"),
            ):
                page.goto(f"{BASE}map?{dqs}&{branch_qs}", wait_until="domcontentloaded")
                ready()
                page.wait_for_function("() => !!window.SalishEmergency.getFeed()")
                expect(loc("#card.open .rb-htitle h3")).to_contain_text(expected_name)
                qs_bad = parse_qs(urlsplit(page.url).query)
                assert qs_bad.get("date_status") == ["unverified"] and "date" not in qs_bad, (label, branch_qs, qs_bad)
                unv_banner = loc('#card.open [data-rb-emergency="unverified"][role="status"]').first
                expect(unv_banner).to_be_visible()
                expect(unv_banner).to_contain_text("Trip date is invalid or unverified")
                assert loc('#card.open [data-rb-emergency="active"]').count() == 0, (label, branch_qs)
                card_txt = loc("#card.open").inner_text()
                if forbidden_echo:
                    assert forbidden_echo not in card_txt, (label, forbidden_echo, card_txt)

        # Bad date stays visibly unverified through later Boat URL rewrite AND Trip Save fails closed!
        page.goto(f"{BASE}map?date=2026-02-30&kind=hole&spot=racetrack", wait_until="domcontentloaded")
        ready()
        page.wait_for_function("() => !!window.SalishEmergency.getFeed()")
        expect(loc("#card.open .rb-htitle h3")).to_contain_text("Racetrack")
        choose_filter("activity", "boat")
        qs_bad_boat = parse_qs(urlsplit(page.url).query)
        assert qs_bad_boat.get("spot") == ["racetrack"] and qs_bad_boat.get("date_status") == ["unverified"], qs_bad_boat
        expect(loc('#card.open [data-rb-emergency="unverified"]')).to_be_visible()
        before_bad_save = page.evaluate("() => localStorage.getItem('st_trip_pair_v1')")
        hit('#card [data-trip-save="backup"]')
        expect(loc('#card .trip-actions [role="status"]')).to_contain_text("Trip date is unverified")
        assert page.evaluate("() => localStorage.getItem('st_trip_pair_v1')") == before_bad_save

        # Absent date (true no-date visit) keeps neither date nor date_status and uses clock day (2026-12-29)
        page.goto(f"{BASE}map?kind=hole&spot=racetrack", wait_until="domcontentloaded")
        ready()
        page.wait_for_function("() => !!window.SalishEmergency.getFeed()")
        expect(loc("#card.open .rb-htitle h3")).to_contain_text("Racetrack")
        qs_abs = parse_qs(urlsplit(page.url).query)
        assert "date" not in qs_abs and "date_status" not in qs_abs, qs_abs
        abs_day = page.evaluate("() => SalishEmergency.resolveTripDate(null, { useContext: true }).date")
        assert abs_day == "2026-12-29", abs_day

        # Valid dates (2026-12-31 active vs 2027-01-01 expired) on BOTH Recon branches
        for day, expect_active in (("2026-12-31", True), ("2027-01-01", False)):
            for branch_qs, expected_name in (
                ("kind=hole&spot=racetrack", "Racetrack"),
                ("kind=place&spot=pier%3AEdmonds+Pier", "Edmonds Pier"),
            ):
                page.goto(f"{BASE}map?date={day}&{branch_qs}", wait_until="domcontentloaded")
                ready()
                page.wait_for_function("() => !!window.SalishEmergency.getFeed()")
                expect(loc("#card.open .rb-htitle h3")).to_contain_text(expected_name)
                if expect_active:
                    expect(loc('#card.open [data-rb-emergency="active"]').first).to_be_visible()
                else:
                    assert loc('#card.open [data-rb-emergency="active"]').count() == 0, (day, branch_qs)

        # =====================================================================
        # (i) Automatic Home (/) -> Pier / Edmonds / Coho / December -> Chart
        #     WITHOUT manual Search -> auto-opens pier:Edmonds Pier!
        # =====================================================================
        page.goto(BASE, wait_until="domcontentloaded")
        page.wait_for_function("() => !!window.SalishPlan")
        expect(loc("#planMode")).to_be_visible()
        loc("#planTarget").select_option("coho")
        loc("#planMonth").select_option("dec")
        loc("#planArea").select_option("edmonds")
        loc("#planMode").select_option("pier")
        plan_href = loc("#planMap").get_attribute("href") or ""
        plan_qs = parse_qs(urlsplit(plan_href).query)
        assert plan_qs.get("mode") == ["pier"] and plan_qs.get("area") == ["edmonds"], plan_href
        assert plan_qs.get("target") == ["coho"] and plan_qs.get("month") == ["dec"], plan_href
        hit("#planMap")
        page.wait_for_url(f"{BASE}map*")
        ready()
        expect(loc("#card.open .rb-htitle h3")).to_contain_text("Edmonds Pier")
        qs_auto = parse_qs(urlsplit(page.url).query)
        assert qs_auto.get("kind") == ["place"] and qs_auto.get("spot") == ["pier:Edmonds Pier"], qs_auto
        assert qs_auto.get("mode") == ["pier"] and qs_auto.get("area") == ["edmonds"], qs_auto
        assert qs_auto.get("target") == ["coho"] and qs_auto.get("month") == ["dec"], qs_auto

        # =====================================================================
        # (j) Potholes reference panel (6+ official links, zero Save/Backup, cleared on Close)
        #     + Unique accessible names check (zero generic "Map marker")
        # =====================================================================
        page.goto(f"{BASE}map?water=fresh&access=shore&activity=rivers", wait_until="domcontentloaded")
        ready()
        search_and_pick("Potholes", "Potholes")
        expect(loc("#card.open")).to_contain_text("Potholes")
        assert parse_qs(urlsplit(page.url).query).get("area") == ["potholes-reservoir"], page.url
        assert loc("#card .trip-actions").count() == 0, "Potholes must remain reference-only (zero Save/Backup)"
        ext_links = page.evaluate("() => [...document.querySelectorAll('#card a[href^=\"https://\"]')].length")
        assert ext_links >= 6, f"Expected >=6 official Potholes links, got {ext_links}"
        hit("#card .card-ctrls .x")
        expect(loc("#card")).to_be_hidden()
        assert "area" not in parse_qs(urlsplit(page.url).query), f"Closing Potholes must clear area: {page.url}"

        # Accessible names check on pins & controls (zero generic "Map marker", non-empty labels, no coord leaks)
        a11y_audit = page.evaluate(
            """() => {
              const bad = [];
              const seen = new Map();
              document.querySelectorAll('.maplibregl-marker button, .maplibregl-marker[aria-label], #stModes button, #stModes select').forEach(el => {
                const cs = getComputedStyle(el);
                if (el.hidden || cs.display === 'none' || cs.visibility === 'hidden') return;
                const label = (el.getAttribute('aria-label') || el.textContent || '').trim();
                if (!label || label === 'Map marker') bad.push({ tag: el.tagName, cls: el.className, label });
                if (/\\b4[678]\\.\\d{3,}|-12[1234]\\.\\d{3,}/.test(label)) bad.push({ coordLeak: label });
                if (el.closest('.maplibregl-marker')) {
                  seen.set(label, (seen.get(label) || 0) + 1);
                }
              });
              const dupPins = [...seen.entries()].filter(([, n]) => n > 1);
              return { bad, dupPins };
            }"""
        )
        assert not a11y_audit["bad"], f"Accessibility label issues at {width}x{height}: {a11y_audit['bad']}"
        assert not a11y_audit["dupPins"], f"Duplicate pin labels at {width}x{height}: {a11y_audit['dupPins']}"

        assert not errors, f"Page errors at {width}x{height}: {errors}"
        print(f"PASS BOAT-01 BROWSER REPLAY {width}x{height}", flush=True)
    finally:
        ctx.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(args=["--disable-background-networking", "--disable-back-forward-cache"])
        for w, h in ((390, 844), (1440, 900)):
            run_viewport(browser, w, h)
        browser.close()
