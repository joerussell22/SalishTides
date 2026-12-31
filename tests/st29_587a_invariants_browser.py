"""ST29-587A-REPAIR-01 Stream 2 Strict Disjoint Playwright Invariants Companion.

Zero edits to scripts/audit_invariants.mjs.
Covers 345x780, 390x844, 1440x900, 5120x1440 x light/dark:
  1. Clam Layers close hit-stack/bounds/dismiss/WA DOH link (zero force=True)
  2. Rivers marine chrome across unset/Shore/Boat + return to Salt/Boat (non-assumption of stLayer)
  3. Double Bluff 12 months [5,6] (May, June) + caveat + c.note + >=12px + wrong-month negative control
  4. Hydrated topic links + focus/Back/Forward + 3 negative controls (dead-target, covering-panel, stale-water)
  5. Adjacent pin taps in BOTH phone themes (light & dark at 345x780 & 390x844) with zero force=True
  6. Wide HUD centering at 5120x1440 (<=2160px safe zone) & phone chart canvas >=72%
SW-04 RAM <= 88% & competing-browser prelaunch guard (--self-test-guard, exit 2 if blocked).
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
from urllib.parse import urlsplit

SITE = Path(__file__).resolve().parents[1] / "site"
HARD_RAM_LIMIT_PCT = 88.0
DEFAULT_ENVS = [
    (345, 780, "light"), (345, 780, "dark"),
    (390, 844, "light"), (390, 844, "dark"),
    (1440, 900, "light"), (1440, 900, "dark"),
    (5120, 1440, "light"), (5120, 1440, "dark"),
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
        return {"used_pct": used_pct, "free_gb": round(st.ullAvailPhys / (1024 ** 3), 2), "total_gb": round(st.ullTotalPhys / (1024 ** 3), 2)}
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
        return {"used_pct": round(((total_kb - avail_kb) / total_kb) * 100.0, 2), "free_gb": round(avail_kb / (1024 ** 2), 2), "total_gb": round(total_kb / (1024 ** 2), 2)}
    except Exception as exc:
        return {"used_pct": 100.0, "free_gb": 0.0, "total_gb": 0.0, "error": str(exc)}


def detect_competing_browser_jobs():
    my_pid, my_ppid = os.getpid(), os.getppid()
    try:
        if os.name == "nt":
            ps = "$p = Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId, Name, CommandLine; $p | ConvertTo-Json -Compress"
            raw = subprocess.check_output(["powershell", "-NoProfile", "-Command", ps], text=True, stderr=subprocess.PIPE, timeout=15).strip()
            items = json.loads(raw) if raw else []
            if isinstance(items, dict):
                items = [items]
        else:
            raw = subprocess.check_output(["ps", "-eo", "pid=,ppid=,comm=,args="], text=True, timeout=10)
            items = []
            for line in raw.splitlines():
                parts = line.strip().split(None, 3)
                if len(parts) >= 3:
                    items.append({"ProcessId": int(parts[0]), "ParentProcessId": int(parts[1]), "Name": parts[2], "CommandLine": parts[3] if len(parts) > 3 else parts[2]})
        by_pid, children = {}, {}
        for p in items:
            pid, ppid = int(p.get("ProcessId") or 0), int(p.get("ParentProcessId") or 0)
            if pid > 0:
                by_pid[pid] = p
                children.setdefault(ppid, []).append(pid)
        excluded = {my_pid}
        cur = my_ppid
        for _ in range(8):
            if cur <= 0 or cur in excluded:
                break
            excluded.add(cur)
            cur = int(by_pid.get(cur, {}).get("ParentProcessId") or 0)
        q = [my_pid]
        while q:
            n = q.pop(0)
            for ch in children.get(n, []):
                if ch not in excluded:
                    excluded.add(ch)
                    q.append(ch)
        pat = re.compile(r"(ms-playwright|playwright[/\\]driver|chromium_headless_shell|chrome-headless-shell|headless_shell|puppeteer|selenium|audit_invariants)", re.I)
        comp = []
        for p in items:
            pid = int(p.get("ProcessId") or 0)
            if pid <= 0 or pid in excluded:
                continue
            name, cmd = str(p.get("Name") or ""), str(p.get("CommandLine") or "")
            if "Get-CimInstance Win32_Process" in cmd:
                continue
            if pat.search(name) or pat.search(cmd):
                comp.append({"pid": pid, "name": name})
        return {"competing_count": len(comp), "competing": comp, "scan_error": None}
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
    g1 = check_prelaunch_guard(88.0, {"used_pct": 89.2, "free_gb": 3.4, "total_gb": 32.0}, {"competing_count": 0, "competing": [], "scan_error": None})
    assert g1["ok"] is False
    g2 = check_prelaunch_guard(88.0, {"used_pct": 60.0, "free_gb": 12.0, "total_gb": 32.0}, {"competing_count": 1, "competing": [{"pid": 999}], "scan_error": None})
    assert g2["ok"] is False
    g3 = check_prelaunch_guard(88.0, {"used_pct": 60.0, "free_gb": 12.0, "total_gb": 32.0}, {"competing_count": 0, "competing": [], "scan_error": None})
    assert g3["ok"] is True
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


def verify_month_strip_payload(payload, expected_months):
    if not payload or payload.get("cellCount") != 12:
        return False, f"expected_12_cells_got_{payload and payload.get('cellCount')}"
    if payload.get("activeMonths") != expected_months:
        return False, f"active_months_mismatch:got_{payload.get('activeMonths')}_want_{expected_months}"
    if payload.get("minFontSize", 0) < 12.0:
        return False, f"font_below_12px:{payload.get('minFontSize')}"
    if not payload.get("hasCaveat"):
        return False, "missing_caveat"
    if not payload.get("hasNote"):
        return False, "missing_species_note"
    return True, "ok"


def verify_hydrated_topic(state, expected_water=None):
    failures = []
    if not state or not state.get("exists"):
        failures.append("dead_target")
    if not state or not state.get("open"):
        failures.append("details_not_open")
    if state and state.get("hidden"):
        failures.append("details_hidden")
    if not state or not state.get("focused"):
        failures.append("summary_not_focused")
    sum_top = state.get("sumTop") if state else None
    sticky_bot = state.get("stickyBottom") if state else None
    if sum_top is None or sticky_bot is None or sum_top < sticky_bot - 1 or not state.get("uncovered"):
        failures.append(f"covering_panel:top={sum_top}<sticky={sticky_bot}")
    if expected_water is not None:
        link_water = state.get("linkWater") if state else None
        if link_water != expected_water:
            failures.append(f"stale_water:link={link_water}_plan={expected_water}")
    return len(failures) == 0, failures


def run_env(browser, origin, width, height, theme, results):
    from playwright.sync_api import expect

    phone = width < 900
    ctx = browser.new_context(
        viewport={"width": width, "height": height},
        is_mobile=phone,
        has_touch=phone,
        service_workers="block",
        reduced_motion="reduce",
        timezone_id="America/Los_Angeles",
    )
    errors = []

    def local_only(route):
        url = route.request.url
        if url == "https://tiles.openfreemap.org/planet":
            route.fulfill(headers={"access-control-allow-origin": "*"}, content_type="application/json",
                          body=json.dumps({"tilejson": "3.0.0", "tiles": ["https://tiles.openfreemap.org/fake/{z}/{x}/{y}.pbf"], "minzoom": 0, "maxzoom": 14}))
            return
        if route.request.method == "GET" and url.startswith(origin + "/"):
            route.continue_()
        else:
            route.abort()

    ctx.route("**/*", local_only)
    ctx.route_web_socket("**/*", lambda ws: ws.close())
    ctx.add_init_script(f"try {{ if (location.origin && location.origin !== 'null') localStorage.setItem('st_theme', {json.dumps(theme)}); }} catch (_) {{}}")
    page = ctx.new_page()
    page.set_default_timeout(7500)
    page.on("pageerror", lambda err: errors.append(str(err)[:500]))
    loc = page.locator

    def press(sel):
        target = loc(sel).first if isinstance(sel, str) else sel
        (target.tap if phone else target.click)()

    def wait_map(suffix=""):
        # Clear cross-check mode state (preserve st_theme) before every fresh map check
        if page.url.startswith(origin + "/"):
            page.evaluate("() => { localStorage.removeItem('st_water'); localStorage.removeItem('st_activity'); localStorage.removeItem('st_access'); }")
        page.goto(origin + "/map" + suffix, wait_until="domcontentloaded")
        page.wait_for_function("() => window.SalishReady && window.SalishModes && window.SalishHotspots && window.SalishPlaces && window.SalishWaters", timeout=12000)
        page.wait_for_timeout(300)

    def pick_activity(act):
        if loc("#stModes .stm-sel").is_visible():
            loc("#stModes .stm-sel").select_option(act)
        else:
            press(f'#stModes [data-activity="{act}"]')
        page.evaluate("() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))")

    def pick_water(water):
        if loc("#stModes .stm-sel").is_visible():
            loc("#stModes .stm-sel").select_option("rivers" if water == "fresh" else water)
        else:
            press(f'#stModes [data-water="{water}"]')
        page.evaluate("() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))")

    def run_check(name, fn):
        errors.clear()
        status, detail, neg_controls = "pass", "", {}
        try:
            out = fn()
            if isinstance(out, dict):
                neg_controls = out
        except Exception as exc:
            status, detail = "fail", f"{type(exc).__name__}: {exc}"[:700]
        if errors:
            status, detail = "fail", f"{detail} pageerrors={errors[:2]}"
        results.append(dict(env=f"{width}x{height}-{theme}", width=width, height=height, theme=theme,
                            name=name, status=status, detail=detail, negative_controls=neg_controls))

    # 1. Clam Layers close hit-stack, reserved non-overlapping #shellWarning space & always-visible WA DOH link
    def check_clam_layers():
        wait_map()
        pick_activity("clam")
        if loc("#layersBtn").is_visible():
            press("#layersBtn")
        else:
            press('.zdock [data-z="more"]')
            press('#zMore [data-z="layers"]')
        expect(loc("#layers")).to_be_visible()
        # Verify #shellWarning stays always visible (zero dismiss button), WA DOH link >=44px, and non-overlapping above #layers on phone
        warn_info = page.evaluate("""(isPhone) => {
          const warn = document.getElementById('shellWarning');
          const layers = document.getElementById('layers');
          const close = document.getElementById('layersClose');
          const dismiss = document.getElementById('shellWarningClose');
          const a = warn && warn.querySelector('a');
          const cr = close.getBoundingClientRect();
          const topClose = document.elementFromPoint(cr.left + cr.width / 2, cr.top + cr.height / 2);
          const warnVisible = !!(warn && !warn.hidden && warn.checkVisibility && warn.checkVisibility({opacityProperty:true,visibilityProperty:true}));
          const wr = warnVisible ? warn.getBoundingClientRect() : null;
          const lr = layers.getBoundingClientRect();
          const ar = a ? a.getBoundingClientRect() : null;
          const topLink = (warnVisible && ar) ? document.elementFromPoint(ar.left + Math.min(20, ar.width / 2), ar.top + ar.height / 2) : null;
          return {
            hasDismissButton: !!dismiss,
            warnVisible,
            warnBottom: wr ? wr.bottom : null,
            layersTop: lr.top,
            nonOverlappingOnPhone: (!isPhone || !warnVisible) ? true : (wr.bottom <= lr.top + 1),
            linkHref: a ? a.href : '',
            linkHeight: ar ? ar.height : 0,
            linkReachable: (!warnVisible || !a) ? true : !!(topLink && warn.contains(topLink)),
            closeHitOk: !!(topClose && close.contains(topClose)),
            closeTopId: topClose && (topClose.id || topClose.className)
          };
        }""", phone)
        assert not warn_info["hasDismissButton"], f"#shellWarning must NOT have a dismiss button: {warn_info}"
        assert warn_info["warnVisible"] is True, f"#shellWarning MUST be visible in offline Clam mode (no silent skip!): {warn_info}"
        assert warn_info["closeHitOk"], f"#layersClose intercepted: {warn_info}"
        assert "doh.wa.gov" in warn_info["linkHref"] and warn_info["linkHeight"] >= 43.95, warn_info
        assert warn_info["linkReachable"], f"#shellWarning WA DOH link obstructed: {warn_info}"
        assert warn_info["nonOverlappingOnPhone"], f"#shellWarning overlaps #layers on phone: {warn_info}"
        press("#layersClose")
        expect(loc("#layers")).to_be_hidden()
        expect(loc("#shellWarning")).to_be_visible()
        # On phone, verify Clam #card peek close button (.x) sits strictly above .zdock (never buried)
        peek_info = None
        if phone:
            page.evaluate("() => SalishPlaces.openByName('Dosewallips State Park')")
            expect(loc("#card.open .rb-card")).to_be_visible()
            page.evaluate("() => { const c = document.getElementById('card'); if (c) c.setAttribute('data-snap', 'peek'); }")
            page.wait_for_timeout(120)
            peek_info = page.evaluate("""() => {
              const zd = document.querySelector('.zdock');
              const x = document.querySelector('#card .card-ctrls .x, #card .x');
              const zr = zd ? zd.getBoundingClientRect() : null;
              const xr = x ? x.getBoundingClientRect() : null;
              return {
                hasZdock: !!zr,
                hasClose: !!xr,
                closeBottom: xr ? +xr.bottom.toFixed(2) : null,
                zdockTop: zr ? +zr.top.toFixed(2) : null,
                aboveZdock: !!(zr && xr && xr.bottom <= zr.top + 1)
              };
            }""")
            assert peek_info["aboveZdock"], f"Clam #card peek .x buried behind .zdock: {peek_info}"
            page.evaluate("() => window.SalishCloseCard && window.SalishCloseCard()")
        return {"shell_warning_state": warn_info, "clam_card_peek": peek_info}

    # 2. Rivers marine chrome across unset / Shore / Boat + return to Salt/Boat
    def check_rivers_and_return():
        wait_map()
        for url_suffix, expect_st_off in [
            ("?water=fresh&activity=rivers", False),
            ("?water=fresh&access=shore&activity=rivers", True),
            ("?water=fresh&access=boat&activity=rivers", True),
        ]:
            wait_map(url_suffix)
            leaked = page.evaluate("""() => {
              const sels = ['#verdictWhen','#slackNow','#tideNow','#tideAnswer','#tideChart','.field-curve','#stTimeScrubber','.chart-key'];
              return sels.filter(s => {
                const el = document.querySelector(s);
                return el && el.checkVisibility && el.checkVisibility({opacityProperty:true,visibilityProperty:true});
              });
            }""")
            assert not leaked, f"marine chrome leaked on {url_suffix}: {leaked}"
            rivers_state = page.evaluate("""() => ({
              sheetPresent: !!document.getElementById('sheet') && !document.getElementById('sheet').hidden,
              wLayerChecked: !!document.getElementById('wLayer')?.checked,
              stLayerChecked: !!document.getElementById('stLayer')?.checked,
              fieldInland: document.querySelector('.field-window')?.dataset?.inland || null
            })""")
            assert rivers_state["sheetPresent"], "#sheet must not be blanket-hidden on Rivers"
            assert rivers_state["wLayerChecked"], f"wLayer must remain enabled on {url_suffix}"
            if not phone:
                assert rivers_state["fieldInland"] == "true", f"desktop .field-window must show freshwater framing: {rivers_state}"
            if expect_st_off:
                assert rivers_state["stLayerChecked"] is False, f"stLayer must remain false on filtered freshwater {url_suffix}"
        # Return to marine Salt/Boat via water control (not cA while water=fresh!) & assert marine chrome restores
        pick_water("salt")
        page.wait_for_timeout(250)
        restored = page.evaluate("""() => ({
          mode: SalishModes.get(),
          verdictHidden: !!document.getElementById('verdict')?.hidden,
          verdictVisible: !!(document.getElementById('verdict')?.checkVisibility && document.getElementById('verdict').checkVisibility({opacityProperty:true,visibilityProperty:true})),
          fieldInland: document.querySelector('.field-window')?.dataset?.inland || null
        })""")
        assert restored["mode"]["water"] == "salt" and restored["mode"]["activity"] == "boat", restored
        assert restored["verdictHidden"] is False, f"#verdict must unhide on return to marine: {restored}"
        if not phone:
            assert restored["verdictVisible"] is True and restored["fieldInland"] == "false", restored

    # 3. Double Bluff 12 months [5,6] May-June + caveat + note + >=12px + wrong-month negative control
    def check_double_bluff_months():
        wait_map()
        pick_activity("boat")
        page.evaluate("() => SalishHotspots.open('double-bluff')")
        expect(loc("#card.open .rb-card")).to_be_visible()
        page.wait_for_timeout(200)
        payload = page.evaluate("""() => {
          const card = document.querySelector('#card.open .rb-card');
          const row = card.querySelector('.rb-mstrip-row[data-species="lingcod"]') || card.querySelector('.rb-mstrip-row');
          const spans = row ? [...row.querySelectorAll('.rb-months-bar span')] : [];
          const activeMonths = spans.filter(s => s.dataset.active === 'true').map(s => Number(s.dataset.month));
          const minFont = spans.length ? Math.min(...spans.map(s => parseFloat(getComputedStyle(s).fontSize))) : 0;
          const text = card.innerText || '';
          return {
            cellCount: spans.length,
            activeMonths,
            minFontSize: minFont,
            hasCaveat: text.includes('Typical patterns only — not a live opening. Verify WDFW rules.'),
            hasNote: text.includes('Spring and early-summer fishery')
          };
        }""")
        ok, reason = verify_month_strip_payload(payload, [5, 6])
        assert ok, f"Double Bluff month strip failed: {reason} ({payload})"
        # Mandatory wrong-month negative control MUST fail
        neg_ok, neg_reason = verify_month_strip_payload(payload, [5, 6, 7])
        assert not neg_ok, "wrong-month negative control unexpectedly passed"
        return {"wrong_month_failed_cleanly": True, "reason": neg_reason}

    # 4. Hydrated topic links + focus/Back/Forward + 3 real negative controls via shared verifier
    def check_hydrated_topics():
        wait_map()
        pick_water("salt")
        pick_activity("boat")
        page.evaluate("() => SalishHotspots.open('double-bluff')")
        expect(loc("#card.open .rb-card")).to_be_visible()
        link = loc('#card.open a.rb-pill.book[href*="tides-vs-currents"]').first
        expect(link).to_be_visible()
        # Verify live nav.js sync on open card chip across compatible mode change (boat -> all -> boat) + stale-water control
        pick_activity("all")
        page.wait_for_timeout(120)
        synced_all = page.evaluate("""() => {
          const a = document.querySelector('#card.open a.rb-pill.book[href*="tides-vs-currents"]');
          if (!a) return '__missing__';
          return new URL(a.getAttribute('href'), location.href).searchParams.get('activity');
        }""")
        assert synced_all != "__missing__" and synced_all != "boat", f"card book chip did not sync on boat->all: {synced_all}"
        pick_activity("boat")
        page.wait_for_timeout(120)
        live_link_state = page.evaluate("""() => {
          const a = document.querySelector('#card.open a.rb-pill.book[href*="tides-vs-currents"]');
          const planWater = (window.SalishPlan && window.SalishPlan.get().water) || '';
          const liveHref = a ? a.getAttribute('href') : '';
          const liveWater = liveHref ? new URL(liveHref, location.href).searchParams.get('water') : null;
          // Mutate live DOM href to simulate stale-water bug and measure what verifier sees
          const orig = liveHref;
          const staleUrl = new URL(orig, location.href);
          staleUrl.searchParams.set('water', planWater === 'salt' ? 'fresh' : 'salt');
          a.setAttribute('href', staleUrl.pathname + staleUrl.search + staleUrl.hash);
          const mutatedWater = new URL(a.getAttribute('href'), location.href).searchParams.get('water');
          a.setAttribute('href', orig);
          return { planWater, liveWater, mutatedWater };
        }""")
        assert live_link_state["planWater"], f"planWater must be explicitly set (not falsy): {live_link_state}"
        assert live_link_state["liveWater"] == live_link_state["planWater"], f"live card book chip water mismatch: {live_link_state}"

        def measure_topic(target_id, expected_link_water=None):
            return page.evaluate("""([tid, lw]) => {
              const d = document.getElementById(tid);
              const sum = d && d.querySelector('summary');
              const nav = document.querySelector('.stnav');
              const toc = document.querySelector('.bk-toc');
              const stickyBottom = Math.max(
                nav ? nav.getBoundingClientRect().bottom : 0,
                (toc && getComputedStyle(toc).position === 'sticky' && toc.getBoundingClientRect().top <= 60) ? toc.getBoundingClientRect().bottom : 0
              );
              const sr = sum ? sum.getBoundingClientRect() : { top: -1, left: 0, width: 0, height: 0 };
              const hit = sum ? document.elementFromPoint(sr.left + Math.min(20, sr.width / 2), sr.top + sr.height / 2) : null;
              return {
                exists: !!d,
                open: !!(d && d.open),
                hidden: !!(d && d.hidden),
                focused: !!(sum && document.activeElement === sum),
                sumTop: sr.top,
                stickyBottom,
                uncovered: !!(hit && d && d.contains(hit)),
                linkWater: lw
              };
            }""", [target_id, expected_link_water])

        # Real navigation click/tap -> book.html hydration -> focus + clear of sticky bars
        press(link)
        page.wait_for_function("() => !!document.getElementById('topic-tides-vs-currents-50-min-rule')", timeout=10000)
        page.wait_for_timeout(150)
        pos_state = measure_topic("topic-tides-vs-currents-50-min-rule", live_link_state["liveWater"])
        pos_ok, pos_fails = verify_hydrated_topic(pos_state, live_link_state["planWater"])
        assert pos_ok, f"hydrated topic positive check failed: {pos_fails} ({pos_state})"

        # Negative control 3 (stale-water) through the EXACT SAME shared verifier
        stale_state = dict(pos_state, linkWater=live_link_state["mutatedWater"])
        stale_ok, stale_fails = verify_hydrated_topic(stale_state, live_link_state["planWater"])
        assert not stale_ok and any(f.startswith("stale_water:") for f in stale_fails), f"stale-water control failed: {stale_fails}"

        # Negative control 2 (covering-panel): inject real fixed overlay covering summary -> feed into shared verifier
        page.evaluate("""() => {
          const b = document.createElement('div');
          b.id = '__st_neg_cover';
          b.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,0.01)';
          document.body.appendChild(b);
        }""")
        cov_state = measure_topic("topic-tides-vs-currents-50-min-rule", live_link_state["liveWater"])
        page.evaluate("() => document.getElementById('__st_neg_cover')?.remove()")
        cov_ok, cov_fails = verify_hydrated_topic(cov_state, live_link_state["planWater"])
        assert not cov_ok and any(f.startswith("covering_panel:") for f in cov_fails), f"covering-panel control failed: {cov_fails}"

        # Topic hash navigation to #slack-current + Back/Forward history round-trip
        page.evaluate("() => { location.hash = '#slack-current'; }")
        page.wait_for_timeout(150)
        slack_state = measure_topic("topic-slack-current-why-it-matters", live_link_state["liveWater"])
        slack_ok, slack_fails = verify_hydrated_topic(slack_state, live_link_state["planWater"])
        assert slack_ok, f"#slack-current topic jump failed: {slack_fails} ({slack_state})"
        page.go_back()
        page.wait_for_timeout(150)
        page.go_forward()
        page.wait_for_timeout(150)
        assert page.evaluate("() => !!document.getElementById('topic-slack-current-why-it-matters')?.open"), "Forward must keep #slack-current open"

        # Return via Back to Map & assert map water/activity preserved
        press(".bk-back")
        expect(loc("#map")).to_be_visible()
        page.wait_for_function("() => !!window.SalishModes", timeout=10000)
        back_mode = page.evaluate("() => SalishModes.get()")
        assert back_mode.get("water") == live_link_state["planWater"], f"Back to Map lost water state: {back_mode}"

        # Negative control 1 (dead-target): navigate to nonexistent topic hash -> feed into shared verifier
        page.goto(origin + "/book.html?from_map=1#nonexistent-topic-xyz", wait_until="domcontentloaded")
        page.wait_for_function("() => !!document.getElementById('topic-tides-vs-currents-50-min-rule')", timeout=10000)
        dead_state = measure_topic("nonexistent-topic-xyz", live_link_state["liveWater"])
        dead_ok, dead_fails = verify_hydrated_topic(dead_state, live_link_state["planWater"])
        assert not dead_ok and "dead_target" in dead_fails, f"dead-target control failed: {dead_fails}"
        return {
            "dead_target_failed_cleanly": True,
            "covering_panel_failed_cleanly": True,
            "stale_water_failed_cleanly": True,
        }

    # 5. Wide HUD safe-zone (5120) + #map .chart-sources hit-area/focus + Phone adjacent pin taps & canvas >=72%
    def check_hud_and_adjacent_pins():
        wait_map()
        if width > 2160:
            outside = page.evaluate("""() => {
              const els = [...document.querySelectorAll('.stnav a,.stnav button,#stModes button,#stModes select,#wxStrip,#layersBtn,#sheet,#card,.maplibregl-ctrl-group,#stRegionJump,#map .chart-sources')];
              return els.filter(e => e.checkVisibility && e.checkVisibility({opacityProperty:true,visibilityProperty:true}))
                .filter(e => { const r = e.getBoundingClientRect(); return r.left < innerWidth/2 - 1081 || r.right > innerWidth/2 + 1081; })
                .map(e => e.id || e.className);
            }""")
            assert not outside, f"elements outside 2160px safe HUD on {width}: {outside}"

        # Explicit #map .chart-sources actual hit-area, viewport containment, focus, safety text & zero overhang check
        chart_sources = page.evaluate("""() => {
          const el = document.querySelector('#map .chart-sources');
          if (!el) return { present: false };
          const r = el.getBoundingClientRect();
          const cx = r.left + r.width / 2;
          const cy = r.top + r.height / 2;
          const topEl = document.elementFromPoint(cx, r.top + 1);
          const botEl = document.elementFromPoint(cx, r.bottom - 1);
          const topHit = !!(topEl && el.contains(topEl));
          const bottomHit = !!(botEl && el.contains(botEl));
          const spanPx = +((r.bottom - 1) - (r.top + 1)).toFixed(2);
          el.focus();
          const focused = document.activeElement === el;
          el.blur();
          const outAbove = document.elementFromPoint(cx, Math.max(0, r.top - 12));
          const outRight = document.elementFromPoint(Math.min(innerWidth - 1, r.right + 12), cy);
          const isMapCanvas = hit => !!(hit && hit.closest('#map') && !hit.closest('.maplibregl-ctrl,.chart-sources'));
          const overhangFree = (!outAbove || !el.contains(outAbove)) && (!outRight || !el.contains(outRight));
          const adjacentMapHit = isMapCanvas(outRight) || isMapCanvas(outAbove);
          return {
            present: true,
            width: +r.width.toFixed(2),
            height: +r.height.toFixed(2),
            inViewport: r.top >= 0 && r.bottom <= innerHeight + 0.5 && r.left >= 0 && r.right <= innerWidth + 0.5,
            topHit,
            bottomHit,
            spanPx,
            focused,
            overhangFree,
            adjacentMapHit,
            text: (el.textContent || '').trim()
          };
        }""")
        assert chart_sources.get("present"), "#map .chart-sources missing"
        assert chart_sources["width"] > 0 and chart_sources["height"] >= 43.95, f"#map .chart-sources below 44px: {chart_sources}"
        assert chart_sources["inViewport"], f"#map .chart-sources outside viewport: {chart_sources}"
        assert chart_sources["topHit"] and chart_sources["bottomHit"] and chart_sources["spanPx"] >= 42.0, f"#map .chart-sources actual hit span failed: {chart_sources}"
        assert chart_sources["focused"], f"#map .chart-sources failed keyboard focus: {chart_sources}"
        assert chart_sources["overhangFree"] and chart_sources["adjacentMapHit"], f"#map .chart-sources overhang or adjacent map blocked: {chart_sources}"
        assert "Planning only" in chart_sources["text"] and "Sources" in chart_sources["text"], f"#map .chart-sources safety text missing: {chart_sources}"

        out = {"chart_sources": {
            "width": chart_sources["width"],
            "height": chart_sources["height"],
            "topHit": chart_sources["topHit"],
            "bottomHit": chart_sources["bottomHit"],
            "spanPx": chart_sources["spanPx"],
            "adjacentMapHit": chart_sources["adjacentMapHit"],
            "text": chart_sources["text"],
        }}
        if phone:
            # Verify >=72% free map canvas on phone baseline
            canvas_pct = page.evaluate("""() => {
              let free = 0;
              for (let j = 0; j < 24; j++) for (let i = 0; i < 40; i++) {
                const hit = document.elementFromPoint((i + 0.5) * innerWidth / 40, (j + 0.5) * innerHeight / 24);
                if (hit && hit.closest('#map') && !hit.closest('.maplibregl-ctrl,.maplibregl-marker')) free++;
              }
              return +(free * 100 / 960).toFixed(1);
            }""")
            assert canvas_pct >= 72.0, f"phone canvas free area {canvas_pct}% < 72%"
            # Ensure async water/station DOM pins have mounted before real .tap() (zero force=True)
            try:
                page.wait_for_function(
                    "() => [...document.querySelectorAll('.maplibregl-marker.wpill, .maplibregl-marker.mk')].some(e => { const r = e.getBoundingClientRect(); return r.width >= 2 && r.height >= 2 && r.left >= 8 && r.right <= innerWidth - 8 && r.top >= 96 && r.bottom <= innerHeight - 110; })",
                    timeout=5000,
                )
            except Exception:
                pass
            tapped = 0
            intercepted = []
            pins = loc("button.maplibregl-marker, .maplibregl-marker.mk, .maplibregl-marker.wpill, .maplibregl-marker button")
            count = pins.count()
            for idx in range(min(count, 40)):
                pin = pins.nth(idx)
                box = pin.bounding_box()
                if not box or box["width"] < 2 or box["height"] < 2:
                    continue
                cx, cy = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
                if not (8 <= cx <= width - 8 and 96 <= cy <= height - 110):
                    continue
                hit_info = page.evaluate("""([x, y]) => {
                  const el = document.elementFromPoint(x, y);
                  const hitPin = !!(el && el.closest('.maplibregl-marker'));
                  return { hitPin, top: el ? (el.id || el.className || el.tagName) : null };
                }""", [cx, cy])
                if not hit_info["hitPin"]:
                    intercepted.append({"idx": idx, "x": round(cx, 1), "y": round(cy, 1), "intercepted_by": hit_info["top"]})
                    continue
                pin.tap()
                tapped += 1
                page.wait_for_timeout(150)
                if loc("#card.open").is_visible():
                    page.evaluate("() => window.SalishCloseCard && window.SalishCloseCard()")
                    page.wait_for_timeout(100)
                if tapped >= 2:
                    break
            assert tapped >= 1, f"expected >=1 real unintercepted pin tap on {width}x{height} {theme}; intercepted={intercepted}"
            out.update({"canvas_pct": canvas_pct, "tapped_pins": tapped, "intercepted_pins": intercepted})
        return out

    # 6. REPRO-587A-31: Bremerton wind pin vs #map .chart-sources (phone 345x740 / 345x780 / 390x844, light & dark, with & without #shellWarning)
    def check_bremerton_pin_and_sources():
        heights_to_check = [740, height] if width == 345 else [height]
        samples = []
        try:
            for vh in heights_to_check:
                if vh != height:
                    page.set_viewport_size({"width": width, "height": vh})
                for warn_mode in ("absent", "visible"):
                    wait_map()
                    if warn_mode == "visible":
                        pick_activity("clam")
                        page.wait_for_timeout(150)
                    info = page.evaluate("""() => {
                      const src = document.querySelector('#map .chart-sources');
                      if (!src || !window.SalishMap) return { ok: false, reason: 'missing_sources_or_map' };
                      const sr = src.getBoundingClientRect();
                      const spanPx = +((sr.bottom - 1) - (sr.top + 1)).toFixed(2);
                      const pt = SalishMap.project([-122.633, 47.562]);
                      const mapRect = document.getElementById('map').getBoundingClientRect();
                      const bx = mapRect.left + pt.x, by = mapRect.top + pt.y;
                      const pinR = 22; // 44x44 tap target half-extent
                      const overlapsSources = !(bx + pinR <= sr.left || bx - pinR >= sr.right || by + pinR <= sr.top || by - pinR >= sr.bottom);
                      const hitCenter = document.elementFromPoint(bx, by);
                      const hitBySources = !!(hitCenter && src.contains(hitCenter));
                      let free = 0;
                      for (let j = 0; j < 24; j++) for (let i = 0; i < 40; i++) {
                        const hit = document.elementFromPoint((i + 0.5) * innerWidth / 40, (j + 0.5) * innerHeight / 24);
                        if (hit && hit.closest('#map') && !hit.closest('.maplibregl-ctrl,.maplibregl-marker')) free++;
                      }
                      const canvasPct = +(free * 100 / 960).toFixed(1);
                      const windPin = [...document.querySelectorAll('.mk.wind')].find(e => /bremerton/i.test(e.getAttribute('aria-label') || ''));
                      return {
                        ok: true,
                        sourcesHeight: +sr.height.toFixed(2),
                        spanPx,
                        bremertonXY: [+bx.toFixed(1), +by.toFixed(1)],
                        sourcesRect: { left: +sr.left.toFixed(1), top: +sr.top.toFixed(1), right: +sr.right.toFixed(1), bottom: +sr.bottom.toFixed(1) },
                        overlapsSources,
                        hitBySources,
                        canvasPct,
                        hasMountedWindPin: !!windPin
                      };
                    }""")
                    assert info.get("ok"), info
                    assert info["sourcesHeight"] >= 43.95 and info["spanPx"] >= 42.0, info
                    assert not info["overlapsSources"] and not info["hitBySources"], f"Bremerton pin collides with #map .chart-sources ({width}x{vh} {theme} warn={warn_mode}): {info}"
                    assert info["canvasPct"] >= 72.0, f"canvas share {info['canvasPct']}% < 72% ({width}x{vh} {theme} warn={warn_mode})"
                    if info["hasMountedWindPin"]:
                        wloc = loc('.mk.wind[aria-label*="Bremerton" i]').first
                        wloc.tap()
                        expect(loc("#card.open")).to_be_visible()
                        page.evaluate("() => window.SalishCloseCard && window.SalishCloseCard()")
                    samples.append({"viewport": f"{width}x{vh}", "shell_warning": warn_mode, **info})
        finally:
            if width == 345:
                page.set_viewport_size({"width": width, "height": height})
        return {"bremerton_samples": samples}

    # 7. REPRO-587A-31: Salt +180 min -> Fresh desktop retains NO invisible time (.field-curve.missing Now resets to 0)
    def check_salt_180_to_fresh_desktop():
        wait_map()
        pick_water("salt")
        page.wait_for_function("() => window.SalishTimeScrubber && typeof SalishTimeScrubber.setOffset === 'function'", timeout=8000)
        page.evaluate("() => SalishTimeScrubber.setOffset(3)")
        page.wait_for_timeout(150)
        pick_water("fresh")
        page.wait_for_timeout(200)
        state_fresh = page.evaluate("""() => {
          const fc = document.querySelector('.field-curve');
          const nowBtn = fc && [...fc.querySelectorAll('button')].find(b => /now/i.test(b.textContent || ''));
          const svg = fc && fc.querySelector('svg');
          const cap = fc && fc.querySelector('.curve-cap');
          const foot = fc && fc.querySelector('.curve-foot');
          const vis = el => !!(el && el.checkVisibility && el.checkVisibility({opacityProperty:true,visibilityProperty:true}));
          return {
            hasMissingClass: !!(fc && fc.classList.contains('missing')),
            curveVisible: vis(fc),
            nowBtnVisible: vis(nowBtn),
            svgHidden: !vis(svg),
            capHidden: !vis(cap),
            footHidden: !vis(foot),
            offsetBefore: window.SalishTimeScrubber && SalishTimeScrubber.getOffset ? SalishTimeScrubber.getOffset() : null
          };
        }""")
        assert state_fresh["hasMissingClass"] and state_fresh["curveVisible"] and state_fresh["nowBtnVisible"], f"Fresh +180min missing Now recovery: {state_fresh}"
        assert state_fresh["svgHidden"] and state_fresh["capHidden"] and state_fresh["footHidden"], f"Marine SVG/cap/foot leaked in Fresh +180min: {state_fresh}"
        press(loc('.field-curve button', has_text=re.compile(r"Now", re.I)).first)
        page.wait_for_timeout(200)
        after_now = page.evaluate("""() => {
          const fc = document.querySelector('.field-curve');
          const vis = el => !!(el && el.checkVisibility && el.checkVisibility({opacityProperty:true,visibilityProperty:true}));
          return {
            offsetAfter: window.SalishTimeScrubber && SalishTimeScrubber.getOffset ? SalishTimeScrubber.getOffset() : (document.documentElement.classList.contains('tm-away') ? -1 : 0),
            curveHidden: !vis(fc)
          };
        }""")
        assert after_now["offsetAfter"] == 0 and after_now["curveHidden"], f"Now reset failed on Fresh desktop: {after_now}"
        return {"before_now": state_fresh, "after_now": after_now}

    run_check("clam_layers_close_and_shell_warning", check_clam_layers)
    run_check("rivers_marine_chrome_and_return", check_rivers_and_return)
    run_check("double_bluff_12_months_and_wrong_month_control", check_double_bluff_months)
    run_check("hydrated_topic_links_focus_back_and_3_controls", check_hydrated_topics)
    run_check("hud_safe_zone_canvas_and_adjacent_pin_taps", check_hud_and_adjacent_pins)
    if phone:
        run_check("bremerton_pin_and_sources_clearance", check_bremerton_pin_and_sources)
    if width == 1440:
        run_check("salt_180_to_fresh_desktop_no_invisible_time", check_salt_180_to_fresh_desktop)
    ctx.close()


def main():
    global SITE
    parser = argparse.ArgumentParser(description="ST29-587A Stream 2 strict invariants companion (Playwright, offline, RAM-guarded).")
    parser.add_argument("--site", type=Path, default=SITE)
    parser.add_argument("--ram-limit", type=float, default=HARD_RAM_LIMIT_PCT)
    parser.add_argument("--width", type=int, default=None)
    parser.add_argument("--theme", type=str, default=None)
    parser.add_argument("--self-test-guard", action="store_true")
    parser.add_argument("--report", type=Path, default=None)
    args = parser.parse_args()

    if args.self_test_guard:
        print(json.dumps(self_test_guard()))
        return 0

    guard = check_prelaunch_guard(ram_limit_pct=args.ram_limit)
    if not guard["ok"]:
        print(json.dumps({"blocked": True, "browser_launched": False, "guard": guard}))
        return 2

    SITE = args.site.resolve()
    envs = [e for e in DEFAULT_ENVS if (args.width is None or e[0] == args.width) and (args.theme is None or e[2] == args.theme)]
    results = []
    from playwright.sync_api import expect, sync_playwright
    expect.set_options(timeout=7500)
    with LocalServer(("127.0.0.1", 0), partial(Site, directory=str(SITE))) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as pw:
                browser = pw.chromium.launch(args=["--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost"])
                try:
                    for w, h, th in envs:
                        run_env(browser, f"http://127.0.0.1:{server.server_port}", w, h, th, results)
                finally:
                    browser.close()
        finally:
            server.shutdown()

    passed = sum(1 for r in results if r["status"] == "pass")
    failed = sum(1 for r in results if r["status"] == "fail")
    payload = {
        "blocked": False,
        "browser_launched": True,
        "guard": guard,
        "env_count": len(envs),
        "total": len(results),
        "passed": passed,
        "failed": failed,
        "results": results,
    }
    text = json.dumps(payload, indent=2)
    if args.report:
        args.report.write_text(text + "\n", encoding="utf8")
    print(text)
    expected_total = sum(5 + (1 if w < 900 else 0) + (1 if w == 1440 else 0) for w, _h, _t in envs)
    return 0 if failed == 0 and len(results) == expected_total else 1


if __name__ == "__main__":
    sys.exit(main())
