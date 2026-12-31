"""ST29-587A-REPAIR-01 Stream 3 Disjoint Rendered Playwright Contrast Companion.

Zero edits to scripts/check_map_contrast.mjs or scripts/test_map_contrast.mjs.
Zero CSP bypass: helpers run strictly inside page.evaluate() (NEVER add_script_tag),
and zero securitypolicyviolation / CSP console errors are enforced!
Offline local server, zero external network requests, SW-04 RAM <= 88% & competing-browser guard.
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

CONTRAST_HELPER_BODY = """
  function parseColor(str) {
    if (!str || str === 'transparent') return [0, 0, 0, 0];
    const m = /rgba?\\(\\s*(\\d+(?:\\.\\d+)?)\\s*,\\s*(\\d+(?:\\.\\d+)?)\\s*,\\s*(\\d+(?:\\.\\d+)?)(?:\\s*,\\s*(\\d+(?:\\.\\d+)?))?\\s*\\)/.exec(str);
    if (m) return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
    const sp = /rgba?\\(\\s*(\\d+(?:\\.\\d+)?)\\s+(\\d+(?:\\.\\d+)?)\\s+(\\d+(?:\\.\\d+)?)(?:\\s*\\/\\s*(\\d+(?:\\.\\d+)?%?))?\\s*\\)/.exec(str);
    if (sp) {
      let a = 1;
      if (sp[4] !== undefined) a = sp[4].endsWith('%') ? Number(sp[4].slice(0, -1)) / 100 : Number(sp[4]);
      return [Number(sp[1]), Number(sp[2]), Number(sp[3]), a];
    }
    const cs4 = /color\\(\\s*srgb\\s+([0-9.eE+-]+)\\s+([0-9.eE+-]+)\\s+([0-9.eE+-]+)(?:\\s*\\/\\s*([0-9.eE+-]+%?))?\\s*\\)/.exec(str);
    if (cs4) {
      let a = 1;
      if (cs4[4] !== undefined) a = cs4[4].endsWith('%') ? Number(cs4[4].slice(0, -1)) / 100 : Number(cs4[4]);
      return [
        Math.round(Math.max(0, Math.min(1, Number(cs4[1]))) * 255),
        Math.round(Math.max(0, Math.min(1, Number(cs4[2]))) * 255),
        Math.round(Math.max(0, Math.min(1, Number(cs4[3]))) * 255),
        Math.max(0, Math.min(1, a))
      ];
    }
    return null;
  }
  function blendOver(fg, bg) {
    const a = fg[3];
    return [
      Math.round(fg[0] * a + bg[0] * (1 - a)),
      Math.round(fg[1] * a + bg[1] * (1 - a)),
      Math.round(fg[2] * a + bg[2] * (1 - a)),
      1
    ];
  }
  function resolveEffectiveBg(el) {
    const layers = [];
    let cur = el;
    while (cur && cur.nodeType === 1) {
      const c = parseColor(getComputedStyle(cur).backgroundColor);
      if (c && c[3] > 0) layers.push(c);
      if (c && c[3] >= 0.999) break;
      cur = cur.parentElement;
    }
    const isLight = document.documentElement.dataset.theme === 'light';
    let bg = isLight ? [239, 230, 208, 1] : [10, 26, 23, 1];
    for (let i = layers.length - 1; i >= 0; i--) bg = blendOver(layers[i], bg);
    return bg;
  }
  function lum(rgb) {
    const f = v => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]);
  }
  function ratio(fg, bg) {
    const l1 = lum(fg), l2 = lum(bg);
    return +((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)).toFixed(3);
  }
  function measureEl(el, minRatio, label) {
    if (!el) return { label, ok: false, ratio: 0, minimum: minRatio, reason: 'missing_probe_node' };
    const cs = getComputedStyle(el);
    const fgRaw = parseColor(cs.color);
    if (!fgRaw) return { label, ok: false, ratio: 0, minimum: minRatio, reason: 'unparseable_color:' + cs.color };
    const bg = resolveEffectiveBg(el);
    const fg = fgRaw[3] < 1 ? blendOver(fgRaw, bg) : fgRaw;
    const r = ratio(fg, bg);
    return { label, fg, bg, ratio: r, minimum: minRatio, ok: r >= minRatio };
  }
  function checkMapLayers(layerIds) {
    const missing = layerIds.filter(lid => !window.SalishMap || !window.SalishMap.getLayer(lid));
    return { ok: missing.length === 0, checked: layerIds, missing };
  }
