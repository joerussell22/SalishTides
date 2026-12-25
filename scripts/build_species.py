#!/usr/bin/env python3
"""Merge species guides (data/species/<id>.json) into site/data/species.json.

Rules (see data/species/SCHEMA.md):
  - a guide needs id, name and a non-empty sources list, or it is skipped
  - every item that cites a source number must cite one listed in sources;
    items with a missing or unknown source are dropped with a warning
  - source and rules links must be http(s)
Always exits 0 so a bad guide never blocks the deploy; it just goes missing
and the app shows "Guide coming soon" for that species.

Usage: python3 scripts/build_species.py [--src DIR] [--out FILE]
"""
import argparse
import datetime
import glob
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ORDER = ["chinook", "coho", "pink", "chum", "sockeye", "halibut", "lingcod"]
# Lists whose items must each carry a valid "source" number.
SOURCED = ["when", "depth", "where", "methods", "gear", "tide_current", "id_tips", "pro_tips"]
TEXT_FIELDS = ["also_called", "one_line"]
DEPTH_UNITS = {"ft_mllw_noaa", "ft_sounder_wdfw", "ft_sounder_guide"}
NOAA_SRC_RE = re.compile(r"\b(?:NOAA|ENC|BlueTopo|CoNED)\b|charttools\.noaa\.gov|coast\.noaa\.gov|nauticalcharts\.noaa\.gov", re.I)


def is_wdfw_source(src_obj):
    if not isinstance(src_obj, dict):
        return False
    url = str(src_obj.get("url") or "").lower()
    title = str(src_obj.get("title") or "").lower()
    return "wdfw.wa.gov" in url or "wdfw.medium.com" in url or "wdfw" in title


def is_noaa_depth_source(src_obj):
    if not isinstance(src_obj, dict):
        return False
    blob = f"{src_obj.get('title') or ''} {src_obj.get('url') or ''}"
    return bool(NOAA_SRC_RE.search(blob))


def warn(msg):
    print("build_species: WARN " + msg, file=sys.stderr)


def is_url(u):
    return isinstance(u, str) and (u.startswith("https://") or u.startswith("http://"))


def num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def clean_item(key, item, nums, where, sources_by_n=None):
    if not isinstance(item, dict):
        warn(f"{where}: {key} item is not an object, dropped")
        return None
    src = item.get("source")
    if isinstance(src, list):
        if not src or any(s not in nums for s in src):
            warn(f"{where}: {key} item cites unknown source {src}, dropped")
            return None
        src_ids = src
    elif src not in nums:
        warn(f"{where}: {key} item cites unknown source {src!r}, dropped")
        return None
    else:
        src_ids = [src]
    if key == "depth":
        # null is allowed (a source gave text but no number); the chart skips it
        # or draws an open-ended band. Negative, non-numeric or inverted is dropped.
        lo, hi = item.get("min_ft"), item.get("max_ft")
        bad = any(v is not None and not (num(v) and v >= 0) for v in (lo, hi))
        if bad or (num(lo) and num(hi) and lo > hi):
            warn(f"{where}: depth item {item.get('label')!r} has bad min_ft/max_ft, dropped")
            return None
        if num(lo) or num(hi):
            du = item.get("depth_unit")
            if du not in DEPTH_UNITS:
                warn(f"{where}: depth item {item.get('label')!r} missing valid depth_unit, dropped")
                return None
            cited = [(sources_by_n or {}).get(n) for n in src_ids]
            wdfw = any(is_wdfw_source(s) for s in cited)
            noaa = any(is_noaa_depth_source(s) for s in cited)
            if du == "ft_mllw_noaa" and (wdfw or not noaa):
                warn(f"{where}: depth item {item.get('label')!r} cannot use ft_mllw_noaa without NOAA ENC/BlueTopo/CoNED source (never WDFW), dropped")
                return None
            if wdfw and du != "ft_sounder_wdfw":
                warn(f"{where}: WDFW-sourced depth item {item.get('label')!r} must use depth_unit ft_sounder_wdfw, dropped")
                return None
    if key == "methods":
        ts = item.get("troll_speed_kt")
        if ts is not None and not (isinstance(ts, list) and len(ts) == 2 and all(num(x) for x in ts)):
            warn(f"{where}: methods item {item.get('name')!r} troll_speed_kt ignored (want [min, max])")
            item = dict(item, troll_speed_kt=None)
    return item


def clean_guide(g, path):
    where = os.path.basename(path)
    if not isinstance(g, dict):
        warn(f"{where}: not a JSON object, skipped")
        return None
    for f in ("id", "name", "sources"):
        if not g.get(f):
            warn(f"{where}: missing required field {f!r}, skipped")
            return None
    if not isinstance(g["sources"], list):
        warn(f"{where}: sources must be a list, skipped")
        return None
    sources = []
    for s in g["sources"]:
        if isinstance(s, dict) and num(s.get("n")) and is_url(s.get("url")):
            sources.append(s)
        else:
            warn(f"{where}: bad source entry {s!r}, dropped")
    if not sources:
        warn(f"{where}: no usable sources, skipped")
        return None
    nums = {s["n"] for s in sources}
    sources_by_n = {s["n"]: s for s in sources}
    out = {"id": str(g["id"]), "name": str(g["name"]), "sources": sources}
    for f in TEXT_FIELDS:
        if f in g:
            out[f] = g[f]
    for key in SOURCED:
        items = g.get(key) or []
        if not isinstance(items, list):
            warn(f"{where}: {key} is not a list, ignored")
            continue
        out[key] = [c for c in (clean_item(key, it, nums, where, sources_by_n) for it in items) if c is not None]
    links = []
    for l in g.get("rules_links") or []:
        if isinstance(l, dict) and is_url(l.get("url")):
            links.append({"label": str(l.get("label") or l["url"]), "url": l["url"]})
        else:
            warn(f"{where}: bad rules link {l!r}, dropped")
    out["rules_links"] = links
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", default=os.path.join(ROOT, "data", "species"))
    ap.add_argument("--out", default=os.path.join(ROOT, "site", "data", "species.json"))
    a = ap.parse_args()
    species = {}
    for path in sorted(glob.glob(os.path.join(a.src, "*.json"))):
        try:
            with open(path, encoding="utf-8") as fh:
                g = json.load(fh)
        except (OSError, ValueError) as e:
            warn(f"{os.path.basename(path)}: unreadable ({e}), skipped")
            continue
        c = clean_guide(g, path)
        if c is None:
            continue
        if c["id"] in species:
            warn(f"{os.path.basename(path)}: duplicate id {c['id']!r}, skipped")
            continue
        if c["id"] not in ORDER:
            warn(f"{os.path.basename(path)}: id {c['id']!r} is not a known tab; kept but not shown")
        species[c["id"]] = c
    doc = {
        "generated_utc": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "order": ORDER,
        "species": species,
    }
    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    tmp = a.out + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(doc, fh, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, a.out)
    missing = [s for s in ORDER if s not in species]
    print(f"build_species: wrote {len(species)} guide(s) to {a.out}"
          + (f"; coming soon: {', '.join(missing)}" if missing else ""))
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as e:  # never block the deploy
        warn(f"unexpected error: {e}")
        sys.exit(0)
