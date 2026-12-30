"""Offline Map > Field Book > Back with a fresh document and the real map renderer."""
import json
from pathlib import Path
from urllib.parse import urlsplit, parse_qs

from playwright.sync_api import expect, sync_playwright


SITE = Path(__file__).resolve().parents[1] / "site"
BASE = "https://salish.test/SalishTides/"
NAME = "Northwest School Of Wooden Boat Builders"
PLACES = json.loads((SITE / "data/places.geojson").read_text(encoding="utf-8"))["features"]
POINT = next(f["geometry"]["coordinates"] for f in PLACES if f["properties"]["name"] == NAME)


def serve(route):
    url = route.request.url
    cors = {"access-control-allow-origin": "*"}
    if url == "https://tiles.openfreemap.org/planet":
        return route.fulfill(json={"tilejson": "3.0.0", "tiles": ["https://tiles.openfreemap.org/mock/{z}/{x}/{y}.pbf"],
                                   "minzoom": 0, "maxzoom": 14}, headers=cors)
    if not url.startswith(BASE) or route.request.method != "GET":
        return route.fulfill(status=204, body=b"", headers=cors)
    rel = urlsplit(url).path[len("/SalishTides/"):] or "index.html"
    if rel == "data/boot.json":
        payload = json.loads((SITE / rel).read_text(encoding="utf-8"))
        payload["available_feeds"] = ["predictions.json"]
        return route.fulfill(json=payload)
    if rel == "data/predictions.json":
        return route.fulfill(json={"currents": {}, "tides": {}})
    path = (SITE / rel).resolve()
    if not path.suffix:
        path = path.with_suffix(".html")
    if path.is_relative_to(SITE) and path.is_file() and path.suffix != ".pmtiles":
        return route.fulfill(path=path)
    return route.fulfill(status=404, body="")


def journey(browser, width, fallback=False):
    phone = width < 900
    ctx = browser.new_context(viewport={"width": width, "height": 844}, is_mobile=phone, has_touch=phone,
                              service_workers="block", reduced_motion="reduce", timezone_id="America/Los_Angeles")
    ctx.route("**/*", serve)
    if fallback:
        ctx.add_init_script("Object.defineProperty(window, 'navigation', {value: undefined})")
    plan = {"activity":"boat", "mode":"boat", "target":"coho", "month":"mar", "skill":"seasoned", "area":"kingston"}
    query = "&".join(k + "=" + v for k,v in plan.items()) if fallback else "activity=boat"
    expected = plan if fallback else {"mode":"boat", "activity":"boat"}
    page = ctx.new_page()
    page.set_default_timeout(12000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    loc = page.locator

    def hit(item):
        target = loc(item) if isinstance(item, str) else item
        target.tap() if phone else target.click()

    def ready():
        page.wait_for_function("() => window.SalishReady && window.SalishSearch && window.SalishPlaces && window.SalishModes")

    def view():
        page.wait_for_function("() => !SalishMap.isMoving()")
        return page.evaluate("""xy => {
          const m = SalishMap, p = m.project(xy), c = m.getCenter();
          return {camera:[m.getZoom(), c.lng, c.lat, m.getBearing(), m.getPitch()], pin:[p.x, p.y],
            top:document.getElementById('card').getBoundingClientRect().top,
            mode:SalishModes.get(), prefs:localStorage.getItem('st-layers-v1')};
        }""", POINT)

    def visit_book():
        link = loc(':is(.stnav,.zdock) a[href*="read.html?from_map=1"]:visible')
        ctx_url = link.get_attribute("href")
        assert not urlsplit(ctx_url).fragment
        assert parse_qs(urlsplit(ctx_url).query) == {k:[v] for k,v in dict(expected, from_map="1").items()}
        hit(link)
        page.wait_for_url(BASE + "read.html?from_map=1*")
        expect(loc(".bk-back")).to_be_visible()
        assert parse_qs(urlsplit(page.url).query) == {k:[v] for k,v in dict(expected, from_map="1").items()}
        back = urlsplit(loc(".bk-back").get_attribute("href"))
        assert not back.fragment and parse_qs(back.query) == {k:[v] for k,v in expected.items()}
        if fallback:
            hit(".bk-back")
            page.wait_for_url(BASE + "map?*")
        else:
            page.go_back(wait_until="domcontentloaded")
        ready()

    try:
        page.goto(BASE + "map?" + query, wait_until="domcontentloaded")
        ready()
        hit("#searchBtn")
        loc(".ds.show input").fill(NAME)
        hit(loc(".ds.show .ds-item").filter(has_text=NAME))
        heading = loc("#card.open .rb-htitle h3")
        expect(heading).to_have_text(NAME)
        if not phone:
            loc("#map canvas.maplibregl-canvas").press("ArrowRight")
            page.wait_for_function("x => Math.abs(SalishMap.getCenter().lng - x) > 0.0001", arg=POINT[0])
        before = view()
        visit_book()
        expect(heading).to_have_text(NAME)
        after = view()
        assert urlsplit(page.url).path == "/SalishTides/map"
        assert parse_qs(urlsplit(page.url).query) == dict(parse_qs(query), kind=["place"], spot=["launch:" + NAME])
        assert before["mode"] == after["mode"] == {"activity": "boat", "view": "live"}
        assert before["prefs"] == after["prefs"]
        assert all(abs(x-y) < 1e-5 for x, y in zip(before["camera"], after["camera"])), (before, after)
        assert all(abs(x-y) < 2 for x, y in zip(before["pin"], after["pin"])), (before, after)
        if phone:
            assert after["pin"][1] < after["top"], after
        hit("#card .card-ctrls .x")
        expect(loc("#card")).to_be_hidden()
        assert page.url == BASE + "map?" + query
        visit_book()
        assert page.evaluate("() => !history.state?.stMapCard")
        expect(loc("#card")).to_be_hidden()
        assert not errors, errors
        print("PASS", width, "Book return without Navigation API" if fallback else "browser Back", flush=True)
    finally:
        ctx.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(args=["--disable-background-networking", "--disable-back-forward-cache"])
        for width in (390, 1440):
            journey(browser, width)
            journey(browser, width, fallback=True)
        browser.close()
