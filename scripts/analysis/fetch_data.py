#!/usr/bin/env python3
"""Fetch real public datasets for the WA 'good fishing day' analysis.

Downloads and caches ONLY real agency data into build/analysis_cache/ (gitignored):
  1. WDFW Puget Sound Creel Reports (data.wa.gov SODA dataset baxp-it9f, 2017-present)
  2. NOAA CO-OPS tide high/low predictions (5 Puget Sound / Strait reference stations)
  3. NOAA NDBC historical hourly stdmet wind & barometric pressure (wpow1, 46088, sisw1)

Standard library only; keyless; reproducible.
Run: python3 scripts/analysis/fetch_data.py
"""
import csv
import datetime as dt
import gzip
import io
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
from zoneinfo import ZoneInfo

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
CACHE = os.path.join(ROOT, "build", "analysis_cache")
UA = "SalishTides/0.1 (github.com/joerussell22/SalishTides)"
PT = ZoneInfo("America/Los_Angeles")
MS_TO_KT = 1.943844

CREEL_SODA = "https://data.wa.gov/resource/baxp-it9f.json"
NOAA_API = "https://api.tidesandcurrents.noaa.gov/api/prod/datagetter"

TIDE_STATIONS = [
    ("9443090", "Neah Bay", 48.370724, -124.601585),
    ("9444900", "Port Townsend", 48.11122, -122.759674),
    ("9447659", "Everett", 47.98, -122.223),
    ("9447130", "Seattle", 47.60264, -122.3393),
    ("9446484", "Tacoma", 47.2667, -122.4133),
]

NDBC_STATIONS = ["wpow1", "46088", "sisw1"]
MONTH_ABBR = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]


def fetch_bytes(url, timeout=60):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def fetch_creel(out_csv, force=False):
    if os.path.exists(out_csv) and not force:
        print(f"creel: using cached {os.path.relpath(out_csv, ROOT)}")
        return
    cols = [
        "sample_date", "location_code", "location_name", "marine_area_code",
        "catch_area_code", "boats", "anglers", "chinook", "coho", "pink",
        "chum", "sockeye", "cutthroat", "halibut", "lingcod",
    ]
    rows, offset = [], 0
    while True:
        q = urllib.parse.urlencode({
            "$select": ",".join(cols),
            "$order": "sample_date ASC, location_code ASC, marine_area_code ASC",
            "$limit": 10000,
            "$offset": offset,
        })
        page = json.loads(fetch_bytes(f"{CREEL_SODA}?{q}", timeout=60).decode("utf-8"))
        if not isinstance(page, list):
            raise RuntimeError("Unexpected SODA response")
        rows.extend(page)
        print(f"  creel fetched {len(rows)} rows...", flush=True)
        if len(page) < 10000:
            break
        offset += 10000
    with open(out_csv, "w", encoding="utf-8", newline="\n") as fh:
        w = csv.DictWriter(fh, fieldnames=cols)
        w.writeheader()
        for r in rows:
            w.writerow({c: r.get(c, "") for c in cols})
    print(f"creel: wrote {len(rows)} rows -> {os.path.relpath(out_csv, ROOT)}")


