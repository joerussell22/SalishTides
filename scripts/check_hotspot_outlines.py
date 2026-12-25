#!/usr/bin/env python3
"""Check every hotspot outline: one connected piece that holds its own guide point, or the chart's named polygon.

Plain Python, so it runs in CI. Reads data/hotspots/*.json and data/enc/seaareas.geojson. For every complex
and every sub-hole with an outline:
- a BlueTopo outline (footprint_method "bathymetry") is ONE Polygon (a ring, holes at most) that holds the
  object's own pin. A pin that stands ashore is exempt, and must say so (footprint_origin.pin).
- a charted outline ("chart") is the ENC sea area of the names in footprint_origin, copied unchanged. The
  chart may draw one feature as several polygons, and the guide's pin may lie off it (counted, not failed).
- "enc_depth_areas" is a hand-traced outline, for a charted name the chart only labels; its source says so.
- "approximate" means no outline and a ring radius in nm; an outline means no ring radius.
- nothing drawn from BlueTopo carries the name of a charted sea area: the chart comes first.
- a hole's fish water (Round 3 rule 2: a separate layer, never part of the outline) is a MultiPolygon of its own
  or none, with its profile (band, flatness, reach), an area that matches, and a label point inside it; and every
  fish-water outline is in site/data/fish_water.json as the dossier has it, and nothing else is.
Exit status 1 and a list on any problem.
"""
import glob
import json
import math
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GOES_WITH = {"bathymetry": ("bluetopo_feature", "bluetopo_piece"), "chart": ("enc_seaare", "enc_depth_areas"), "approximate": ("none",)}
WATER = (-125.8, 46.0, -122.0, 49.1)  # W, S, E, N: where the build accepts a pin
FISH = ("fish_water", "fish_water_label_at", "fish_water_profile", "fish_water_area_km2", "fish_water_source")


def norm(s):
    """A name for matching: capitals and digits only, anything after a bracket dropped."""
    return "".join(c for c in s.split(" (")[0].upper() if c.isalnum())


def rings_of(gj):
    return [gj["coordinates"]] if gj["type"] == "Polygon" else gj["coordinates"]


def inside(rings, lon, lat):
    """Even-odd test against a polygon's rings: false inside a hole."""
    hit = False
    for ring in rings:
        for (x0, y0), (x1, y1) in zip(ring, ring[1:]):
            if (y0 > lat) != (y1 > lat) and lon < (x1 - x0) * (lat - y0) / (y1 - y0) + x0:
                hit = not hit
    return hit


def holds(gj, lon, lat):
    return isinstance(lon, (int, float)) and isinstance(lat, (int, float)) and any(inside(r, lon, lat) for r in rings_of(gj))


def area_km2(gj):
    """The shoelace formula on a flat chart, each ring's longitudes scaled at the ring's own latitude."""
    out = 0.0
    for rings in rings_of(gj):
        for i, ring in enumerate(rings):
            k = 111320.0 * math.cos(math.radians(sum(p[1] for p in ring) / len(ring)))
            pts = [(p[0] * k, p[1] * 111320.0) for p in ring]
            a = abs(sum(x0 * y1 - x1 * y0 for (x0, y0), (x1, y1) in zip(pts, pts[1:]))) / 2
            out += -a if i else a
    return out / 1e6


def shape_problem(gj):
    """Closed rings of distinct points in the water, each polygon with a ring to be its outside."""
    if gj.get("type") not in ("Polygon", "MultiPolygon") or not rings_of(gj):
        return "not a Polygon or MultiPolygon"
    for rings in rings_of(gj):
        if len(rings[0]) < 4:
            return "an empty outer ring"
        for ring in rings:
            if ring[0] != ring[-1] or any(a == b for a, b in zip(ring, ring[1:])):
                return "a ring that is not closed or repeats a point"
            if any(len(p) != 2 or not (WATER[0] <= p[0] <= WATER[2] and WATER[1] <= p[1] <= WATER[3]) for p in ring):
                return "a point outside the water"
    return None


