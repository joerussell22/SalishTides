"""ST29-587A-REPAIR-01 Stream 1 Strict Disjoint Playwright Navigation Companion.

Zero edits to scripts/directory_clicks.py or tests/plan_w_directory_clicks.py.
Real pointer taps (390) & clicks (980, 1440), real keyboard presses, zero force=True,
zero dispatchEvent bypasses, zero external network requests, SW-04 RAM <= 88% &
competing-browser prelaunch guard.
Exits 0 ONLY when failed == 0, skipped == 0, len(missing) == 0, and executed == expected.
"""
import argparse
import ctypes
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import subprocess
import sys
from threading import Thread
from urllib.parse import parse_qsl, urlencode, urljoin, urlsplit

SITE = Path(__file__).resolve().parents[1] / "site"
HARD_RAM_LIMIT_PCT = 88.0
WA_LON_MIN, WA_LON_MAX = -124.85, -116.91
WA_LAT_MIN, WA_LAT_MAX = 45.54, 49.00
LEGACY_PLAN_W_DIFFS_SEPARATE = 28

EXPECTED_BASE_22 = [
    "theme persistence and menu keyboard dismissal",
    "Home and Privacy round trip",
    "Gear preview, Field Book rigs, Back and directory",
    "Charters entry",
    "Field Book entry",
    "Live map destination",
    "Saved Home Water, explicit location and Back",
    "My water entry",
    "Map to Book, chapter, Back to Map and Forward",
    "Fish guide restores keyboard focus",
    "Invalid links and encoded Field Book sections",
    "Selected trip opens its chapter, including after Back",
    "Search from Privacy",
    "Charter deep link and filter reset",
    "Verified directory failure and retry",
    "Sponsors and directory footer destinations",
    "Six chapters, references, sources and legacy Guides redirect",
    "Plate detail in light and dark",
    "Derby species, water, month, starter and family filters",
    "Derby save, reload, filter and remove",
    "Derby calendar spanning August",
    "Derby records and three disclosure controls",
]
EXPECTED_MENU_13 = EXPECTED_BASE_22[:13]
DEDICATED_S1_5 = [
    "plain_puget_start_and_first_frame",
    "statewide_overview_5_regions_pick_return_and_no_premature_pins",
    "saved_and_deep_link_precedence",
    "chart_reader_manual_chapter_back_forward_with_day_and_private_wp",
    "reset_and_persistence_no_data_loss",
]


class MEMORYSTATUSEX(ctypes.Structure):
    _fields_ = [
        ("dwLength", ctypes.c_ulong),
        ("dwMemoryLoad", ctypes.c_ulong),
        ("ullTotalPhys", ctypes.c_ulonglong),
        ("ullAvailPhys", ctypes.c_ulonglong),
        ("ullTotalPageFile", ctypes.c_ulonglong),
        ("ullAvailPageFile", ctypes.c_ulonglong),
        ("ullTotalVirtual", ctypes.c_ulonglong),
        ("ullAvailVirtual", ctypes.c_ulonglong),
        ("ullAvailExtendedVirtual", ctypes.c_ulonglong),
    ]


def get_ram_status():
    if os.name == "nt":
        st = MEMORYSTATUSEX()
        st.dwLength = ctypes.sizeof(MEMORYSTATUSEX)
        if not ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(st)):
            return {"used_pct": 100.0, "free_gb": 0.0, "total_gb": 0.0, "error": "GlobalMemoryStatusEx failed"}
        used_pct = round(((st.ullTotalPhys - st.ullAvailPhys) / st.ullTotalPhys) * 100.0, 2)
        return {
            "used_pct": used_pct,
            "free_gb": round(st.ullAvailPhys / (1024 ** 3), 2),
            "total_gb": round(st.ullTotalPhys / (1024 ** 3), 2),
        }
    try:
        info = {}
        for line in Path("/proc/meminfo").read_text(encoding="utf8").splitlines():
            parts = line.split()
            if len(parts) >= 2:
                info[parts[0].rstrip(":")] = int(parts[1])
        total_kb = info.get("MemTotal", 0)
        avail_kb = info.get("MemAvailable", info.get("MemFree", 0))
        if total_kb <= 0:
            return {"used_pct": 100.0, "free_gb": 0.0, "total_gb": 0.0, "error": "MemTotal unavailable"}
        used_pct = round(((total_kb - avail_kb) / total_kb) * 100.0, 2)
        return {
            "used_pct": used_pct,
            "free_gb": round(avail_kb / (1024 ** 2), 2),
            "total_gb": round(total_kb / (1024 ** 2), 2),
        }
    except Exception as exc:
        return {"used_pct": 100.0, "free_gb": 0.0, "total_gb": 0.0, "error": str(exc)}


