#!/usr/bin/env python3
"""Data gate for SalishTides gathered tables in data/.

Every CSV row must have source_url (http/https) and as_of (YYYY-MM-DD).
Rows with lat/lon must sit inside a Washington bounding box.
Columns named depth_* must say MLLW in the file's datum column or header.
Exit 1 on any problem. Run: python3 scripts/check_data.py
"""
import csv
import glob
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# Washington State, generous box (includes the Strait and the coast).
LAT_MIN, LAT_MAX = 45.5, 49.1
LON_MIN, LON_MAX = -125.0, -116.9
DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
DEPTH_UNITS = {"ft_mllw_noaa", "ft_sounder_wdfw", "ft_sounder_guide"}
NOAA_DEPTH_RE = re.compile(r"\b(?:NOAA\s+ENC|BlueTopo|CoNED|Coast\s+Pilot)\b|charttools\.noaa\.gov|coast\.noaa\.gov|nauticalcharts\.noaa\.gov", re.I)
WDFW_BAND_RE = re.compile(r"\bband\s+from\s+wdfw\b", re.I)
NON_NOAA_BAND_RE = re.compile(r"^\s*(?:Band\s+from\s+(?:WDFW|the\s+guide|a\s+|the\s+cited)|Band\s+cent(?:re|er)d\s+on|Guide:)", re.I)
MLLW_RE = re.compile(r"\bMLLW\b", re.I)


def is_wdfw_url_or_title(url="", title=""):
    u = str(url or "").lower()
    t = str(title or "").lower()
    return "wdfw.wa.gov" in u or "wdfw.medium.com" in u or "wdfw" in t


def check_csv(path):
    problems = []
    rel = os.path.relpath(path, ROOT)
    with open(path, newline="", encoding="utf-8") as fh:
        reader = csv.DictReader(fh)
        cols = reader.fieldnames or []
        for need in ("source_url", "as_of"):
            if need not in cols:
                problems.append(f"{rel}: missing column {need}")
        depth_cols = [c for c in cols if c.startswith("depth")]
        has_datum = "datum" in cols or any("mllw" in c.lower() for c in depth_cols)
        if depth_cols and not has_datum:
            problems.append(f"{rel}: depth columns need a datum column or _mllw in the name")
        for n, row in enumerate(reader, start=2):
            src = (row.get("source_url") or "").strip()
            if not src.startswith(("http://", "https://")):
                problems.append(f"{rel}:{n}: source_url missing or not a link")
            if not DATE.match((row.get("as_of") or "").strip()):
                problems.append(f"{rel}:{n}: as_of must be YYYY-MM-DD")
            lat, lon = row.get("lat"), row.get("lon")
            if lat and lon:
                try:
                    la, lo = float(lat), float(lon)
                    if not (LAT_MIN <= la <= LAT_MAX and LON_MIN <= lo <= LON_MAX):
                        problems.append(f"{rel}:{n}: {la},{lo} is outside Washington")
                except ValueError:
                    problems.append(f"{rel}:{n}: lat/lon not numbers")
            if "datum" in cols and depth_cols:
                datum_val = (row.get("datum") or "").strip()
                if is_wdfw_url_or_title(src) and MLLW_RE.search(datum_val):
                    problems.append(f"{rel}:{n}: WDFW-sourced depth must never be labelled MLLW")
                elif not is_wdfw_url_or_title(src) and datum_val.upper() != "MLLW":
                    problems.append(f"{rel}:{n}: non-WDFW depth datum must be MLLW")
    return problems


def check_derbies_json(path):
    problems = []
    rel = os.path.relpath(path, ROOT)
    data = json.load(open(path, encoding="utf-8"))
    rows = data if isinstance(data, list) else [r for v in data.values() if isinstance(v, list) for r in v] if isinstance(data, dict) else []
    if not rows:
        return [f"{rel}: expected non-empty JSON records"]
    for i, r in enumerate(rows):
        if not DATE.match(str(r.get("date_checked") or "")):
            problems.append(f"{rel}[{i}]: date_checked must be YYYY-MM-DD")
        srcs = r.get("sources") or ([r["source_url"]] if r.get("source_url") else [])
        if not srcs or not all(str(u).startswith(("http://", "https://")) for u in srcs):
            problems.append(f"{rel}[{i}]: sources must be http/https links")
    return problems


def check_shore_json(path):
    problems = []
    rel = os.path.relpath(path, ROOT)
    with open(path, encoding="utf-8") as fh:
        data = json.load(fh)
    if not str(data.get("source_url") or "").startswith(("http://", "https://")):
        problems.append(f"{rel}: source_url missing or not a link")
    if not DATE.match(str(data.get("fetched_at") or "")):
        problems.append(f"{rel}: fetched_at must be YYYY-MM-DD")
    feats = data.get("features")
    if not isinstance(feats, list) or not feats or data.get("count") != len(feats):
        problems.append(f"{rel}: count must match non-empty features list")
    return problems