def check(obj, enc):
    """One complex or sub-hole: what is wrong with its outline, and whether the guide pin lies outside it."""
    where, fp = obj["spot_id"], obj.get("footprint")
    how, org = obj.get("footprint_method"), obj.get("footprint_origin") or {}
    bad = []
    if how not in GOES_WITH:
        return [f"{where}: footprint_method {how!r} is not one of {sorted(GOES_WITH)}"], False
    if org.get("method") not in GOES_WITH[how]:
        bad.append(f"{where}: footprint_origin.method {org.get('method')!r} does not go with {how}")
    radius = obj.get("approx_radius_nm")
    if how == "approximate":
        if fp or not (isinstance(radius, (int, float)) and radius > 0):
            bad.append(f"{where}: approximate means no footprint and a ring radius in nm")
        return bad, False
    if not isinstance(fp, dict):
        return (bad if obj.get("parent_complex_id") else bad + [f"{where}: a complex with no outline and not approximate"]), False
    if radius is not None:
        bad.append(f"{where}: an outline and a ring radius: the ring is for a hole without an outline")
    problem = shape_problem(fp)
    if problem:
        return bad + [f"{where}: {problem}"], False
    if "BlueTopo" not in str(obj.get("footprint_source") or "") and "ENC" not in str(obj.get("footprint_source") or ""):
        bad.append(f"{where}: footprint_source names neither BlueTopo nor ENC")
    area = area_km2(fp)
    if not isinstance(obj.get("footprint_area_km2"), (int, float)) or abs(obj["footprint_area_km2"] - area) > max(0.08 * area, 0.006):  # the file rounds to 0.01
        bad.append(f"{where}: footprint_area_km2 {obj.get('footprint_area_km2')} against the outline's own {area:.2f}")
    src, pin = str(obj.get("footprint_source") or ""), org.get("method")
    if pin in ("enc_seaare", "enc_depth_areas"):
        if obj.get("footprint_depth_ft") is not None:
            bad.append(f"{where}: a charted outline has no BlueTopo depths")
        if pin == "enc_depth_areas" and "traced by hand" not in src:
            bad.append(f"{where}: a hand-traced outline must say so in footprint_source")
        if pin == "enc_seaare":
            names = org.get("names") or []
            hits = [f for n in names for f in enc.get(norm(n), [])]
            if not names or len(hits) != len(names):
                bad.append(f"{where}: {names} is not a charted sea area")
            else:
                parts = [part for hit in hits for part in rings_of(hit["geometry"])]
                if fp != {"type": "Polygon" if len(parts) == 1 else "MultiPolygon", "coordinates": parts[0] if len(parts) == 1 else parts}:
                    bad.append(f"{where}: not the chart's polygon as data/enc/seaareas.geojson has it")
    else:  # BlueTopo
        if norm(obj["name"]) in enc and norm(obj["name"]) != norm(org.get("not_charted") or ""):
            bad.append(f"{where}: '{obj['name']}' is a charted sea area: the chart's polygon comes before a BlueTopo piece, or footprint_origin.not_charted must say why not")
        if fp["type"] != "Polygon":
            bad.append(f"{where}: a BlueTopo outline is one connected piece, not a {fp['type']}")
        if org.get("source") != "NOAA OCS BlueTopo" or not (isinstance(org.get("band_ft"), list) and len(org["band_ft"]) == 2):
            bad.append(f"{where}: footprint_origin must give the BlueTopo source and its band_ft")
        depth = obj.get("footprint_depth_ft")
        if not (isinstance(depth, list) and len(depth) == 2 and depth[0] <= depth[1]):
            bad.append(f"{where}: footprint_depth_ft must be [shallow, deep] in feet")
    inside_it = holds(fp, obj.get("lon"), obj.get("lat"))
    if pin in ("bluetopo_feature", "bluetopo_piece"):
        if not inside_it and org.get("pin") != "ashore":
            bad.append(f"{where}: the guide pin is not inside its BlueTopo outline")
        if inside_it and org.get("pin") == "ashore":
            bad.append(f"{where}: says the pin stands ashore, but the pin is inside the outline")
    return bad, not inside_it and how == "chart"


