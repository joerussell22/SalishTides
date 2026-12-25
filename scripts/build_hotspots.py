#!/usr/bin/env python3
"""Build site/data/hotspots.json from data/hotspots/*.json (see data/hotspots/SCHEMA.md).

Checks every hole dossier and drops what fails, with a warning; it never blocks the
deploy (exit 0) unless no dossier at all survives. It adds, from our own data:
  - nearest_current_station: true nearest station in data/current_stations.csv (with nm)
  - nearest_launches: the 3 nearest launches in site/data/places.geojson (or data/places.csv),
    straight-line nm, plus low-tide / hazard notes from data/launch_details
  - distance from each extra launch, and the border-line distance (point to WDFW line)
  - a marine-area cross-check against site/data/marine_areas.geojson (warning only)
Standard library only. Run: python3 scripts/build_hotspots.py
"""
import csv
import datetime as dt
import glob
import json
import math
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "data", "hotspots")
OUT = os.path.join(ROOT, "site", "data", "hotspots.json")
METHODS = {"noaa_enc_feature", "noaa_enc_depth", "bluetopo_depth", "wdfw_boundary_vertex",
           "guide_coordinate_checked", "approx_from_guide_map"}
STATUS = {"official", "cited_local_guide", "forum_tip_unverified"}
DEPTH_UNITS = {"ft_mllw_noaa", "ft_sounder_wdfw", "ft_sounder_guide"}
NOAA_DEPTH_RE = re.compile(r"\b(?:NOAA\s+ENC|BlueTopo|CoNED|Coast\s+Pilot)\b", re.I)
WDFW_BAND_RE = re.compile(r"\bband\s+from\s+wdfw\b", re.I)
NON_NOAA_BAND_RE = re.compile(r"^\s*(?:Band\s+from\s+(?:WDFW|the\s+guide|a\s+|the\s+cited)|Band\s+cent(?:re|er)d\s+on|Guide:)", re.I)
SPECIES = {"chinook", "coho", "pink", "chum", "sockeye", "halibut", "lingcod", "rockfish", "flatfish", "squid"}
PHASES = {"flood", "ebb", "slack", "either", None}
VESSELS = {"shore", "small_boat", "sound_18ft", "offshore", None}
PLAN_KEYS = ("flood_plan", "ebb_plan", "slack_plan", "rig_notes", "chop_trigger", "shore_access")
# Launches with a sourced closure in data/launch_details (status closed).
CLOSED_LAUNCHES = ("Fort Worden", "Mutiny Bay")
LIST_KEYS = ("hazards", "tips", "other_plans", "species_calendar", "extra_launches")
warnings = []


def warn(msg):
    warnings.append(msg)
    print("build_hotspots: WARN " + msg, file=sys.stderr)


def nm(lat1, lon1, lat2, lon2):
    """Great-circle distance in nautical miles."""
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * 3440.065 * math.asin(math.sqrt(a))


def seg_nm(lat, lon, a, b):
    """Distance (nm) from a point to segment a-b ([lon, lat] pairs), local flat approximation."""
    k = math.cos(math.radians(lat))
    ax, ay, bx, by, px, py = a[0] * k, a[1], b[0] * k, b[1], lon * k, lat
    dx, dy = bx - ax, by - ay
    t = 0.0 if dx == dy == 0 else max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
    return math.hypot(px - ax - t * dx, py - ay - t * dy) * 60


def in_ring(lon, lat, ring):
    inside = False
    for i in range(len(ring) - 1):
        x1, y1 = ring[i][:2]
        x2, y2 = ring[i + 1][:2]
        if (y1 > lat) != (y2 > lat) and lon < (x2 - x1) * (lat - y1) / (y2 - y1) + x1:
            inside = not inside
    return inside


def load_areas():
    path = os.path.join(ROOT, "site", "data", "marine_areas.geojson")
    try:
        fc = json.load(open(path, encoding="utf-8"))
    except (OSError, ValueError):
        return []
    out = []
    for f in fc.get("features", []):
        g = f.get("geometry") or {}
        polys = [g["coordinates"]] if g.get("type") == "Polygon" else g.get("coordinates", []) if g.get("type") == "MultiPolygon" else []
        out.append((str(f["properties"].get("area")), polys))
    return out


def area_of(lon, lat, areas):
    for name, polys in areas:
        for poly in polys:
            if poly and in_ring(lon, lat, poly[0]) and not any(in_ring(lon, lat, h) for h in poly[1:]):
                return name
    return None


def load_stations():
    out = []
    with open(os.path.join(ROOT, "data", "current_stations.csv"), newline="", encoding="utf-8") as fh:
        for r in csv.DictReader(fh):
            try:
                out.append({"id": r["station_id"], "name": r["station_name"], "spot": r["spot"], "lat": float(r["lat"]), "lon": float(r["lon"])})
            except (KeyError, ValueError):
                pass
    return out


