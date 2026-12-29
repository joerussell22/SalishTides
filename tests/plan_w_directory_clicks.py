"""Plan W companion to scripts/directory_clicks.py: real click/tap journeys against this
checkout only (no live requests or external submissions).

Changes from scripts/directory_clicks.py:
  1. Initial plain /map expectation in route_map() verifies the Atlas Regions Level 1
     statewide Washington overview (SalishOverview.isActive() === true,
     SalishOverview.getLevel() === "statewide", exactly 5 full-label region buttons,
     0 individual place pins on first paint, statewide WA centre/zoom rather than
     legacy Puget Sound [-122.48, 47.78] @ z=9.2, and explicit Level 1 "Pick a region"
     overview prompt rather than Level 2 "Pick a place or zoom in"), while retaining 100% of downstream journeys, saved_water(),
     assertions, and offline-only guards verbatim.
  2. Adds a fail-closed pre-launch guard enforcing RAM <= 90.0% and zero competing
     automated/headless browser jobs (refusing to launch Chromium when blocked).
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
CASES, PROFILES = [], []
HARD_RAM_LIMIT_PCT = 90.0
WA_LON_MIN, WA_LON_MAX = -124.85, -116.91
WA_LAT_MIN, WA_LAT_MAX = 45.54, 49.00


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


def compute_owned_pid_set(items, my_pid, my_ppid, owned_root_pids=None):
    by_pid = {}
    children_map = {}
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

    queue = [my_pid] + [int(x) for x in (owned_root_pids or set()) if int(x) > 0]
    seen = set()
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


def scan_competing_processes(items, my_pid, my_ppid, owned_root_pids=None, simulate_pid=None):
    excluded = compute_owned_pid_set(items, my_pid, my_ppid, owned_root_pids=owned_root_pids)
    automated_pat = re.compile(
        r"(ms-playwright|playwright[/\\]driver|playwright_sync|chromium_headless_shell|chrome-headless-shell|"
        r"headless_shell|minibrowser|puppeteer|selenium|run_grok_journeys|capture_q30|run_r3_journeys|"
        r"run_w_browser_qa|directory_clicks|plan_w_directory_clicks|diag_pw)",
        re.IGNORECASE,
    )
    browser_bin_pat = re.compile(
        r"^(chrome|chromium|msedge|firefox|webkit|minibrowser|playwright|headless_shell|chrome-headless-shell)(\.exe)?$",
        re.IGNORECASE,
    )
    headless_flag_pat = re.compile(r"(--headless\b|--inspector\b|--remote-debugging-pipe)", re.IGNORECASE)
    conpty_ignore = {"openconsole.exe", "conhost.exe", "powershell.exe", "pwsh.exe", "cmd.exe"}

    competing = []
    for p in items:
        pid = int(p.get("ProcessId") or 0)
        if pid <= 0 or pid in excluded:
            continue
        name = str(p.get("Name") or "")
        cmd = str(p.get("CommandLine") or "")
        low = name.lower()
        if low in conpty_ignore:
            if low in {"openconsole.exe", "conhost.exe"} or "Get-CimInstance Win32_Process" in cmd:
                continue
            if not re.search(
                r"(run_grok_journeys|capture_q30|run_r3_journeys|run_w_browser_qa|directory_clicks|playwright[/\\]driver)",
                cmd,
                re.IGNORECASE,
            ):
                continue
        if automated_pat.search(name) or automated_pat.search(cmd):
            competing.append({"pid": pid, "name": name, "reason": "external_automated_browser_or_playwright_process"})
        elif browser_bin_pat.match(name) and headless_flag_pat.search(cmd):
            competing.append({"pid": pid, "name": name, "reason": "external_headless_browser_process"})

    if simulate_pid is not None:
        competing.append({
            "pid": int(simulate_pid),
            "name": "simulated_competing_playwright.exe",
            "reason": "simulated_competing_job_guard_test",
            "simulated": True,
        })
    return competing


def detect_competing_browser_jobs(owned_root_pids=None, simulate_pid=None):
    my_pid = os.getpid()
    my_ppid = os.getppid()
    try:
        if os.name == "nt":
            ps_script = (
                "$procs = Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId, Name, CommandLine; "
                "$procs | ConvertTo-Json -Compress"
            )
            raw = subprocess.check_output(
                ["powershell", "-NoProfile", "-Command", ps_script],
                text=True,
                stderr=subprocess.PIPE,
                timeout=15,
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
        competing = scan_competing_processes(
            items, my_pid=my_pid, my_ppid=my_ppid, owned_root_pids=owned_root_pids, simulate_pid=simulate_pid
        )
        return {"competing_count": len(competing), "competing": competing, "scan_error": None}
    except Exception as exc:
        return {"competing_count": 1, "competing": [], "scan_error": str(exc)}


def check_prelaunch_guard(ram_limit_pct=HARD_RAM_LIMIT_PCT, ram_override=None, competing_override=None):
    ram = ram_override if ram_override is not None else get_ram_status()
    comp = competing_override if competing_override is not None else detect_competing_browser_jobs()
    reasons = []
    if ram.get("error"):
        reasons.append(f"ram_probe_error: {ram['error']}")
    if float(ram.get("used_pct", 100.0)) > float(ram_limit_pct):
        reasons.append(f"ram_above_limit: {ram.get('used_pct')}% > {ram_limit_pct}%")
    if comp.get("scan_error"):
        reasons.append(f"process_scan_error: {comp['scan_error']}")
    if int(comp.get("competing_count", 0)) > 0:
        reasons.append(f"competing_browsers_detected: {comp.get('competing_count')}")
    return {
        "ok": len(reasons) == 0,
        "reasons": reasons,
        "ram_limit_pct": ram_limit_pct,
        "ram": ram,
        "competing": comp,
    }


def self_test_guard():
    # 1. Refuses launch when RAM > 90%
    g_ram = check_prelaunch_guard(
        ram_override={"used_pct": 91.5, "free_gb": 2.7, "total_gb": 32.0},
        competing_override={"competing_count": 0, "competing": [], "scan_error": None},
    )
    assert g_ram["ok"] is False and any("ram_above_limit" in r for r in g_ram["reasons"]), g_ram

    # 2. Refuses launch when competing Playwright/browser exists (while excluding own PID)
    fake_procs = [
        {"ProcessId": 100, "ParentProcessId": 1, "Name": "python.exe", "CommandLine": "python plan_w_directory_clicks.py"},
        {"ProcessId": 200, "ParentProcessId": 100, "Name": "chromium.exe", "CommandLine": "ms-playwright\\chromium --headless"},
        {"ProcessId": 999, "ParentProcessId": 1, "Name": "chrome-headless-shell.exe", "CommandLine": "ms-playwright\\chromium --headless"},
    ]
    found = scan_competing_processes(fake_procs, my_pid=100, my_ppid=1)
    assert [p["pid"] for p in found] == [999], found
    g_comp = check_prelaunch_guard(
        ram_override={"used_pct": 62.0, "free_gb": 12.0, "total_gb": 32.0},
        competing_override={"competing_count": len(found), "competing": found, "scan_error": None},
    )
    assert g_comp["ok"] is False and any("competing_browsers_detected" in r for r in g_comp["reasons"]), g_comp

    # 3. Permits launch when RAM <= 90% and zero competing browsers
    clean = scan_competing_processes(fake_procs[:2], my_pid=100, my_ppid=1)
    assert clean == [], clean
    g_ok = check_prelaunch_guard(
        ram_override={"used_pct": 62.0, "free_gb": 12.0, "total_gb": 32.0},
        competing_override={"competing_count": 0, "competing": [], "scan_error": None},
    )
    assert g_ok["ok"] is True and g_ok["reasons"] == [], g_ok
    return {"self_test": "pass", "browser_launched": False, "cases_verified": 3}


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
    from playwright.sync_api import expect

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
    page.on("pageerror", lambda error: errors.append(str(error)))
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
        if menu or (phone and name in ("Charters", "My water")):
            open_menu()
        scope = ("#zMore" if name in ("Charters", "My water") else ".zdock") if phone else "#stnavMenu"
        press(loc(scope).get_by_role("link", name=name, exact=True))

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
        nav("Gear")
        arrived("/coming-soon.html", "#kits", "What to pack")
        expect(loc("html")).to_have_attribute("data-theme", "dark")
        expect(loc("main")).to_contain_text("Nothing is for sale")
        expect(loc("main")).to_contain_text("does not take bookings")
        expect(loc("main article h3")).to_have_text([
            "Possession Point & Shipwreck Trolling Pair", "Puget Sound Shore & Pier", "River Duo"])
        expect(loc("main form, main article a, main article button")).to_have_count(0)
        press('main a[href*="book.html"]')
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
        nav("Book" if phone else "Field Book")
        expect(page).not_to_have_url(origin + "/")
        expect(loc("#h-salt")).to_contain_text("Puget Sound Salt")
        expect(loc("#h-salt")).to_be_visible()
        public_trip(page.url, "/book.html", {})
        nav("Map" if phone else "Live map")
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
            public_trip(loc("#planBook").get_attribute("href"), "/book.html", plan, "ch-rigs")
            press("#planBook")
            expect(loc("#h-rigs")).to_be_visible()
            public_trip(page.url, "/book.html", plan, "ch-rigs")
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
        nav("Book" if phone else "Field Book")
        expected = dict(from_map="1", **plan)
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
        nav("My water")
        expect(page).not_to_have_url(origin + "/")
        arrived("/my-water", "#mwTitle", "My Water")
        expect(loc("#mwEmpty")).to_contain_text("No waypoints")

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
        nav("Map" if phone else "Live map")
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
        # Plan W (Atlas Regions) expectation: plain /map opens in Level 1 statewide WA overview
        # with exactly 5 full-label region buttons, 0 individual place pins, and Level 1
        # "Pick a region" (NOT Level 2 "Pick a place or zoom in") rather than legacy Puget Sound [-122.48, 47.78] @ z=9.2.
        ov = page.evaluate("""() => ({
          active: !!(window.SalishOverview && typeof window.SalishOverview.isActive === 'function' && window.SalishOverview.isActive()),
          level: (window.SalishOverview && typeof window.SalishOverview.getLevel === 'function') ? window.SalishOverview.getLevel() : null,
          regionCount: document.querySelectorAll('.st-wa-region-btn').length,
          regionLabels: Array.from(document.querySelectorAll('.st-wa-region-btn')).map(el => (el.textContent || '').trim()),
          placePinCount: document.querySelectorAll('.st-wa-pin').length,
          barText: (document.getElementById('stOverviewBar') && document.getElementById('stOverviewBar').textContent || '').trim(),
          center: SalishMap.getCenter().toArray(),
          zoom: SalishMap.getZoom()
        })""")
        assert ov["active"] is True, f"plain /map must enter explicit statewide overview: {ov}"
        assert ov["level"] == "statewide", f"plain /map must start at Level 1 statewide overview: {ov}"
        assert ov["regionCount"] == 5, f"plain /map must render exactly 5 region buttons on first paint: {ov}"
        expected_regions = {"Coast Range", "Puget Basin", "Cascade Range", "Columbia Plateau", "Okanogan Highlands"}
        assert set(ov["regionLabels"]) == expected_regions, f"expected exact 5 full region labels: {ov}"
        assert ov["placePinCount"] == 0, f"plain /map Level 1 must render 0 individual place pins on first paint: {ov}"
        lon, lat = ov["center"]
        assert WA_LON_MIN <= lon <= WA_LON_MAX and WA_LAT_MIN <= lat <= WA_LAT_MAX, f"overview centre outside WA bounds: {ov}"
        assert ov["zoom"] < 9.0, f"plain /map overview must fit statewide WA (zoom < 9.0): {ov}"
        assert not (abs(lon - (-122.48)) < 0.02 and abs(lat - 47.78) < 0.02 and ov["zoom"] >= 9.0), (
            f"plain /map must not remain on legacy Puget centre [-122.48, 47.78] @ z>=9: {ov}"
        )
        expect(loc("#stOverviewBar")).to_contain_text("Pick a region")
        assert "Pick a place or zoom in" not in ov["barText"], (
            f"Level 1 statewide overview bar must say 'Pick a region' (NOT 'Pick a place or zoom in'): {ov}"
        )
        expect(loc("#searchBtn")).to_be_visible()

    def saved_water():
        go("/")
        page.evaluate("localStorage.setItem('st_home_water', JSON.stringify({lat:47.04,lon:-122.9}))")
        try:
            nav("Map" if phone else "Live map")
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
            nav("Map" if phone else "Live map")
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
        arrived("/", "h1", "Washington Waters")
        press("footer a[href='./privacy.html']")
        arrived("/privacy.html", "#detailsHeading", "What we do")
        expect(loc("#countingHeading")).to_be_visible()
        press(".stnav-brand")
        arrived("/", "h1", "Washington Waters")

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
        press('#bkTocList a[href="./guides.html"]')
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


def main():
    global SITE
    parser = argparse.ArgumentParser(description="Plan W companion directory click/tap journeys with pre-launch RAM/browser guard.")
    parser.add_argument("--site", type=Path, default=SITE, help="Path to site/ directory to test (default: checkout site/).")
    parser.add_argument("--ram-limit", type=float, default=HARD_RAM_LIMIT_PCT, help="Hard RAM percent limit (default: 90.0).")
    parser.add_argument("--self-test-guard", action="store_true", help="Run offline guard self-tests without launching any browser.")
    args = parser.parse_args()

    if args.self_test_guard:
        print(json.dumps(self_test_guard()))
        return 0

    guard = check_prelaunch_guard(ram_limit_pct=args.ram_limit)
    if not guard["ok"]:
        print(json.dumps({"blocked": True, "browser_launched": False, "guard": guard}))
        return 2

    SITE = args.site.resolve()
    from playwright.sync_api import expect, sync_playwright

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
    print(json.dumps(dict(blocked=False, browser_launched=True, guard=guard, profiles=PROFILES, cases=CASES)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
