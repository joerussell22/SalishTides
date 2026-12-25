#!/usr/bin/env python3
"""Write data/enc/seaareas.geojson: the named sea areas (S-57 SEAARE) of NOAA's Washington ENCs that touch
the SalishTides area, one feature per charted name. data/enc/seaareas.meta.json lists the cells it came
from and the charted names that have no polygon.

Why: a hole's outline is the charted feature first ("Midchannel Bank" is a named sea area on the ENC) and
BlueTopo ground only where the chart has no such name. The footprint tool and its test read this file
offline.

Rule: a chart splits a bank along its cell limits, so every polygon carrying one name inside one scale
band is unioned first. The feature then keeps the largest scale band in which the unioned area is at
least 90% of the largest (a band whose cells cover only part of a bank loses), simplified to about 10 m.
A name whose record carries no closed polygon (a label point, or an area whose boundary does not close
inside the cell) goes to names_without_polygon instead: the chart knows the name but draws no line.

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
SIMPLIFY, MOST = 0.0001, 0.9  # degrees (about 10 m); share of the largest area a band must keep
# S-57 category of sea area (CATSEA), and what a record with no polygon is (PRIM)
CAT = {1: "sand", 2: "shoal", 3: "bank", 4: "shelf", 5: "deep channel", 6: "enclosed bay", 7: "open bay"}
NOPOLY = {1: "label point: the chart names it but draws no line", 2: "a line, not an area",
          3: "boundary edges do not close inside the cell"}


def field(f, name):
    i = f.GetFieldIndex(name)
    return f.GetField(i) if i >= 0 else None


def parts(g):
    """The polygon parts of an area geometry."""
    if ogr.GT_Flatten(g.GetGeometryType()) == ogr.wkbPolygon:
        return [g]
    return [p for p in g if ogr.GT_Flatten(p.GetGeometryType()) == ogr.wkbPolygon]


def rings(part):
    return [[[round(p[0], 6), round(p[1], 6)] for p in part.GetGeometryRef(i).GetPoints()] for i in range(part.GetGeometryCount())]


def overlaps(part):
    w, e, s, n = part.GetEnvelope()
    return not (e < AREA[0] or w > AREA[2] or n < AREA[1] or s > AREA[3])


def read(encdir):
    """({(name, band): [polygons]}, {(name, band): {cells}}, {name: category}, {name: {why, cells}}, [cell records])."""
    pieces, cells_of, cats, missing, cells = {}, {}, {}, {}, []
    gdal.SetConfigOption("OGR_S57_OPTIONS", "RETURN_PRIMITIVES=OFF,SPLIT_MULTIPOINT=ON,UPDATES=APPLY")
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
        band = int(cell[2])
        for f in lyr:
            name = (field(f, "OBJNAM") or field(f, "INFORM") or "").strip()
            if not name:
                continue
            g = f.GetGeometryRef()
            if g is None or g.GetDimension() != 2:
                why = missing.setdefault(name, {"why": NOPOLY.get(field(f, "PRIM"), "no polygon in the cell"), "cells": []})
                if cell not in why["cells"]:
                    why["cells"].append(cell)
                continue
            cat = field(f, "CATSEA")  # an integer list in OGR; the first cell that gives one names the category
            if cat and name not in cats:
                cats[name] = list(cat) if isinstance(cat, (list, tuple)) else [cat]
            for part in parts(g):  # a polygon keeps its cell's memory: copy it before the layer moves on
                if overlaps(part):
                    pieces.setdefault((name, band), []).append(part.Clone())
                    cells_of.setdefault((name, band), set()).add(cell)
    return pieces, cells_of, cats, missing, cells


def merge(name, band, polys):
    """One geometry from the pieces of a name; if GEOS refuses an outline, the pieces as they are."""
    g = polys[0]
    for part in polys[1:]:
        try:
            g = g.Union(part)
        except RuntimeError as e:
            print(f"  {name} (band {band}): pieces left apart, {e}")
            multi = ogr.Geometry(ogr.wkbMultiPolygon)
            for p in polys:
                multi.AddGeometry(p)
            return multi
    return g


def feature(name, pieces, cells_of, cats):
    bands = sorted({b for n, b in pieces if n == name})
    merged = {b: merge(name, b, pieces[(name, b)]) for b in bands}
    largest = max(merged[b].GetArea() for b in bands)
    band = max(b for b in bands if merged[b].GetArea() >= MOST * largest)
    polys = parts(merged[band].SimplifyPreserveTopology(SIMPLIFY))
    one = len(polys) == 1
    return {"type": "Feature", "properties": {"name": name, "cat": cats.get(name), "scale_band": band, "cells": sorted(cells_of[(name, band)])},
            "geometry": {"type": "Polygon" if one else "MultiPolygon", "coordinates": rings(polys[0]) if one else [rings(p) for p in polys]}}


def main():
    os.makedirs(WORK, exist_ok=True)
    zp = os.path.join(WORK, "WA_ENCs.zip")
    if not os.path.exists(zp):
        urllib.request.urlretrieve(ZIP, zp + ".part")
        os.replace(zp + ".part", zp)
    encdir = os.path.join(WORK, "enc_dl")
    if not os.path.isdir(encdir):
        zipfile.ZipFile(zp).extractall(encdir)
    pieces, cells_of, cats, missing, cells = read(encdir)
    names = sorted({n for n, _ in pieces})
    features = [feature(n, pieces, cells_of, cats) for n in names]
    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, "seaareas.geojson"), "w", encoding="utf-8", newline="\n") as fh:
        json.dump({"type": "FeatureCollection", "features": features}, fh, ensure_ascii=False, separators=(",", ":"))
        fh.write("\n")
    meta = {"generated": dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z"), "source": ZIP,
            "license": "NOAA ENC data, US government, public domain", "feature_count": len(features), "categories": CAT,
            "rule": "all polygons of one name inside one scale band are unioned; the feature keeps the largest scale band whose "
                    f"area is at least {MOST:.0%} of the largest, simplified to {SIMPLIFY} degree",
            "names_without_polygon": [{"name": n, "why": missing[n]["why"], "cells": sorted(missing[n]["cells"])} for n in sorted(missing)],
            "cells": cells}
    with open(os.path.join(OUT, "seaareas.meta.json"), "w", encoding="utf-8", newline="\n") as fh:
        json.dump(meta, fh, indent=1, ensure_ascii=False)
        fh.write("\n")
    print(f"enc_seaareas: {len(features)} named sea areas ({len(missing)} charted names without a polygon) from {len(cells)} cells -> {os.path.relpath(OUT, ROOT)}")
    for n in sorted(missing):
        print(f"  no polygon: {n} ({missing[n]['why']}; {', '.join(sorted(missing[n]['cells']))})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