def fetch_noaa_tides(out_json, years, force=False):
    if os.path.exists(out_json) and not force:
        print(f"noaa_tides: using cached {os.path.relpath(out_json, ROOT)}")
        return
    data = {"meta": {"source": NOAA_API, "datum": "MLLW", "interval": "hilo", "time_zone": "lst_ldt"}, "stations": {}}
    for sid, name, lat, lon in TIDE_STATIONS:
        events = []
        for yr in years:
            q = urllib.parse.urlencode({
                "station": sid,
                "product": "predictions",
                "begin_date": f"{yr}0101",
                "end_date": f"{yr}1231",
                "datum": "MLLW",
                "interval": "hilo",
                "units": "english",
                "time_zone": "lst_ldt",
                "format": "json",
                "application": "SalishTides",
            })
            payload = json.loads(fetch_bytes(f"{NOAA_API}?{q}", timeout=45).decode("utf-8"))
            if "error" in payload:
                raise RuntimeError(f"NOAA {sid} {yr}: {payload['error']}")
            for p in payload.get("predictions", []):
                events.append({"t": p["t"], "v": round(float(p["v"]), 3), "type": p["type"]})
        data["stations"][sid] = {"name": name, "lat": lat, "lon": lon, "events": events}
        print(f"  noaa_tides {sid} ({name}): {len(events)} hilo events ({years[0]}-{years[-1]})", flush=True)
    with open(out_json, "w", encoding="utf-8", newline="\n") as fh:
        json.dump(data, fh, separators=(",", ":"))
    print(f"noaa_tides: wrote {os.path.relpath(out_json, ROOT)}")


def parse_ndbc_text(text, hourly_accum):
    """Parse NDBC stdmet text into hourly buckets keyed by local Pacific date."""
    lines = text.splitlines()
    if len(lines) < 3:
        return 0
    header = lines[0].lstrip("#").split()
    idx = {h: i for i, h in enumerate(header)}
    yr_col = "YY" if "YY" in idx else ("YYYY" if "YYYY" in idx else None)
    if yr_col is None or "MM" not in idx or "DD" not in idx or "hh" not in idx:
        return 0
    n_ok = 0
    for line in lines[2:]:
        parts = line.split()
        if len(parts) < len(header):
            continue
        try:
            yy = int(parts[idx[yr_col]])
            if yy < 100:
                yy += 2000
            mm = int(parts[idx["MM"]])
            dd = int(parts[idx["DD"]])
            hh = int(parts[idx["hh"]])
            mi = int(parts[idx["mm"]]) if "mm" in idx else 0
            ts_utc = dt.datetime(yy, mm, dd, hh, mi, tzinfo=dt.timezone.utc)
        except ValueError:
            continue
        ts_pt = ts_utc.astimezone(PT)
        day_key = ts_pt.strftime("%Y-%m-%d")
        hr_pt = ts_pt.hour

        def val(col, bad_ge=99.0):
            if col not in idx:
                return None
            raw = parts[idx[col]]
            if raw in ("MM", "99.0", "999", "999.0", "9999.0"):
                return None
            try:
                v = float(raw)
                return None if v >= bad_ge else v
            except ValueError:
                return None

        wspd = val("WSPD", 90.0)
        gst = val("GST", 90.0)
        pres = val("PRES", 9000.0)
        if pres is not None and (pres < 940.0 or pres > 1060.0):
            pres = None
        wtmp = val("WTMP", 50.0)
        if wspd is None and pres is None:
            continue
        bucket = hourly_accum.setdefault(day_key, {
            "m_wspd": [], "m_gst": [], "m_pres": [], "all_wspd": [], "all_pres": [], "wtmp": [],
        })
        if wspd is not None:
            wkt = wspd * MS_TO_KT
            bucket["all_wspd"].append(wkt)
            if 5 <= hr_pt <= 14:
                bucket["m_wspd"].append(wkt)
        if gst is not None and 5 <= hr_pt <= 14:
            bucket["m_gst"].append(gst * MS_TO_KT)
        if pres is not None:
            bucket["all_pres"].append(pres)
            if 5 <= hr_pt <= 14:
                bucket["m_pres"].append(pres)
        if wtmp is not None:
            bucket["wtmp"].append(wtmp)
        n_ok += 1
    return n_ok


