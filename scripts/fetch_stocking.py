#!/usr/bin/env python3
"""Fetch the last 120 days of WDFW fish plants (stockings) statewide and
write site/data/stocking.json.

Plants come from the "WDFW-Fish Plants" dataset on data.wa.gov (Socrata
SODA, keyless, refreshed nightly). That dataset has no coordinates, so lake
positions are matched by name + county to WDFW's own FishWA lake points
(Lowland Lakes and High Lakes layers) and to data/waters/*.json entries that
carry lat/lon. A water that doesn't match exactly once gets no coordinates
(list only) — positions are never guessed.

Fail-closed: if the plants feed can't be read, the file says "unavailable"
with the error and lists no plants. Standard library only.
"""
import collections
import datetime as dt
import glob
import json
import os
import re
import sys
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "site", "data", "stocking.json")
WATERS = os.path.join(ROOT, "data", "waters")
UA = "SalishTides/0.1 (github.com/joerussell22/SalishTides)"
DAYS = 120
CATCHABLE_MAX_FPLB = 3.5

SODA = "https://data.wa.gov/resource/6fex-3r7d.json"
DATASET_PAGE = "https://data.wa.gov/d/6fex-3r7d"
WDFW_PAGE = "https://wdfw.wa.gov/fishing/reports/stocking/trout-plants"
LICENSE = ("Washington State open data published by WDFW on data.wa.gov (no license set on the "
           "dataset; data.wa.gov terms of use apply). Planting data is preliminary and may change.")
LAKES = "https://geodataservices.wdfw.wa.gov/arcgis/rest/services/ApplicationServices/FishWA_2014_AllLakes_PROD/MapServer"
HL = "GeoWeb.dbo.Fish_MapsHighLakes_V."

ABBR = {"LK": "LAKE", "LKS": "LAKES", "PD": "POND", "PDS": "PONDS", "CR": "CREEK", "R": "RIVER",
        "RES": "RESERVOIR", "MT": "MOUNT", "N": "NORTH", "S": "SOUTH", "E": "EAST", "W": "WEST",
        "NF": "NORTH FORK", "SF": "SOUTH FORK", "MF": "MIDDLE FORK", "EF": "EAST FORK", "WF": "WEST FORK",
        "ST": "SAINT", "FT": "FORT", "LT": "LITTLE", "LTL": "LITTLE", "UPR": "UPPER", "LWR": "LOWER",
        "PRK": "PARK", "CO": "COUNTY", "SPR": "SPRINGS", "ADLT": "ADULT", "HTCH": "HATCHERY"}


def get_json(url, timeout=60):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def num(v, kind=float):
    try:
        return kind(float(v)) if v not in (None, "") else None
    except ValueError:
        return None


def classify_plant(fish_per_lb, lifestage=""):
    """SALISH-STOCK-TYPE-01: separate catchable (<= 3.5 fish/lb) from fry/fingerlings."""
    if fish_per_lb is not None and fish_per_lb > 0:
        return "catchable" if fish_per_lb <= CATCHABLE_MAX_FPLB else "fry"
    ls = (lifestage or "").strip()
    if re.search(r"\b(fry|fingerling|smolt|sub-?catchable|juvenile|egg|alevin)\b", ls, re.I):
        return "fry"
    if re.search(r"\b(catchable|adult|jumbo|brood|legal)\b", ls, re.I):
        return "catchable"
    return "unknown"


def clean_name(raw):
    """'SPENCER LK (MASO)' -> 'Spencer Lake'; 'COWLITZ R    26.0002' -> 'Cowlitz River'."""
    n = re.sub(r"\(.*?\)", " ", raw.upper())
    n = re.sub(r"\b\d+\.\d+\b|\bT\d+\b", " ", n)          # river mile/WRIA codes, township tags
    n = n.replace("-", " ").replace("@", " AT ")
    words = []
    for w in n.split():
        words.extend(ABBR.get(w, w).split())
    out = " ".join(w.lower() if w in ("AT", "OF") else w if "&" in w else w.capitalize() for w in words)
    return out.strip() or raw.strip().title()


def key(name):
    n = re.sub(r"\(.*?\)", " ", name.upper().replace("'", ""))
    n = n.split("@")[0]
    n = re.sub(r"\b\d+\.\d+\b|\bT\d+\b", " ", n)
    n = re.sub(r"[^A-Z0-9 ]", " ", n)
    words = []
    for w in n.split():
        words.extend(ABBR.get(w, w).split())
    return " ".join(sorted(w for w in words if w not in ("LAKE", "THE")))


def county_key(c):
    return re.sub(r"\s+", " ", (c or "").strip().upper())


