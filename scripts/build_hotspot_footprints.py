#!/usr/bin/env python3
"""Draw each hole's outline as the named feature only (dev-time tool).

Rule (Round 3, issue #79): a hole is the feature, never a depth band in a box.
 1. A hole whose own name is a named sea area on the NOAA ENC (data/enc/seaareas.geojson, written by
    scripts/enc_seaareas.py) takes that polygon as it stands. That is the charted feature.
 2. Otherwise the ground that is the feature: water from TOP_FT down to the hole's published base depth,
    inside the area its sources describe (SPECS), kept as the ONE connected piece that holds the hole's
    guide point. Other patches are dropped. A neck narrower than SPECS says is cut first, which is how a
    bar stops leaking onto the ground beside it.
 3. A sub-hole is a place to fish, not a charted feature: it gets the one piece of its complex's ground
    inside the area its own source describes that holds its own guide point.
The fishing depth band is not the outline; that is the separate fish-water layer.

Writes footprint, footprint_source, footprint_method, footprint_origin, footprint_area_km2 and
footprint_depth_ft into data/hotspots/*.json. Needs numpy, scipy and scripts/depthgrid.py.
Usage: python scripts/build_hotspot_footprints.py [spot_id ...]   then scripts/build_hotspots.py
"""
import glob
import json
import math
import os
import sys

import numpy as np
from scipy import ndimage as ndi

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import depthgrid as dg  # noqa: E402  (shared BlueTopo reader and projections)

