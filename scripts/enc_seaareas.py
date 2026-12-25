#!/usr/bin/env python3
"""Write data/enc/seaareas.geojson: the named sea areas (S-57 SEAARE) of NOAA's Washington ENCs that touch
the SalishTides area, one feature per charted name. data/enc/seaareas.meta.json lists the cells it came
from, the category codes it uses, and the charted names that have no polygon.

Why: a hole's outline is the charted feature first ("Midchannel Bank" is a named sea area on the ENC) and
BlueTopo ground only where the chart has no such name. The footprint tool and its test read this file
offline.

Rule: the chart draws a feature at several scales and splits it along its cell limits. Inside one scale
band every polygon carrying the name is unioned (pieces under about 20 m apart are joined), so the pieces
come back as one outline. The feature then
takes the largest scale band that is whole: a band loses only when its outline still shows a cell limit
(an exact meridian or parallel, 100 m or more) with the coastal chart's polygon of the same name lying
just beyond it. So a reef keeps the precise outline of its largest-scale chart, and a feature the
large-scale cells cut short falls back to the chart that draws all of it. Result simplified to about 10 m.
A name with no closed polygon (a label point, an area whose edges do not close, or a record OGR builds
nothing from) goes to names_without_polygon: the chart knows the name but draws no line for it.

Dev-time tool. It needs GDAL's Python bindings, because OGR reads S-57 and applies each cell's update
files, so it runs on GitHub Actions (.github/workflows/enc_seaareas.yml) rather than on a plain
Python. Download the artifact and commit both files.
Source: https://charts.noaa.gov/ENCs/WA_ENCs.zip (NOAA Office of Coast Survey, public domain).
Usage: python3 scripts/enc_seaareas.py   (DEPTHWORK env var names the download cache folder)
"""
import datetime as dt
import glob
import json
import math
import os
import re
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
SIMPLIFY, LIMIT, BEYOND = 0.0001, 100.0, 50.0  # degrees (about 10 m); metres: shortest cell limit, how far beyond it the coastal polygon must reach
BRIDGE, NEAR = 0.0001, 0.5  # degrees: joins pieces of one name under about 20 m apart; how far outside the area a name still gets a line in the meta
SAME = {"mcarthurbank": "mcarthur bank"}  # one feature the chart spells two ways: the name in small letters without spaces
# S-57 category of sea area (CATSEA), values 1-54 in order (IHO S-57 Appendix A, chapter 2)
CAT = tuple(s.strip() for s in (
    "sea area in general, gat, bank, deep, bay, trench, basin, mud flats, reef, ledge, canyon, narrows, shoal, knoll, ridge, "
    "seamount, pinnacle, abyssal plain, plateau, spur, shelf, trough, saddle, abyssal hills, apron, archipelagic apron, borderland, "
    "continental margin, continental rise, escarpment, fan, fracture zone, gap, guyot, hill, hole, levee, median valley, moat, "
    "mountains, peak, province, rise, sea channel, seamount chain, shelf-edge, sill, slope, terrace, valley, canal, lake, river, "
    "reach").split(","))
# what a record with no polygon is (PRIM)
NOPOLY = {1: "label point: the chart names it but draws no line", 2: "a line, not an area",
          3: "boundary edges do not close inside the cell"}
assert len(CAT) == 54, len(CAT)


def key(name):
    low = name.lower()
    return SAME.get("".join(low.split()), low)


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


def overlaps(part, pad=0.0):
    w, e, s, n = part.GetEnvelope()
    return not (e < AREA[0] - pad or w > AREA[2] + pad or n < AREA[1] - pad or s > AREA[3] + pad)


def raw_names(path):
    """The names in a cell's sea-area records, read straight from the file (ISO 8211 records; NOAA writes
    its integers small-end), so a record that OGR builds no feature from is still noticed."""
    with open(path, "rb") as fh:
        raw = fh.read()
    out, pos = set(), 0
    while pos + 24 <= len(raw) and raw[pos:pos + 5].isdigit():
        n = int(raw[pos:pos + 5])
        if n < 24 or pos + n > len(raw):
            break
        rec, pos = raw[pos:pos + n], pos + n
        base = int(rec[12:17])
        lt, lp, lg = rec[20] - 48, rec[21] - 48, rec[23] - 48  # sizes in the directory: field length, field position, tag
        fields, p = {}, 24
        while p + lt + lp + lg <= base and rec[p:p + lg].strip():
            tag, ln = rec[p:p + lg], int(rec[p + lg:p + lg + lt])
            fields[tag] = rec[base + int(rec[p + lg + lt:p + lg + lt + lp]):][:ln]
            p += lt + lp + lg
        frid, attf = fields.get(b"FRID", b""), fields.get(b"ATTF", b"")
        if len(frid) >= 9 and frid[7:9] == bytes([119, 0]):  # object class 119, SEAARE
            out |= {m.decode("utf-8", "replace").strip() for m in re.findall(b"t\x00([^\x1f\x1e]+)\x1f", attf)}
    return out


def note(missing, name, why, cell):
    m = missing.setdefault(name, {"why": why, "cells": []})
    if cell not in m["cells"]:
        m["cells"].append(cell)


