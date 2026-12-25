#!/usr/bin/env python3
"""Write data/enc/seaareas.geojson: every named sea area (S-57 SEAARE) in NOAA's Washington ENCs
that touches the SalishTides area, one feature per polygon part, with its name, category, cell and
edition. data/enc/seaareas.meta.json lists the cells it came from.

Why: a hole's outline is the charted feature first ("Dallas Bank" is a named sea area on the ENC) and
BlueTopo ground only where the chart has no such name. The footprint tool reads this file offline.

Dev-time tool. It needs GDAL's Python bindings, because OGR reads S-57 and applies each cell's update
files, so it runs on GitHub Actions (.github/workflows/enc_seaareas.yml) rather than on a plain
Python. Download the artifact and commit both files.
Source: https://charts.noaa.gov/ENCs/WA_ENCs.zip (NOAA Office of Coast Survey, public domain).
Usage: python3 scripts/enc_seaareas.py   (DEPTHWORK env var names the download cache folder)
"""
import datetime as dt
import glob
import json
import os
import urllib.request
import zipfile

from osgeo import gdal, ogr

gdal.UseExceptions()
ogr.UseExceptions()
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WORK = os.environ.get("DEPTHWORK", os.path.join(os.path.dirname(ROOT), "depthwork"))
OUT = os.path.join(ROOT, "data", "enc")
ZIP = "https://charts.noaa.gov/ENCs/WA_ENCs.zip"
AREA = (-124.9, 47.1, -122.1, 49.0)  # W, S, E, N: every hole dossier, Canadian banks included
# S-57 SEAARE category of sea area
CAT = {1: "sand", 2: "shoal", 3: "bank", 4: "shelf", 5: "deep channel", 6: "enclosed bay", 7: "open bay"}


def field(f, name):
    i = f.GetFieldIndex(name)
    return f.GetField(i) if i >= 0 else None


def main():
    os.makedirs(WORK, exist_ok=True)
    zp = os.path.join(WORK, "WA_ENCs.zip")
    if not os.path.exists(zp):
        urllib.request.urlretrieve(ZIP, zp + ".part")
        os.replace(zp + ".part", zp)
    encdir = os.path.join(WORK, "enc_dl")
    if not os.path.isdir(encdir):
        zipfile.ZipFile(zp).extractall(encdir)
    gdal.SetConfigOption("OGR_S57_OPTIONS", "RETURN_PRIMITIVES=OFF,SPLIT_MULTIPOINT=ON,UPDATES=APPLY")
    features, cells = [], []
    for path in sorted(glob.glob(os.path.join(encdir, "**", "*.000"), recursive=True)):
        cell = os.path.basename(path)[:-4]
        ds = ogr.Open(path)
        cov = ds.GetLayerByName("M_COVR")
        if cov is None:
            continue
        w, e, s, n = cov.GetExtent()
        if e < AREA[0] or w > AREA[2] or n < AREA[1] or s > AREA[3]:
            continue
        ed = ds.GetLayerByName("DSID").GetNextFeature()
        cells.append({"cell": cell, "edition": field(ed, "DSID_EDTN"), "update": field(ed, "DSID_UPDN"), "applied": field(ed, "DSID_UADT")})
        lyr = ds.GetLayerByName("SEAARE")
        if lyr is None:
            continue
        for f in lyr:
            name = (field(f, "OBJNAM") or field(f, "INFORM") or "").strip()
            g = f.GetGeometryRef()
            if not name or g is None or g.GetDimension() != 2:
                continue
            g = g.SimplifyPreserveTopology(0.00004)  # about 4 m: drops digitizing noise, keeps the charted shape
            polys = [g] if ogr.GT_Flatten(g.GetGeometryType()) == ogr.wkbPolygon else [p for p in g if ogr.GT_Flatten(p.GetGeometryType()) == ogr.wkbPolygon]
            for part in polys:
                w, e, s, n = part.GetEnvelope()
                if e < AREA[0] or w > AREA[2] or n < AREA[1] or s > AREA[3]:
                    continue
                rings = [part.GetGeometryRef(i) for i in range(part.GetGeometryCount())]  # the outer ring first
                coords = [[[round(p[0], 6), round(p[1], 6)] for p in ring.GetPoints()] for ring in rings]
                features.append({"type": "Feature", "properties": {"name": name, "cat": field(f, "SEAARE"), "cell": cell, "scale_band": int(cell[2])},
                                 "geometry": {"type": "Polygon", "coordinates": coords}})
    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, "seaareas.geojson"), "w", encoding="utf-8") as fh:
        json.dump({"type": "FeatureCollection", "features": features}, fh, ensure_ascii=False, separators=(",", ":"))
        fh.write("\n")
    meta = {"generated": dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z"), "source": ZIP,
            "license": "NOAA ENC data, US government, public domain", "feature_count": len(features), "categories": CAT, "cells": cells}
    with open(os.path.join(OUT, "seaareas.meta.json"), "w", encoding="utf-8") as fh:
        json.dump(meta, fh, indent=1)
        fh.write("\n")
    print(f"enc_seaareas: {len(features)} sea-area polygons from {len(cells)} cells -> {os.path.relpath(OUT, ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