def lake_index():
    """(name key, county) -> list of candidate points from WDFW and data/waters."""
    idx = collections.defaultdict(list)
    notes = []
    layers = [(2, "LakeName", "CountyName", "WDFW FishWA Lowland Lakes"),
              (21, HL + "LakeMapName", HL + "CountyName", "WDFW FishWA High Lakes")]
    for layer, nf, cf, label in layers:
        q = urllib.parse.urlencode({"where": "1=1", "outFields": nf + "," + cf, "returnGeometry": "true",
                                    "outSR": "4326", "f": "json"})
        try:
            d = get_json(f"{LAKES}/{layer}/query?{q}")
            feats = d.get("features") or []
            for f in feats:
                a, g = f.get("attributes") or {}, f.get("geometry") or {}
                if g.get("x") is None or not a.get(nf):
                    continue
                idx[(key(a[nf]), county_key(a.get(cf)))].append(
                    {"name": a[nf].strip(), "lat": round(g["y"], 5), "lon": round(g["x"], 5), "from": label})
            notes.append(f"{label}: {len(feats)} points")
        except Exception as exc:  # list-only for these lakes, say why
            notes.append(f"{label}: unavailable ({type(exc).__name__})")
    for path in sorted(glob.glob(os.path.join(WATERS, "*.json"))):
        try:
            with open(path, encoding="utf-8") as fh:
                w = json.load(fh)
        except Exception:
            continue
        if w.get("type") == "lake" and w.get("lat") is not None and w.get("lon") is not None:
            county = w.get("county") or ""
            idx[(key(w["name"]), county_key(county))].append(
                {"name": w["name"], "lat": w["lat"], "lon": w["lon"], "from": "data/waters/" + os.path.basename(path), "water_id": w.get("id")})
    return idx, notes


def match(idx, raw, county):
    cands = idx.get((key(raw), county_key(county))) or []
    spots = {(round(c["lat"], 3), round(c["lon"], 3)) for c in cands}
    if len(spots) != 1:  # none, or two different lakes share the name in this county
        return None
    pref = [c for c in cands if c["from"].startswith("data/waters")]
    return (pref or cands)[0]


def fetch_plants(since):
    rows, offset = [], 0
    while True:
        q = urllib.parse.urlencode({"$where": f"release_start_date >= '{since}'",
                                    "$order": "release_start_date DESC", "$limit": 5000, "$offset": offset})
        page = get_json(f"{SODA}?{q}")
        rows.extend(page)
        if len(page) < 5000:
            return rows
        offset += 5000


def main():
    now = dt.datetime.now(dt.timezone.utc)
    since = (now - dt.timedelta(days=DAYS)).date().isoformat()
    out = {"generated_utc": now.isoformat(timespec="seconds").replace("+00:00", "Z"),
           "status": "ok", "days": DAYS, "since": since,
           "source_url": DATASET_PAGE, "api_url": SODA, "report_url": WDFW_PAGE, "license": LICENSE,
           "coords_source": LAKES, "coords_note": "Lake positions matched by name and county to WDFW FishWA lake points; unmatched waters have no coordinates.",
           "plant_count": 0, "waters": []}
    try:
        rows = fetch_plants(since)
    except Exception as exc:  # fail closed, say why
        out.update(status="unavailable", error=f"{type(exc).__name__}: {exc}"[:200])
        rows = []
    idx, notes = lake_index() if rows else ({}, [])
    out["coords_layers"] = notes

    groups = collections.OrderedDict()
    for r in rows:
        raw = (r.get("release_location") or "").strip()
        date = (r.get("release_start_date") or "")[:10]
        count = num(r.get("number_released"), int)
        if not raw or not re.match(r"\d{4}-\d{2}-\d{2}$", date) or not count:
            continue
        county = (r.get("county") or "").strip()
        g = groups.setdefault((raw, county), {"raw": raw, "county": county, "geo_code": (r.get("geo_code") or "").strip(), "plants": []})
        fpp = num(r.get("number_of_fish_per_pound"))
        lifestage = (r.get("lifestage") or "").strip()
        g["plants"].append({
            "date": date, "species": (r.get("species") or "").strip(), "species_type": (r.get("species_type") or "").strip(),
            "count": count, "fish_per_lb": fpp, "total_lb": num(r.get("total_pounds")),
            "lifestage": lifestage, "stock_type": classify_plant(fpp, lifestage),
            "hatchery": (r.get("facility") or "").strip().title(),
            "stock": (r.get("stock") or "").strip()})

    for i, g in enumerate(groups.values()):
        is_lake = g["geo_code"].startswith("L")
        m = match(idx, g["raw"], g["county"]) if is_lake else None
        g["plants"].sort(key=lambda p: p["date"], reverse=True)
        out["waters"].append({
            "id": "w%d" % i, "name": m["name"] if m else clean_name(g["raw"]), "wdfw_name": g["raw"],
            "county": g["county"], "kind": "lake" if is_lake else "river",
            "lat": m["lat"] if m else None, "lon": m["lon"] if m else None, "coords_from": m["from"] if m else None,
            "water_id": (m or {}).get("water_id"),
            "has_catchable": any(p["stock_type"] == "catchable" for p in g["plants"]),
            "has_fry": any(p["stock_type"] == "fry" for p in g["plants"]),
            "last_date": g["plants"][0]["date"], "total_fish": sum(p["count"] for p in g["plants"]),
            "plants": g["plants"]})
        out["plant_count"] += len(g["plants"])
    out["waters"].sort(key=lambda w: w["last_date"], reverse=True)
    if out["status"] == "ok" and not out["waters"]:
        out["status"] = "unavailable"
        out["error"] = "no fish plants returned"

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as fh:
        json.dump(out, fh, indent=1)
    placed = sum(1 for w in out["waters"] if w["lat"] is not None)
    print(f"stocking: {out['status']}, {out['plant_count']} plants at {len(out['waters'])} waters "
          f"({placed} with coordinates) since {since} -> {os.path.relpath(OUT, ROOT)}" + (f" [{out.get('error')}]" if out["status"] != "ok" else ""))
    return 0


if __name__ == "__main__":
    sys.exit(main())
