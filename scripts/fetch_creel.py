#!/usr/bin/env python3
"""Fetch the last 60 days of WDFW Puget Sound creel (catch) reports and write
site/data/creel.json.

Source: the "WDFW - Puget Sound Creel Reports" dataset on data.wa.gov
(Socrata SODA, keyless). It is the same data WDFW's own page
https://wdfw.wa.gov/fishing/reports/creel/puget shows, and that page links to
it as its source. WDFW samplers interview a random subset of anglers at
selected ramps and shore sites; each row is one sample day x site x area
fished, with interviews (boats or shore anglers), anglers and fish counted
per species. WDFW calls it raw data that may change after QA/QC.

The dataset calls the interview count "boats" (column header "Boats
Sampled"). WDFW's page prints the same number as "# interviews (Boat or
Shore)": a shore site has no boats, but has interviews (Hoodsport Shore,
2026-11-01: 12 anglers in 6 interviews). Checked 2026-12-26 on all 94 rows
of the previous 60 days: the page's count equals the dataset's boats on
every row. This file keeps the name WDFW's page gives it.

Ramps are tied to places.geojson launches only through the hand-checked
SITE_PLACES table below (WDFW site code -> exact place name) and only when
that name exists in places.geojson; nothing is matched by fuzzy name or
guessed position.

Fail-closed: if the feed can't be read, the file says "unavailable" with the
error and lists no rows. Standard library only.
"""
import datetime as dt
import json
import os
import re
import sys
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "site", "data", "creel.json")
PLACES = os.path.join(ROOT, "site", "data", "places.geojson")
UA = "SalishTides/0.1 (github.com/joerussell22/SalishTides)"
DAYS = 60

SODA = "https://data.wa.gov/resource/baxp-it9f.json"
DATASET_PAGE = "https://data.wa.gov/d/baxp-it9f"
WDFW_PAGE = "https://wdfw.wa.gov/fishing/reports/creel/puget"
LICENSE = ("Washington State open data published by WDFW on data.wa.gov (no license set on the dataset; "
           "data.wa.gov terms of use apply). WDFW: raw data, likely to change after QA/QC.")
NOTE = "WDFW sampled a subset of anglers at the ramp; numbers are a sample, not total catch"
SPECIES = ["chinook", "coho", "pink", "chum", "sockeye", "cutthroat", "halibut", "lingcod"]

# WDFW creel site code -> exact place name(s) in site/data/places.geojson.
# Hand-checked: same ramp, same shore. Sites not listed are shown in the
# report list only, never on a place card.
SITE_PLACES = {
    "1006": ["Don Armeni Park"],                          # Armeni Public Ramp, West Seattle
    "1227": ["Shilshole Bay Marina"],                     # Shilshole Public Ramp
    "1434": ["Kingston Marina"],                          # Kingston Public Ramp
    "2002": ["Brownsville", "Port Of Brownsville Marine Park And Marina"],
    "1174": ["Point Defiance Boat Launch"],               # Point Defiance Public Ramp
    "1173": ["Point Defiance - Boathouse and Marina"],    # Point Defiance Boathouse
    "1120": ["Les Davis Pier", "Marine Park / Les Davis Pier"],
    "1279": ["Zittels Marina"],
    "1093": ["Hartstene Bridge Boat Launch"],             # Hartstine Is. Ramp (aka Latimer's Landing)
    "1126": ["Luhr\u2019s Landing"],                      # Luhr Beach Ramp, Nisqually Reach
    "1019": ["Boston Harbor Boat Ramp", "Boston Harbor Marina"],
    "1160": ["Swantown Marina Public Launch"],            # East Bay Marina/Ramp, Olympia
    "1002": ["Allyn Waterfront Park"],                    # Allyn Public Ramp, Case Inlet
    "1005": ["Arcadia Boat Launch"],
    "1089": ["Grapeview Boat Launch"],
    "1125": ["Longbranch Boat Launch"],
    "1199": ["Joemma Beach State Park"],
    "1302": ["Home Boat Launch"],
    "1240": ["Steilacoom Boat Launch"],
    "1270": ["Wauna Boat Launch"],
    "1196": ["Shelton Boat Launch And Marina"],           # Port of Shelton Ramp
    "1096": ["Hood Canal Saltwater Park"],                # Saltwater Park Ramp (Tacoma Power), Potlatch
    "1261": ["Union Public Boat Launch"],
    "1258": ["Twanoh State Park"],
    "1507": ["Triton Cove State Park"],
    "1143": ["Misery Point (WDFW)"],
    "1216": ["Summer Tide Resort And Marina"],
    "1198": ["Quilcene Beach"],                           # Quilcene Bay Ramp (Herb Beck Marina)
    "1138": ["Mats Mats Bay Boat Launch"],
    "1210": ["Salsbury Point County Park"],
    "1192": ["Port Townsend Boat Haven"],
    "1369": ["Hadlock Boat Launch"],
    "1067": ["Fort Casey State Park - Keystone Jetty Unit"],
}


