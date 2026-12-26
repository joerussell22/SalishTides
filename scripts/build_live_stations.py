#!/usr/bin/env python3
"""Write data/live_stations.csv from NDBC's own station list, by one rule.

The wind a place is shown is the nearest station of data/live_stations.csv within EDGE_NM of it (weather.js
pickWindObs, the same 15 nm as its WIND_MAX_NM), so this table decides whether a place has a wind reading at all, and
whether it is a local one. Written by hand, it held ten stations. On 2026-12-26 four of them were within range of no
place on the map, while two NDBC stations that report wind every 6 to 10 minutes and are the nearest for 154 places were
missing: Twanoh (46123, Hood Canal) and Bremerton (BMTW1). Of the app's 530 places, 97 had no station in range (Hoodsport's
nearest was Tacoma Met, 30 nm away); 72 of them are in range of one of the two. For another 82 places already in range
a nearer station now stands first (a median 4.4 nm nearer: Bremerton Marina Public Dock, West Point 9.7 nm, Bremerton 0.1 nm).

Rule: every station on NDBC's station list that lies within EDGE_NM of a place in site/data/places.geojson and whose
real-time file reports wind, and every station the table already had (the map marks each of them, so a rebuild removes
none). Each row keeps NDBC's id, position and name (a leading station number dropped), the page that prints it, and the
date it was read. A display name the table already had is kept. The order is the table's own, then new stations by id.

check_data.py holds the table to its form and scripts/test_wind_station_fit.mjs to its coverage (both offline, in CI).
This script is run by hand when NDBC changes its list, or places are added far from the present ones:
  python3 scripts/build_live_stations.py            # rewrites data/live_stations.csv
  python3 scripts/build_live_stations.py --check    # exits 1 if NDBC's list would change the table
Standard library only, keyless.
"""
import csv
import datetime as dt
import io
import json
import math
import os
import re
import sys
import time
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STATION_TABLE = "https://www.ndbc.noaa.gov/data/stations/station_table.txt"
REALTIME = "https://www.ndbc.noaa.gov/data/realtime2/{}.txt"
STATION_PAGE = "https://www.ndbc.noaa.gov/station_page.php?station={}"
PLACES = os.path.join(ROOT, "site", "data", "places.geojson")
TABLE = os.path.join(ROOT, "data", "live_stations.csv")
UA = "SalishTides/0.1 (github.com/joerussell22/SalishTides)"
# A place takes its wind from the nearest station this far from it: weather.js WIND_MAX_NM, which check_mirrors.py keeps
# equal to this. A station further than this from every place can never be picked.
EDGE_NM = 15
REQUEST_GAP_S = 0.5
THROTTLE_WAITS_S = (30, 60)
COLUMNS = ("station_id", "source", "name", "lat", "lon", "source_url", "as_of")
STATION_ID = re.compile(r"^[A-Z0-9]{5}$")
LOCATION = re.compile(r"([\d.]+) ([NS]) ([\d.]+) ([EW])")


def get_text(url, timeout=60):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read().decode("utf-8", "replace")


def nm(place, station):
    """Nautical miles from a place (lat, lon) to a station, worked out as weather.js pickWindObs does: the chart is
    squeezed by the cosine of the place's latitude."""
    return math.hypot((place[0] - station[0]) * 60, (place[1] - station[1]) * 60 * math.cos(math.radians(place[0])))


def place_points(geojson):
    """(lat, lon) of every named point place, the positions weather.js picks a wind station for."""
    out = []
    for f in geojson.get("features") or []:
        p, g = f.get("properties") or {}, f.get("geometry") or {}
        c = g.get("coordinates") or []
        if p.get("name") and g.get("type") == "Point" and len(c) == 2:
            out.append((c[1], c[0]))
    return out


def parse_station_table(text):
    """NDBC's station_table.txt: one station per line, | between fields (id, owner, type, hull, name, payload, position,
    …), the position as '47.662 N 122.435 W (…)'. Ids come upper-cased: that is the name NDBC's real-time files are
    stored under (bmtw1.txt is a 404, BMTW1.txt the file)."""
    out = []
    for line in text.splitlines():
        if line.startswith("#") or "|" not in line:
            continue
        p = [x.strip() for x in line.split("|")]
        if len(p) < 7 or not STATION_ID.match(p[0].upper()):
            continue
        m = LOCATION.match(p[6])
        if not m:
            continue
        out.append({"id": p[0].upper(), "owner": p[1], "name": p[4],
                    "lat": float(m.group(1)) * (1 if m.group(2) == "N" else -1),
                    "lon": float(m.group(3)) * (1 if m.group(4) == "E" else -1)})
    return out


def serves(station, points, edge_nm=EDGE_NM):
    """Whether a place is within edge_nm of the station."""
    return any(nm(pt, (station["lat"], station["lon"])) <= edge_nm for pt in points)


