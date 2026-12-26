#!/usr/bin/env python3
"""Write data/tide_stations.csv from NOAA's own station list, by one rule.

The tide the app shows at a place is the nearest station in data/tide_stations.csv (app.js nearestTide / tideAt), so
that table decides whether the tide is local. Hand-picked, it held five stations: across the app's 549 places the
nearest was a median 9.4 nm away (p90 23.2, worst 30.9), Hood Canal and South Puget Sound had no station of their
own, and the tide was not local where it was borrowed (2026-12-26, NOAA's own predictions for the 14 days loaded:
the places on Oakland Bay were shown Tacoma's high tide, 76 to 100 min early and 1.6 to 3.1 ft low).

Rule: every station on NOAA's list of tide-prediction stations (CO-OPS Metadata API, type=tidepredictions) that sits
inside a WDFW marine area the app draws (site/data/marine_areas.geojson) or within EDGE_NM of one (shoreline stations
sit on the boundary), and that NOAA answers with predictions today. Every row keeps NOAA's id, name and position, the
NOAA record that prints them, and the date it was read. A display name the table already had is kept (Seattle, not
"SEATTLE (Madison St.), Elliott Bay").

check_data.py holds the table to its coverage in CI (no network); this script is run by hand when NOAA changes its list:
  python3 scripts/build_stations.py tide              # rewrites data/tide_stations.csv
  python3 scripts/build_stations.py tide --check      # exits 1 if NOAA's list would change the table
  python3 scripts/build_stations.py tide --no-probe   # skip asking NOAA for predictions from each station
Standard library only, keyless.
"""
import csv
import datetime as dt
import io
import json
import math
import os
import sys
import time
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MDAPI = "https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations.json?type=tidepredictions"
DATA_API = "https://api.tidesandcurrents.noaa.gov/api/prod/datagetter"
AREAS = os.path.join(ROOT, "site", "data", "marine_areas.geojson")
UA = "SalishTides/0.1 (github.com/joerussell22/SalishTides)"
# A station this close to a marine area's boundary is in it: WDFW's polygons clip the shore, and docks, piers and bay
# stations (Ilwaco in Baker Bay is 1.26 nm out) sit just outside them. A river station past the mouth is further out
# (Naselle River, 4 miles above the swing bridge: 3.66 nm) and stays out.
EDGE_NM = 1.5
PROBE_TRIES = 3
# NOAA answers HTTP 403 to a client that asks too fast (about 480 requests in two minutes from one address, 2026-12-26),
# so the probes go one at a time with a pause between them, and a 403 is waited out, never hammered.
REQUEST_GAP_S = 0.25
THROTTLE_WAITS_S = (30, 60)
COLUMNS = ("station_id", "name", "lat", "lon", "source_url", "as_of", "station_type")
# Words that are not sentence case in NOAA's all-caps names.
ACRONYMS = {"NAS"}
TIDE_TABLES = {"tide": os.path.join("data", "tide_stations.csv")}


def get_json(url, timeout=30):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def nm(a, b):
    """Nautical miles between (lat, lon) points."""
    return math.hypot((a[0] - b[0]) * 60, (a[1] - b[1]) * 60 * math.cos(math.radians(a[0])))


def in_ring(lon, lat, ring):
    inside = False
    j = len(ring) - 1
    for i in range(len(ring)):
        xi, yi = ring[i][0], ring[i][1]
        xj, yj = ring[j][0], ring[j][1]
        if (yi > lat) != (yj > lat) and lon < (xj - xi) * (lat - yi) / (yj - yi) + xi:
            inside = not inside
        j = i
    return inside


def rings(geojson):
    """Every outer ring of every polygon of a marine-area file."""
    for f in geojson["features"]:
        g = f["geometry"]
        polys = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]
        for poly in polys:
            yield f["properties"].get("area"), poly[0]


def seg_nm(lat, lon, a, b):
    """Nautical miles from a point to a ring segment, on the flat chart centred on the point."""
    kx, ky = 60 * math.cos(math.radians(lat)), 60
    ax, ay = (a[0] - lon) * kx, (a[1] - lat) * ky
    dx, dy = (b[0] - a[0]) * kx, (b[1] - a[1]) * ky
    length = dx * dx + dy * dy
    t = 0 if length == 0 else max(0, min(1, -(ax * dx + ay * dy) / length))
    return math.hypot(ax + t * dx, ay + t * dy)


def near_ring(lon, lat, ring, edge_nm):
    """Whether a point is within edge_nm of the ring's boundary, anywhere along its lines (not only near its corners)."""
    return any(seg_nm(lat, lon, ring[i - 1], ring[i]) <= edge_nm for i in range(len(ring)))


def covered(lat, lon, geojson, edge_nm=EDGE_NM):
    """The marine area a point is in: inside one of its polygons, or within edge_nm of one."""
    for area, ring in rings(geojson):
        if in_ring(lon, lat, ring) or near_ring(lon, lat, ring, edge_nm):
            return area
    return None


