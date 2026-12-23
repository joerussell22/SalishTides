#!/usr/bin/env python3
"""Fetch fish counts and write site/data/counts.json.

Two keyless sources, each with its own status (one failing never blanks
the other):

1. hatchery — "WDFW-Hatchery Adult Salmon Returns" on data.wa.gov
   (Socrata 9q4e-xhag, posted nightly). Only "Trap Estimate" events (fish
   counted arriving at a hatchery trap) are used. Counts are summed per
   facility / species / run / origin for the last 7 and 30 days, in WDFW's
   own fields adult_count and jack_count (WDFW does not say whether
   adult_count includes jacks, so the two are never added together). Rows
   dated after today are dropped. A facility is linked to one of our
   waters only through the hand-checked FACILITY_WATER table below.

2. dart — Columbia River DART (Columbia Basin Research, UW) adult daily
   passage at Bonneville Dam, CSV query for this year: daily fish-ladder
   counts per species. DART goes offline nightly for backups (about
   00:30–04:00 Pacific); then this part is "unavailable" with DART's own
   message.

Standard library only. Values are copied from the sources, never filled in.
"""
import collections
import csv
import datetime as dt
import io
import json
import os
import re
import sys
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "site", "data", "counts.json")
UA = "SalishTides/0.1 (github.com/joerussell22/SalishTides)"

HATCH_API = "https://data.wa.gov/resource/9q4e-xhag.json"
HATCH_PAGE = "https://data.wa.gov/d/9q4e-xhag"
HATCH_LICENSE = ("Washington State open data published by WDFW on data.wa.gov (no license set on the "
                 "dataset; data.wa.gov terms of use apply). Hatchery records are preliminary.")
HATCH_DAYS = 30

DART_QUERY = "https://www.cbr.washington.edu/dart/cs/php/rpt/adult_daily.php"
DART_PAGE = "https://www.cbr.washington.edu/dart/query/adult_daily"
DART_LICENSE = ("Columbia River DART, Columbia Basin Research, University of Washington; counts from the "
                "U.S. Army Corps of Engineers. DART asks users to cite 'Columbia River DART, Columbia Basin "
                "Research, University of Washington' (https://www.cbr.washington.edu/dart). Data are preliminary.")
DART_PROJECTS = {"BON": "Bonneville Dam"}
DART_FORMAT_VERIFIED = False  # see note in main()

# Hatchery facility (as WDFW names it) -> our data/waters id. Only facilities
# that sit on (or trap fish from) that river are listed; others stay unlinked.
FACILITY_WATER = {
    "BAKER LK HATCHERY": "baker-lake",
    "BOGACHIEL HATCHERY": "bogachiel-river",
    "CEDAR RIVER HATCHERY": "cedar-river",
    "COWLITZ SALMON HATCHERY": "cowlitz-river",
    "DUNGENESS HATCHERY": "dungeness-river",
    "ELWHA HATCHERY": "elwha-river",
    "FORKS CREEK HATCHERY": "willapa-naselle-rivers",
    "GEORGE ADAMS HATCHERY": "skokomish-river",
    "HOODSPORT HATCHERY": "hoodsport-hatchery-finch-creek",
    "HUMPTULIPS HATCHERY": "humptulips-river",
    "KALAMA FALLS HATCHERY": "kalama-river",
    "KENDALL CR HATCHERY": "nooksack-river",
    "LEWIS RIVER HATCHERY": "lewis-river",
    "MARBLEMOUNT HATCHERY": "skagit-river",
    "MERWIN DAM FCF": "lewis-river",
    "NASELLE HATCHERY": "willapa-naselle-rivers",
    "PALMER HATCHERY": "green-river",
    "REITER PONDS": "skykomish-river",
    "SAMISH HATCHERY": "samish-river",
    "SOLDUC HATCHERY": "sol-duc-river",
    "SOOS CREEK HATCHERY": "green-river",
    "SUNSET FALLS FCF": "skykomish-river",
    "TOKUL CR HATCHERY": "snoqualmie-river",
    "TUMWATER FALLS HATCHERY": "deschutes-river",
    "VOIGHTS CR HATCHERY": "puyallup-river",
    "WALLACE R HATCHERY": "skykomish-river",
    "WHITEHORSE POND": "stillaguamish-river",
}