ROOT = dg.ROOT
SRC, ENC = os.path.join(ROOT, "data", "hotspots"), os.path.join(ROOT, "data", "enc", "seaareas.geojson")
ENC_URL = "https://charts.noaa.gov/ENCs/WA_ENCs.zip"
NMM, RES, TOP_FT = dg.NMM, 8, 18.0  # grid cell in metres; shallow limit of a bank's ground in feet
SIMPLIFY_M, MIN_HOLE_M2, MARGIN_NM = 8.0, 20000.0, 0.75  # outline tolerance; pockets smaller than this are filled; grid beyond the extent
WEST, NORTH, EAST, SOUTH = 0, 1, 2, 3  # headings, clockwise: x is a column, y is minus a row
OUTLINE = ("footprint", "footprint_source", "footprint_method", "footprint_origin", "footprint_area_km2", "footprint_depth_ft", "approx_radius_nm")
# ext, the area a source describes: ("circle", lon, lat, r_nm) | ("ellipse", lon, lat, a_nm, b_nm, bearing_deg)
#   ("box", S, N, W, E) | ("line", [[lon, lat], ...], half_width_nm) | ("strip", S, N, W, E, max_nm_from_shore)
# base: the published base depth of the feature in feet. top: its shallow limit (default TOP_FT).
# band: (top, base) instead, for a sub-hole with a band of its own. neck: narrowest neck kept, metres.
# approx: a radius in nm instead of an outline, for a pin that lies off the ground its source describes.
# enc: charted names the hole is named for, when its own name is not on the chart (a complex of two banks); [] when
#   the charted name is other water (the bay, where the hole is off its mouth); not_charted then says so, and is
#   written to footprint_origin so the outline check can tell the two apart.
# why: the area in plain words, quoted in footprint_source.
SPECS = {
    "possession-point": dict(ext=("box", 47.858, 47.915, -122.465, -122.385), base=120, why="Possession Bar south and west of Possession Point, as far north as the old bait house"),
    "possession-east-bar": dict(ext=("line", [[-122.4010, 47.8960], [-122.4015, 47.8820]], 0.25), why="the bar's east edge just south of the Possession Point buoy"),
    "possession-tin-shed-drift": dict(approx=0.35, why="the oval on the guide's Tin Shed Drift map"),
    "possession-bait-box-hole": dict(ext=("strip", 47.899, 47.922, -122.395, -122.355, 0.3), band=(120.0, 240), why="the east shore of Whidbey from Possession Point north to the old bait company, within a few hundred yards of the beach"),
    "possession-scatchet-head": dict(ext=("circle", -122.438287, 47.90819, 0.3), why="the bar near the Scatchet Head buoy"),
    "racetrack": dict(ext=("ellipse", -122.348, 48.038, 1.1, 0.45, 100), base=150, why="the ridge crown between Hat Island and Camano Head"),
    "midchannel-bank": dict(ext=("line", [[-122.7265, 48.1395], [-122.711, 48.125], [-122.687767, 48.112783], [-122.6735, 48.0995]], 0.22), band=(TOP_FT, 120),
                            why="the bar between the guide's two troll points, north of Marrowstone Island"),
    "midchannel-ebb-start": dict(ext=("circle", -122.687767, 48.112783, 0.3), why="the bank within 0.3 nm of the guide's ebb-start point"),
    "midchannel-last-hour": dict(ext=("circle", -122.734633, 48.137117, 0.3), why="the bank within 0.3 nm of the guide's last-hour point"),
    "admiralty-bay": dict(ext=("circle", -122.637419, 48.143078, 0.75), base=150, why="the outer (southwest) edge of Admiralty Bay that WDFW lists, within 0.75 nm of the ENC sounding"),
    "center-reef": dict(ext=("circle", -123.16168, 48.63611, 0.4), base=80, top=0, why="the charted Center Reef and the water within 0.4 nm of it"),
    "constance-bank": dict(ext=("circle", -123.3596, 48.3424, 1.1), base=300, why="the charted bank, about 2 miles long, within 1.1 nm of its ENC label point"),
    "davidson-rock": dict(ext=("circle", -122.81226, 48.41365, 0.4), base=80, top=0, why="the charted rock and the water within 0.4 nm of it"),
    "deception-pass-burrows-allan": dict(ext=("ellipse", -122.700, 48.4735, 1.5, 0.9, 0), base=120,
                                        why="the shallow ground that joins the rocky edges of Burrows and Allan islands across the channel between them, where the pin sits; taken down to 120 ft so that the edges are one piece"),
    "deception-biz-point": dict(ext=("circle", -122.673371, 48.445047, 0.5), band=(TOP_FT, 80), why="both sides of Biz Point, within 0.5 nm"),
    "double-bluff": dict(ext=("ellipse", -122.535, 47.962, 0.75, 0.45, 80), base=90, why="the drop-off from just south of Double Bluff east toward Useless Bay"),
    "foulweather-bluff": dict(ext=("line", [[-122.5944, 47.9404], [-122.5950, 47.9320]], 0.25), base=90, why="the drift from just east of the Foulweather Bluff buoy about half a mile south"),
    "freshwater-bay": dict(enc=[], ext=("circle", -123.634081, 48.167118, 1.5), base=210, why="the water 1-1.5 nm off the mouth of Freshwater Bay",
                           not_charted="the bay along the shore, while this ground is off its mouth, where the guide's sounding lies"),
    "green-point-port-angeles": dict(ext=("circle", -123.277737, 48.142801, 1.5), base=180, why="the flats off Green Point, out to the 30-fathom line"),
    "hein-bank": dict(enc=["Hein Bank", "Middle Bank"], ext=("circle", -123.03645, 48.367071, 1.2), band=(TOP_FT, 150), why="Hein Bank around its lighted buoy"),
    "hein-bank-west-edge": dict(ext=("line", [[-123.058467, 48.35855], [-123.076200, 48.334767]], 0.3), why="the guide's oval along Hein's west edge"),
    "middle-bank": dict(ext=("circle", -123.1206, 48.4154, 0.8), base=150, why="Middle Bank, west of Hein"),
    "hoko-flats": dict(ext=("ellipse", -124.371611, 48.299136, 1.8, 1.0, 100), base=200, why="the flats west-northwest of the Hoko River mouth toward the Sekiu River"),
    "jefferson-head": dict(ext=("ellipse", -122.470, 47.752, 1.3, 0.6, 165), base=150, why="the shelf from President Point south around Point Jefferson, out to the 150 ft line"),
    "lawson-reef": dict(ext=("circle", -122.71643, 48.40074, 0.4), base=80, top=0, why="the charted reef and the water within 0.4 nm of it"),
    "mutiny-bay": dict(ext=("circle", -122.564679, 47.989419, 0.75), base=200, why="the outer edge of Mutiny Bay that WDFW lists"),
    "pillar-point-ridges": dict(ext=("circle", -124.089891, 48.215025, 2.0), base=400, why="the ridges within 2 nm of Pillar Point"),
    "point-no-point": dict(ext=("strip", 47.876, 47.916, -122.540, -122.495, 0.55), base=150, why="the shelf from the point south along shore toward Pilot Point"),
    "smith-island-bank": dict(ext=("ellipse", -122.8432, 48.3135, 1.6, 0.9, 90), base=200, why="the drop-offs south and west of Smith Island"),
    "shipwreck-humpy-hollow": dict(ext=("strip", 47.886, 47.946, -122.365, -122.290, 0.55), base=6000, top=200,
                                   why="Humpy Hollow and the deep water off the Shipwreck, 200 ft and deeper, within 0.55 nm of the mainland shore from the Shipwreck north to just south of the Mukilteo ferry dock (approximate: the guide only sketches the oval)"),
    "the-shipwreck": dict(ext=("strip", 47.886, 47.916, -122.365, -122.290, 0.55), why="the shore about half a mile either side of the wreck where the 8-2 / 9 line comes ashore"),
    "humpy-hollow": dict(ext=("strip", 47.916, 47.946, -122.365, -122.290, 0.55), why="the John's Sporting Goods oval from just south of the Mukilteo ferry dock to the Shipwreck"),
    "tacoma-narrows-titlow": dict(ext=("strip", 47.243, 47.260, -122.558, -122.545, 0.15), base=80, why="the rock-wall shore at Titlow Park south of the bridges"),
}
# A charted name with no polygon to copy: the outline already in the file stays as it is.
HAND = {"constance-bank": "NOAA ENC US3WA1EF carries 'Constance Bank' as a label point only (taken from Canadian chart CA471223); "
                          "the outline in this file was traced by hand from the cell's depth areas"}