def get_json(url, timeout=60):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def count(v):
    try:
        n = float(v)
    except (TypeError, ValueError):
        return None
    return int(n) if n >= 0 and n == int(n) else None


def area(code):
    """'09' -> '9', '82' -> '8-2', 'na' -> None."""
    c = (code or "").strip().upper()
    if c in ("81", "82"):
        return c[0] + "-" + c[1]
    if re.fullmatch(r"\d{1,2}", c):
        return str(int(c))
    return None


def place_index():
    try:
        with open(PLACES, encoding="utf-8") as fh:
            fc = json.load(fh)
    except Exception:
        return {}
    idx = {}
    for f in fc.get("features") or []:
        p, g = f.get("properties") or {}, f.get("geometry") or {}
        c = g.get("coordinates") or []
        if p.get("name") and len(c) == 2:
            idx.setdefault(p["name"], []).append({"name": p["name"], "kind": p.get("kind"),
                                                  "lon": round(c[0], 6), "lat": round(c[1], 6)})
    return idx


def fetch_rows(since):
    rows, offset = [], 0
    while True:
        q = urllib.parse.urlencode({"$where": f"sample_date >= '{since}'", "$order": "sample_date DESC, location_name",
                                    "$limit": 5000, "$offset": offset})
        page = get_json(f"{SODA}?{q}")
        if not isinstance(page, list):
            raise ValueError("unexpected response")
        rows.extend(page)
        if len(page) < 5000:
            return rows
        offset += 5000


def main():
    now = dt.datetime.now(dt.timezone.utc)
    since = (now - dt.timedelta(days=DAYS)).date().isoformat()
    out = {"generated_utc": now.isoformat(timespec="seconds").replace("+00:00", "Z"),
           "status": "ok", "days": DAYS, "since": since,
           "source_url": WDFW_PAGE, "dataset_url": DATASET_PAGE, "api_url": SODA, "license": LICENSE,
           "note": NOTE, "species": SPECIES,
           "fields": {"interviews": "WDFW '# interviews (Boat or Shore)' (the dataset's boats column)", "anglers": "anglers interviewed",
                      "catch": "fish counted in the interviews, per species"},
           "row_count": 0, "sites": {}, "rows": []}
    try:
        raw = fetch_rows(since)
    except Exception as exc:  # fail closed, say why
        out.update(status="unavailable", error=f"{type(exc).__name__}: {exc}"[:200])
        raw = []

    places = place_index() if raw else {}
    for r in raw:
        date = (r.get("sample_date") or "")[:10]
        code = (r.get("location_code") or "").strip()
        name = re.sub(r"\s+", " ", (r.get("location_name") or "")).strip()
        # The dataset's "boats" is WDFW's "# interviews (Boat or Shore)": a count of interviews, not of boats.
        anglers, interviews = count(r.get("anglers")), count(r.get("boats"))
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", date) or not code or not name or not anglers:
            continue
        catch = {}
        for s in SPECIES:
            n = count(r.get(s))
            if n:
                catch[s] = n
        ma, ca = area(r.get("marine_area_code")), (r.get("catch_area_code") or "").strip().upper() or None
        out["rows"].append({"date": date, "site": code, "area": ma, "catch_area": ca,
                            "interviews": interviews, "anglers": anglers, "catch": catch})
        if code not in out["sites"]:
            linked = []
            for pname in SITE_PLACES.get(code, []):
                hits = places.get(pname) or []
                if len(hits) == 1:  # exactly one place by that name, or none at all
                    linked.append(hits[0])
            out["sites"][code] = {"name": name, "places": linked}
    out["rows"].sort(key=lambda x: (x["date"], out["sites"][x["site"]]["name"]), reverse=True)
    out["row_count"] = len(out["rows"])
    if out["rows"]:
        out["latest_date"] = out["rows"][0]["date"]

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as fh:
        json.dump(out, fh, indent=1)
    linked = sum(1 for s in out["sites"].values() if s["places"])
    print(f"creel: {out['status']}, {out['row_count']} rows at {len(out['sites'])} sites "
          f"({linked} linked to places) since {since} -> {os.path.relpath(OUT, ROOT)}"
          + (f" [{out.get('error')}]" if out["status"] != "ok" else ""))
    return 0


if __name__ == "__main__":
    sys.exit(main())
