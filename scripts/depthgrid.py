#!/usr/bin/env python3
"""Read a window of NOAA OCS BlueTopo as a depth grid in feet below MLLW (dev-time tool).

NOAA's BlueTopo tiles are public GeoTIFFs (s3://noaa-ocs-nationalbathymetry-pds: 4 m, elevation in
metres on NAVD88, an uncertainty band, deflate-compressed). This reads just that layout with numpy,
averages to 8 m as scripts/build_depth_bands.py does, and converts to feet below MLLW with the same
CO-OPS station separations. Cells with uncertainty over 10 m, and cells with no data, come out NaN.
Land is negative. Nothing is drawn or estimated here.

Needs numpy and scipy only. Tiles are cached under ../depthwork (or $DEPTHWORK), outside the repo.
API: window(lon, lat, half_nm) -> Grid with .depth[y, x], .cell(lon, lat), .lonlat(row, col), .slope()
"""
import math
import os
import sqlite3
import struct
import urllib.request
import zlib

import numpy as np
from scipy.interpolate import LinearNDInterpolator, NearestNDInterpolator

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WORK = os.environ.get("DEPTHWORK", os.path.join(ROOT, "..", "depthwork"))
BUCKET = "https://noaa-ocs-nationalbathymetry-pds.s3.amazonaws.com"
M2FT, NMM, MAX_UNC_M, RES = 3.28084, 1852.0, 10.0, 4  # native cell size in metres
EPSG = 26910  # every tile here is UTM 10N (NAD83), within a metre of WGS84
# NOAA CO-OPS tidal datums, epoch 1983-2001: NAVD88 minus MLLW in metres, blended linearly between
# stations as in build_depth_bands.py. (lon, lat, separation)
STATIONS = [
    (-124.6016, 48.3707, 0.256), (-124.2970, 48.2633, 0.176), (-123.4400, 48.1250, 0.129), (-123.4130, 48.1400, 0.097),
    (-122.6858, 48.3428, 0.100), (-122.4950, 48.7450, 0.147), (-122.7650, 48.9917, 0.310), (-122.3473, 48.1068, 0.619),
    (-122.3223, 48.0883, 0.596), (-122.2880, 48.0650, 0.622), (-122.2272, 48.0349, 0.575), (-122.2230, 47.9800, 0.620),
    (-122.8500, 47.7617, 0.814), (-122.3393, 47.6026, 0.715), (-122.3620, 47.5850, 0.727), (-122.4133, 47.2667, 0.729),
]
_SEP = None


def sep_m(lon, lat):
    """NAVD88 minus MLLW in metres at lon/lat: linear between the three nearest stations, nearest outside."""
    global _SEP
    if _SEP is None:
        s = np.array(STATIONS)
        _SEP = (LinearNDInterpolator(s[:, :2], s[:, 2]), NearestNDInterpolator(s[:, :2], s[:, 2]))
    lon, lat = np.broadcast_arrays(np.asarray(lon, float), np.asarray(lat, float))
    v = _SEP[0](lon, lat)
    return np.where(np.isfinite(v), v, _SEP[1](lon, lat))


# ---- WGS84 lon/lat <-> UTM zone 10, Snyder's formulas on GRS80 ----
_A, _F = 6378137.0, 1 / 298.257222101
_E2, _EP2, _K0 = _F * (2 - _F), _F * (2 - _F) / (1 - _F * (2 - _F)), 0.9996
_CM = math.radians(-123)
_M = (1 - _E2 / 4 - 3 * _E2 ** 2 / 64 - 5 * _E2 ** 3 / 256, 3 * _E2 / 8 + 3 * _E2 ** 2 / 32 + 45 * _E2 ** 3 / 1024,
      15 * _E2 ** 2 / 256 + 45 * _E2 ** 3 / 1024, 35 * _E2 ** 3 / 3072)


def ll2utm(lon, lat):
    lam, phi = np.radians(np.asarray(lon, float)), np.radians(np.asarray(lat, float))
    n = _A / np.sqrt(1 - _E2 * np.sin(phi) ** 2)
    t, c, a = np.tan(phi) ** 2, _EP2 * np.cos(phi) ** 2, np.cos(phi) * (lam - _CM)
    m = _A * (_M[0] * phi - _M[1] * np.sin(2 * phi) + _M[2] * np.sin(4 * phi) - _M[3] * np.sin(6 * phi))
    return (_K0 * n * (a + (1 - t + c) * a ** 3 / 6 + (5 - 18 * t + t * t + 72 * c - 58 * _EP2) * a ** 5 / 120) + 500000.0,
            _K0 * (m + n * np.tan(phi) * (a ** 2 / 2 + (5 - t + 9 * c + 4 * c * c) * a ** 4 / 24 +
                                          (61 - 58 * t + t * t + 600 * c - 330 * _EP2) * a ** 6 / 720)))


