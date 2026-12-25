#!/usr/bin/env python3
"""Fish water for every hole: the water near the spot that fits its published fishing profile (dev-time tool).

Rule (Round 3, issue #79): the outline is the named feature; the fish water is a separate layer and is
never merged into it. It is the water within REACH nautical miles of the outline (of the pin, for a hole
with no outline) whose BlueTopo depth is in the hole's published prime depth band. Where the hole is a bank
or a shelf, only the flat part of that band is kept: bottom slope, from 200 m means, of SLOPE feet per
nautical mile or less. A drop-off, a ridge, a reef or a rock pile takes the whole band, because flat is not
what it is fished for. A hole with no band (closed water) has none. Patches under MIN_PATCH are left out.

Writes fish_water (MultiPolygon), fish_water_label_at, fish_water_profile, fish_water_area_km2 and
fish_water_source into every hole in data/hotspots/*.json. Needs numpy, scipy and scripts/depthgrid.py.
Usage: python scripts/build_fish_water.py [spot_id ...]   then scripts/build_hotspots.py
"""
import glob
import json
import os
import sys

import numpy as np
from scipy import ndimage as ndi

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_hotspot_footprints as bf  # noqa: E402  (rings, simplification, pockets: the same lattice)
import depthgrid as dg  # noqa: E402

SRC = bf.SRC
NMM, RES = dg.NMM, bf.RES
REACH_NM, SLOPE, MEAN_M, MIN_PATCH_KM2, TOL_M = 2.0, 80.0, 200, 0.05, 24.0
FLAT = ("bank", "shelf")  # ground a hole is fished on because it is flat
KEYS = ("fish_water", "fish_water_label_at", "fish_water_profile", "fish_water_area_km2", "fish_water_source")
AFTER = bf.OUTLINE  # the fish water is written right after the outline's fields: two things, side by side


def box_mean(a, k):
    """Mean over the k x k box around each cell, cut at the edges and NaN-free: depthgrid.box_mean for a
    whole window, by summed-area tables instead of k x k shifts."""
    h, w, p = a.shape[0], a.shape[1], k // 2
    s = np.zeros((h + 1, w + 1), "float64")
    n = np.zeros((h + 1, w + 1), "float32")
    s[1:, 1:], n[1:, 1:] = np.nan_to_num(a, nan=0.0), np.isfinite(a)
    for t in (s, n):
        np.cumsum(t, axis=0, out=t)
        np.cumsum(t, axis=1, out=t)
    r = (np.clip(np.arange(h) - p, 0, h), np.clip(np.arange(h) + p + 1, 0, h))
    c = (np.clip(np.arange(w) - p, 0, w), np.clip(np.arange(w) + p + 1, 0, w))
    tot = s[r[1]][:, c[1]] - s[r[0]][:, c[1]] - s[r[1]][:, c[0]] + s[r[0]][:, c[0]]
    cnt = n[r[1]][:, c[1]] - n[r[0]][:, c[1]] - n[r[1]][:, c[0]] + n[r[0]][:, c[0]]
    with np.errstate(invalid="ignore", divide="ignore"):
        return np.where(cnt > 0, tot / cnt, np.nan).astype("float32")


def raster(rings, g):
    """Cells of the window whose centre lies in a polygon, scanline by scanline (even-odd over every ring)."""
    h, w = g.depth.shape
    lats, lons = g.lonlat(np.arange(h), np.zeros(h))[1], g.lonlat(np.zeros(w), np.arange(w))[0]  # cell centres: a latitude per row, a longitude per column
    out = np.zeros((h, w), bool)
    for r in range(out.shape[0]):
        hits = []
        for ring in rings:
            hits += [x0 + (lats[r] - y0) * (x1 - x0) / (y1 - y0) for (x0, y0), (x1, y1) in zip(ring, ring[1:]) if (y0 > lats[r]) != (y1 > lats[r])]
        hits.sort()
        for a, b in zip(hits, hits[1:]):
            out[r, np.searchsorted(lons, a):np.searchsorted(lons, b, "right")] = True
    return out


def geometry(mask, g):
    """A mask as a MultiPolygon in lon/lat, simplified: every outer ring with the holes lying in it."""
    xy = [bf.simplify([(g.x0 + x * g.res, g.y0 + y * g.res) for x, y in r], TOL_M) for r in bf.rings(mask)]
    lonlat = lambda r: [[round(float(a), 6), round(float(b), 6)] for a, b in zip(*dg.utm2ll([p[0] for p in r], [p[1] for p in r]))]
    outer = [r for r in xy if len(r) >= 4 and sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(r, r[1:])) > 0]
    polys = [[lonlat(o)] for o in outer]
    for h in xy:
        if len(h) >= 4 and h not in outer:
            for i, o in enumerate(outer):
                if bf.inside([o], h[0][0], h[0][1]):
                    polys[i].append(lonlat(h))
                    break
    return {"type": "MultiPolygon", "coordinates": polys} if polys else None


