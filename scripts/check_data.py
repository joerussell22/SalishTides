#!/usr/bin/env python3
"""Data gate for SalishTides gathered tables in data/.

Every CSV row must have source_url (http/https) and as_of (YYYY-MM-DD).
Rows with lat/lon must sit inside a Washington bounding box.
Columns named depth_* must say MLLW in the file's datum column or header.
data/live_stations.csv (the wind stations) carries NDBC's id in capitals and NDBC's own page for that station.
Derby JSON links must be https, must not use a retired URL that now 404s,
and the published site/data/derbies copies must carry the same links.
No file in site/ or data/ may carry a link listed in data/retired_urls.json
(check_links.py).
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
# Dead or redirected links live in one registry, data/retired_urls.json, checked
# across every published file by check_links.py. Derby rows keep their own
# per-row message so the derby gate reads the same set.
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import check_links  # noqa: E402

RETIRED_DERBY_URLS = check_links.retired_set(ROOT)
DERBY_URL_FIELDS = (
    "source_url",
    "prize_source_url",
    "ticket_registration_url",
    "official_website",
)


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


# data/live_stations.csv: the wind stations the page picks from. build_live_stations.py writes it from NDBC's own list,
# which writes an id in capitals (the name its real-time files are stored under) and its page in lower case.
LIVE_STATION_ID = re.compile(r"^[A-Z0-9]{5}$")
STATION_PAGE = "https://www.ndbc.noaa.gov/station_page.php?station="


def check_live_stations(path):
    problems = []
    rel = os.path.relpath(path, ROOT)
    seen = set()
    with open(path, newline="", encoding="utf-8") as fh:
        for n, row in enumerate(csv.DictReader(fh), start=2):
            sid, where = (row.get("station_id") or "").strip(), f"{rel}:{n}"
            if not LIVE_STATION_ID.match(sid):
                problems.append(f"{where}: station_id must be the five capitals or digits NDBC writes ({sid!r})")
            elif sid in seen:
                problems.append(f"{where}: {sid} is listed twice")
            seen.add(sid)
            if (row.get("source") or "").strip() != "ndbc":
                problems.append(f"{where}: source must be ndbc; fetch_live_obs.py reads NDBC stations only")
            if not (row.get("name") or "").strip():
                problems.append(f"{where}: name missing")
            if (row.get("source_url") or "").strip() != STATION_PAGE + sid.lower():
                problems.append(f"{where}: source_url must be NDBC's page for {sid}: {STATION_PAGE}{sid.lower()}")
    return problems


def _derby_urls(row):
    urls = []
    srcs = row.get("sources")
    if isinstance(srcs, list):
        urls.extend(srcs)
    for field in DERBY_URL_FIELDS:
        val = row.get(field)
        if isinstance(val, str) and val.strip():
            urls.append(val.strip())
    return urls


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
        if not srcs or not all(str(u).startswith("https://") for u in srcs):
            problems.append(f"{rel}[{i}]: sources must be https:// links")
        for url in _derby_urls(r):
            if url.startswith("http://"):
                problems.append(f"{rel}[{i}]: {url} must be https:// (http links are not published)")
            if url in RETIRED_DERBY_URLS:
                problems.append(f"{rel}[{i}]: retired derby URL {url} (live page is gone)")
            if url.startswith("http") and not url.startswith("https://"):
                problems.append(f"{rel}[{i}]: {url} is not an https link")
    return problems


def check_published_derby_copies():
    """site/data/derbies is what the derbies page reads; it must not drift back to dead links."""
    problems = []
    src_dir = os.path.join(ROOT, "data", "derbies")
    pub_dir = os.path.join(ROOT, "site", "data", "derbies")
    for name in ("derbies.json", "winners.json", "records.json", "wdfw_contests.json"):
        pub = os.path.join(pub_dir, name)
        if not os.path.exists(pub):
            problems.append(f"site/data/derbies/{name}: missing published copy")
            continue
        problems += check_derbies_json(pub)
        src = os.path.join(src_dir, name)
        if os.path.exists(src):
            src_urls = set()
            pub_urls = set()
            for blob, bucket in ((json.load(open(src, encoding="utf-8")), src_urls),
                                 (json.load(open(pub, encoding="utf-8")), pub_urls)):
                rows = blob if isinstance(blob, list) else [r for v in blob.values() if isinstance(v, list) for r in v] if isinstance(blob, dict) else []
                for r in rows:
                    if isinstance(r, dict):
                        bucket.update(u for u in _derby_urls(r) if str(u).startswith("http"))
            missing = sorted(src_urls - pub_urls)
            extra_dead = sorted(u for u in (pub_urls - src_urls) if u in RETIRED_DERBY_URLS)
            if missing:
                problems.append(f"site/data/derbies/{name}: missing source URL(s) from data/derbies/{name}: {missing[0]}")
            if extra_dead:
                problems.append(f"site/data/derbies/{name}: published copy still has retired URL {extra_dead[0]}")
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


def check_species_json(path):
    problems = []
    rel = os.path.relpath(path, ROOT)
    with open(path, encoding="utf-8") as fh:
        g = json.load(fh)
    if not isinstance(g, dict) or not g.get("id") or not g.get("name"):
        return [f"{rel}: missing required id or name"]
    sources = g.get("sources")
    if not isinstance(sources, list) or not sources:
        return [f"{rel}: missing or empty sources list"]
    nums = set()
    for i, s in enumerate(sources):
        if not isinstance(s, dict) or not isinstance(s.get("n"), int) or isinstance(s.get("n"), bool):
            problems.append(f"{rel}: sources[{i}] missing integer n")
            continue
        if not str(s.get("url") or "").startswith(("http://", "https://")):
            problems.append(f"{rel}: source {s['n']} url missing or not a link")
        if not str(s.get("title") or "").strip():
            problems.append(f"{rel}: source {s['n']} missing title")
        nums.add(s["n"])
    for sec in ("when", "depth", "where", "methods", "gear", "tide_current", "id_tips", "pro_tips"):
        items = g.get(sec) or []
        if not isinstance(items, list):
            problems.append(f"{rel}: {sec} must be a list")
            continue
        for i, it in enumerate(items):
            if not isinstance(it, dict):
                problems.append(f"{rel}: {sec}[{i}] must be an object")
                continue
            src = it.get("source")
            src_list = src if isinstance(src, list) else [src]
            if not src_list or any(s not in nums for s in src_list):
                problems.append(f"{rel}: {sec}[{i}] cites missing or unknown source {src!r}")
            if sec == "depth":
                lo, hi = it.get("min_ft"), it.get("max_ft")
                for label, v in (("min_ft", lo), ("max_ft", hi)):
                    if v is not None and (isinstance(v, bool) or not isinstance(v, (int, float)) or v < 0):
                        problems.append(f"{rel}: depth[{i}] bad {label}={v!r}")
                if isinstance(lo, (int, float)) and not isinstance(lo, bool) and isinstance(hi, (int, float)) and not isinstance(hi, bool) and lo > hi:
                    problems.append(f"{rel}: depth[{i}] inverted min_ft={lo} > max_ft={hi}")
            if sec == "methods" and it.get("troll_speed_kt") is not None:
                ts = it["troll_speed_kt"]
                if not (isinstance(ts, list) and len(ts) == 2 and all(isinstance(x, (int, float)) and not isinstance(x, bool) for x in ts) and 0 <= ts[0] <= ts[1] <= 10):
                    problems.append(f"{rel}: methods[{i}] bad troll_speed_kt={ts!r}")
    for i, rl in enumerate(g.get("rules_links") or []):
        if not isinstance(rl, dict) or not str(rl.get("url") or "").startswith(("http://", "https://")):
            problems.append(f"{rel}: rules_links[{i}] url missing or not a link")
    return problems


def main():
    files = sorted(glob.glob(os.path.join(ROOT, "data", "*.csv")))
    derby_files = sorted(glob.glob(os.path.join(ROOT, "data", "derbies", "*.json")))
    shore_files = sorted(
        glob.glob(os.path.join(ROOT, "data", "shore", "*.json"))
        + glob.glob(os.path.join(ROOT, "data", "shore", "*", "*.json"))
    )
    species_files = sorted(glob.glob(os.path.join(ROOT, "data", "species", "*.json")))
    problems = []
    for path in files:
        problems += check_csv(path)
    live = os.path.join(ROOT, "data", "live_stations.csv")
    if os.path.isfile(live):
        problems += check_live_stations(live)
    for path in derby_files:
        problems += check_derbies_json(path)
    problems += check_published_derby_copies()
    for path in shore_files:
        problems += check_shore_json(path)
    for path in species_files:
        problems += check_species_json(path)
    built_sp = os.path.join(ROOT, "site", "data", "species.json")
    if species_files and os.path.isfile(built_sp):
        built_doc = json.load(open(built_sp, encoding="utf-8")).get("species") or {}
        for path in species_files:
            src_doc = json.load(open(path, encoding="utf-8"))
            sid = src_doc.get("id")
            if sid not in built_doc:
                problems.append(f"site/data/species.json: missing built guide for {sid!r}")
            elif (built_doc[sid].get("id_tips") != src_doc.get("id_tips")) or (built_doc[sid].get("depth") != src_doc.get("depth")):
                problems.append(f"site/data/species.json: {sid!r} out of sync with data/species/{sid}.json (run build_species.py)")
    link_problems, link_notes = check_links.check(ROOT)
    for n in link_notes:
        print("  note:", n)
    problems += link_problems
    if problems:
        print("check_data: FAIL")
        for p in problems:
            print("  -", p)
        return 1
    print(f"check_data: PASS ({len(files)} CSV files, {len(derby_files)} derby JSON files, {len(shore_files)} shore JSON files, {len(species_files)} species JSON files)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
