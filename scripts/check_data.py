#!/usr/bin/env python3
"""Data gate for SalishTides gathered tables in data/.

Every CSV row must have source_url (http/https) and as_of (YYYY-MM-DD).
Rows with lat/lon must sit inside a Washington bounding box.
Columns named depth_* must say MLLW in the file's datum column or header.
Derby JSON links must be https, must not use a retired URL that now 404s,
and the published site/data/derbies copies must carry the same links.
data/tide_stations.csv must cover the app's salt-water places: a station in
every marine area that has places, and none further than TIDE_MAX_NM from a place.
Exit 1 on any problem. Run: python3 scripts/check_data.py
"""
import csv
import glob
import json
import math
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# Washington State, generous box (includes the Strait and the coast).
LAT_MIN, LAT_MAX = 45.5, 49.1
LON_MIN, LON_MAX = -125.0, -116.9
DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
# The tide the app shows at a place is the nearest station of data/tide_stations.csv (app.js nearestTide and tideAt), so
# what that table holds decides whether the tide is local. Hand-picked, it had five stations: most places borrowed a tide
# 10 to 31 nm away and Hood Canal had none (2026-12-26). It is built from NOAA's own station list now (build_stations.py);
# this holds it to its coverage without the network, against every table of salt-water places the app draws a tide for.
TIDE_TABLE = os.path.join(ROOT, "data", "tide_stations.csv")
TIDE_PLACE_TABLES = ("places.csv", "shore_access.csv", "shore_piers.csv", "squid_piers.csv")
TIDE_AREAS = os.path.join(ROOT, "site", "data", "marine_areas.geojson")
TIDE_COLUMNS = ("station_id", "name", "lat", "lon", "source_url", "as_of", "station_type")
# NOAA's two: a CO-OPS station number (9447130) or a NWS tide location (TWC1131).
TIDE_ID = re.compile(r"^(?:\d{7}|TWC\d{4})$")
# A place further than this from the nearest station is shown a tide that is not its own (places.js drops the tide line
# at 15 nm). The built table's worst place is 4.1 nm from its station; the five-station table's was 30.9 nm.
TIDE_MAX_NM = 6.0
# Confirmed dead on 2026-12-25 (HTTP 404/410). A printed derby link must land
# on a live page; check_data used to accept any http(s) string.
RETIRED_DERBY_URLS = {
    "https://www.brewsterkingsalmonderby.com/registration-tickets",
    "https://everettcohoderby.com/prizes/",
    "https://ilwaco-wa.gov/black-lake-fishing-derby-registration",
    "https://forkswa.com/salmonderby",
    "https://www.gazette-tribune.com/?p=88414",
    "https://gazette-tribune.com/?p=88414",
    "https://www.gazette-tribune.com/?p=88442",
    "https://gazette-tribune.com/?p=88442",
    "https://www.gazette-tribune.com/?p=87950",
    "https://gazette-tribune.com/?p=87950",
}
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


def nm(lat0, lon0, lat1, lon1):
    """Nautical miles between two points, as the map measures (app.js nearestTide)."""
    return math.hypot((lat1 - lat0) * 60, (lon1 - lon0) * 60 * math.cos(math.radians(lat0)))


def in_ring(lon, lat, ring):
    inside = False
    j = len(ring) - 1
    for i in range(len(ring)):
        xi, yi = ring[i][0], ring[i][1]
        xj, yj = ring[j][0], ring[j][1]
        if (yi > lat) != (yj > lat) and lon < (xj - xi) * (lat - yi) / (yj - yi) + xi:
            inside = not inside
        j = i
    return inside


