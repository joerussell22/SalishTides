#!/usr/bin/env python3
"""Gather salt-water boat launches, fishing piers and public beaches for
WDFW Marine Areas 8-1 through 13 (including Ports Susan and Gardner) and
write data/places.csv.

Sources (all keyless public ArcGIS REST services):
  - WA Dept. of Ecology, Coastal Atlas "Public Beach Access Points" (2026
    inventory, layer 2004). Ecology data may be reused if Ecology is credited
    and linked: https://ecology.wa.gov/about-us/accountability-transparency/website-information/copyright-information
  - WDFW Water Access Sites (point layer), for WDFW-run sites and ramp counts.
  - WDFW Recreational Marine Fishing Areas polygons, only to decide which
    marine area a site sits in (a site counts if it is within 600 m).

Only facts the sources state are written; "Unknown" becomes a blank cell.
This is a one-off refresh (run by hand); CI only runs build_places.py.
Standard library only.
"""
import csv
import datetime as dt
import json
import math
import os
import sys
import urllib.parse
import urllib.request

from safe_read import read_capped

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "places.csv")
UA = "Mozilla/5.0 (SalishTides data refresh)"
BBOX = "-123.25,46.95,-122.15,48.25"
ECY = "https://gis.ecology.wa.gov/serverext/rest/services/GIS/CoastalAtlas/MapServer/2004"
WAS = "https://geodataservices.wdfw.wa.gov/arcgis/rest/services/WP_RealEstate/WaterAccessSites/MapServer/1"
MA = "https://geodataservices.wdfw.wa.gov/arcgis/rest/services/ApplicationServices/Marine_Areas/MapServer/3"
AREAS = ("8-1", "8-2", "9", "10", "11", "12", "13")
NEAR_M = 600
COLS = ["kind", "name", "lat", "lon", "owner", "ramp_lanes", "fee", "parking", "restrooms", "ada",
        "marine_area", "info_url", "source_url", "as_of"]


def get(url, params):
    q = url + "/query?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(q, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=90) as r:
        d = json.loads(read_capped(r))
    if "error" in d:
        raise RuntimeError(f"{url}: {d['error']}")
    if d.get("exceededTransferLimit"):
        raise RuntimeError(f"{url}: result truncated; page the query")
    return d


def points(url):
    return get(url, {"where": "1=1", "geometry": BBOX, "geometryType": "esriGeometryEnvelope", "inSR": 4326,
                     "spatialRel": "esriSpatialRelIntersects", "outFields": "*", "outSR": 4326, "f": "json"})["features"]


# ---- small planar geometry in local metres (fine at Puget Sound scale) ----
K = 111320.0


def xy(lon, lat, lat0=47.6):
    return lon * K * math.cos(math.radians(lat0)), lat * K


def inside(px, py, ring):
    c = False
    for i in range(len(ring)):
        x1, y1 = ring[i - 1]
        x2, y2 = ring[i]
        if (y1 > py) != (y2 > py) and px < (x2 - x1) * (py - y1) / (y2 - y1) + x1:
            c = not c
    return c


def seg_dist(px, py, a, b):
    (x1, y1), (x2, y2) = a, b
    dx, dy = x2 - x1, y2 - y1
    t = 0 if dx == dy == 0 else max(0, min(1, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy)))
    return math.hypot(px - x1 - t * dx, py - y1 - t * dy)


def load_areas():
    d = get(MA, {"where": "maNumber IN ('9','10','11','12','13')", "outFields": "maNumber,maName",
                 "outSR": 4326, "maxAllowableOffset": 0.0001, "f": "json"})
    areas = []
    for f in d["features"]:
        rings = [[xy(x, y) for x, y in r] for r in f["geometry"]["rings"]]
        xs = [p[0] for r in rings for p in r]
        ys = [p[1] for r in rings for p in r]
        areas.append((f["attributes"]["maNumber"], rings, (min(xs), min(ys), max(xs), max(ys))))
    return areas


def marine_area(lon, lat, areas):
    px, py = xy(lon, lat)
    best = None
    for num, rings, (x0, y0, x1, y1) in areas:
        if px < x0 - NEAR_M or px > x1 + NEAR_M or py < y0 - NEAR_M or py > y1 + NEAR_M:
            continue
        n_in = sum(inside(px, py, r) for r in rings)
        if n_in % 2 == 1:
            return num
        d = min(seg_dist(px, py, r[i - 1], r[i]) for r in rings for i in range(len(r)))
        if d <= NEAR_M and (best is None or d < best[1]):
            best = (num, d)
    return best[0] if best else ""


def val(v):
    v = (v or "").strip() if isinstance(v, str) else v
    return "" if v in (None, "", "Unknown", "unknown", "N/A") else v


def yesno(v):
    v = val(v)
    if v in ("Yes", "Flush", "Pit/Outhouse", "Paved", "Roadside", "Both", "Dock"):
        return "Yes" if v in ("Yes", "Both", "Dock") else "Yes (" + v.lower() + ")"
    if v in ("No", "None"):
        return "No"
    return ""


