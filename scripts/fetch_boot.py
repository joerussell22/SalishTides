#!/usr/bin/env python3
"""Write site/data/boot.json: first-paint "Right now" facts only.

Contains the home water's next high and next low, the next slack (station +
time), the moon phase as an astronomical fact, and active NWS alerts for
marine zones PZZ130-PZZ135. Target size is a few KB (hard cap 15 KB).

The tide is picked by the map's own rule (app.js showTide), not named here:
the tide station nearest the current station nearest the map's opening
centre, i.e. the tide the live map then shows under the same name. It was
Seattle's by constant while the map opened on Port Jefferson's water, a tide
10 nm away (2026-12-26, NOAA predictions for the 14 days loaded: Seattle's
highs ran a median 0.56 ft above Port Jefferson's).

`pulse` holds what Home's live bar needs for "right now" (master design 4.2):
a few hours of a tide curve and of the home water's current curve, the home
water's coming slacks, and the nearest live wind reading. The tide curve is
the nearest station to the home water that publishes one (NOAA gives 30-minute
heights for a harmonic station only). The page
reads the curves at its own clock and fails closed once they run out.

Reads site/data/predictions.json when the 20-minute collector has just
written it; otherwise fetches the same NOAA CO-OPS products. Fail-closed:
a missing source is written with status "unavailable", never guessed.
Standard library only, keyless.
"""
import csv
import datetime as dt
import json
import math
import os
import sys
import urllib.parse
import urllib.request
from zoneinfo import ZoneInfo

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import slack_window  # noqa: E402  NOAA Table 4: the weak-current window around each slack

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PRED = os.path.join(ROOT, "site", "data", "predictions.json")
OBS = os.path.join(ROOT, "site", "data", "live_obs.json")
STATIONS = os.path.join(ROOT, "data", "current_stations.csv")
TIDE_STATIONS = os.path.join(ROOT, "data", "tide_stations.csv")
OUT = os.path.join(ROOT, "site", "data", "boot.json")
NOAA = "https://api.tidesandcurrents.noaa.gov/api/prod/datagetter"
NWS = "https://api.weather.gov"
UA = "SalishTides/0.1 (github.com/joerussell22/SalishTides)"
PT = ZoneInfo("America/Los_Angeles")
# The live map opens on this centre (app.js `center`); the nearest current station is Home's water too.
HOME_CENTRE = (47.78, -122.48)
# Without predictions.json, the tide stations nearest the home water are asked in turn until one answers.
NOAA_TRIES = 3
# Hours of curve written before and after generation. The page fails closed at 2 h; the extra half hour keeps an end to interpolate to.
CURVE_BEFORE, CURVE_AFTER = 6, 2.5
ZONES = ("PZZ130", "PZZ131", "PZZ132", "PZZ133", "PZZ134", "PZZ135")
MAX_BYTES = 15 * 1024
SYNODIC = 29.530588853
MOON_REF = dt.datetime(2000, 1, 6, 18, 14, tzinfo=dt.timezone.utc)
MOON_NAMES = (
    "New moon", "Waxing crescent", "First quarter", "Waxing gibbous",
    "Full moon", "Waning gibbous", "Last quarter", "Waning crescent",
)