def utm2ll(x, y):
    e1 = (1 - math.sqrt(1 - _E2)) / (1 + math.sqrt(1 - _E2))
    x, y = np.asarray(x, float) - 500000.0, np.asarray(y, float)
    mu = y / _K0 / (_A * _M[0])
    p1 = mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * np.sin(2 * mu) + (21 * e1 ** 2 / 16 - 55 * e1 ** 4 / 32) * np.sin(4 * mu) + \
        (151 * e1 ** 3 / 96) * np.sin(6 * mu) + (1097 * e1 ** 4 / 512) * np.sin(8 * mu)
    c1, t1 = _EP2 * np.cos(p1) ** 2, np.tan(p1) ** 2
    n1 = _A / np.sqrt(1 - _E2 * np.sin(p1) ** 2)
    r1 = _A * (1 - _E2) / (1 - _E2 * np.sin(p1) ** 2) ** 1.5
    d = x / (n1 * _K0)
    return ((d - (1 + 2 * t1 + c1) * d ** 3 / 6 + (5 - 2 * c1 + 28 * t1 - 3 * c1 * c1 + 8 * _EP2 + 24 * t1 * t1) * d ** 5 / 120) / np.cos(p1) + _CM) * 180 / math.pi, \
           (p1 - n1 * np.tan(p1) / r1 * (d ** 2 / 2 - (5 + 3 * t1 + 10 * c1 - 4 * c1 * c1 - 9 * _EP2) * d ** 4 / 24 +
                                         (61 + 90 * t1 + 298 * c1 + 45 * t1 * t1 - 252 * _EP2 - 3 * c1 * c1) * d ** 6 / 720)) * 180 / math.pi


# ---- tiles ----
def _download(url, path):
    if not os.path.exists(path):
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "SalishTides/0.1"}), timeout=300) as resp, open(path + ".part", "wb") as fh:
            while True:
                chunk = resp.read(1 << 20)
                if not chunk:
                    break
                fh.write(chunk)
        os.replace(path + ".part", path)
    return path


def index():
    """{tile: (url, W, S, E, N)} from the bucket's newest tile-scheme GPKG (read with sqlite3; its
    polygons carry a plain four-double envelope, which is rounded to 0.001 degree)."""
    req = urllib.request.Request(BUCKET + "/?list-type=2&prefix=BlueTopo/_BlueTopo_Tile_Scheme/", headers={"User-Agent": "SalishTides/0.1"})
    with urllib.request.urlopen(req, timeout=60) as resp:
        listing = resp.read().decode()
    keys = sorted(k.split("</Key>")[0] for k in listing.split("<Key>")[1:] if k.split("</Key>")[0].endswith(".gpkg"))
    path = _download(BUCKET + "/" + keys[-1], os.path.join(WORK, "scheme", keys[-1].rsplit("/", 1)[1]))
    con = sqlite3.connect("file:" + path.replace("\\", "/") + "?mode=ro", uri=True)
    table = con.execute("select table_name from gpkg_contents").fetchone()[0]
    out = {}
    for tile, link, geom in con.execute(f"select tile, GeoTIFF_Link, geom from '{table}'"):
        if link and geom[:2] == b"GP" and ((geom[3] >> 1) & 7) == 1:  # GPKG header: magic, version, flags; envelope type 1
            w, e, s, n = struct.unpack("<4d", geom[8:40])
            out[tile] = (link, w, s, e, n)
    return out


def _ifd(raw, off, bo):
    """Numeric and ASCII tags of one image file directory, keyed by tag number."""
    tags = {}
    for i in range(struct.unpack(bo + "H", raw[off:off + 2])[0]):
        tag, typ, cnt, val = struct.unpack(bo + "HHII", raw[off + 2 + 12 * i:off + 14 + 12 * i])
        fmt = {1: "B", 2: "B", 3: "H", 4: "I", 11: "f", 12: "d"}.get(typ)
        if fmt:
            width = cnt * struct.calcsize(fmt)
            data = raw[off + 10 + 12 * i:off + 10 + 12 * i + width] if width <= 4 else raw[val:val + width]  # short values sit in the entry
            tags[tag] = (bytes(data).split(b"\0")[0].decode("ascii", "replace").strip(),) if typ == 2 else struct.unpack(bo + str(cnt) + fmt, data)
    return tags


