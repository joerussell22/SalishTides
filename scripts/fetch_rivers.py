#!/usr/bin/env python3
"""Fetch USGS river gauge readings for the gauges in data/river_gauges.csv
and write site/data/rivers.json.

For each gauge: latest flow (cfs), stage (ft) and water temperature (if the
gauge measures it), an hourly 7-day flow series, and trends worked out only
from USGS's own readings:
  - trend_24h: the flow now against the flow 24 h earlier
  - trend_7d:  the flow now against the flow at the start of the 7-day window
  "Now" and "then" are each the mean of three hours of readings (the three
  hours ending at the latest reading, and the same three hours a day, or the
  window, earlier), so that no single reading can swing it. Rising / falling
  when the change is more than 5 %, otherwise steady.

Tidal reaches can have signed discharge. Keep the observation and its time,
but withhold simple flow trends there. Elsewhere exclude negative flows and
withhold trends when any flow falls below 5% of the seven-day median.

Source: USGS Water Data OGC API v1, continuous observations.
Fail-closed: a gauge with no readings is written with status
"unavailable"; values are never filled in. Standard library only.
"""
import csv
import datetime as dt
import json
import math
import os
import statistics
import sys
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GAUGES = os.path.join(ROOT, "data", "river_gauges.csv")
OUT = os.path.join(ROOT, "site", "data", "rivers.json")
API = "https://api.waterdata.usgs.gov/ogcapi/v1/collections/continuous/items"
# USGS station notes and site type ST-TS, respectively:
# https://waterdata.usgs.gov/nwis/uv?legacy=1&site_no=12113390
# https://waterdata.usgs.gov/monitoring-location/USGS-14144700/
TIDAL = {"12113390", "14144700"}
API_KEY_ENV = "USGS_API_KEY"
API_KEY_HEADER = "X-Api-Key"
UNAVAILABLE_MESSAGE = "Latest USGS readings unavailable in SalishTides"
UA = "SalishTides/0.1 (github.com/joerussell22/SalishTides)"
PARAMS = {"00060": "flow_cfs", "00065": "stage_ft", "00010": "water_temp_c"}
LICENSE = ("USGS data are U.S. Government public domain. Recent readings are provisional and "
           "subject to revision (https://www.usgs.gov/information-policies-and-instructions).")
BATCH = 10
TREND_PCT = 5.0
DAY = dt.timedelta(hours=24)
WINDOW = dt.timedelta(hours=3)
WINDOW_MIN_N = 3  # readings a window needs to have a mean (an hourly gauge gives three)
LOW_SHARE = 0.05


def parse_time(s):
    t = dt.datetime.fromisoformat(s)
    if t.tzinfo is None:
        raise ValueError("USGS observation has no time zone")
    return t.astimezone(dt.timezone.utc)


def zulu(t):
    return t.isoformat().replace("+00:00", "Z")


def normalize_site_id(sid):
    s = str(sid).strip()
    return s[5:] if s.startswith("USGS-") else s


def is_tidal(sid):
    """Return True for confirmed tidal reaches (Duwamish 12113390, Columbia at Vancouver 14144700)."""
    return normalize_site_id(sid) in TIDAL


def build_api_key(api_key=None):
    """Read optional build-time USGS API key from argument or env var (never hardcoded or emitted)."""
    raw = os.environ.get(API_KEY_ENV, "") if api_key is None else api_key
    return str(raw).strip()


def observations(data):
    """Yield one observation at a time. Old saved WaterML snapshots remain readable offline."""
    if "features" in data:
        for feature in data["features"]:
            p = feature.get("properties") or {}
            status = {"Approved": "A", "Provisional": "P"}.get(p.get("approval_status"))
            quals = [v for v in (status, p.get("qualifier")) if v]
            yield (p.get("monitoring_location_id"), p.get("parameter_code"), p.get("time_series_id"),
                   p.get("time"), p.get("value"), quals)
        return
    for i, ts in enumerate(data["value"]["timeSeries"]):
        location = "USGS-" + ts["sourceInfo"]["siteCode"][0]["value"]
        code = ts["variable"]["variableCode"][0]["value"]
        for j, block in enumerate(ts["values"]):
            for v in block["value"]:
                if str(v.get("value")) != str(ts["variable"].get("noDataValue")):
                    yield location, code, (i, j), v.get("dateTime"), v.get("value"), v.get("qualifiers") or []