def compute_owned_pid_set(items, my_pid, my_ppid):
    by_pid, children_map = {}, {}
    for p in items:
        pid = int(p.get("ProcessId") or 0)
        ppid = int(p.get("ParentProcessId") or 0)
        if pid > 0:
            by_pid[pid] = p
            children_map.setdefault(ppid, []).append(pid)
    excluded = {my_pid}
    cur = my_ppid
    for _ in range(8):
        if cur <= 0 or cur in excluded:
            break
        excluded.add(cur)
        parent = by_pid.get(cur, {}).get("ParentProcessId")
        cur = int(parent) if parent else 0
    queue, seen = [my_pid], set()
    while queue:
        node = queue.pop(0)
        if node in seen:
            continue
        seen.add(node)
        excluded.add(node)
        for ch in children_map.get(node, []):
            if ch not in seen:
                queue.append(ch)
    return excluded


def scan_competing_processes(items, my_pid, my_ppid):
    excluded = compute_owned_pid_set(items, my_pid, my_ppid)
    automated_pat = re.compile(
        r"(ms-playwright|playwright[/\\]driver|playwright_sync|chromium_headless_shell|chrome-headless-shell|"
        r"headless_shell|minibrowser|puppeteer|selenium|directory_clicks|plan_w_directory_clicks|"
        r"st29_587a_.*browser|st29_587a_nav_companion|audit_invariants)",
        re.IGNORECASE,
    )
    browser_bin_pat = re.compile(
        r"^(chrome|chromium|msedge|firefox|webkit|minibrowser|playwright|headless_shell|chrome-headless-shell)(\.exe)?$",
        re.IGNORECASE,
    )
    headless_flag_pat = re.compile(r"(--headless\b|--inspector\b|--remote-debugging-pipe)", re.IGNORECASE)
    ignore = {"openconsole.exe", "conhost.exe", "powershell.exe", "pwsh.exe", "cmd.exe"}
    competing = []
    for p in items:
        pid = int(p.get("ProcessId") or 0)
        if pid <= 0 or pid in excluded:
            continue
        name = str(p.get("Name") or "")
        cmd = str(p.get("CommandLine") or "")
        low = name.lower()
        if low in ignore and ("Get-CimInstance Win32_Process" in cmd or low in {"openconsole.exe", "conhost.exe"}):
            continue
        if automated_pat.search(name) or automated_pat.search(cmd):
            competing.append({"pid": pid, "name": name, "reason": "external_automated_browser_or_playwright_process"})
        elif browser_bin_pat.match(name) and headless_flag_pat.search(cmd):
            competing.append({"pid": pid, "name": name, "reason": "external_headless_browser_process"})
    return competing


def detect_competing_browser_jobs():
    my_pid, my_ppid = os.getpid(), os.getppid()
    try:
        if os.name == "nt":
            ps = (
                "$p = Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId, Name, CommandLine; "
                "$p | ConvertTo-Json -Compress"
            )
            raw = subprocess.check_output(
                ["powershell", "-NoProfile", "-Command", ps], text=True, stderr=subprocess.PIPE, timeout=15
            ).strip()
            items = json.loads(raw) if raw else []
            if isinstance(items, dict):
                items = [items]
        else:
            raw = subprocess.check_output(["ps", "-eo", "pid=,ppid=,comm=,args="], text=True, timeout=10)
            items = []
            for line in raw.splitlines():
                parts = line.strip().split(None, 3)
                if len(parts) >= 3:
                    items.append({
                        "ProcessId": int(parts[0]),
                        "ParentProcessId": int(parts[1]),
                        "Name": parts[2],
                        "CommandLine": parts[3] if len(parts) > 3 else parts[2],
                    })
        competing = scan_competing_processes(items, my_pid=my_pid, my_ppid=my_ppid)
        return {"competing_count": len(competing), "competing": competing, "scan_error": None}
    except Exception as exc:
        return {"competing_count": 1, "competing": [], "scan_error": str(exc)}


