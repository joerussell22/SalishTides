#!/usr/bin/env python3
"""Fetch today's measured temperature-by-depth profile from King County's profiling
lake buoys (data/lake_buoys.csv) and write site/data/lake_profiles.json.

Source: https://green2.kingcounty.gov/lake-buoy/ (King County Water and Land Resources,
Lakes). One buoy per lake takes a full-depth cast in 1 m steps: about every 4 h in the
fishing season, less often in winter. Data.aspx is an ASP.NET WebForms page, so one
download is three requests (GET, POST the buoy dropdown, POST year + month + Download).
The file holds whole calendar months, so a run downloads only the month of the latest
cast, and only when that cast is not already in the previous run's file (kept by the CI
cache). Each lake gets its latest full-depth cast and its thermal line: the depth of the
steepest temperature drop and the band it sits in. Fail-closed: a lake that cannot be
read is written with status "unavailable" and the reason. Standard library only.
Details: docs/DATA_COLLECTORS.md.
"""
import csv
import datetime as dt
import html
import http.cookiejar
import json
import math
import os
import re
import sys
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BUOYS = os.path.join(ROOT, "data", "lake_buoys.csv")
OUT = os.path.join(ROOT, "site", "data", "lake_profiles.json")
UA = "SalishTides/0.1 (github.com/joerussell22/SalishTides)"
BASE = "https://green2.kingcounty.gov/lake-buoy/"
P = "ctl00$kcMasterPagePlaceHolder$c_"  # every server control on these pages sits under this
STATE = ("__EVENTTARGET", "__EVENTARGUMENT", "__LASTFOCUS", "__VIEWSTATE", "__VIEWSTATEGENERATOR",
         "__VIEWSTATEENCRYPTED", "__EVENTVALIDATION")
LICENSE = ("King County Water and Land Resources lake buoy data. The county marks it provisional "
           "and subject to revision.")
FT = 3.28084
# King County Major Lakes Profiling Platforms QAPP (PDF p. 16), 1 m stops to 55/25 m.
# https://your.kingcounty.gov/dnrp/library/water-and-land/science/misc/2018-05-29-DeGasperi-QAPP-Major-Lakes-Profiling-Platforms.pdf
# Local 54 m allowance: Dec 26 2026 published Washington profile, 54 readings through 177.3 ft.
# https://green2.kingcounty.gov/lake-buoy/CastView.aspx?buoy=Washington
# Sammamish county exports: 24 stops in Jun/Aug/Oct and 25 in Dec 2026 (#243, review 8110524002).
PROFILE_M = {"Washington": (54, 55), "Sammamish": (24, 25)}
PROFILE_VERSION = 4  # never reuse the old whole-profile threshold bands
INTERVAL_METHOD = "half-peak-v1"  # invalidate earlier fixed-cutoff estimates in restored files
MIN_COOLING = 0.2  # degrees C per metre, positive for cooling with depth
PST = dt.timezone(dt.timedelta(hours=-8))  # the county stamps casts in Pacific Standard Time all year
OPENER = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))


def zulu(t):
    return t.isoformat().replace("+00:00", "Z")


def to_f(c):
    return round(c * 9 / 5 + 32, 1)


def request(url, data=None, timeout=90):
    req = urllib.request.Request(url, data=data, headers={"User-Agent": UA})
    with OPENER.open(req, timeout=timeout) as resp:
        return resp.read().decode("utf-8", "replace")


def inputs(raw):
    """Every named <input> on an ASP.NET page with its value, as the next POST must send it back."""
    out = {}
    for tag in re.findall(r"<input\b[^>]*>", raw, re.I):
        n, v = re.search(r'\bname="([^"]+)"', tag), re.search(r'\bvalue="([^"]*)"', tag)
        if n:
            out[n.group(1)] = html.unescape(v.group(1)) if v else ""
    return out


def post(state, fields, timeout=90):
    """POST Data.aspx back to itself with the page's form state plus the given dropdown values."""
    body = {k: state.get(k, "") for k in STATE}
    body["__EVENTTARGET"] = fields.pop("__EVENTTARGET", "")
    body.update(fields)
    return request(BASE + "Data.aspx", urllib.parse.urlencode(body).encode(), timeout)


