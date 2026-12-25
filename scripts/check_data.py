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
            if "datum" in cols and depth_cols and (row.get("datum") or "").strip().upper() != "MLLW":
                problems.append(f"{rel}:{n}: depths must be MLLW")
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


def check_hotspots_json(path):
    problems = []
    rel = os.path.relpath(path, ROOT)
    with open(path, encoding="utf-8") as fh:
        d = json.load(fh)
    srcs = [s for s in (d.get("sources") or []) if isinstance(s, dict) and isinstance(s.get("n"), int) and str(s.get("url") or "").startswith("https://")]
    if not srcs:
        return [f"{rel}: missing sources with https URLs"]
    nums = {s["n"] for s in srcs}
    for s in [d] + (d.get("sub_holes") or []):
        sid = s.get("spot_id") or "<unknown>"
        pb = s.get("prime_depth_band_ft_mllw")
        if pb is not None:
            ok_pb = isinstance(pb, list) and len(pb) == 2 and all(isinstance(x, (int, float)) and not isinstance(x, bool) and x >= 0 for x in pb) and pb[0] <= pb[1]
            if not ok_pb:
                problems.append(f"{rel}:{sid}: invalid prime_depth_band_ft_mllw={pb!r}")
            if not str(s.get("depth_source") or "").strip():
                problems.append(f"{rel}:{sid}: prime_depth_band_ft_mllw missing depth_source")
        if str(s.get("fish_depth_note") or "").strip():
            fsrc = [n for n in (s.get("fish_depth_src") or []) if n in nums]
            if not fsrc:
                problems.append(f"{rel}:{sid}: fish_depth_note missing valid fish_depth_src")
        if str(s.get("summary") or "").strip():
            ssrc = [n for n in (s.get("summary_src") or []) if n in nums]
            if not ssrc:
                problems.append(f"{rel}:{sid}: summary missing valid summary_src")
        rn = s.get("rules_note")
        if rn is not None:
            if not isinstance(rn, dict) or not [n for n in (rn.get("src") or []) if n in nums]:
                problems.append(f"{rel}:{sid}: rules_note missing valid src")
    return problems


def main():
    files = sorted(glob.glob(os.path.join(ROOT, "data", "*.csv")))
    derby_files = sorted(glob.glob(os.path.join(ROOT, "data", "derbies", "*.json")))
    shore_files = sorted(
        glob.glob(os.path.join(ROOT, "data", "shore", "*.json"))
        + glob.glob(os.path.join(ROOT, "data", "shore", "*", "*.json"))
    )
    hotspot_files = sorted(glob.glob(os.path.join(ROOT, "data", "hotspots", "*.json")))
    problems = []
    for path in files:
        problems += check_csv(path)
    for path in derby_files:
        problems += check_derbies_json(path)
    for path in shore_files:
        problems += check_shore_json(path)
    for path in hotspot_files:
        problems += check_hotspots_json(path)
    if problems:
        print("check_data: FAIL")
        for p in problems:
            print("  -", p)
        return 1
    print(f"check_data: PASS ({len(files)} CSV files, {len(derby_files)} derby JSON files, {len(shore_files)} shore JSON files, {len(hotspot_files)} hotspot JSON files)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
