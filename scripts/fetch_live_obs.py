#!/usr/bin/env python3
"""Fetch the latest wind/pressure/water-temperature observations for the
stations in data/live_stations.csv and write site/data/live_obs.json.

Fail-closed: a station that can't be read is written with status
"unavailable" and its error, never with made-up values. A station whose
newest row is hours old is written with that row's own time, never "now":
the file says how old a reading may be (stale_after_h) and every reader
(Home, the weather strip, the map's wind markers) applies that one window.
Uses only the Python standard library and keyless public NOAA NDBC feeds.
"""
import csv
import datetime as dt
import json
import os
import sys
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STATIONS = os.path.join(ROOT, "data", "live_stations.csv")
OUT = os.path.join(ROOT, "site", "data", "live_obs.json")
UA = "SalishTides/0.1 (github.com/joerussell22/SalishTides)"
MS_TO_KT = 1.943844
# Hours after its observation time that a wind reading counts as stale. NDBC stations report
# hourly or oftener, so this is two missed reports. One number, written into the file: the
# readers keep no copy of it (they fail closed on a feed that does not state one).
STALE_AFTER_H = 2


def num(v):
    return None if v in ("MM", "", None) else float(v)


def read_ndbc(station_id, now=None):
    """The newest row with a wind speed, with that row's own time. A row dated after the clock that read it is not a
    reading: it is passed over for the next one (a station's clock can be wrong; this file's is what every reader is
    held to)."""
    now = now or dt.datetime.now(dt.timezone.utc)
    url = f"https://www.ndbc.noaa.gov/data/realtime2/{station_id}.txt"
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=20) as resp:
        lines = resp.read().decode("utf-8", "replace").splitlines()
    header = lines[0].lstrip("#").split()
    ahead = 0
    for line in lines[2:26]:
        vals = line.split()
        if len(vals) != len(header):
            continue
        row = dict(zip(header, vals))
        wspd = num(row.get("WSPD"))
        if wspd is None:
            continue
        observed = dt.datetime(int(row["YY"]), int(row["MM"]), int(row["DD"]),
                               int(row["hh"]), int(row["mm"]), tzinfo=dt.timezone.utc)
        if observed > now:
            ahead += 1
            continue
        gst = num(row.get("GST"))
        return {
            "status": "ok",
            "observed_utc": observed.isoformat().replace("+00:00", "Z"),
            "wind_dir_deg": num(row.get("WDIR")),
            "wind_kt": round(wspd * MS_TO_KT, 1),
            "gust_kt": None if gst is None else round(gst * MS_TO_KT, 1),
            "pressure_hpa": num(row.get("PRES")),
            "water_temp_c": num(row.get("WTMP")),
            "source_url": url,
        }
    raise ValueError("no recent wind observation rows" + (f"; {ahead} are dated after the clock that read them" if ahead else ""))


def main():
    try:
        stations = []
        if os.path.exists(STATIONS):
            with open(STATIONS, newline="", encoding="utf-8") as fh:
                stations = [r for r in csv.DictReader(fh) if r.get("source") == "ndbc"]
        out = {"generated_utc": dt.datetime.now(dt.timezone.utc).isoformat().replace("+00:00", "Z"),
               "stale_after_h": STALE_AFTER_H, "stations": {}}
        for st in stations:
            sid = st["station_id"].strip()
            try:
                out["stations"][sid] = {"name": st.get("name", sid), "lat": float(st["lat"]) if st.get("lat") else None, "lon": float(st["lon"]) if st.get("lon") else None, **read_ndbc(sid)}
            except Exception as exc:  # fail closed, say why
                out["stations"][sid] = {"name": st.get("name", sid), "lat": float(st["lat"]) if st.get("lat") else None, "lon": float(st["lon"]) if st.get("lon") else None, "status": "unavailable",
                                        "error": f"{type(exc).__name__}: {exc}"[:200]}
        os.makedirs(os.path.dirname(OUT), exist_ok=True)
        with open(OUT, "w", encoding="utf-8") as fh:
            json.dump(out, fh, separators=(",", ":"))
            fh.write("\n")
        ok = sum(1 for v in out["stations"].values() if v["status"] == "ok")
        print(f"live_obs: {ok}/{len(out['stations'])} stations ok -> {os.path.relpath(OUT, ROOT)}")
    except Exception as exc:
        print(f"live_obs: ERROR {type(exc).__name__}: {exc}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