def read(encdir):
    """({(key, band): [polygons]}, {(key, band): {cells}}, {key: spelling}, {key: [category]},
    {name: {why, cells}}, [cell records])."""
    pieces, cells_of, areas, cats, missing, cells = {}, {}, {}, {}, {}, []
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
        lyr, band, seen = ds.GetLayerByName("SEAARE"), int(cell[2]), set()
        for f in lyr or []:
            name = (field(f, "OBJNAM") or field(f, "INFORM") or "").strip()
            if not name:
                continue
            seen.add(name)
            g = f.GetGeometryRef()
            if g is None or g.GetDimension() != 2:
                note(missing, name, NOPOLY.get(field(f, "PRIM"), "no polygon in the cell"), cell)
                continue
            k = key(name)
            cat = field(f, "CATSEA")  # an integer list in OGR; the first cell that gives one names the category
            if cat and k not in cats:
                cats[k] = list(cat) if isinstance(cat, (list, tuple)) else [cat]
            polys = parts(g)
            for part in polys:  # a polygon keeps its cell's memory: copy it before the layer moves on
                if overlaps(part):
                    pieces.setdefault((k, band), []).append(part.Clone())
                    cells_of.setdefault((k, band), set()).add(cell)
                    areas[(k, name)] = areas.get((k, name), 0.0) + part.GetArea()
            if polys and not any(overlaps(p) for p in polys) and any(overlaps(p, NEAR) for p in polys):
                note(missing, name, "its polygon does not reach the area", cell)
                print(f"  {name} ({cell}): " + "; ".join(f"{g.GetGeometryName()} of area {p.GetArea():.3g}, envelope {tuple(round(v, 4) for v in p.GetEnvelope())}" for p in polys[:3]))
        for name in raw_names(path) - seen:
            note(missing, name, "OGR builds no feature for its record", cell)
    spell = {k: max((n for kk, n in areas if kk == k), key=lambda n: areas[(k, n)]) for k in {kk for kk, _ in areas}}
    return pieces, cells_of, spell, cats, missing, cells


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
    if len(parts(g)) > 1:  # pieces of one name a few metres apart are one feature drawn in two strokes
        g = g.Buffer(BRIDGE).Buffer(-BRIDGE)
    return g


def point(x, y):
    return ogr.CreateGeometryFromWkt(f"POINT ({x:.9f} {y:.9f})")


def cut(g, coastal):
    """Does g still show a cell limit: an exact meridian or parallel edge of LIMIT metres or more, with the
    coastal chart's polygon lying BEYOND metres past it?"""
    for part in parts(g):
        for i in range(part.GetGeometryCount()):
            pts = part.GetGeometryRef(i).GetPoints()
            for (ax, ay), (bx, by) in zip(pts, pts[1:]):
                step = 111320.0 * math.cos(math.radians(ay))
                if abs(bx - ax) < 1e-6:  # a meridian
                    length, (dx, dy) = abs(by - ay) * 111320.0, (BEYOND / step, 0.0)
                elif abs(by - ay) < 1e-6:  # a parallel
                    length, (dx, dy) = abs(bx - ax) * step, (0.0, BEYOND / 111320.0)
                else:
                    continue
                if length < LIMIT:
                    continue
                for sign in (1, -1):
                    probe = point((ax + bx) / 2 + sign * dx, (ay + by) / 2 + sign * dy)
                    try:
                        if not g.Contains(probe) and coastal.Contains(probe):
                            return True
                    except RuntimeError:  # an outline GEOS will not judge
                        return False
    return False


def feature(k, pieces, cells_of, spell, cats):
    bands = sorted({b for n, b in pieces if n == k})
    merged = {b: merge(k, b, pieces[(k, b)]) for b in bands}
    coastal = merged[min(bands)]
    band = next((b for b in sorted(bands, reverse=True) if b == min(bands) or not cut(merged[b], coastal)), None)
    if band is None:  # every band shows a cell limit: the one with the most ground
        band = max(bands, key=lambda b: merged[b].GetArea())
    elif band != max(bands):
        print(f"  {spell[k]}: band {max(bands)} is cut by a cell limit, band {band} kept")
    polys = parts(merged[band].SimplifyPreserveTopology(SIMPLIFY))
    if not polys:
        return None  # a union that left nothing but lines
    one = len(polys) == 1
    return {"type": "Feature", "properties": {"name": spell[k], "cat": cats.get(k), "scale_band": band, "cells": sorted(cells_of[(k, band)])},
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
    pieces, cells_of, spell, cats, missing, cells = read(encdir)
    names = sorted({n for n, _ in pieces}, key=lambda k: spell[k].lower())
    features = []
    for k in names:
        f = feature(k, pieces, cells_of, spell, cats)
        if f:
            features.append(f)
        else:
            note(missing, spell[k], "its polygon is empty", ", ".join(sorted({c for (n, _), cs in cells_of.items() if n == k for c in cs})))
    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, "seaareas.geojson"), "w", encoding="utf-8", newline="\n") as fh:
        json.dump({"type": "FeatureCollection", "features": features}, fh, ensure_ascii=False, separators=(",", ":"))
        fh.write("\n")
    meta = {"generated": dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z"), "source": ZIP,
            "license": "NOAA ENC data, US government, public domain", "feature_count": len(features),
            "rule": "inside one scale band every polygon of a name is unioned (pieces under about 20 m apart are joined); the feature takes the largest scale band whose outline "
                    f"shows no cell limit (an exact meridian or parallel of {LIMIT:.0f} m or more with the coastal chart's polygon "
                    f"beyond it); simplified to {SIMPLIFY} degree",
            "categories": {str(c): CAT[c - 1] for c in sorted({c for v in cats.values() for c in v})},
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
