#!/usr/bin/env python3
"""One-time (run by hand when NOAA revises the line): download the US-Canada
boundary through Juan de Fuca, Haro Strait, Boundary Pass, the Strait of
Georgia and Point Roberts / Boundary Bay, and write site/data/border.geojson.

Source: NOAA Office of Coast Survey, "U.S. Maritime Limits and Boundaries"
ArcGIS MapServer (keyless), linked from
https://nauticalcharts.noaa.gov/data/us-maritime-limits-and-boundaries.html
  - layer 3 "200NM EEZ and Maritime Boundaries", BOUND_ID B0098
    ("US/Canada boundary - Straits of Georgia", legal authority:
    International Boundary Commission) — Point Roberts west to the mouth of
    the Strait of Juan de Fuca.
  - layer 4 "US/Canada Land Boundary", BOUND_ID B0086 (49th parallel),
    clipped to the Point Roberts / Boundary Bay stretch west of -122.75.
The unilateral U.S. offshore claim segments (B0055/B0056/B0058, west of
Cape Flattery) are left out: they are not the agreed boundary.

Display only. Fail-closed: on any problem the existing file is left alone
and the script exits 1. Standard library only.
"""
import datetime as dt
import json
import os
import sys
import urllib.parse
import urllib.request

from safe_read import read_capped

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "site", "data", "border.geojson")
UA = "SalishTides/0.1"
SVC = "https://maritimeboundaries.noaa.gov/arcgis/rest/services/MaritimeBoundaries/US_Maritime_Limits_Boundaries/MapServer"
PAGE = "https://nauticalcharts.noaa.gov/data/us-maritime-limits-and-boundaries.html"
BBOX = "-125.0,47.9,-122.5,49.2"
LICENSE = ("NOAA Office of Coast Survey data, a U.S. Government work (no U.S. copyright); "
           "NOAA disclaimer applies. Display only, not for navigation or legal use.")


def query(layer, where):
    q = {"where": where, "geometry": BBOX, "geometryType": "esriGeometryEnvelope", "inSR": 4326,
         "spatialRel": "esriSpatialRelIntersects", "outFields": "*", "returnGeometry": "true",
         "outSR": 4326, "f": "geojson"}
    url = SVC + "/" + str(layer) + "/query?" + urllib.parse.urlencode(q)
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=120) as r:
        return json.loads(read_capped(r).decode("utf-8")).get("features", [])


def ms_date(v):
    return dt.datetime.fromtimestamp(v / 1000, dt.timezone.utc).date().isoformat() if v else None


def r6(c):
    return [round(c[0], 6), round(c[1], 6)]


def main():
    try:
        water = [f for f in query(3, "BOUND_ID='B0098'") if f["geometry"]["type"] == "LineString"]
        land = [f for f in query(4, "BOUND_ID='B0086'") if f["geometry"]["type"] == "LineString"]
    except Exception as e:  # noqa: BLE001
        print("fetch_border: download failed:", e, file=sys.stderr)
        return 1
    if len(water) != 1 or len(land) != 1:
        print("fetch_border: unexpected features", len(water), len(land), file=sys.stderr)
        return 1
    w, l = water[0], land[0]
    wc = [r6(c) for c in w["geometry"]["coordinates"]]
    lc = [r6(c) for c in l["geometry"]["coordinates"] if c[0] <= -122.75]
    if len(wc) < 10 or len(lc) < 2:
        print("fetch_border: geometry looks wrong", len(wc), len(lc), file=sys.stderr)
        return 1
    today = dt.date.today().isoformat()

    def props(f, segment, src_layer):
        p = f["properties"]
        return {"segment": segment, "bound_id": p.get("BOUND_ID"), "feat_type": p.get("FEAT_TYPE"),
                "note": (p.get("NOTE") or "").strip(), "legal_authority": p.get("LEGAL_AUTH"),
                "approved": ms_date(p.get("APPRV_DATE")), "published": ms_date(p.get("PUB_DATE")),
                "source_layer": src_layer}

    doc = {
        "type": "FeatureCollection",
        "name": "US-Canada boundary, Salish Sea",
        "source": "NOAA Office of Coast Survey, U.S. Maritime Limits and Boundaries (map service v4.1)",
        "source_url": PAGE,
        "service_url": SVC,
        "license": LICENSE,
        "as_of": today,
        "note": "Display only. The legal boundary is set by treaty and the International Boundary Commission.",
        "features": [
            {"type": "Feature", "properties": props(w, "Juan de Fuca, Haro Strait, Boundary Pass, Strait of Georgia", SVC + "/3"),
             "geometry": {"type": "LineString", "coordinates": wc}},
            {"type": "Feature", "properties": props(l, "49th parallel: Point Roberts and Boundary Bay", SVC + "/4"),
             "geometry": {"type": "LineString", "coordinates": lc}},
        ],
    }
    text = json.dumps(doc, separators=(",", ":"))
    if len(text) > 1_000_000:
        print("fetch_border: too big", len(text), file=sys.stderr)
        return 1
    with open(OUT + ".tmp", "w", encoding="utf-8") as fh:
        fh.write(text + "\n")
    os.replace(OUT + ".tmp", OUT)
    print("fetch_border: wrote", OUT, len(text), "bytes", len(wc), "+", len(lc), "points")
    return 0


if __name__ == "__main__":
    sys.exit(main())
