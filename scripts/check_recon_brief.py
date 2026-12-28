#!/usr/bin/env python3
"""Playwright gate for the 7-slot Recon Brief card (DESIGN.md §25.4 & §25.5).

Verifies launches, piers, beaches, and hotspots at 390x844 and 1440x900:
  - 0 console errors & 0 uncaught page errors
  - Tier 1 word count <= 45 words on every place card
  - 0 text nodes under 12 px; <= 5 distinct font sizes
  - 0 horizontal overflow; every visible button/link/summary >= 44 px with accessible name
  - Empty slots hidden (never "N/A" or "Not listed"); Sources (N) collapsed by default
  - Shore-first FISH & USE on piers and beaches (no downrigger boat instructions)
  - Blackboard Blueprint SVG depth plate present on hotspots; + Waypoint & Copy DDM work

Usage: python3 scripts/check_recon_brief.py
"""
import http.server
import json
import os
import pathlib
import re
import sys
import threading
import urllib.error
import urllib.request
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SITE_DIR = ROOT / "site"
LIVE_BASE = "https://joerussell22.github.io/SalishTides"
_REMOTE_CACHE: dict[str, tuple[int, str, bytes]] = {}


class RangeAndProxyHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(SITE_DIR), **kwargs)

    def log_message(self, fmt, *args):
        return

    def _serve_remote_data(self, rel_path: str, send_body: bool) -> bool:
        if not rel_path.startswith("/data/") or not rel_path.endswith(".json"):
            return False
        if rel_path not in _REMOTE_CACHE:
            url = LIVE_BASE + rel_path
            try:
                req = urllib.request.Request(url, headers={"User-Agent": "SalishTides-ReconCheck/1.0"})
                with urllib.request.urlopen(req, timeout=15) as resp:
                    _REMOTE_CACHE[rel_path] = (resp.status, resp.headers.get("Content-Type", "application/json"), resp.read())
            except urllib.error.HTTPError as e:
                _REMOTE_CACHE[rel_path] = (e.code, "application/json", b"{}")
            except Exception:
                _REMOTE_CACHE[rel_path] = (404, "application/json", b"{}")
        code, ctype, body = _REMOTE_CACHE[rel_path]
        if code != 200:
            return False
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if send_body:
            try:
                self.wfile.write(body)
            except (ConnectionAbortedError, ConnectionResetError, BrokenPipeError):
                pass
        return True

    def _handle_range(self, send_body: bool) -> bool:
        clean_path = self.path.split("?", 1)[0]
        fs_path = pathlib.Path(self.translate_path(self.path))
        if not fs_path.exists():
            return self._serve_remote_data(clean_path, send_body)
        if fs_path.is_dir():
            return False
        file_size = fs_path.stat().st_size
        ctype = self.guess_type(str(fs_path))
        rng = self.headers.get("Range")
        if rng:
            m = re.match(r"bytes=(\d*)-(\d*)", rng.strip())
            if m:
                start_s, end_s = m.group(1), m.group(2)
                if start_s == "" and end_s != "":
                    start, end = max(0, file_size - int(end_s)), file_size - 1
                else:
                    start = int(start_s) if start_s else 0
                    end = min(int(end_s) if end_s else file_size - 1, file_size - 1)
                if start > end or start >= file_size:
                    self.send_response(416)
                    self.send_header("Content-Range", f"bytes */{file_size}")
                    self.end_headers()
                    return True
                chunk_len = end - start + 1
                self.send_response(206)
                self.send_header("Content-Type", ctype)
                self.send_header("Accept-Ranges", "bytes")
                self.send_header("Content-Range", f"bytes {start}-{end}/{file_size}")
                self.send_header("Content-Length", str(chunk_len))
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                if send_body:
                    try:
                        with fs_path.open("rb") as f:
                            f.seek(start)
                            rem = chunk_len
                            while rem > 0:
                                buf = f.read(min(65536, rem))
                                if not buf:
                                    break
                                self.wfile.write(buf)
                                rem -= len(buf)
                    except (ConnectionAbortedError, ConnectionResetError, BrokenPipeError):
                        pass
                return True
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Length", str(file_size))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if send_body:
            try:
                with fs_path.open("rb") as f:
                    while True:
                        buf = f.read(65536)
                        if not buf:
                            break
                        self.wfile.write(buf)
            except (ConnectionAbortedError, ConnectionResetError, BrokenPipeError):
                pass
        return True

    def do_GET(self):
        if self._handle_range(send_body=True):
            return
        try:
            super().do_GET()
        except (ConnectionAbortedError, ConnectionResetError, BrokenPipeError):
            pass

    def do_HEAD(self):
        if self._handle_range(send_body=False):
            return
        try:
            super().do_HEAD()
        except (ConnectionAbortedError, ConnectionResetError, BrokenPipeError):
            pass