def load_launches():
    pts = []
    gj = os.path.join(ROOT, "site", "data", "places.geojson")
    if os.path.exists(gj):
        for f in json.load(open(gj, encoding="utf-8")).get("features", []):
            p = f.get("properties", {})
            if p.get("kind") == "launch":
                lon, lat = f["geometry"]["coordinates"][:2]
                pts.append({"name": p.get("name"), "lat": lat, "lon": lon, "marine_area": p.get("marine_area")})
    else:
        with open(os.path.join(ROOT, "data", "places.csv"), newline="", encoding="utf-8") as fh:
            for r in csv.DictReader(fh):
                if r.get("kind") == "launch":
                    pts.append({"name": r["name"], "lat": float(r["lat"]), "lon": float(r["lon"]), "marine_area": r.get("marine_area")})
    details = {}
    for path in glob.glob(os.path.join(ROOT, "data", "launch_details", "*.json")):
        try:
            for d in json.load(open(path, encoding="utf-8")):
                details[(d.get("name") or "").strip().lower()] = d
        except (OSError, ValueError):
            pass
    for p in pts:
        d = details.get((p["name"] or "").strip().lower())
        if d:
            notes = [d.get(k) for k in ("low_tide_notes", "hazards_notes") if d.get(k)]
            if notes:
                p["notes"] = " ".join(notes)[:400]
    return pts


def https(u):
    return isinstance(u, str) and u.startswith("https://")


def clean_src(lst, nums, where):
    if not isinstance(lst, list):
        return []
    good = [n for n in lst if n in nums]
    if len(good) != len(lst):
        warn(f"{where}: unknown source numbers {sorted(set(lst) - nums)} dropped")
    return good


def clean_text_item(item, nums, where):
    """A {text, src} item: keep only if it has text and at least one valid source."""
    if not isinstance(item, dict) or not str(item.get("text") or "").strip():
        return None
    item = dict(item)
    item["src"] = clean_src(item.get("src", []), nums, where)
    if not item["src"]:
        warn(f"{where}: no valid source, dropped")
        return None
    return item


