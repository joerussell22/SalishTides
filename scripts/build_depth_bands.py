#!/usr/bin/env python3
"""Build site/tiles/depth_bands.pmtiles (depth bands + 30 ft contours) for Puget Sound.

Source: NOAA Office of Coast Survey BlueTopo (public S3 bucket noaa-ocs-nationalbathymetry-pds),
4 m Cloud-Optimized GeoTIFFs, read straight from S3 with GDAL /vsicurl/ at a 16 m overview.

Vertical datum: the BlueTopo tiles for this area are delivered in NAVD88 (NOAA converted the
original MLLW surveys with Vyperdatum; see each tile's Vyperdatum_Metadata). We convert back
to feet below MLLW with the published NAVD88-minus-MLLW offsets from NOAA CO-OPS tidal datums
(epoch 1983-2001), linearly interpolated by latitude:
    Tacoma 9446484  47.267 N  0.729 m
    Seattle 9447130 47.603 N  0.715 m
    Everett 9447659 47.980 N  0.620 m (held constant north of Everett)
    depth_ft_below_MLLW = -(elev_NAVD88_m + offset_m) * 3.28084
The offset varies by about 0.1 m (0.36 ft) across the area, far less than a 30 ft band.

Needs: GDAL with Python bindings (apt install gdal-bin python3-gdal), numpy, tippecanoe >= 2.17.
Work files go in ../depthwork (outside the repo); no rasters are written into the repo.
Usage: python3.12 scripts/build_depth_bands.py [--res 16]   (use the Python that has the GDAL bindings)
"""
import argparse
import datetime
import json
import os
import subprocess
import urllib.request

import numpy as np
from osgeo import gdal, ogr, osr

gdal.UseExceptions()
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WORK = os.environ.get("DEPTHWORK", os.path.join(os.path.dirname(ROOT), "depthwork"))
OUT = os.path.join(ROOT, "site", "tiles", "depth_bands.pmtiles")
BBOX = (-122.80, 47.25, -122.25, 48.20)  # Marine Areas 9-11 (W, S, E, N)
BUCKET = "https://noaa-ocs-nationalbathymetry-pds.s3.amazonaws.com"
# (min_ft, max_ft) below MLLW; max None = open-ended
BANDS = [(0, 30), (30, 60), (60, 90), (90, 120), (120, 200), (200, 300), (300, None)]
STATIONS = [(47.267, 0.729), (47.603, 0.715), (47.980, 0.620)]  # (lat, NAVD88 - MLLW in m)
M2FT = 3.28084


def sh(*cmd):
    print("+", " ".join(cmd), flush=True)
    subprocess.run(cmd, check=True)