def fetch(url, timeout=60, accept="application/json"):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": accept})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read().decode("utf-8", "replace"), resp.geturl()


def zulu(t):
    return t.isoformat(timespec="seconds").replace("+00:00", "Z")


def count(v):
    try:
        n = int(float(v))
        return n if n >= 0 else None
    except (TypeError, ValueError):
        return None


def pacific_today(now):
    # Pacific date is enough here (rows are whole days): PDT from 2nd Sun Mar to 1st Sun Nov.
    y = now.year
    start = dt.datetime(y, 3, 8 + (6 - dt.date(y, 3, 8).weekday()) % 7, 10, tzinfo=dt.timezone.utc)
    end = dt.datetime(y, 11, 1 + (6 - dt.date(y, 11, 1).weekday()) % 7, 9, tzinfo=dt.timezone.utc)
    return (now - dt.timedelta(hours=7 if start <= now < end else 8)).date()


def hatchery(now):
    today = pacific_today(now)
    since = today - dt.timedelta(days=HATCH_DAYS - 1)
    sec = {"status": "ok", "source_url": HATCH_PAGE, "api_url": HATCH_API, "license": HATCH_LICENSE,
           "event": "Trap Estimate", "days": HATCH_DAYS, "since": since.isoformat(), "through": today.isoformat(),
           "fields": {"adult_count": "WDFW adult_count", "jack_count": "WDFW jack_count (not added to adult_count)"},
           "groups": []}
    rows, offset = [], 0
    try:
        while True:
            q = urllib.parse.urlencode({
                "$select": "date,facility,species,run,origin,adult_count,jack_count",
                "$where": f"event='Trap Estimate' AND date >= '{since}' AND date <= '{today}T23:59:59'",
                "$order": "date DESC", "$limit": 5000, "$offset": offset})
            text, _ = fetch(f"{HATCH_API}?{q}")
            page = json.loads(text)
            if not isinstance(page, list):
                raise ValueError("unexpected response")
            rows.extend(page)
            if len(page) < 5000:
                break
            offset += 5000
    except Exception as exc:  # fail closed, say why
        sec.update(status="unavailable", error=f"{type(exc).__name__}: {exc}"[:200])
        return sec
    groups = collections.OrderedDict()
    week_start = today - dt.timedelta(days=6)
    for r in rows:
        day = (r.get("date") or "")[:10]
        fac = re.sub(r"\s+", " ", (r.get("facility") or "")).strip()
        sp = (r.get("species") or "").strip()
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", day) or not fac or not sp:
            continue
        a, j = count(r.get("adult_count")), count(r.get("jack_count"))
        if not a and not j:
            continue
        run = (r.get("run") or "").strip()
        k = (fac, sp, "" if run in ("NA", "") else run, (r.get("origin") or "").strip().lower())
        g = groups.setdefault(k, {"facility": fac, "water_id": FACILITY_WATER.get(fac), "species": sp,
                                  "run": k[2] or None, "origin": k[3] or None, "latest_date": day,
                                  "adult_7d": 0, "jack_7d": 0, "adult_30d": 0, "jack_30d": 0, "days": {}})
        g["latest_date"] = max(g["latest_date"], day)
        g["adult_30d"] += a or 0
        g["jack_30d"] += j or 0
        if dt.date.fromisoformat(day) >= week_start:
            g["adult_7d"] += a or 0
            g["jack_7d"] += j or 0
        d = g["days"].setdefault(day, [0, 0])
        d[0] += a or 0
        d[1] += j or 0
    for g in groups.values():
        g["daily"] = [[d, v[0], v[1]] for d, v in sorted(g.pop("days").items())]
    sec["groups"] = sorted(groups.values(), key=lambda g: (g["adult_7d"] + g["jack_7d"], g["latest_date"]), reverse=True)
    sec["group_count"] = len(sec["groups"])
    if rows:
        sec["latest_date"] = max(g["latest_date"] for g in sec["groups"]) if sec["groups"] else None
    return sec


