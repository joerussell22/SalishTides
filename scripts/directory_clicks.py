"""Real click/tap journeys against this checkout only. No live requests or external submissions."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import re
from pathlib import Path
from threading import Thread
from urllib.parse import parse_qsl, urlencode, urljoin, urlsplit

from playwright.sync_api import expect, sync_playwright

SITE = Path(__file__).resolve().parents[1] / "site"
CASES, PROFILES = [], []


class LocalServer(ThreadingHTTPServer):
    # A map visit requests its scripts and feeds in parallel. Keep a following
    # navigation from being refused while the previous page is unloading.
    request_queue_size = 64


class Site(SimpleHTTPRequestHandler):
    def do_GET(self):
        path = urlsplit(self.path).path
        if path in ("/map", "/book", "/my-water", "/gear"):
            self.path = path + ".html"  # GitHub Pages clean routes
        super().do_GET()

    def log_message(self, *args):
        pass


def run(browser, origin, width):
    phone, menu = width < 900, 900 <= width < 1100
    ctx = browser.new_context(viewport={"width": width, "height": 844 if phone else 960},
                              is_mobile=phone, has_touch=phone, service_workers="block",
                              reduced_motion="reduce", timezone_id="America/Los_Angeles")
    actions = blocked = clicks = 0
    errors = []
    first = len(CASES)

    def local_only(route):
        nonlocal blocked
        if route.request.method == "GET" and route.request.url.startswith(origin + "/"):
            route.continue_()
        else:
            blocked += 1
            route.abort()

    ctx.route("**/*", local_only)
    ctx.route_web_socket("**/*", lambda ws: ws.close())
    page = ctx.new_page()
    page.set_default_timeout(4000)
    page.on("pageerror", lambda error: errors.append((getattr(error, "stack", None) or str(error))[:1500]))
    loc = page.locator

    def case(name, fn):
        errors.clear()
        status, detail = "pass", ""
        try:
            fn()
        except Exception as exc:
            status, detail = "fail", f"{type(exc).__name__} {exc}"[:800]
        if errors:
            status, detail = "fail", f"{detail} page errors: {errors[:2]}"
        CASES.append(dict(width=width, name=name, status=status, detail=detail,
                          destination=page.url.removeprefix(origin)))

    def go(path):
        response = page.goto(origin + path)
        assert response and response.ok, f"GET {path} returned {response and response.status}"

    def press(item):
        nonlocal actions, clicks
        target = loc(item) if isinstance(item, str) else item
        # Use the pointer. No forced clicks or dispatchEvent bypass of overlays.
        (target.tap if phone else target.click)()
        actions += 1
        clicks += 1

    def select(selector, value):
        nonlocal actions
        loc(selector).select_option(value=value)
        expect(loc(selector)).to_have_value(value)
        actions += 1

    def arrived(path, selector, text=None):
        expect(page).to_have_url(origin + path)
        # A tap can deliver the map shell before deferred controls mount.
        if selector == "#map":
            page.wait_for_load_state("domcontentloaded", timeout=10000)
        expect(loc(selector)).to_be_visible()
        if text:
            expect(loc(selector)).to_contain_text(text)

    def public_trip(url, path, params, fragment=""):
        # No extra fields, duplicate keys, waypoint fragments or camera data.
        parts = urlsplit(urljoin(origin + "/", url))
        assert parts.scheme + "://" + parts.netloc == origin, url
        assert parts.path == path and parts.fragment == fragment, url
        assert sorted(parse_qsl(parts.query, keep_blank_values=True, strict_parsing=True)) == sorted(params.items()), url

    def open_menu():
        if phone:
            press('.zdock [data-z="more"]')
            expect(loc("#zMore")).to_be_visible()
            expect(loc('.zdock [data-z="more"]')).to_have_attribute("aria-expanded", "true")
        elif menu:
            press("#stnavBtn")
            expect(loc("#stnavMenu")).to_be_visible()
            expect(loc("#stnavBtn")).to_have_attribute("aria-expanded", "true")

    def nav(name):
        if phone and name in ("Home", "Gear & Tackle", "Charters"):
            open_menu()
            press(loc("#zMore").get_by_role("link", name=name, exact=True))
        elif name == "Home":
            press(".stnav-brand")
        elif name in ("Gear & Tackle", "Charters"):
            route = "coming-soon" if name == "Gear & Tackle" else "charters"
            press('.hold-links a[href="./' + route + '.html"]')
        else:
            if menu:
                open_menu()
            bar = loc(".zdock" if phone else "#stnavMenu")
            press(bar.get_by_role("link", name=name, exact=True))

    def theme_and_focus():
        go("/")
        if phone or menu:
            open_menu()
            page.keyboard.press("Escape")
            expect(loc("#zMore" if phone else "#stnavMenu")).to_be_hidden()
            expect(loc('.zdock [data-z="more"]' if phone else "#stnavBtn")).to_be_focused()
        expect(loc("html")).to_have_attribute("data-theme", "light")
        for mode in ("dark", "light", "dark"):
            if phone:
                open_menu()
                press(f'#zMore [data-z="{mode}"]')
                expect(loc("#zMore")).to_be_hidden()
            else:
                press(f'.stnav-theme [data-theme="{mode}"]')
            expect(loc("html")).to_have_attribute("data-theme", mode)
            expect(loc(f'.stnav-theme [data-theme="{mode}"]')).to_have_attribute("aria-pressed", "true")
            page.reload()
            expect(loc("html")).to_have_attribute("data-theme", mode)

    def gear():
        go("/")
        nav("Gear & Tackle")
        if phone:
            arrived("/gear.html", "main", "Gear & Field Supply")
            expect(loc("html")).to_have_attribute("data-theme", "dark")
            expect(loc("body")).to_have_attribute("data-checkout-enabled", "false")
            expect(loc('[data-ftc-disclosure="true"]')).to_be_visible()
            expect(loc('[data-partner-slot][data-slot-active="false"] button[disabled]')).to_have_count(2)
            expect(loc('main a[href^="./book.html#rig-"]')).to_have_count(6)
            expect(loc("main form, main button:not([disabled]), [data-partner-slot][data-slot-active='true'], [data-partner-slot] a")).to_have_count(0)
            press('main .cta[href="./book.html#ch-core-rigs"]')
            arrived("/book.html#ch-core-rigs", "#h-core-rigs", "Six Core Washington Rigs")
            expect(loc("#h-core-rigs")).to_be_in_viewport()
            page.go_back()
            arrived("/gear.html", "main", "Gear & Field Supply")
            press('main .cta-sec[href="./read.html#ch-core-rigs"]')
            arrived("/read.html#ch-core-rigs", "#h-core-rigs", "Six Core Washington Rigs")
            expect(loc("#h-core-rigs")).to_be_in_viewport()
            page.go_back()
            arrived("/gear.html", "main", "Gear & Field Supply")
            press('main footer a[href="./charters.html"]')
            arrived("/charters.html", "#directoryHeading", "Verified directory")
            return
        arrived("/coming-soon.html", "#kits", "What to pack")
        expect(loc("html")).to_have_attribute("data-theme", "dark")
        expect(loc("main")).to_contain_text("Nothing is for sale")
        expect(loc("main")).to_contain_text("does not take bookings")
        expect(loc("main article h3")).to_have_text([
            "Possession Point & Shipwreck Trolling Pair", "Puget Sound Shore & Pier", "River Duo"])
        expect(loc("main form, main article a, main article button")).to_have_count(0)
        press('main .cta[href="./book.html#ch-tackle"]')
        arrived("/book.html#ch-tackle", "#h-tackle", "Tackle & Gear")
        page.go_back()
        arrived("/coming-soon.html", "#kits")
        press('main .cta-sec[href="./book.html#ch-rigs"]')
        arrived("/book.html#ch-rigs", "#h-rigs", "Rigs")
        expect(loc("#h-rigs")).to_be_in_viewport()
        page.go_back()
        arrived("/coming-soon.html", "#kits")
        press('main a[href="./charters.html"]')
        arrived("/charters.html", "#directoryHeading", "Verified directory")

    def route_charters():
        go("/")
        nav("Charters")
        expect(page).not_to_have_url(origin + "/")
        arrived("/charters.html", "#directoryHeading", "Verified directory")

    def route_book():
        go("/")
        nav("Book")
        expect(page).not_to_have_url(origin + "/")
        arrived("/read.html", "#ch-salt h1", "First light on the pier")
        public_trip(page.url, "/read.html", {})
        press(".colophon .reference")
        expect(loc("#h-salt")).to_contain_text("Puget Sound Salt")
        expect(loc("#h-salt")).to_be_visible()
        public_trip(page.url, "/book.html", {})
        nav("Chart")
        arrived("/map", "#map")
        expect(loc("html")).to_have_attribute("data-st-activity", "all")

    def planner_book():
        go("/")
        select("#planMode", "boat")
        select("#planTarget", "coho")
        select("#planArea", "point-defiance")
        select("#planMonth", "mar")
        plan = dict(mode="boat", target="coho", month="mar", area="point-defiance", activity="boat")
        for _ in range(2):
            if not loc("#planBook").is_visible():
                press("#showPlan")
            expect(loc("#planBook")).to_have_attribute("href", re.compile(r"#ch-rigs$"))
            public_trip(loc("#planBook").get_attribute("href"), "/read.html", plan, "ch-rigs")
            press("#planBook")
            expect(loc("#downrigger-trolling h1")).to_be_visible()
            expect(loc("#downrigger-trolling h1")).to_have_text("Trolling with a downrigger")
            public_trip(page.url, "/read.html", plan, "ch-rigs")
            page.go_back()
            expect(loc("#planArea")).to_have_value("point-defiance")
            expect(loc("#planMode")).to_have_value("boat")
            expect(loc("#planMonth")).to_have_value("mar")
            # Native form restoration can precede deferred planner scripts.
            expect(loc("#planMap")).to_have_attribute("href", re.compile(r"^\./map\?.*area=point-defiance"))
            public_trip(loc("#planMap").get_attribute("href"), "/map", plan)

    def map_book():
        plan = dict(mode="shore", target="coho", month="mar", area="point-defiance", skill="seasoned", activity="shore")
        path = "/map?" + urlencode(plan) + "&lat=47.12345&lon=-122.98765#wp=private-test"
        go(path)
        nav("Book")
        expected = dict(from_map="1", **plan)
        expect(loc("#returnChart")).to_be_visible()
        expect(loc("#returnChart")).to_have_accessible_name("Back to Chart")
        public_trip(page.url, "/read.html", expected)
        public_trip(loc("#returnChart").get_attribute("href"), "/map", plan)
        public_trip(loc(".colophon .reference").get_attribute("href"), "/book.html", expected)
        press("#searchBtn")
        press('#contents .part a[href="#casting-jig-beach"]')
        expect(page).to_have_url(re.compile(r"#casting-jig-beach$"))
        expect(loc("#casting-jig-beach h1")).to_be_in_viewport()
        public_trip(page.url, "/read.html", expected, "casting-jig-beach")
        expect(loc("#returnChart")).to_be_in_viewport(ratio=1)
        assert loc("#returnChart").bounding_box()["height"] >= 44
        page.go_back()
        expect(loc("#ch-salt h1")).to_be_visible()
        page.go_forward()
        expect(loc("#casting-jig-beach h1")).to_be_visible()
        press("#returnChart")
        arrived(path, "#map")
        page.go_forward()
        expect(loc("#ch-salt h1")).to_be_visible()
        public_trip(page.url, "/read.html", expected)
        # Keep the older chart-to-manual link and its own history journey covered.
        go(path)
        go("/book.html?" + urlencode(expected))
        expect(loc(".bk-back")).to_be_visible()
        expect(loc(".bk-back")).to_contain_text("Back to Map")
        public_trip(page.url, "/book.html", expected)
        public_trip(loc(".bk-back").get_attribute("href"), "/map", plan)
        chapter_menu()
        press('#bkTocList a[href="#ch-rigs"]')
        expect(page).to_have_url(re.compile(r"#ch-rigs$"))
        public_trip(page.url, "/book.html", expected, "ch-rigs")
        expect(loc("#h-rigs")).to_be_visible()
        expect(loc(".bk-back")).to_have_count(1)
        expect(loc(".bk-back")).to_be_in_viewport(ratio=1)
        assert loc(".bk-back").bounding_box()["height"] >= 44
        expect(loc("#h-rigs")).to_be_in_viewport()
        assert loc("#h-rigs").bounding_box()["y"] >= loc(".stnav").bounding_box()["height"]
        expect(loc('#bkTocList a[href="#ch-rigs"]')).to_have_attribute("aria-current", "true")
        page.go_back()
        expect(loc('#bkTocList a[href="#ch-salt"]')).to_have_attribute("aria-current", "true")
        page.go_forward()
        expect(loc('#bkTocList a[href="#ch-rigs"]')).to_have_attribute("aria-current", "true")
        press(".bk-back")
        arrived(path, "#map")
        page.go_forward()
        expect(loc("#h-salt")).to_be_visible()
        public_trip(page.url, "/book.html", expected)

    def fragments():
        go("/book.html#sec-%")
        chapter_menu()
        press('#bkTocList a[href="#ch-rigs"]')
        arrived("/book.html#ch-rigs", "#h-rigs")
        for invalid, chapter, name in (("#sec-%E0%A4%A", "5", "species"), ("#%", "1", "salt")):
            page.evaluate("h => location.hash = h", invalid)
            expect(page).to_have_url(origin + "/book.html" + invalid)
            page.evaluate("h => location.hash = h", "#sec-" + chapter + "-%32")
            expect(loc("#sec-" + chapter + "-2")).to_have_js_property("open", True)
            expect(loc(f'#bkTocList a[href="#ch-{name}"]')).to_have_attribute("aria-current", "true")

    def fish_guide():
        go("/map#fish")
        expect(loc(".spf-x")).to_be_visible(timeout=10000)
        page.keyboard.press("Escape")
        expect(loc(".spf")).to_have_count(0)
        expect(loc("#searchBtn")).to_be_focused()

    def route_water():
        go("/")
        nav("My Water")
        expect(page).not_to_have_url(origin + "/")
        arrived("/my-water", "#mwTitle", "My Water")
        expect(loc("#mwEmpty h3")).to_have_text("Mark your first spot")
        expect(loc("#mwTable")).to_be_hidden()

    def route_search():
        go("/privacy.html")
        press(".stnav-search")
        arrived("/map#search", "#map")
        expect(loc("#searchBtn")).to_have_attribute("aria-expanded", "true", timeout=10000)
        expect(loc('.ds[role="dialog"] input[type="search"]')).to_be_visible()

    def route_map():
        go("/")
        expect(loc("#planArea")).to_have_value("edmonds")
        expect(loc("#planMode")).to_have_value("shore")
        expect(loc("#peekMap")).to_have_attribute("aria-label", "Open the live map")
        for selector in ("#planMap", "#peekMap", "#peekLayers"):
            public_trip(loc(selector).get_attribute("href"), "/map", {})
        nav("Chart")
        arrived("/map", "#map")
        expect(loc("html")).to_have_attribute("data-st-activity", "all")
        expect(loc("#layers [data-place=launch]")).to_be_checked()
        expect(loc("#wLayer")).to_be_checked()
        boot = json.loads((SITE / "data/boot.json").read_text(encoding="utf8"))
        stocking_published = "stocking.json" in (boot.get("available_feeds") or []) and (SITE / "data/stocking.json").is_file()
        if stocking_published:
            expect(loc("#stLayer")).to_be_checked()
        else:
            expect(loc("#stLayer")).to_be_disabled()
            expect(loc("#stLayer")).not_to_be_checked()
        # The default is now core Puget Sound. The 5-region view has its own route.
        # Both local terrain plates must actually mount. The canvas and
        # controls can be present even if the renderer rejected the style.
        page.wait_for_function("""() => window.SalishMap && window.SalishOverview &&
            ['relief-wa', 'relief-sound'].every(id => SalishMap.getLayer(id) && SalishMap.getSource(id))""",
                               timeout=10000)
        assert not page.evaluate("SalishOverview.isActive()")
        lon, lat = page.evaluate("SalishMap.getCenter().toArray()")
        assert -123.0 < lon < -121.9 and 47.35 < lat < 48.25, (lon, lat)
        assert 7 < page.evaluate("SalishMap.getZoom()") < 11
        go("/map?overview=wa")
        arrived("/map?overview=wa", "#map")
        expect(loc("#stOverviewBar")).to_contain_text("Pick a region")
        expect(loc(".st-wa-region-btn")).to_have_count(5)
        assert {label.strip() for label in loc(".st-wa-region-btn").all_text_contents()} == {
            "Coast Range", "Puget Basin", "Cascade Range", "Columbia Plateau", "Okanogan Highlands"
        }
        expect(loc(".st-wa-pin")).to_have_count(0)
        assert page.evaluate("SalishOverview.isActive() && SalishOverview.getLevel() === 'statewide'")
        # MapLibre shifts the fitted center to accommodate the controls at each width.
        lon, lat = page.evaluate("SalishMap.getCenter().toArray()")
        assert -124.85 <= lon <= -116.91 and 45.54 <= lat <= 49.00, (lon, lat)
        assert page.evaluate("SalishMap.getZoom()") < 9, (lon, lat)
        expect(loc("#searchBtn")).to_be_visible()

    def saved_water():
        go("/")
        page.evaluate("localStorage.setItem('st_home_water', JSON.stringify({lat:47.04,lon:-122.9}))")
        try:
            nav("Chart")
            arrived("/map", "#map")
            expect(loc("html")).to_have_attribute("data-st-activity", "all")
            assert page.evaluate("SalishMap.getCenter().toArray()") == [-122.9, 47.04]
            page.go_back()
            select("#planMonth", "mar")
            public_trip(loc("#planMap").get_attribute("href"), "/map", {"month":"mar"})
            expect(loc("#peekMap")).to_have_attribute("aria-label", "Open the live map")
            select("#planArea", "kingston")
            expect(loc("#peekMap")).to_have_attribute("aria-label", "Open the live map near Kingston")
            plan = {"month":"mar", "area":"kingston"}
            nav("Chart")
            expect(loc(".st-area-pin")).to_have_text("Kingston")
            public_trip(page.url, "/map", plan)
            expect(loc("html")).to_have_attribute("data-st-activity", "all")
            page.go_back()
            expect(loc("#planArea")).to_have_value("kingston")
            expect(loc("#planMap")).to_have_attribute("href", re.compile(r"area=kingston"))
            public_trip(loc("#planMap").get_attribute("href"), "/map", plan)
        finally:
            page.evaluate("localStorage.removeItem('st_home_water')")

    def home():
        go("/privacy.html")
        nav("Home")
        arrived("/", "h1", "A day on the Sound.")
        press("footer a[href='./privacy.html']")
        arrived("/privacy.html", "#detailsHeading", "What we do")
        expect(loc("#countingHeading")).to_be_visible()
        press(".stnav-brand")
        arrived("/", "h1", "A day on the Sound.")

    def guides():
        go("/charters.html?port=Neah-Bay&species=chinook&type=charter")
        expect(loc("#portFilter")).to_have_value("Neah Bay")
        expect(loc("#speciesFilter")).to_have_value("chinook")
        expect(loc('[data-type="charter"]')).to_have_attribute("aria-pressed", "true")
        expect(loc("#activePortBar")).to_contain_text("Neah Bay")
        press("#clearPortBtn")
        expect(loc("#portFilter")).to_have_value("")
        press('[data-type="guide"]')
        expect(loc('[data-type="guide"]')).to_have_attribute("aria-pressed", "true")
        select("#speciesFilter", "coho")
        press("#portFilter")
        loc("#portFilter").fill("No-Such-Port-255")
        expect(loc("#guidesList h3")).to_contain_text("No verified guides or charters listed for No-Such-Port-255")
        press("#resetFiltersBtn")
        expect(loc("#portFilter")).to_have_value("")
        expect(loc("#speciesFilter")).to_have_value("")
        expect(loc('[data-type=""]')).to_have_attribute("aria-pressed", "true")
        expect(loc("#activePortBar")).to_be_hidden()
        expect(loc("#guidesList .is-error")).to_have_count(0)

    def retry_directory():
        # A single failed GET must offer a retry, then read the real file.
        page.route("**/data/guides.json", lambda r: r.fulfill(status=503, body=""), times=1)
        go("/charters.html")
        expect(loc("#guidesList [role=alert]")).to_contain_text("unavailable")
        expect(loc("#guidesList article")).to_have_count(0)
        press("#retryGuidesBtn")
        expect(loc("#guidesList .is-error")).to_have_count(0)
        expect(loc("#guidesCount")).to_contain_text("verified listing")
        if not json.loads((SITE / "data/guides.json").read_text(encoding="utf8"))["listings"]:
            expect(loc("#guidesList h3")).to_have_text("No verified guides or charters listed yet")
            expect(loc("#guidesList article")).to_have_count(0)

    def footer():
        go("/charters.html")
        press(".hero a[href='./sponsors.html']")
        arrived("/sponsors.html", "h1", "Sponsors")
        for path, title in (("privacy", "Privacy"), ("charters", "Local guides"), ("derbies", "Fishing derbies")):
            press(f'footer a[href="./{path}.html"]')
            arrived(f"/{path}.html", "h1", title)

    def chapter_menu():
        if loc("#bkTocBtn").is_visible():
            press("#bkTocBtn")
            expect(loc("#bkTocBtn")).to_have_attribute("aria-expanded", "true")

    def chapters():
        go("/book.html")
        for chapter in ("salt", "coast", "rivers", "lakes", "species", "rigs"):
            chapter_menu()
            link = f'#bkTocList a[href="#ch-{chapter}"]'
            press(link)
            arrived("/book.html#ch-" + chapter, "#h-" + chapter)
            expect(loc("#h-" + chapter)).to_be_in_viewport()
            expect(loc(link)).to_have_attribute("aria-current", "true")
            box = f"#ch-{chapter} .bk-src"
            press(box + " > summary")
            expect(loc(box + " ul a").first).to_be_visible()
            press(box + " > summary")
            expect(loc(box + " ul")).to_be_hidden()
        ref = loc("#ch-salt .bk-ref").first
        press(ref.locator("summary"))
        expect(ref.locator("table")).to_be_visible()
        chapter_menu()
        press('#bkTocList a[href="./charters.html"]')
        arrived("/charters.html", "#directoryHeading", "Verified directory")
        go("/guides.html")
        arrived("/charters.html", "#directoryHeading", "Verified directory")

    def zoom():
        go("/book.html")
        for mode in ("light", "dark"):
            if loc("html").get_attribute("data-theme") != mode:
                press(f'.stnav-theme button[data-theme="{mode}"]')
            btn = '#ch-rivers [data-plate="P07"] .bk-plate-btn'
            expect(loc(btn + " img")).to_have_attribute("src", re.compile("/" + mode + "/"))
            press(btn)
            expect(loc("#bkZoom")).to_be_visible()
            expect(loc("#bkZoomCap")).to_contain_text("P07")
            page.wait_for_function("document.querySelector('#bkZoomImg').naturalWidth > 0")
            press("#bkZoomX")
            expect(loc("#bkZoom")).to_be_hidden()

    def derbies():
        go("/")
        press('footer a[href="./derbies.html"]')
        arrived("/derbies.html", "#calHeading", "derby calendar")
        expect(loc("#calendarList .fb-card").first).to_be_visible()

    def ids():
        return set(loc("#calendarList .fb-card").evaluate_all("els => els.map(e => e.dataset.derbyId)"))

    def filters():
        derbies()
        full = ids()
        press("#starterBtn")
        assert ids() == {"wdfw-trout-derby", "everett-coho-derby", "edmonds-coho-derby"}, ids()
        press('[data-water="fresh"]')
        assert ids() == {"wdfw-trout-derby"}, ids()
        press('[data-water="salt"]')
        assert ids() == {"everett-coho-derby", "edmonds-coho-derby"}, ids()
        select("#speciesFilter", "trout")
        expect(loc("#calendarList .empty")).to_contain_text("No derbies match")
        press("#resetBtn")
        assert ids() == full, full.symmetric_difference(ids())
        select("#speciesFilter", "coho")
        select("#monthFilter", "8")
        assert {"edmonds-coho-derby", "everett-coho-derby"}.issubset(ids()), ids()
        press("#resetBtn")
        press("#familyBtn")
        assert 0 < len(ids()) < len(full), ids()
        expect(loc("#familyBtn")).to_have_attribute("aria-pressed", "true")
        expect(loc("#derbyCount")).to_have_text(f"{len(ids())} derbies shown")

    def plan():
        derbies()
        button = '#calendarList [data-plan-id="edmonds-coho-derby"]'
        press(button)
        expect(loc(button)).to_have_attribute("aria-pressed", "true")
        expect(loc("#planCount")).to_have_text("1")
        page.reload()
        expect(loc(button)).to_have_attribute("aria-pressed", "true")
        press("#planBtn")
        assert ids() == {"edmonds-coho-derby"}, ids()
        press(button)
        expect(loc("#calendarList .empty")).to_be_visible()
        expect(loc("#planCount")).to_have_text("0")
        page.reload()
        # This history entry keeps the My plan filter even after its last item is removed.
        expect(loc("#planBtn")).to_have_attribute("aria-pressed", "true")
        expect(loc("#calendarList .empty")).to_be_visible()
        expect(loc("#planCount")).to_have_text("0")
        press("#planBtn")
        expect(loc("#planBtn")).to_have_attribute("aria-pressed", "false")
        expect(loc(button)).to_have_attribute("aria-pressed", "false")

    def calendar():
        derbies()
        rows = {"baker-lake-sockeye-derby": "July 12 - August 31, 2026",
                "brewster-king-salmon-derby": "July 30 - August 1, 2027",
                "wdfw-trout-derby": "April 25 - October 31, 2026"}
        data = json.loads((SITE / "data/derbies/derbies.json").read_text(encoding="utf8"))
        current = {r["id"]: r["dates"] for r in data if r["id"] in rows}
        assert rows == current, f"Recheck the August date fixtures: {current}"
        assert rows.keys() <= ids(), "multi-month fixtures missing"
        select("#monthFilter", "7")
        assert "resurrection-derby" in ids() and "edmonds-coho-derby" not in ids(), ids()
        missing = sorted(rows.keys() - ids())
        if missing:
            raise AssertionError("August filter dropped " + ", ".join(k + " " + rows[k] for k in missing))

    def records():
        derbies()
        expect(loc("#recordsBody tr").first.locator("td strong").first).to_be_visible()
        winners = loc('#calendarList [data-derby-id="resurrection-derby"] .fb-tally')
        press(winners.locator("summary"))
        expect(winners.locator(".fb-tally-list li").first).to_be_visible()
        press(winners.locator("summary"))
        expect(winners.locator(".fb-tally-list")).to_be_hidden()
        for fold, item in (("#pastFold", "#pastList .fb-card"), ("#wdfwFold", "#wdfwList li strong"),
                           ("details:has(.glos)", ".glos")):
            press(fold + " > summary")
            expect(loc(item).first).to_be_visible()
            press(fold + " > summary")
            expect(loc(item).first).to_be_hidden()

    case("theme persistence and menu keyboard dismissal", theme_and_focus)
    case("Home and Privacy round trip", home)
    case("Gear preview, Field Book rigs, Back and directory", gear)
    case("Charters entry", route_charters)
    # Exercise fresh profiles before the explicit Shore trip persists st_activity.
    case("Field Book entry", route_book)
    case("Live map destination", route_map)
    case("Saved Home Water, explicit location and Back", saved_water)
    case("My water entry", route_water)
    case("Map to Book, chapter, Back to Map and Forward", map_book)
    case("Fish guide restores keyboard focus", fish_guide)
    case("Invalid links and encoded Field Book sections", fragments)
    case("Selected trip opens its chapter, including after Back", planner_book)
    case("Search from Privacy", route_search)
    if not menu:
        case("Charter deep link and filter reset", guides)
        case("Verified directory failure and retry", retry_directory)
        case("Sponsors and directory footer destinations", footer)
        case("Six chapters, references, sources and legacy Guides redirect", chapters)
        case("Plate detail in light and dark", zoom)
        case("Derby species, water, month, starter and family filters", filters)
        case("Derby save, reload, filter and remove", plan)
        case("Derby calendar spanning August", calendar)
        case("Derby records and three disclosure controls", records)
    ctx.close()
    rows = CASES[first:]
    PROFILES.append(dict(width=width, cases=len(rows), actions=actions, pointer=clicks, selects=actions - clicks, blocked=blocked,
                         passed=sum(x["status"] == "pass" for x in rows),
                         failed=sum(x["status"] == "fail" for x in rows)))


if __name__ == "__main__":
    expect.set_options(timeout=4000)
    with LocalServer(("127.0.0.1", 0), partial(Site, directory=str(SITE))) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as pw:
                browser = pw.chromium.launch()
                for width in (390, 980, 1440):
                    run(browser, f"http://127.0.0.1:{server.server_port}", width)
                browser.close()
        finally:
            server.shutdown()
    print(json.dumps(dict(profiles=PROFILES, cases=CASES)))
