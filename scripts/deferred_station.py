"""Drive actual site controls in isolated Chromium. No account, geolocation or live external feeds."""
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


with sync_playwright() as pw:
    browser = pw.chromium.launch(args=["--enable-unsafe-swiftshader"])
    for width in (390, 1440):
        exercise(browser, width)
    browser.close()
