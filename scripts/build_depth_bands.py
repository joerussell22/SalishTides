#!/usr/bin/env python3
"""Build Puget Sound Marine Areas 9-11 MLLW depth-band & 30 ft contour PMTiles.

Source:
  NOAA Office of Coast Survey — BlueTopo National Bathymetry (Public Domain)
  S3 bucket: https://noaa-ocs-nationalbathymetry-pds.s3.amazonaws.com/BlueTopo/
  Tile scheme: BlueTopo_Tile_Scheme_20261222_195712.gpkg

Vertical Datum & Conversion:
  BlueTopo grids are referenced to NAVD88 (meters).
  Converted to Mean Lower Low Water (MLLW, feet) using the official NOAA CO-OPS
  Seattle (9447130) datum relationship: NAVD88 - MLLW = +0.715 m
  (Tacoma 9446484 = +0.729 m, <0.05 ft difference across Marine Areas 9-11):
      depth_ft_mllw = -(elev_navd88_m + 0.715) * 3.28084

Outputs (committed to git; zero GeoTIFFs stored in git):
  - site/tiles/puget_sound_depth_9_11.pmtiles  (PMTiles v3, gzipped MVT, z=8..12, <50 MB)
  - tiles/depth_bands_manifest.json            (provenance, datum, tile list, sha256)

Stdlib + numpy only ($0, keyless public HTTPS).
"""
from __future__ import annotations

import concurrent.futures
import datetime as dt
import gzip
import hashlib
import json
import math
import pathlib
import sqlite3
import struct
import sys
import tempfile
import urllib.request
import zlib
from collections import defaultdict
from typing import Any

import numpy as np

ROOT = pathlib.Path(__file__).resolve().parents[1]
OUT_PMTILES = ROOT / "site" / "tiles" / "puget_sound_depth_9_11.pmtiles"
OUT_MANIFEST = ROOT / "tiles" / "depth_bands_manifest.json"

BLUETOPO_BASE = "https://noaa-ocs-nationalbathymetry-pds.s3.amazonaws.com/BlueTopo"
TILE_SCHEME_KEY = "_BlueTopo_Tile_Scheme/BlueTopo_Tile_Scheme_20261222_195712.gpkg"
TILE_SCHEME_URL = f"{BLUETOPO_BASE}/{TILE_SCHEME_KEY}"

# Puget Sound Marine Areas 9 (Admiralty Inlet), 10 (Seattle/Bremerton), 11 (Tacoma/Vashon)
BBOX = (-122.78, 47.24, -122.22, 48.20)  # (min_lon, min_lat, max_lon, max_lat)
NAVD88_MINUS_MLLW_M = 0.715  # NOAA CO-OPS 9447130 Seattle (verified: NAVD88=3.134m, MLLW=2.419m)
M_TO_FT = 3.280839895013123

CONTOUR_LEVELS_FT = (30, 60, 90, 120, 150, 180, 210, 240, 270, 300)
BAND_MIN_FT = 90.0
BAND_MAX_FT = 120.0
MIN_ZOOM = 8
MAX_ZOOM = 12
EXTENT = 4096


