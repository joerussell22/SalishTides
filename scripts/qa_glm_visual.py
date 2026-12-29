#!/usr/bin/env python3
"""Visual, layout, keyboard, persistence, and service-worker QA harness for SalishTides.

Spins up ONE local static HTTP server serving `site/` on an ephemeral port (with
clean-URL aliases and HTTP Range support for PMTiles), launches ONE headless
Chromium Playwright instance at a time (to keep memory usage low), and tests
core pages across viewports (390x844, 1440x900, 2560x1080) and themes (light
Paper / dark Cover).

Usage:
    python scripts/qa_glm_visual.py --out-dir <path-to-screenshot-dir>
"""
from __future__ import annotations

import argparse
import functools
import http.server
import json
import mimetypes
import os
import re
import socketserver
import sys
import threading
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import unquote, urlparse

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_SITE_DIR = REPO_ROOT / "site"

VIEWPORTS: dict[str, dict[str, int]] = {
    "phone": {"width": 390, "height": 844},
    "desktop": {"width": 1440, "height": 900},
    "ultrawide": {"width": 2560, "height": 1080},
}

THEMES = ("light", "dark")

PAGES: list[dict[str, Any]] = [
    {"id": "chart", "path": "map.html", "full_page": False, "wait_ms": 1400},
    {"id": "home", "path": "index.html", "full_page": True, "wait_ms": 600},
    {"id": "book", "path": "book.html", "full_page": True, "wait_ms": 800},
    {"id": "dock", "path": "community.html", "full_page": True, "wait_ms": 600},
    {"id": "my-water", "path": "my-water.html", "full_page": True, "wait_ms": 600},
    {"id": "spot-sample", "path": "spots/point-no-point/index.html", "full_page": True, "wait_ms": 500},
]

CLEAN_ALIASES = {
    "/": "/index.html",
    "/index": "/index.html",
    "/map": "/map.html",
    "/my-water": "/my-water.html",
    "/book": "/book.html",
}

EXTRA_MIME_TYPES = {
    ".mjs": "text/javascript; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".geojson": "application/geo+json; charset=utf-8",
    ".webmanifest": "application/manifest+json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".woff2": "font/woff2",
    ".woff": "font/woff",
    ".webp": "image/webp",
    ".avif": "image/avif",
    ".pmtiles": "application/octet-stream",
    ".xml": "application/xml; charset=utf-8",
    ".txt": "text/plain; charset=utf-8",
}

for ext, mime in EXTRA_MIME_TYPES.items():
    mimetypes.add_type(mime, ext)


class QuietRangeHandler(http.server.SimpleHTTPRequestHandler):
    """Static file handler with clean-URL aliases, Range support, and no noise."""

    protocol_version = "HTTP/1.1"

    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
        return

    def _resolve_target(self) -> Path | None:
        parsed = urlparse(self.path)
        rel = unquote(parsed.path)
        if rel in CLEAN_ALIASES:
            rel = CLEAN_ALIASES[rel]
        elif rel.endswith("/") and rel != "/":
            candidate_index = rel + "index.html"
            rel = candidate_index
        site_root = Path(self.directory).resolve()
        try:
            target = (site_root / rel.lstrip("/")).resolve()
            target.relative_to(site_root)
        except Exception:
            return None
        if target.is_dir():
            idx = target / "index.html"
            if idx.is_file():
                return idx
            return None
        if not target.is_file():
            return None
        return target

    def _send_file(self, send_body: bool) -> None:
        target = self._resolve_target()
        if target is None:
            self.send_response(404)
            self.send_header("Content-Type", "text/plain; charset=utf-8")
            self.send_header("Content-Length", "9")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            if send_body:
                self.wfile.write(b"Not found")
            return

        file_size = target.stat().st_size
        ctype = EXTRA_MIME_TYPES.get(target.suffix.lower()) or self.guess_type(str(target))
        range_hdr = self.headers.get("Range")
        start = 0
        end = file_size - 1
        status = 200

        if range_hdr and file_size > 0:
            m = re.match(r"bytes=(\d*)-(\d*)", range_hdr.strip())
            if m:
                s_raw, e_raw = m.groups()
                if s_raw == "" and e_raw != "":
                    suffix = int(e_raw)
                    start = max(0, file_size - suffix)
                else:
                    start = int(s_raw) if s_raw else 0
                    end = int(e_raw) if e_raw else file_size - 1
                if start >= file_size or end < start:
                    self.send_response(416)
                    self.send_header("Content-Range", f"bytes */{file_size}")
                    self.send_header("Content-Length", "0")
                    self.end_headers()
                    return
                end = min(end, file_size - 1)
                status = 206

        length = max(0, end - start + 1) if file_size > 0 else 0
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Cache-Control", "no-store")
        if status == 206:
            self.send_header("Content-Range", f"bytes {start}-{end}/{file_size}")
        self.send_header("Content-Length", str(length))
        self.end_headers()

        if send_body and length > 0:
            try:
                with target.open("rb") as fh:
                    fh.seek(start)
                    remaining = length
                    while remaining > 0:
                        chunk = fh.read(min(65536, remaining))
                        if not chunk:
                            break
                        self.wfile.write(chunk)
                        remaining -= len(chunk)
            except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
                return

    def do_GET(self) -> None:  # noqa: N802
        self._send_file(send_body=True)

    def do_HEAD(self) -> None:  # noqa: N802
        self._send_file(send_body=False)


class ThreadedTCPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True

    def handle_error(self, request: Any, client_address: Any) -> None:
        exc = sys.exc_info()[1]
        if isinstance(exc, (BrokenPipeError, ConnectionResetError, ConnectionAbortedError)):
            return
        super().handle_error(request, client_address)


def start_server(site_dir: Path) -> tuple[ThreadedTCPServer, threading.Thread, str]:
    handler = functools.partial(QuietRangeHandler, directory=str(site_dir))
    server = ThreadedTCPServer(("127.0.0.1", 0), handler)
    host, port = server.server_address[:2]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server, thread, f"http://{host}:{port}"


def is_same_origin(url: str, base_url: str) -> bool:
    if not url or url.startswith(("data:", "blob:", "about:")):
        return True
    p = urlparse(url)
    b = urlparse(base_url)
    return (p.scheme, p.netloc) == (b.scheme, b.netloc)


def attach_listeners(
    page: Any,
    base_url: str,
    offline_external: bool,
) -> dict[str, list[Any]]:
    bucket: dict[str, list[Any]] = {
        "console_errors": [],
        "console_warnings": [],
        "page_errors": [],
        "same_origin_failures": [],
        "external_blocked": [],
    }

    if offline_external:
        def _route_handler(route: Any) -> None:
            req = route.request
            if is_same_origin(req.url, base_url):
                route.continue_()
            else:
                bucket["external_blocked"].append(req.url)
                route.abort("blockedbyclient")

        page.route("**/*", _route_handler)

    def _on_console(msg: Any) -> None:
        text = msg.text or ""
        loc = msg.location or {}
        loc_url = loc.get("url", "")
        if msg.type == "error":
            if offline_external and (
                "ERR_BLOCKED_BY_CLIENT" in text
                or (loc_url and not is_same_origin(loc_url, base_url))
            ):
                return
            bucket["console_errors"].append({"text": text, "url": loc_url})
        elif msg.type == "warning":
            bucket["console_warnings"].append({"text": text, "url": loc_url})

    def _on_pageerror(err: Any) -> None:
        bucket["page_errors"].append(str(err))

    def _on_response(resp: Any) -> None:
        if resp.status >= 400 and is_same_origin(resp.url, base_url):
            bucket["same_origin_failures"].append({"status": resp.status, "url": resp.url})

    page.on("console", _on_console)
    page.on("pageerror", _on_pageerror)
    page.on("response", _on_response)
    return bucket


def make_theme_init_script(theme: str) -> str:
    return (
        "try {"
        f'  localStorage.setItem("st_theme", "{theme}");'
        f'  localStorage.setItem("st-theme", "{theme}");'
        "} catch (e) {}"
    )


