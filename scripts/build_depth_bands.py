#!/usr/bin/env python3
"""Build the SalishTides depth-band vector tiles from NOAA BlueTopo, clipped to the NOAA chart shoreline.

Output: site/tiles/depth_bands.pmtiles (PMTiles v3, zoom 8-15, layers `bands` and `contours`), two regions:
    sound   Marine Areas 9-11 (Admiralty Inlet south to Tacoma), -122.80..-122.25 W, 47.25..48.20 N
    strait  Marine Areas 4-8 east of -124.80: Strait of Juan de Fuca, San Juans, Rosario Strait,
            Bellingham Bay, Skagit/Saratoga (-124.80..-122.20 W, 47.95..48.85 N, minus the sound box).
            US waters only: BlueTopo has no Canadian data.

Method (all distances in metres, UTM 10N / EPSG:26910):
 1. BlueTopo 4 m GeoTIFFs (NOAA OCS, public S3 bucket noaa-ocs-nationalbathymetry-pds) are
    downloaded once into the work folder and mosaicked.
 2. Each 8 m cell is the plain mean of the valid native 4 m cells under it (2x2, grid aligned
    to the 4 m grid, so no resampling shift). Processed in 16 km chunks with overlap.
 3. NAVD88 -> MLLW: the BlueTopo tiles here are delivered in NAVD88. We add the
    NAVD88-minus-MLLW separation from NOAA CO-OPS tidal benchmarks (epoch 1983-2001),
    interpolated linearly between stations (Delaunay triangles; nearest station outside).
    depth_ft_below_MLLW = -(elev_NAVD88_m + sep_m) * 3.28084
 4. Band polygons come straight from marching-squares contours of that grid at
    0/30/60/90/120/200/300/400 ft (GDAL contour, polygon mode), so every band edge is the
    interpolated MLLW depth line, and the contour lines are the same edges.
    Cells where BlueTopo's own uncertainty is over 10 m (more than a band; interpolated filler,
    mostly on the Canadian side of the Strait) get no band.
    Specks: polygons and holes smaller than 2x2 cells (256 m2) are removed (a hole is filled
    with the band around it). Edges are simplified as one coverage (shared edges stay shared)
    with a 2 m tolerance, a quarter of a cell.
 5. Everything is then cut to water with the NOAA ENC land areas (LNDARE, the charted
    shoreline, ~MHW), using the largest-scale chart cell that covers each spot (US5 harbour
    1:12k-22k, then US4 1:45k, then US3). Done after simplification, so no band can be
    pushed onto land by smoothing. Drying ground (above MLLW) gets no band.
 6. tippecanoe: z8-15, no tiny-polygon squares at z15, shared borders simplified together,
    no feature dropping. z15 keeps ~0.3 m coordinate precision; the map overzooms to 17.

Needs: GDAL >= 3.6 with Python bindings, numpy, shapely >= 2.1, scipy, tippecanoe >= 2.17.
Work files go in ../depthwork (outside the repo); no rasters are written into the repo.
Usage: python3 scripts/build_depth_bands.py [--region sound|strait|all] [--res 8] [--tile-only]
       (use a Python that has the GDAL bindings, e.g. a venv made with --system-site-packages)
"""
import argparse
import datetime
import glob
import json
import os
import subprocess
import urllib.request
import zipfile

import numpy as np
import shapely
from osgeo import gdal, ogr, osr
from scipy.interpolate import LinearNDInterpolator, NearestNDInterpolator
from shapely import wkb

