#!/usr/bin/env python3
"""Build-time real NOAA OCS BlueTopo depth cross-sections for data/hotspots/*.json.

Reads the official NOAA OCS BlueTopo 4 m Cloud-Optimized GeoTIFFs (public S3 bucket
noaa-ocs-nationalbathymetry-pds) via HTTP Range requests (no GDAL needed; stdlib +
numpy only). For each complex and sub-hole, samples a 49-point transect perpendicular
to the feature's long axis, converts NAVD88 metres -> ft below MLLW using the same
NOAA CO-OPS tidal datum ties as scripts/build_depth_bands.py, and writes
data/hotspots/profiles.json.

Usage: python scripts/build_hotspot_profiles.py
"""
import glob
import json
import math
import os
import sqlite3
import struct
import sys
import urllib.request
import zlib

import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "data", "hotspots")
OUT = os.path.join(SRC, "profiles.json")
WORK = os.environ.get("DEPTHWORK", os.path.join(os.path.dirname(ROOT), "depthwork"))
BUCKET = "https://noaa-ocs-nationalbathymetry-pds.s3.amazonaws.com"
M2FT = 3.28084
MAX_UNC_M = 10.0
N_SAMPLES = 49
COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"]

# Same NOAA CO-OPS NAVD88 - MLLW ties (m, epoch 1983-2001) as scripts/build_depth_bands.py
STATIONS = [
    (48.3707, -124.6016, 0.256), (48.2633, -124.2970, 0.176), (48.1250, -123.4400, 0.129),
    (48.1400, -123.4130, 0.097), (48.3428, -122.6858, 0.100), (48.7450, -122.4950, 0.147),
    (48.9917, -122.7650, 0.310), (48.1068, -122.3473, 0.619), (48.0883, -122.3223, 0.596),
    (48.0650, -122.2880, 0.622), (48.0349, -122.2272, 0.575), (47.9800, -122.2230, 0.620),
    (47.7617, -122.8500, 0.814), (47.6026, -122.3393, 0.715), (47.5850, -122.3620, 0.727),
    (47.2667, -122.4133, 0.729),
]


def datum_sep(lon, lat):
    """Inverse-distance-weighted NAVD88 - MLLW separation (m) from NOAA CO-OPS ties."""
    num = den = 0.0
    for slat, slon, sep in STATIONS:
        d2 = (lat - slat) ** 2 + ((lon - slon) * math.cos(math.radians(lat))) ** 2
        if d2 < 1e-10:
            return sep
        w = 1.0 / d2
        num += w * sep
        den += w
    return num / den


def ll_to_utm10(lon, lat):
    """WGS84 lon/lat -> UTM Zone 10N (EPSG:26910/32610) easting, northing in metres."""
    a, f = 6378137.0, 1.0 / 298.257223563
    e2 = f * (2 - f)
    ep2 = e2 / (1 - e2)
    k0 = 0.9996
    phi, lam = math.radians(lat), math.radians(lon)
    lam0 = math.radians(-123.0)
    sinp, cosp, tanp = math.sin(phi), math.cos(phi), math.tan(phi)
    N = a / math.sqrt(1 - e2 * sinp * sinp)
    T = tanp * tanp
    C = ep2 * cosp * cosp
    A = cosp * (lam - lam0)
    M = a * ((1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256) * phi
             - (3 * e2 / 8 + 3 * e2 ** 2 / 32 + 45 * e2 ** 3 / 1024) * math.sin(2 * phi)
             + (15 * e2 ** 2 / 256 + 45 * e2 ** 3 / 1024) * math.sin(4 * phi)
             - (35 * e2 ** 3 / 3072) * math.sin(6 * phi))
    E = 500000.0 + k0 * N * (A + (1 - T + C) * A ** 3 / 6
                             + (5 - 18 * T + T * T + 72 * C - 58 * ep2) * A ** 5 / 120)
    Nn = k0 * (M + N * tanp * (A * A / 2 + (5 - T + 9 * C + 4 * C * C) * A ** 4 / 24
                               + (61 - 58 * T + T * T + 600 * C - 330 * ep2) * A ** 6 / 720))
    return E, Nn


