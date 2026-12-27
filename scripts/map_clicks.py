"""Drive actual site controls in isolated Chromium. No account, geolocation or live external feeds."""
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect
from datetime import datetime, timedelta, timezone
import re

site = Path(__file__).resolve().parents[1] / "site"
base = "https://salish.test/SalishTides/"


fixed = datetime(2026, 12, 26, 14, 10, tzinfo=timezone.utc)


def serve(route, planned=False):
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
        now = fixed if planned else datetime.now(timezone.utc)
        events = []
        for i in range(-4, 13):
            t = now + timedelta(hours=3 * i + 1)
            kind = ("slack", "flood", "slack", "ebb")[i % 4]
            events.append({"type": kind, "time_utc": t.isoformat(), "speed_kt": 0 if kind == "slack" else 2,
                           "label": "before flood" if i % 4 == 0 else "before ebb"})
            if planned and i == 8:
                events[-1].update(win_start_utc=(t - timedelta(minutes=29)).isoformat(),
                                  win_end_utc=(t + timedelta(minutes=29)).isoformat(), weak_min=58)
        station = {"status": "ok", "spot": "West Point", "station_name": "West Point, West of",
                   "lat": 47.6621, "lon": -122.4417, "events": events, "series_kt": []}
        return route.fulfill(json={"currents": {"PUG1515": station}, "tides": {}})
    path = (site / rel).resolve()
    if not path.suffix:
        path = path.with_suffix(".html")
    if not path.is_relative_to(site) or not path.is_file() or path.suffix == ".pmtiles":
        return route.fulfill(status=404, body="")
    return route.fulfill(path=path)