gdal.UseExceptions()
ogr.UseExceptions()
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WORK = os.environ.get("DEPTHWORK", os.path.join(os.path.dirname(ROOT), "depthwork"))
TILES = os.path.join(ROOT, "site", "tiles")
BUCKET = "https://noaa-ocs-nationalbathymetry-pds.s3.amazonaws.com"
ENC_ZIP = "https://charts.noaa.gov/ENCs/WA_ENCs.zip"
SOUND = (-122.80, 47.25, -122.25, 48.20)   # W, S, E, N
STRAIT = (-124.80, 47.95, -122.20, 48.85)  # minus SOUND
# (min_ft, max_ft) below MLLW; None = open-ended
BANDS = [(0, 30), (30, 60), (60, 90), (90, 120), (120, 200), (200, 300), (300, 400), (400, None)]
LEVELS = [0, 30, 60, 90, 120, 200, 300, 400]
CONTOUR_FT = 30
# NOAA CO-OPS tidal datums, epoch 1983-2001: NAVD88 minus MLLW (m). Fetched 2026-12-23 from
# api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations/<id>/datums.json. Only stations with
# a published NAVD88 tie. (Port Townsend, Friday Harbor and Cherry Point have none.)
STATIONS = [
    ("9443090", "Neah Bay", 48.3707, -124.6016, 0.256),
    ("9443361", "Sekiu, Clallam Bay", 48.2633, -124.2970, 0.176),
    ("9444090", "Port Angeles", 48.1250, -123.4400, 0.129),
    ("9444122", "Ediz Hook", 48.1400, -123.4130, 0.097),
    ("9447973", "NAS Whidbey Island", 48.3428, -122.6858, 0.100),
    ("9449211", "Bellingham", 48.7450, -122.4950, 0.147),
    ("9449679", "Blaine, Drayton Harbor", 48.9917, -122.7650, 0.310),
    ("9448043", "Tulare Beach, Port Susan", 48.1068, -122.3473, 0.619),
    ("9448009", "Spee-Bi-Dah", 48.0883, -122.3223, 0.596),
    ("9447773", "Tulalip", 48.0650, -122.2880, 0.622),
    ("9447717", "Priest Point", 48.0349, -122.2272, 0.575),
    ("9447659", "Everett", 47.9800, -122.2230, 0.620),
    ("9445246", "Whitney Point", 47.7617, -122.8500, 0.814),
    ("9447130", "Seattle", 47.6026, -122.3393, 0.715),
    ("9447110", "Lockheed Shipyard", 47.5850, -122.3620, 0.727),
    ("9446484", "Tacoma", 47.2667, -122.4133, 0.729),
]
M2FT = 3.28084
# Non-tidal water that BlueTopo also maps: Lake Union, Salmon Bay above the Ballard Locks, the
# Ship Canal and Lake Washington. Their levels are set by the locks, not the tide, so an MLLW
# depth is meaningless there; no bands. (lon, lat) ring, drawn on land around the lakes.
NONTIDAL = [[(-122.3960, 47.6600), (-122.3960, 47.6720), (-122.300, 47.680), (-122.300, 47.790), (-122.180, 47.790),
             (-122.180, 47.470), (-122.275, 47.470), (-122.285, 47.580), (-122.300, 47.615), (-122.345, 47.622),
             (-122.375, 47.642)]]
MAX_UNC_M = 10.0      # BlueTopo uncertainty above this: no band
MIN_AREA_CELLS = 4   # specks/holes under 2x2 cells are removed
SIMPLIFY_FRAC = 0.25  # coverage simplification tolerance, fraction of a cell
CHUNK = 2000          # cells per chunk side
PAD = 24              # overlap cells


def sh(*cmd):
    print("+", " ".join(cmd), flush=True)
    subprocess.run(cmd, check=True)


def utm_srs():
    s = osr.SpatialReference()
    s.ImportFromEPSG(26910)
    s.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
    return s


def wgs_srs():
    s = osr.SpatialReference()
    s.ImportFromEPSG(4326)
    s.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
    return s


UTM, WGS = utm_srs(), wgs_srs()
LL2UTM = osr.CoordinateTransformation(WGS, UTM)
UTM2LL = osr.CoordinateTransformation(UTM, WGS)


def ll_box_utm(b, n=60):
    """lon/lat box -> densified polygon in UTM."""
    w, s, e, nn = b
    ring = [(w + (e - w) * i / n, s) for i in range(n)] + [(e, s + (nn - s) * i / n) for i in range(n)] + \
           [(e - (e - w) * i / n, nn) for i in range(n)] + [(w, nn - (nn - s) * i / n) for i in range(n)]
    return shapely.Polygon([LL2UTM.TransformPoint(x, y)[:2] for x, y in ring])