def check_tide_stations(data_dir=None, areas_path=TIDE_AREAS):
    """data/tide_stations.csv is well formed and covers the places: every marine area that has places holds a station,
    and no place is further than TIDE_MAX_NM from the nearest one."""
    problems = []
    data_dir = data_dir or os.path.join(ROOT, "data")
    tide_table = os.path.join(data_dir, "tide_stations.csv")
    with open(tide_table, newline="", encoding="utf-8") as fh:
        reader = csv.DictReader(fh)
        cols = reader.fieldnames or []
        for need in TIDE_COLUMNS:
            if need not in cols:
                problems.append(f"data/tide_stations.csv: missing column {need}")
        rows = list(reader)
    if problems:
        return problems
    stations, ids = [], set()
    for n, r in enumerate(rows, start=2):
        sid = (r.get("station_id") or "").strip()
        if not TIDE_ID.match(sid):
            problems.append(f"data/tide_stations.csv:{n}: station_id {sid!r} is not a NOAA station id")
        elif sid in ids:
            problems.append(f"data/tide_stations.csv:{n}: station_id {sid} is listed twice")
        ids.add(sid)
        if (r.get("station_type") or "").strip() not in ("R", "S"):
            problems.append(f"data/tide_stations.csv:{n}: station_type must be R (harmonic) or S (subordinate)")
        if not (r.get("source_url") or "").strip().endswith(f"/stations/{sid}.json"):
            problems.append(f"data/tide_stations.csv:{n}: source_url must be NOAA's own record of station {sid}")
        try:
            stations.append((float(r["lat"]), float(r["lon"]), sid))
        except (KeyError, ValueError):
            problems.append(f"data/tide_stations.csv:{n}: lat/lon not numbers")
    if problems or not stations:
        return problems or ["data/tide_stations.csv: no station"]
    place_rows = []
    for name in TIDE_PLACE_TABLES:
        path = os.path.join(data_dir, name)
        if not os.path.exists(path):
            continue
        with open(path, newline="", encoding="utf-8") as fh:
            place_rows += [(name, n, r) for n, r in enumerate(csv.DictReader(fh), start=2)]
    # Every marine area that places sit in holds at least one station of its own.
    used = {(r.get("marine_area") or "").strip() for _, _, r in place_rows} - {""}
    with open(areas_path, encoding="utf-8") as fh:
        geo = json.load(fh)
    held = set()
    for f in geo.get("features") or []:
        g = f.get("geometry") or {}
        area = str((f.get("properties") or {}).get("area") or "")
        if area not in used:
            continue
        polys = g.get("coordinates") or []
        for poly in polys if g.get("type") == "MultiPolygon" else [polys]:
            if any(in_ring(lon, lat, poly[0]) for lat, lon, _ in stations):
                held.add(area)
    for area in sorted(used - held):
        problems.append(f"data/tide_stations.csv: no tide station inside marine area {area}, which has places (run scripts/build_stations.py tide)")
    # No place borrows a distant tide.
    for name, n, r in place_rows:
        try:
            lat, lon = float(r["lat"]), float(r["lon"])
        except (KeyError, TypeError, ValueError):
            continue
        d, sid = min((nm(lat, lon, s[0], s[1]), s[2]) for s in stations)
        if d > TIDE_MAX_NM:
            problems.append(f"data/{name}:{n}: {r.get('name')!r} is {d:.1f} nm from its nearest tide station {sid}, over {TIDE_MAX_NM:g} nm (run scripts/build_stations.py tide)")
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
    for path in derby_files:
        problems += check_derbies_json(path)
    problems += check_published_derby_copies()
    for path in shore_files:
        problems += check_shore_json(path)
    for path in species_files:
        problems += check_species_json(path)
    try:
        problems += check_tide_stations()
    except OSError as exc:
        problems.append(f"data/tide_stations.csv: {exc.strerror or exc} (run scripts/build_stations.py tide)")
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
    if problems:
        print("check_data: FAIL")
        for p in problems:
            print("  -", p)
        return 1
    print(f"check_data: PASS ({len(files)} CSV files, {len(derby_files)} derby JSON files, {len(shore_files)} shore JSON files, {len(species_files)} species JSON files)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