def inspect_layout_and_content(page: Any, expected_theme: str) -> dict[str, Any]:
    return page.evaluate(
        """(expectedTheme) => {
          const docEl = document.documentElement;
          const body = document.body;
          const innerWidth = window.innerWidth;
          const scrollWidth = Math.max(docEl.scrollWidth, body ? body.scrollWidth : 0);
          const overflowPx = Math.max(0, scrollWidth - innerWidth);

          const offenders = [];
          if (overflowPx > 1) {
            const els = Array.from(document.querySelectorAll('body *'));
            for (const el of els) {
              const cs = getComputedStyle(el);
              if (cs.display === 'none' || cs.visibility === 'hidden' || cs.position === 'fixed') continue;
              const r = el.getBoundingClientRect();
              if (r.width === 0 && r.height === 0) continue;
              if (r.right > innerWidth + 1.5) {
                offenders.push({
                  tag: el.tagName.toLowerCase(),
                  id: el.id || null,
                  cls: typeof el.className === 'string' ? el.className.slice(0, 60) : null,
                  right: Math.round(r.right),
                  innerWidth
                });
                if (offenders.length >= 6) break;
              }
            }
          }

          function isVisible(el) {
            if (!el) return false;
            const cs = getComputedStyle(el);
            if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return false;
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0;
          }

          const bodyText = body ? body.innerText : '';
          const hasPlanningOnlyText = /planning\\s+only/i.test(bodyText);

          // Check whether a "Planning only" element is actually visible (not hidden/sr-only)
          let planningNoticeVisible = false;
          let planningSnippet = null;
          const walker = document.createTreeWalker(body || docEl, NodeFilter.SHOW_TEXT);
          let node;
          while ((node = walker.nextNode())) {
            if (/planning\\s+only/i.test(node.nodeValue || '')) {
              const parent = node.parentElement;
              if (isVisible(parent)) {
                planningNoticeVisible = true;
                planningSnippet = (node.nodeValue || '').trim().slice(0, 120);
                break;
              }
            }
          }

          // Sources visibility (link, summary, heading, or text)
          let sourcesVisible = false;
          let sourcesSnippet = null;
          const srcCandidates = Array.from(document.querySelectorAll('a, summary, h2, h3, h4, button, p, footer, details'));
          for (const el of srcCandidates) {
            const t = (el.innerText || '').trim();
            if (/\\bsources?\\b/i.test(t) && isVisible(el)) {
              sourcesVisible = true;
              sourcesSnippet = t.slice(0, 120);
              break;
            }
          }

          // Stale / offline warning hook presence (may be hidden while fresh/online)
          const staleSelectors = ['#bootAsOfRow', '.st-stale-row', '[data-stale]', '.offline-banner', '#offlineNote', '.wx-stale'];
          const staleNodes = [];
          for (const sel of staleSelectors) {
            for (const el of document.querySelectorAll(sel)) {
              staleNodes.push({
                selector: sel,
                hiddenAttr: el.hidden,
                visible: isVisible(el),
                text: (el.innerText || '').trim().slice(0, 100),
              });
            }
          }

          const metaTheme = document.querySelector('meta[name="theme-color"]');
          const bg = body ? getComputedStyle(body).backgroundColor : null;
          const fg = body ? getComputedStyle(body).color : null;
          const docFont = body ? getComputedStyle(body).fontFamily : null;
          const h1 = document.querySelector('h1');
          const h1Font = h1 ? getComputedStyle(h1).fontFamily : null;

          return {
            title: document.title,
            theme: {
              expected: expectedTheme,
              actual: docEl.dataset.theme || null,
              match: (docEl.dataset.theme || null) === expectedTheme,
              metaThemeColor: metaTheme ? metaTheme.getAttribute('content') : null,
              bodyBg: bg,
              bodyColor: fg,
              bodyFont: docFont,
              h1Font: h1Font,
            },
            overflow: {
              innerWidth,
              scrollWidth,
              overflowPx,
              ok: overflowPx <= 1,
              offenders,
            },
            notices: {
              hasPlanningOnlyText,
              planningNoticeVisible,
              planningSnippet,
              sourcesVisible,
              sourcesSnippet,
            },
            staleNodes,
          };
        }""",
        expected_theme,
    )