def norm(s):
    """A name for matching: capitals and digits only, anything after a bracket dropped."""
    return "".join(c for c in s.split(" (")[0].upper() if c.isalnum())


def inside(rings, lon, lat):
    """Even-odd test of a point against rings in lon/lat (the outer ring first)."""
    hit = False
    for ring in rings:
        for (x0, y0), (x1, y1) in zip(ring, ring[1:] + ring[:1]):
            if (y0 > lat) != (y1 > lat) and lon < (x1 - x0) * (lat - y0) / (y1 - y0) + x0:
                hit = not hit
    return hit


def area_km2(polygons):
    """Area in km² of GeoJSON polygons in lon/lat, measured on the ground. Taken polygon by polygon: the
    chart winds one bank's ring clockwise and the next one's the other way."""
    out = 0.0
    for poly in polygons:
        signed = []
        for ring in poly:
            x, y = dg.ll2utm([p[0] for p in ring], [p[1] for p in ring])
            signed.append(float(np.sum(x[:-1] * y[1:] - y[:-1] * x[1:])) / 2)
        out += abs(signed[0]) - sum(abs(s) for s in signed[1:])
    return out / 1e6


def reach(ext):
    """(lon, lat, half_nm) of a square window that holds an extent with a margin."""
    k = ext[0]
    if k in ("circle", "ellipse"):
        return ext[1], ext[2], (max(ext[3], ext[4]) if k == "ellipse" else ext[3]) + MARGIN_NM
    if k == "line":
        return (min(p[0] for p in ext[1]) + max(p[0] for p in ext[1])) / 2, (min(p[1] for p in ext[1]) + max(p[1] for p in ext[1])) / 2, \
            max(max(p[0] for p in ext[1]) - min(p[0] for p in ext[1]), max(p[1] for p in ext[1]) - min(p[1] for p in ext[1])) * 30 + ext[2] + MARGIN_NM
    return (ext[3] + ext[4]) / 2, (ext[1] + ext[2]) / 2, max(ext[4] - ext[3], ext[2] - ext[1]) * 30 + MARGIN_NM  # box, strip


