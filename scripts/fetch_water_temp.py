#!/usr/bin/env python3
"""Fetch sea water temperature for the stations in data/water_temp_stations.csv
and write site/data/water_temp.json.

Two keyless NOAA sources:
  - ndbc:  NDBC realtime2 standard met feed, column WTMP (deg C)
           https://www.ndbc.noaa.gov/data/realtime2/<ID>.txt
  - coops: NOAA CO-OPS water_temperature product at tide stations (hourly)

For each station: latest reading (C and F), the reading nearest 24 h
earlier, 7-day min/max and an hourly 7-day series. A station whose feed
carries no water temperature (several UW Puget Sound buoys publish only
wind/air) is written with status "unavailable" and the reason — values are
never filled in. Standard library only.
"""
import csv
import datetime as dt
import json
import os
import sys
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STATIONS = os.path.join(ROOT, "data", "water_temp_stations.csv")
OUT = os.path.join(ROOT, "site", "data", "water_temp.json")
UA = "SalishTides/0.1 (github.com/joerussell22/SalishTides)"
COOPS = "https://api.tidesandcurrents.noaa.gov/api/prod/datagetter"
LICENSE = ("NOAA NDBC and NOAA CO-OPS data are U.S. Government public domain. Real-time readings "
           "are not fully quality-controlled. NDBC partner buoys (e.g. UW, CDIP, OOI) are run by those partners.")
DAYS = 7


def zulu(t):
    return t.isoformat().replace("+00:00", "Z")


def get_text(url, timeout=30):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read().decode("utf-8", "replace")


def read_ndbc(sid, now):
    url = f"https://www.ndbc.noaa.gov/data/realtime2/{sid.upper()}.txt"
    lines = get_text(url).splitlines()
    header = lines[0].lstrip("#").split()
    if "WTMP" not in header:
        raise ValueError("feed has no WTMP column")
    pts = []
    for line in lines[2:]:
        vals = line.split()
        if len(vals) != len(header):
            continue
        row = dict(zip(header, vals))
        if row["WTMP"] == "MM":
            continue
        t = dt.datetime(int(row["YY"]), int(row["MM"]), int(row["DD"]), int(row["hh"]), int(row["mm"]),
                        tzinfo=dt.timezone.utc)
        if now - t > dt.timedelta(days=DAYS):
            break  # newest first
        if t > now:
            continue  # a reading dated after the clock that read it is not a reading
        pts.append((t, float(row["WTMP"])))
    pts.reverse()
    return pts, url


def read_coops(sid, now):
    q = {"station": sid, "product": "water_temperature", "range": 24 * DAYS,
         "end_date": now.strftime("%Y%m%d %H:%M"), "interval": "h", "format": "json",
         "units": "metric", "time_zone": "gmt", "application": "SalishTides"}
    url = COOPS + "?" + urllib.parse.urlencode(q)
    data = json.loads(get_text(url))
    if "error" in data:
        raise ValueError(data["error"].get("message", "NOAA error"))
    pts = []
    for p in data.get("data", []):
        if p.get("v") in (None, ""):
            continue
        t = dt.datetime.strptime(p["t"], "%Y-%m-%d %H:%M").replace(tzinfo=dt.timezone.utc)
        if t > now:
            continue  # a reading dated after the clock that read it is not a reading
        pts.append((t, float(p["v"])))
    return pts, url.replace("&application=SalishTides", "")


def c_to_f(c):
    return round(c * 9 / 5 + 32, 1)


def summarize(pts, now):
    if not pts:
        raise ValueError(f"no water temperature readings in the last {DAYS} days")
    t, v = pts[-1]
    rec = {"status": "ok", "observed_utc": zulu(t), "water_temp_c": v, "water_temp_f": c_to_f(v),
           "age_hours": round((now - t).total_seconds() / 3600, 1)}
    target = t - dt.timedelta(hours=24)
    near = min(pts, key=lambda p: abs((p[0] - target).total_seconds()))
    if abs((near[0] - target).total_seconds()) <= 7200:
        rec["change_24h_c"] = round(v - near[1], 2)
    vals = [p[1] for p in pts]
    rec["range_7d_c"] = {"min": min(vals), "max": max(vals)}
    series, last_hour = [], None
    for pt, pv in pts:
        h = pt.replace(minute=0, second=0, microsecond=0)
        if h != last_hour:
            series.append([zulu(pt), pv])
            last_hour = h
    rec["series_c_hourly"] = series
    return rec


def main():
    now = dt.datetime.now(dt.timezone.utc).replace(microsecond=0)
    with open(STATIONS, newline="", encoding="utf-8") as fh:
        rows = list(csv.DictReader(fh))
    out = {"generated_utc": zulu(now), "status": "ok",
           "source_url": "https://www.ndbc.noaa.gov/ and https://tidesandcurrents.noaa.gov/",
           "license": LICENSE,
           "note": "Measured by each station's own sensor (buoy near-surface or tide-gauge sensor); open water nearby can differ.",
           "stations": {}}
    for r in rows:
        sid, src = r["station_id"].strip(), r["source"].strip()
        base = {"name": r["name"], "source": src, "lat": float(r["lat"]), "lon": float(r["lon"]),
                "page_url": r["source_url"]}
        try:
            pts, url = (read_coops if src == "coops" else read_ndbc)(sid, now)
            out["stations"][sid] = {**base, "api_url": url, **summarize(pts, now)}
        except Exception as exc:  # fail closed, say why
            out["stations"][sid] = {**base, "status": "unavailable", "error": f"{type(exc).__name__}: {exc}"[:200]}
    ok = sum(1 for v in out["stations"].values() if v["status"] == "ok")
    if ok == 0:
        out["status"] = "unavailable"
        out["error"] = "no station could be read"
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as fh:
        json.dump(out, fh, indent=1)
    print(f"water_temp: {ok}/{len(rows)} stations ok -> {os.path.relpath(OUT, ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
