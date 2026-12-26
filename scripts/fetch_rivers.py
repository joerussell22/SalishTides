#!/usr/bin/env python3
"""Fetch USGS river gauge readings for the gauges in data/river_gauges.csv
and write site/data/rivers.json.

For each gauge: latest flow (cfs), stage (ft) and water temperature (if the
gauge measures it), an hourly 7-day flow series, and trends worked out only
from USGS's own readings:
  - trend_24h: latest flow vs. the reading nearest 24 h earlier
  - trend_7d:  latest flow vs. the first reading of the 7-day window
  rising / falling when the change is more than 5 %, otherwise steady.

Source: USGS Water Services instantaneous values (keyless, provisional
data). Fail-closed: a gauge with no readings is written with status
"unavailable"; values are never filled in. Standard library only.
"""
import csv
import datetime as dt
import json
import os
import sys
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GAUGES = os.path.join(ROOT, "data", "river_gauges.csv")
OUT = os.path.join(ROOT, "site", "data", "rivers.json")
API = "https://waterservices.usgs.gov/nwis/iv/"
UA = "SalishTides/0.1 (github.com/joerussell22/SalishTides)"
PARAMS = {"00060": "flow_cfs", "00065": "stage_ft", "00010": "water_temp_c"}
LICENSE = ("USGS data are U.S. Government public domain. Recent readings are provisional and "
           "subject to revision (https://www.usgs.gov/information-policies-and-instructions).")
BATCH = 10
TREND_PCT = 5.0


def parse_time(s):
    return dt.datetime.fromisoformat(s).astimezone(dt.timezone.utc)


def zulu(t):
    return t.isoformat().replace("+00:00", "Z")


def fetch(site_ids, now=None):
    """USGS's readings for the gauges, newest last. A reading dated after the clock that read it is not a reading."""
    now = now or dt.datetime.now(dt.timezone.utc)
    q = {"format": "json", "sites": ",".join(site_ids), "parameterCd": ",".join(PARAMS),
         "period": "P7D", "siteStatus": "all"}
    url = API + "?" + urllib.parse.urlencode(q)
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=60) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    series = {}
    for ts in data["value"]["timeSeries"]:
        sid = ts["sourceInfo"]["siteCode"][0]["value"]
        code = ts["variable"]["variableCode"][0]["value"]
        nodata = ts["variable"].get("noDataValue")
        # A gauge can carry several series per parameter (e.g. two temp probes); use the longest.
        best = []
        for block in ts["values"]:
            pts = []
            for v in block["value"]:
                try:
                    x = float(v["value"])
                    when = parse_time(v["dateTime"])
                except (TypeError, ValueError):
                    continue
                if nodata is not None and x == nodata:
                    continue
                if when > now:
                    continue
                pts.append((when, x, v.get("qualifiers") or []))
            if len(pts) > len(best):
                best = pts
        if code in PARAMS and len(best) > len(series.get((sid, code), [])):
            series[(sid, code)] = best
    return series, url


def trend(now_v, then_v):
    if now_v is None or then_v is None or then_v == 0:
        return None
    pct = (now_v - then_v) / then_v * 100
    return {"direction": "rising" if pct > TREND_PCT else "falling" if pct < -TREND_PCT else "steady",
            "change_pct": round(pct, 1), "from": then_v}


def nearest(pts, target):
    return min(pts, key=lambda p: abs((p[0] - target).total_seconds())) if pts else None


def hourly(pts):
    out, last_hour = [], None
    for t, v, _ in pts:
        h = t.replace(minute=0, second=0, microsecond=0)
        if h != last_hour:
            out.append([zulu(t), v])
            last_hour = h
    return out


def summarize(sid, series, url):
    rec = {"readings": {}, "api_url": url}
    for code, field in PARAMS.items():
        pts = series.get((sid, code))
        if not pts:
            continue
        t, v, q = pts[-1]
        rec["readings"][field] = {"value": v, "observed_utc": zulu(t), "qualifiers": q}
    flow = series.get((sid, "00060")) or []
    if flow:
        last_t, last_v, _ = flow[-1]
        day = nearest(flow, last_t - dt.timedelta(hours=24))
        # Only call a 24 h trend if a reading exists within 2 h of 24 h ago.
        if day and abs((day[0] - (last_t - dt.timedelta(hours=24))).total_seconds()) <= 7200:
            rec["trend_24h"] = trend(last_v, day[1])
        if (last_t - flow[0][0]) >= dt.timedelta(days=6):
            rec["trend_7d"] = trend(last_v, flow[0][1])
        vals = [p[1] for p in flow]
        rec["flow_7d"] = {"min": min(vals), "max": max(vals), "first_utc": zulu(flow[0][0])}
        rec["series_flow_cfs_hourly"] = hourly(flow)
    temp = rec["readings"].get("water_temp_c")
    if temp:
        temp["value_f"] = round(temp["value"] * 9 / 5 + 32, 1)
    rec["status"] = "ok" if rec["readings"] else "unavailable"
    if not rec["readings"]:
        rec["error"] = "USGS returned no readings for this gauge in the last 7 days"
    return rec


def main():
    now = dt.datetime.now(dt.timezone.utc)
    with open(GAUGES, newline="", encoding="utf-8") as fh:
        gauges = list(csv.DictReader(fh))
    out = {"generated_utc": zulu(now.replace(microsecond=0)), "status": "ok",
           "source_url": "https://waterservices.usgs.gov/docs/instantaneous-values/",
           "license": LICENSE,
           "note": "USGS gauge readings (provisional). Trends compare USGS readings only; rising/falling = more than 5% change.",
           "units": {"flow_cfs": "cubic feet per second", "stage_ft": "feet (gauge height, local datum)",
                     "water_temp_c": "degrees C"},
           "gauges": {}, "waters": {}}
    ids = list(dict.fromkeys(g["site_id"].strip() for g in gauges))
    series, urls, errors = {}, {}, {}
    for i in range(0, len(ids), BATCH):
        chunk = ids[i:i + BATCH]
        try:
            s, url = fetch(chunk)
            series.update(s)
            for sid in chunk:
                urls[sid] = url
        except Exception as exc:  # fail closed, say why
            for sid in chunk:
                errors[sid] = f"{type(exc).__name__}: {exc}"[:200]
    for g in gauges:
        sid = g["site_id"].strip()
        base = {"name": g["name"], "water_id": g["water_id"], "lat": float(g["lat"]), "lon": float(g["lon"]),
                "page_url": g["source_url"]}
        if sid in errors:
            rec = {**base, "status": "unavailable", "error": errors[sid]}
        else:
            rec = {**base, **summarize(sid, series, urls[sid])}
        out["gauges"][sid] = rec
        w = out["waters"].setdefault(g["water_id"], {"gauges": [], "primary": None})
        w["gauges"].append(sid)
        if g.get("primary", "").strip().lower() == "yes":
            w["primary"] = sid
    ok = sum(1 for v in out["gauges"].values() if v["status"] == "ok")
    if ok == 0:
        out["status"] = "unavailable"
        out["error"] = "no gauge could be read" + (f" ({next(iter(errors.values()))})" if errors else "")
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as fh:
        json.dump(out, fh, indent=1)
    print(f"rivers: {ok}/{len(out['gauges'])} gauges ok -> {os.path.relpath(OUT, ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