def check_fish(obj):
    """A hole's fish water: what is wrong with it (empty when it is sound), and whether it has any."""
    where, shape = obj["spot_id"], obj.get("fish_water")
    if not any(k in obj for k in FISH):
        return [f"{where}: no fish water fields: run scripts/build_fish_water.py"], False
    prof, src = obj.get("fish_water_profile") or {}, str(obj.get("fish_water_source") or "")
    if not prof:  # the one hole that may go without a profile is closed water, and it says so
        ok = not shape and not obj.get("fish_water_area_km2") and "No fishing band" in src
        return ([] if ok else [f"{where}: no fish_water_profile: only a hole with no fishing band may go without one, and its source must say so"]), False
    bad = [] if "BlueTopo" in src else [f"{where}: fish_water_source must name BlueTopo"]
    band = prof.get("band_ft")
    if not (isinstance(band, list) and len(band) == 2 and band[0] <= band[1]) or not isinstance(prof.get("flat"), bool) or not (0 < prof.get("reach_nm", 0) <= 2.5):
        bad.append(f"{where}: fish_water_profile needs band_ft [shallow, deep], flat true or false, and a reach of about 2 nm")
    if prof.get("flat") and not isinstance(prof.get("slope_ft_per_nm"), (int, float)):
        bad.append(f"{where}: flat fish water must give its slope_ft_per_nm")
    if not shape:
        return bad + ([f"{where}: fish water with an area but no outline"] if obj.get("fish_water_area_km2") else []), False
    problem = shape_problem(shape) if shape.get("type") == "MultiPolygon" else "not a MultiPolygon"
    if problem:
        return bad + [f"{where}: fish water {problem}"], True
    area = area_km2(shape)
    if not isinstance(obj.get("fish_water_area_km2"), (int, float)) or abs(obj["fish_water_area_km2"] - area) > max(0.1 * area, 0.006):
        bad.append(f"{where}: fish_water_area_km2 {obj.get('fish_water_area_km2')} against the outline's own {area:.2f}")
    at = obj.get("fish_water_label_at")
    if not (isinstance(at, list) and len(at) == 2 and holds(shape, at[0], at[1])):
        bad.append(f"{where}: fish_water_label_at is not a point inside the fish water")
    return bad, True


def main():
    with open(os.path.join(ROOT, "data", "enc", "seaareas.geojson"), encoding="utf-8") as fh:
        enc = {}
        for f in json.load(fh)["features"]:
            enc.setdefault(norm(f["properties"]["name"]), []).append(f)
    bad, off, count = [], [], {"chart": 0, "bathymetry": 0, "approximate": 0}
    files = sorted(glob.glob(os.path.join(ROOT, "data", "hotspots", "*.json")))
    built = {}  # the fish-water outlines the dossiers carry, against the file the app fetches
    for path in files:
        with open(path, encoding="utf-8") as fh:
            d = json.load(fh)
        for obj in [d] + (d.get("sub_holes") or []):
            count[obj.get("footprint_method")] = count.get(obj.get("footprint_method"), 0) + 1
            problems, pin_off = check(obj, enc)
            fish_problems, has_fish = check_fish(obj)
            bad += problems + fish_problems
            if pin_off:
                off.append(obj["spot_id"])
            if has_fish:
                built[obj["spot_id"]] = obj["fish_water"]
    shipped = None  # the app must draw what the dossiers say: all of it, and nothing else
    try:
        with open(os.path.join(ROOT, "site", "data", "fish_water.json"), encoding="utf-8") as fh:
            shipped = {k: v.get("geometry") for k, v in json.load(fh).get("spots", {}).items()}
    except (OSError, ValueError) as e:
        bad.append(f"site/data/fish_water.json unreadable ({e}); run scripts/build_hotspots.py")
    if shipped is not None and shipped != built:
        bad.append(f"site/data/fish_water.json is not what the dossiers carry: only in the dossiers {sorted(set(built) - set(shipped))}, only in the site file {sorted(set(shipped) - set(built))}, "
                   f"different {sorted(k for k in set(built) & set(shipped) if built[k] != shipped[k])}; run scripts/build_hotspots.py")
    if bad:
        print("\n".join("OUTLINE " + b for b in bad))
        return 1
    print(f"hotspot outlines: {len(files)} files, {sum(count.values())} outlines: {count.get('chart', 0)} charted, {count.get('bathymetry', 0)} from BlueTopo, "
          f"{count.get('approximate', 0)} approximate rings; every BlueTopo outline is one piece holding its pin, every charted outline is the chart's polygon.")
    print(f"fish water: outlines for {len(built)} holes in site/data/fish_water.json, each with its profile, its area and a label point inside it")
    if off:
        print(f"guide pins off a charted outline ({len(off)}): {', '.join(off)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
