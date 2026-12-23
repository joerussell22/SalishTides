#!/usr/bin/env python3
"""Build site/data/places.geojson from the gathered place tables in data/.

Reads data/places.csv, plus data/launches.csv, data/shore_access.csv and
data/shore_piers.csv if they exist (same columns; a missing kind defaults to
"launch" for launches.csv, "beach" for shore_access.csv and "pier" for
shore_piers.csv). Rows without a usable
lat/lon, name or kind are skipped and counted; nothing is invented.
Verified search aliases come from data/place_aliases.csv. Piers listed on
WDFW's squid page and already in the place tables are tagged squid=true
from data/squid_piers.csv.
Standard library only. Run: python3 scripts/build_places.py
"""
import csv
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "site", "data", "places.geojson")
SOURCES = [("places.csv", None), ("launches.csv", "launch"), ("shore_access.csv", "beach"), ("shore_piers.csv", "pier")]
KINDS = ("launch", "pier", "beach")
PROPS = ("name", "owner", "ramp_lanes", "fee", "parking", "restrooms", "ada", "marine_area", "info_url", "source_url", "as_of")


def _read_csv(name):
    path = os.path.join(ROOT, "data", name)
    if not os.path.exists(path):
        return []
    with open(path, newline="", encoding="utf-8") as fh:
        return list(csv.DictReader(fh))


def _near(a_lat, a_lon, b_lat, b_lon):
    try:
        return abs(float(a_lat) - float(b_lat)) < 0.001 and abs(float(a_lon) - float(b_lon)) < 0.001
    except (TypeError, ValueError):
        return False


def attach_aliases(feats):
    rows = _read_csv("place_aliases.csv")
    for feat in feats:
        props = feat["properties"]
        lon, lat = feat["geometry"]["coordinates"]
        aliases = []
        for row in rows:
            if (row.get("kind") or "").strip().lower() != props.get("kind"):
                continue
            if (row.get("name") or "").strip() != props.get("name"):
                continue
            if row.get("lat") and row.get("lon") and not _near(lat, lon, row["lat"], row["lon"]):
                continue
            alias = (row.get("alias") or "").strip()
            if alias and alias not in aliases and alias != props.get("name"):
                aliases.append(alias)
        if aliases:
            props["aliases"] = aliases


def attach_squid(feats):
    rows = _read_csv("squid_piers.csv")
    for feat in feats:
        props = feat["properties"]
        lon, lat = feat["geometry"]["coordinates"]
        for row in rows:
            if (row.get("kind") or "pier").strip().lower() != props.get("kind"):
                continue
            if (row.get("name") or "").strip() != props.get("name"):
                continue
            if row.get("lat") and row.get("lon") and not _near(lat, lon, row["lat"], row["lon"]):
                continue
            props["squid"] = True
            break


def main():
    feats, skipped, seen = [], 0, set()
    for fname, default_kind in SOURCES:
        path = os.path.join(ROOT, "data", fname)
        if not os.path.exists(path):
            continue
        with open(path, newline="", encoding="utf-8") as fh:
            for row in csv.DictReader(fh):
                kind = (row.get("kind") or default_kind or "").strip().lower()
                name = (row.get("name") or "").strip()
                try:
                    lat, lon = float(row["lat"]), float(row["lon"])
                except (KeyError, TypeError, ValueError):
                    skipped += 1
                    continue
                if kind not in KINDS or not name:
                    skipped += 1
                    continue
                key = (kind, name.lower(), round(lat, 3), round(lon, 3))
                if key in seen:
                    continue
                seen.add(key)
                props = {"kind": kind}
                for k in PROPS:
                    v = (row.get(k) or "").strip()
                    if v:
                        props[k] = v
                feats.append({"type": "Feature", "geometry": {"type": "Point", "coordinates": [round(lon, 6), round(lat, 6)]},
                              "properties": props})
    if not feats:
        print("build_places: no places found in data/", file=sys.stderr)
        return 1
    attach_aliases(feats)
    attach_squid(feats)
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as fh:
        json.dump({"type": "FeatureCollection", "features": feats}, fh, ensure_ascii=False, separators=(",", ":"))
        fh.write("\n")
    counts = {k: sum(f["properties"]["kind"] == k for f in feats) for k in KINDS}
    n_alias = sum(1 for f in feats if f["properties"].get("aliases"))
    n_squid = sum(1 for f in feats if f["properties"].get("squid"))
    print(f"build_places: wrote {len(feats)} places {counts} to {os.path.relpath(OUT, ROOT)} (skipped {skipped}; aliases {n_alias}; squid piers {n_squid})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