def fetch_ndbc_daily(out_csv, years, force=False):
    if os.path.exists(out_csv) and not force:
        print(f"ndbc: using cached {os.path.relpath(out_csv, ROOT)}")
        return
    rows = []
    for st in NDBC_STATIONS:
        accum = {}
        ok_years = []
        for yr in years:
            url = f"https://www.ndbc.noaa.gov/data/historical/stdmet/{st}h{yr}.txt.gz"
            try:
                raw = gzip.decompress(fetch_bytes(url, timeout=45)).decode("utf-8", "replace")
                n = parse_ndbc_text(raw, accum)
                if n > 0:
                    ok_years.append(str(yr))
                continue
            except urllib.error.HTTPError:
                pass
            # Fallback for current/incomplete year: monthly stdmet files (Jan..Dec)
            m_hits = 0
            for mi, mabbr in enumerate(MONTH_ABBR, start=1):
                for murl in (
                    f"https://www.ndbc.noaa.gov/data/stdmet/{mabbr}/{st}{mi}{yr}.txt.gz",
                    f"https://www.ndbc.noaa.gov/data/stdmet/{mabbr}/{st}a{yr}.txt.gz",
                ):
                    try:
                        raw = gzip.decompress(fetch_bytes(murl, timeout=20)).decode("utf-8", "replace")
                        m_hits += parse_ndbc_text(raw, accum)
                        break
                    except Exception:
                        continue
            if m_hits > 0:
                ok_years.append(f"{yr}(monthly)")

        # Compute daily summaries including 24h pressure change
        days = sorted(accum.keys())
        day_pres = {}
        for d in days:
            b = accum[d]
            if len(b["m_pres"]) >= 3:
                day_pres[d] = sum(b["m_pres"]) / len(b["m_pres"])
            elif len(b["all_pres"]) >= 6:
                day_pres[d] = sum(b["all_pres"]) / len(b["all_pres"])

        for d in days:
            b = accum[d]
            prev_d = (dt.date.fromisoformat(d) - dt.timedelta(days=1)).isoformat()
            mw = round(sum(b["m_wspd"]) / len(b["m_wspd"]), 2) if len(b["m_wspd"]) >= 4 else ""
            mw_max = round(max(b["m_wspd"]), 2) if len(b["m_wspd"]) >= 4 else ""
            mg = round(max(b["m_gst"]), 2) if len(b["m_gst"]) >= 4 else ""
            mp = round(day_pres[d], 2) if d in day_pres else ""
            dp24 = round(day_pres[d] - day_pres[prev_d], 2) if (d in day_pres and prev_d in day_pres) else ""
            wt = round(sum(b["wtmp"]) / len(b["wtmp"]), 2) if len(b["wtmp"]) >= 4 else ""
            if mw == "" and mp == "":
                continue
            rows.append({
                "station": st,
                "date": d,
                "morning_wind_kt": mw,
                "morning_wind_max_kt": mw_max,
                "morning_gust_max_kt": mg,
                "n_morning_wind_obs": len(b["m_wspd"]),
                "pressure_hpa": mp,
                "pressure_24h_delta_hpa": dp24,
                "water_temp_c": wt,
            })
        print(f"  ndbc {st}: {len(days)} days across {ok_years}", flush=True)

    cols = [
        "station", "date", "morning_wind_kt", "morning_wind_max_kt", "morning_gust_max_kt",
        "n_morning_wind_obs", "pressure_hpa", "pressure_24h_delta_hpa", "water_temp_c",
    ]
    with open(out_csv, "w", encoding="utf-8", newline="\n") as fh:
        w = csv.DictWriter(fh, fieldnames=cols)
        w.writeheader()
        w.writerows(rows)
    print(f"ndbc: wrote {len(rows)} station-days -> {os.path.relpath(out_csv, ROOT)}")


def main():
    force = "--force" in sys.argv
    os.makedirs(CACHE, exist_ok=True)
    years = list(range(2017, 2027))
    fetch_creel(os.path.join(CACHE, "creel_baxp_it9f.csv"), force=force)
    fetch_noaa_tides(os.path.join(CACHE, "noaa_tides_hilo.json"), years, force=force)
    fetch_ndbc_daily(os.path.join(CACHE, "ndbc_daily.csv"), years, force=force)
    return 0


if __name__ == "__main__":
    sys.exit(main())