def extent(spec, g):
    """The area a source describes, as cells of grid g."""
    rows, cols = np.indices(g.depth.shape)
    X, Y = g.x0 + (cols + 0.5) * g.res, g.y0 - (rows + 0.5) * g.res
    k = spec[0]
    if k == "circle":
        cx, cy = (float(v) for v in dg.ll2utm(spec[1], spec[2]))
        return np.hypot(X - cx, Y - cy) <= spec[3] * NMM
    if k == "ellipse":
        cx, cy = (float(v) for v in dg.ll2utm(spec[1], spec[2]))
        b = math.radians(spec[5])
        u, v = (X - cx) * math.sin(b) + (Y - cy) * math.cos(b), (X - cx) * math.cos(b) - (Y - cy) * math.sin(b)  # along the axis, across it
        return (u / (spec[3] * NMM)) ** 2 + (v / (spec[4] * NMM)) ** 2 <= 1
    if k == "box":
        lon, lat = g.lonlat(rows, cols)
        return (lon >= spec[3]) & (lon <= spec[4]) & (lat >= spec[1]) & (lat <= spec[2])
    if k == "line":
        pts = [(float(a), float(b)) for a, b in (dg.ll2utm(p[0], p[1]) for p in spec[1])]
        best = np.full(X.shape, np.inf)
        for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
            t = np.clip(((X - x0) * (x1 - x0) + (Y - y0) * (y1 - y0)) / ((x1 - x0) ** 2 + (y1 - y0) ** 2), 0, 1)
            best = np.minimum(best, np.hypot(X - (x0 + t * (x1 - x0)), Y - (y0 + t * (y1 - y0))))
        return best <= spec[2] * NMM
    if k == "strip":  # the water inside the box that lies within so far of the shore
        return (ndi.distance_transform_edt(g.depth >= 0) * g.res <= spec[5] * NMM) & extent(("box", spec[1], spec[2], spec[3], spec[4]), g)
    raise ValueError(k)


def one_piece(mask, at, neck=0.0):
    """The one connected piece of a mask that holds the cell at `at` (or a cell touching it), and how
    many other patches of at least half a hectare were dropped. N necks narrower than 2 x neck are cut first."""
    r, c = at
    near = [(r + dr, c + dc) for dr in (-1, 0, 1) for dc in (-1, 0, 1) if 0 <= r + dr < mask.shape[0] and 0 <= c + dc < mask.shape[1]]
    lab, n = ndi.label(mask & (ndi.distance_transform_edt(mask) * RES > neck) if neck else mask)  # four-connected
    labels = np.unique(lab[[s for s in near if lab[s]]])
    if not len(labels):
        raise ValueError("the guide point is not on this ground: its depth is outside the band or the extent")
    if len(labels) > 1 and not lab[r, c]:
        raise ValueError("separate pieces of this ground lie within a cell of the guide point")
    label = lab[r, c] or labels[0]
    return lab == label, int((np.bincount(lab.ravel())[1:] * RES * RES >= 5000).sum() - 1)


def fill_pockets(mask):
    """Fill the pockets inside a piece that are smaller than MIN_HOLE_M2: they are part of the feature."""
    holes = ndi.binary_fill_holes(mask) & ~mask
    lab, n = ndi.label(holes)
    if n == 0:
        return mask
    big = np.nonzero(np.bincount(lab.ravel())[1:] * RES * RES >= MIN_HOLE_M2)[0] + 1
    return mask | (holes & ~np.isin(lab, big))