def check_prelaunch_guard(ram_limit_pct=HARD_RAM_LIMIT_PCT, ram_override=None, competing_override=None):
    ram = ram_override if ram_override is not None else get_ram_status()
    comp = competing_override if competing_override is not None else detect_competing_browser_jobs()
    reasons = []
    if ram.get("error"):
        reasons.append(f"ram_probe_error: {ram['error']}")
    if float(ram.get("used_pct", 100.0)) >= float(ram_limit_pct):
        reasons.append(f"ram_at_or_above_limit: {ram.get('used_pct')}% >= {ram_limit_pct}%")
    if comp.get("scan_error"):
        reasons.append(f"process_scan_error: {comp['scan_error']}")
    if int(comp.get("competing_count", 0)) > 0:
        reasons.append(f"competing_browsers_detected: {comp.get('competing_count')}")
    return {"ok": len(reasons) == 0, "reasons": reasons, "ram_limit_pct": ram_limit_pct, "ram": ram, "competing": comp}


def self_test_guard():
    g_ram = check_prelaunch_guard(
        ram_limit_pct=88.0,
        ram_override={"used_pct": 88.0, "free_gb": 3.8, "total_gb": 32.0},
        competing_override={"competing_count": 0, "competing": [], "scan_error": None},
    )
    assert g_ram["ok"] is False and any("ram_at_or_above_limit" in r for r in g_ram["reasons"]), g_ram
    fake_procs = [
        {"ProcessId": 100, "ParentProcessId": 1, "Name": "python.exe", "CommandLine": "python st29_587a_nav_companion.py"},
        {"ProcessId": 200, "ParentProcessId": 100, "Name": "chromium.exe", "CommandLine": "ms-playwright\\chromium --headless"},
        {"ProcessId": 999, "ParentProcessId": 1, "Name": "chrome-headless-shell.exe", "CommandLine": "ms-playwright\\chromium --headless"},
    ]
    found = scan_competing_processes(fake_procs, my_pid=100, my_ppid=1)
    assert [p["pid"] for p in found] == [999], found
    g_comp = check_prelaunch_guard(
        ram_limit_pct=88.0,
        ram_override={"used_pct": 62.0, "free_gb": 12.0, "total_gb": 32.0},
        competing_override={"competing_count": len(found), "competing": found, "scan_error": None},
    )
    assert g_comp["ok"] is False and any("competing_browsers_detected" in r for r in g_comp["reasons"]), g_comp
    g_ok = check_prelaunch_guard(
        ram_limit_pct=88.0,
        ram_override={"used_pct": 62.0, "free_gb": 12.0, "total_gb": 32.0},
        competing_override={"competing_count": 0, "competing": [], "scan_error": None},
    )
    assert g_ok["ok"] is True and g_ok["reasons"] == [], g_ok
    return {"self_test": "pass", "browser_launched": False, "cases_verified": 3}


class LocalServer(ThreadingHTTPServer):
    request_queue_size = 64


class Site(SimpleHTTPRequestHandler):
    def do_GET(self):
        path = urlsplit(self.path).path
        if path in ("/map", "/book", "/my-water", "/gear"):
            self.path = path + ".html"
        super().do_GET()

    def log_message(self, *args):
        pass


def expected_manifest(widths):
    names = []
    for w in widths:
        base = EXPECTED_MENU_13 if (900 <= w < 1100) else EXPECTED_BASE_22
        for n in base + DEDICATED_S1_5:
            names.append(f"{w}:{n}")
    return names