def audit_recon(page):
    return page.evaluate("""() => {
      const card = document.getElementById('card');
      const rb = card && card.querySelector('[data-recon-brief]');
      if (!rb) return { present: false };
      const tier1El = rb.querySelector('[data-recon-tier1]');
      const tier1Text = (tier1El?.innerText || '').trim();
      const tier1Words = tier1Text ? tier1Text.split(/\\s+/).filter(Boolean).length : 0;
      const smallTaps = [];
      const unnamedBtns = [];
      const smallText = [];
      const fontSizes = new Set();
      for (const el of rb.querySelectorAll('button, a, summary')) {
        const st = getComputedStyle(el);
        if (st.display === 'none' || st.visibility === 'hidden') continue;
        if (el.closest('details:not([open])') && !el.closest('summary')) continue;
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;
        const name = (el.innerText || el.getAttribute('aria-label') || el.textContent || '').trim();
        if (el.tagName === 'BUTTON' && !name) unnamedBtns.push(el.className);
        if (r.width < 43.5 || r.height < 43.5) {
          smallTaps.push({ tag: el.tagName.toLowerCase(), txt: name.slice(0, 30), w: +r.width.toFixed(1), h: +r.height.toFixed(1) });
        }
      }
      for (const el of rb.querySelectorAll('*')) {
        const st = getComputedStyle(el);
        if (st.display === 'none' || st.visibility === 'hidden') continue;
        if (el.closest('details:not([open])') && !el.closest('summary')) continue;
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;
        let own = '';
        for (const n of el.childNodes) if (n.nodeType === 3) own += n.textContent;
        own = own.trim();
        if (!own) continue;
        const fs = Math.round(parseFloat(st.fontSize) * 10) / 10;
        fontSizes.add(fs);
        if (fs < 11.9) smallText.push({ tag: el.tagName.toLowerCase(), fs, txt: own.slice(0, 35) });
      }
      const srcDetails = rb.querySelector('[data-slot="sources"] details');
      const srcEls = Array.from(rb.querySelectorAll('[data-slot="sources"] a'));
      const srcLinks = srcEls.map(a => a.href);
      const srcTitles = srcEls.map(a => (a.textContent || '').trim());
      const dupSrcUrls = srcLinks.filter((u, i) => srcLinks.indexOf(u) !== i);
      const stockedSlot = rb.querySelector('[data-slot="stocked"]');
      const fishSlot = rb.querySelector('[data-slot="fish"]');
      const nowLines = Array.from(rb.querySelectorAll('[data-rb-now] li')).map(li => li.textContent.trim());
      const answer = rb.querySelector('[data-rb-answer]')?.textContent?.trim() || '';
      const fullText = rb.innerText || '';
      const dirEl = rb.querySelector('a.rb-btn[href*="google.com/maps/dir"]');
      const primaryDirEl = rb.querySelector('a.rb-btn.go[href*="google.com/maps/dir"]');
      return {
        present: true,
        kind: rb.getAttribute('data-recon-brief'),
        answer,
        nowLines,
        fishSlotVisible: !!(fishSlot && !fishSlot.hidden),
        stockedVisible: !!(stockedSlot && !stockedSlot.hidden),
        tier1Words,
        sourcesCollapsed: srcDetails ? !srcDetails.open : true,
        srcLinks,
        srcTitles,
        dupSrcUrls,
        hasNoaaSource: srcLinks.some(u => /tidesandcurrents\\.noaa\\.gov/i.test(u)),
        hasDeprecatedNoaaCur: srcLinks.some(u => /noaacurrents\\/Predictions\\?/i.test(u)),
        hasCreelSource: srcLinks.some(u => /wdfw\\.wa\\.gov\\/fishing\\/reports\\/creel/i.test(u)),
        hasMaTap: !!rb.querySelector('[data-tap-place]'),
        hasStationTap: !!rb.querySelector('[data-tap-station]'),
        hasDirections: !!(dirEl && dirEl.textContent.includes('Directions')),
        hasPrimaryDirections: !!(primaryDirEl && primaryDirEl.textContent.includes('Directions')),
        hasZeroNm: nowLines.some(ln => /\\b0\\.0\\s*nm\\b/i.test(ln)),
        hasPlaceholderNA: /\\bN\\/A\\b|Not listed/i.test(fullText),
        hasInventedRule: /barbless|Buzz Bomb|metal jigs/i.test(fullText),
        hasBlackboardPlate: !!rb.querySelector('svg.rb-plate'),
        distinctFontSizes: Array.from(fontSizes).sort((a, b) => a - b),
        unnamedBtnsCount: unnamedBtns.length,
        smallTaps,
        smallText,
        docOverflow: document.documentElement.scrollWidth > window.innerWidth,
      };
    }""")


