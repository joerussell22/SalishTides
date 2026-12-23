#!/usr/bin/env python3
"""Draw an AREA footprint for every hole in data/hotspots/*.json (dev-time tool).

A hole is fished as an area, not a dot. For each complex and sub-hole this script
writes `footprint` (GeoJSON Polygon or MultiPolygon, lon/lat), `footprint_source`,
`footprint_method` and `footprint_area_km2` back into the dossier JSON.

How an outline is made (all geometry in UTM 10N metres):
  1. The *extent* comes from what the sources describe (the guide's oval, "within half a
     mile of the buoy", "from Mukilteo to the Shipwreck", ...). It is written below in
     SPECS as a circle, an ellipse, a corridor along a line, or a shore strip.
  2. The *depth* comes from NOAA OCS BlueTopo (the same 4 m tiles and NAVD88 -> MLLW
     separation as scripts/build_depth_bands.py, averaged to 8 m): the cells inside the
     extent whose depth is in the hole's band. Cells with BlueTopo uncertainty over 10 m
     are left out. Where BlueTopo has no data (Canadian water) the NOAA ENC depth areas
     (DEPARE) whose range overlaps the band are used instead ("chart").
  3. Cut to water with the NOAA ENC land areas, small gaps closed (40 m), specks under
     1.5 ha dropped, edges simplified ~8 m.
  4. If neither grid gives a usable outline, the extent itself, cut to water, is kept and
     marked "approximate".
Outlines that were already traced from a chart or BlueTopo by hand (KEEP) are left alone.

Needs the depth work folder (../depthwork: bluetopo_all.vrt, ref/land.gpkg, ref/enc.gpkg)
and a Python with GDAL + shapely + scipy, e.g. ../depthwork/venv/bin/python.
Usage: python scripts/build_hotspot_footprints.py [spot_id ...]
Then run scripts/build_hotspots.py.
"""
import glob
import json
import math
import os
import sys

import numpy as np
import shapely
import shapely.affinity
import shapely.geometry
import shapely.geometry.polygon
from osgeo import gdal, ogr
from shapely import wkb

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_depth_bands as bd  # noqa: E402  (shared BlueTopo reader, datum separation, projections)

gdal.UseExceptions()
ogr.UseExceptions()
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "data", "hotspots")
VRT = os.path.join(bd.WORK, "bluetopo_all.vrt")
LAND = os.path.join(bd.WORK, "ref", "land.gpkg")
ENC = os.path.join(bd.WORK, "ref", "enc.gpkg")
NMM = 1852.0
RES = 8
CLOSE_M = 40
MIN_PART_M2 = 15000
SIMPLIFY_M = 8

# Outlines already traced from NOAA ENC sea-area polygons or BlueTopo, checked by hand.
# (Possession, Racetrack and Midchannel were traced by hand on the old 16 m grid; they are
# re-traced below on the 8 m grid with the same band, clip box and "connected" rule.)
KEEP = {"dallas-bank", "eastern-bank", "mcarthur-bank", "partridge-bank", "swiftsure-bank", "toliva-shoal"}