def region_poly(name):
    if name == "sound":
        return ll_box_utm(SOUND)
    return shapely.difference(ll_box_utm(STRAIT), ll_box_utm(SOUND))


# ---------- sources ----------
def bluetopo_tiles(boxes):
    xml = urllib.request.urlopen(BUCKET + "/?list-type=2&prefix=BlueTopo/_BlueTopo_Tile_Scheme/").read().decode()
    key = sorted(k.split("</Key>")[0] for k in xml.split("<Key>")[1:] if k.split("</Key>")[0].endswith(".gpkg"))[-1]
    gpkg = os.path.join(WORK, "scheme", os.path.basename(key))
    if not os.path.exists(gpkg):
        os.makedirs(os.path.dirname(gpkg), exist_ok=True)
        urllib.request.urlretrieve(BUCKET + "/" + key, gpkg)
    ds = ogr.Open(gpkg)
    lyr = ds.GetLayer(0)
    links = set()
    for b in boxes:
        lyr.SetSpatialFilterRect(*b)
        links |= {f.GetField("GeoTIFF_Link") for f in lyr if f.GetField("GeoTIFF_Link")}
    links = sorted(links)
    d = os.path.join(WORK, "bluetopo")
    os.makedirs(d, exist_ok=True)
    paths = []
    for u in links:
        p = os.path.join(d, os.path.basename(u))
        if not os.path.exists(p):
            print("download", u, flush=True)
            urllib.request.urlretrieve(u, p + ".part")
            os.replace(p + ".part", p)
        paths.append(p)
    vrt = os.path.join(WORK, "bluetopo_all.vrt")
    gdal.BuildVRT(vrt, paths, bandList=[1, 2])
    return os.path.basename(key), len(paths), vrt


def enc_land():
    """Best-scale NOAA ENC land (LNDARE) as one shapely geometry in UTM, cached as GPKG."""
    out = os.path.join(WORK, "ref", "land.gpkg")
    if os.path.exists(out):
        ds = ogr.Open(out)
        return shapely.union_all([wkb.loads(bytes(f.GetGeometryRef().ExportToWkb())) for f in ds.GetLayer(0)]), json.load(open(out + ".json"))
    encdir = os.path.join(WORK, "enc_dl")
    os.makedirs(encdir, exist_ok=True)
    zp = os.path.join(encdir, "WA_ENCs.zip")
    if not os.path.exists(zp):
        urllib.request.urlretrieve(ENC_ZIP, zp)
    zipfile.ZipFile(zp).extractall(encdir)
    gdal.SetConfigOption("OGR_S57_OPTIONS", "RETURN_PRIMITIVES=OFF,SPLIT_MULTIPOINT=ON,UPDATES=APPLY")
    W, S, E, N = STRAIT[0] - 0.05, SOUND[1] - 0.05, STRAIT[2] + 0.05, STRAIT[3] + 0.05
    cov = {3: [], 4: [], 5: []}
    land = {3: [], 4: [], 5: []}
    cells = []
    for f in sorted(glob.glob(os.path.join(encdir, "**", "*.000"), recursive=True)):
        cell = os.path.basename(f)[:-4]
        band = int(cell[2])
        if band not in cov:
            continue
        ds = ogr.Open(f)
        c = ds.GetLayerByName("M_COVR")
        if c is None:
            continue
        e = c.GetExtent()
        if e[1] < W or e[0] > E or e[3] < S or e[2] > N:
            continue
        ed = ds.GetLayerByName("DSID").GetNextFeature()
        fld = lambda n: ed.GetField(n) if ed.GetFieldIndex(n) >= 0 else None
        cells.append(f"{cell} edition {fld('DSID_EDTN')} update {fld('DSID_UPDN')} {fld('DSID_UADT') or fld('DSID_ISDT') or ''}".strip())
        for lname, dst in (("M_COVR", cov), ("LNDARE", land)):
            L = ds.GetLayerByName(lname)
            if L is None:
                continue
            tr = osr.CoordinateTransformation(L.GetSpatialRef(), UTM)
            for ft in L:
                g = ft.GetGeometryRef()
                if g is None or g.GetDimension() != 2 or (lname == "M_COVR" and ft.GetField("CATCOV") != 1):
                    continue
                g = g.Clone()
                g.Transform(tr)
                dst[band].append(shapely.make_valid(wkb.loads(bytes(g.ExportToWkb()))))
    parts, higher = [], shapely.Polygon()
    for b in (5, 4, 3):
        cb = shapely.union_all(cov[b])
        parts.append(shapely.intersection(shapely.union_all(land[b]), shapely.difference(cb, higher)))
        higher = shapely.union(higher, cb)
    L = shapely.make_valid(shapely.union_all(parts))
    os.makedirs(os.path.dirname(out), exist_ok=True)
    ds = ogr.GetDriverByName("GPKG").CreateDataSource(out)
    ly = ds.CreateLayer("land", UTM, ogr.wkbMultiPolygon)
    for g in shapely.get_parts(L):
        if g.geom_type == "Polygon":
            f = ogr.Feature(ly.GetLayerDefn())
            f.SetGeometry(ogr.CreateGeometryFromWkb(shapely.to_wkb(shapely.MultiPolygon([g]))))
            ly.CreateFeature(f)
    ds = None
    json.dump(cells, open(out + ".json", "w"), indent=0)
    return L, cells