# ---------------------------------------------------------------------------
# Exact UTM Zone 10N (NAD83 / GRS80 ~ WGS84) -> Lon/Lat vectorized inverse
# ---------------------------------------------------------------------------
def utm10n_to_lonlat(easting: np.ndarray, northing: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    a = 6378137.0
    f = 1.0 / 298.257222101
    e2 = f * (2.0 - f)
    ep2 = e2 / (1.0 - e2)
    k0 = 0.9996
    lon0 = math.radians(-123.0)  # UTM Zone 10 central meridian

    x = easting - 500000.0
    y = northing
    m = y / k0
    mu = m / (a * (1.0 - e2 / 4.0 - 3.0 * e2**2 / 64.0 - 5.0 * e2**3 / 256.0))
    e1 = (1.0 - math.sqrt(1.0 - e2)) / (1.0 + math.sqrt(1.0 - e2))
    phi1 = (
        mu
        + (3.0 * e1 / 2.0 - 27.0 * e1**3 / 32.0) * np.sin(2.0 * mu)
        + (21.0 * e1**2 / 16.0 - 55.0 * e1**4 / 32.0) * np.sin(4.0 * mu)
        + (151.0 * e1**3 / 96.0) * np.sin(6.0 * mu)
        + (1097.0 * e1**4 / 512.0) * np.sin(8.0 * mu)
    )
    sinp = np.sin(phi1)
    cosp = np.cos(phi1)
    tanp = np.tan(phi1)
    n1 = a / np.sqrt(1.0 - e2 * sinp * sinp)
    t1 = tanp * tanp
    c1 = ep2 * cosp * cosp
    r1 = a * (1.0 - e2) / np.power(1.0 - e2 * sinp * sinp, 1.5)
    d = x / (n1 * k0)

    lat = phi1 - (n1 * tanp / r1) * (
        d**2 / 2.0
        - (5.0 + 3.0 * t1 + 10.0 * c1 - 4.0 * c1**2 - 9.0 * ep2) * d**4 / 24.0
        + (61.0 + 90.0 * t1 + 298.0 * c1 + 45.0 * t1**2 - 252.0 * ep2 - 3.0 * c1**2) * d**6 / 720.0
    )
    lon = lon0 + (
        d
        - (1.0 + 2.0 * t1 + c1) * d**3 / 6.0
        + (5.0 - 2.0 * c1 + 28.0 * t1 - 3.0 * c1**2 + 8.0 * ep2 + 24.0 * t1**2) * d**5 / 120.0
    ) / cosp
    return np.degrees(lon), np.degrees(lat)


# ---------------------------------------------------------------------------
# Cloud-Optimized GeoTIFF (COG) overview reader (HTTP Range + zlib DEFLATE)
# ---------------------------------------------------------------------------
def _parse_ifd(buf: bytes, off: int) -> tuple[dict[int, Any], int]:
    n = struct.unpack_from("<H", buf, off)[0]
    tags: dict[int, Any] = {}
    pos = off + 2
    for _ in range(n):
        tag, typ, cnt = struct.unpack_from("<HHI", buf, pos)
        raw = buf[pos + 8 : pos + 12]
        if typ == 3 and cnt == 1:
            v: Any = struct.unpack_from("<H", raw, 0)[0]
        elif typ == 4 and cnt == 1:
            v = struct.unpack_from("<I", raw, 0)[0]
        elif typ == 12 and cnt <= 6:
            doff = struct.unpack_from("<I", raw, 0)[0]
            v = struct.unpack_from(f"<{cnt}d", buf, doff) if doff + cnt * 8 <= len(buf) else None
        else:
            v = (typ, cnt, struct.unpack_from("<I", raw, 0)[0])
        tags[tag] = v
        pos += 12
    nxt = struct.unpack_from("<I", buf, pos)[0]
    return tags, nxt


def fetch_bluetopo_overview(url: str, target_ifd: int = 3) -> tuple[np.ndarray, float, float, float, float] | None:
    """Fetch a single COG overview (~32m at IFD 3) via HTTP Range; return (depth_ft_mllw, x0, y0, dx, dy)."""
    req = urllib.request.Request(url, headers={"Range": "bytes=0-32767"})
    with urllib.request.urlopen(req, timeout=25) as r:
        hdr = r.read()
    if hdr[:2] != b"II" or struct.unpack_from("<H", hdr, 2)[0] != 42:
        return None
    off = struct.unpack_from("<I", hdr, 4)[0]
    ifds: list[dict[int, Any]] = []
    while off and off < len(hdr) - 16 and len(ifds) <= target_ifd:
        t, off = _parse_ifd(hdr, off)
        ifds.append(t)
    if not ifds or 33550 not in ifds[0] or 33922 not in ifds[0]:
        return None
    t0 = ifds[0]
    w0, h0 = int(t0[256]), int(t0[257])
    scale = t0[33550]
    tie = t0[33922]
    x0, y0 = float(tie[3]), float(tie[4])
    sx0, sy0 = float(scale[0]), float(scale[1])

    # Choose target_ifd (or deepest available IFD that fits in a single tile)
    use_idx = min(target_ifd, len(ifds) - 1)
    while use_idx < len(ifds) - 1 and not isinstance(ifds[use_idx].get(324), int):
        use_idx += 1
    ti = ifds[use_idx]
    if not isinstance(ti.get(324), int) or not isinstance(ti.get(325), int):
        return None
    if ti.get(259) != 8:  # DEFLATE
        return None
    tw, th = int(ti[322]), int(ti[323])
    w, h = int(ti[256]), int(ti[257])
    spp = int(ti.get(277, 1))
    pred = int(ti.get(317, 1))
    toff, tcnt = int(ti[324]), int(ti[325])

    if toff + tcnt <= len(hdr):
        comp = hdr[toff : toff + tcnt]
    else:
        req2 = urllib.request.Request(url, headers={"Range": f"bytes={toff}-{toff + tcnt - 1}"})
        with urllib.request.urlopen(req2, timeout=25) as r2:
            comp = r2.read()
    raw = zlib.decompress(comp)
    if pred == 3:
        arr = np.cumsum(np.frombuffer(raw, dtype=np.uint8).reshape(th, -1), axis=1, dtype=np.uint8)
        stride = tw * spp
        b = np.empty((th, stride, 4), dtype=np.uint8)
        for k in range(4):
            b[:, :, k] = arr[:, k * stride : (k + 1) * stride]
        vals = b.view(">f4").reshape(th, tw, spp)
    else:
        vals = np.frombuffer(raw, dtype="<f4").reshape(th, tw, spp)

    elev_navd88 = vals[:h, :w, 0].astype(np.float64)
    depth_ft = -(elev_navd88 + NAVD88_MINUS_MLLW_M) * M_TO_FT
    dx = (w0 * sx0) / float(w)
    dy = (h0 * sy0) / float(h)
    return depth_ft, x0, y0, dx, dy


# ---------------------------------------------------------------------------
# Marching-squares contour extraction + 90-120 ft band strip polygons
# ---------------------------------------------------------------------------
_MS_EDGES: dict[int, list[tuple[int, int]]] = {
    1: [(3, 2)], 2: [(2, 1)], 3: [(3, 1)], 4: [(0, 1)],
    5: [(3, 0), (1, 2)], 6: [(0, 2)], 7: [(3, 0)], 8: [(0, 3)],
    9: [(0, 2)], 10: [(0, 1), (2, 3)], 11: [(0, 1)], 12: [(1, 3)],
    13: [(1, 2)], 14: [(2, 3)],
}


def extract_contours(depth: np.ndarray, lon_grid: np.ndarray, lat_grid: np.ndarray, level: float) -> list[list[tuple[float, float]]]:
    """Extract marching-squares segments at `level` ft and chain them into polylines."""
    v00 = depth[:-1, :-1]
    v10 = depth[:-1, 1:]
    v11 = depth[1:, 1:]
    v01 = depth[1:, :-1]
    finite = np.isfinite(v00) & np.isfinite(v10) & np.isfinite(v11) & np.isfinite(v01)
    c00 = v00 >= level
    c10 = v10 >= level
    c11 = v11 >= level
    c01 = v01 >= level
    idx = (c00.astype(np.uint8) << 3) | (c10.astype(np.uint8) << 2) | (c11.astype(np.uint8) << 1) | c01.astype(np.uint8)
    active = finite & (idx != 0) & (idx != 15)
    ys, xs = np.nonzero(active)
    if ys.size == 0:
        return []

    def interp(va: float, vb: float) -> float:
        d = vb - va
        return 0.5 if abs(d) < 1e-9 else max(0.0, min(1.0, (level - va) / d))

    adj: dict[tuple[int, int], list[tuple[int, int]]] = defaultdict(list)
    pts: dict[tuple[int, int], tuple[float, float]] = {}

    for r, c in zip(ys.tolist(), xs.tolist()):
        code = int(idx[r, c])
        edges = _MS_EDGES.get(code)
        if not edges:
            continue
        a00, a10, a11, a01 = float(v00[r, c]), float(v10[r, c]), float(v11[r, c]), float(v01[r, c])

        def edge_pt(e: int) -> tuple[tuple[int, int], tuple[float, float]]:
            if e == 0:  # top: (r, c) -> (r, c+1)
                t = interp(a00, a10)
                k = (r * 2, c * 2 + 1)
                p = (float(lon_grid[r, c]) + t * (float(lon_grid[r, c + 1]) - float(lon_grid[r, c])),
                     float(lat_grid[r, c]) + t * (float(lat_grid[r, c + 1]) - float(lat_grid[r, c])))
            elif e == 1:  # right: (r, c+1) -> (r+1, c+1)
                t = interp(a10, a11)
                k = (r * 2 + 1, (c + 1) * 2)
                p = (float(lon_grid[r, c + 1]) + t * (float(lon_grid[r + 1, c + 1]) - float(lon_grid[r, c + 1])),
                     float(lat_grid[r, c + 1]) + t * (float(lat_grid[r + 1, c + 1]) - float(lat_grid[r, c + 1])))
            elif e == 2:  # bottom: (r+1, c) -> (r+1, c+1)
                t = interp(a01, a11)
                k = ((r + 1) * 2, c * 2 + 1)
                p = (float(lon_grid[r + 1, c]) + t * (float(lon_grid[r + 1, c + 1]) - float(lon_grid[r + 1, c])),
                     float(lat_grid[r + 1, c]) + t * (float(lat_grid[r + 1, c + 1]) - float(lat_grid[r + 1, c])))
            else:  # left: (r, c) -> (r+1, c)
                t = interp(a00, a01)
                k = (r * 2 + 1, c * 2)
                p = (float(lon_grid[r, c]) + t * (float(lon_grid[r + 1, c]) - float(lon_grid[r, c])),
                     float(lat_grid[r, c]) + t * (float(lat_grid[r + 1, c]) - float(lat_grid[r, c])))
            return k, p

        for e1, e2 in edges:
            k1, p1 = edge_pt(e1)
            k2, p2 = edge_pt(e2)
            pts[k1] = p1
            pts[k2] = p2
            adj[k1].append(k2)
            adj[k2].append(k1)

    # Chain segments into polylines
    visited_edges: set[tuple[tuple[int, int], tuple[int, int]]] = set()
    lines: list[list[tuple[float, float]]] = []
    # Start from degree-1 endpoints first, then closed loops
    nodes = [k for k, nbrs in adj.items() if len(nbrs) == 1] + [k for k, nbrs in adj.items() if len(nbrs) != 1]
    for start in nodes:
        for nxt in adj[start]:
            ek = (start, nxt) if start < nxt else (nxt, start)
            if ek in visited_edges:
                continue
            chain = [pts[start], pts[nxt]]
            visited_edges.add(ek)
            cur = nxt
            while True:
                moved = False
                for cand in adj[cur]:
                    ek2 = (cur, cand) if cur < cand else (cand, cur)
                    if ek2 not in visited_edges:
                        visited_edges.add(ek2)
                        chain.append(pts[cand])
                        cur = cand
                        moved = True
                        break
                if not moved:
                    break
            if len(chain) >= 2:
                lines.append(chain)
    return lines


def extract_band_polygons(depth: np.ndarray, lon_grid: np.ndarray, lat_grid: np.ndarray, lo: float, hi: float) -> list[list[tuple[float, float]]]:
    """Extract merged horizontal-run cell polygons where lo <= depth <= hi (clockwise rings)."""
    mask = np.isfinite(depth) & (depth >= lo) & (depth <= hi)
    h, w = mask.shape
    polys: list[list[tuple[float, float]]] = []
    if not np.any(mask):
        return polys
    for r in range(h - 1):
        row = mask[r, :-1]
        if not np.any(row):
            continue
        c = 0
        n = w - 1
        while c < n:
            if not row[c]:
                c += 1
                continue
            c0 = c
            while c < n and row[c]:
                c += 1
            c1 = c
            # Polygon covering columns [c0..c1] and rows [r..r+1]
            ring = [
                (float(lon_grid[r, c0]), float(lat_grid[r, c0])),
                (float(lon_grid[r, c1]), float(lat_grid[r, c1])),
                (float(lon_grid[r + 1, c1]), float(lat_grid[r + 1, c1])),
                (float(lon_grid[r + 1, c0]), float(lat_grid[r + 1, c0])),
                (float(lon_grid[r, c0]), float(lat_grid[r, c0])),
            ]
            polys.append(ring)
    return polys


# ---------------------------------------------------------------------------
# Minimal Mapbox Vector Tile (MVT v2 protobuf) + PMTiles v3 writer
# ---------------------------------------------------------------------------
def _varint(v: int) -> bytes:
    out = bytearray()
    while v >= 0x80:
        out.append((v & 0x7F) | 0x80)
        v >>= 7
    out.append(v)
    return bytes(out)


def _zigzag(v: int) -> int:
    return (v << 1) ^ (v >> 31)


def _pb_field_bytes(field: int, data: bytes) -> bytes:
    return _varint((field << 3) | 2) + _varint(len(data)) + data


def _pb_field_varint(field: int, val: int) -> bytes:
    return _varint((field << 3) | 0) + _varint(val)


def _pb_packed_uint32(field: int, vals: list[int]) -> bytes:
    body = b"".join(_varint(v) for v in vals)
    return _pb_field_bytes(field, body)


def _lonlat_to_tile_xy(lon: float, lat: float, z: int) -> tuple[float, float]:
    n = 1 << z
    x = (lon + 180.0) / 360.0 * n
    lat_r = math.radians(max(-85.0511, min(85.0511, lat)))
    y = (1.0 - math.log(math.tan(lat_r) + 1.0 / math.cos(lat_r)) / math.pi) / 2.0 * n
    return x, y


def _encode_mvt_layer(name: str, geom_type: int, features: list[tuple[dict[str, Any], list[tuple[int, int]]]]) -> bytes:
    """Encode one MVT v2 layer (geom_type: 2=LINESTRING, 3=POLYGON)."""
    keys: dict[str, int] = {}
    vals: dict[tuple[str, Any], int] = {}
    key_list: list[str] = []
    val_list: list[tuple[str, Any]] = []

    def get_key(k: str) -> int:
        if k not in keys:
            keys[k] = len(key_list)
            key_list.append(k)
        return keys[k]

    def get_val(v: Any) -> int:
        tk = ("b" if isinstance(v, bool) else ("i" if isinstance(v, int) else "s"), v)
        if tk not in vals:
            vals[tk] = len(val_list)
            val_list.append(tk)
        return vals[tk]

    feat_bytes: list[bytes] = []
    for fid, (props, coords) in enumerate(features, 1):
        if geom_type == 2 and len(coords) < 2:
            continue
        if geom_type == 3 and len(coords) < 4:
            continue
        # Encode geometry commands
        cmds: list[int] = []
        cx = cy = 0
        if geom_type == 2:
            x0, y0 = coords[0]
            cmds.extend([(1 | (1 << 3)), _zigzag(x0 - cx), _zigzag(y0 - cy)])
            cx, cy = x0, y0
            pts_rem = []
            for x, y in coords[1:]:
                if x != cx or y != cy:
                    pts_rem.append((x, y))
                    cx, cy = x, y
            if not pts_rem:
                continue
            cx, cy = x0, y0
            cmds.append(2 | (len(pts_rem) << 3))
            for x, y in pts_rem:
                cmds.extend([_zigzag(x - cx), _zigzag(y - cy)])
                cx, cy = x, y
        else:
            ring = coords[:-1] if coords[0] == coords[-1] else coords
            # Ensure clockwise winding in tile coords (positive shoelace area in y-down screen coords)
            area = sum(ring[i][0] * ring[(i + 1) % len(ring)][1] - ring[(i + 1) % len(ring)][0] * ring[i][1] for i in range(len(ring)))
            if area == 0:
                continue
            if area < 0:
                ring = list(reversed(ring))
            x0, y0 = ring[0]
            cmds.extend([(1 | (1 << 3)), _zigzag(x0 - cx), _zigzag(y0 - cy)])
            cx, cy = x0, y0
            cmds.append(2 | ((len(ring) - 1) << 3))
            for x, y in ring[1:]:
                cmds.extend([_zigzag(x - cx), _zigzag(y - cy)])
                cx, cy = x, y
            cmds.append(7 | (1 << 3))  # ClosePath

        tags: list[int] = []
        for k, v in props.items():
            tags.extend([get_key(k), get_val(v)])
        fbuf = _pb_field_varint(1, fid) + _pb_packed_uint32(2, tags) + _pb_field_varint(3, geom_type) + _pb_packed_uint32(4, cmds)
        feat_bytes.append(_pb_field_bytes(2, fbuf))

    if not feat_bytes:
        return b""

    parts = [_pb_field_varint(15, 2), _pb_field_bytes(1, name.encode("utf-8"))]
    parts.extend(feat_bytes)
    for k in key_list:
        parts.append(_pb_field_bytes(3, k.encode("utf-8")))
    for tk, v in val_list:
        if tk == "s":
            vb = _pb_field_bytes(1, str(v).encode("utf-8"))
        elif tk == "i":
            vb = _pb_field_varint(4, int(v))
        else:
            vb = _pb_field_varint(7, 1 if v else 0)
        parts.append(_pb_field_bytes(4, vb))
    parts.append(_pb_field_varint(5, EXTENT))
    return _pb_field_bytes(3, b"".join(parts))


def _zxy_to_tileid(z: int, x: int, y: int) -> int:
    """PMTiles v3 Hilbert curve TileID."""
    if z == 0:
        return 0
    acc = sum((1 << (2 * k)) for k in range(z))
    n = 1 << z
    rx = ry = d = 0
    s = n >> 1
    tx, ty = x, y
    while s > 0:
        rx = 1 if (tx & s) else 0
        ry = 1 if (ty & s) else 0
        d += s * s * ((3 * rx) ^ ry)
        if ry == 0:
            if rx == 1:
                tx = n - 1 - tx
                ty = n - 1 - ty
            tx, ty = ty, tx
        s >>= 1
    return acc + d


def write_pmtiles_v3(out_path: pathlib.Path, tiles: dict[tuple[int, int, int], bytes], metadata: dict[str, Any]) -> None:
    """Write a spec-compliant PMTiles v3 archive with gzipped MVT tiles."""
    items = sorted((_zxy_to_tileid(z, x, y), gzip.compress(raw, compresslevel=6)) for (z, x, y), raw in tiles.items())
    # Deduplicate identical tiles
    data_chunks: list[bytes] = []
    seen_data: dict[bytes, tuple[int, int]] = {}
    entries: list[tuple[int, int, int, int]] = []  # (tile_id, offset, length, run_length)
    cur_off = 0
    for tid, gz in items:
        if gz in seen_data:
            off, ln = seen_data[gz]
        else:
            off, ln = cur_off, len(gz)
            seen_data[gz] = (off, ln)
            data_chunks.append(gz)
            cur_off += ln
        if entries and entries[-1][0] + entries[-1][3] == tid and entries[-1][1] == off and entries[-1][2] == ln:
            prev = entries[-1]
            entries[-1] = (prev[0], prev[1], prev[2], prev[3] + 1)
        else:
            entries.append((tid, off, ln, 1))

    # Serialize PMTiles v3 root directory
    dir_buf = bytearray()
    dir_buf.extend(_varint(len(entries)))
    last_id = 0
    for tid, _, _, _ in entries:
        dir_buf.extend(_varint(tid - last_id))
        last_id = tid
    for _, _, _, rl in entries:
        dir_buf.extend(_varint(rl))
    for _, _, ln, _ in entries:
        dir_buf.extend(_varint(ln))
    for i, (_, off, _, _) in enumerate(entries):
        if i > 0 and off == entries[i - 1][1] + entries[i - 1][2]:
            dir_buf.extend(_varint(0))
        else:
            dir_buf.extend(_varint(off + 1))

    root_dir_gz = gzip.compress(bytes(dir_buf), compresslevel=6)
    meta_gz = gzip.compress(json.dumps(metadata, separators=(",", ":")).encode("utf-8"), compresslevel=6)
    tile_data = b"".join(data_chunks)

    root_dir_off = 127
    root_dir_len = len(root_dir_gz)
    meta_off = root_dir_off + root_dir_len
    meta_len = len(meta_gz)
    leaf_off = meta_off + meta_len
    leaf_len = 0
    tile_data_off = leaf_off
    tile_data_len = len(tile_data)

    min_lon, min_lat, max_lon, max_lat = BBOX
    c_lon, c_lat = (min_lon + max_lon) / 2.0, (min_lat + max_lat) / 2.0
    header = struct.pack(
        "<7sBQQQQQQQQQQQBBBBBBiiiiBii",
        b"PMTiles",
        3,              # spec_version
        root_dir_off,
        root_dir_len,
        meta_off,
        meta_len,
        leaf_off,
        leaf_len,
        tile_data_off,
        tile_data_len,
        len(items),     # addressed_tiles_count
        len(entries),   # tile_entries_count
        len(seen_data), # tile_contents_count
        1,              # clustered = True
        2,              # internal_compression = gzip
        2,              # tile_compression = gzip
        1,              # tile_type = MVT
        MIN_ZOOM,
        MAX_ZOOM,
        int(round(min_lon * 1e7)),
        int(round(min_lat * 1e7)),
        int(round(max_lon * 1e7)),
        int(round(max_lat * 1e7)),
        10,             # center_zoom
        int(round(c_lon * 1e7)),
        int(round(c_lat * 1e7)),
    )
    assert len(header) == 127, f"PMTiles header must be 127 bytes, got {len(header)}"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_bytes(header + root_dir_gz + meta_gz + tile_data)


def main() -> int:
    min_lon, min_lat, max_lon, max_lat = BBOX
    with tempfile.TemporaryDirectory(prefix="salishtides_bluetopo_") as td:
        gpkg = pathlib.Path(td) / "BlueTopo_Tile_Scheme.gpkg"
        print(f"Fetching BlueTopo tile scheme: {TILE_SCHEME_URL}")
        urllib.request.urlretrieve(TILE_SCHEME_URL, gpkg)
        con = sqlite3.connect(str(gpkg))
        cur = con.cursor()
        ft = cur.execute("SELECT table_name FROM gpkg_contents WHERE data_type='features'").fetchone()[0]
        rt = f"rtree_{ft}_geom"
        fids = [r[0] for r in cur.execute(
            f"SELECT id FROM {rt} WHERE maxx >= ? AND minx <= ? AND maxy >= ? AND miny <= ?",
            (min_lon, max_lon, min_lat, max_lat),
        ).fetchall()]
        rows = cur.execute(
            f"SELECT tile, GeoTIFF_Link, Delivered_Date, GeoTIFF_SHA256_Checksum FROM {ft} WHERE fid IN ({','.join('?' * len(fids))})",
            fids,
        ).fetchall()
        con.close()

    print(f"Found {len(rows)} NOAA BlueTopo tiles intersecting Marine Areas 9-11")
    all_contours: list[tuple[int, list[tuple[float, float]]]] = []
    all_bands: list[list[tuple[float, float]]] = []
    used_tiles: list[dict[str, str]] = []

    def process_tile(row: tuple[Any, ...]) -> tuple[dict[str, str], list[tuple[int, list[tuple[float, float]]]], list[list[tuple[float, float]]]] | None:
        tid, url, deliv, sha = str(row[0]), str(row[1]), str(row[2] or ""), str(row[3] or "")
        res = fetch_bluetopo_overview(url, target_ifd=3)
        if res is None:
            return None
        depth, x0, y0, dx, dy = res
        h, w = depth.shape
        xs = x0 + (np.arange(w) + 0.5) * dx
        ys = y0 - (np.arange(h) + 0.5) * dy
        ee, nn = np.meshgrid(xs, ys)
        lon_g, lat_g = utm10n_to_lonlat(ee, nn)
        # Mask pixels outside Marine Areas 9-11 bbox
        oob = (lon_g < min_lon) | (lon_g > max_lon) | (lat_g < min_lat) | (lat_g > max_lat)
        depth[oob] = np.nan
        if not np.any(np.isfinite(depth)):
            return None
        t_contours: list[tuple[int, list[tuple[float, float]]]] = []
        for lvl in CONTOUR_LEVELS_FT:
            for line in extract_contours(depth, lon_g, lat_g, float(lvl)):
                t_contours.append((lvl, line))
        t_bands = extract_band_polygons(depth, lon_g, lat_g, BAND_MIN_FT, BAND_MAX_FT)
        return ({"tile": tid, "url": url, "delivered_date": deliv, "sha256": sha}, t_contours, t_bands)

    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as ex:
        for res in ex.map(process_tile, rows):
            if res is None:
                continue
            meta, tc, tb = res
            used_tiles.append(meta)
            all_contours.extend(tc)
            all_bands.extend(tb)

    print(f"Processed {len(used_tiles)} tiles -> {len(all_contours)} contour polylines, {len(all_bands)} 90-120ft band strips")

    # Bucket geometries into Web Mercator tiles z=MIN_ZOOM..MAX_ZOOM
    mvt_tiles: dict[tuple[int, int, int], bytes] = {}
    for z in range(MIN_ZOOM, MAX_ZOOM + 1):
        tile_bands: dict[tuple[int, int], list[tuple[dict[str, Any], list[tuple[int, int]]]]] = defaultdict(list)
        tile_contours: dict[tuple[int, int], list[tuple[dict[str, Any], list[tuple[int, int]]]]] = defaultdict(list)
        # Decimate contour vertices slightly at lower zooms for compact tiles
        step = 1 if z >= 11 else (2 if z == 10 else 4)

        for ring in all_bands:
            if z < 9:
                continue  # show shaded 90-120ft band from z=9..12
            txs = [_lonlat_to_tile_xy(lon, lat, z) for lon, lat in ring]
            ix0 = min(int(math.floor(x)) for x, _ in txs)
            ix1 = max(int(math.floor(x)) for x, _ in txs)
            iy0 = min(int(math.floor(y)) for _, y in txs)
            iy1 = max(int(math.floor(y)) for _, y in txs)
            for ix in range(ix0, ix1 + 1):
                for iy in range(iy0, iy1 + 1):
                    coords = [(int(round((x - ix) * EXTENT)), int(round((y - iy) * EXTENT))) for x, y in txs]
                    tile_bands[(ix, iy)].append(({"band": "90-120ft", "min_ft": 90, "max_ft": 120, "datum": "MLLW"}, coords))

        for lvl, line in all_contours:
            if z < 10 and lvl not in (30, 60, 90, 120, 180, 240, 300):
                continue
            pts = line[::step]
            if pts[-1] != line[-1]:
                pts = pts + [line[-1]]
            txs = [_lonlat_to_tile_xy(lon, lat, z) for lon, lat in pts]
            ix0 = min(int(math.floor(x)) for x, _ in txs)
            ix1 = max(int(math.floor(x)) for x, _ in txs)
            iy0 = min(int(math.floor(y)) for _, y in txs)
            iy1 = max(int(math.floor(y)) for _, y in txs)
            props = {"depth_ft": lvl, "datum": "MLLW", "is_band_edge": lvl in (90, 120)}
            for ix in range(ix0, ix1 + 1):
                for iy in range(iy0, iy1 + 1):
                    coords = [(int(round((x - ix) * EXTENT)), int(round((y - iy) * EXTENT))) for x, y in txs]
                    tile_contours[(ix, iy)].append((props, coords))

        for key in set(tile_bands.keys()) | set(tile_contours.keys()):
            ix, iy = key
            buf = b""
            if key in tile_bands:
                buf += _encode_mvt_layer("depth_band_90_120", 3, tile_bands[key])
            if key in tile_contours:
                buf += _encode_mvt_layer("contours_30ft", 2, tile_contours[key])
            if buf:
                mvt_tiles[(z, ix, iy)] = buf

    as_of = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    metadata = {
        "name": "SalishTides Puget Sound Depth Bands & 30ft Contours (Marine Areas 9-11)",
        "format": "pbf",
        "attribution": "NOAA Office of Coast Survey BlueTopo (Public Domain); MLLW via NOAA CO-OPS 9447130",
        "vector_layers": [
            {"id": "depth_band_90_120", "minzoom": 9, "maxzoom": MAX_ZOOM, "fields": {"band": "String", "min_ft": "Number", "max_ft": "Number", "datum": "String"}},
            {"id": "contours_30ft", "minzoom": MIN_ZOOM, "maxzoom": MAX_ZOOM, "fields": {"depth_ft": "Number", "datum": "String", "is_band_edge": "Boolean"}},
        ],
    }
    write_pmtiles_v3(OUT_PMTILES, mvt_tiles, metadata)
    pm_size = OUT_PMTILES.stat().st_size
    pm_sha = hashlib.sha256(OUT_PMTILES.read_bytes()).hexdigest()
    print(f"Wrote {OUT_PMTILES} ({pm_size / 1e6:.2f} MB, {len(mvt_tiles)} tiles, sha256={pm_sha[:16]})")
    if pm_size >= 50 * 1024 * 1024:
        raise RuntimeError(f"PMTiles exceeds 50 MB limit: {pm_size} bytes")

    manifest = {
        "schema": "salishtides.depth_bands.v1",
        "as_of": as_of,
        "source": "NOAA Office of Coast Survey — BlueTopo National Bathymetry",
        "source_url": TILE_SCHEME_URL,
        "license": "Public Domain (U.S. Government Work)",
        "datum": "MLLW",
        "source_datum": "NAVD88 (meters)",
        "datum_conversion": "depth_ft_mllw = -(elev_navd88_m + 0.715) * 3.28084 (NOAA CO-OPS Seattle 9447130: NAVD88=3.134m, MLLW=2.419m; Tacoma 9446484 offset=0.729m)",
        "marine_areas": ["9 (Admiralty Inlet)", "10 (Seattle/Bremerton)", "11 (Tacoma/Vashon)"],
        "bbox_wgs84": list(BBOX),
        "contour_interval_ft": 30,
        "contour_levels_ft": list(CONTOUR_LEVELS_FT),
        "highlight_band_ft": [90, 120],
        "output_pmtiles": "site/tiles/puget_sound_depth_9_11.pmtiles",
        "output_bytes": pm_size,
        "output_sha256": pm_sha,
        "zoom_range": [MIN_ZOOM, MAX_ZOOM],
        "mvt_tile_count": len(mvt_tiles),
        "bluetopo_tile_count": len(used_tiles),
        "bluetopo_tiles": sorted(used_tiles, key=lambda x: x["tile"]),
    }
    OUT_MANIFEST.parent.mkdir(parents=True, exist_ok=True)
    OUT_MANIFEST.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {OUT_MANIFEST}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