def get_json(url, headers=None, timeout=30):
    req = urllib.request.Request(url, headers=headers or {"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def noaa(params):
    q = dict(params, application="SalishTides", format="json", units="english", time_zone="gmt")
    url = NOAA + "?" + urllib.parse.urlencode(q)
    data = get_json(url)
    if "error" in data:
        raise ValueError(data["error"].get("message", "NOAA error"))
    return data, url.replace("&application=SalishTides", "")


def iso_utc(s):
    return dt.datetime.strptime(s, "%Y-%m-%d %H:%M").replace(tzinfo=dt.timezone.utc).isoformat().replace("+00:00", "Z")


def parse_utc(s):
    if not s:
        return None
    t = str(s).replace("Z", "+00:00")
    try:
        d = dt.datetime.fromisoformat(t)
    except ValueError:
        return None
    if d.tzinfo is None:
        d = d.replace(tzinfo=dt.timezone.utc)
    return d.astimezone(dt.timezone.utc)


def pt_human(when):
    local = when.astimezone(PT)
    hour = local.strftime("%I").lstrip("0") or "12"
    return local.strftime("%a %b %-d, ") + hour + local.strftime(":%M %p PT")


def moon_fact(when):
    age = ((when - MOON_REF).total_seconds() / 86400.0) % SYNODIC
    name = MOON_NAMES[int((age / SYNODIC) * 8 + 0.5) % 8]
    illum = (1.0 - math.cos(2.0 * math.pi * age / SYNODIC)) / 2.0 * 100.0
    return {
        "status": "ok",
        "phase": name,
        "illumination_pct": round(illum, 1),
        "age_days": round(age, 2),
        "note": "Astronomical moon phase from the mean synodic month. Not a fishing forecast.",
    }


def next_tide(events, kind, now):
    for ev in events or []:
        t = parse_utc(ev.get("time_utc"))
        if ev.get("type") == kind and t and t > now:
            return {
                "type": kind,
                "time_utc": ev["time_utc"],
                "height_ft_mllw": ev.get("height_ft_mllw"),
            }
    return None


def upcoming_tides(events, now, limit=4):
    out = []
    for ev in events or []:
        t = parse_utc(ev.get("time_utc"))
        if ev.get("type") in ("high", "low") and t and t > now:
            out.append({
                "type": ev["type"],
                "time_utc": ev["time_utc"],
                "height_ft_mllw": ev.get("height_ft_mllw"),
            })
        if len(out) >= limit:
            break
    return out


def nm_sq(lat, lon, lat0, lon0):
    """Squared nautical miles between two points, as the map measures (app.js nearestCurrent, nearestTide)."""
    dy = lat - lat0
    dx = (lon - lon0) * math.cos(math.radians(lat0))
    return dx * dx + dy * dy


def read_table(path):
    with open(path, newline="", encoding="utf-8") as fh:
        return list(csv.DictReader(fh))


def home_anchor(currents):
    """Where the home water's tide is read from: the current station nearest the map's opening centre, or the centre
    itself when none is ok. app.js showTide does the same with the live map's centre."""
    near = nearest(currents, *HOME_CENTRE)
    return (near[1]["lat"], near[1]["lon"]) if near else HOME_CENTRE


def tide_stations(tides, lat, lon):
    """(id, block) of every readable tide station, nearest first (app.js nearestTide)."""
    ok = [(sid, st) for sid, st in (tides or {}).items()
          if st and st.get("status") == "ok" and st.get("events") and st.get("lat") is not None and st.get("lon") is not None]
    return sorted(ok, key=lambda row: nm_sq(row[1]["lat"], row[1]["lon"], lat, lon))


def tide_fact(sid, name, events, now, url):
    """Next high, next low and what is coming, from NOAA's high/low events. Raises when there is no coming extreme."""
    high = next_tide(events, "high", now)
    low = next_tide(events, "low", now)
    if not high or not low:
        raise ValueError(f"no upcoming high/low in station {sid}'s predictions")
    return {"status": "ok", "station_id": sid, "name": name, "datum": "MLLW",
            "next_high": high, "next_low": low, "upcoming": upcoming_tides(events, now), "source_url": url}


def tide_from_pred(pred, now):
    currents = (pred or {}).get("currents") or {}
    near = tide_stations((pred or {}).get("tides") or {}, *home_anchor(currents))
    if not near:
        raise ValueError("no readable tide station in predictions.json")
    sid, tide = near[0]
    return tide_fact(sid, tide.get("name") or sid, tide["events"], now,
                     tide.get("source_url") or "https://tidesandcurrents.noaa.gov/noaatidepredictions.html?id=" + sid)


def tide_from_noaa(now):
    """tide_from_pred without predictions.json: the tide stations nearest the home water (the tables' positions) are
    asked in turn, nearest first, until one answers, which is the nearest that is ok."""
    try:
        currents = read_table(STATIONS)
    except OSError:
        currents = []
    if currents:
        r = min(currents, key=lambda r: nm_sq(float(r["lat"]), float(r["lon"]), *HOME_CENTRE))
        anchor = (float(r["lat"]), float(r["lon"]))
    else:
        anchor = HOME_CENTRE
    try:
        stations = read_table(TIDE_STATIONS)
    except OSError:
        stations = []
    tried = []
    for r in sorted(stations, key=lambda r: nm_sq(float(r["lat"]), float(r["lon"]), *anchor))[:NOAA_TRIES]:
        sid, name = r["station_id"].strip(), r["name"]
        begin = (now - dt.timedelta(hours=3)).strftime("%Y%m%d %H:%M")
        try:
            data, url = noaa({"station": sid, "product": "predictions", "begin_date": begin, "range": 48, "datum": "MLLW", "interval": "hilo"})
            events = [{"time_utc": iso_utc(p["t"]), "type": "high" if p["type"] == "H" else "low", "height_ft_mllw": float(p["v"])}
                      for p in data["predictions"]]
            return tide_fact(sid, name, events, now, url)
        except Exception as exc:
            tried.append(f"{sid}: {type(exc).__name__}: {exc}"[:120])
    raise ValueError("; ".join(tried) or f"{TIDE_STATIONS} has no station")


def window_of(ev):
    """The slack's weak-current window as predictions.json carries it (scripts/slack_window.py); {} when it has none."""
    return {k: ev[k] for k in ("weak_min", "win_start_utc", "win_end_utc") if ev.get(k) is not None}


def upcoming_slacks(currents, now, limit=3):
    found = []
    for sid, st in (currents or {}).items():
        if not st or st.get("status") != "ok":
            continue
        for ev in st.get("events") or []:
            if ev.get("type") != "slack":
                continue
            t = parse_utc(ev.get("time_utc"))
            if not t or t <= now:
                continue
            found.append((t, {
                "station_id": sid,
                "station_name": st.get("station_name") or sid,
                "spot": st.get("spot") or st.get("station_name") or sid,
                "time_utc": ev["time_utc"],
                "label": ev.get("label") or "slack",
                **window_of(ev),
                "source_url": st.get("source_url") or ("https://tidesandcurrents.noaa.gov/noaacurrents/predictions?id=" + sid),
            }))
            break
    found.sort(key=lambda row: row[0])
    return [row[1] for row in found[:limit]]


def next_slack_from_currents(currents, now):
    upcoming = upcoming_slacks(currents, now)
    if not upcoming:
        raise ValueError("no upcoming slack in current predictions")
    first = upcoming[0]
    return {
        "status": "ok",
        "station_id": first["station_id"],
        "station_name": first["station_name"],
        "spot": first["spot"],
        "time_utc": first["time_utc"],
        "label": first["label"],
        **{k: first[k] for k in ("weak_min", "win_start_utc", "win_end_utc") if k in first},
        "upcoming": upcoming,
        "source_url": first["source_url"],
    }


def slack_from_noaa(now):
    begin = (now - dt.timedelta(hours=3)).strftime("%Y%m%d %H:%M")
    currents = {}
    for r in read_table(STATIONS):
        sid = r["station_id"].strip()
        try:
            data, url = noaa({
                "station": sid, "product": "currents_predictions", "begin_date": begin,
                "range": 48, "interval": "MAX_SLACK",
            })
            cps = data["current_predictions"]["cp"]
            events = []
            for i, cp in enumerate(cps):
                kind = cp["Type"].lower()
                ev = {"time_utc": iso_utc(cp["Time"]), "type": kind, "speed_kt": abs(float(cp["Velocity_Major"]))}
                if kind == "slack":
                    nxt = next((c["Type"].lower() for c in cps[i + 1:] if c["Type"].lower() != "slack"), None)
                    ev["label"] = {"flood": "before flood", "ebb": "before ebb"}.get(nxt, "slack")
                events.append(ev)
            slack_window.annotate(events, r["station_name"])
            currents[sid] = {"status": "ok", "spot": r["spot"], "station_name": r["station_name"],
                             "events": events, "source_url": url}
        except Exception as exc:
            currents[sid] = {"status": "unavailable", "error": f"{type(exc).__name__}: {exc}"[:200]}
    return next_slack_from_currents(currents, now)


def nws_alerts(now):
    headers = {"User-Agent": UA, "Accept": "application/geo+json"}
    seen, alerts, urls = {}, [], []
    errors = []
    for zone in ZONES:
        url = NWS + "/alerts/active?zone=" + zone
        urls.append(url)
        try:
            data = get_json(url, headers=headers, timeout=20)
        except Exception as exc:
            errors.append(f"{zone}: {type(exc).__name__}: {exc}"[:160])
            continue
        for feat in data.get("features") or []:
            p = feat.get("properties") or {}
            aid = p.get("id")
            if not aid or aid in seen or p.get("status") != "Actual":
                continue
            ends = p.get("ends")
            end_t = parse_utc(ends) if ends else None
            if end_t and end_t < now:
                continue
            seen[aid] = 1
            alerts.append({
                "id": aid,
                "event": p.get("event") or "Alert",
                "ends": ends,
                "zone": zone,
                "severity": p.get("severity"),
                "headline": p.get("headline"),
            })
    if errors and not alerts and len(errors) == len(ZONES):
        return {"status": "unavailable", "zones": list(ZONES), "alerts": [],
                "error": "; ".join(errors)[:300], "source_url": urls[0]}
    alerts.sort(key=lambda a: a.get("ends") or "")
    out = {"status": "ok", "zones": list(ZONES), "alerts": alerts, "source_url": NWS + "/alerts/active?zone=" + ",".join(ZONES)}
    if errors:
        out["partial_errors"] = errors
    return out


def load_json(path):
    if not os.path.exists(path):
        return None
    try:
        with open(path, encoding="utf-8") as fh:
            return json.load(fh)
    except Exception:
        return None


def nearest(rows, lat, lon):
    """(id, row) of the ok station nearest a point, by the map's own rule (app.js nearestCurrent)."""
    best = None
    for sid, st in rows.items():
        if not st or st.get("status") != "ok" or st.get("lat") is None:
            continue
        d = nm_sq(st["lat"], st["lon"], lat, lon)
        if best is None or d < best[0]:
            best = (d, sid, st)
    return None if best is None else best[1:]


def curve(series, now, before, after):
    """[time_utc, value] rows from now-before to now+after."""
    t0, t1 = now - dt.timedelta(hours=before), now + dt.timedelta(hours=after)
    out = []
    for p in series or []:
        t = parse_utc(p[0])
        if t and t0 <= t <= t1:
            out.append([p[0], round(float(p[1]), 2)])
    return out


def pulse_facts(pred, obs, now):
    out = {"tide": {"status": "unavailable"}, "current": {"status": "unavailable"}, "wind": {"status": "unavailable"}}
    near = nearest((pred or {}).get("currents") or {}, *HOME_CENTRE)
    anchor = near[1] if near else {"lat": HOME_CENTRE[0], "lon": HOME_CENTRE[1]}
    # The bar's tide is the nearest station to the home water whose NOAA 30-minute heights cover the bar's window:
    # the curve is what it reads (the sparkline, the slope), and a subordinate station has none. The station's name
    # goes with it (issue #136: never a silent mismatch).
    for sid, tide in tide_stations((pred or {}).get("tides") or {}, anchor["lat"], anchor["lon"]):
        series = curve(tide.get("series_ft"), now, CURVE_BEFORE, CURVE_AFTER)
        if len(series) > 2:
            out["tide"] = {"status": "ok", "station_id": sid, "name": tide.get("name") or sid, "series": series}
            break
    if near:
        sid, st = near
        series = curve(st.get("series_kt"), now, 1, CURVE_AFTER)
        if len(series) > 2:
            lo, hi = now - dt.timedelta(hours=2), now + dt.timedelta(hours=24)
            slacks = [{"time_utc": ev["time_utc"], "label": ev.get("label") or "slack", **window_of(ev)} for ev in st.get("events") or []
                      if ev.get("type") == "slack" and ev.get("time_utc") and lo <= (parse_utc(ev["time_utc"]) or lo) <= hi]
            # The station's position goes along: Home's chart peek draws its current arrow there, where it was measured.
            out["current"] = {"status": "ok", "station_id": sid, "spot": st.get("spot") or sid, "lat": st.get("lat"), "lon": st.get("lon"),
                              "flood_dir_deg": st.get("flood_dir_deg"), "ebb_dir_deg": st.get("ebb_dir_deg"),
                              "series": series, "slacks": slacks}
    anchor = near[1] if near else {"lat": HOME_CENTRE[0], "lon": HOME_CENTRE[1]}
    wind = nearest((obs or {}).get("stations") or {}, anchor["lat"], anchor["lon"])
    if wind:
        sid, st = wind
        seen = parse_utc(st.get("observed_utc"))
        # The reading's freshness window is the wind feed's own (fetch_live_obs.py stale_after_h). It is
        # passed on to the page, which re-checks the age at its clock; a feed that states none is not trusted.
        hours = stale_after_h(obs)
        if hours > 0 and st.get("wind_kt") is not None and st.get("wind_dir_deg") is not None and seen and now - seen <= dt.timedelta(hours=hours):
            # Its position goes along so Home can say how far the reading is from the picked water (AO-035).
            out["wind"] = {"status": "ok", "station_id": sid, "name": st.get("name") or sid, "lat": st.get("lat"), "lon": st.get("lon"), "dir_deg": st["wind_dir_deg"],
                           "kt": st["wind_kt"], "observed_utc": st["observed_utc"], "stale_after_h": hours}
    return out


def stale_after_h(feed):
    """Hours a reading of this feed may be old (its own stale_after_h), or 0 when it does not say."""
    try:
        hours = float(feed["stale_after_h"])
    except (KeyError, TypeError, ValueError):
        return 0.0
    return hours if 0 < hours < float("inf") else 0.0


def main():
    now = dt.datetime.now(dt.timezone.utc)
    local = now.astimezone(PT)
    pred = load_json(PRED)
    out = {
        "generated_utc": now.isoformat().replace("+00:00", "Z"),
        "as_of": pt_human(now),
        "as_of_iso": local.isoformat(),
        "as_of_utc": now.isoformat().replace("+00:00", "Z"),
        "note": "First-paint facts only. Tide and slack are NOAA predictions. Moon is an astronomical fact. Alerts are NWS.",
        "license": "NOAA CO-OPS and NWS data are U.S. Government public domain.",
        "status": "ok",
    }
    try:
        out["tide"] = tide_from_pred(pred, now) if pred else tide_from_noaa(now)
    except Exception:
        try:
            out["tide"] = tide_from_noaa(now)
        except Exception as exc2:
            out["tide"] = {"status": "unavailable", "error": f"{type(exc2).__name__}: {exc2}"[:200]}
            out["status"] = "degraded"
    try:
        if pred and pred.get("currents"):
            out["slack"] = next_slack_from_currents(pred.get("currents"), now)
        else:
            out["slack"] = slack_from_noaa(now)
    except Exception as exc:
        try:
            out["slack"] = slack_from_noaa(now)
        except Exception as exc2:
            out["slack"] = {"status": "unavailable", "error": f"{type(exc2).__name__}: {exc2}"[:200]}
            out["status"] = "degraded"
    out["moon"] = moon_fact(now)
    try:
        out["alerts"] = nws_alerts(now)
        if out["alerts"].get("status") != "ok":
            out["status"] = "degraded"
    except Exception as exc:
        out["alerts"] = {"status": "unavailable", "zones": list(ZONES), "alerts": [],
                         "error": f"{type(exc).__name__}: {exc}"[:200]}
        out["status"] = "degraded"
    out["pulse"] = pulse_facts(pred, load_json(OBS), now)

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    blob = json.dumps(out, separators=(",", ":"), ensure_ascii=True)
    raw = blob.encode("utf-8")
    if len(raw) > MAX_BYTES:
        # Drop optional headline text first; never invent or drop required facts.
        for a in (out.get("alerts") or {}).get("alerts") or []:
            a.pop("headline", None)
            a.pop("severity", None)
        blob = json.dumps(out, separators=(",", ":"), ensure_ascii=True)
        raw = blob.encode("utf-8")
    if len(raw) > MAX_BYTES:
        print(f"boot.json: FAIL {len(raw)} bytes exceeds {MAX_BYTES}", file=sys.stderr)
        return 1
    with open(OUT, "w", encoding="utf-8") as fh:
        fh.write(blob)
        fh.write("\n")
    n_al = len(((out.get("alerts") or {}).get("alerts")) or [])
    print(f"boot.json: {len(raw) + 1} bytes, status={out['status']}, alerts={n_al} -> {os.path.relpath(OUT, ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