def reports_wind(station_id):
    """True when the station's real-time file has a wind-speed row. NDBC answers 404 for a station with no real-time file
    (historical, or a payload it does not carry), which is an answer: the station is left out. A 403 or 429 is NDBC
    refusing to answer, which is waited out; one that does not lift stops the run, as does any other failure to reach the
    file (a table written without the answer would silently lack the station)."""
    url = REALTIME.format(station_id.upper())
    waits = list(THROTTLE_WAITS_S)
    while True:
        try:
            text = get_text(url)
        except urllib.error.HTTPError as exc:
            if exc.code == 404:
                return False
            if exc.code not in (403, 429) or not waits:
                raise SystemExit(f"build_live_stations: NDBC answered {exc.code} for station {station_id}; nothing was written")
            print(f"build_live_stations: NDBC answered {exc.code}; waiting {waits[0]} s", file=sys.stderr)
            time.sleep(waits.pop(0))
            continue
        except OSError as exc:
            raise SystemExit(f"build_live_stations: NDBC could not be reached for station {station_id}: {exc}")
        finally:
            time.sleep(REQUEST_GAP_S)  # after every answer, a pause before the next request
        lines = text.splitlines()
        if not lines:
            return False
        header = lines[0].lstrip("#").split()
        if "WSPD" not in header:
            return False
        for line in lines[2:]:
            vals = line.split()
            if len(vals) == len(header) and vals[header.index("WSPD")] not in ("MM", ""):
                return True
        return False


def display_name(ndbc_name, kept):
    """The table's own name for a station it already had; else NDBC's, without the station number NDBC puts in front of
    some ('9445958 - Bremerton, WA')."""
    if kept:
        return kept
    return re.sub(r"^\d+\s*-\s*", "", re.sub(r"\s+", " ", ndbc_name).strip())


def read_table(path):
    if not os.path.exists(path):
        return []
    with open(path, newline="", encoding="utf-8") as fh:
        return list(csv.DictReader(fh))


def live_rows(stations, points, kept_names, as_of, probe=True):
    """The table: every station it already had (the map marks each, so a rebuild removes none), and every other station
    within range of a place whose real-time file reports wind. The table's own stations come first, in its order."""
    kept = {sid for sid in kept_names if any(s["id"] == sid for s in stations)}
    cand = [s for s in stations if s["id"] in kept or serves(s, points)]
    if probe:
        cand = [s for s in cand if s["id"] in kept or reports_wind(s["id"])]
    order = {sid: i for i, sid in enumerate(kept_names)}
    cand.sort(key=lambda s: (order.get(s["id"], len(order)), s["id"]))
    return [{"station_id": s["id"], "source": "ndbc", "name": display_name(s["name"], kept_names.get(s["id"])),
             "lat": "%.3f" % s["lat"], "lon": "%.3f" % s["lon"],
             "source_url": STATION_PAGE.format(s["id"].lower()), "as_of": as_of} for s in cand]


def csv_text(rows):
    buf = io.StringIO()
    w = csv.DictWriter(buf, fieldnames=COLUMNS, lineterminator="\n")
    w.writeheader()
    w.writerows(rows)
    return buf.getvalue()


def in_range(points, rows, edge_nm=EDGE_NM):
    """How many places have a station of these rows within edge_nm, and the list of the rest."""
    pos = [(r["station_id"], (float(r["lat"]), float(r["lon"]))) for r in rows]
    out = []
    for pt in points:
        if not any(nm(pt, c) <= edge_nm for _, c in pos):
            out.append(pt)
    return len(points) - len(out), out


def main(argv):
    flags = {a for a in argv if a.startswith("--")}
    if len(argv) != len(flags) or not flags <= {"--check"}:
        print("usage: build_live_stations.py [--check]", file=sys.stderr)
        return 2
    with open(PLACES, encoding="utf-8") as fh:
        points = place_points(json.load(fh))
    old = read_table(TABLE)
    kept = {r["station_id"]: r["name"] for r in old}
    stations = parse_station_table(get_text(STATION_TABLE))
    rows = live_rows(stations, points, kept, dt.datetime.now(dt.timezone.utc).date().isoformat())
    if "--check" in flags:
        same = [r["station_id"] for r in rows] == [r["station_id"] for r in old] and all(
            (a["lat"], a["lon"], a["source_url"]) == (b["lat"], b["lon"], b["source_url"]) for a, b in zip(rows, old))
        if same:
            print(f"build_live_stations: the table matches NDBC's list ({len(rows)} stations)")
            return 0
        print("build_live_stations: NDBC's list would change the table (run: python3 scripts/build_live_stations.py)")
        for label, ids in (("added", sorted(set(r["station_id"] for r in rows) - set(r["station_id"] for r in old))),
                          ("no longer", sorted(set(r["station_id"] for r in old) - set(r["station_id"] for r in rows)))):
            if ids:
                print(f"  {label}: {', '.join(ids)}")
        return 1
    with open(TABLE, "w", encoding="utf-8", newline="") as fh:
        fh.write(csv_text(rows))
    before, _ = in_range(points, old)
    after, left = in_range(points, rows)
    print(f"build_live_stations: {len(rows)} stations -> {os.path.relpath(TABLE, ROOT)}; "
          f"places with a station within {EDGE_NM:g} nm: {before} -> {after} of {len(points)}")
    if left:
        la = [p[0] for p in left]
        print(f"  {len(left)} places are in range of no NDBC wind station (lat {min(la):.2f} to {max(la):.2f}): "
              f"the page shows them no wind reading")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
