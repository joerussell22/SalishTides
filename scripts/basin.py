"""WDFW marine area affinity for the preload and map. Unknowns stay unpaired."""
import json
import math
from functools import lru_cache
from pathlib import Path

BASINS = {**dict.fromkeys(("1", "2", "2-1", "2-2", "3", "4"), "outer_coast"),
          "5": "strait", "6": "strait", "7": "san_juan", "8-1": "whidbey", "8-2": "whidbey",
          "9": "admiralty", "10": "central_sound", "11": "central_sound", "12": "hood_canal", "13": "south_sound"}


@lru_cache(maxsize=1)
def polygons():
    path = Path(__file__).resolve().parents[1] / "site/data/marine_areas.geojson"
    result = []
    for f in json.loads(path.read_text(encoding="utf-8"))["features"]:
        geom = f["geometry"]
        for rings in ([geom["coordinates"]] if geom["type"] == "Polygon" else geom["coordinates"]):
            x, y = zip(*rings[0])
            result.append((min(x), max(x), min(y), max(y), rings, f["properties"]["area"]))
    return result


def inside(ring, x, y):
    odd = False
    a, b = ring[-1]
    for c, d in ring:
        if (b > y) != (d > y) and x < a + (c-a)*(y-b)/(d-b):
            odd = not odd
        a, b = c, d
    return odd


@lru_cache(maxsize=512)
def basin(lat, lon):
    hits = {BASINS.get(area) for left, right, south, north, rings, area in polygons()
            if left <= lon <= right and south <= lat <= north and inside(rings[0], lon, lat)
            and not any(inside(r, lon, lat) for r in rings[1:])}
    return hits.pop() if len(hits) == 1 else None


def distance(st, lat, lon, *, water_type=None, marine_area=None):
    if str(water_type).lower() in {"water", "river", "lake", "stream", "reservoir", "pond"}:
        return math.inf
    source = BASINS.get(str(marine_area)) if marine_area is not None else basin(lat, lon)
    try:
        y, x = float(st["lat"]), float(st["lon"])
    except (KeyError, TypeError, ValueError):
        return math.inf
    if not source or source != basin(y, x) or st.get("basin_id", source) != source:
        return math.inf
    h = (math.sin(math.radians(y-lat)/2)**2 + math.cos(math.radians(y)) *
         math.cos(math.radians(lat))*math.sin(math.radians(x-lon)/2)**2)
    km = 12742 * math.asin(min(1, math.sqrt(h)))
    return km if km <= 25 else math.inf