def rings(mask):
    """Boundary rings of a mask in lattice points (x = column, y = minus row), walked with the mask on the
    left: the outer ring anticlockwise, pockets clockwise. At a corner the walk turns left first, so two
    pieces touching at a corner stay apart."""
    p, sides = np.pad(mask, 1), []
    for off, start, end, heading in (((-1, 0), (1, 0), (0, 0), WEST), ((1, 0), (0, -1), (1, -1), EAST),  # north side walked west, south side walked east
                                      ((0, -1), (0, 0), (0, -1), SOUTH), ((0, 1), (1, -1), (1, 0), NORTH)):  # west side walked south, east side walked north
        r, c = np.nonzero(mask & ~p[1 + off[0]:p.shape[0] - 1 + off[0], 1 + off[1]:p.shape[1] - 1 + off[1]])
        sides += [((x + start[0], y + start[1]), (x + end[0], y + end[1]), heading) for x, y in zip(c.tolist(), (-r).tolist())]
    edges = {}
    for start, end, heading in sides:
        edges.setdefault(start, []).append((end, heading))
    out = []
    while edges:
        first = next(iter(edges))
        ring, pt, heading = [first], first, None
        while True:
            options = edges[pt]
            step = options[0] if heading is None else next(o for turn in (3, 0, 1) for o in options if (o[1] - heading) % 4 == turn)  # left, straight, right
            options.remove(step)
            if not options:
                del edges[pt]
            pt, heading = step
            if pt == first:
                break
            ring.append(pt)
        out.append(ring)
    return out


def simplify(ring, tol):
    """Douglas-Peucker on a closed ring in metres, anchored at its first point and at the farthest one."""
    pts = np.array(ring, float)
    cut = int(np.hypot(*(pts - pts[0]).T).argmax())
    a, b = pts[:cut + 1], np.vstack([pts[cut:], pts[:1]])
    return dp(a, tol)[:-1].tolist() + dp(b, tol).tolist()


def dp(pts, tol):
    """Douglas-Peucker on an open line; the first and last points stay."""
    keep = np.zeros(len(pts), bool)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        i, j = stack.pop()
        if j - i < 2:
            continue
        (x0, y0), (x1, y1) = pts[i], pts[j]
        d = np.abs((x1 - x0) * (pts[i + 1:j, 1] - y0) - (y1 - y0) * (pts[i + 1:j, 0] - x0)) / max(math.hypot(x1 - x0, y1 - y0), 1e-9)
        far = i + 1 + int(d.argmax())
        if d.max() > tol:
            keep[far] = True
            stack += [(i, far), (far, j)]
    return pts[keep]


def polygon(mask, g, pts):
    """A mask as one GeoJSON Polygon in lon/lat. A guide point that the simplified line cuts off gets
    the cells around it back."""
    lonlat = lambda r: [[round(float(a), 6), round(float(b), 6)] for a, b in zip(*dg.utm2ll([p[0] for p in r], [p[1] for p in r]))]
    for _ in range(4):
        xy = [simplify([(g.x0 + x * g.res, g.y0 + y * g.res) for x, y in r], SIMPLIFY_M) for r in rings(mask)]
        outer = [r for r in xy if sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(r, r[1:])) > 0]
        if len(outer) != 1:
            raise ValueError("the outline is not one piece")
        out = [lonlat(outer[0])] + [lonlat(r) for r in xy if r not in outer and len(r) >= 4]
        lost = [(lon, lat) for lon, lat in pts if not inside(out, lon, lat)]
        if not lost:
            return {"type": "Polygon", "coordinates": out}
        for lon, lat in lost:
            r, c = (int(math.floor(v)) for v in g.cell(lon, lat))
            mask[max(r - 1, 0):r + 2, max(c - 1, 0):c + 2] = True
    raise ValueError("a guide point will not sit inside its outline")


def depth_ft(mask, g):
    v = g.depth[mask & np.isfinite(g.depth)]
    return [int(np.percentile(v, 5)), int(np.percentile(v, 95))] if v.size >= 20 else None


class Grids:
    """One BlueTopo window per place asked for."""
    def __init__(self, idx):
        self.idx, self.cache = idx, {}

    def get(self, ext):
        key = reach(ext)
        if key not in self.cache:
            self.cache[key] = dg.window(*key, idx=self.idx)
        return self.cache[key]