def run_width(browser, origin, width, cases, profiles):
    from playwright.sync_api import expect

    phone, menu = width < 900, 900 <= width < 1100
    ctx = browser.new_context(
        viewport={"width": width, "height": 844 if phone else 960},
        is_mobile=phone,
        has_touch=phone,
        service_workers="block",
        reduced_motion="reduce",
        timezone_id="America/Los_Angeles",
    )
    actions = blocked = clicks = 0
    errors = []
    first = len(cases)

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
    page.set_default_timeout(5000)
    page.on("pageerror", lambda error: errors.append((getattr(error, "stack", None) or str(error))[:1500]))
    loc = page.locator

    def case(name, fn):
        errors.clear()
        status, detail = "pass", ""
        try:
            fn()
        except Exception as exc:
            status, detail = "fail", f"{type(exc).__name__}: {exc}"[:800]
        if errors:
            status, detail = "fail", f"{detail} page errors: {errors[:2]}"
        cases.append(dict(key=f"{width}:{name}", width=width, name=name, status=status, detail=detail,
                          destination=page.url.removeprefix(origin)))

    def go(path):
        response = page.goto(origin + path)
        assert response and response.ok, f"GET {path} returned {response and response.status}"

    def press(item):
        nonlocal actions, clicks
        target = loc(item) if isinstance(item, str) else item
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
        if selector == "#map":
            page.wait_for_load_state("domcontentloaded", timeout=10000)
        expect(loc(selector)).to_be_visible()
        if text:
            expect(loc(selector)).to_contain_text(text)

    def public_trip(url, path, params, fragment=""):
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

    def chapter_menu():
        if loc("#bkTocBtn").is_visible():
            press("#bkTocBtn")
            expect(loc("#bkTocBtn")).to_have_attribute("aria-expanded", "true")

    # ---- 57 Reconciled Directory Journeys ----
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

    def home():
        go("/privacy.html")
        nav("Home")
        arrived("/", "h1", "A day on the Sound.")
        press("footer a[href='./privacy.html']")
        arrived("/privacy.html", "#detailsHeading", "What we do")
        expect(loc("#countingHeading")).to_be_visible()
        press(".stnav-brand")
        arrived("/", "h1", "A day on the Sound.")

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
        arrived("/read.html", "#ch-salt h1", "First light on the pier")
        public_trip(page.url, "/read.html", {})
        press(".colophon .reference")
        expect(loc("#h-salt")).to_contain_text("Puget Sound Salt")
        expect(loc("#h-salt")).to_be_visible()
        public_trip(page.url, "/book.html", {})
        nav("Chart")
        arrived("/map", "#map")
        expect(loc("html")).to_have_attribute("data-st-activity", "all")

    def route_map():
        go("/")
        expect(loc("#planArea")).to_have_value("edmonds")
        expect(loc("#planMode")).to_have_value("shore")
        for selector in ("#planMap", "#peekMap", "#peekLayers"):
            public_trip(loc(selector).get_attribute("href"), "/map", {})
        nav("Chart")
        arrived("/map", "#map")
        expect(loc("html")).to_have_attribute("data-st-activity", "all")
        page.wait_for_function("""() => window.SalishMap && window.SalishOverview &&
            ['relief-wa', 'relief-sound'].every(id => SalishMap.getLayer(id) && SalishMap.getSource(id))""",
                               timeout=10000)
        assert not page.evaluate("SalishOverview.isActive()")
        lon, lat = page.evaluate("SalishMap.getCenter().toArray()")
        assert -123.0 < lon < -121.9 and 47.35 < lat < 48.25, (lon, lat)
        go("/map?overview=wa")
        arrived("/map?overview=wa", "#map")
        expect(loc("#stOverviewBar")).to_contain_text("Pick a region")
        expect(loc(".st-wa-region-btn")).to_have_count(5)
        expect(loc(".st-wa-pin")).to_have_count(0)

    def saved_water():
        go("/")
        page.evaluate("localStorage.setItem('st_home_water', JSON.stringify({lat:47.04,lon:-122.9}))")
        try:
            nav("Chart")
            arrived("/map", "#map")
            page.wait_for_function("() => !!window.SalishMap", timeout=10000)
            assert page.evaluate("SalishMap.getCenter().toArray()") == [-122.9, 47.04]
            page.go_back()
            select("#planMonth", "mar")
            select("#planArea", "kingston")
            plan = {"month": "mar", "area": "kingston"}
            nav("Chart")
            expect(loc(".st-area-pin")).to_have_text("Kingston")
            public_trip(page.url, "/map", plan)
            page.go_back()
            expect(loc("#planArea")).to_have_value("kingston")
            public_trip(loc("#planMap").get_attribute("href"), "/map", plan)
        finally:
            page.evaluate("localStorage.removeItem('st_home_water')")

    def route_water():
        go("/")
        nav("My Water")
        arrived("/my-water", "#mwTitle", "My Water")
        expect(loc("#mwEmpty h3")).to_have_text("Mark your first spot")
        expect(loc("#mwTable")).to_be_hidden()

    def map_book():
        plan = dict(mode="shore", target="coho", month="mar", area="point-defiance", skill="seasoned", activity="shore")
        path = "/map?" + urlencode(plan) + "&lat=47.12345&lon=-122.98765#wp=private-test"
        go(path)
        nav("Book")
        expected = dict(from_map="1", **plan)
        expect(loc("#returnChart")).to_be_visible()
        public_trip(page.url, "/read.html", expected)
        public_trip(loc("#returnChart").get_attribute("href"), "/map", plan)
        press("#searchBtn")
        press('#contents .part a[href="#casting-jig-beach"]')
        expect(page).to_have_url(re.compile(r"#casting-jig-beach$"))
        assert loc("#returnChart").bounding_box()["height"] >= 44
        press("#returnChart")
        arrived(path, "#map")
        page.go_forward()
        expect(loc("#ch-salt h1")).to_be_visible()

    def fish_guide():
        go("/map#fish")
        expect(loc(".spf-x")).to_be_visible(timeout=10000)
        page.keyboard.press("Escape")
        expect(loc(".spf")).to_have_count(0)
        expect(loc("#searchBtn")).to_be_focused()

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
            public_trip(loc("#planBook").get_attribute("href"), "/read.html", plan, "ch-rigs")
            press("#planBook")
            expect(loc("#downrigger-trolling h1")).to_have_text("Trolling with a downrigger")
            page.go_back()
            expect(loc("#planArea")).to_have_value("point-defiance")
            public_trip(loc("#planMap").get_attribute("href"), "/map", plan)

    def route_search():
        go("/privacy.html")
        press(".stnav-search")
        arrived("/map#search", "#map")
        expect(loc("#searchBtn")).to_have_attribute("aria-expanded", "true", timeout=10000)
        expect(loc('.ds[role="dialog"] input[type="search"]')).to_be_visible()

    def guides():
        go("/charters.html?port=Neah-Bay&species=chinook&type=charter")
        expect(loc("#portFilter")).to_have_value("Neah Bay")
        expect(loc("#speciesFilter")).to_have_value("chinook")
        expect(loc('[data-type="charter"]')).to_have_attribute("aria-pressed", "true")
        press("#clearPortBtn")
        expect(loc("#portFilter")).to_have_value("")
        press("#resetFiltersBtn")
        expect(loc("#guidesList .is-error")).to_have_count(0)

    def retry_directory():
        page.route("**/data/guides.json", lambda r: r.fulfill(status=503, body=""), times=1)
        go("/charters.html")
        expect(loc("#guidesList [role=alert]")).to_contain_text("unavailable")
        press("#retryGuidesBtn")
        expect(loc("#guidesList .is-error")).to_have_count(0)
        expect(loc("#guidesCount")).to_contain_text("verified listing")

    def footer():
        go("/charters.html")
        press(".hero a[href='./sponsors.html']")
        arrived("/sponsors.html", "h1", "Sponsors")
        for path, title in (("privacy", "Privacy"), ("charters", "Local guides"), ("derbies", "Fishing derbies")):
            press(f'footer a[href="./{path}.html"]')
            arrived(f"/{path}.html", "h1", title)

    def chapters():
        go("/book.html")
        for chapter in ("salt", "coast", "rivers", "lakes", "species", "rigs"):
            chapter_menu()
            link = f'#bkTocList a[href="#ch-{chapter}"]'
            press(link)
            arrived("/book.html#ch-" + chapter, "#h-" + chapter)
            expect(loc(link)).to_have_attribute("aria-current", "true")
        chapter_menu()
        press('#bkTocList a[href="./charters.html"]')
        arrived("/charters.html", "#directoryHeading", "Verified directory")
        go("/guides.html?port=Neah-Bay")
        expect(page).to_have_url(origin + "/charters.html?port=Neah-Bay")
        expect(loc("#portFilter")).to_have_value("Neah Bay")

    def zoom():
        go("/book.html")
        for mode in ("light", "dark"):
            if loc("html").get_attribute("data-theme") != mode:
                press(f'.stnav-theme button[data-theme="{mode}"]')
            btn = '#ch-rivers [data-plate="P07"] .bk-plate-btn'
            expect(loc(btn + " img")).to_have_attribute("src", re.compile("/" + mode + "/"))
            press(btn)
            expect(loc("#bkZoom")).to_be_visible()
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
        press("#resetBtn")
        assert ids() == full

    def plan():
        derbies()
        button = '#calendarList [data-plan-id="edmonds-coho-derby"]'
        press(button)
        expect(loc("#planCount")).to_have_text("1")
        page.reload()
        expect(loc(button)).to_have_attribute("aria-pressed", "true")
        press(button)
        expect(loc("#planCount")).to_have_text("0")

    def calendar():
        derbies()
        select("#monthFilter", "7")
        assert "resurrection-derby" in ids() and "edmonds-coho-derby" not in ids(), ids()

    def records():
        derbies()
        expect(loc("#recordsBody tr").first.locator("td strong").first).to_be_visible()
        for fold, item in (("#pastFold", "#pastList .fb-card"), ("#wdfwFold", "#wdfwList li strong"),
                           ("details:has(.glos)", ".glos")):
            press(fold + " > summary")
            expect(loc(item).first).to_be_visible()
            press(fold + " > summary")
            expect(loc(item).first).to_be_hidden()

    # ---- 5 Dedicated Strict Stream-1 Journeys ----
    def plain_puget_start_and_first_frame():
        go("/")
        page.evaluate("""() => {
          localStorage.removeItem('st_home_water');
          localStorage.removeItem('st_last_view_v1');
          localStorage.removeItem('st_activity');
          localStorage.removeItem('st_water');
          localStorage.removeItem('st_access');
        }""")
        go("/map")
        page.wait_for_function("""() => window.SalishMap && window.SalishOverview &&
            ['relief-wa', 'relief-sound'].every(id => SalishMap.getLayer(id) && SalishMap.getSource(id))""",
                               timeout=10000)
        assert page.evaluate("SalishOverview.isActive()") is False
        expect(loc("#stOverviewBar")).to_be_hidden()
        expect(loc("#mapOverview")).to_have_count(0)
        lon, lat = page.evaluate("SalishMap.getCenter().toArray()")
        zoom_val = page.evaluate("SalishMap.getZoom()")
        assert -123.0 < lon < -121.9 and 47.35 < lat < 48.25, (lon, lat)
        assert 7.5 < zoom_val < 10.5, zoom_val

    def statewide_overview_5_regions_pick_return_and_no_premature_pins():
        go("/")
        page.evaluate("""() => {
          localStorage.removeItem('st_home_water');
          localStorage.removeItem('st_last_view_v1');
          localStorage.removeItem('st_activity');
          localStorage.removeItem('st_water');
          localStorage.removeItem('st_access');
        }""")
        go("/map?overview=wa")
        page.wait_for_function("() => window.SalishOverview && SalishOverview.isActive() && SalishOverview.getLevel() === 'statewide'", timeout=10000)
        expect(loc("#stOverviewBar")).to_contain_text("Pick a region")
        expect(loc(".st-wa-region-btn")).to_have_count(5)
        labels = {t.strip() for t in loc(".st-wa-region-btn").all_text_contents()}
        assert labels == {"Coast Range", "Puget Basin", "Cascade Range", "Columbia Plateau", "Okanogan Highlands"}, labels
        expect(loc(".st-wa-pin")).to_have_count(0)
        # Zero premature place/station/water pins visible in Level 1
        premature = page.evaluate("""() => {
          const els = [...document.querySelectorAll('.wpill,.mk,.coast-pin,.lt-pin')];
          return els.filter(e => e.checkVisibility && e.checkVisibility({opacityProperty:true,visibilityProperty:true})).length;
        }""")
        assert premature == 0, f"premature pins visible in Level 1 overview: {premature}"
        # Pick Puget Basin -> Level 2
        press(loc(".st-wa-region-btn", has_text="Puget Basin"))
        page.wait_for_function("() => SalishOverview.getLevel() === 'region'", timeout=8000)
        expect(loc("#stOverviewBar")).to_contain_text("Pick a place or zoom in")
        expect(loc("#stAllRegionsBtn")).to_be_visible()
        assert loc(".st-wa-pin").count() >= 1, "Level 2 renders regional place pins"
        # Return via #stAllRegionsBtn
        press("#stAllRegionsBtn")
        page.wait_for_function("() => SalishOverview.getLevel() === 'statewide'", timeout=8000)
        expect(loc(".st-wa-region-btn")).to_have_count(5)
        # Re-pick & return via Escape
        press(loc(".st-wa-region-btn", has_text="Puget Basin"))
        page.wait_for_function("() => SalishOverview.getLevel() === 'region'", timeout=8000)
        page.keyboard.press("Escape")
        page.wait_for_function("() => SalishOverview.getLevel() === 'statewide'", timeout=8000)
        # Re-pick & return via browser Back
        press(loc(".st-wa-region-btn", has_text="Puget Basin"))
        page.wait_for_function("() => SalishOverview.getLevel() === 'region'", timeout=8000)
        page.go_back()
        page.wait_for_function("() => SalishOverview.getLevel() === 'statewide'", timeout=8000)

    def saved_and_deep_link_precedence():
        go("/")
        page.evaluate("""() => {
          localStorage.setItem('st_last_view_v1', JSON.stringify({lat:47.30,lon:-122.52,zoom:11}));
          localStorage.setItem('st_home_water', JSON.stringify({lat:47.04,lon:-122.90}));
          localStorage.setItem('st-waypoints', JSON.stringify([{id:'wp-prec-1',name:'Saved Pin',lat:47.82,lon:-122.41}]));
        }""")
        try:
            # Protected 587a1850 precedence: st_home_water beats st_last_view_v1 on plain /map
            go("/map")
            page.wait_for_function("() => !!window.SalishMap", timeout=10000)
            c1 = page.evaluate("SalishMap.getCenter().toArray()")
            assert abs(c1[0] - (-122.90)) < 0.02 and abs(c1[1] - 47.04) < 0.02, c1
            # Protected 587a1850 startup precedence: pre-seeded st_home_water also holds precedence on ?overview=wa
            go("/map?overview=wa")
            page.wait_for_function("() => !!window.SalishMap && !!window.SalishOverview", timeout=10000)
            assert page.evaluate("SalishOverview.isActive()") is False
            # ?area=kingston beats st_home_water (shows Kingston area pin)
            go("/map?area=kingston")
            page.wait_for_function("() => !!window.SalishMap && !!window.SalishOverview", timeout=10000)
            assert page.evaluate("SalishOverview.isActive()") is False
            expect(loc(".st-area-pin")).to_have_text("Kingston")
            # #map= beats st_home_water & ?overview=wa
            go("/map?overview=wa#map=11/47.81/-122.38")
            page.wait_for_function("() => !!window.SalishMap && !!window.SalishOverview", timeout=10000)
            assert page.evaluate("SalishOverview.isActive()") is False
            c2 = page.evaluate("SalishMap.getCenter().toArray()")
            assert abs(c2[0] - (-122.38)) < 0.05 and abs(c2[1] - 47.81) < 0.05, c2
            # Matched local #wp= resolves & strips hash cleanly on /map
            go("/map#wp=wp-prec-1")
            page.wait_for_function("() => !!window.SalishMap && location.hash === ''", timeout=10000)
            assert "#wp=" not in page.url
        finally:
            page.evaluate("localStorage.removeItem('st_home_water'); localStorage.removeItem('st_last_view_v1'); localStorage.removeItem('st-waypoints');")

    def chart_reader_manual_chapter_back_forward_with_day_and_private_wp():
        plan = dict(mode="shore", target="coho", month="mar", date="2026-03-15",
                    area="point-defiance", skill="seasoned", activity="shore")
        path = "/map?" + urlencode(plan) + "&lat=47.12345&lon=-122.98765#wp=private-test"
        expected = dict(from_map="1", **plan)
        go(path)
        nav("Book")
        expect(loc("#returnChart")).to_be_visible()
        assert loc("#returnChart").bounding_box()["height"] >= 44
        public_trip(page.url, "/read.html", expected)
        public_trip(loc("#returnChart").get_attribute("href"), "/map", plan)
        press("#searchBtn")
        press('#contents .part a[href="#casting-jig-beach"]')
        public_trip(page.url, "/read.html", expected, "casting-jig-beach")
        press(".colophon .reference")
        expect(loc(".bk-back")).to_be_visible()
        assert loc(".bk-back").bounding_box()["height"] >= 44
        public_trip(page.url, "/book.html", expected)
        chapter_menu()
        press('#bkTocList a[href="#ch-rigs"]')
        expect(page).to_have_url(re.compile(r"/book\.html\?.*#ch-rigs$"))
        public_trip(page.url, "/book.html", expected, "ch-rigs")
        page.go_back()
        expect(page).to_have_url(re.compile(r"/book\.html\?[^#]*$"))
        page.go_forward()
        expect(page).to_have_url(re.compile(r"/book\.html\?.*#ch-rigs$"))
        public_trip(page.url, "/book.html", expected, "ch-rigs")
        press(".bk-back")
        arrived(path, "#map")
        page.go_forward()
        expect(page).to_have_url(re.compile(r"/read\.html\?"))
        public_trip(page.url, "/read.html", expected)

    def reset_and_persistence_no_data_loss():
        # 1) Derby filter reset preserves saved derby plan
        go("/derbies.html")
        btn = '#calendarList [data-plan-id="edmonds-coho-derby"]'
        press(btn)
        expect(loc("#planCount")).to_have_text("1")
        press("#starterBtn")
        press("#resetBtn")
        page.reload()
        expect(loc("#planCount")).to_have_text("1")
        press(btn)
        expect(loc("#planCount")).to_have_text("0")
        # 2) Layers #layersClear preserves st_home_water & st-waypoints
        go("/map")
        page.evaluate("""() => {
          localStorage.setItem('st_home_water', JSON.stringify({lat:47.04,lon:-122.9}));
          localStorage.setItem('st-waypoints', JSON.stringify([{id:'wp-keep-1',name:'Keep',lat:47.7,lon:-122.4}]));
        }""")
        try:
            if loc("#layersBtn").is_visible():
                press("#layersBtn")
            else:
                open_menu()
                press('#zMore [data-z="layers"]')
            expect(loc("#layers")).to_be_visible()
            # Toggle a layer before #layersClear to verify reset works without wiping saved home water / waypoints
            if loc("#wLayer").is_visible() and loc("#wLayer").is_enabled():
                press("#wLayer")
            press("#layersClear")
            saved_ok = page.evaluate("() => !!localStorage.getItem('st_home_water') && !!localStorage.getItem('st-waypoints')")
            assert saved_ok is True, "#layersClear must preserve saved home water and waypoints"
        finally:
            page.evaluate("localStorage.removeItem('st_home_water'); localStorage.removeItem('st-waypoints');")

    case("theme persistence and menu keyboard dismissal", theme_and_focus)
    case("Home and Privacy round trip", home)
    case("Gear preview, Field Book rigs, Back and directory", gear)
    case("Charters entry", route_charters)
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
    case("plain_puget_start_and_first_frame", plain_puget_start_and_first_frame)
    case("statewide_overview_5_regions_pick_return_and_no_premature_pins", statewide_overview_5_regions_pick_return_and_no_premature_pins)
    case("saved_and_deep_link_precedence", saved_and_deep_link_precedence)
    case("chart_reader_manual_chapter_back_forward_with_day_and_private_wp", chart_reader_manual_chapter_back_forward_with_day_and_private_wp)
    case("reset_and_persistence_no_data_loss", reset_and_persistence_no_data_loss)

    ctx.close()
    rows = cases[first:]
    profiles.append(dict(
        width=width, cases=len(rows), actions=actions, pointer=clicks, selects=actions - clicks,
        blocked=blocked, passed=sum(x["status"] == "pass" for x in rows),
        failed=sum(x["status"] == "fail" for x in rows),
    ))