def inspect_keyboard(page: Any, page_id: str) -> dict[str, Any]:
    """Check Tab focus traversal, visible focus rings, and Escape dismissal."""
    result: dict[str, Any] = {
        "tabs_tested": 0,
        "distinct_focused": 0,
        "focus_samples": [],
        "visible_focus_indicator_count": 0,
        "escape_tests": [],
    }
    try:
        page.evaluate("() => { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); }")
    except Exception:
        pass

    seen = set()
    samples = []
    indicator_count = 0
    for _ in range(8):
        page.keyboard.press("Tab")
        page.wait_for_timeout(60)
        info = page.evaluate(
            """() => {
              const el = document.activeElement;
              if (!el || el === document.body || el === document.documentElement) return null;
              const cs = getComputedStyle(el);
              const outlineW = parseFloat(cs.outlineWidth || '0') || 0;
              const outlineVisible = cs.outlineStyle !== 'none' && outlineW > 0;
              const shadowVisible = cs.boxShadow && cs.boxShadow !== 'none';
              return {
                tag: el.tagName.toLowerCase(),
                id: el.id || null,
                text: (el.getAttribute('aria-label') || el.innerText || '').trim().slice(0, 40),
                outlineVisible,
                shadowVisible,
                outlineWidth: cs.outlineWidth,
                outlineColor: cs.outlineColor,
              };
            }"""
        )
        result["tabs_tested"] += 1
        if info:
            key = f"{info['tag']}#{info['id']}:{info['text']}"
            seen.add(key)
            if info["outlineVisible"] or info["shadowVisible"]:
                indicator_count += 1
            if len(samples) < 6:
                samples.append(info)

    result["distinct_focused"] = len(seen)
    result["focus_samples"] = samples
    result["visible_focus_indicator_count"] = indicator_count

    # Escape dismissal check for interactive drawers/panels if present
    dismiss_probes = [
        {"name": "nav_menu", "open": "#stnavBtn", "panel": "#stnavMenu", "type": "aria_expanded"},
    ]
    if page_id == "chart":
        dismiss_probes.extend([
            {"name": "layers_panel", "open": "#layersBtn", "panel": "#layers", "type": "hidden_attr"},
            {"name": "search_dialog", "open": "#searchBtn", "panel": "#searchWait", "type": "search"},
        ])

    for probe in dismiss_probes:
        try:
            btn = page.locator(probe["open"]).first
            if btn.count() == 0 or not btn.is_visible():
                continue
            btn.click(timeout=1500)
            page.wait_for_timeout(180)
            before = page.evaluate(
                """(p) => {
                  const b = document.querySelector(p.open);
                  const pnl = document.querySelector(p.panel);
                  if (p.type === 'aria_expanded') return b ? b.getAttribute('aria-expanded') === 'true' : false;
                  if (p.type === 'hidden_attr') return pnl ? !pnl.hidden : false;
                  const openDlg = document.querySelector('[role="dialog"]:not([hidden]), :popover-open');
                  return Boolean(openDlg);
                }""",
                probe,
            )
            page.keyboard.press("Escape")
            page.wait_for_timeout(180)
            after = page.evaluate(
                """(p) => {
                  const b = document.querySelector(p.open);
                  const pnl = document.querySelector(p.panel);
                  if (p.type === 'aria_expanded') return b ? b.getAttribute('aria-expanded') === 'true' : false;
                  if (p.type === 'hidden_attr') return pnl ? !pnl.hidden : false;
                  const openDlg = document.querySelector('[role="dialog"]:not([hidden]), :popover-open');
                  return Boolean(openDlg);
                }""",
                probe,
            )
            result["escape_tests"].append({
                "probe": probe["name"],
                "opened": bool(before),
                "open_after_escape": bool(after),
                "ok": (not before) or (not after),
            })
        except Exception as exc:
            result["escape_tests"].append({
                "probe": probe["name"],
                "error": str(exc),
                "ok": False,
            })

    return result