def fetch(site_ids, now=None, api_key=None):
    """Query one batch with a fixed seven-day window across all OGC pages."""
    now = (now or dt.datetime.now(dt.timezone.utc)).astimezone(dt.timezone.utc)
    start = now - 7 * DAY
    locations = {"USGS-" + normalize_site_id(sid): normalize_site_id(sid) for sid in site_ids}
    # Use USGS's documented CQL2 read query for multiple stations AND parameters.
    # https://api.waterdata.usgs.gov/docs/ogcapi/complex-queries/
    query = json.dumps({"op": "and", "args": [
        {"op": "in", "args": [{"property": "monitoring_location_id"}, list(locations)]},
        {"op": "in", "args": [{"property": "parameter_code"}, list(PARAMS)]}
    ]}).encode("utf-8")
    headers = {"User-Agent": UA, "Accept": "application/geo+json", "Content-Type": "application/query-cql-json"}
    secret = build_api_key(api_key)
    interval = zulu(start.replace(microsecond=0)) + "/" + zulu(now.replace(microsecond=0))
    url = API + "?" + urllib.parse.urlencode({"datetime": interval, "limit": 10000, "f": "json"})
    page = url
    seen, probes = set(), {}
    while page:
        if page in seen or len(seen) >= 32 or page.split("?", 1)[0] != API:
            raise ValueError("Invalid USGS continuous pagination")
        seen.add(page)
        req = urllib.request.Request(page, data=query, headers=headers)
        if secret:
            req.add_unredirected_header(API_KEY_HEADER, secret)
        with urllib.request.urlopen(req, timeout=60) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        for loc, code, probe, stamp, value, quals in observations(data):
            if loc not in locations or code not in PARAMS or not probe or isinstance(value, bool):
                continue
            try:
                when, x = parse_time(stamp), float(value)
            except (TypeError, ValueError, OverflowError):
                continue
            if not start <= when <= now or not math.isfinite(x) or x == -999999:
                continue
            key = (locations[loc], code, probe)
            probes.setdefault(key, {})[when] = (when, x, quals)
        page = next((urllib.parse.urljoin(page, link["href"]) for link in data.get("links", [])
                     if link.get("rel") == "next"), None)
    # Keep probes separate. A repeated page boundary must not overweight a window.
    series = {}
    for (sid, code, _), points in probes.items():
        pts = sorted(points.values())
        old = series.get((sid, code))
        if not old or (len(pts), pts[-1][0]) > (len(old), old[-1][0]):
            series[(sid, code)] = pts
    return series, url


def valid_flow(pts, tidal=False):
    """Retain signed discharge only at confirmed tidal reaches."""
    return [p for p in pts if tidal or p[1] >= 0]


def window_mean(pts, end):
    """The mean discharge over the three hours ending at `end`, or None when there are too few readings in them."""
    w = [p[1] for p in pts if end - WINDOW < p[0] <= end]
    return sum(w) / len(w) if len(w) >= WINDOW_MIN_N else None


def stopped_reading(pts):
    """The lowest reading of the window, with the window's median, when it is under LOW_SHARE of that median: a gauge that
    has reported the river all but stopping. A river can rise several times over in a week (a freshet is short, and leaves
    the median near base flow); it does not fall to a few percent of its usual flow for a couple of hours and return."""
    if len(pts) < 4:
        return None
    median = statistics.median(p[1] for p in pts)
    low = min(pts, key=lambda p: p[1])
    return (low[0], low[1], median) if median > 0 and low[1] < LOW_SHARE * median else None


def trend(now_v, then_v):
    if now_v is None or then_v is None or then_v <= 0:
        return None
    pct = (now_v - then_v) / then_v * 100
    return {"direction": "rising" if pct > TREND_PCT else "falling" if pct < -TREND_PCT else "steady",
            "change_pct": round(pct, 1), "from": round(then_v, 1)}


def hourly(pts):
    out, last_hour = [], None
    for t, v, _ in pts:
        h = t.replace(minute=0, second=0, microsecond=0)
        if h != last_hour:
            out.append([zulu(t), v])
            last_hour = h
    return out