def latest_cast(buoy):
    """Cast time shown on the county's Latest Profiles page, or "" when the page has none or fails."""
    try:
        return inputs(request(BASE + "CastView.aspx?buoy=" + urllib.parse.quote(buoy))).get(P + "HiddenField", "").strip()
    except Exception:
        return ""


def download(buoy, year, first, last):
    """Profile rows of one buoy for months first..last of a year, as the county writes them."""
    pick = {P + "TypeDropDownList": "Profile", P + "BuoyDropDownList": buoy}
    state = inputs(post(inputs(request(BASE + "Data.aspx")), {**pick, "__EVENTTARGET": P + "BuoyDropDownList"}))
    months = {P + "YearDropDownList": str(year), P + "MonthStartDropDownList": str(first),
              P + "EndMonthDropDownList": str(last), P + "DownloadButton": "Download"}
    return post(state, {**pick, **months}, timeout=240)


def parse_profiles(text):
    """Casts in a <Buoy>Profile.txt file, oldest first: {num, start, pts: [(depth_m, temp_c, do_mg_l or None)], ...}.
    Rows the county flags out of range for temperature are dropped. Rows that share a profile
    number belong to one cast unless more than 3 h pass between them, so a cast that runs past
    midnight stays whole."""
    lines = text.splitlines()
    try:
        head = next(i for i, line in enumerate(lines) if line.startswith("Date\t"))
    except StopIteration:
        raise ValueError("no table header: " + " ".join(text[:80].split()))
    cols = lines[head].split("\t")
    rows = []
    for line in lines[head + 1:]:
        row = dict(zip(cols, line.split("\t")))
        try:
            depth, temp = float(row["Depth (m)"]), float(row["Temperature (\u00b0C)"])
            start = dt.datetime.strptime(row["Date"], "%m/%d/%Y %I:%M:%S %p").replace(tzinfo=PST)
        except (KeyError, ValueError):
            continue  # blank or unparsable cells
        flags = row.get("ParametersOutOfRange", "").lower()
        num = row.get("Profile Number", "").strip()
        # Broad freshwater plausibility bounds. A dropped temperature leaves a gap
        # that must fail coverage. Optional oxygen must never poison the JSON.
        if num and 0 < depth <= 100 and -5 <= temp <= 50 and "temperature" not in flags and "depth" not in flags:
            try:
                do = float(row["DO Concentration (mg/l)"])
            except (KeyError, ValueError):
                do = None
            if do is not None and (not 0 <= do <= 50 or re.search(r"\bdo\b", flags) or "dissolved oxygen" in flags):
                do = None
            rows.append((start, num, depth, temp, do))
    rows.sort(key=lambda r: r[0])
    casts = []
    for start, num, depth, temp, do in rows:
        if not casts or casts[-1]["num"] != num or start - casts[-1]["start"] > dt.timedelta(hours=3):
            casts.append({"num": num, "start": start, "pts": {}})
        casts[-1]["end"] = start
        casts[-1]["pts"].setdefault(depth, (temp, do))
    for cast in casts:
        cast["pts"] = [(d, v[0], v[1]) for d, v in sorted(cast["pts"].items())]
    return casts


def complete(z, buoy):
    """One sample per nominal metre. Allow sensor drift but never bridge a missing stop."""
    return (len(z) in PROFILE_M.get(buoy, ()) and
            all(abs(d - metre) <= 0.5 for metre, d in enumerate(z, 1)) and
            all(0.5 <= b - a <= 1.5 for a, b in zip(z, z[1:])))


def temp_at(z, t, depth):
    for i in range(1, len(z)):
        if z[i] >= depth:
            return t[i - 1] + (t[i] - t[i - 1]) * (depth - z[i - 1]) / (z[i] - z[i - 1])
    return t[-1]


