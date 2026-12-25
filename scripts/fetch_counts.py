#!/usr/bin/env python3
"""Fetch fish counts and write site/data/counts.json.

Three keyless sources, each with its own status (one failing never blanks
the others; stale sections are flagged so the UI hides them):

1. hatchery — "WDFW-Hatchery Adult Salmon Returns" on data.wa.gov
   (Socrata 9q4e-xhag, posted nightly). Only "Trap Estimate" events (fish
   counted arriving at a hatchery trap) are used. Counts are summed per
   facility / species / run / origin for the last 7 and 30 days, in WDFW's
   own fields adult_count and jack_count (WDFW does not say whether
   adult_count includes jacks, so the two are never added together). Rows
   dated after today are dropped. A facility is linked to one of our
   waters only through the hand-checked FACILITY_WATER table below.

2. ballard_locks — WDFW Lake Washington / Ballard Locks salmon counts
   (https://wdfw.wa.gov/fishing/reports/counts/lake-washington). Daily
   counts for Chinook, coho, and sockeye at the Hiram M. Chittenden Locks
   (seasonal, typically June–October). Flagged stale (> STALE_DAYS old)
   outside the counting season so the UI hides off-season numbers.

3. dart — Columbia River DART (Columbia Basin Research, UW) adult daily
   passage at major Columbia/Snake dams (Bonneville, The Dalles, John Day,
   McNary, Ice Harbor, Lower Granite), CSV query for this year: daily
   fish-ladder counts per species. DART goes offline nightly for backups
   (about 00:30–04:00 Pacific); then this part is "unavailable" with DART's
   own message.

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

from safe_read import read_capped

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "site", "data", "counts.json")
UA = "SalishTides/0.1 (github.com/joerussell22/SalishTides)"

HATCH_API = "https://data.wa.gov/resource/9q4e-xhag.json"
HATCH_PAGE = "https://data.wa.gov/d/9q4e-xhag"
HATCH_LICENSE = ("Washington State open data published by WDFW on data.wa.gov (no license set on the "
                 "dataset; data.wa.gov terms of use apply). Hatchery records are preliminary.")
HATCH_DAYS = 30
STALE_DAYS = 14

BALLARD_PAGE = "https://wdfw.wa.gov/fishing/reports/counts/lake-washington"
BALLARD_LICENSE = ("Washington Department of Fish and Wildlife (WDFW) and Muckleshoot Indian Tribe "
                   "joint salmon count report for Lake Washington / Ballard Locks. Preliminary daily counts, subject to revision.")

DART_QUERY = "https://www.cbr.washington.edu/dart/cs/php/rpt/adult_daily.php"
DART_PAGE = "https://www.cbr.washington.edu/dart/query/adult_daily"
DART_LICENSE = ("Columbia River DART, Columbia Basin Research, University of Washington; counts from the "
                "U.S. Army Corps of Engineers. DART asks users to cite 'Columbia River DART, Columbia Basin "
                "Research, University of Washington' (https://www.cbr.washington.edu/dart). Data are preliminary.")
DART_PROJECTS = {
    "BON": "Bonneville Dam",
    "TDA": "The Dalles Dam",
    "JDA": "John Day Dam",
    "MCN": "McNary Dam",
    "IHR": "Ice Harbor Dam",
    "LWG": "Lower Granite Dam",
}
# Only Bonneville sits at the top of Lower Columbia (Buoy 10 to Bonneville);
# upstream dams (TDA, JDA, MCN, IHR, LWG) stay unattached until their own reaches exist.
DART_WATER = {
    "BON": "lower-columbia-river",
}
DART_FORMAT_VERIFIED = True  # verified against live 2026 DART CSVs (BON, TDA, JDA, MCN, IHR, LWG)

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
        return read_capped(resp).decode("utf-8", "replace"), resp.geturl()


def zulu(t):
    return t.isoformat(timespec="seconds").replace("+00:00", "Z")


def count(v):
    try:
        n = int(float(v))
        return n if n >= 0 else None
    except (TypeError, ValueError):
        return None


def signed_count(v):
    """Parse an integer count preserving negative daily corrections (e.g. DART)."""
    try:
        return int(float(v))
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


def _parse_ballard_md(label, year):
    """Parse WDFW Ballard Locks date cell ('9/1' or '6/12-8/31') -> YYYY-MM-DD (end date for ranges)."""
    s = (label or "").strip()
    if "-" in s:
        s = s.split("-")[-1].strip()
    m = re.fullmatch(r"(\d{1,2})/(\d{1,2})", s)
    if not m:
        return None
    try:
        return dt.date(year, int(m.group(1)), int(m.group(2))).isoformat()
    except ValueError:
        return None


def parse_ballard_locks_html(html_text, now):
    """Parse WDFW Lake Washington / Ballard Locks daily Chinook, coho, and sockeye tables."""
    today = pacific_today(now)
    parts = re.split(r"(<table\b[^>]*>.*?</table>)", html_text, flags=re.S | re.I)
    species_out = {}
    for i, chunk in enumerate(parts):
        if not chunk.lower().startswith("<table"):
            continue
        prev = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", parts[i - 1] if i > 0 else "")).strip().lower()
        tail = prev[-120:]
        if "daily coho counts" in tail:
            sp = "coho"
        elif "daily sockeye counts" in tail:
            sp = "sockeye"
        elif "daily chinook counts" in tail:
            sp = "chinook"
        else:
            continue
        cap_m = re.search(r"<caption[^>]*>(.*?)</caption>", chunk, re.S | re.I)
        yr_m = re.search(r"\b(20\d{2})\b", cap_m.group(1) if cap_m else "")
        year = int(yr_m.group(1)) if yr_m else today.year
        daily = []
        running_total = None
        for tr in re.findall(r"<tr\b[^>]*>(.*?)</tr>", chunk, re.S | re.I):
            cells = [re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", c)).strip()
                     for c in re.findall(r"<t[hd]\b[^>]*>(.*?)</t[hd]>", tr, re.S | re.I)]
            if len(cells) < 3 or cells[0].lower() == "date":
                continue
            day = _parse_ballard_md(cells[0], year)
            if not day or dt.date.fromisoformat(day) > today:
                continue
            d_cnt = count(cells[1].replace(",", ""))
            r_tot = count(cells[2].replace(",", ""))
            if d_cnt is None and r_tot is None:
                continue
            is_range = "-" in cells[0]
            rec = {"date": day, "label": cells[0], "is_range": is_range, "daily": d_cnt, "running_total": r_tot}
            daily.append(rec)
            if r_tot is not None:
                running_total = r_tot
        if not daily:
            continue
        daily.sort(key=lambda r: r["date"])
        latest = daily[-1]["date"]
        age_days = max(0, (today - dt.date.fromisoformat(latest)).days)
        cut = (dt.date.fromisoformat(latest) - dt.timedelta(days=6)).isoformat()
        # Exclude multi-day cumulative range rows (e.g. "6/12-8/31") from "last 7 days"
        single_in_7d = [r for r in daily if r["date"] >= cut and not r["is_range"]]
        last7 = sum(r["daily"] or 0 for r in single_in_7d) if single_in_7d else None
        latest_range = daily[-1] if daily[-1]["is_range"] else None
        species_out[sp] = {
            "year": year,
            "latest_date": latest,
            "age_days": age_days,
            "stale": age_days > STALE_DAYS,
            "last_7_days_to_latest": last7,
            "latest_range_label": latest_range["label"] if latest_range else None,
            "latest_range_count": latest_range["daily"] if latest_range else None,
            "running_total": running_total,
            "daily": daily,
        }
    if not species_out:
        raise ValueError("no Ballard Locks daily count tables found")
    latest_all = max(s["latest_date"] for s in species_out.values())
    age_all = max(0, (today - dt.date.fromisoformat(latest_all)).days)
    return {
        "status": "ok",
        "name": "Lake Washington / Ballard Locks",
        "water_id": "lake-washington",
        "unit": "water:lake-washington",
        "source_url": BALLARD_PAGE,
        "license": BALLARD_LICENSE,
        "stale_after_days": STALE_DAYS,
        "latest_date": latest_all,
        "age_days": age_all,
        "stale": all(s["stale"] for s in species_out.values()),
        "species": species_out,
    }


def ballard_locks(now):
    try:
        text, _ = fetch(BALLARD_PAGE, timeout=45, accept="text/html,*/*")
        return parse_ballard_locks_html(text, now)
    except Exception as exc:  # fail closed, say why
        return {
            "status": "unavailable",
            "name": "Lake Washington / Ballard Locks",
            "water_id": "lake-washington",
            "unit": "water:lake-washington",
            "source_url": BALLARD_PAGE,
            "license": BALLARD_LICENSE,
            "stale_after_days": STALE_DAYS,
            "stale": True,
            "error": f"{type(exc).__name__}: {exc}"[:200],
            "species": {},
        }


def parse_dart_csv(code, text, year, url, now):
    if "<html" in text[:2000].lower():
        raise ValueError("DART returned HTML, not CSV")
    rows = list(csv.reader(io.StringIO(text)))
    hi = next((i for i, r in enumerate(rows) if any(c.strip().lower() == "date" for c in r)), None)
    if hi is None:
        raise ValueError("no CSV header row with a 'Date' column")
    header = [h.strip() for h in rows[hi]]
    di = [h.lower() for h in header].index("date")
    skip = {"date", "project", "dam", "year", "chinook run", "temp", "temperature", "temp (c)", "temp (f)", "notes", "comments"}
    today = pacific_today(now)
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
        if dt.date.fromisoformat(day) > today:
            continue
        rec = {"date": day}
        for h, v in zip(header, vals):
            if h.lower() in skip or "temp" in h.lower() or not h:
                continue
            n = signed_count(v.strip().replace(",", "")) if v.strip() not in ("", "-", "NA") else None
            if n is not None:
                rec[h] = n
                numeric[h] += 1
        if len(rec) > 1:
            days.append(rec)
    species = [h for h in header if numeric[h]]
    if not days:
        raise ValueError("no daily rows")
    days.sort(key=lambda d: d["date"])
    latest = days[-1]["date"]
    age_days = max(0, (today - dt.date.fromisoformat(latest)).days)
    ytd = {s: sum(d.get(s) or 0 for d in days) for s in species}
    cut = (dt.date.fromisoformat(latest) - dt.timedelta(days=6)).isoformat()
    last7 = [d for d in days if d["date"] >= cut]
    return {"status": "ok", "name": DART_PROJECTS[code], "water_id": DART_WATER.get(code),
            "year": year, "api_url": url, "columns": species,
            "latest_date": latest, "age_days": age_days, "stale": age_days > STALE_DAYS,
            "latest": days[-1],
            "last_7_days_to_latest": {s: sum(d.get(s) or 0 for d in last7) for s in species},
            "year_to_date": ytd, "daily": days}


def dart_project(code, now):
    year = pacific_today(now).year
    q = {"sc": 1, "outputFormat": "csv", "year": year, "proj": code, "span": "no",
         "startdate": "1/1", "enddate": "12/31", "run": ""}
    url = DART_QUERY + "?" + urllib.parse.urlencode(q)
    text, final = fetch(url, timeout=90, accept="text/csv,text/plain,*/*")
    if "dbdown" in final or ("Temporarily Unavailable" in text[:20000] and "<html" in text[:2000].lower()):
        m = re.search(r"DART Queries are Temporarily Unavailable\s*</?[^>]*>?\s*([^<]{0,120})", text)
        raise RuntimeError("DART queries temporarily unavailable" + (f": {m.group(1).strip()}" if m else ""))
    return parse_dart_csv(code, text, year, url, now)


def main():
    now = dt.datetime.now(dt.timezone.utc).replace(microsecond=0)
    out = {"generated_utc": zulu(now), "status": "ok",
           "source_url": f"{HATCH_PAGE} ; {BALLARD_PAGE} ; {DART_PAGE}",
           "license": "See each section.",
           "note": "Counts copied from WDFW (hatchery traps, Ballard Locks) and Columbia River DART; preliminary. Stale counts (>14d) are flagged for hiding.",
           "hatchery": hatchery(now),
           "ballard_locks": ballard_locks(now),
           "dart": {"source_url": DART_PAGE, "license": DART_LICENSE, "stale_after_days": STALE_DAYS,
                    "projects": {}, "format_verified": DART_FORMAT_VERIFIED}}
    for code in DART_PROJECTS:
        try:
            out["dart"]["projects"][code] = dart_project(code, now)
        except Exception as exc:  # fail closed, say why
            out["dart"]["projects"][code] = {"status": "unavailable", "name": DART_PROJECTS[code],
                                             "water_id": DART_WATER.get(code), "stale": True,
                                             "error": f"{type(exc).__name__}: {exc}"[:200]}
    dart_ok = any(p["status"] == "ok" for p in out["dart"]["projects"].values())
    out["dart"]["status"] = "ok" if dart_ok else "unavailable"
    out["dart"]["stale"] = (not dart_ok) or all(p.get("stale", True) for p in out["dart"]["projects"].values() if p["status"] == "ok")
    bl_ok = out["ballard_locks"]["status"] == "ok"
    if not dart_ok and not bl_ok and out["hatchery"]["status"] != "ok":
        out["status"] = "unavailable"
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as fh:
        json.dump(out, fh, indent=1)
    h, bl = out["hatchery"], out["ballard_locks"]
    bl_msg = (f"ballard_locks {bl['status']} (latest {bl.get('latest_date')}, stale={bl.get('stale')})"
              if bl_ok else f"ballard_locks unavailable [{bl.get('error')}]")
    print(f"counts: hatchery {h['status']} ({h.get('group_count', 0)} facility/species groups); {bl_msg}; "
          + "; ".join(f"DART {c} {p['status']}" + (f" [{p.get('error')}]" if p["status"] != "ok" else f" (latest {p['latest_date']}, stale={p.get('stale')})")
                      for c, p in out["dart"]["projects"].items()))
    return 0


if __name__ == "__main__":
    sys.exit(main())
