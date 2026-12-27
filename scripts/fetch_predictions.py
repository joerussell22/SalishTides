#!/usr/bin/env python3
"""Fetch NOAA CO-OPS predictions and write site/data/predictions.json.

- Slack / max current events (next 14 days, EVENT_DAYS) for each station in
  data/current_stations.csv, each slack labelled "before flood" or
  "before ebb" from the event that follows it.
- High/low tides (next 14 days), in feet MLLW, for each station in
  data/tide_stations.csv (Seattle 9447130 only if that file is missing). The
  table's station_type column says which stations NOAA publishes 30-minute
  heights for (R, harmonic; S, subordinate: asked for events only).
- Slack times stand alone unless both adjacent peak speeds are in NOAA Table 4's range.
  Only then do weak_min / win_start_utc / win_end_utc estimate time at or below 0.5 kt
  (scripts/slack_window.py).
- 30-minute series (current speed, tide height) cover only the next 36 h;
  the app draws later days from the event times (and says the shape between
  NOAA times is approximate).

Times are UTC, as NOAA returns them with time_zone=gmt; the page shows them
on the Pacific clock. NOAA takes one station per request and answers HTTP
403 to a client that asks too fast (measured 2026-12-26: about 480 requests in
two minutes from one address; a steady one-at-a-time run was fine), so the
requests go one at a time with a pause between them, and a 403 is waited out,
never hammered. Fail-closed: a station that can't be read, or that NOAA
answers with an empty list, is written with status "unavailable" (the app
then uses the nearest station that has data, under its own name).
Standard library only, keyless.
"""
import csv
import datetime as dt
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import slack_window  # noqa: E402  NOAA Table 4: how long the current stays weak around each slack

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STATIONS = os.path.join(ROOT, "data", "current_stations.csv")
TIDE_STATIONS = os.path.join(ROOT, "data", "tide_stations.csv")
OUT = os.path.join(ROOT, "site", "data", "predictions.json")
API = "https://api.tidesandcurrents.noaa.gov/api/prod/datagetter"
UA = "SalishTides/0.1 (github.com/joerussell22/SalishTides)"
TIDE_STATION = ("9447130", "Seattle")
EVENT_DAYS = 14  # the app's time machine scrubs today ... +13 days
LOOKBACK_H = 3
# Slack / max events can be over 7 h apart. The list must start before "now", or a station with no 30-minute
# series (subordinate, e.g. PCT1496) has nothing that spans the moment and the app shows no slack at all.
EVENT_LOOKBACK_H = 12
EMPTY_RETRY_WAITS_S = (2, 5)
# NOAA throttles a client that asks too fast with HTTP 403. One request at a time, a pause between them, and a 403 is
# waited out before the next try: the tide table alone is about 160 stations, two requests each, every 20 minutes.
REQUEST_GAP_S = 0.25
THROTTLE_WAITS_S = (30, 60)


def get(params):
    q = dict(params, application="SalishTides", format="json", units="english", time_zone="gmt")
    url = API + "?" + urllib.parse.urlencode(q)
    for wait in THROTTLE_WAITS_S + (None,):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=30) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            break
        except urllib.error.HTTPError as exc:
            if exc.code not in (403, 429) or wait is None:
                raise
            print(f"predictions: NOAA answered {exc.code}; waiting {wait} s", file=sys.stderr)
            time.sleep(wait)
        finally:
            time.sleep(REQUEST_GAP_S)
    if "error" in data:
        raise ValueError(data["error"].get("message", "NOAA error"))
    return data, url.replace("&application=SalishTides", "")


def get_rows(params):
    """The prediction rows and their URL. NOAA now and then answers 200 with an empty list for a station that has
    predictions (PUG1509, 2026-12-25 01:11Z), so ask again, then raise: an empty list is never "ok"."""
    for wait in EMPTY_RETRY_WAITS_S + (None,):
        data, url = get(params)
        rows = data["current_predictions"]["cp"] if params["product"] == "currents_predictions" else data["predictions"]
        if rows:
            return rows, url
        if wait is not None:
            time.sleep(wait)
    raise ValueError(f"NOAA returned no rows in {len(EMPTY_RETRY_WAITS_S) + 1} tries")


def iso_utc(s):
    return dt.datetime.strptime(s, "%Y-%m-%d %H:%M").replace(tzinfo=dt.timezone.utc).isoformat().replace("+00:00", "Z")


def currents(station_id, begin, event_begin, station_name=""):
    cps, url = get_rows({"station": station_id, "product": "currents_predictions", "begin_date": event_begin,
                         "range": 24 * EVENT_DAYS + EVENT_LOOKBACK_H - LOOKBACK_H, "interval": "MAX_SLACK"})
    events = []
    for i, cp in enumerate(cps):
        kind = cp["Type"].lower()
        ev = {"time_utc": iso_utc(cp["Time"]), "type": kind, "speed_kt": abs(float(cp["Velocity_Major"]))}
        if kind == "slack":
            nxt = next((c["Type"].lower() for c in cps[i + 1:] if c["Type"].lower() != "slack"), None)
            ev["label"] = {"flood": "before flood", "ebb": "before ebb"}.get(nxt, "slack")
        events.append(ev)
    slack_window.annotate(events, station_name)
    first = cps[0]
    return {"status": "ok", "flood_dir_deg": first.get("meanFloodDir"), "ebb_dir_deg": first.get("meanEbbDir"),
            "depth_ft": float(first["Depth"]) if first.get("Depth") else None, "events": events,
            "series_kt": current_series(station_id, begin), "source_url": url}