def tile_links():
    xml = urllib.request.urlopen(BUCKET + "/?list-type=2&prefix=BlueTopo/_BlueTopo_Tile_Scheme/").read().decode()
    key = sorted(k.split("</Key>")[0] for k in xml.split("<Key>")[1:] if k.split("</Key>")[0].endswith(".gpkg"))[-1]
    gpkg = os.path.join(WORK, "scheme", os.path.basename(key))
    if not os.path.exists(gpkg):
        os.makedirs(os.path.dirname(gpkg), exist_ok=True)
        urllib.request.urlretrieve(BUCKET + "/" + key, gpkg)
    ds = ogr.Open(gpkg)
    lyr = ds.GetLayer(0)
    lyr.SetSpatialFilterRect(*BBOX)
    links = sorted({f.GetField("GeoTIFF_Link") for f in lyr if f.GetField("GeoTIFF_Link")})
    return os.path.basename(key), links


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--res", type=float, default=16.0, help="grid size in metres (default 16)")
    args = ap.parse_args()
    os.makedirs(WORK, exist_ok=True)
    gdal.SetConfigOption("GDAL_DISABLE_READDIR_ON_OPEN", "EMPTY_DIR")
    gdal.SetConfigOption("CPL_VSIL_CURL_ALLOWED_EXTENSIONS", ".tiff,.tif")

    scheme, links = tile_links()
    print(f"{len(links)} BlueTopo tiles from {scheme}")
    vrt = os.path.join(WORK, "bluetopo.vrt")
    gdal.BuildVRT(vrt, ["/vsicurl/" + u for u in links], bandList=[1])

    # 1) mosaic + reproject to UTM 10N at --res metres (reads COG overviews over HTTP)
    elev = os.path.join(WORK, f"elev_navd88_{int(args.res)}m.tif")
    if not os.path.exists(elev):
        gdal.Warp(elev, vrt, dstSRS="EPSG:26910", outputBounds=BBOX, outputBoundsSRS="EPSG:4326",
                  xRes=args.res, yRes=args.res, resampleAlg="average", dstNodata=np.nan,
                  creationOptions=["COMPRESS=DEFLATE", "TILED=YES"], multithread=True)

    # 2) NAVD88 metres -> feet below MLLW
    src = gdal.Open(elev)
    z = src.GetRasterBand(1).ReadAsArray().astype("float32")
    gt = src.GetGeoTransform()
    ny = z.shape[0]
    tr = osr.CoordinateTransformation(src.GetSpatialRef(), osr.SpatialReference(wkt=osr.SRS_WKT_WGS84_LAT_LONG))
    ys = gt[3] + gt[5] * (np.arange(ny) + 0.5)
    lat = np.array([tr.TransformPoint(gt[0] + gt[1] * src.RasterXSize / 2, y)[1] for y in ys])
    off = np.interp(lat, [s[0] for s in STATIONS], [s[1] for s in STATIONS])  # held constant past ends
    depth = -(z + off[:, None]) * M2FT
    depth[depth < 0] = np.nan  # dry at MLLW: no band

    drv = gdal.GetDriverByName("GTiff")

    def write(path, arr, dtype, nodata):
        d = drv.Create(path, src.RasterXSize, src.RasterYSize, 1, dtype, ["COMPRESS=DEFLATE"])
        d.SetGeoTransform(gt)
        d.SetProjection(src.GetProjection())
        b = d.GetRasterBand(1)
        b.SetNoDataValue(nodata)
        b.WriteArray(arr)
        d.FlushCache()
        return d

    dpath = os.path.join(WORK, "depth_ft_mllw.tif")
    write(dpath, np.where(np.isnan(depth), -9999, depth), gdal.GDT_Float32, -9999).Close()

    # 3) classify into bands (1..N, 0 = nodata), drop specks with a sieve, polygonize
    cls = np.zeros(depth.shape, dtype="uint8")
    for i, (lo, hi) in enumerate(BANDS, start=1):
        m = (depth >= lo) & (depth < hi if hi is not None else np.isfinite(depth))
        cls[m] = i
    cpath = os.path.join(WORK, "bands.tif")
    cds = write(cpath, cls, gdal.GDT_Byte, 0)
    gdal.SieveFilter(cds.GetRasterBand(1), None, cds.GetRasterBand(1), 12, 8)
    cds.FlushCache()

    raw = os.path.join(WORK, "bands_raw.gpkg")
    if os.path.exists(raw):
        os.remove(raw)
    vds = ogr.GetDriverByName("GPKG").CreateDataSource(raw)
    lyr = vds.CreateLayer("bands", cds.GetSpatialRef(), ogr.wkbPolygon)
    lyr.CreateField(ogr.FieldDefn("cls", ogr.OFTInteger))
    gdal.Polygonize(cds.GetRasterBand(1), cds.GetRasterBand(1), lyr, 0)
    vds = None
    cds = None

    # dissolve per band, simplify (~8 m), add min_ft/max_ft, reproject to WGS84 GeoJSON
    cases_min = " ".join(f"WHEN {i} THEN {lo}" for i, (lo, hi) in enumerate(BANDS, 1))
    cases_max = " ".join(f"WHEN {i} THEN {hi if hi is not None else 9999}" for i, (lo, hi) in enumerate(BANDS, 1))
    bands_geojson = os.path.join(WORK, "bands.geojson")
    sh("ogr2ogr", "-f", "GeoJSON", "-overwrite", bands_geojson, raw, "-dialect", "SQLite", "-sql",
       f"SELECT CASE cls {cases_min} END AS min_ft, CASE cls {cases_max} END AS max_ft, "
       f"ST_SimplifyPreserveTopology(ST_Union(geom), 8) AS geom FROM bands GROUP BY cls",
       "-t_srs", "EPSG:4326", "-explodecollections", "-lco", "COORDINATE_PRECISION=6")

    # 4) 30 ft contours from a lightly smoothed depth grid
    sm = os.path.join(WORK, "depth_ft_mllw_smooth.tif")
    gdal.Warp(sm, dpath, xRes=args.res * 2, yRes=args.res * 2, resampleAlg="average", srcNodata=-9999, dstNodata=-9999)
    cont = os.path.join(WORK, "contours.gpkg")
    if os.path.exists(cont):
        os.remove(cont)
    sh("gdal_contour", "-q", "-a", "depth_ft", "-i", "30", "-snodata", "-9999", sm, cont)
    cont_geojson = os.path.join(WORK, "contours.geojson")
    sh("ogr2ogr", "-f", "GeoJSON", "-overwrite", cont_geojson, cont, "-dialect", "SQLite", "-sql",
       "SELECT CAST(depth_ft AS INTEGER) AS depth_ft, ST_Simplify(geom, 8) AS geom FROM contour "
       "WHERE depth_ft > 0 AND ST_Length(geom) > 150",
       "-t_srs", "EPSG:4326", "-lco", "COORDINATE_PRECISION=6")

    # 5) vector tiles
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    if os.path.exists(OUT):
        os.remove(OUT)
    sh("tippecanoe", "-q", "-o", OUT, "-Z", "8", "-z", "14", "--no-tile-size-limit",
       "--coalesce-densest-as-needed", "--detect-shared-borders", "--force",
       "-n", "SalishTides depth bands", "-A", "NOAA OCS BlueTopo; depths ft below MLLW",
       "-L", json.dumps({"file": bands_geojson, "layer": "bands"}),
       "-L", json.dumps({"file": cont_geojson, "layer": "contours"}))
    meta = {"source": "NOAA OCS BlueTopo", "tile_scheme": scheme, "tiles": len(links),
            "grid_m": args.res, "datum": "feet below MLLW (from NAVD88 via CO-OPS station offsets)",
            "as_of": datetime.date.today().isoformat(), "bands_ft": BANDS}
    with open(os.path.join(WORK, "build_meta.json"), "w") as fh:
        json.dump(meta, fh, indent=1)
    print(json.dumps(meta))
    print(f"wrote {OUT} ({os.path.getsize(OUT) / 1e6:.2f} MB)")


if __name__ == "__main__":
    main()