def run_saved_water_check(browser: Any, base_url: str, offline_external: bool) -> dict[str, Any]:
    """Verify Home Water and waypoint persistence across reloads on My Water & Chart."""
    context = browser.new_context(viewport={"width": 1440, "height": 900})
    page = context.new_page()
    events = attach_listeners(page, base_url, offline_external)
    wp_name = "QA Test Reef"
    wp_id = "qa-test-reef-001"
    home_obj = {"id": "PUG1619", "name": "Marrowstone Point", "lat": 48.101, "lon": -122.687}
    try:
        page.goto(f"{base_url}/my-water.html", wait_until="domcontentloaded", timeout=15000)
        page.wait_for_timeout(400)
        page.evaluate(
            """({ wpId, wpName, homeObj }) => {
              localStorage.setItem("st-waypoints", JSON.stringify([
                { id: wpId, name: wpName, lat: 47.9123, lon: -122.5234, notes: "QA persistence check", t: new Date().toISOString() }
              ]));
              localStorage.setItem("st_home_water", JSON.stringify(homeObj));
            }""",
            {"wpId": wp_id, "wpName": wp_name, "homeObj": home_obj},
        )
        page.reload(wait_until="domcontentloaded", timeout=15000)
        page.wait_for_timeout(600)
        mw_state = page.evaluate(
            """() => {
              const tbl = document.getElementById("mwTable");
              const empty = document.getElementById("mwEmpty");
              const home = document.getElementById("mwHome");
              const rowsText = tbl ? tbl.innerText : "";
              const wp = JSON.parse(localStorage.getItem("st-waypoints") || "[]");
              const hw = JSON.parse(localStorage.getItem("st_home_water") || "null");
              return {
                tableVisible: tbl ? !tbl.hidden : false,
                emptyHidden: empty ? empty.hidden : false,
                containsWaypoint: rowsText.includes("QA Test Reef"),
                storedWaypointCount: Array.isArray(wp) ? wp.length : 0,
                homeStoredId: hw ? hw.id : null,
                homeSelectValue: home ? home.value : null,
                homeNote: (document.getElementById("mwHomeNote") || {}).textContent || null,
              };
            }"""
        )

        # Navigate to map.html in same context and verify localStorage survives
        page.goto(f"{base_url}/map.html", wait_until="domcontentloaded", timeout=15000)
        page.wait_for_timeout(900)
        chart_state = page.evaluate(
            """() => {
              const wp = JSON.parse(localStorage.getItem("st-waypoints") || "[]");
              const hw = JSON.parse(localStorage.getItem("st_home_water") || "null");
              return {
                waypointCount: Array.isArray(wp) ? wp.length : 0,
                homeId: hw ? hw.id : null,
              };
            }"""
        )

        ok = bool(
            mw_state["tableVisible"]
            and mw_state["containsWaypoint"]
            and mw_state["homeStoredId"] == home_obj["id"]
            and chart_state["waypointCount"] >= 1
            and chart_state["homeId"] == home_obj["id"]
            and len(events["page_errors"]) == 0
        )
        return {
            "ok": ok,
            "my_water": mw_state,
            "chart": chart_state,
            "console_errors": events["console_errors"],
            "page_errors": events["page_errors"],
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}
    finally:
        page.close()
        context.close()


def run_offline_warning_check(browser: Any, base_url: str, offline_external: bool) -> dict[str, Any]:
    """Verify offline warning / fallback visibility when the browser goes offline."""
    context = browser.new_context(viewport={"width": 1440, "height": 900})
    page = context.new_page()
    events = attach_listeners(page, base_url, offline_external)
    try:
        # First visit online so SW (if registered) can install/warm
        page.goto(f"{base_url}/my-water.html", wait_until="domcontentloaded", timeout=15000)
        page.wait_for_timeout(700)
        page.evaluate(
            """async () => {
              if (!navigator.serviceWorker) return;
              try {
                const reg = await navigator.serviceWorker.register('./sw.js');
                if (reg.installing) {
                  await new Promise(resolve => {
                    const timer = setTimeout(resolve, 4000);
                    reg.installing.addEventListener('statechange', () => {
                      if (reg.active || reg.waiting) { clearTimeout(timer); resolve(); }
                    });
                  });
                }
                const waitReady = Promise.race([
                  navigator.serviceWorker.ready,
                  new Promise(resolve => setTimeout(() => resolve(null), 5000))
                ]);
                await waitReady;
              } catch (e) {}
            }"""
        )
        page.wait_for_timeout(500)

        # Go offline and inspect my-water.html and map.html warning state
        context.set_offline(True)
        offline_results: dict[str, Any] = {}
        for name, target in [("my_water", "/my-water.html"), ("chart", "/map.html")]:
            try:
                resp = page.goto(f"{base_url}{target}", wait_until="domcontentloaded", timeout=10000)
                page.wait_for_timeout(800)
                info = page.evaluate(
                    """() => {
                      const text = (document.body && document.body.innerText) || '';
                      const staleRow = document.getElementById('bootAsOfRow');
                      const mwNote = document.getElementById('mwHomeNote');
                      const offlineHit = /(offline|unavailable|cached|stale|could not load|no predictions|not updated)/i.test(text);
                      return {
                        title: document.title,
                        offlineWarningTextFound: offlineHit,
                        staleRowVisible: staleRow ? !staleRow.hidden : false,
                        staleRowText: staleRow ? staleRow.innerText.trim().slice(0, 140) : null,
                        mwHomeNote: mwNote ? mwNote.innerText.trim().slice(0, 140) : null,
                        planningVisible: /planning\\s+only/i.test(text),
                      };
                    }"""
                )
                offline_results[name] = {
                    "loaded": True,
                    "status": resp.status if resp else None,
                    "x_st_from_cache": resp.headers.get("x-st-from-cache") if resp else None,
                    "x_salish_cached": resp.headers.get("x-salish-cached") if resp else None,
                    **info,
                }
            except Exception as exc:
                offline_results[name] = {"loaded": False, "error": str(exc)}

        context.set_offline(False)
        return {
            "ok": any(v.get("loaded") and v.get("offlineWarningTextFound") for v in offline_results.values()),
            "pages": offline_results,
            "page_errors": events["page_errors"],
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}
    finally:
        page.close()
        context.close()