def fetch_range(url, start, end):
    req = urllib.request.Request(url, headers={"Range": f"bytes={start}-{end}"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        return resp.read()


class CogReader:
    """Minimal pure-Python reader for deflated float32 BlueTopo COGs over HTTP Range."""
    def __init__(self, url):
        self.url = url
        hdr = fetch_range(url, 0, 65535)
        bo = "<" if hdr[:2] == b"II" else ">"
        ifd_off = struct.unpack(bo + "I", hdr[4:8])[0]
        n = struct.unpack(bo + "H", hdr[ifd_off:ifd_off + 2])[0]
        tags = {}
        for i in range(n):
            tag, typ, cnt, val = struct.unpack(bo + "HHII", hdr[ifd_off + 2 + i * 12:ifd_off + 2 + (i + 1) * 12])
            tags[tag] = (typ, cnt, val)

        def read_arr(tag, fmt, sz):
            _, cnt, val = tags[tag]
            if cnt * sz <= 4:
                raw = struct.pack(bo + "I", val)[:cnt * sz]
            else:
                end = val + cnt * sz
                buf = hdr if end <= len(hdr) else fetch_range(url, val, end - 1)
                raw = buf[val:end] if end <= len(hdr) else buf
            return struct.unpack(bo + f"{cnt}{fmt}", raw)

        self.w, self.h = tags[256][2], tags[257][2]
        self.tw, self.th = tags[322][2], tags[323][2]
        self.spp = tags[277][2]
        self.offsets = read_arr(324, "I", 4)
        self.counts = read_arr(325, "I", 4)
        scale = read_arr(33550, "d", 8)
        tie = read_arr(33922, "d", 8)
        self.dx, self.dy = scale[0], scale[1]
        self.ox, self.oy = tie[3], tie[4]
        self.tx = math.ceil(self.w / self.tw)
        self.tiles = {}

    def sample_utm(self, e, n):
        col = int((e - self.ox) / self.dx)
        row = int((self.oy - n) / self.dy)
        if not (0 <= col < self.w and 0 <= row < self.h):
            return None
        tc, tr = col // self.tw, row // self.th
        idx = tr * self.tx + tc
        if idx >= len(self.offsets) or self.counts[idx] == 0:
            return None
        if idx not in self.tiles:
            off, cnt = self.offsets[idx], self.counts[idx]
            raw = zlib.decompress(fetch_range(self.url, off, off + cnt - 1))
            self.tiles[idx] = np.frombuffer(raw, dtype="<f4").reshape(self.th, self.tw, self.spp)
        px = self.tiles[idx][row % self.th, col % self.tw]
        z, unc = float(px[0]), float(px[1]) if self.spp > 1 else 0.0
        if not math.isfinite(z) or z < -5000 or z > 5000:
            return None
        if math.isfinite(unc) and unc > MAX_UNC_M:
            return None
        return z


def get_tile_scheme():
    gpkg_dir = os.path.join(WORK, "scheme")
    os.makedirs(gpkg_dir, exist_ok=True)
    cached = sorted(glob.glob(os.path.join(gpkg_dir, "BlueTopo_Tile_Scheme_*.gpkg")))
    if cached:
        return cached[-1]
    xml = urllib.request.urlopen(BUCKET + "/?list-type=2&prefix=BlueTopo/_BlueTopo_Tile_Scheme/", timeout=20).read().decode()
    key = sorted(k.split("</Key>")[0] for k in xml.split("<Key>")[1:] if k.split("</Key>")[0].endswith(".gpkg"))[-1]
    out = os.path.join(gpkg_dir, os.path.basename(key))
    urllib.request.urlretrieve(BUCKET + "/" + key, out)
    return out


def transect_for(h):
    """Return (pts_ll, span_nm, bearing_deg) perpendicular to the footprint's long axis."""
    lat0, lon0 = float(h["lat"]), float(h["lon"])
    cosl = math.cos(math.radians(lat0))
    fp = h.get("footprint")
    ring = []
    if isinstance(fp, dict) and fp.get("coordinates"):
        polys = fp["coordinates"] if fp.get("type") == "MultiPolygon" else [fp["coordinates"]]
        for p in polys:
            ring.extend(p[0])
    if len(ring) >= 4:
        pts = np.array([[(c[0] - lon0) * 60.0 * cosl, (c[1] - lat0) * 60.0] for c in ring])
        ctr = pts.mean(axis=0)
        centered = pts - ctr
        cov = np.cov(centered.T)
        vals, vecs = np.linalg.eigh(cov)
        # Minor axis = perpendicular to the feature's elongation (true cross-section)
        axis = vecs[:, 0]
        if axis[0] < 0 or (abs(axis[0]) < 1e-6 and axis[1] > 0):
            axis = -axis
        proj = centered @ axis
        half = max(0.22, min(1.25, float((proj.max() - proj.min()) * 0.58)))
        clon = lon0 + ctr[0] / (60.0 * cosl)
        clat = lat0 + ctr[1] / 60.0
    else:
        axis = np.array([1.0, 0.0])  # W -> E
        half = max(0.25, min(1.0, float(h.get("approx_radius_nm") or 0.4) * 1.15))
        clon, clat = lon0, lat0
    # Bearing from start (-axis) to end (+axis), clockwise from North
    brg = (math.degrees(math.atan2(axis[0], axis[1])) + 360.0) % 360.0
    pts_ll = []
    for i in range(N_SAMPLES):
        t = -1.0 + 2.0 * i / (N_SAMPLES - 1)
        d_east_nm = t * half * axis[0]
        d_north_nm = t * half * axis[1]
        pts_ll.append((clon + d_east_nm / (60.0 * cosl), clat + d_north_nm / 60.0))
    return pts_ll, round(half * 2.0, 2), int(round(brg)) % 360


def main():
    gpkg = get_tile_scheme()
    con = sqlite3.connect(gpkg)
    table = [r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'BlueTopo_Tile_Scheme_%'")][0]
    rtree = f"rtree_{table}_geom"
    readers = {}

    def sample_ll(lon, lat):
        rows = con.execute(
            f"SELECT a.tile, a.GeoTIFF_Link FROM {table} a JOIN {rtree} r ON a.fid=r.id "
            "WHERE a.GeoTIFF_Link IS NOT NULL AND r.minx<=? AND r.maxx>=? AND r.miny<=? AND r.maxy>=?",
            (lon, lon, lat, lat),
        ).fetchall()
        if not rows:
            return None, None
        e, n = ll_to_utm10(lon, lat)
        for tile, url in rows:
            if tile not in readers:
                readers[tile] = CogReader(url)
            z = readers[tile].sample_utm(e, n)
            if z is not None:
                sep = datum_sep(lon, lat)
                return round(-(z + sep) * M2FT, 1), tile
        return None, None

    profiles = {}
    for path in sorted(glob.glob(os.path.join(SRC, "*.json"))):
        if os.path.basename(path) == "profiles.json":
            continue
        d = json.load(open(path, encoding="utf-8"))
        for h in [d] + (d.get("sub_holes") or []):
            sid = h["spot_id"]
            pts_ll, span_nm, brg = transect_for(h)
            vals, tiles = [], set()
            for lon, lat in pts_ll:
                ft, tile = sample_ll(lon, lat)
                vals.append(ft)
                if tile:
                    tiles.add(tile)
            valid = [v for v in vals if v is not None and v >= 0]
            if len(valid) >= 8:
                from_dir = COMPASS[int(round(((brg + 180) % 360) / 45.0)) % 8]
                to_dir = COMPASS[int(round(brg / 45.0)) % 8]
                profiles[sid] = {
                    "span_nm": span_nm,
                    "bearing_deg": brg,
                    "from_dir": from_dir,
                    "to_dir": to_dir,
                    "samples_ft": vals,
                    "min_ft": round(min(valid), 1),
                    "max_ft": round(max(valid), 1),
                    "tiles": sorted(tiles),
                    "source": "NOAA OCS BlueTopo (4 m COG, ft below MLLW)",
                }
                print(f"OK   {sid:30s} {len(valid):2d}/{N_SAMPLES} pts  {min(valid):5.1f}-{max(valid):5.1f} ft  span={span_nm:.2f} nm ({from_dir}->{to_dir}) tiles={sorted(tiles)}")
            else:
                print(f"NONE {sid:30s} {len(valid):2d}/{N_SAMPLES} pts (outside US BlueTopo)")

    with open(OUT, "w", encoding="utf-8") as fh:
        json.dump(profiles, fh, ensure_ascii=False, separators=(",", ":"))
    print(f"build_hotspot_profiles: wrote {len(profiles)} profiles -> {os.path.relpath(OUT, ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