def thermal(z, t):
    """Rank four-metre cooling windows and require a bounded local interval."""
    n = len(z)
    if (n < 5 or n != len(t) or not all(math.isfinite(v) for v in (*z, *t))
            or any(not 0.5 <= b - a <= 1.5 for a, b in zip(z, z[1:]))):
        return None
    windows = [(i, (temp_at(z, t, d - 2) - temp_at(z, t, d + 2)) / 4)
               for i, d in enumerate(z) if d >= 3 and d - 2 >= z[0] and d + 2 <= z[-1]]
    if not windows or t[0] - t[-1] < 1.0:
        return None
    peak = max(g for _, g in windows)
    if peak < MIN_COOLING - 1e-10:
        return None
    # Limit the interval to the core of this cast's strongest four-metre drop.
    # The absolute floor alone can absorb a long, much gentler cooling tail.
    edge = max(MIN_COOLING, peak / 2)
    steep = [(t[i] - t[i + 1]) / (z[i + 1] - z[i]) >= edge - 1e-10
             for i in range(n - 1)]
    candidates = []
    for i, g in windows:
        if not math.isclose(g, peak, rel_tol=0, abs_tol=1e-10):
            continue
        lo = hi = i
        while lo > 0 and steep[lo - 1]:
            lo -= 1
        while hi < n - 1 and steep[hi]:
            hi += 1
        # Each edge needs an observed sub-threshold segment beyond it.
        if lo == 0 or hi == n - 1:
            continue
        # A single step cannot support a degree of cooling on both sides.
        if min(t[0] - t[i], t[i] - t[-1], t[lo] - t[i], t[i] - t[hi]) < 1.0:
            continue
        candidates.append((abs(z[i] - (z[lo] + z[hi]) / 2), i, lo, hi))
    if not candidates:
        return None
    # On a tied peak prefer the sample nearest its run midpoint, then shallower.
    _, i, lo, hi = min(candidates)
    d = z[i]
    return {"steepest_ft": round(d * FT, 1), "drop_f_per_ft": round(peak * 1.8 / FT, 2),
            "band_ft": [round(z[lo] * FT), round(z[hi] * FT)],
            "band_f": [to_f(t[lo]), to_f(t[hi])],
            "window_ft": [round((d - 2) * FT, 1), round((d + 2) * FT, 1)],
            "above_f": to_f(temp_at(z, t, d - 2)), "below_f": to_f(temp_at(z, t, d + 2))}


def lake_record(text, label, buoy="Washington", now=None):
    """The latest full-depth cast in the file with its profile and thermal line.

    behind is True when the county's page names a newer cast than the one shown: that cast was
    still descending, so later runs look again (at most once an hour) instead of carrying this one."""
    casts = parse_profiles(text)
    if not casts:
        raise ValueError("no temperature rows in the file")
    now = now or dt.datetime.now(dt.timezone.utc)
    full = [c for c in casts if c["end"] <= now and complete([p[0] for p in c["pts"]], buoy)]
    if not full:
        raise ValueError(f"no complete, nonfuture profile for {buoy}")
    # parse_profiles sorts by time. Both supported Washington stop counts are complete.
    cast = full[-1]
    z = [p[0] for p in cast["pts"]]
    t = [p[1] for p in cast["pts"]]
    try:
        named = dt.datetime.strptime(label, "%m/%d/%Y %I:%M:%S %p").replace(tzinfo=PST)
    except ValueError:
        named = cast["start"]
    if named > now:
        raise ValueError("county profile time is in the future")
    rec = {"status": "ok", "profile_version": PROFILE_VERSION, "cast_label": label,
           "interval_method": INTERVAL_METHOD,
           "observed_utc": zulu(cast["start"].astimezone(dt.timezone.utc)),
           "behind": named > cast["start"] + dt.timedelta(minutes=5),
           "bottom_ft": round(z[-1] * FT), "surface_f": to_f(t[0]), "surface_c": round(t[0], 1), "bottom_f": to_f(t[-1]),
           "profile": [[round(p[0] * FT, 1), to_f(p[1]), None if p[2] is None else round(p[2], 1)] for p in cast["pts"]],
           "layer": thermal(z, t)}
    day = dt.timedelta(hours=24)
    lines = sorted(line["steepest_ft"] for c in full if cast["start"] - day <= c["start"] <= cast["start"]
                   for line in [thermal([p[0] for p in c["pts"]], [p[1] for p in c["pts"]])] if line)
    if len(lines) >= 2:
        rec["range_24h_ft"] = [lines[0], lines[-1]]
    return rec