def check_hotspot_obj(obj, where):
    problems = []
    if "prime_depth_band_ft_mllw" in obj:
        problems.append(f"{where}: legacy prime_depth_band_ft_mllw is forbidden; use prime_depth_band + depth_unit")
    band = obj.get("prime_depth_band")
    du = obj.get("depth_unit")
    ds = str(obj.get("depth_source") or "")
    if band is not None:
        if du not in DEPTH_UNITS:
            problems.append(f"{where}: prime_depth_band needs depth_unit in {sorted(DEPTH_UNITS)} (got {du!r})")
        if WDFW_BAND_RE.search(ds) and du != "ft_sounder_wdfw":
            problems.append(f"{where}: WDFW-sourced depth band must use depth_unit ft_sounder_wdfw (got {du!r}), never MLLW")
        if du == "ft_mllw_noaa":
            if WDFW_BAND_RE.search(ds) or NON_NOAA_BAND_RE.search(ds) or not NOAA_DEPTH_RE.search(ds):
                problems.append(f"{where}: depth_unit ft_mllw_noaa is reserved for NOAA ENC/BlueTopo/CoNED chart depths only")
    elif du is not None:
        problems.append(f"{where}: depth_unit {du!r} set without prime_depth_band")
    return problems


def check_hotspot_json(path):
    rel = os.path.relpath(path, ROOT)
    data = json.load(open(path, encoding="utf-8"))
    problems = check_hotspot_obj(data, f"{rel}:{data.get('spot_id', '?')}")
    for sh in data.get("sub_holes") or []:
        problems += check_hotspot_obj(sh, f"{rel}:{sh.get('spot_id', '?')}")
    return problems


def check_species_doc(doc, rel):
    problems = []
    srcs = {s["n"]: s for s in (doc.get("sources") or []) if isinstance(s, dict) and "n" in s}
    for i, item in enumerate(doc.get("depth") or []):
        if not isinstance(item, dict):
            continue
        has_num = any(isinstance(item.get(k), (int, float)) and not isinstance(item.get(k), bool) for k in ("min_ft", "max_ft"))
        if not has_num:
            continue
        du = item.get("depth_unit")
        where = f"{rel}:depth[{i}] ({item.get('label', '?')})"
        if du not in DEPTH_UNITS:
            problems.append(f"{where}: numeric depth band needs depth_unit in {sorted(DEPTH_UNITS)} (got {du!r})")
        s = item.get("source")
        s_ids = s if isinstance(s, list) else [s]
        cited = [srcs.get(n, {}) for n in s_ids]
        wdfw = any(is_wdfw_url_or_title(c.get("url"), c.get("title")) for c in cited)
        noaa = any(NOAA_DEPTH_RE.search(f"{c.get('title') or ''} {c.get('url') or ''}") for c in cited)
        if wdfw:
            if du != "ft_sounder_wdfw":
                problems.append(f"{where}: WDFW-sourced depth must use depth_unit ft_sounder_wdfw (got {du!r}), never MLLW")
            if MLLW_RE.search(f"{item.get('label') or ''} {item.get('text') or ''}"):
                problems.append(f"{where}: WDFW-sourced depth text/label must never mention MLLW")
        if du == "ft_mllw_noaa" and (wdfw or not noaa):
            problems.append(f"{where}: depth_unit ft_mllw_noaa requires a NOAA ENC/BlueTopo/CoNED source (never WDFW)")
    return problems


def check_built_depth_units():
    problems = []
    hs_built = os.path.join(ROOT, "site", "data", "hotspots.json")
    if os.path.exists(hs_built):
        rel = os.path.relpath(hs_built, ROOT)
        doc = json.load(open(hs_built, encoding="utf-8"))
        for sp in doc.get("spots") or []:
            problems += check_hotspot_obj(sp, f"{rel}:{sp.get('spot_id', '?')}")
            for sh in sp.get("sub_holes") or []:
                problems += check_hotspot_obj(sh, f"{rel}:{sh.get('spot_id', '?')}")
    sp_built = os.path.join(ROOT, "site", "data", "species.json")
    if os.path.exists(sp_built):
        rel = os.path.relpath(sp_built, ROOT)
        doc = json.load(open(sp_built, encoding="utf-8"))
        for sid, g in (doc.get("species") or {}).items():
            problems += check_species_doc(g, f"{rel}:{sid}")
    return problems


def main():
    files = sorted(glob.glob(os.path.join(ROOT, "data", "*.csv")))
    derby_files = sorted(glob.glob(os.path.join(ROOT, "data", "derbies", "*.json")))
    shore_files = sorted(
        glob.glob(os.path.join(ROOT, "data", "shore", "*.json"))
        + glob.glob(os.path.join(ROOT, "data", "shore", "*", "*.json"))
    )
    hotspot_files = sorted(glob.glob(os.path.join(ROOT, "data", "hotspots", "*.json")))
    species_files = sorted(glob.glob(os.path.join(ROOT, "data", "species", "*.json")))
    problems = []
    for path in files:
        problems += check_csv(path)
    for path in derby_files:
        problems += check_derbies_json(path)
    for path in shore_files:
        problems += check_shore_json(path)
    for path in hotspot_files:
        problems += check_hotspot_json(path)
    for path in species_files:
        problems += check_species_doc(json.load(open(path, encoding="utf-8")), os.path.relpath(path, ROOT))
    problems += check_built_depth_units()
    if problems:
        print("check_data: FAIL")
        for p in problems:
            print("  -", p)
        return 1
    print(f"check_data: PASS ({len(files)} CSV files, {len(derby_files)} derby JSON files, {len(shore_files)} shore JSON files, {len(hotspot_files)} hotspot JSON files, {len(species_files)} species JSON files)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
