#!/usr/bin/env python3
"""Write the chart peek's two files on Home (master design 4.3) from the depth tiles:

- site/assets/home-chart.svg: the 30 ft MLLW contour lines from 30 to 240 ft in the central Sound, in 1000 x H user
  units (about 55 KB gzipped; deeper water is left flat, and the live map has every line).
- site/assets/home-shore.png: a grayscale mask, white where the depth bands are (water) and black on land, 500 x H/2.

No colour is in either file: the page that shows them sets --hc-water and --hc-line, so no hex leaves tokens.css.
Regenerate only when the tiles change:  python scripts/make_home_chart.py

Reads site/tiles/depth_bands.pmtiles at zoom 9. Standard library only, no network.
"""
import gzip
import math
import os
import struct
import sys
import zlib

import pmtiles_reader

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "site", "tiles", "depth_bands.pmtiles")
SVG = os.path.join(ROOT, "site", "assets", "home-chart.svg")
PNG = os.path.join(ROOT, "site", "assets", "home-shore.png")
Z = 9
BOX = (-122.80, -122.25, 47.25, 48.20)   # W, E, S, N: the Sound the tiles cover (site/tiles/README.md)
WIDTH = 1000                             # user units across, about 41 m each
CELL = 1                                 # units per mask pixel: one a pixel, so a 2x zoom shows no steps
TOL = 1.2                                # units, about 50 m: one pixel at the chart peek's own scale
SHALLOW, DEEPEST = 120, 240              # ft: lines to 120 drawn full, to 240 lighter
RAD = math.pi / 180
K = WIDTH / ((BOX[1] - BOX[0]) * RAD)    # units per radian, so x and y keep their proportions
TOP = math.asinh(math.tan(BOX[3] * RAD))
HEIGHT = round((TOP - math.asinh(math.tan(BOX[2] * RAD))) * K)


def tile_of(lon, lat):
    return ((lon + 180) / 360 * 2 ** Z, (1 - math.asinh(math.tan(lat * RAD)) / math.pi) / 2 * 2 ** Z)


def project(lon, lat):
    return (round((lon - BOX[0]) * RAD * K), round((TOP - math.asinh(math.tan(lat * RAD))) * K))


def simplify(pts, tol=TOL):
    """Douglas-Peucker on the projected integer points; the first and last points stay."""
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        if b - a < 2:
            continue
        (ax, ay), (bx, by) = pts[a], pts[b]
        dx, dy = bx - ax, by - ay
        best, hit = -1.0, -1
        for k in range(a + 1, b):
            px, py = pts[k]
            dist = abs(dy * px - dx * py + bx * ay - by * ax) / math.hypot(dx, dy) if dx or dy else math.hypot(px - ax, py - ay)
            if dist > best:
                best, hit = dist, k
        if best > tol:
            keep[hit] = True
            stack += [(a, hit), (hit, b)]
    return [p for p, k in zip(pts, keep) if k]


def spans(pts):
    return max(p[0] for p in pts) - min(p[0] for p in pts), max(p[1] for p in pts) - min(p[1] for p in pts)


def path(parts):
    """One path: M x y, then l with deltas."""
    out = []
    for pts in parts:
        out.append("M%d %d" % pts[0])
        px, py = pts[0]
        steps = []
        for x, y in pts[1:]:
            steps.append("%d %d" % (x - px, y - py))
            px, py = x, y
        if steps:
            out.append("l" + " ".join(steps))
    return "".join(out)


def clip(pts, box):
    """The stretches of a line inside a (west, south, east, north) box."""
    out, cur = [], []
    for (ax, ay), (bx, by) in zip(pts, pts[1:]):
        dx, dy, t0, t1, ok = bx - ax, by - ay, 0.0, 1.0, True
        for p, q in ((-dx, ax - box[0]), (dx, box[2] - ax), (-dy, ay - box[1]), (dy, box[3] - ay)):
            if p == 0:
                if q < 0:
                    ok = False
            elif p < 0:
                t0 = max(t0, q / p)
            else:
                t1 = min(t1, q / p)
        if not ok or t0 > t1:
            cur = []
            continue
        if cur:
            cur.append((ax + dx * t1, ay + dy * t1))
        else:
            cur = [(ax + dx * t0, ay + dy * t0), (ax + dx * t1, ay + dy * t1)]
            out.append(cur)
    return out