def clean_spot(s, nums, rigs, runs, ctx, parent=None):
    sid = s.get("spot_id")
    where = f"{ctx}:{sid}"
    if not sid or not s.get("name"):
        warn(f"{where}: missing spot_id or name, dropped")
        return None
    try:
        lat, lon = float(s["lat"]), float(s["lon"])
    except (KeyError, TypeError, ValueError):
        warn(f"{where}: no usable lat/lon, dropped")
        return None
    if not (46.0 <= lat <= 49.1 and -125.8 <= lon <= -122.0):
        warn(f"{where}: lat/lon outside WA salt water box, dropped")
        return None
    cs = s.get("coord_source") or {}
    if cs.get("method") not in METHODS:
        warn(f"{where}: coord_source.method {cs.get('method')!r} not allowed, dropped")
        return None
    status = s.get("verification_status") or (parent or {}).get("verification_status")
    if status not in STATUS:
        warn(f"{where}: verification_status {status!r} not allowed, dropped")
        return None
    o = dict(s)
    o["lat"], o["lon"] = round(lat, 6), round(lon, 6)
    o["verification_status"] = status
    if cs.get("method") == "approx_from_guide_map" and not (o.get("approx_radius_nm") or cs.get("uncertainty_nm")):
        warn(f"{where}: approximate coordinate needs approx_radius_nm, dropped")
        return None
    if o.get("footprint"):
        fs = str(o.get("footprint_source") or "")
        ring = (o["footprint"].get("coordinates") or [[]])[0] if isinstance(o["footprint"], dict) else []
        gtype = o["footprint"].get("type") if isinstance(o["footprint"], dict) else None
        if gtype == "MultiPolygon":
            polys = o["footprint"].get("coordinates") or []
            ring = (polys[0] or [[]])[0] if polys else []
        if ("BlueTopo" not in fs and "ENC" not in fs) or gtype not in ("Polygon", "MultiPolygon") or len(ring) < 4:
            warn(f"{where}: footprint without a BlueTopo/ENC source (or bad polygon), dropped")
            o["footprint"] = None
    if o.get("footprint"):
        polys = o["footprint"]["coordinates"] if o["footprint"]["type"] == "MultiPolygon" else [o["footprint"]["coordinates"]]
        xs = [c[0] for p in polys for c in p[0]]
        ys = [c[1] for p in polys for c in p[0]]
        o["bbox"] = [round(min(xs), 6), round(min(ys), 6), round(max(xs), 6), round(max(ys), 6)]
        if o.get("footprint_method") not in ("bathymetry", "chart", "approximate"):
            o["footprint_method"] = "bathymetry" if "BlueTopo" in str(o.get("footprint_source")) else "chart"
    else:
        o.pop("bbox", None)
    for k in PLAN_KEYS:
        if o.get(k) is not None:
            o[k] = clean_text_item(o[k], nums, f"{where}.{k}")
    for k in ("summary_src", "fish_depth_src"):
        if k in o:
            o[k] = clean_src(o[k], nums, f"{where}.{k}")
    for k in ("hazards", "tips", "other_plans"):
        o[k] = [x for x in (clean_text_item(i, nums, f"{where}.{k}") for i in (o.get(k) or [])) if x]
    if "prime_depth_band_ft_mllw" in o:
        warn(f"{where}: legacy prime_depth_band_ft_mllw is retired; use prime_depth_band + depth_unit (dropped)")
        o.pop("prime_depth_band_ft_mllw", None)
    if o.get("prime_depth_band") is not None:
        pb = o["prime_depth_band"]
        du = o.get("depth_unit")
        ds = str(o.get("depth_source") or "")
        bad_band = not (isinstance(pb, list) and len(pb) == 2 and all(isinstance(v, (int, float)) and not isinstance(v, bool) and v >= 0 for v in pb) and pb[0] <= pb[1])
        if bad_band or du not in DEPTH_UNITS:
            warn(f"{where}: prime_depth_band requires [min, max] and depth_unit in {sorted(DEPTH_UNITS)}, dropped")
            o["prime_depth_band"] = None
            o["depth_unit"] = None
        elif du == "ft_mllw_noaa" and (not NOAA_DEPTH_RE.search(ds) or WDFW_BAND_RE.search(ds) or NON_NOAA_BAND_RE.search(ds)):
            warn(f"{where}: depth_unit ft_mllw_noaa requires NOAA ENC/BlueTopo/CoNED chart depth_source (not WDFW/guide), dropped")
            o["prime_depth_band"] = None
            o["depth_unit"] = None
        elif WDFW_BAND_RE.search(ds) and du != "ft_sounder_wdfw":
            warn(f"{where}: WDFW-sourced band must use depth_unit ft_sounder_wdfw (got {du!r}), dropped")
            o["prime_depth_band"] = None
            o["depth_unit"] = None
    elif "depth_unit" in o and o["depth_unit"] is not None:
        warn(f"{where}: depth_unit set without prime_depth_band, cleared")
        o["depth_unit"] = None
    if o.get("prime_tide_phase") not in PHASES:
        warn(f"{where}: prime_tide_phase {o.get('prime_tide_phase')!r} unknown, set to null")
        o["prime_tide_phase"] = None
    if o.get("vessel_class") not in VESSELS:
        o["vessel_class"] = None
    cal = []
    for c in o.get("species_calendar") or []:
        if not isinstance(c, dict) or c.get("species") not in SPECIES:
            warn(f"{where}: species_calendar item with unknown species dropped")
            continue
        months = sorted({int(m) for m in c.get("months", []) if str(m).isdigit() and 1 <= int(m) <= 12})
        c = dict(c, months=months, src=clean_src(c.get("src", []), nums, f"{where}.species_calendar"))
        if not months or not c["src"]:
            warn(f"{where}: species_calendar {c['species']} without months or source dropped")
            continue
        if c.get("run") and c["run"] not in runs:
            warn(f"{where}: run id {c['run']!r} unknown, cleared")
            c["run"] = None
        cal.append(c)
    o["species_calendar"] = cal
    bad = [r for r in o.get("rigs") or [] if r not in rigs]
    if bad:
        warn(f"{where}: rig ids {bad} not in data/rigs, dropped")
    o["rigs"] = [r for r in o.get("rigs") or [] if r in rigs]
    ba = o.get("border_alert")
    if ba:
        ba = dict(ba)
        line = ba.get("line") or []
        ba["src"] = clean_src(ba.get("src", []), nums, f"{where}.border_alert")
        if len(line) >= 2:
            ba["distance_nm"] = round(min(seg_nm(lat, lon, line[i], line[i + 1]) for i in range(len(line) - 1)), 2)
        if not ba.get("text") or not ba["src"]:
            warn(f"{where}: border_alert without text or source dropped")
            ba = None
        o["border_alert"] = ba
    ex = []
    for e in o.get("extra_launches") or []:
        e = clean_text_item(dict(e, text=e.get("name")), nums, f"{where}.extra_launches")
        if not e:
            continue
        e.pop("text", None)
        if e.get("lat") is not None and e.get("lon") is not None:
            e["nm"] = round(nm(lat, lon, float(e["lat"]), float(e["lon"])), 1)
        ex.append(e)
    o["extra_launches"] = ex
    return o