def summarize(sid, series, url):
    sid = normalize_site_id(sid)
    tidal = is_tidal(sid)
    rec = {"readings": {}, "api_url": url, "tidal": tidal}
    flow = valid_flow(series.get((sid, "00060")) or [], tidal)
    for code, field in PARAMS.items():
        pts = flow if code == "00060" else series.get((sid, code))
        if not pts:
            continue
        # The newest valid reading, with its own time: a bad one is never "now".
        t, v, q = pts[-1]
        rec["readings"][field] = {"value": v, "observed_utc": zulu(t), "qualifiers": q}
    if flow:
        last_t = flow[-1][0]
        if tidal:
            rec["trend_note"] = "Tides can reverse flow here. No river trend is calculated."
        elif stopped := stopped_reading(flow):
            rec["trend_note"] = (f"No trend is stated for this gauge: it reported {stopped[1]:g} cfs at {zulu(stopped[0])}, under 5% of "
                                 f"its median of the last 7 days ({stopped[2]:g} cfs).")
        else:
            # The same three hours of the day against each other, a day apart: one reading, however wrong, cannot swing it.
            rec["trend_24h"] = trend(window_mean(flow, last_t), window_mean(flow, last_t - DAY))
            if last_t - flow[0][0] >= dt.timedelta(days=6):
                rec["trend_7d"] = trend(window_mean(flow, last_t), window_mean(flow, flow[0][0] + WINDOW))
        vals = [p[1] for p in flow]
        rec["flow_7d"] = {"min": min(vals), "max": max(vals), "first_utc": zulu(flow[0][0])}
        rec["series_flow_cfs_hourly"] = hourly(flow)
    temp = rec["readings"].get("water_temp_c")
    if temp:
        temp["value_f"] = round(temp["value"] * 9 / 5 + 32, 1)
    rec["status"] = "ok" if rec["readings"] else "unavailable"
    if not rec["readings"]:
        rec["message"] = UNAVAILABLE_MESSAGE
        rec["error"] = UNAVAILABLE_MESSAGE
    return rec


def main():
    now = dt.datetime.now(dt.timezone.utc)
    api_key = build_api_key()
    with open(GAUGES, newline="", encoding="utf-8") as fh:
        gauges = list(csv.DictReader(fh))
    out = {"generated_utc": zulu(now.replace(microsecond=0)), "status": "ok",
           "source_url": API.rsplit("/", 1)[0],
           "license": LICENSE,
           "note": "USGS gauge readings (provisional). A trend is the mean of three hours of readings against the same "
                   "three hours a day (7 days: the start of the window) earlier; rising/falling = more than 5% change.",
           "units": {"flow_cfs": "cubic feet per second", "stage_ft": "feet (gauge height, local datum)",
                     "water_temp_c": "degrees C"},
           "gauges": {}, "waters": {}}
    ids = list(dict.fromkeys(normalize_site_id(g["site_id"]) for g in gauges))
    series, urls, failed = {}, {}, set()
    for i in range(0, len(ids), BATCH):
        chunk = ids[i:i + BATCH]
        try:
            s, url = fetch(chunk, now, api_key=api_key)
            series.update(s)
            for sid in chunk:
                # The batch constraints live in a POST body. Give each gauge its own browsable source.
                urls[sid] = url + "&monitoring_location_id=USGS-" + sid
        except Exception:  # fail closed with fixed public message only (never leak raw exceptions)
            failed.update(chunk)
    for g in gauges:
        sid = normalize_site_id(g["site_id"])
        base = {"name": g["name"], "water_id": g["water_id"], "lat": float(g["lat"]), "lon": float(g["lon"]),
                "page_url": g["source_url"], "tidal": is_tidal(sid)}
        if sid in failed:
            rec = {**base, "status": "unavailable", "message": UNAVAILABLE_MESSAGE,
                   "error": UNAVAILABLE_MESSAGE}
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
        out["message"] = UNAVAILABLE_MESSAGE
        out["error"] = UNAVAILABLE_MESSAGE
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as fh:
        json.dump(out, fh, indent=1)
    print(f"rivers: {ok}/{len(out['gauges'])} gauges ok -> {os.path.relpath(OUT, ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