def reusable(old, buoy, now):
    """Reject older collector formats and damaged or future-dated cache records."""
    try:
        if (old.get("profile_version") != PROFILE_VERSION or old.get("status") != "ok"
                or old.get("interval_method") != INTERVAL_METHOD or old.get("buoy") != buoy):
            return False
        json.dumps(old, allow_nan=False)
        if not complete([row[0] / FT for row in old["profile"]], buoy):
            return False
        if old["layer"] is not None:
            a, b = old["layer"]["band_ft"]
            if not old["profile"][0][0] + 0.5 < a < b < old["profile"][-1][0] - 0.5:
                return False
        return (dt.datetime.fromisoformat(old["observed_utc"]) <=
                dt.datetime.fromisoformat(old["checked_utc"]) <= now)
    except (AttributeError, KeyError, IndexError, TypeError, ValueError, OverflowError):
        return False


def main():
    now = dt.datetime.now(dt.timezone.utc).replace(microsecond=0)
    with open(BUOYS, newline="", encoding="utf-8") as fh:
        rows = list(csv.DictReader(fh))
    prev = {}
    if os.path.exists(OUT):  # pages.yml restores the last run's file from the CI cache
        try:
            with open(OUT, encoding="utf-8") as fh:
                prior = json.load(fh)
                if isinstance(prior, dict) and isinstance(prior.get("lakes"), dict):
                    prev = prior["lakes"]
        except (OSError, ValueError):
            prev = {}
    out = {"generated_utc": zulu(now), "status": "ok", "source_url": BASE, "license": LICENSE,
           "note": "One provisional buoy cast per lake. Cooling intervals are local estimates. A null layer means no supported interval.",
           "lakes": {}}
    for r in rows:
        wid, buoy = r["water_id"].strip(), r["buoy"].strip()
        rec = {"name": r["name"], "buoy": buoy, "page_url": r["source_url"]}
        old = prev.get(wid) or {}
        if not reusable(old, buoy, now):
            old = {}
        hour_old = bool(old.get("checked_utc")) and now - dt.datetime.fromisoformat(old["checked_utc"]) < dt.timedelta(hours=1)
        try:
            label = latest_cast(buoy)
            if old.get("status") == "ok" and label and old.get("cast_label") == label and (hour_old or not old.get("behind")):
                rec.update(old)  # same cast as the last run: nothing new to download
            elif not label and old.get("checked_utc") and now - dt.datetime.fromisoformat(old["checked_utc"]) < dt.timedelta(hours=2):
                rec.update(old)  # the county page shows no cast: look again at most every 2 h
            else:
                when = dt.datetime.strptime(label, "%m/%d/%Y %I:%M:%S %p") if label else now.astimezone(PST)
                first = when.month
                if not label and when.day <= 3:  # no cast time to go by: the latest cast may be last month's
                    first = 1 if when.month == 1 else when.month - 1
                year = when.year if first <= when.month else when.year - 1
                rec.update(lake_record(download(buoy, year, first, when.month), label, buoy, now), checked_utc=zulu(now))
        except Exception as exc:  # fail closed, say why
            rec.update({"status": "unavailable", "error": f"{type(exc).__name__}: {exc}"[:200]})
        if rec.get("status") == "ok":
            rec["age_hours"] = round((now - dt.datetime.fromisoformat(rec["observed_utc"])).total_seconds() / 3600, 1)
        out["lakes"][wid] = rec
    if not any(v.get("status") == "ok" for v in out["lakes"].values()):
        out["status"] = "unavailable"
        out["error"] = "no lake profile could be read"
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as fh:
        json.dump(out, fh, indent=1, allow_nan=False)
    ok = sum(1 for v in out["lakes"].values() if v.get("status") == "ok")
    print(f"lake_profiles: {ok}/{len(rows)} lakes ok -> {os.path.relpath(OUT, ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