# extent: ("circle", lon, lat, r_nm) | ("ellipse", lon, lat, a_nm, b_nm, bearing_deg)
#         ("line", [[lon, lat], ...], half_width_nm) | ("strip", south, north, west, east, max_nm_from_shore, [lon, lat] of a point on that shore)
#         ("parent", extent) = the parent's footprint inside that extent
# band: [min_ft, max_ft] (None = the hole's prime band, then the parent's)
# why: the plain-words extent, quoted in footprint_source
SPECS = {
    "possession-point": dict(ext=("box", 47.858, 47.915, -122.465, -122.385), band=[18, 120], seed=[-122.420, 47.893],
                             why="the bar (beach and shallows left out) connected to the bar top, clipped to 47.858-47.915 N, 122.465-122.385 W (straight edges are the clip box)"),
    "racetrack": dict(ext=("box", 48.024, 48.052, -122.370, -122.325), band=[18, 150], seed=[-122.341, 48.038],
                      why="the ridge crown between Hat Island and Camano Head, clipped to 48.024-48.052 N, 122.370-122.325 W"),
    "midchannel-bank": dict(ext=("box", 48.10, 48.16, -122.76, -122.67), band=[18, 120], seed=[-122.711, 48.125],
                            why="the bank north of Marrowstone Island, clipped to 48.10-48.16 N, 122.76-122.67 W"),
    "admiralty-bay": dict(ext=("circle", -122.637419, 48.143078, 0.75), why="the outer (southwest) edge of Admiralty Bay that WDFW lists, within 0.75 nm of the ENC sounding"),
    "center-reef": dict(ext=("circle", -123.16168, 48.63611, 0.4), why="the slopes within 0.4 nm of the charted Center Reef"),
    "constance-bank": dict(ext=("circle", -123.3596, 48.3424, 1.1), why="the slopes of the charted bank (about 2 miles long), within 1.1 nm of its ENC label point"),
    "davidson-rock": dict(ext=("circle", -122.81226, 48.41365, 0.4), why="the water within 0.4 nm of the charted rock"),
    "deception-pass-burrows-allan": dict(ext=("ellipse", -122.700, 48.4735, 1.5, 0.9, 0), why="the rocky edges around Burrows and Allan islands"),
    "deception-biz-point": dict(ext=("circle", -122.673371, 48.445047, 0.5), why="both sides of Biz Point, within 0.5 nm"),
    "double-bluff": dict(ext=("ellipse", -122.535, 47.962, 0.75, 0.45, 80), why="the drop-off from just south of Double Bluff east toward Useless Bay"),
    "foulweather-bluff": dict(ext=("line", [[-122.5944, 47.9404], [-122.5950, 47.9320]], 0.25), why="the drift from just east of the Foulweather Bluff buoy about half a mile south"),
    "freshwater-bay": dict(ext=("circle", -123.634081, 48.167118, 1.5), why="the water 1-1.5 nm off the mouth of Freshwater Bay"),
    "green-point-port-angeles": dict(ext=("circle", -123.277737, 48.142801, 1.5), why="the flats off Green Point, out to the 30-fathom line"),
    "hein-bank": dict(ext=("circle", -123.03645, 48.367071, 1.2), why="the edges of Hein Bank around the lighted buoy"),
    "hein-bank-west-edge": dict(ext=("line", [[-123.058467, 48.35855], [-123.076200, 48.334767]], 0.3), why="the guide's oval along Hein's west edge, from 48°21.513'N 123°03.508'W south to 48°20.086'N 123°04.572'W"),
    "middle-bank": dict(ext=("line", [[-123.128717, 48.40447], [-123.112533, 48.426317]], 0.3), why="the guide's oval on Middle Bank, from 48°24.268'N 123°07.723'W toward 48°25.579'N 123°06.752'W"),
    "hoko-flats": dict(ext=("ellipse", -124.371611, 48.299136, 1.8, 1.0, 100), why="the flats west-northwest of the Hoko River mouth toward the Sekiu River"),
    "jefferson-head": dict(ext=("ellipse", -122.470, 47.752, 1.3, 0.6, 165), band=[90, 150], why="the shelf from President Point south around Point Jefferson, out to the 150 ft line"),
    "lawson-reef": dict(ext=("circle", -122.71643, 48.40074, 0.4), why="the water within 0.4 nm of the charted reef"),
    "midchannel-ebb-start": dict(ext=("parent", ("circle", -122.687767, 48.112783, 0.3)), why="the bank within 0.3 nm of the guide's ebb-start point"),
    "midchannel-last-hour": dict(ext=("parent", ("circle", -122.734633, 48.137117, 0.3)), why="the bank within 0.3 nm of the guide's last-hour point"),
    "mutiny-bay": dict(ext=("circle", -122.564679, 47.989419, 0.75), why="the outer edge of Mutiny Bay that WDFW lists"),
    "pillar-point-ridges": dict(ext=("circle", -124.089891, 48.215025, 2.0), why="the ridges within 2 nm of Pillar Point (WDFW also names Kydaka Point and Clallam Bay)"),
    "point-no-point": dict(ext=("strip", 47.876, 47.916, -122.540, -122.495, 0.55, [-122.5350, 47.8950]), why="the shelf from the point south along shore toward Pilot Point"),
    "possession-east-bar": dict(ext=("line", [[-122.4010, 47.8960], [-122.4015, 47.8820]], 0.25), why="the bar's east edge just south of the Possession Point buoy"),
    "possession-tin-shed-drift": dict(ext=("circle", -122.4375, 47.872, 0.35), why="the oval on the guide's Tin Shed Drift map"),
    "possession-bait-box-hole": dict(ext=("strip", 47.899, 47.922, -122.395, -122.355, 0.3, [-122.3850, 47.9120]), why="the east shore of Whidbey from Possession Point north to the old bait company, within a few hundred yards of the beach"),
    "possession-scatchet-head": dict(ext=("circle", -122.438287, 47.90819, 0.3), why="the bar near the Scatchet Head buoy"),
    "smith-island-bank": dict(ext=("ellipse", -122.8432, 48.3135, 1.6, 0.9, 90), why="the drop-offs south and west of Smith Island"),
    "tacoma-narrows-titlow": dict(ext=("strip", 47.243, 47.260, -122.558, -122.545, 0.15, [-122.5450, 47.2490]), why="the rock-wall shore at Titlow Park south of the bridges"),
    # Mukilteo to the Shipwreck: the John's Sporting Goods oval lies 0.15-0.45 nm off the mainland
    # from just south of the Mukilteo ferry dock to the Shipwreck; the wreck sits where the
    # WDFW 8-2 / 9 line comes ashore. Shore-side edge = the 30 ft line; offshore edge = 0.55 nm.
    "the-shipwreck": dict(ext=("strip", 47.886, 47.902, -122.365, -122.300, 0.55, [-122.2950, 47.9200]), band=[30, 1000],
                          why="the mainland shore about half a mile either side of the wreck where the 8-2 / 9 line comes ashore, from the 30 ft line out to 0.55 nm off the beach (approximate: the guide only sketches the oval, so the ends and the offshore edge are not exact)"),
    "humpy-hollow": dict(ext=("strip", 47.902, 47.946, -122.360, -122.290, 0.55, [-122.2950, 47.9200]), band=[30, 1000],
                         why="the John's Sporting Goods oval from just south of the Mukilteo ferry dock to the Shipwreck, from the 30 ft line out to 0.55 nm off the beach (approximate: the guide only sketches the oval, so the ends and the offshore edge are not exact)"),
    "shipwreck-humpy-hollow": dict(ext=("strip", 47.886, 47.946, -122.365, -122.290, 0.55, [-122.2950, 47.9200]), band=[30, 1000],
                                   why="the mainland shore from the Shipwreck north to just south of the Mukilteo ferry dock, from the 30 ft line out to 0.55 nm off the beach (approximate: the guide only sketches the oval, so the ends and the offshore edge are not exact)"),
}