def label_at(mask, g):
    """The lon/lat of the cell farthest from the edge in the largest patch: where the label goes."""
    lab, n = ndi.label(mask)
    big = int(np.argmax(np.bincount(lab.ravel())[1:])) + 1
    far = ndi.distance_transform_edt(lab == big)
    lon, lat = g.lonlat(*np.unravel_index(int(far.argmax()), far.shape))
    return [round(float(lon), 6), round(float(lat), 6)]


def fish_water(obj, ground, windows):
    band = obj.get("prime_depth_band_ft_mllw") or ground.get("prime_depth_band_ft_mllw")
    if not (isinstance(band, list) and len(band) == 2):
        return dict.fromkeys(KEYS, None) | {"fish_water_source": "No fishing band in this hole's sources, so no fish water."}
    flat = (obj.get("structure_type") or ground.get("structure_type")) in FLAT
    polys = bf.polys(obj["footprint"]) if obj.get("footprint") else []
    pts = [c for p in polys for r in p for c in r] + [[obj["lon"], obj["lat"]]]
    span = max(max(p[0] for p in pts) - min(p[0] for p in pts), max(p[1] for p in pts) - min(p[1] for p in pts))
    lon, lat = (min(p[0] for p in pts) + max(p[0] for p in pts)) / 2, (min(p[1] for p in pts) + max(p[1] for p in pts)) / 2
    half = round(span * 30 + REACH_NM + 0.3, 1)
    if (lon, lat, half) not in windows:
        windows[(lon, lat, half)] = dg.window(lon, lat, half)
    g = windows[(lon, lat, half)]
    if polys:
        near = ndi.distance_transform_edt(~raster([r for p in polys for r in p], g)) * g.res <= REACH_NM * NMM
    else:
        rows, cols = np.indices(g.depth.shape)
        r, c = g.cell(obj["lon"], obj["lat"])
        near = np.hypot((rows - r) * g.res, (cols - c) * g.res) <= REACH_NM * NMM
    mask = (g.depth >= band[0]) & (g.depth <= band[1]) & near
    if flat:
        cells = MEAN_M // RES
        with np.errstate(invalid="ignore"):
            d = np.gradient(box_mean(g.depth, cells), g.res)
        mask &= np.hypot(d[0], d[1]) * NMM <= SLOPE
    mask = bf.fill_pockets(mask)
    lab, n = ndi.label(mask)
    keep = np.bincount(lab.ravel()) * RES * RES >= MIN_PATCH_KM2 * 1e6
    keep[0] = False
    mask &= keep[lab]
    shape = geometry(mask, g)
    where = "of the outline" if polys else "of the pin"
    text = (f"water {band[0]}-{band[1]} ft" + (f" with a flat bottom (slope of {MEAN_M} m means up to {SLOPE:g} ft per nautical mile)" if flat else "")
            + f", within {REACH_NM:g} nm {where}")
    return {"fish_water": shape, "fish_water_label_at": label_at(mask, g) if shape else None,
            "fish_water_profile": {"band_ft": band, "flat": flat, "slope_ft_per_nm": SLOPE if flat else None, "reach_nm": REACH_NM},
            "fish_water_area_km2": round(int(mask.sum()) * RES * RES / 1e6, 2) if shape else 0,
            "fish_water_source": "NOAA OCS BlueTopo (8 m, feet below MLLW): " + text
                                 + (f"; patches under {MIN_PATCH_KM2:g} km2 left out." if shape else ". No such water found there.")}


def main(only):
    windows, bad, done = {}, [], []
    for path in sorted(glob.glob(os.path.join(SRC, "*.json"))):
        with open(path, encoding="utf-8") as fh:
            d = json.load(fh)
        if "spot_id" not in d or (only and d["spot_id"] not in only):
            continue
        done.append((path, d))
        for obj in [d] + (d.get("sub_holes") or []):
            try:
                fields = fish_water(obj, d, windows)
            except ValueError as exc:
                bad.append(obj["spot_id"])
                print(f"{obj['spot_id']:28s} LEFT AS IS: {exc}")
                continue
            at = max((list(obj).index(k) for k in AFTER if k in obj), default=len(obj) - 1)  # after the last outline field
            items = [(k, v) for k, v in obj.items() if k not in KEYS]
            items[at + 1:at + 1] = list(fields.items())
            obj.clear()
            obj.update(items)
            print(f"{obj['spot_id']:28s} {obj.get('fish_water_area_km2') or 0:7.2f} km2  {json.dumps(obj.get('fish_water_profile'))}")
    if bad:
        print(f"{len(bad)} fish water not derived, no file written: {', '.join(bad)}")
        return 1
    for path, d in done:
        with open(path, "w", encoding="utf-8", newline="\n") as fh:
            json.dump(d, fh, ensure_ascii=False, indent=2)
            fh.write("\n")
    return 0


if __name__ == "__main__":
    sys.exit(main(set(sys.argv[1:])))