def current_series(station_id, begin):
    cps, _ = get_rows({"station": station_id, "product": "currents_predictions", "begin_date": begin,
                       "range": 36, "interval": "30"})
    return [[iso_utc(c["Time"]), round(float(c["Velocity_Major"]), 2)] for c in cps]


# NOAA's answer to a 30-minute request at a subordinate tide station: it publishes that station's high and low
# times only (its curve is worked out from a reference station's), so there is no series to read.
NO_TIDE_SERIES = "No Predictions data was found"


def tide_series(station_id, begin, station_type):
    """NOAA's 30-minute heights for a harmonic station ("R"); [] for a subordinate one ("S", most of the local stations:
    Edmonds, Kingston, Union, Olympia), which NOAA answers with events only. A station of unknown type is asked anyway."""
    if station_type == "S":
        return []
    try:
        rows, _ = get_rows({"station": station_id, "product": "predictions", "begin_date": begin,
                            "range": 36, "datum": "MLLW", "interval": "30"})
    except ValueError as exc:
        if NO_TIDE_SERIES in str(exc):
            return []
        raise
    return [[iso_utc(p["t"]), round(float(p["v"]), 2)] for p in rows]


def tides(station_id, begin, station_type=""):
    rows, url = get_rows({"station": station_id, "product": "predictions", "begin_date": begin,
                          "range": 24 * EVENT_DAYS, "datum": "MLLW", "interval": "hilo"})
    evs = [{"time_utc": iso_utc(p["t"]), "type": "high" if p["type"] == "H" else "low", "height_ft_mllw": float(p["v"])}
           for p in rows]
    return {"status": "ok", "datum": "MLLW", "events": evs, "series_ft": tide_series(station_id, begin, station_type), "source_url": url}


def current_station(r, begin, event_begin):
    """One row of data/current_stations.csv as its block of predictions.json; fail closed, say why."""
    sid = r["station_id"].strip()
    base = {"spot": r["spot"], "station_name": r["station_name"], "lat": float(r["lat"]), "lon": float(r["lon"])}
    try:
        return sid, {**base, **currents(sid, begin, event_begin, r["station_name"])}
    except Exception as exc:
        return sid, {**base, "status": "unavailable", "error": f"{type(exc).__name__}: {exc}"[:200]}


def tide_station(t, begin):
    """One row of data/tide_stations.csv as its block of predictions.json; fail closed, say why."""
    tid = t["station_id"].strip()
    base = {"name": t["name"]}
    if t.get("lat") and t.get("lon"):
        base.update(lat=float(t["lat"]), lon=float(t["lon"]))
    try:
        return tid, {**base, **tides(tid, begin, (t.get("station_type") or "").strip().upper())}
    except Exception as exc:
        return tid, {**base, "status": "unavailable", "error": f"{type(exc).__name__}: {exc}"[:200]}


def main():
    now = dt.datetime.now(dt.timezone.utc)
    begin, event_begin = ((now - dt.timedelta(hours=h)).strftime("%Y%m%d %H:%M") for h in (LOOKBACK_H, EVENT_LOOKBACK_H))
    out = {"generated_utc": now.isoformat().replace("+00:00", "Z"), "note": "NOAA predictions, not observations",
           "event_days": EVENT_DAYS, "series_hours": 36, "slack_window": slack_window.feed_rule(),
           "currents": {}, "tides": {}}
    with open(STATIONS, newline="", encoding="utf-8") as fh:
        rows = list(csv.DictReader(fh))
    tide_rows = [{"station_id": TIDE_STATION[0], "name": TIDE_STATION[1], "station_type": "R"}]
    if os.path.exists(TIDE_STATIONS):
        with open(TIDE_STATIONS, newline="", encoding="utf-8") as fh:
            tide_rows = list(csv.DictReader(fh)) or tide_rows
    out["currents"] = dict(current_station(r, begin, event_begin) for r in rows)
    out["tides"] = dict(tide_station(t, begin) for t in tide_rows)
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as fh:
        # No indentation: the tide table grew from 5 stations to about 160, and the page reads this file after first paint.
        fh.write(json.dumps(out, separators=(",", ":")) + "\n")
    ok = sum(1 for v in out["currents"].values() if v["status"] == "ok")
    tok = sum(1 for v in out["tides"].values() if v["status"] == "ok")
    print(f"predictions: {ok}/{len(rows)} current stations ok; {tok}/{len(out['tides'])} tide stations ok "
          f"({sum(1 for v in out['tides'].values() if v.get('series_ft'))} with NOAA 30-minute heights)")
    for sid, v in [*out["currents"].items(), *out["tides"].items()]:
        if v["status"] != "ok":
            print(f"predictions: {sid} unavailable: {v['error']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