def charted(hits):
    """The charted polygons as they stand: one GeoJSON geometry from every part of every name."""
    parts = [part for hit in hits for part in polys(hit["geometry"])]
    names = [hit["properties"]["name"] for hit in hits]
    one = len(parts) == 1
    return {"footprint": {"type": "Polygon" if one else "MultiPolygon", "coordinates": parts[0] if one else parts}, "footprint_method": "chart", "footprint_depth_ft": None, "approx_radius_nm": None,
            "footprint_area_km2": round(area_km2(parts), 2),
            "footprint_source": "NOAA ENC sea area" + ("s " if len(names) > 1 else " ") + ", ".join(f"'{n}'" for n in names)
                                + f" as the chart draws {'them' if len(names) > 1 else 'it'} (cells {', '.join(sorted({c for hit in hits for c in hit['properties']['cells']}))}), simplified to about 10 m.",
            "footprint_origin": {"method": "enc_seaare", "names": names, "cells": sorted({c for hit in hits for c in hit["properties"]["cells"]}),
                                 "scale_bands": [hit["properties"]["scale_band"] for hit in hits], "source": ENC_URL}}


def polys(gj):
    return [gj["coordinates"]] if gj["type"] == "Polygon" else gj["coordinates"]


OPEN_ENDED_FT = 6000  # a base this deep means "and deeper": the ground runs past any band a source gives


def band_words(top, base):
    """The depth band in words; site/hotspots.js outlineMethod writes the same two forms."""
    return f"{top:g} ft and deeper" if base >= OPEN_ENDED_FT else f"{top:g}-{base:g} ft"


def bluetopo(obj, spec, ground, grids, pts, sub, not_charted=None):
    """The one piece of the ground, water from top to base feet, inside the described extent that holds
    the guide point. A sub-hole without a band of its own shares its complex's. A pin that stands ashore
    (a landmark, such as the wreck on the beach) seeds the nearest water of the ground."""
    top, base = spec.get("band") or ground.get("band") or (ground.get("top", TOP_FT), ground["base"])
    ext, neck = spec["ext"], spec.get("neck", 0.0)
    g = grids.get(ext)
    within = extent(ext, g)
    mask = (g.depth >= top) & (g.depth <= base) & within
    r, c = (int(math.floor(v)) for v in g.cell(*pts[0]))
    ashore, off = not g.depth[r, c] >= 0, 0  # land, or no depth at all
    if ashore:  # where the ground begins off the landmark
        dist, (ir, ic) = ndi.distance_transform_edt(~mask, return_indices=True)
        r, c, off = int(ir[r, c]), int(ic[r, c]), int(dist[r, c] * g.res)
    piece, dropped = one_piece(mask, (r, c), neck)
    piece = fill_pockets(piece) & within
    depths = depth_ft(piece, g)
    return {"footprint": polygon(piece, g, [] if ashore else pts), "footprint_method": "bathymetry", "footprint_depth_ft": depths, "approx_radius_nm": None,
            "footprint_area_km2": round(int(piece.sum()) * RES * RES / 1e6, 2),
            "footprint_source": f"NOAA OCS BlueTopo (8 m, feet below MLLW): the one connected piece of water {band_words(top, base)} that holds the guide point, inside the area the sources describe ({spec['why']})"
                                + (f"; necks under {2 * neck:g} m cut" if neck else "") + (f"; {dropped} other patch{'es' if dropped != 1 else ''} dropped" if dropped else "")
                                + (f"; the pin stands ashore, {off} m from the outline" if ashore else "")
                                + (f"; the chart's '{not_charted}' is not this ground: {spec['not_charted']}" if not_charted else "") + (f". BlueTopo depths inside: about {depths[0]}-{depths[1]} ft (5th-95th percentile)." if depths else "."),
            "footprint_origin": {"method": "bluetopo_piece" if sub else "bluetopo_feature", "source": "NOAA OCS BlueTopo", "band_ft": [top, base],
                                 "neck_cut_m": neck or None, "patches_dropped": dropped, "pin": "ashore" if ashore else None, "not_charted": not_charted}}