"""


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
        pat = re.compile(r"(ms-playwright|playwright[/\\]driver|chromium_headless_shell|chrome-headless-shell|headless_shell|puppeteer|selenium|audit_invariants|st29_587a_)", re.I)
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
    assert check_prelaunch_guard(88.0, {"used_pct": 88.5, "free_gb": 3.6, "total_gb": 32.0}, {"competing_count": 0, "competing": [], "scan_error": None})["ok"] is False
    assert check_prelaunch_guard(88.0, {"used_pct": 55.0, "free_gb": 14.0, "total_gb": 32.0}, {"competing_count": 1, "competing": [{"pid": 123}], "scan_error": None})["ok"] is False
    assert check_prelaunch_guard(88.0, {"used_pct": 55.0, "free_gb": 14.0, "total_gb": 32.0}, {"competing_count": 0, "competing": [], "scan_error": None})["ok"] is True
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


def audit_browser_contrast(browser, origin):
    ctx = browser.new_context(
        viewport={"width": 1440, "height": 900},
        service_workers="block",
        reduced_motion="reduce",
        timezone_id="America/Los_Angeles",
    )
    errors = []
    csp_console = []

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
    ctx.add_init_script("""() => {
      window.__stCspViolations = [];
      addEventListener('securitypolicyviolation', e => {
        window.__stCspViolations.push({ directive: e.violatedDirective, blockedURI: e.blockedURI });
      });
    }""")
    page = ctx.new_page()
    page.set_default_timeout(7500)
    page.on("pageerror", lambda err: errors.append(str(err)[:500]))
    page.on("console", lambda msg: csp_console.append(msg.text[:300]) if msg.type == "error" and "Content Security Policy" in msg.text else None)

    samples = []
    negative_controls = {}
    csp_events = []

    # 1. map.html sweep across light & dark + zooms [8, 10.5, 11, 12] + state changes (ZERO add_script_tag!)
    page.goto(origin + "/map", wait_until="domcontentloaded")
    page.wait_for_function("() => (window.SalishEngineReady || window.SalishReady) && window.SalishMap && window.SalishDepth && window.SalishOverlays", timeout=15000)
    page.wait_for_timeout(200)

    for theme in ("light", "dark"):
        page.evaluate("""(th) => {
          if (window.SalishTheme && window.SalishTheme.set) window.SalishTheme.set(th);
          else { document.documentElement.dataset.theme = th; window.dispatchEvent(new Event('salish:theme')); }
        }""", theme)
        page.wait_for_timeout(150)

        for z in (8, 10.5, 11, 12):
            page.evaluate("(z) => SalishMap.setZoom(z)", z)
            page.wait_for_timeout(50)
        page.evaluate("() => { SalishDepth.setVisible(true); SalishDepth.setTargetBand([60, 120]); SalishOverlays.setShellfish(true); }")
        page.wait_for_timeout(150)

        # Measure live rendered DOM contrast probes strictly inside page.evaluate() (zero CSP bypass)
        theme_rows = page.evaluate("""(th) => {
          """ + CONTRAST_HELPER_BODY + """
          const out = [];
          const liveSelectors = [
            ['#shellWarning', 4.5, '#shellWarning text'],
            ['#wxStrip', 4.5, '#wxStrip text'],
            ['.st-lg-ramp b', 4.5, '.st-lg-ramp b'],
          ];
          for (const [sel, minR, lbl] of liveSelectors) {
            const el = document.querySelector(sel);
            if (!el) {
              out.push({ theme: th, label: lbl, ok: false, ratio: 0, minimum: minR, reason: 'missing_live_node:' + sel });
              continue;
            }
            const wasHidden = el.hidden;
            if (wasHidden) el.hidden = false;
            out.push(Object.assign({ theme: th }, measureEl(el, minR, lbl)));
            if (wasHidden) el.hidden = true;
          }

          // Probe repaired shared CSS selectors under real page stylesheets (fail if any probe node missing)
          const host = document.createElement('div');
          host.id = '__st_contrast_probes';
          host.style.cssText = 'position:fixed;left:-9999px;top:0;background:var(--page)';
          host.innerHTML = `
            <span class="chip flood">Flood</span>
            <span class="chip ebb">Ebb</span>
            <div class="cr-sp"><button type="button" aria-pressed="true">All</button></div>
            <span class="rs-sp" style="--c:#A3D97E">Chum</span>
            <span class="cr-chip" style="--c:#C9D6E3"><b>Coho</b></span>
            <div class="slackbox tidewin"><b>Slack window</b></div>
            <div class="trip-choice"><h3>Brass heading</h3></div>
            <div class="mk none"><span>?</span></div>
          `;
          document.body.appendChild(host);
          const probes = [
            ['.chip.flood', 4.5, '.chip.flood'],
            ['.chip.ebb', 4.5, '.chip.ebb'],
            ['.cr-sp button[aria-pressed="true"]', 4.5, '.cr-sp active All'],
            ['.rs-sp', 4.5, '.rs-sp Chum'],
            ['.cr-chip b', 4.5, '.cr-chip b Coho'],
            ['.slackbox.tidewin b', 4.5, '.slackbox.tidewin b'],
            ['.trip-choice h3', 4.5, '--brass heading on page'],
            ['.mk.none', 4.5, '.mk.none missing ?']
          ];
          for (const [sel, minR, lbl] of probes) {
            const el = host.querySelector(sel);
            out.push(Object.assign({ theme: th }, measureEl(el, minR, lbl)));
          }
          host.remove();

          // Light #map .mk:focus-visible / :hover outline contrast against Light water/halo (#1B2B27 on #F8F3E6)
          if (th === 'light') {
            const mapEl = document.getElementById('map');
            if (mapEl) {
              const mkProbe = document.createElement('button');
              mkProbe.type = 'button';
              mkProbe.className = 'mk flood';
              mkProbe.style.cssText = 'position:fixed;left:-9999px;top:0';
              mapEl.appendChild(mkProbe);
              mkProbe.focus();
              const oc = parseColor(getComputedStyle(mkProbe).outlineColor);
              const haloBg = [248, 243, 230, 1];
              const r = oc ? ratio(oc, haloBg) : 0;
              out.push({ theme: th, label: 'Light #map .mk:focus-visible outline / halo', fg: oc, bg: haloBg, ratio: r, minimum: 4.5, ok: r >= 4.5 });
              mkProbe.remove();
            } else {
              out.push({ theme: th, label: 'Light #map .mk:focus-visible outline / halo', ok: false, ratio: 0, minimum: 4.5, reason: 'missing_map' });
            }
          }

          // Shared MapLibre layer presence check
          const layerRes = checkMapLayers(['water', 'background', 'waterway']);
          out.push({ theme: th, label: 'required map layers present', ok: layerRes.ok, ratio: null, minimum: null, missing: layerRes.missing });
          return out;
        }""", theme)
        samples.extend(theme_rows)

        if theme == "light":
            negative_controls = page.evaluate("""() => {
              """ + CONTRAST_HELPER_BODY + """
              // 1) Missing layer control through shared checkMapLayers helper
              const missingRes = checkMapLayers(['water', '__nonexistent_layer_control__']);
              // 2) Invisible-ink DOM probe (fg === bg -> 1.000:1 -> ok === false)
              const inv = document.createElement('span');
              inv.style.cssText = 'color:#F8F3E6;background:#F8F3E6';
              inv.textContent = 'invisible';
              document.body.appendChild(inv);
              const invRes = measureEl(inv, 4.5, 'neg-invisible-ink');
              inv.remove();
              // 3) Sub-threshold pair probe (#777777 on #FFFFFF ~4.48:1 < 4.5)
              const sub = document.createElement('span');
              sub.style.cssText = 'color:#777777;background:#FFFFFF';
              sub.textContent = 'subthreshold';
              document.body.appendChild(sub);
              const subRes = measureEl(sub, 4.5, 'neg-subthreshold');
              sub.remove();
              return {
                missing_layer_failed_cleanly: missingRes.ok === false && missingRes.missing.includes('__nonexistent_layer_control__'),
                invisible_ink_failed_cleanly: invRes.ok === false && invRes.ratio === 1.0,
                invisible_ink_ratio: invRes.ratio,
                subthreshold_failed_cleanly: subRes.ok === false && subRes.ratio < 4.5,
                subthreshold_ratio: subRes.ratio
              };
            }""")
    csp_events.extend(page.evaluate("() => window.__stCspViolations || []"))

    # 2. book.html .bk-rail sweep across light & dark (ZERO inline background override!)
    page.goto(origin + "/book.html", wait_until="domcontentloaded")
    for theme in ("light", "dark"):
        page.evaluate("(th) => { document.documentElement.dataset.theme = th; }", theme)
        page.wait_for_timeout(100)
        rail_rows = page.evaluate("""(th) => {
          """ + CONTRAST_HELPER_BODY + """
          const out = [];
          const rail = document.querySelector('.bk-rail.bk-side') || document.querySelector('.bk-rail');
          if (!rail) {
            return [{ theme: th, label: 'book .bk-rail', ok: false, ratio: 0, minimum: 4.5, reason: 'missing_bk_rail' }];
          }
          const realLink = rail.querySelector('a:not(.bk-cta):not(.bk-out):not(.bk-back):not([aria-current="true"])');
          out.push(Object.assign({ theme: th }, measureEl(realLink, 4.5, 'book .bk-rail a')));
          // Probe .bk-sec, .bk-age a, .bk-foot a inheriting real .bk-rail background (NO inline background override!)
          const probe = document.createElement('div');
          probe.id = '__st_rail_probe';
          probe.style.cssText = 'position:absolute;left:-9999px;background:transparent';
          probe.innerHTML = '<span class="bk-sec">§1.1</span><span class="bk-age"><a href="#ch-salt">Source</a></span><span class="bk-foot"><a href="#ch-salt">Footer</a></span>';
          rail.appendChild(probe);
          for (const [sel, lbl] of [['.bk-sec', 'book .bk-rail .bk-sec'], ['.bk-age a', 'book .bk-rail .bk-age a'], ['.bk-foot a', 'book .bk-rail .bk-foot a']]) {
            out.push(Object.assign({ theme: th }, measureEl(probe.querySelector(sel), 4.5, lbl)));
          }
          probe.remove();
          return out;
        }""", theme)
        samples.extend(rail_rows)
    csp_events.extend(page.evaluate("() => window.__stCspViolations || []"))

    ctx.close()
    failures = [s for s in samples if not s.get("ok")]
    neg_ok = all([
        negative_controls.get("missing_layer_failed_cleanly") is True,
        negative_controls.get("invisible_ink_failed_cleanly") is True,
        negative_controls.get("subthreshold_failed_cleanly") is True,
    ])
    return {
        "fixable_ui_risks": len(failures),
        "failures": failures,
        "negative_controls": negative_controls,
        "negative_controls_ok": neg_ok,
        "csp_violations": csp_events,
        "csp_console_errors": csp_console,
        "open_protected_boundaries": [
            "depth-bands vs contours legacy 5.4/5.5:1 (protected site/depth.js palette)",
            "Light target depth outer casing & brass edge on shallow bands (protected site/depth.js)",
            "Light DOH unknown ? Unverified #D97706/#1A2B2A 4.63:1 vs Vault 7.0:1 (protected site/overlays.js)",
            "Dark --st-closure-edge token drift vs overlays.js (protected site/tokens.css)"
        ],
        "page_errors": errors,
        "total_samples": len(samples),
        "samples": samples,
    }


def main():
    global SITE
    parser = argparse.ArgumentParser(description="ST29-587A Stream 3 rendered Playwright contrast companion (offline, strict CSP, RAM-guarded).")
    parser.add_argument("--site", type=Path, default=SITE)
    parser.add_argument("--ram-limit", type=float, default=HARD_RAM_LIMIT_PCT)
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
    from playwright.sync_api import sync_playwright
    with LocalServer(("127.0.0.1", 0), partial(Site, directory=str(SITE))) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as pw:
                browser = pw.chromium.launch(args=["--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost"])
                try:
                    audit = audit_browser_contrast(browser, f"http://127.0.0.1:{server.server_port}")
                finally:
                    browser.close()
        finally:
            server.shutdown()

    result = {"blocked": False, "browser_launched": True, "guard": guard, **audit}
    text = json.dumps(result, indent=2)
    if args.report:
        args.report.write_text(text + "\n", encoding="utf8")
    print(text)
    if audit["fixable_ui_risks"] != 0 or not audit["negative_controls_ok"] or audit["page_errors"] or audit["csp_violations"] or audit["csp_console_errors"]:
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