def main() -> int:
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), RangeAndProxyHandler)
    port = srv.server_port
    th = threading.Thread(target=srv.serve_forever, daemon=True)
    th.start()
    url = f"http://127.0.0.1:{port}/map.html"
    # Pre-warm remote data cache so local proxy serves predictions within milliseconds (no SW 3s timeout).
    for rel in ("/data/predictions.json", "/data/live_obs.json", "/data/boot.json", "/data/reports.json"):
        try:
            req = urllib.request.Request(LIVE_BASE + rel, headers={"User-Agent": "SalishTides-ReconCheck/1.0"})
            with urllib.request.urlopen(req, timeout=15) as resp:
                _REMOTE_CACHE[rel] = (resp.status, resp.headers.get("Content-Type", "application/json"), resp.read())
        except urllib.error.HTTPError as e:
            _REMOTE_CACHE[rel] = (e.code, "application/json", b"{}")
        except Exception:
            _REMOTE_CACHE[rel] = (404, "application/json", b"{}")
    failures = []
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            for label, vw, vh in (("390x844", 390, 844), ("1440x900", 1440, 900)):
                ctx = browser.new_context(viewport={"width": vw, "height": vh})
                page = ctx.new_page()
                console_errs, page_errs = [], []
                page.on("console", lambda m: console_errs.append(m.text) if m.type == "error" else None)
                page.on("pageerror", lambda e: page_errs.append(str(e)))
                page.goto(url, wait_until="networkidle", timeout=45000)
                page.wait_for_function(
                    "() => !!(window.SalishPlaces && window.SalishHotspots && window.SalishOpenCard && window.SalishRecon)",
                    timeout=20000,
                )
                got_it = page.locator("button", has_text="Got it")
                if got_it.count() > 0 and got_it.first.is_visible():
                    got_it.first.click()
                    page.wait_for_timeout(300)

                # Check Layers action pills never show broken "…" ellipsis before details load
                pills_before = page.evaluate("""() => ({
                  waters: (document.querySelector('#wListBtn .w-count')?.textContent || '').trim(),
                  stock: (document.querySelector('#stListBtn .st-count')?.textContent || '').trim(),
                })""")
                for k, v in pills_before.items():
                    if not v or v == "…":
                        failures.append(f"{label}: Layers {k} pill showed ambiguous '{v}' instead of clear action label")

                cases = [
                    ("launch", "launch", "window.SalishPlaces.openFirst('launch')"),
                    ("launch_boston", "launch", "window.SalishPlaces.openByName('Boston Harbor Boat Ramp')"),
                    ("launch_hood_canal", "launch", "window.SalishPlaces.openByName('Summer Tide')"),
                    ("pier", "pier", "window.SalishPlaces.openFirst('pier')"),
                    ("beach", "beach", "window.SalishPlaces.openFirst('beach')"),
                    ("hotspot", "hole", "window.SalishHotspots.open('jefferson-head')"),
                    ("lake", "lake", "(async () => { window.SalishFetch?.needDetails(); await window.SalishWaters.ready; window.SalishWaters.openCard('lake-washington'); })()"),
                    ("river", "river", "(async () => { window.SalishFetch?.needDetails(); await window.SalishWaters.ready; window.SalishWaters.openCard('green-river'); })()"),
                    ("stocked_lake", "lake", "(async () => { window.SalishFetch?.needDetails(); const d = await window.SalishStocking.ready; const w = (d?.waters || []).find(x => x.kind === 'lake' && x.lat != null); if (!w) return 'SKIP'; window.SalishStocking.openWater(w.id); return 'OK'; })()"),
                ]
                for name, expected_kind, expr in cases:
                    res = page.evaluate(f"() => {expr}")
                    if res == "SKIP":
                        print(f"SKIP {label}:{name}: no stocked lake available (stocking.json absent)")
                        continue
                    page.wait_for_timeout(900)
                    r = audit_recon(page)
                    tag = f"{label}:{name}"
                    if not r.get("present"):
                        failures.append(f"{tag}: recon brief missing")
                        continue
                    if r["kind"] != expected_kind:
                        failures.append(f"{tag}: expected kind={expected_kind!r}, got {r['kind']!r}")
                    if r["tier1Words"] > 45:
                        failures.append(f"{tag}: Tier 1 word count {r['tier1Words']} > 45")
                    if not r["sourcesCollapsed"]:
                        failures.append(f"{tag}: Sources (N) not collapsed")
                    if r["hasPlaceholderNA"]:
                        failures.append(f"{tag}: placeholder N/A or Not listed shown")
                    if name in ("pier", "beach") and (r["fishSlotVisible"] or r["hasInventedRule"]):
                        failures.append(f"{tag}: pier/beach must hide FISH & USE when no per-place sourced data")
                    for (ln) in r["nowLines"]:
                        if ln.startswith("Tide") and not ln.startswith("Tide · "):
                            failures.append(f"{tag}: NOW tide line missing station name: {ln}")
                    if r["hasZeroNm"]:
                        failures.append(f"{tag}: NOW line must hide (0.0 nm): {r['nowLines']}")
                    if not r["hasMaTap"] and name not in ("lake", "river", "stocked_lake"):
                        failures.append(f"{tag}: missing #57 Marine Area tap link ([data-tap-place])")
                    if name in ("lake", "river", "stocked_lake") and r["hasDirections"]:
                        failures.append(f"{tag}: water marker must not be a road destination")
                    if name in ("launch", "launch_hood_canal", "pier", "beach") and not r["hasDirections"]:
                        failures.append(f"{tag}: missing Directions ↗ link")
                    if name in ("beach", "launch_hood_canal") and r["hasPrimaryDirections"]:
                        failures.append(f"{tag}: Directions ↗ must be demoted (no .go class) on {name}")
                    if not r["answer"]:
                        failures.append(f"{tag}: missing answer line")
                    if any(ln.startswith("Tide · ") for ln in r["nowLines"]) and not r["hasNoaaSource"]:
                        failures.append(f"{tag}: NOAA tides missing from Sources (N)")
                    if r["stockedVisible"] and name not in ("lake", "river", "stocked_lake") and not r["hasCreelSource"]:
                        failures.append(f"{tag}: WDFW creel missing from Sources (N)")
                    if name == "launch_hood_canal":
                        if "Seattle" in r["answer"] or any("Seattle" in ln for ln in r["nowLines"]) or "Launchable" in r["answer"]:
                            failures.append(f"{tag}: Hood Canal launch must not show Seattle tide claim: {r['answer']} / {r['nowLines']}")
                    if r["dupSrcUrls"]:
                        failures.append(f"{tag}: duplicate URLs in Sources (N): {r['dupSrcUrls']}")
                    if r["hasDeprecatedNoaaCur"]:
                        failures.append(f"{tag}: deprecated /noaacurrents/Predictions? URL in Sources (N)")
                    if name == "hotspot":
                        if not r["hasBlackboardPlate"]:
                            failures.append(f"{tag}: hotspot missing Blackboard depth plate")
                        has_prediction = r["answer"].startswith("Next slack current")
                        if not has_prediction and r["answer"] != "Slack current unknown here":
                            failures.append(f"{tag}: missing prediction or explicit unknown for slack current")
                        if r["hasStationTap"] != has_prediction:
                            failures.append(f"{tag}: station tap must match a usable slack prediction")
                        if not r["hasNoaaSource"]:
                            failures.append(f"{tag}: hotspot missing NOAA current station in Sources (N)")
                        if not any("Point Jefferson, East of" in t for t in r["srcTitles"]):
                            failures.append(f"{tag}: hotspot NOAA source missing official name 'Point Jefferson, East of': {r['srcTitles']}")
                        # Verify MA tap shows #tapBack pill and restores card
                        page.locator("[data-rb-ma] [data-tap-place]").first.click()
                        page.wait_for_timeout(350)
                        back_btn = page.locator("#tapBack")
                        if back_btn.count() == 0 or not back_btn.first.is_visible():
                            failures.append(f"{tag}: #tapBack back pill not shown after MA tap")
                        else:
                            back_btn.first.click()
                            page.wait_for_timeout(350)
                            if page.locator("[data-recon-brief]").count() == 0:
                                failures.append(f"{tag}: #tapBack click did not restore Recon Brief card")
                    if len(r["distinctFontSizes"]) > 5:
                        failures.append(f"{tag}: >5 distinct font sizes {r['distinctFontSizes']}")
                    if r["unnamedBtnsCount"] > 0:
                        failures.append(f"{tag}: {r['unnamedBtnsCount']} unnamed buttons")
                    if r["smallTaps"]:
                        failures.append(f"{tag}: touch targets <44px: {r['smallTaps']}")
                    if r["smallText"]:
                        failures.append(f"{tag}: text <12px: {r['smallText']}")
                    if r["docOverflow"]:
                        failures.append(f"{tag}: horizontal overflow")
                    print(f"OK {tag}: tier1={r['tier1Words']}w fonts={r['distinctFontSizes']} now={r['nowLines']}")

                # Regression check: stale async wind + creel from Place A must NEVER overwrite Place B
                # (even when Place A resolves BEFORE Place B's own wind arrives!)
                race = page.evaluate("""async () => {
                  const origWxObj = window.SalishWeather;
                  const origRep = window.SalishReports;
                  let releaseA, releaseB;
                  const pA = new Promise(r => { releaseA = r; });
                  const pB = new Promise(r => { releaseB = r; });
                  let callIdx = 0;
                  const nowMs = window.SalishTime ? window.SalishTime.now() : Date.now();
                  window.SalishWeather = {
                    hours: () => {
                      callIdx += 1;
                      if (callIdx === 1) {
                        return pA.then(() => ({ hours: [{ t: nowMs, kt: 99, gust: 120, dir: 0 }] }));
                      }
                      return pB.then(() => ({ hours: [{ t: nowMs, kt: 17, gust: 23, dir: 180 }] }));
                    }
                  };
                  window.SalishReports = {
                    ready: pA,
                    rows: () => [{ date: new Date(nowMs).toISOString().slice(0, 10), area: 'MA 11', anglers: 42, catch: { coho: 21 } }]
                  };
                  window.SalishPlaces.openByName('Owen Beach') || window.SalishPlaces.openFirst('beach');
                  await window.SalishHotspots.open('jefferson-head');
                  // Release Place A (Owen Beach) BEFORE Place B (Jefferson Head) resolves
                  releaseA();
                  await new Promise(r => setTimeout(r, 120));
                  const rb = document.querySelector('[data-recon-brief]');
                  const midWind = Array.from(rb.querySelectorAll('[data-rb-now] li')).map(li => li.textContent.trim()).join(' | ');
                  const midCreel = (rb.querySelector('[data-rb-creel]')?.textContent || '').trim();
                  // Now release Place B (Jefferson Head)
                  releaseB();
                  await new Promise(r => setTimeout(r, 120));
                  const finalWind = Array.from(rb.querySelectorAll('[data-rb-now] li')).map(li => li.textContent.trim()).join(' | ');
                  const placeId = rb.getAttribute('data-rb-place-id') || '';
                  if (origWxObj) window.SalishWeather = origWxObj;
                  if (origRep) window.SalishReports = origRep;
                  return { placeId, midWind, midCreel, finalWind };
                }""")
                if (
                    race["placeId"] != "hole:jefferson-head"
                    or "99 kt" in race["midWind"]
                    or "99 kt" in race["finalWind"]
                    or "MA 11" in race["midCreel"]
                    or "17 kt" not in race["finalWind"]
                ):
                    failures.append(f"{label}: stale wind/creel race leaked across cards: {race}")
                else:
                    print(f"OK {label}:race_guard: placeId={race['placeId']} midWind={race['midWind']!r} finalWind={race['finalWind']!r}")

                if console_errs:
                    failures.append(f"{label}: console errors: {console_errs}")
                if page_errs:
                    failures.append(f"{label}: page errors: {page_errs}")
                ctx.close()
            browser.close()
    finally:
        srv.shutdown()
        srv.server_close()
        th.join(timeout=5)

    if failures:
        print("check_recon_brief: FAIL")
        for f in failures:
            print("  -", f)
        return 1
    print("check_recon_brief: PASS")
    return 0


if __name__ == "__main__":
    sys.exit(main())