def main(only):
    enc = {norm(f["properties"]["name"]): f for f in json.load(open(ENC, encoding="utf-8"))["features"]}
    grids, bad, done = Grids(dg.index()), [], []
    for path in sorted(glob.glob(os.path.join(SRC, "*.json"))):
        with open(path, encoding="utf-8") as fh:
            d = json.load(fh)
        if "spot_id" not in d or (only and d["spot_id"] not in only):
            continue
        done.append((path, d))
        for obj, sub in [(d, False)] + [(s, True) for s in d.get("sub_holes") or []]:
            try:
                spec = SPECS.get(obj["spot_id"], {})
                charted_name = [obj["name"]] if norm(obj["name"]) in enc else []
                names = spec["enc"] if "enc" in spec else charted_name
                if names:  # a hole named for a charted sea area is that polygon; aliases name the water around it, never the feature
                    fields = charted([enc[norm(n)] for n in names])
                elif obj["spot_id"] in HAND:  # a charted name the chart only labels, in water BlueTopo does not cover: the outline traced from depth areas stays
                    source = obj["footprint_source"]
                    if "traced by hand" not in source:  # a second run finds its own words and leaves them alone
                        if "has no data here), " not in source:
                            raise ValueError("the hand-traced outline lost its source")
                        source = source.replace("has no data here), ", "has no data here), traced by hand, ", 1)
                    fields = {"footprint_method": "chart", "approx_radius_nm": None, "footprint_source": source,
                              "footprint_origin": {"method": "enc_depth_areas", "name": obj["name"], "source": ENC_URL, "note": HAND[obj["spot_id"]]}}
                elif "approx" in SPECS.get(obj["spot_id"], {}):  # a pin off the ground it describes: the dashed ring, no outline
                    r = SPECS[obj["spot_id"]]
                    fields = {"footprint": None, "approx_radius_nm": r["approx"], "footprint_method": "approximate", "footprint_area_km2": None, "footprint_depth_ft": None,
                              "footprint_source": f"No outline: {r['why']}; the guide's pin lies off that ground, so the dashed ring of {r['approx']:g} nm marks the area.",
                              "footprint_origin": {"method": "none", "why": r["why"]}}
                elif obj["spot_id"] not in SPECS:
                    raise ValueError("no described extent in SPECS")
                elif obj.get("lon") is None:
                    raise ValueError("no guide point")
                else:
                    fields = bluetopo(obj, spec, SPECS.get(d["spot_id"], spec), grids, [(obj["lon"], obj["lat"])], sub, enc[norm(obj["name"])]["properties"]["name"] if charted_name and not names else None)
            except ValueError as exc:
                bad.append(obj["spot_id"])
                print(f"{obj['spot_id']:28s} LEFT AS IS: {exc}")
                continue
            obj.update(fields)
            if "footprint_origin" in fields:  # the outline's story reads together: every outline field where the first one stood
                out, placed = {}, False
                for k, v in obj.items():
                    if k in OUTLINE:
                        if not placed:
                            placed = True
                            out.update((f, obj[f]) for f in OUTLINE if f in obj)
                    else:
                        out[k] = v
                obj.clear()
                obj.update(out)
            print(f"{obj['spot_id']:28s} {obj['footprint_method']:10s} {obj['footprint_origin']['method']:16s} {obj.get('footprint_area_km2')}")
    if bad:  # nothing is written until every outline asked for is sound
        print(f"{len(bad)} outline(s) not derived, no file written: {', '.join(bad)}")
        return 1
    for path, d in done:
        with open(path, "w", encoding="utf-8", newline="\n") as fh:
            json.dump(d, fh, ensure_ascii=False, indent=2)
            fh.write("\n")
    return 0


if __name__ == "__main__":
    sys.exit(main(set(sys.argv[1:])))
