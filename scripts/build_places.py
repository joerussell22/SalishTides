#!/usr/bin/env python3
"""Build site/data/places.geojson from the gathered place tables in data/.

Reads data/places.csv, plus data/launches.csv, data/shore_access.csv and
data/shore_piers.csv if they exist (same columns; a missing kind defaults to
"launch" for launches.csv, "beach" for shore_access.csv and "pier" for
shore_piers.csv). Rows without a usable
lat/lon, name or kind are skipped and counted; nothing is invented.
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
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as fh:
        json.dump({"type": "FeatureCollection", "features": feats}, fh, ensure_ascii=False, separators=(",", ":"))
        fh.write("\n")
    counts = {k: sum(f["properties"]["kind"] == k for f in feats) for k in KINDS}
    print(f"build_places: wrote {len(feats)} places {counts} to {os.path.relpath(OUT, ROOT)} (skipped {skipped})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