def P(lon, lat):
    return bd.LL2UTM.TransformPoint(lon, lat)[:2]


_land = None


def land_near(geom):
    ds = ogr.Open(LAND)
    ly = ds.GetLayer(0)
    x0, y0, x1, y1 = geom.bounds
    ly.SetSpatialFilterRect(x0 - 3000, y0 - 3000, x1 + 3000, y1 + 3000)
    parts = [shapely.make_valid(wkb.loads(bytes(f.GetGeometryRef().ExportToWkb()))) for f in ly]
    return shapely.union_all(parts) if parts else shapely.Polygon()


def extent(spec, parent_fp):
    k = spec[0]
    if k == "circle":
        return shapely.Point(P(spec[1], spec[2])).buffer(spec[3] * NMM, 64)
    if k == "ellipse":
        _, lon, lat, a, b, brg = spec
        c = shapely.Point(P(lon, lat)).buffer(1.0, 64)
        e = shapely.affinity.scale(c, b * NMM, a * NMM)  # a along north before rotation
        return shapely.affinity.rotate(e, -brg, origin=P(lon, lat))
    if k == "box":
        _, s, n, w, e = spec
        return bd.ll_box_utm((w, s, e, n), 20)
    if k == "line":
        return shapely.LineString([P(*p) for p in spec[1]]).buffer(spec[2] * NMM, 32)
    if k == "strip":
        _, s, n, w, e, d, seed = spec
        box = bd.ll_box_utm((w, s, e, n), 20)
        sp = shapely.Point(P(*seed))
        shore = [g for g in shapely.get_parts(land_near(box)) if g.distance(sp) < 300]  # only the shore the sources name
        return shapely.intersection(box, shapely.buffer(shapely.union_all(shore), d * NMM, quad_segs=32))
    if k == "parent":
        return shapely.intersection(extent(spec[1], None), parent_fp) if parent_fp is not None else extent(spec[1], None)
    raise ValueError(k)