def no_band_mask(land):
    """Land plus non-tidal lakes: nothing is drawn here."""
    lakes = [shapely.Polygon([LL2UTM.TransformPoint(x, y)[:2] for x, y in ring]) for ring in NONTIDAL]
    return shapely.union_all([land] + lakes)


def datum_sep():
    pts = np.array([[s[3], s[2]] for s in STATIONS])
    val = np.array([s[4] for s in STATIONS])
    lin, near = LinearNDInterpolator(pts, val), NearestNDInterpolator(pts, val)

    def f(lon, lat):
        v = lin(lon, lat)
        return np.where(np.isfinite(v), v, near(lon, lat))
    return f


def read_block(vrt, x0, y0, x1, y1, res):
    """Native 4 m BlueTopo cells -> res-m cells by plain mean of the valid 4 m cells under each.
    (Done in numpy: gdal.Warp 'average' from the tile mosaic left stray empty rows at some tile seams.)"""
    src = gdal.Open(vrt)
    sgt = src.GetGeoTransform()
    k = int(round(res / sgt[1]))
    c0 = int(round((x0 - sgt[0]) / sgt[1]))
    r0 = int(round((sgt[3] - y1) / -sgt[5]))
    ncol, nrow = int(round((x1 - x0) / res)) * k, int(round((y1 - y0) / res)) * k
    # window clipped to the mosaic, then placed into a NaN block
    cc0, rr0 = max(c0, 0), max(r0, 0)
    cc1, rr1 = min(c0 + ncol, src.RasterXSize), min(r0 + nrow, src.RasterYSize)
    if cc1 <= cc0 or rr1 <= rr0:
        return None, None, None
    out = []
    for b in (1, 2):
        a = np.full((nrow, ncol), np.nan, dtype="float32")
        band = src.GetRasterBand(b)
        v = band.ReadAsArray(cc0, rr0, cc1 - cc0, rr1 - rr0).astype("float32")
        nd = band.GetNoDataValue()
        if nd is not None and np.isfinite(nd):
            v[v == nd] = np.nan
        a[rr0 - r0:rr1 - r0, cc0 - c0:cc1 - c0] = v
        a = a.reshape(nrow // k, k, ncol // k, k)
        n = np.isfinite(a).sum(axis=(1, 3))
        with np.errstate(invalid="ignore"):
            m = np.nansum(a, axis=(1, 3)) / n
        m[n == 0] = np.nan
        out.append(m.astype("float32"))
    gt = (sgt[0] + c0 * sgt[1], res, 0.0, sgt[3] + r0 * sgt[5], 0.0, -res)
    return out[0], out[1], gt


# ---------- geometry helpers ----------
def clean_small(g, min_area):
    """Drop parts whose outer ring is smaller than min_area; fill holes smaller than min_area."""
    out = []
    for p in shapely.get_parts(g):
        if p.geom_type != "Polygon" or shapely.area(shapely.Polygon(p.exterior)) < min_area:
            continue
        holes = [r for r in p.interiors if shapely.area(shapely.Polygon(r)) >= min_area]
        out.append(shapely.Polygon(p.exterior, holes))
    return out


def to_ll(g):
    return shapely.transform(g, lambda xy: np.array(UTM2LL.TransformPoints(xy))[:, :2])


def write_feature(fh, geom, props):
    g = shapely.transform(geom, lambda xy: np.round(xy, 7))  # ~1 cm
    if not g.is_valid:
        g = shapely.make_valid(g)
    fh.write(json.dumps({"type": "Feature", "properties": props, "geometry": json.loads(shapely.to_geojson(g))}) + "\n")


def mem_layer(name, gtype, fields):
    ds = ogr.GetDriverByName("Memory").CreateDataSource(name)
    lyr = ds.CreateLayer(name, UTM, gtype)
    for fn, ft in fields:
        lyr.CreateField(ogr.FieldDefn(fn, ft))
    return ds, lyr


# ---------- main build ----------
def build_region(name, vrt, land, sep, res, stats):
    region = region_poly(name)
    minx, miny, maxx, maxy = region.bounds
    x0 = np.floor((minx - 2) / res) * res + 2  # BlueTopo 4 m grid origins are 2 mod 4 m
    y0 = np.floor((miny - 2) / res) * res + 2
    nx = int(np.ceil((maxx - x0) / res))
    ny = int(np.ceil((maxy - y0) / res))
    bands_path = os.path.join(WORK, f"bands_{name}.geojsonl")
    cont_path = os.path.join(WORK, f"contours_{name}.geojsonl")
    min_area = MIN_AREA_CELLS * res * res
    land_prep = land
    shapely.prepare(land_prep)
    nb = nc = 0
    with open(bands_path, "w") as fb, open(cont_path, "w") as fc:
        for cy in range(0, ny, CHUNK):
            for cx in range(0, nx, CHUNK):
                core = shapely.box(x0 + cx * res, y0 + cy * res, x0 + min(cx + CHUNK, nx) * res, y0 + min(cy + CHUNK, ny) * res)
                core = shapely.intersection(core, region)
                if core.is_empty:
                    continue
                bx0, by0 = x0 + (cx - PAD) * res, y0 + (cy - PAD) * res
                bx1, by1 = x0 + (min(cx + CHUNK, nx) + PAD) * res, y0 + (min(cy + CHUNK, ny) + PAD) * res
                z, unc, gt = read_block(vrt, bx0, by0, bx1, by1, res)
                if z is None or not np.isfinite(z).any():
                    continue
                # NAVD88 -> MLLW separation on a coarse lattice, bilinear in between (it varies over km)
                cols = np.linspace(0, z.shape[1], 9)
                rows = np.linspace(0, z.shape[0], 9)
                lat_lon = [[UTM2LL.TransformPoint(gt[0] + c * gt[1], gt[3] + r * gt[5])[:2] for c in cols] for r in rows]
                ll = np.array(lat_lon)
                coarse = sep(ll[..., 0], ll[..., 1])
                ri = np.arange(z.shape[0]) * 8 / z.shape[0]
                ci = np.arange(z.shape[1]) * 8 / z.shape[1]
                tmp = np.array([np.interp(ci, np.arange(9), coarse[r]) for r in range(9)])
                offs = np.array([np.interp(ri, np.arange(9), tmp[:, c]) for c in range(tmp.shape[1])]).T
                depth = (-(z + offs) * M2FT).astype("float32")
                ok = np.isfinite(depth)
                # No band where NOAA's own 95% uncertainty is over MAX_UNC_M (more than a band):
                # interpolated filler, mostly the Canadian side of the Strait.
                rough = ok & np.isfinite(unc) & (unc > MAX_UNC_M)
                stats.setdefault("_cells", [0, 0])
                stats["_cells"][0] += int(ok.sum())
                stats["_cells"][1] += int(rough.sum())
                ok &= ~rough
                # uncertainty stats per band (BlueTopo band 2, metres)
                for i, (lo, hi) in enumerate(BANDS):
                    m = ok & (depth >= lo) & ((depth < hi) if hi else True) & np.isfinite(unc)
                    if m.any():
                        s = stats.setdefault(f"{lo}-{hi or ''}", [])
                        s.extend(np.random.default_rng(0).choice(unc[m], min(int(m.sum()), 2000), replace=False).tolist())
                depth[~ok] = -9999
                mem = gdal.GetDriverByName("MEM").Create("", z.shape[1], z.shape[0], 1, gdal.GDT_Float32)
                mem.SetGeoTransform(gt)
                mem.SetSpatialRef(UTM)
                bnd = mem.GetRasterBand(1)
                bnd.SetNoDataValue(-9999)
                bnd.WriteArray(depth)
                # band polygons by marching squares
                pds, ply = mem_layer("p", ogr.wkbMultiPolygon, [("ID", ogr.OFTInteger), ("lo", ogr.OFTReal), ("hi", ogr.OFTReal)])
                gdal.ContourGenerateEx(bnd, ply, options=["FIXED_LEVELS=" + ",".join(map(str, LEVELS)), "POLYGONIZE=YES",
                                                          "ID_FIELD=0", "ELEV_FIELD_MIN=1", "ELEV_FIELD_MAX=2"])
                land_c = shapely.intersection(land_prep, shapely.box(bx0, by0, bx1, by1))
                polys, keys = [], []
                for f in ply:
                    hi = f.GetField("hi")
                    if hi is None or hi <= 0:
                        continue  # dry at MLLW
                    i = LEVELS.index(int(hi)) - 1 if hi < 1e9 else len(BANDS) - 1
                    g = shapely.make_valid(wkb.loads(bytes(f.GetGeometryRef().ExportToWkb())))
                    for p in clean_small(g, min_area):
                        polys.append(p)
                        keys.append(i)
                if polys:
                    simp = shapely.coverage_simplify(np.array(polys, dtype=object), SIMPLIFY_FRAC * res)
                    by_band = {}
                    for k, g in zip(keys, simp):
                        by_band.setdefault(k, []).append(g)
                    for k, gs in by_band.items():
                        g = shapely.make_valid(shapely.union_all(gs))
                        g = shapely.intersection(g, core)
                        g = shapely.difference(g, land_c)
                        parts = [p for p in shapely.get_parts(g) if p.geom_type == "Polygon" and p.area >= min_area]
                        lo, hi = BANDS[k]
                        for p in parts:
                            write_feature(fb, to_ll(p), {"min_ft": lo, "max_ft": hi if hi is not None else 9999})
                            nb += 1
                # contour lines every CONTOUR_FT from the same grid
                cds, cly = mem_layer("c", ogr.wkbLineString, [("ID", ogr.OFTInteger), ("depth_ft", ogr.OFTReal)])
                gdal.ContourGenerateEx(bnd, cly, options=[f"LEVEL_INTERVAL={CONTOUR_FT}", "ID_FIELD=0", "ELEV_FIELD=1"])
                lines = {}
                for f in cly:
                    d = f.GetField("depth_ft")
                    if d is None or d <= 0:
                        continue
                    lines.setdefault(int(round(d)), []).append(wkb.loads(bytes(f.GetGeometryRef().ExportToWkb())))
                for d, ls in lines.items():
                    g = shapely.simplify(shapely.union_all(ls), SIMPLIFY_FRAC * res)
                    g = shapely.intersection(g, core)
                    if g.is_empty:
                        continue
                    g = shapely.difference(g, land_c)
                    for p in shapely.get_parts(shapely.line_merge(g) if g.geom_type == "MultiLineString" else g):
                        if p.geom_type == "LineString" and p.length >= 10 * res:
                            write_feature(fc, to_ll(p), {"depth_ft": d})
                            nc += 1
                pds = cds = mem = w = None
                print(f"{name}: chunk {cx // CHUNK},{cy // CHUNK} done ({nb} band parts, {nc} lines)", flush=True)
    return bands_path, cont_path


def tile(parts):
    """One PMTiles file for all regions (each region's features are cut at the shared seam)."""
    out = os.path.join(TILES, "depth_bands.pmtiles")
    if os.path.exists(out):
        os.remove(out)
    layers = []
    for b, c in parts:
        layers += ["-L", json.dumps({"file": b, "layer": "bands"}), "-L", json.dumps({"file": c, "layer": "contours"})]
    sh("tippecanoe", "-q", "-o", out, "-Z", "8", "-z", "15", "--no-tile-size-limit", "--no-feature-limit",
       "--detect-shared-borders", "--no-simplification-of-shared-nodes", "--no-tiny-polygon-reduction-at-maximum-zoom",
       "--force", "-n", "SalishTides depth bands", "-A", "NOAA OCS BlueTopo; NOAA ENC shoreline; depths ft below MLLW", *layers)
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--region", choices=["sound", "strait", "all"], default="all",
                    help="rebuild only this region's features (the other region's last build is reused for tiling)")
    ap.add_argument("--res", type=float, default=8.0, help="grid size in metres (multiple of 4; default 8)")
    ap.add_argument("--tile-only", action="store_true", help="skip the grid work and re-run tippecanoe")
    args = ap.parse_args()
    os.makedirs(WORK, exist_ok=True)
    meta_path = os.path.join(WORK, "build_meta.json")
    meta = json.load(open(meta_path)) if os.path.exists(meta_path) else {}
    meta.setdefault("regions", {})
    if not args.tile_only:
        scheme, ntiles, vrt = bluetopo_tiles([SOUND, STRAIT])
        print(f"{ntiles} BlueTopo tiles from {scheme}", flush=True)
        land, cells = enc_land()
        land = no_band_mask(land)
        print(f"ENC land from {len(cells)} chart cells", flush=True)
        sep = datum_sep()
        meta.update({"source": "NOAA OCS BlueTopo", "tile_scheme": scheme, "bluetopo_tiles": ntiles, "enc_cells": len(cells),
                     "grid_m": args.res, "datum": "feet below MLLW (from NAVD88 via CO-OPS benchmark separations, TIN-interpolated)",
                     "as_of": datetime.date.today().isoformat(), "bands_ft": BANDS})
        for name in (["sound", "strait"] if args.region == "all" else [args.region]):
            stats = {}
            build_region(name, vrt, land, sep, args.res, stats)
            cells = stats.pop("_cells", [0, 0])
            meta["regions"][name] = {"cells_with_data": cells[0], "cells_dropped_uncertainty_gt_%gm" % MAX_UNC_M: cells[1],
                                     "uncertainty_m": {k: {"median": round(float(np.median(v)), 2), "p95": round(float(np.percentile(v, 95)), 2)}
                                                       for k, v in stats.items() if v}}
    parts = [(os.path.join(WORK, f"bands_{n}.geojsonl"), os.path.join(WORK, f"contours_{n}.geojsonl")) for n in ("sound", "strait")]
    missing = [p for pr in parts for p in pr if not os.path.exists(p)]
    if missing:
        raise SystemExit(f"missing {missing}: run with --region all first")
    out = tile(parts)
    meta["output_mb"] = round(os.path.getsize(out) / 1e6, 2)
    with open(meta_path, "w") as fh:
        json.dump(meta, fh, indent=1)
    print(json.dumps(meta, indent=1))
    print(f"wrote {out} ({os.path.getsize(out) / 1e6:.2f} MB)")


if __name__ == "__main__":
    main()