def run_service_worker_check(browser: Any, base_url: str, offline_external: bool) -> dict[str, Any]:
    """Verify service worker registration, activation, cache bucket, and update()."""
    context = browser.new_context(viewport={"width": 1440, "height": 900})
    page = context.new_page()
    events = attach_listeners(page, base_url, offline_external)
    try:
        page.goto(f"{base_url}/index.html", wait_until="domcontentloaded", timeout=15000)
        page.wait_for_timeout(800)
        auto_reg = page.evaluate(
            """async () => {
              if (!navigator.serviceWorker) return { supported: false };
              const regs = await navigator.serviceWorker.getRegistrations();
              return { supported: true, count: regs.length, scopes: regs.map(r => r.scope) };
            }"""
        )

        sw_result = page.evaluate(
            """async () => {
              if (!navigator.serviceWorker) return { supported: false, ok: false, error: 'serviceWorker unsupported' };
              try {
                const reg = await navigator.serviceWorker.register('./sw.js');
                const readyReg = await Promise.race([
                  navigator.serviceWorker.ready,
                  new Promise(resolve => setTimeout(() => resolve(null), 5000))
                ]);
                const activeReg = readyReg || reg;
                const beforeState = activeReg.active ? activeReg.active.state : (activeReg.installing ? activeReg.installing.state : null);
                let updateOk = false;
                let updateError = null;
                try {
                  await Promise.race([
                    activeReg.update(),
                    new Promise((_, reject) => setTimeout(() => reject(new Error('update timeout')), 5000))
                  ]);
                  updateOk = true;
                } catch (e) {
                  updateError = String(e);
                }
                const cacheKeys = typeof caches !== 'undefined' ? await caches.keys() : [];
                return {
                  supported: true,
                  ok: Boolean(activeReg.active && updateOk),
                  scope: activeReg.scope,
                  activeScriptURL: activeReg.active ? activeReg.active.scriptURL : null,
                  activeState: beforeState,
                  updateOk,
                  updateError,
                  cacheKeys,
                };
              } catch (e) {
                return { supported: true, ok: false, error: String(e) };
              }
            }"""
        )
        return {
            "ok": bool(sw_result.get("ok")),
            "auto_registered_on_index": auto_reg,
            "registration": sw_result,
            "console_errors": events["console_errors"],
            "page_errors": events["page_errors"],
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}
    finally:
        page.close()
        context.close()


def parse_csv_list(raw: str | None, allowed: list[str] | tuple[str, ...]) -> list[str]:
    if not raw:
        return list(allowed)
    items = [part.strip() for part in raw.split(",") if part.strip()]
    unknown = [i for i in items if i not in allowed]
    if unknown:
        raise ValueError(f"Unknown values {unknown}; allowed: {list(allowed)}")
    return items