def grid(region, lonlat):
    """BlueTopo depth (ft below MLLW) on an 8 m grid around region; NaN where no data / too uncertain."""
    x0, y0, x1, y1 = region.bounds
    x0, y0 = math.floor(x0 / RES) * RES - 4 * RES, math.floor(y0 / RES) * RES - 4 * RES
    x1, y1 = math.ceil(x1 / RES) * RES + 4 * RES, math.ceil(y1 / RES) * RES + 4 * RES
    z, unc, gt = bd.read_block(VRT, x0, y0, x1, y1, RES)
    if z is None:
        return None, None
    sep = float(bd.datum_sep()(np.array([lonlat[0]]), np.array([lonlat[1]]))[0])
    d = (-(z + sep) * bd.M2FT).astype("float32")
    d[np.isfinite(unc) & (unc > bd.MAX_UNC_M)] = np.nan
    return d, gt


def polygonize(mask, gt):
    drv = gdal.GetDriverByName("MEM")
    r = drv.Create("", mask.shape[1], mask.shape[0], 1, gdal.GDT_Byte)
    r.SetGeoTransform(gt)
    r.GetRasterBand(1).WriteArray(mask.astype("uint8"))
    vd = ogr.GetDriverByName("Memory").CreateDataSource("m")
    ly = vd.CreateLayer("p", None, ogr.wkbPolygon)
    ly.CreateField(ogr.FieldDefn("v", ogr.OFTInteger))
    gdal.Polygonize(r.GetRasterBand(1), r.GetRasterBand(1), ly, 0)
    out = [wkb.loads(bytes(f.GetGeometryRef().ExportToWkb())) for f in ly if f.GetField("v") == 1]
    return shapely.union_all(out) if out else shapely.Polygon()


def enc_band(region, lo, hi):
    ds = ogr.Open(ENC)
    ly = ds.GetLayerByName("depare")
    ly.SetSpatialFilterRect(*region.bounds)
    lo_m, hi_m = lo / bd.M2FT, hi / bd.M2FT
    parts = []
    for f in ly:
        v1, v2 = f.GetField("v1"), f.GetField("v2")
        if v1 is None:
            continue
        v2 = v2 if v2 is not None else 9999
        # depth areas that lie (mostly) inside the band; a wide area such as 18-37 m is left
        # out of a 100-300 ft band, so the shallow top of a bank is not drawn as its slope
        if v1 >= lo_m * 0.6 and v2 <= hi_m * 1.15 and v1 < hi_m and v2 > lo_m:
            parts.append(shapely.make_valid(wkb.loads(bytes(f.GetGeometryRef().ExportToWkb()))))
    return shapely.union_all(parts) if parts else shapely.Polygon()