def main():
    rigs = {os.path.splitext(os.path.basename(p))[0] for p in glob.glob(os.path.join(ROOT, "data", "rigs", "*.json"))}
    try:
        runs = {r["id"] for r in json.load(open(os.path.join(ROOT, "data", "runs.json"), encoding="utf-8"))["runs"]}
    except (OSError, ValueError, KeyError):
        runs = set()
    stations, launches, areas = load_stations(), load_launches(), load_areas()
    spots = []
    for path in sorted(glob.glob(os.path.join(SRC, "*.json"))):
        name = os.path.splitext(os.path.basename(path))[0]
        try:
            d = json.load(open(path, encoding="utf-8"))
        except (OSError, ValueError) as e:
            warn(f"{name}: unreadable ({e}), dropped")
            continue
        if d.get("spot_id") != name:
            warn(f"{name}: spot_id must match the file name, dropped")
            continue
        srcs = [s for s in d.get("sources") or [] if isinstance(s, dict) and https(s.get("url")) and s.get("title") and isinstance(s.get("n"), int)]
        if not srcs:
            warn(f"{name}: no source with an https URL, dropped")
            continue
        nums = {s["n"] for s in srcs}
        top = clean_spot(d, nums, rigs, runs, name)
        if not top:
            continue
        top["sources"] = srcs
        subs = []
        for sh in d.get("sub_holes") or []:
            c = clean_spot(sh, nums, rigs, runs, name, parent=top)
            if c:
                c["parent_complex_id"] = top["spot_id"]
                subs.append(c)
        top["sub_holes"] = subs
        for s in [top] + subs:
            if areas and s.get("marine_area"):
                got = area_of(s["lon"], s["lat"], areas)
                ba = s.get("border_alert") or top.get("border_alert")
                if got and got != s["marine_area"] and not (ba and ba.get("distance_nm") is not None and ba["distance_nm"] < 0.3):
                    warn(f"{name}:{s['spot_id']}: says Marine Area {s['marine_area']}, display polygons say {got}")
            if stations:
                st = min(stations, key=lambda t: nm(s["lat"], s["lon"], t["lat"], t["lon"]))
                dist = round(nm(s["lat"], s["lon"], st["lat"], st["lon"]), 1)
                s["nearest_current_station"] = {"id": st["id"], "name": st["name"], "spot": st["spot"],
                                                "distance_nm": dist}
                if dist > 8.1:  # ~15 km: predictions there may not match this spot
                    s["nearest_current_station"]["note"] = "far from any station; tide timing here can differ"
        # Hand-checked launches near the spot win over the auto-picked list, which
        # only covers Marine Areas 9-13. Closed launches are never suggested.
        cand = []
        for e in top.get("extra_launches") or []:
            if e.get("lat") is not None and e.get("lon") is not None:
                cand.append(dict(e, nm=round(nm(top["lat"], top["lon"], e["lat"], e["lon"]), 1)))
        if launches:
            for p in launches:
                if str(p.get("status", "")).lower() == "closed" or any(k in str(p.get("name", "")) for k in CLOSED_LAUNCHES):
                    continue
                cand.append(dict(p, nm=round(nm(top["lat"], top["lon"], p["lat"], p["lon"]), 1)))
        if cand:
            seen, out = set(), []
            for c in sorted(cand, key=lambda c: c["nm"]):
                if c.get("name") in seen:
                    continue
                seen.add(c.get("name")); out.append(c)
            top["nearest_launches"] = out[:3]
        spots.append(top)
    ids = {s["spot_id"] for s in spots} | {h["spot_id"] for s in spots for h in s["sub_holes"]}
    for s in spots:
        for h in [s] + s["sub_holes"]:
            hops = h.get("combo_hop_spot_ids") or []
            h["combo_hop_spot_ids"] = [x for x in hops if x in ids and x != h["spot_id"]]
    if not spots:
        print("build_hotspots: no dossier survived the checks; leaving the old file", file=sys.stderr)
        return 1
    out = {"generated_utc": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
           "note": "Planning only, not navigation. Coordinates and depths from NOAA ENC, NOAA OCS BlueTopo and WDFW; tactics cite their source.",
           "count": len(spots), "holes": sum(1 + len(s["sub_holes"]) for s in spots), "warnings": len(warnings), "spots": spots}
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    tmp = OUT + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(out, fh, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, OUT)
    print(f"build_hotspots: {len(spots)} complexes, {out['holes']} holes, {len(warnings)} warnings -> {os.path.relpath(OUT, ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
