#!/usr/bin/env python3
"""Dead-link gate for every outbound link SalishTides publishes.

data/retired_urls.json is the one registry of links that no longer land on the
page they were cited for (404/410, or a redirect to an unrelated page such as a
site's home page). This used to be a derby-only set inside check_data.py, so a
dead or redirected link in waters, rigs, launches, units, border or species
data was never caught.

Offline (CI, via check_data.py):
  - a URL under "retired" may not appear in any published file (site/**) or
    data master (data/**), in any JSON/GeoJSON/CSV/HTML/JS file;
  - a URL under "dead_unreplaced" may only appear in the files it lists (it is
    printed every run with its tracking issue until a live source replaces it);
  - every registry entry needs url, checked (YYYY-MM-DD) and why; a retired
    replacement must itself be https and not retired.

Online (by hand, needs network): python3 scripts/check_links.py --online [URL ...]
  fetches each URL (default: every URL found in site/) and reports 4xx/5xx and
  redirects that land on a site root when the cited path was deeper.

Run: python3 scripts/check_links.py
"""
import json
import os
import re
import sys
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REGISTRY = os.path.join("data", "retired_urls.json")
SCAN_DIRS = ("site", "data")
SCAN_EXT = (".json", ".geojson", ".csv", ".html", ".js")
SKIP_DIRS = {"vendor", "tiles", "fonts", "emblems", "node_modules", "__pycache__"}
URL_RE = re.compile(r"https?://[^\s\"'<>`\\]+")
DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def load_registry(root=ROOT):
    with open(os.path.join(root, REGISTRY), encoding="utf-8") as fh:
        return json.load(fh)


def retired_set(root=ROOT):
    return {e["url"] for e in load_registry(root).get("retired", [])}


def _clean(u):
    return u.rstrip(".,;)]}")


def iter_files(root=ROOT):
    reg = os.path.normpath(REGISTRY)
    for top in SCAN_DIRS:
        for base, dirs, files in os.walk(os.path.join(root, top)):
            dirs[:] = [d for d in dirs if d not in SKIP_DIRS]
            for name in files:
                if not name.endswith(SCAN_EXT):
                    continue
                path = os.path.join(base, name)
                rel = os.path.relpath(path, root)
                if os.path.normpath(rel) == reg:
                    continue
                yield rel, path


def url_index(root=ROOT):
    """{url: set(relative files)} for every http(s) URL in scanned files."""
    idx = {}
    for rel, path in iter_files(root):
        with open(path, encoding="utf-8", errors="replace") as fh:
            text = fh.read()
        for m in URL_RE.finditer(text):
            idx.setdefault(_clean(m.group(0)), set()).add(rel.replace(os.sep, "/"))
    return idx


def check(root=ROOT):
    """Return (problems, notes)."""
    problems, notes = [], []
    reg = load_registry(root)
    retired = reg.get("retired", [])
    dead = reg.get("dead_unreplaced", [])
    seen = set()
    for kind, rows in (("retired", retired), ("dead_unreplaced", dead)):
        for i, e in enumerate(rows):
            u = e.get("url") if isinstance(e, dict) else None
            if not isinstance(u, str) or not u.startswith(("http://", "https://")):
                problems.append(f"{REGISTRY}: {kind}[{i}] needs a url")
                continue
            if u in seen:
                problems.append(f"{REGISTRY}: {u} is listed twice")
            seen.add(u)
            if not DATE.match(str(e.get("checked") or "")):
                problems.append(f"{REGISTRY}: {u} needs checked YYYY-MM-DD")
            if not str(e.get("why") or "").strip():
                problems.append(f"{REGISTRY}: {u} needs why (status seen)")
            if kind == "dead_unreplaced" and not str(e.get("tracked_in") or "").strip():
                problems.append(f"{REGISTRY}: {u} has no replacement, so it needs tracked_in (an issue)")
    retired_urls = {e["url"] for e in retired if isinstance(e, dict) and isinstance(e.get("url"), str)}
    for e in retired:
        rep = e.get("replacement") if isinstance(e, dict) else None
        if rep is not None and (not str(rep).startswith("https://") or rep in retired_urls):
            problems.append(f"{REGISTRY}: replacement for {e.get('url')} must be a live https link")
    idx = url_index(root)
    for u in sorted(retired_urls):
        for f in sorted(idx.get(u, ())):
            problems.append(f"{f}: retired link {u} (dead or redirected; see {REGISTRY})")
    for e in dead:
        u = e.get("url")
        allowed = set(e.get("files") or [])
        found = idx.get(u, set())
        for f in sorted(found - allowed):
            problems.append(f"{f}: known-dead link {u} spread to a new file (tracked in {e.get('tracked_in')})")
        if found:
            notes.append(f"known dead, no replacement yet ({e.get('tracked_in')}): {u} in {len(found)} file(s)")
    return problems, notes


def online(urls):
    bad = 0
    for u in urls:
        req = urllib.request.Request(u, headers={"User-Agent": "Mozilla/5.0 (link check)"})
        try:
            with urllib.request.urlopen(req, timeout=20) as r:
                final, code = r.geturl(), r.status
        except urllib.error.HTTPError as e:
            final, code = u, e.code
        except Exception as e:  # network, TLS, DNS
            print(f"ERR  {u}  {e.__class__.__name__}: {e}")
            bad += 1
            continue
        a, b = urllib.parse.urlparse(u), urllib.parse.urlparse(final)
        to_root = b.path.strip("/") in ("", "index.html", "index-eng.html", "en", "home") and a.path.strip("/") not in ("",)
        off_host = a.netloc.replace("www.", "") != b.netloc.replace("www.", "")
        if code >= 400 or (final != u and (to_root or off_host)):
            print(f"{code}  {u}  ->  {final}")
            bad += 1
    return 1 if bad else 0


def main(argv):
    if argv and argv[0] == "--online":
        urls = argv[1:] or sorted(u for u in url_index() if "${" not in u and "{" not in u)
        return online(urls)
    problems, notes = check()
    for n in notes:
        print("  note:", n)
    if problems:
        print("check_links: FAIL")
        for p in problems:
            print("  -", p)
        return 1
    print(f"check_links: PASS ({len(retired_set())} retired links absent from site/ and data/)")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