def tidy(g, point, connected=False):
    g = shapely.make_valid(g)
    g = shapely.buffer(shapely.buffer(g, CLOSE_M, quad_segs=8), -CLOSE_M, quad_segs=8)
    parts = [p for p in shapely.get_parts(g) if p.geom_type == "Polygon"]
    if not parts:
        return shapely.Polygon()
    big = max(p.area for p in parts)
    keep = [p for p in parts if p.area >= max(MIN_PART_M2, 0.04 * big)]
    if connected:  # only the part that holds the seed (or the nearest one)
        keep = [min(parts, key=lambda p: p.distance(shapely.Point(point)))]
    keep.sort(key=lambda p: -p.area)
    keep = keep[:5]
    pt = shapely.Point(point)
    if not any(p.distance(pt) < 1 for p in keep):  # make sure the part the hole sits in (or nearest) is there
        near = min(parts, key=lambda p: p.distance(pt))
        if near.area >= 2000 and near not in keep:
            keep.append(near)
    out = []
    for p in keep:
        holes = [r for r in p.interiors if shapely.Polygon(r).area >= 2 * MIN_PART_M2]
        out.append(shapely.Polygon(p.exterior, holes))
    g = shapely.simplify(shapely.union_all(out), SIMPLIFY_M, preserve_topology=True)
    return shapely.make_valid(g)


def to_geojson(g):
    ll = bd.to_ll(g)
    ll = shapely.transform(ll, lambda xy: np.round(xy, 6))
    ll = shapely.make_valid(ll)
    polys = [p for p in shapely.get_parts(ll) if p.geom_type == "Polygon" and not p.is_empty]
    rings = lambda p: [[list(c) for c in shapely.geometry.polygon.orient(p, 1.0).exterior.coords]] + \
        [[list(c) for c in r.coords] for r in shapely.geometry.polygon.orient(p, 1.0).interiors]
    if len(polys) == 1:
        return {"type": "Polygon", "coordinates": rings(polys[0])}
    return {"type": "MultiPolygon", "coordinates": [rings(p) for p in polys]}


def depth_stats(g, d, gt):
    if d is None:
        return None
    ys, xs = np.nonzero(np.isfinite(d))
    cx, cy = gt[0] + (xs + 0.5) * gt[1], gt[3] + (ys + 0.5) * gt[5]
    inside = shapely.contains_xy(g, cx, cy)
    v = d[ys[inside], xs[inside]]
    if v.size < 20:
        return None
    return [int(round(float(np.percentile(v, 5)))), int(round(float(np.percentile(v, 95))))]


def band_of(h, parent):
    b = h.get("prime_depth_band_ft_mllw") or (parent or {}).get("prime_depth_band_ft_mllw")
    return list(b) if b else None


