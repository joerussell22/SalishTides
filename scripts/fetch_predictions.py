#!/usr/bin/env python3
"""Fetch NOAA CO-OPS predictions and write site/data/predictions.json.

- Slack / max current events (7 days back through 14 days ahead, PAST_DAYS +
  FUTURE_DAYS) for each station in data/current_stations.csv, each slack
  labelled "before flood" or "before ebb" from the event that follows it.
- High/low tides (7 days back through 14 days ahead), in feet MLLW, for each
  station in data/tide_stations.csv (Seattle 9447130 if that file is missing).
- 30-minute series (current speed, tide height) cover only the next 36 h;
  the app draws later days from the event times (and says the shape between
  NOAA times is approximate).

Times are local (Pacific) as NOAA returns them with time_zone=lst_ldt,
and are stored with an explicit -08:00/-07:00 offset worked out by
NOAA's own local-time rule. Fail-closed: a station that can't be read is
written with status "unavailable". Standard library only, keyless.
"""
import csv
import datetime as dt
import json
import os
import sys
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STATIONS = os.path.join(ROOT, "data", "current_stations.csv")
TIDE_STATIONS = os.path.join(ROOT, "data", "tide_stations.csv")
OUT = os.path.join(ROOT, "site", "data", "predictions.json")
API = "https://api.tidesandcurrents.noaa.gov/api/prod/datagetter"
UA = "SalishTides/0.1 (github.com/joerussell22/SalishTides)"
TIDE_STATION = ("9447130", "Seattle")
PAST_DAYS = 7
FUTURE_DAYS = 14
EVENT_DAYS = PAST_DAYS + FUTURE_DAYS + 1  # -7 days back through +14 days ahead (+1d pad for full 24h edge windows)


def get(params):
    q = dict(params, application="SalishTides", format="json", units="english", time_zone="gmt")
    url = API + "?" + urllib.parse.urlencode(q)
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=30) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    if "error" in data:
        raise ValueError(data["error"].get("message", "NOAA error"))
    return data, url.replace("&application=SalishTides", "")


def iso_utc(s):
    return dt.datetime.strptime(s, "%Y-%m-%d %H:%M").replace(tzinfo=dt.timezone.utc).isoformat().replace("+00:00", "Z")


def currents(station_id, begin_events, begin_series):
    data, url = get({"station": station_id, "product": "currents_predictions", "begin_date": begin_events,
                     "range": 24 * EVENT_DAYS, "interval": "MAX_SLACK"})
    cps = data["current_predictions"]["cp"]
    events = []
    for i, cp in enumerate(cps):
        kind = cp["Type"].lower()
        ev = {"time_utc": iso_utc(cp["Time"]), "type": kind, "speed_kt": abs(float(cp["Velocity_Major"]))}
        if kind == "slack":
            nxt = next((c["Type"].lower() for c in cps[i + 1:] if c["Type"].lower() != "slack"), None)
            ev["label"] = {"flood": "before flood", "ebb": "before ebb"}.get(nxt, "slack")
        events.append(ev)
    first = cps[0] if cps else {}
    return {"status": "ok", "flood_dir_deg": first.get("meanFloodDir"), "ebb_dir_deg": first.get("meanEbbDir"),
            "depth_ft": float(first["Depth"]) if first.get("Depth") else None, "events": events,
            "series_kt": current_series(station_id, begin_series), "source_url": url}


def current_series(station_id, begin):
    data, _ = get({"station": station_id, "product": "currents_predictions", "begin_date": begin,
                   "range": 36, "interval": "30"})
    return [[iso_utc(c["Time"]), round(float(c["Velocity_Major"]), 2)] for c in data["current_predictions"]["cp"]]


def tide_series(station_id, begin):
    data, _ = get({"station": station_id, "product": "predictions", "begin_date": begin,
                   "range": 36, "datum": "MLLW", "interval": "30"})
    return [[iso_utc(p["t"]), round(float(p["v"]), 2)] for p in data["predictions"]]


def tides(station_id, begin_events, begin_series):
    data, url = get({"station": station_id, "product": "predictions", "begin_date": begin_events,
                     "range": 24 * EVENT_DAYS, "datum": "MLLW", "interval": "hilo"})
    evs = [{"time_utc": iso_utc(p["t"]), "type": "high" if p["type"] == "H" else "low", "height_ft_mllw": float(p["v"])}
           for p in data["predictions"]]
    return {"status": "ok", "datum": "MLLW", "events": evs, "series_ft": tide_series(station_id, begin_series), "source_url": url}


def main():
    now = dt.datetime.now(dt.timezone.utc)
    begin_events = (now - dt.timedelta(days=PAST_DAYS, hours=6)).strftime("%Y%m%d %H:%M")
    begin_series = (now - dt.timedelta(hours=3)).strftime("%Y%m%d %H:%M")
    out = {"generated_utc": now.isoformat().replace("+00:00", "Z"), "note": "NOAA predictions, not observations",
           "past_days": PAST_DAYS, "future_days": FUTURE_DAYS, "event_days": EVENT_DAYS, "series_hours": 36,
           "currents": {}, "tides": {}}
    with open(STATIONS, newline="", encoding="utf-8") as fh:
        rows = list(csv.DictReader(fh))
    for r in rows:
        sid = r["station_id"].strip()
        try:
            out["currents"][sid] = {"spot": r["spot"], "station_name": r["station_name"], "lat": float(r["lat"]), "lon": float(r["lon"]), **currents(sid, begin_events, begin_series)}
        except Exception as exc:
            out["currents"][sid] = {"spot": r["spot"], "station_name": r["station_name"], "lat": float(r["lat"]), "lon": float(r["lon"]), "status": "unavailable",
                                    "error": f"{type(exc).__name__}: {exc}"[:200]}
    tide_rows = [{"station_id": TIDE_STATION[0], "name": TIDE_STATION[1]}]
    if os.path.exists(TIDE_STATIONS):
        with open(TIDE_STATIONS, newline="", encoding="utf-8") as fh:
            tide_rows = list(csv.DictReader(fh)) or tide_rows
    for t in tide_rows:
        tid, base = t["station_id"].strip(), {"name": t["name"]}
        if t.get("lat") and t.get("lon"):
            base.update(lat=float(t["lat"]), lon=float(t["lon"]))
        try:
            out["tides"][tid] = {**base, **tides(tid, begin_events, begin_series)}
        except Exception as exc:
            out["tides"][tid] = {**base, "status": "unavailable", "error": f"{type(exc).__name__}: {exc}"[:200]}
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as fh:
        json.dump(out, fh, indent=1)
    ok = sum(1 for v in out["currents"].values() if v["status"] == "ok")
    tok = sum(1 for v in out["tides"].values() if v["status"] == "ok")
    print(f"predictions: {ok}/{len(rows)} current stations ok; {tok}/{len(out['tides'])} tide stations ok")
    return 0


if __name__ == "__main__":
    sys.exit(main())
