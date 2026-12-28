"""Drive actual site controls in isolated Chromium. No account, geolocation or live external feeds."""
import json
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect
from datetime import datetime, timedelta, timezone

held = []
site = Path(__file__).resolve().parents[1] / "site"
base = "https://salish.test/SalishTides/"


def serve(route):
    url = route.request.url
    cors = {"access-control-allow-origin": "*"}
    if url == "https://tiles.openfreemap.org/planet":
        return route.fulfill(json={"tilejson": "3.0.0", "tiles": ["https://tiles.openfreemap.org/mock/{z}/{x}/{y}.pbf"],
                                   "minzoom": 0, "maxzoom": 14}, headers=cors)
    if url.startswith("https://tiles.openfreemap.org/"):
        if url.endswith(".json"):
            return route.fulfill(json={}, headers=cors)
        return route.fulfill(status=204, body=b"", headers=cors)
    if not url.startswith(base):
        return route.fulfill(status=503, body="", headers=cors)
    rel = urlsplit(url).path[len("/SalishTides/"):] or "index.html"
    # Deploy-time files are not in git. Keep fixtures local to this intercepted test origin.
    if rel == "data/boot.json":
        payload = json.loads((site / rel).read_text(encoding="utf-8"))
        payload["available_feeds"] = ["predictions.json", "stocking.json", "shellfish_zones.geojson"]
        return route.fulfill(json=payload)
    if rel == "data/stocking.json":
        return route.fulfill(json={"status": "ok", "waters": []})
    if rel == "data/shellfish_zones.geojson":
        return route.fulfill(json={"type": "FeatureCollection", "features": []})
    if rel == "data/predictions.json":
        now = datetime.now(timezone.utc)
        events = []
        for i in range(-4, 13):
            t = now + timedelta(hours=3 * i + 1)
            kind = ("slack", "flood", "slack", "ebb")[i % 4]
            events.append({"type": kind, "time_utc": t.isoformat(), "speed_kt": 0 if kind == "slack" else 2,
                           "label": "before flood" if i % 4 == 0 else "before ebb"})
        station = {"status": "ok", "spot": "West Point", "station_name": "West Point, West of",
                   "lat": 47.6621, "lon": -122.4417, "events": events, "series_kt": []}
        held.append((route, {"currents": {"PUG1515": station}, "tides": {}}))
        return
    path = (site / rel).resolve()
    if not path.suffix:
        path = path.with_suffix(".html")
    if not path.is_relative_to(site) or not path.is_file() or path.suffix == ".pmtiles":
        return route.fulfill(status=404, body="")
    return route.fulfill(path=path)


def exercise(browser, width):
    phone = width < 640
    ctx = browser.new_context(viewport={"width": width, "height": 900}, has_touch=phone,
                              service_workers="block", reduced_motion="reduce", timezone_id="America/Los_Angeles")
    ctx.route("**/*", serve)
    p = ctx.new_page()
    p.set_default_timeout(3200)
    errors = []
    p.on("pageerror", lambda err: errors.append(str(err)))
    loc = p.locator

    def go():
        p.goto(base + "map", wait_until="domcontentloaded")
        loc(".maplibregl-canvas").wait_for()
        loc("#wLayer").wait_for(state="attached", timeout=9000)
        loc("#searchBtn").wait_for()

    def hit(el):
        if isinstance(el, str):
            el = loc(el)
        if phone:
            el.tap()
        else:
            el.click()

    go()
    hit("#searchBtn")
    box = p.get_by_role("searchbox")
    box.fill("West Point")
    # Wait until the app issues the request, but leave it outstanding until the
    # other search sources settle. Never retype the query or reopen the sheet.
    p.wait_for_function("!!window.SalishReady")
    # The response stays intercepted across a quiet period for the independent lists.
    for _ in range(120):
        if held:
            break
        p.wait_for_timeout(50)
    p.wait_for_timeout(650)
    expect(box).to_have_value("West Point")
    match = loc(".ds-item[data-a]").filter(has_text="West Point").filter(has_text="Current station")
    expect(match).to_have_count(0)
    assert len(held) == 1, len(held)
    req, data = held.pop()
    req.fulfill(json=data)
    expect(match).to_have_count(1)
    expect(box).to_have_value("West Point")
    hit(match)
    expect(loc("#card .title h3")).to_have_text("West Point")
    assert not errors, errors
    print("DEFERRED SEARCH PASS", width, "West Point → current station card", flush=True)
    ctx.close()


def startup(browser, width, mode):
    # Pause parsing before MapLibre or pause the existing ordered add-on loader.
    src = "vendor/maplibre-gl.js" if mode in ("early", "link", "canceled-link") else "discover.js"
    queue = []
    ctx = browser.new_context(viewport={"width": width, "height": 844}, has_touch=width < 640,
                              service_workers="block", reduced_motion="reduce")
    try:
        ctx.route("**/*", serve)
        ctx.route(base + "data/predictions.json", lambda r: r.fulfill(json={"currents": {}, "tides": {}}))
        ctx.route(base + src, lambda r: queue.append(r))
        p = ctx.new_page()
        p.set_default_timeout(9000)
        with p.expect_request(base + src):
            p.goto(base + ("map#search" if mode.endswith("link") else "map"), wait_until="commit")
        button = p.locator("#searchBtn")
        if mode.endswith("link"):
            pass  # The link itself opens the search field before the engine loads.
        elif width < 640:
            button.tap()
            button.tap()
        else:
            button.press("Enter")
        waiting = p.locator("#searchWait")
        expect(waiting).to_be_visible()
        pending = waiting.get_by_role("searchbox")
        expect(pending).to_be_focused()
        pending.fill("West Point")
        assert "West" not in p.url
        if mode in ("cancel", "canceled-link"):
            p.keyboard.press("Escape")
            expect(waiting).to_be_hidden()
        assert len(queue) == 1, len(queue)
        if mode == "failure":
            queue.pop().abort()
            expect(waiting).to_contain_text("Search unavailable")
            p.keyboard.press("Escape")
            expect(waiting).to_be_hidden()
            return
        queue.pop().fulfill(path=site / src)
        expect(p.locator("#searchBtn[popovertarget]")).to_have_count(0, timeout=10000)
        box = p.get_by_role("searchbox")
        if mode in ("cancel", "canceled-link"):
            expect(box).to_have_count(0)
            if mode == "canceled-link":
                p.wait_for_load_state("load")
                p.wait_for_timeout(600)  # The normal 400 ms deep-link fallback must not reopen it.
                expect(box).to_have_count(0)
            button.click()
            expect(box).to_have_value("")
        else:
            expect(box).to_have_value("West Point")
        expect(box).to_have_count(1)
        expect(box).to_be_focused()
        expect(waiting).to_be_hidden()
        box.fill("")
        p.keyboard.press("Escape")
        expect(box).to_have_count(0)
        button.click()
        expect(box).to_be_focused()
    finally:
        ctx.close()


with sync_playwright() as pw:
    browser = pw.chromium.launch(args=["--enable-unsafe-swiftshader"])
    for width in (390, 1440):
        exercise(browser, width)
    for width, mode in ((390, "early"), (390, "delayed"), (1440, "cancel"), (345, "failure"), (390, "link"), (1440, "canceled-link")):
        startup(browser, width, mode)
        print("FIRST SEARCH PASS", width, mode, flush=True)
    browser.close()