def make(h, parent, parent_fp_utm):
    sid = h["spot_id"]
    sp = SPECS.get(sid)
    if not sp:
        return None
    region = extent(sp["ext"], parent_fp_utm)
    land = land_near(region)
    region = shapely.difference(region, land)
    band = sp.get("band") or band_of(h, parent)
    lonlat = (h["lon"], h["lat"])
    pt = P(*lonlat)
    method, fp, d, gt, how = None, None, None, None, ""
    if sp["ext"][0] == "parent" and parent_fp_utm is not None:
        fp = tidy(region, pt)
        method = (parent or {}).get("footprint_method") or "bathymetry"
        how = (parent or {}).get("footprint_source", "the complex's outline")
        how = "Part of the complex outline (" + how.rstrip(".") + ")"
        d, gt = grid(region, lonlat)
    else:
        d, gt = grid(region, lonlat)
        cover = 0.0
        if d is not None:
            ys, xs = np.nonzero(np.isfinite(d))
            cx, cy = gt[0] + (xs + 0.5) * gt[1], gt[3] + (ys + 0.5) * gt[5]
            cover = shapely.contains_xy(region, cx, cy).sum() * RES * RES / max(region.area, 1)
        if band and d is not None and cover > 0.6:
            m = np.isfinite(d) & (d >= band[0]) & (d <= band[1])
            seed = P(*sp["seed"]) if sp.get("seed") else pt
            fp = tidy(shapely.intersection(polygonize(m, gt), region), seed, connected=bool(sp.get("seed")))
            method = "bathymetry"
            hi = "" if band[1] >= 1000 else "-" + str(band[1])
            how = ("NOAA OCS BlueTopo (8 m, feet below MLLW, SalishTides build): water " +
                   (str(band[0]) + hi + " ft" if hi else "deeper than " + str(band[0]) + " ft"))
        elif band:
            fp = tidy(shapely.intersection(enc_band(region, band[0], band[1]), region), pt)
            method = "chart"
            if fp.area > 0.85 * region.area:  # the chart's depth areas are coarser than the extent: no real outline
                fp = None
            how = "NOAA ENC depth areas (DEPARE) overlapping " + str(band[0]) + "-" + str(band[1]) + " ft (BlueTopo has no data here)"
            d = None
        if fp is None or fp.is_empty or fp.area < 0.02e6:
            fp = tidy(region, pt)
            method = "approximate"
            how = "Approximate area: no depth grid gives a clean outline here"
            d, gt = grid(region, lonlat) if d is None else (d, gt)
    if fp.is_empty:
        return None
    src = how + ", in the area the sources describe: " + sp["why"] + "; cut to water with the NOAA ENC shoreline."
    if method == "approximate":
        src = "Approximate area: " + sp["why"] + ", cut to water with the NOAA ENC shoreline. Not traced from depths."
    gj = to_geojson(fp)
    st = depth_stats(fp, d, gt) if d is not None else None
    if st:
        src += " BlueTopo depths inside: about " + str(st[0]) + "-" + str(st[1]) + " ft (5th-95th percentile)."
    return fp, {"footprint": gj, "footprint_source": src, "footprint_method": method,
                "footprint_area_km2": round(fp.area / 1e6, 2), "footprint_depth_ft": st}


def utm_of(gj):
    if not gj:
        return None
    g = shapely.geometry.shape(gj)
    return shapely.transform(g, lambda xy: np.array([P(x, y) for x, y in xy]))


def main(only):
    report = []
    for path in sorted(glob.glob(os.path.join(SRC, "*.json"))):
        d = json.load(open(path, encoding="utf-8"))
        changed = False
        top_fp = utm_of(d.get("footprint")) if d["spot_id"] in KEEP else None
        if d["spot_id"] not in KEEP and (not only or d["spot_id"] in only):
            r = make(d, None, None)
            if r:
                top_fp = r[0]
                d.update(r[1])
                changed = True
        elif d["spot_id"] in KEEP and d.get("footprint"):
            if not d.get("footprint_method"):
                d["footprint_method"] = "bathymetry" if "BlueTopo" in str(d.get("footprint_source")) else "chart"
                changed = True
            if top_fp is not None:
                d["footprint_area_km2"] = round(top_fp.area / 1e6, 2)
                changed = True
        for h in d.get("sub_holes") or []:
            if only and h["spot_id"] not in only and d["spot_id"] not in only:
                continue
            r = make(h, d, top_fp)
            if r:
                h.update(r[1])
                changed = True
        if changed:
            with open(path, "w", encoding="utf-8") as fh:
                json.dump(d, fh, ensure_ascii=False, indent=2)
                fh.write("\n")
        for h in [d] + (d.get("sub_holes") or []):
            report.append((h["spot_id"], h.get("footprint_method"), h.get("footprint_area_km2"), h.get("footprint_depth_ft")))
    for r in report:
        print("%-30s %-12s %8s km2  %s" % r)


if __name__ == "__main__":
    main(set(sys.argv[1:]))