def display_name(noaa_name, kept):
    """The table's own name for a station it already had; else NOAA's, with a word NOAA writes in capitals (NEAH BAY) in
    sentence case. A word NOAA writes any other way is left exactly as it is (McMicken Island, Spee-Bi-Dah, Jetty 'A')."""
    if kept:
        return kept
    out = []
    for w in noaa_name.split(" "):
        stem = w.strip(".,()'")
        out.append(w if len(stem) <= 1 or not w.isupper() or stem in ACRONYMS else w.capitalize())
    return " ".join(out)


def read_table(path):
    if not os.path.exists(path):
        return []
    with open(path, newline="", encoding="utf-8") as fh:
        return list(csv.DictReader(fh))


def answers_predictions(station):
    """True when NOAA returns tide predictions for the station today (some listed stations are historical). NOAA now and
    then answers 200 with an empty list for a station that has predictions, so it is asked PROBE_TRIES times before it is
    dropped. A 403 is NOAA refusing to answer, which is waited out and does not count as a try; one that does not lift
    stops the run (a table written under it would silently lack stations). Anything else that is not an answer stops it too."""
    begin = dt.datetime.now(dt.timezone.utc).strftime("%Y%m%d")
    url = f"{DATA_API}?station={station['id']}&product=predictions&begin_date={begin}&range=24&datum=MLLW&interval=hilo&format=json&units=english&time_zone=gmt&application=SalishTides"
    waits = list(THROTTLE_WAITS_S)
    attempt = 0
    while attempt < PROBE_TRIES:
        try:
            data = get_json(url)
        except urllib.error.HTTPError as exc:
            if exc.code not in (403, 429):
                return False
            if not waits:
                raise SystemExit(f"build_stations: NOAA kept answering {exc.code} for station {station['id']}; nothing was written")
            print(f"build_stations: NOAA answered {exc.code}; waiting {waits[0]} s", file=sys.stderr)
            time.sleep(waits.pop(0))
            continue
        except OSError as exc:
            raise SystemExit(f"build_stations: NOAA could not be reached for station {station['id']}: {exc}")
        finally:
            time.sleep(REQUEST_GAP_S)  # after every answer, a pause before the next request
        if data.get("predictions"):
            return True
        attempt += 1
        time.sleep(2 * attempt)  # an empty list: ask again
    return False


def tide_rows(geojson, stations, kept_names, as_of, probe=True):
    cand = [s for s in stations if covered(s["lat"], s["lng"], geojson)]
    if probe:
        cand = [s for s in cand if answers_predictions(s)]
    cand.sort(key=lambda s: (-s["lat"], s["lng"]))
    return [{"station_id": s["id"], "name": display_name(s["name"], kept_names.get(s["id"])), "lat": "%.6f" % s["lat"], "lon": "%.6f" % s["lng"],
             "source_url": "https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations/%s.json" % s["id"], "as_of": as_of,
             # NOAA's class: R = harmonic (its own 30-minute heights), S = subordinate (high and low times only, worked out
             # from a reference station). fetch_predictions.py asks for the heights of an R station only.
             "station_type": s.get("type") or ""} for s in cand]


def csv_text(rows):
    buf = io.StringIO()
    w = csv.DictWriter(buf, fieldnames=COLUMNS, lineterminator="\n")
    w.writeheader()
    w.writerows(rows)
    return buf.getvalue()


def same_rows(a, b):
    """Rows equal in everything a reader uses (as_of and a kept display name aside)."""
    key = lambda r: r["station_id"]
    return sorted(map(key, a)) == sorted(map(key, b)) and all(
        (x["lat"], x["lon"], x["source_url"]) == (y["lat"], y["lon"], y["source_url"]) for x, y in zip(sorted(a, key=key), sorted(b, key=key)))


def main(argv):
    args = [a for a in argv if not a.startswith("--")]
    flags = {a for a in argv if a.startswith("--")}
    if len(args) != 1 or args[0] not in TIDE_TABLES or not flags <= {"--check", "--no-probe"}:
        print(__doc__.strip().splitlines()[-4:], file=sys.stderr)
        print("usage: build_stations.py tide [--check] [--no-probe]", file=sys.stderr)
        return 2
    rel = TIDE_TABLES[args[0]]
    path = os.path.join(ROOT, *rel.split("/"))
    with open(AREAS, encoding="utf-8") as fh:
        geojson = json.load(fh)
    old = read_table(path)
    kept = {r["station_id"]: r["name"] for r in old}
    stations = [s for s in get_json(MDAPI)["stations"] if -126.0 <= s["lng"] <= -121.5 and 46.0 <= s["lat"] <= 49.5]
    rows = tide_rows(geojson, stations, kept, dt.datetime.now(dt.timezone.utc).date().isoformat(), probe="--no-probe" not in flags)
    if "--check" in flags:
        if same_rows(old, rows):
            print(f"build_stations: PASS {rel} matches NOAA's list ({len(rows)} stations)")
            return 0
        old_ids, new_ids = {r["station_id"] for r in old}, {r["station_id"] for r in rows}
        print(f"build_stations: FAIL {rel} differs from NOAA's list: add {sorted(new_ids - old_ids)}, drop {sorted(old_ids - new_ids)}; run build_stations.py {args[0]}")
        return 1
    with open(path, "w", newline="", encoding="utf-8") as fh:
        fh.write(csv_text(rows))
    print(f"build_stations: wrote {len(rows)} stations -> {rel} (was {len(old)})")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