def exercise(browser, width, planned=False):
    phone = width < 640
    ctx = browser.new_context(viewport={"width": width, "height": 900}, has_touch=phone,
                              service_workers="block", reduced_motion="reduce", timezone_id="America/Los_Angeles")
    ctx.route("**/*", lambda route: serve(route, planned))
    p = ctx.new_page()
    p.set_default_timeout(3200)
    errors, passed, failed = [], [], []
    p.on("pageerror", lambda err: errors.append(str(err)))
    loc = p.locator

    def go():
        p.goto(base + "map", wait_until="domcontentloaded")
        loc(".maplibregl-canvas").wait_for()
        loc("#wLayer").wait_for(state="attached", timeout=9000)
        loc("#stModes").wait_for()
        expect(loc("#runsBtn")).to_have_attribute("aria-label", re.compile("Run calendar.*"), timeout=5000)

    def hit(el):
        if isinstance(el, str):
            el = loc(el)
        if phone:
            el.tap()
        else:
            el.click()

    def run(name, fn):
        try:
            fn()
            passed.append(name)
        except Exception as e:
            failed.append(name)
            print("MAP FAIL", width, name, str(e)[:460], flush=True)
            if name == "west point":
                print("STATION DEBUG", p.evaluate("!!window.SalishPredictions"), loc(".ds-body").all_inner_texts()[:1], flush=True)

    def layers(opened):
        if loc("#layers").is_visible() != opened:
            hit("#layersBtn" if opened else "#layersClose")
        expect(loc("#layersBtn")).to_have_attribute("aria-expanded", str(opened).lower())

    def mode(value):
        layers(False)
        radio = loc('[data-activity="' + value + '"]')
        if loc(".stm-sel").is_visible():
            loc(".stm-sel").select_option(value)
        else:
            hit(radio)
        expect(radio).to_have_attribute("aria-checked", "true")
        expect(loc("html")).to_have_attribute("data-st-activity", value)

    def switch(el):
        layers(True)
        before = el.is_checked()
        hit(el)
        expect(el).to_be_checked(checked=not before)
        hit(el)
        expect(el).to_be_checked(checked=before)

    def photo():
        layers(True)
        for value in ("sat", "map"):
            hit(loc(".ly-seg-opt").filter(has=loc('input[value="' + value + '"]')))
            expect(loc('input[name=base][value="' + value + '"]')).to_be_checked()

    def calendar():
        layers(False)
        hit('[data-view="seasons"]')
        expect(loc("#runs")).to_be_visible()
        months = loc("#runs [data-mon]")
        expect(months).to_have_count(12)
        real = int(loc('#runs [data-mon][aria-pressed="true"]').get_attribute("data-mon"))
        for i in range(1, 13):
            m = (real - 1 + i - 1) % 12 + 1
            el = loc(f'#runs [data-mon="{m}"]')
            hit(el)
            expect(el).to_have_attribute("aria-pressed", "true")
        hit("#runs .rc-close")
        expect(loc("#runs")).to_be_hidden()
        expect(loc("html")).to_have_class(re.compile("tm-away"))
        expect(loc('[data-view="seasons"]')).to_have_attribute("aria-checked", "true")
        hit('[data-view="live"]')
        expect(loc("html")).not_to_have_class(re.compile("tm-away"))
        expect(loc('[data-view="live"]')).to_have_attribute("aria-checked", "true")

    def find_station():
        layers(False)
        hit("#searchBtn")
        p.get_by_role("searchbox").fill("West Point")
        hit(loc(".ds-item[data-a]").filter(has_text="West Point").filter(has_text="Current station"))
        expect(loc("#card .title h3")).to_have_text("West Point")
        if not phone:
            hit("#card .card-max")
            expect(loc("#card .card-max")).to_have_attribute("aria-pressed", "true")
            hit("#card .card-max")
        hit("#card .card-ctrls .x")
        expect(loc("#card")).not_to_have_class(re.compile(r"\bopen\b"))

    def guide():
        layers(False)
        hit('.zdock [data-z="book"]' if phone else "#fishBtn")
        tabs = loc('.spf [role="tab"]')
        expect(tabs.first).to_be_visible()
        count = tabs.count()
        assert count >= 7, count
        for tab in tabs.all():
            hit(tab)
            expect(tab).to_have_attribute("aria-selected", "true")
            expect(loc('.spf [role="tabpanel"]')).to_be_visible()
        hit(".spf-x")
        expect(loc(".spf-x")).to_be_hidden()
        print(f"GUIDE {width} {count} fish tabs selected", flush=True)

    def theme():
        for value in ("dark", "light"):
            hit('.stnav-theme button[data-theme="' + value + '"]')
            expect(loc("html")).to_have_attribute("data-theme", value)

    def zoom():
        layers(False)
        start = p.evaluate("window.SalishMap.getZoom()")
        if phone:
            # discover.css deliberately hides +/- on coarse pointers. Use MapLibre's double-tap.
            expect(loc(".maplibregl-ctrl-zoom-in")).to_be_hidden()
            p.touchscreen.tap(192, 360)
            p.touchscreen.tap(192, 360)
        else:
            hit(p.get_by_role("button", name="Zoom in", exact=True))
        p.wait_for_function("z => window.SalishMap.getZoom() > z + .25", arg=start)
        if not phone:
            p.wait_for_function("() => !window.SalishMap.isMoving()")
            hit(p.get_by_role("button", name="Zoom out", exact=True))
            p.wait_for_function("z => Math.abs(window.SalishMap.getZoom() - z) < .1", arg=start)
        expect(loc(".maplibregl-canvas")).to_be_visible()

    def clock_labels():
        failures = []

        def fits(el, label):
            expect(el).to_contain_text(label)
            expect(el).to_be_visible()
            expect(el).to_be_in_viewport(ratio=0.99)
            # Check the visible text, excluding the glossary button's intentionally larger hit target.
            dims = el.evaluate("""e => {
                if (e.id !== 'verdictWhen') return [e.clientWidth, e.scrollWidth, e.clientHeight, e.scrollHeight];
                const r = document.createRange(), box = e.getBoundingClientRect();
                r.selectNodeContents(e.firstChild);
                const ink = r.getBoundingClientRect();
                return [Math.min(innerWidth,box.right)-box.left, ink.right-box.left,
                        box.height, ink.bottom-box.top];
            }""")
            print("PHONE LABEL", width, label, "client/scroll w,h", dims, flush=True)
            if dims[1] > dims[0] + 1 or dims[3] > dims[2] + 1:
                failures.append((label, dims))

        p.clock.set_fixed_time(fixed)
        go()
        layers(False)
        expect(loc('#verdictStation [data-tap-station="PUG1515"]')).to_be_attached()
        hit('#sheetGrip')
        hit('#sheetGrip')
        expect(loc('#sheet.open')).to_be_visible()
        hit('#tmDays [data-i="1"]')
        expect(loc('#tmDays [data-i="1"]')).to_have_attribute('aria-pressed', 'true')
        expect(loc('[data-view="seasons"]')).to_have_attribute('aria-checked', 'true')
        fits(loc('#verdictWhen'), 'Slack window 6:41–7:39 AM')
        fits(loc('#tmWhen'), 'Viewing Sun, Dec 27, 7:00 AM')
        expect(loc('#verdict')).to_have_attribute('aria-label', re.compile('Slack window .*At Sun 7:00 AM'))
        hit('#searchBtn')
        p.get_by_role('searchbox').fill('West Point')
        row = loc('.ds-item[data-a]').filter(has_text='West Point').filter(has_text='Current station')
        expect(row).to_be_visible()
        row.evaluate("e=>e.scrollIntoView({block:'center',behavior:'instant'})")
        fits(row.locator('.ds-tx small'), 'Current station · Estimated weak current · next slack 7:10 AM')
        hit('.ds-back')
        hit('[data-view="live"]')
        expect(loc('html')).not_to_have_class(re.compile('tm-away'))
        expect(loc('#verdictWhen')).not_to_contain_text('Slack window')
        assert not failures, failures

    if planned:
        run("clock labels", clock_labels)
        print("PHONE CLOCK", width, passed, failed, errors[:4], flush=True)
        ctx.close()
        return not failed and not errors

    go()
    run("themes", theme)
    for value in ("rivers", "clam", "crab", "shore", "boat"):
        run(value, lambda: mode(value))
    run("basemaps", photo)
    run("show layers", lambda: layers(True))
    boxes = loc('#layers input[type="checkbox"]')
    assert boxes.count() >= 12, boxes.count()
    keys = boxes.evaluate_all("els=>els.map(e=>e.id ? '#'+e.id : e.dataset.layer ? '[data-layer='+e.dataset.layer+']' : '[data-place='+e.dataset.place+']')")
    for key in keys:
        run("toggle " + key, lambda: switch(loc("#layers " + key)))
    go()
    run("zoom", zoom)
    for name, fn in [("west point", find_station), ("guide", guide), ("calendar", calendar)]:
        go()
        run(name, fn)
    print("MAP CLICK REPORT", width, len(passed), "passed", len(failed), "failed", failed, "page errors", errors[:6], flush=True)
    print("PASS", width, ", ".join(passed), flush=True)
    ctx.close()
    return not failed and not errors


with sync_playwright() as pw:
    browser = pw.chromium.launch(args=["--enable-unsafe-swiftshader"])
    outcomes = [exercise(browser, w) for w in (390, 1440)]
    outcomes += [exercise(browser, w, planned=True) for w in (345, 390)]
    browser.close()
    assert all(outcomes), "See MAP CLICK REPORT for affected routes"