def mask_png(tiles):
    """A grayscale PNG, white where a pixel's centre falls inside the depth bands (even-odd over a tile's rings) and
    black on land. A tile also carries its neighbours' shapes for a buffer width beyond its edge, which would cancel out
    in one even-odd fill, so each tile is filled on its own and writes only the pixels inside its own extent.
    An SVG mask reads luminance: no alpha channel to carry."""
    w, h = WIDTH // CELL, HEIGHT // CELL
    mask = bytearray(w * h)
    for x, y, rings in tiles:
        west, north = project(*lonlat(x, y))
        east, south = project(*lonlat(x + 1, y + 1))
        c0, c1 = max(0, math.ceil(west / CELL - 0.5)), min(w, math.ceil(east / CELL - 0.5))
        r0, r1 = max(0, math.ceil(north / CELL - 0.5)), min(h, math.ceil(south / CELL - 0.5))
        rows = [[] for _ in range(h)]
        for ring in rings:
            for (x0, y0), (x1, y1) in zip(ring, ring[1:]):
                if y0 == y1:
                    continue
                if y0 > y1:
                    (x0, y0), (x1, y1) = (x1, y1), (x0, y0)
                # the rows whose centre the edge crosses, counting a vertex on a centre line only for the edge it leaves
                # (y0 <= centre < y1), so a vertex never counts twice and flips the row's parity
                for row in range(max(r0, math.ceil(y0 / CELL - 0.5)), min(r1, math.ceil(y1 / CELL - 0.5))):
                    rows[row].append((x0 + (x1 - x0) * (row * CELL + CELL / 2 - y0) / (y1 - y0)) / CELL)
        for row in range(r0, r1):
            xs = sorted(rows[row])
            for a, b in zip(xs[::2], xs[1::2]):
                for c in range(max(c0, math.ceil(a - 0.5)), min(c1, math.floor(b - 0.5) + 1)):
                    mask[row * w + c] = 255
    raw = b"".join(b"\x00" + bytes(mask[y * w:(y + 1) * w]) for y in range(h))

    def chunk(kind, body):
        return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 0, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


def lonlat(x, y):
    """A corner in tile coordinates (x and y may be fractions) as (lon, lat)."""
    return (x / 2 ** Z * 360 - 180, math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / 2 ** Z)))))


def main():
    arc = pmtiles_reader.Archive(SRC)
    tiles, lines = [], {}
    x0, x1 = int(tile_of(BOX[0], 0)[0]), int(tile_of(BOX[1], 0)[0])
    y0, y1 = int(tile_of(0, BOX[3])[1]), int(tile_of(0, BOX[2])[1])
    for x in range(x0, x1 + 1):
        for y in range(y0, y1 + 1):
            west, north = lonlat(x, y)
            east, south = lonlat(x + 1, y + 1)
            rings = []
            for layer, kind, props, parts in arc.shapes(Z, x, y):
                if layer == "bands" and kind == 3:
                    rings += [[project(*p) for p in part] for part in parts if len(part) > 3]
                elif layer == "contours" and kind == 2 and props.get("depth_ft") <= DEEPEST:
                    lines.setdefault(props["depth_ft"], []).extend(
                        [[project(*p) for p in s] for part in parts for s in clip(part, (west, south, east, north)) if len(s) > 1])
            tiles.append((x, y, rings))
    groups = [[], []]
    for d in sorted(lines):
        groups[0 if d <= SHALLOW else 1] += [s for s in (simplify(l) for l in lines[d]) if len(s) > 2 and max(spans(s)) > 2]
    svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 %d %d"><g id="sound">' % (WIDTH, HEIGHT)
    for group, opacity in zip(groups, (1, .65)):
        if group:
            svg += ('<path fill="none" stroke="var(--hc-line)" stroke-opacity="%s" stroke-width="1" stroke-linejoin="round" '
                    'vector-effect="non-scaling-stroke" d="%s"/>' % (opacity, path(group)))
    svg += "</g></svg>\n"
    png = mask_png(tiles)
    for target, blob in ((SVG, svg.encode("utf-8")), (PNG, png)):
        with open(target, "wb") as fh:
            fh.write(blob)
    n = sum(len(l) for g in groups for l in g)
    print("home-chart.svg: %d x %d, %d contour lines to %d ft, %d points, %d bytes (%d gzipped)" % (
        WIDTH, HEIGHT, sum(len(g) for g in groups), DEEPEST, n, len(svg), len(gzip.compress(svg.encode()))))
    print("home-shore.png: %d x %d, %d bytes" % (WIDTH // CELL, HEIGHT // CELL, len(png)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
