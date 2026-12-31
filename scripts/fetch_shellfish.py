#!/usr/bin/env python3
"""Fetch Washington DOH shellfish biotoxin closure zones and write
site/data/shellfish.json (zone list, small) and
site/data/shellfish_zones.geojson (simplified polygons for the map).

Source: WA Department of Health "Biotoxin Closure Zones" hosted feature
layer (ArcGIS Online item 8e4a4886864f44e6bbc0ec871c3382e4, owner
WADOHAdmin; keyless). DOH edits it when closures change. Each zone's
SPECIEDESCRIPTION names the species closed for biotoxins; "None" means
no biotoxin closure in that zone. The text is copied as DOH wrote it.

A zone with no biotoxin closure can still be closed for pollution, season
or WDFW rules — the files say so. Fail-closed: if the layer can't be read
both files say "unavailable" and list no zones. Standard library only.
"""
import datetime as dt
import json
import os
import sys
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "site", "data", "shellfish.json")
OUT_GEO = os.path.join(ROOT, "site", "data", "shellfish_zones.geojson")
UA = "SalishTides/0.1 (github.com/joerussell22/SalishTides)"
LAYER = ("https://services8.arcgis.com/rGGrs6HCnw87OFOT/ArcGIS/rest/services/"
         "Biotoxin_Closure_Zones/FeatureServer/0")
ITEM = "https://www.arcgis.com/home/item.html?id=8e4a4886864f44e6bbc0ec871c3382e4"
PUBLIC_MAP = "https://fortress.wa.gov/doh/biotoxin/biotoxin.html"
LICENSE = ("Washington State Department of Health data. DOH does not warrant accuracy, reliability or "
           "timeliness (item disclaimer); always check the DOH Shellfish Safety Map or hotline before harvesting.")
NOTE = ("Biotoxin closures only. A zone with no biotoxin closure can still be closed for pollution, "
        "by season or by WDFW rules. Check DOH and WDFW before you harvest.")
OFFSET_DEG = 0.0005


def get_json(url, timeout=60):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def zulu(t):
    return t.isoformat(timespec="seconds").replace("+00:00", "Z")


def fetch_zones():
    feats, offset = [], 0
    while True:
        q = {"where": "1=1", "outFields": "OBJECTID,C_ZNAME,ZONEID,SPECIEDESCRIPTION", "outSR": 4326,
             "maxAllowableOffset": OFFSET_DEG, "geometryPrecision": 5, "orderByFields": "OBJECTID",
             "resultOffset": offset, "resultRecordCount": 1000, "f": "geojson"}
        page = get_json(LAYER + "/query?" + urllib.parse.urlencode(q))
        if "error" in page:
            raise ValueError(page["error"].get("message", "ArcGIS error"))
        got = page.get("features") or []
        feats.extend(got)
        more = page.get("exceededTransferLimit") or (page.get("properties") or {}).get("exceededTransferLimit")
        if not more or not got:
            return feats
        offset += len(got)


def join_zone_parts(features):
    """Keep every polygon. A shared DOH identifier is only safe with identical attributes."""
    unique = {}
    for f in features:
        p = f["properties"]
        key = str(p.get("zone_id") or "").strip().lower()
        g = f.get("geometry") or {}
        if not key or g.get("type") not in ("Polygon", "MultiPolygon") or not g.get("coordinates"):
            raise ValueError("Missing zone identity or footprint")
        if key not in unique:
            unique[key] = dict(f)
            continue
        previous = unique[key]
        if p != previous["properties"]:
            raise ValueError("Conflicting records for a single shellfish zone")
        def parts(geometry):
            c = geometry["coordinates"]
            return c if geometry["type"] == "MultiPolygon" else [c]
        coords = parts(previous["geometry"]) + parts(g)
        previous["geometry"] = {"type": "MultiPolygon", "coordinates": coords}
    return list(unique.values())


def main():
    now = dt.datetime.now(dt.timezone.utc)
    meta = {"generated_utc": zulu(now), "status": "ok", "source_url": PUBLIC_MAP, "dataset_url": ITEM,
            "api_url": LAYER, "license": LICENSE, "note": NOTE}
    out = {**meta, "zone_count": 0, "closed_count": 0, "zones": []}
    geo = {"type": "FeatureCollection", **meta, "features": []}
    try:
        info = get_json(LAYER + "?f=json")
        edited = (info.get("editingInfo") or {}).get("lastEditDate")
        if edited:
            out["layer_last_edit_utc"] = geo["layer_last_edit_utc"] = zulu(
                dt.datetime.fromtimestamp(edited / 1000, dt.timezone.utc))
        feats = fetch_zones()
        if not feats:
            raise ValueError("layer returned no zones")
    except Exception as exc:  # fail closed, say why
        err = f"{type(exc).__name__}: {exc}"[:200]
        out.update(status="unavailable", error=err)
        geo.update(status="unavailable", error=err)
        feats = []
    for f in feats:
        p = f.get("properties") or {}
        species = (p.get("SPECIEDESCRIPTION") or "").strip()
        if not species:
            continue  # no status given: don't guess open or closed
        closed = species.lower() != "none"
        z = {"zone_id": p.get("ZONEID"), "name": p.get("C_ZNAME"), "biotoxin_closure": closed,
             "closed_species": species if closed else None, "doh_text": species}
        geo["features"].append({"type": "Feature", "properties": z, "geometry": f.get("geometry")})
    try:
        geo["features"] = join_zone_parts(geo["features"])
        out["zones"] = [f["properties"] for f in geo["features"]]
    except ValueError as exc:
        geo.update(status="unavailable", error=str(exc), features=[])
        out.update(status="unavailable", error=str(exc), zones=[])
    out["zones"].sort(key=lambda z: (not z["biotoxin_closure"], z["name"] or ""))
    out["zone_count"] = len(out["zones"])
    out["closed_count"] = sum(1 for z in out["zones"] if z["biotoxin_closure"])
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as fh:
        json.dump(out, fh, indent=1)
    with open(OUT_GEO, "w", encoding="utf-8") as fh:
        json.dump(geo, fh, separators=(",", ":"))
    print(f"shellfish: {out['status']}, {out['closed_count']}/{out['zone_count']} zones with biotoxin closures"
          + (f" [{out.get('error')}]" if out["status"] != "ok" else ""))
    return 0


if __name__ == "__main__":
    sys.exit(main())