def read_tile(path, x0, y0, x1, y1):
    """Elevation and uncertainty (m) of one cached tile over the UTM window, on the tile's own 4 m lattice:
    (depth_m, uncertainty_m, x of the first column, y of the first row), or None when the window misses it."""
    with open(path, "rb") as fh:
        raw = fh.read()
    bo = "<" if raw[:2] == b"II" else ">"
    t = _ifd(raw, struct.unpack(bo + "I", raw[4:8])[0], bo)
    keys = dict(zip(t.get(34735, ())[4::4], t.get(34735, ())[7::4]))
    if t.get(259) != (8,) or t.get(317, (1,)) != (1,) or t.get(284) != (1,) or keys.get(3072) != EPSG:
        raise ValueError(f"{os.path.basename(path)}: not a plain deflate, chunky, UTM 10N BlueTopo tile")
    ox, oy, px, spp = t[33922][3], t[33922][4], t[33550][0], t[277][0]
    w, h, tw, th = t[256][0], t[257][0], t[322][0], t[323][0]
    c0, c1, r0, r1 = max(0, int((x0 - ox) / px)), min(w, int(math.ceil((x1 - ox) / px))), max(0, int((oy - y1) / px)), min(h, int(math.ceil((oy - y0) / px)))
    if c1 <= c0 or r1 <= r0:
        return None
    z, u = np.full((r1 - r0, c1 - c0), np.nan, "float32"), np.full((r1 - r0, c1 - c0), np.nan, "float32")
    for tc in range(c0 // tw, (c1 - 1) // tw + 1):
        for tr in range(r0 // th, (r1 - 1) // th + 1):
            k = tr * math.ceil(w / tw) + tc
            blk = np.frombuffer(zlib.decompress(raw[t[324][k]:t[324][k] + t[325][k]]), bo + str(tw * th * spp) + "f4").reshape(th, tw, spp)
            rr0, rr1, cc0, cc1 = max(r0, tr * th), min(r1, (tr + 1) * th), max(c0, tc * tw), min(c1, (tc + 1) * tw)
            z[rr0 - r0:rr1 - r0, cc0 - c0:cc1 - c0] = blk[rr0 - tr * th:rr1 - tr * th, cc0 - tc * tw:cc1 - tc * tw, 0]
            u[rr0 - r0:rr1 - r0, cc0 - c0:cc1 - c0] = blk[rr0 - tr * th:rr1 - tr * th, cc0 - tc * tw:cc1 - tc * tw, 1]
    nd = t.get(42113, ("",))[0]  # GDAL_NODATA arrives as text, "110" on these tiles
    if nd:
        z[z == float(nd)] = u[u == float(nd)] = np.nan
    return z, u, ox + c0 * px, oy - r0 * px


class Grid:
    """Depth in feet below MLLW on a metric lattice; (x0, y0) is the UTM position of the grid's north-west corner."""

    def __init__(self, depth, x0, y0, res=8):
        self.depth, self.x0, self.y0, self.res = depth, float(x0), float(y0), res

    def cell(self, lon, lat):
        """Fractional row, col of a lon/lat; row 0 is the north edge."""
        x, y = ll2utm(lon, lat)
        return (self.y0 - float(y)) / self.res, (float(x) - self.x0) / self.res

    def lonlat(self, row, col):
        return utm2ll(self.x0 + (np.asarray(col, float) + 0.5) * self.res, self.y0 - (np.asarray(row, float) + 0.5) * self.res)

    def slope(self):
        """Bottom slope in feet per nautical mile from 5 x 5 cell (40 m) means; NaN where a neighbour has no value."""
        with np.errstate(invalid="ignore"):
            m = box_mean(self.depth, 5)
            d = np.gradient(m, self.res)
        return np.sqrt(d[0] ** 2 + d[1] ** 2) * NMM


def box_mean(a, k):
    """Mean over the k x k box around each cell, ignoring NaN; cells with no value in the box stay NaN."""
    pad, h, w = k // 2, a.shape[0], a.shape[1]
    f, c = np.pad(np.nan_to_num(a, nan=0.0), pad), np.pad(np.isfinite(a).astype("float32"), pad)
    out, cnt = np.zeros(a.shape, "float32"), np.zeros(a.shape, "float32")
    for dr in range(-pad, pad + 1):
        for dc in range(-pad, pad + 1):
            out += f[pad + dr:pad + dr + h, pad + dc:pad + dc + w]
            cnt += c[pad + dr:pad + dr + h, pad + dc:pad + dc + w]
    with np.errstate(invalid="ignore", divide="ignore"):
        return np.where(cnt > 0, out / cnt, np.nan).astype("float32")


def assemble(z4, u4, x0, y0, res):
    """Native 4 m elevation and uncertainty -> Grid: each cell the mean of its valid 4 m cells, feet below MLLW."""
    kk = res // RES
    z4, u4 = z4.reshape(-1, kk, z4.shape[1] // kk, kk), u4.reshape(-1, kk, u4.shape[1] // kk, kk)
    with np.errstate(invalid="ignore"):
        n = np.isfinite(z4).sum(axis=(1, 3))
        z, u = np.nansum(z4, axis=(1, 3)) / n, np.fmax.reduce(u4, axis=(1, 3))  # the widest uncertainty; NaN only where no 4 m cell has a value
    z[n == 0] = np.nan
    rows, cols = np.indices(z.shape)
    lo, la = utm2ll(x0 + (cols + 0.5) * res, y0 - (rows + 0.5) * res)
    depth = -(z + sep_m(lo, la)) * M2FT
    depth[np.isfinite(u) & (u > MAX_UNC_M)] = np.nan
    return Grid(depth.astype("float32"), x0, y0, res)


def window(lon, lat, half_nm, res=8, idx=None):
    """Grid around a point (a square of half-width half_nm) from every tile that touches it."""
    idx = index() if idx is None else idx
    k = math.cos(math.radians(lat))
    (wx,), (ex,) = (ll2utm([lon + sign * half_nm / 60 / k], [lat])[0] for sign in (-1, 1))
    (_, sy), (_, ny) = ll2utm([lon], [lat - half_nm / 60]), ll2utm([lon], [lat + half_nm / 60])
    phase, z4 = None, None
    for url, w, s, e, n in idx.values():  # the index rounds envelopes to 0.001 degree: widen by half of that
        (tx0, tx1) = (ll2utm([edge], [lat])[0][0] for edge in (w - 0.0015, e + 0.0015))
        (_, ty0), (_, ty1) = ll2utm([lon], [s - 0.0015]), ll2utm([lon], [n + 0.0015])
        if tx1 < wx or tx0 > ex or ty0 > ny or ty1 < sy:
            continue
        got = read_tile(_download(url, os.path.join(WORK, "bluetopo", os.path.basename(url))), wx, sy, ex, ny)
        if got is None:
            continue
        tz, tu, ox, oy = got
        if phase is None:
            phase = (ox % RES, oy % RES)
            x0, y0 = math.floor((wx - phase[0]) / res) * res + phase[0], math.ceil((ny - phase[1]) / res) * res + phase[1]
            rows, cols = (int((y0 - sy) // res) + 1) * (res // RES), (int((ex - x0) // res) + 1) * (res // RES)
            z4, u4 = np.full((rows, cols), np.nan, "float32"), np.full((rows, cols), np.nan, "float32")
        if (ox % RES, oy % RES) != phase:
            raise ValueError(f"{os.path.basename(url)}: its 4 m lattice does not line up with the other tiles")
        r, c = int(round((y0 - oy) / RES)), int(round((ox - x0) / RES))  # block corner in native cells, never north or west of the grid
        lay(z4, u4, r, c, tz, tu)
    if z4 is None:
        raise ValueError(f"no BlueTopo tile covers {lat:.4f}, {lon:.4f}")
    return assemble(z4, u4, x0, y0, res)


def lay(z4, u4, r, c, tz, tu):
    """Copy a tile's cells into the mosaic at native row r, column c. Neighbouring tiles overlap by a few
    cells and each tile's outermost cells are empty, so a cell that already has a value keeps it."""
    h, w = min(tz.shape[0], z4.shape[0] - r), min(tz.shape[1], z4.shape[1] - c)
    take = ~np.isfinite(z4[r:r + h, c:c + w]) & np.isfinite(tz[:h, :w])
    z4[r:r + h, c:c + w][take] = tz[:h, :w][take]
    u4[r:r + h, c:c + w][take] = tu[:h, :w][take]