def ecology_rows(today, areas):
    rows = []
    for f in points(ECY):
        a = f["attributes"]
        if a.get("Water_Access_Type") != "Marine" or a.get("Acive_FL") != "Y":
            continue
        lon, lat = f["geometry"]["x"], f["geometry"]["y"]
        ma = marine_area(lon, lat, areas)
        if not ma:
            continue
        name = (a.get("Beach_Name") or "").strip()
        lname = name.lower()
        bl, mot, fish = a.get("Boat_Launch"), a.get("Motorized_Boating"), a.get("Fishing")
        launch = (bl in ("Yes", "Both") and mot == "Yes") or (
            ("boat launch" in lname or "boat ramp" in lname) and bl != "No" and mot != "No")
        dock = a.get("Dock_Pier") in ("Yes", "Dock")
        pier = "fishing pier" in lname or (fish != "No" and ("pier" in lname or dock)) or (
            fish == "Yes" and "dock" in lname and "ferry" not in lname)
        ptype = a.get("Primary_Acccess_Type") or ""
        boat_only = (a.get("Field_Note_1") or "").startswith("Boat access only")
        if launch:
            kind = "launch"
        elif pier:
            kind = "pier"
        elif ptype in ("Pedestrian", "ADA") and not boat_only:
            kind = "beach"
        else:
            continue
        fee = {"Yes": "Yes", "No": "No", "Discover": "Discover Pass"}.get(val(a.get("Access_Fee")), "")
        if val(a.get("Parking_Fee")) == "Yes":
            fee = "Parking fee" if fee in ("", "No") else fee + "; parking fee"
        owner = val(a.get("Access_jurisdiction"))
        if a.get("State_Park") == "Yes":
            owner = "Washington State Parks"
        ada = yesno(a.get("ADA_Features"))
        if kind == "launch" and val(a.get("ADA_inventory_ada_boat_ramp")) == "Yes":
            ada = "Yes (ADA boat ramp)"
        src = ECY + "/query?" + urllib.parse.urlencode({"where": f"OBJECTID={a['OBJECTID']}", "outFields": "*", "f": "html"})
        rows.append({"kind": kind, "name": name, "lat": f"{lat:.6f}", "lon": f"{lon:.6f}", "owner": owner,
                     "ramp_lanes": "", "fee": fee, "parking": yesno(a.get("Parking")),
                     "restrooms": yesno(a.get("Restrooms")), "ada": ada, "marine_area": ma,
                     "info_url": "", "source_url": src, "as_of": today})
    return rows


def wdfw_merge(rows, today, areas):
    """Add WDFW salt-water access sites; fill ramp counts on matching launches."""
    added = 0
    for f in points(WAS):
        a = f["attributes"]
        lon, lat = f["geometry"]["x"], f["geometry"]["y"]
        ma = marine_area(lon, lat, areas)
        if not ma or a.get("ClosureType") == "Closed":
            continue
        ramps = a.get("BoatRamps") or 0
        px, py = xy(lon, lat)
        near = [r for r in rows if math.hypot(*(p - q for p, q in zip(xy(float(r["lon"]), float(r["lat"])), (px, py)))) < 400]
        src = WAS + "/query?" + urllib.parse.urlencode({"where": f"ManagedPlaceOID={a['ManagedPlaceOID']}", "outFields": "*", "f": "html"})
        if near:
            for r in near:
                if r["kind"] == "launch" and ramps:
                    r["ramp_lanes"] = str(ramps)
            continue
        if not ramps and not (a.get("HandLaunches") or 0) and "lake" in (a.get("WaterAccessSiteName") or "").lower():
            continue
        rows.append({"kind": "launch" if ramps else "beach", "name": a["WaterAccessSiteName"] + " (WDFW)",
                     "lat": f"{lat:.6f}", "lon": f"{lon:.6f}", "owner": a.get("ManagingEntity") or "WDFW",
                     "ramp_lanes": str(ramps) if ramps else "", "fee": "",
                     "parking": "Yes" if (a.get("ParkingLots") or 0) > 0 else "No",
                     "restrooms": "Yes" if (a.get("Restrooms") or 0) > 0 else "No",
                     "ada": "Yes" if (a.get("ADARestrooms") or 0) or (a.get("ADAParkingStalls") or 0) or a.get("BoatRampHasADALoadingPlatform") == "Yes" else "",
                     "marine_area": ma, "info_url": "", "source_url": src, "as_of": today})
        added += 1
    return added


def main():
    today = dt.date.today().isoformat()
    areas = load_areas()
    if len(areas) != len(AREAS):
        print("fetch_places: marine area polygons missing", file=sys.stderr)
        return 1
    rows = []
    for r in ecology_rows(today, areas):
        # The inventory sometimes lists one site twice (two entrances); keep the first.
        if any(q["kind"] == r["kind"] and q["name"].lower() == r["name"].lower() and
               abs(float(q["lat"]) - float(r["lat"])) < 0.002 and abs(float(q["lon"]) - float(r["lon"])) < 0.003 for q in rows):
            continue
        rows.append(r)
    added = wdfw_merge(rows, today, areas)
    rows.sort(key=lambda r: (r["kind"], r["name"].lower()))
    with open(OUT, "w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=COLS)
        w.writeheader()
        w.writerows(rows)
    counts = {k: sum(r["kind"] == k for r in rows) for k in ("launch", "pier", "beach")}
    print(f"fetch_places: wrote {len(rows)} rows {counts} (+{added} from WDFW) to {os.path.relpath(OUT, ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