def main():
    global SITE
    parser = argparse.ArgumentParser(description="ST29-587A Stream 1 strict navigation companion (Playwright, offline, RAM-guarded).")
    parser.add_argument("--site", type=Path, default=SITE)
    parser.add_argument("--ram-limit", type=float, default=HARD_RAM_LIMIT_PCT)
    parser.add_argument("--widths", type=str, default="390,980,1440")
    parser.add_argument("--self-test-guard", action="store_true")
    parser.add_argument("--report", type=Path, default=None)
    args = parser.parse_args()

    if args.self_test_guard:
        print(json.dumps(self_test_guard()))
        return 0

    guard = check_prelaunch_guard(ram_limit_pct=args.ram_limit)
    if not guard["ok"]:
        payload = {"blocked": True, "browser_launched": False, "guard": guard}
        print(json.dumps(payload))
        return 2

    SITE = args.site.resolve()
    widths = [int(x.strip()) for x in args.widths.split(",") if x.strip()]
    expected = expected_manifest(widths)
    cases, profiles = [], []

    from playwright.sync_api import expect, sync_playwright
    expect.set_options(timeout=5000)
    with LocalServer(("127.0.0.1", 0), partial(Site, directory=str(SITE))) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as pw:
                browser = pw.chromium.launch(args=["--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost"])
                try:
                    for w in widths:
                        run_width(browser, f"http://127.0.0.1:{server.server_port}", w, cases, profiles)
                finally:
                    browser.close()
        finally:
            server.shutdown()

    executed_keys = [c["key"] for c in cases]
    missing = [k for k in expected if k not in set(executed_keys)]
    passed = sum(1 for c in cases if c["status"] == "pass")
    failed = sum(1 for c in cases if c["status"] == "fail")
    skipped = sum(1 for c in cases if c["status"] == "skip")
    result = {
        "blocked": False,
        "browser_launched": True,
        "guard": guard,
        "expected_count": len(expected),
        "executed_count": len(cases),
        "passed": passed,
        "failed": failed,
        "skipped": skipped,
        "missing": missing,
        "legacy_plan_w_diffs_counted_separately": LEGACY_PLAN_W_DIFFS_SEPARATE,
        "profiles": profiles,
        "cases": cases,
    }
    text = json.dumps(result, indent=2)
    if args.report:
        args.report.write_text(text + "\n", encoding="utf8")
    print(text)
    if failed != 0 or skipped != 0 or missing or len(cases) != len(expected):
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