def main() -> int:
    parser = argparse.ArgumentParser(description="SalishTides GLM visual & keyboard QA harness")
    parser.add_argument("--site-dir", type=Path, default=DEFAULT_SITE_DIR, help="Path to site/ directory")
    parser.add_argument("--out-dir", type=Path, required=True, help="Directory to save screenshots and JSON report")
    parser.add_argument("--json-out", type=Path, default=None, help="Optional explicit path for JSON summary")
    parser.add_argument("--pages", type=str, default=None, help="Comma-separated page ids to run")
    parser.add_argument("--viewports", type=str, default=None, help="Comma-separated viewports (phone,desktop,ultrawide)")
    parser.add_argument("--themes", type=str, default=None, help="Comma-separated themes (light,dark)")
    parser.add_argument("--skip-screenshots", action="store_true", help="Skip saving PNG screenshots")
    parser.add_argument("--allow-external", action="store_true", help="Allow outbound external network fetches")
    args = parser.parse_args()

    site_dir = args.site_dir.resolve()
    out_dir = args.out_dir.resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    json_out = args.json_out.resolve() if args.json_out else (out_dir / "qa_glm_visual_summary.json")
    offline_external = not args.allow_external

    if not site_dir.is_dir():
        print(f"ERROR: site dir not found: {site_dir}", file=sys.stderr)
        return 2

    page_ids = parse_csv_list(args.pages, [p["id"] for p in PAGES])
    vp_names = parse_csv_list(args.viewports, list(VIEWPORTS.keys()))
    theme_names = parse_csv_list(args.themes, THEMES)
    selected_pages = [p for p in PAGES if p["id"] in page_ids]

    from playwright.sync_api import sync_playwright

    server, thread, base_url = start_server(site_dir)
    started_at = datetime.now(timezone.utc).isoformat()
    report: dict[str, Any] = {
        "started_utc": started_at,
        "site_dir": str(site_dir),
        "out_dir": str(out_dir),
        "base_url": base_url,
        "offline_external": offline_external,
        "viewports": {k: VIEWPORTS[k] for k in vp_names},
        "themes": theme_names,
        "matrix": [],
        "checks": {},
        "summary": {},
    }

    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(
                headless=True,
                args=[
                    "--disable-dev-shm-usage",
                    "--disable-gpu-sandbox",
                    "--no-first-run",
                    "--disable-background-networking",
                ],
            )
            try:
                # Matrix: one context/page open at a time to respect tight free RAM (~2.58 GB).
                for spec in selected_pages:
                    disk_file = site_dir / spec["path"]
                    if not disk_file.is_file():
                        report["matrix"].append({
                            "page": spec["id"],
                            "path": spec["path"],
                            "status": "missing",
                        })
                        continue

                    for vp_name in vp_names:
                        vp = VIEWPORTS[vp_name]
                        for theme in theme_names:
                            context = browser.new_context(viewport=vp, color_scheme=theme)
                            context.add_init_script(make_theme_init_script(theme))
                            page = context.new_page()
                            events = attach_listeners(page, base_url, offline_external)
                            url = f"{base_url}/{spec['path']}"
                            entry: dict[str, Any] = {
                                "page": spec["id"],
                                "path": spec["path"],
                                "viewport": vp_name,
                                "width": vp["width"],
                                "height": vp["height"],
                                "theme": theme,
                                "status": "ok",
                                "screenshot": None,
                            }
                            try:
                                t0 = time.monotonic()
                                page.goto(url, wait_until="domcontentloaded", timeout=20000)
                                page.wait_for_timeout(spec["wait_ms"])
                                load_ms = round((time.monotonic() - t0) * 1000)

                                info = inspect_layout_and_content(page, theme)
                                entry["load_ms"] = load_ms
                                entry["layout"] = info

                                # Run keyboard checks once per page on desktop light to save time
                                if vp_name == "desktop" and theme == "light":
                                    entry["keyboard"] = inspect_keyboard(page, spec["id"])

                                if not args.skip_screenshots:
                                    shot_path = out_dir / f"{spec['id']}_{vp_name}_{theme}.png"
                                    page.screenshot(path=str(shot_path), full_page=spec["full_page"], timeout=20000)
                                    entry["screenshot"] = str(shot_path)

                                entry["console_errors"] = events["console_errors"]
                                entry["console_warnings_count"] = len(events["console_warnings"])
                                entry["page_errors"] = events["page_errors"]
                                entry["same_origin_failures"] = events["same_origin_failures"]
                                entry["external_blocked_count"] = len(events["external_blocked"])

                                if (
                                    events["page_errors"]
                                    or events["console_errors"]
                                    or events["same_origin_failures"]
                                    or not info["overflow"]["ok"]
                                    or not info["theme"]["match"]
                                ):
                                    entry["status"] = "issues"
                            except Exception as exc:
                                entry["status"] = "error"
                                entry["error"] = str(exc)
                            finally:
                                page.close()
                                context.close()
                            report["matrix"].append(entry)

                # Functional checks (sequential, single browser instance)
                report["checks"]["service_worker"] = run_service_worker_check(browser, base_url, offline_external)
                report["checks"]["saved_water_persistence"] = run_saved_water_check(browser, base_url, offline_external)
                report["checks"]["offline_warning"] = run_offline_warning_check(browser, base_url, offline_external)
            finally:
                browser.close()
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=3)

    # Aggregate summary
    tested = [m for m in report["matrix"] if m["status"] != "missing"]
    missing = [m["path"] for m in report["matrix"] if m["status"] == "missing"]
    console_err_total = sum(len(m.get("console_errors", [])) for m in tested)
    page_err_total = sum(len(m.get("page_errors", [])) for m in tested)
    same_origin_fail_total = sum(len(m.get("same_origin_failures", [])) for m in tested)
    overflow_failures = [
        f"{m['page']}/{m['viewport']}/{m['theme']} (+{m['layout']['overflow']['overflowPx']}px)"
        for m in tested
        if m.get("layout") and not m["layout"]["overflow"]["ok"]
    ]
    theme_mismatches = [
        f"{m['page']}/{m['viewport']}/{m['theme']} (got {m['layout']['theme']['actual']})"
        for m in tested
        if m.get("layout") and not m["layout"]["theme"]["match"]
    ]
    missing_planning = [
        f"{m['page']}/{m['viewport']}/{m['theme']}"
        for m in tested
        if m.get("layout") and not m["layout"]["notices"]["planningNoticeVisible"]
    ]
    missing_sources = [
        f"{m['page']}/{m['viewport']}/{m['theme']}"
        for m in tested
        if m.get("layout") and not m["layout"]["notices"]["sourcesVisible"]
    ]
    error_entries = [
        f"{m['page']}/{m['viewport']}/{m['theme']}: {m.get('error')}"
        for m in tested
        if m["status"] == "error"
    ]
    escape_failures = [
        f"{m['page']}:{t['probe']}"
        for m in tested
        for t in m.get("keyboard", {}).get("escape_tests", [])
        if not t.get("ok")
    ]

    hard_fail = bool(
        error_entries
        or console_err_total
        or page_err_total
        or same_origin_fail_total
        or overflow_failures
        or theme_mismatches
        or escape_failures
        or not report["checks"]["service_worker"]["ok"]
        or not report["checks"]["saved_water_persistence"]["ok"]
    )

    report["finished_utc"] = datetime.now(timezone.utc).isoformat()
    report["summary"] = {
        "hard_fail": hard_fail,
        "matrix_tested": len(tested),
        "missing_pages": sorted(set(missing)),
        "console_errors": console_err_total,
        "page_errors": page_err_total,
        "same_origin_failures": same_origin_fail_total,
        "overflow_failures": overflow_failures,
        "theme_mismatches": theme_mismatches,
        "missing_planning_notice": missing_planning,
        "missing_sources_notice": missing_sources,
        "escape_failures": escape_failures,
        "error_entries": error_entries,
        "service_worker_ok": report["checks"]["service_worker"]["ok"],
        "saved_water_ok": report["checks"]["saved_water_persistence"]["ok"],
        "offline_warning_ok": report["checks"]["offline_warning"]["ok"],
    }

    json_out.write_text(json.dumps(report, indent=2), encoding="utf-8")

    print(f"QA visual report: {json_out}")
    print(json.dumps(report["summary"], indent=2))
    return 1 if hard_fail else 0


if __name__ == "__main__":
    sys.exit(main())