def dart_project(code, now):
    year = pacific_today(now).year
    q = {"sc": 1, "outputFormat": "csv", "year": year, "proj": code, "span": "no",
         "startdate": "1/1", "enddate": "12/31", "run": ""}
    url = DART_QUERY + "?" + urllib.parse.urlencode(q)
    text, final = fetch(url, timeout=90, accept="text/csv,text/plain,*/*")
    if "dbdown" in final or ("Temporarily Unavailable" in text[:20000] and "<html" in text[:2000].lower()):
        m = re.search(r"DART Queries are Temporarily Unavailable\s*</?[^>]*>?\s*([^<]{0,120})", text)
        raise RuntimeError("DART queries temporarily unavailable" + (f": {m.group(1).strip()}" if m else ""))
    if "<html" in text[:2000].lower():
        raise ValueError("DART returned HTML, not CSV")
    rows = list(csv.reader(io.StringIO(text)))
    hi = next((i for i, r in enumerate(rows) if any(c.strip().lower() == "date" for c in r)), None)
    if hi is None:
        raise ValueError("no CSV header row with a 'Date' column")
    header = [h.strip() for h in rows[hi]]
    di = [h.lower() for h in header].index("date")
    skip = {"date", "project", "dam", "year", "temp", "temperature", "temp (c)", "temp (f)", "notes", "comments"}
    days, numeric = [], collections.Counter()
    for vals in rows[hi + 1:]:
        if len(vals) != len(header):
            continue
        raw = vals[di].strip()
        m = re.fullmatch(r"(\d{4})-(\d{2})-(\d{2})", raw) or re.fullmatch(r"(\d{1,2})/(\d{1,2})/(\d{4})", raw)
        if not m:
            continue
        g = m.groups()
        day = raw if "-" in raw else f"{g[2]}-{int(g[0]):02d}-{int(g[1]):02d}"
        rec = {"date": day}
        for h, v in zip(header, vals):
            if h.lower() in skip or "temp" in h.lower() or not h:
                continue
            n = count(v.strip().replace(",", "")) if v.strip() not in ("", "-", "NA") else None
            if n is not None:
                rec[h] = n
                numeric[h] += 1
        if len(rec) > 1:
            days.append(rec)
    species = [h for h in header if numeric[h]]
    if not days:
        raise ValueError("no daily rows")
    days.sort(key=lambda d: d["date"])
    ytd = {s: sum(d.get(s) or 0 for d in days) for s in species}
    cut = (dt.date.fromisoformat(days[-1]["date"]) - dt.timedelta(days=6)).isoformat()
    last7 = [d for d in days if d["date"] >= cut]
    return {"status": "ok", "name": DART_PROJECTS[code], "year": year, "api_url": url,
            "columns": species, "latest_date": days[-1]["date"], "latest": days[-1],
            "last_7_days_to_latest": {s: sum(d.get(s) or 0 for d in last7) for s in species},
            "year_to_date": ytd, "daily": days}


def main():
    now = dt.datetime.now(dt.timezone.utc).replace(microsecond=0)
    out = {"generated_utc": zulu(now), "status": "ok",
           "source_url": f"{HATCH_PAGE} ; {DART_PAGE}",
           "license": "See each section.", "note": "Counts copied from WDFW and Columbia River DART; preliminary.",
           "hatchery": hatchery(now),
           "dart": {"source_url": DART_PAGE, "license": DART_LICENSE, "projects": {},
                    # DART was in its nightly backup window every time this parser was written/tested
                    # (2026-12-23); flip to True once a real CSV has been checked against the parser.
                    "format_verified": DART_FORMAT_VERIFIED}}
    for code in DART_PROJECTS:
        try:
            out["dart"]["projects"][code] = dart_project(code, now)
        except Exception as exc:  # fail closed, say why
            out["dart"]["projects"][code] = {"status": "unavailable", "name": DART_PROJECTS[code],
                                             "error": f"{type(exc).__name__}: {exc}"[:200]}
    dart_ok = any(p["status"] == "ok" for p in out["dart"]["projects"].values())
    out["dart"]["status"] = "ok" if dart_ok else "unavailable"
    if not dart_ok and out["hatchery"]["status"] != "ok":
        out["status"] = "unavailable"
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as fh:
        json.dump(out, fh, indent=1)
    h = out["hatchery"]
    print(f"counts: hatchery {h['status']} ({h.get('group_count', 0)} facility/species groups); "
          + "; ".join(f"DART {c} {p['status']}" + (f" [{p.get('error')}]" if p["status"] != "ok" else f" (latest {p['latest_date']})")
                      for c, p in out["dart"]["projects"].items()))
    return 0


if __name__ == "__main__":
    sys.exit(main())
