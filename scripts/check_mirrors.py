#!/usr/bin/env python3
"""Mirrors: a fact that is written down more than once.

Some facts are copied out of a sourced table into a constant another file needs before that table loads (a
name the What's hot cards and the search show), or into a second language (a map centre the page and the
collector must agree on; a test a second page repeats). A copy drifts. Marine Area 8-1 was "Deception Pass,
Hope Island, and Skagit Bay" on the rules page, "Deception Pass and Skagit Bay" on the What's hot cards,
"Deception Pass Hope Island Skagit Bay" in search and "Skagit Bay" on the catch reports.

Each mirror names its source (the table that carries a source_url) and its copies. A copy that differs fails
the build, and so does a copy that can no longer be found: a renamed constant must come back here, not slip
out of the check. An area a copy has but the source does not is not checked, and the PASS line says so.
Run by check_repo.py; alone: python3 scripts/check_mirrors.py
"""
import csv
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
NUM = r"(-?\d+(?:\.\d+)?)"


def text_at(root, rel):
    """A file's text; `rel` is a repo path written with slashes, on any system."""
    with open(os.path.join(root, *rel.split("/")), encoding="utf-8") as fh:
        return fh.read()


def one(pattern, text):
    """The pattern's capture groups in `text`, or None when it is not there exactly once.
    Always a tuple, for a one-group pattern too: a bare string would read as its first character downstream."""
    hits = re.findall(pattern, text, re.S)
    if len(hits) != 1:
        return None
    return hits[0] if isinstance(hits[0], tuple) else (hits[0],)


def number(pattern, text):
    hit = one(pattern, text)
    return float(hit[0]) if hit else None


def function_body(name, text):
    """One two-space-indented function of an IIFE, from its line to the next function or var at that indent."""
    m = re.search(r"^  function %s\(.*?(?=^  (?:function|var) )" % re.escape(name), text, re.S | re.M)
    return m.group(0) if m else None


def js_table(name, text):
    """{"key": "value"} pairs of `var <name> = {...};`."""
    m = re.search(r"\b%s\s*=\s*\{(.*?)\};" % re.escape(name), text, re.S)
    pairs = re.findall(r'"([0-9A-Za-z-]+)"\s*:\s*"([^"]*)"', m.group(1)) if m else []
    return dict(pairs) or None


def py_table(name, text):
    """{"key": "value"} pairs of a Python `<NAME> = {` ... `}` literal."""
    m = re.search(r"^%s\s*=\s*\{(.*?)^\}" % re.escape(name), text, re.S | re.M)
    pairs = re.findall(r'"([0-9A-Za-z-]+)"\s*:\s*"([^"]*)"', m.group(1)) if m else []
    return dict(pairs) or None


def csv_table(text):
    """area -> name from data/marine_areas.csv, where every row names the WDFW page that prints its name."""
    table = {r["area_id"]: r["name"] for r in csv.DictReader(text.splitlines()) if r.get("area_id")}
    return table or None


def geojson_table(text):
    """area -> name from the committed WDFW Marine Areas file (the WDFW ArcGIS layer's own spelling)."""
    try:
        table = {f["properties"]["area"]: f["properties"]["name"] for f in json.loads(text)["features"]}
    except (KeyError, TypeError, ValueError):
        return None
    return table or None


def units_table(text):
    """area -> name from units.json's marine_area units."""
    try:
        table = {u["marine_area"]: u["name"] for u in json.loads(text)["units"] if u.get("kind") == "marine_area"}
    except (KeyError, TypeError, ValueError):
        return None
    return table or None


def map_centre_js(text):
    """app.js writes the centre [lon, lat]; every mirror here speaks (lat, lon)."""
    hit = one(r"center:\s*\[%s,\s*%s\]" % (NUM, NUM), text)
    return (float(hit[1]), float(hit[0])) if hit else None


def hours_js(name, unit, text):
    return (lambda h: h and (h,))(number(r"%s = %s \* %s\b" % (re.escape(name), NUM, unit), text))


def nm_js(text):
    return (lambda v: v and (v,))(number(r"\bWIND_MAX_NM = %s\b" % NUM, text))


def nm_py(text):
    return (lambda v: v and (v,))(number(r"(?m)^EDGE_NM = %s\b" % NUM, text))


def area_sort(area):
    return [int(x) for x in area.split("-")]


def list_areas(areas):
    return ", ".join(sorted(areas, key=area_sort))


# name; source (file, reader); copies (file, reader); how to read the comparison
MIRRORS = [
    ("Marine Area names",
     ("data/marine_areas.csv", csv_table),
     [("site/today.js", lambda t: js_table("AREA_NAMES", t)),
      ("site/discover.js", lambda t: js_table("AREA", t)),
      ("scripts/check_search.py", lambda t: py_table("AREA", t)),
      ("site/reports.js", lambda t: js_table("AREA", t)),
      ("site/places.js", lambda t: js_table("AREA", t)),
      ("data/units/units.json", units_table),
      ("site/data/marine_areas.geojson", geojson_table)],
     "table"),
    ("the live map's opening centre, which makes Home's water the map's home water",
     ("site/app.js", map_centre_js),
     [("scripts/fetch_boot.py", lambda t: (lambda h: h and (float(h[0]), float(h[1])))(one(r"HOME_CENTRE = \(%s, %s\)" % (NUM, NUM), t))),
      ("site/map-start.js", map_centre_js)],
     "value"),
    ("boot.json's freshness window in hours",
     ("site/app.js", lambda t: hours_js("BOOT_MAX_AGE", "3600000", t)),
     [("site/home.js", lambda t: hours_js("STALE", "HOUR", t))],
     "value"),
    ("how far a wind station may be from a place: the page picks within it, the station builder lists within it",
     ("site/weather.js", nm_js),
     [("scripts/build_live_stations.py", nm_py)],
     "value"),
]


def read_source(root, spec):
    """(label, source file, the source's value) for a mirror; the value is None when the file is missing or cannot be read as this table."""
    label, (src_file, src_read), copies, how = spec
    try:
        return label, src_file, src_read(text_at(root, src_file))
    except OSError:
        return label, src_file, False  # False, not None: the file is not there at all


def compare(root, spec):
    label, src_file, want = read_source(root, spec)
    if want is False:
        return [f"{label}: cannot read {src_file}"]
    if want is None:
        return [f"{label}: cannot read it from {src_file} (the source changed: update scripts/check_mirrors.py)"]
    problems = []
    for copy_file, copy_read in spec[2]:
        try:
            got = copy_read(text_at(root, copy_file))
        except OSError:
            problems.append(f"{label}: cannot read {copy_file}")
            continue
        if not got:
            problems.append(f"{label}: cannot find the copy in {copy_file} (a constant was renamed or moved: update scripts/check_mirrors.py)")
            continue
        if spec[3] == "table":
            for area in sorted(set(got) & set(want), key=area_sort):
                if got[area] != want[area]:
                    problems.append(f"{label}: area {area} is {want[area]!r} in {src_file} but {got[area]!r} in {copy_file}")
        elif tuple(got) != tuple(want):
            problems.append(f"{label}: {src_file} says {tuple(want)} but {copy_file} says {tuple(got)}")
    return problems


def unchecked(root, spec):
    """For a table mirror, the areas each copy has that the source does not: nothing checks those names."""
    if spec[3] != "table":
        return []
    label, src_file, want = read_source(root, spec)
    if not want:
        return []
    notes = []
    for copy_file, copy_read in spec[2]:
        try:
            got = copy_read(text_at(root, copy_file)) or {}
        except OSError:
            continue
        rest = set(got) - set(want)
        if rest:
            notes.append(f"{label}: {copy_file} also has area(s) {list_areas(rest)}; {src_file} has no row for them, so their names are not checked")
    return notes


# Retired copies: facts that now have ONE source, so no page may keep its own copy again.
# The slack window was copied as "N minutes around NOAA's slack time" / "under N kt" into app.js and home.js
# (an uncited rule). Since AO-029.1 §3 / #187 every reader takes the window from the feed's own
# win_start_utc / win_end_utc (scripts/test_slack_window.mjs). A page that re-derives it fails here.
RETIRED = [
    ("the slack window (one source: the feed's win_start_utc / win_end_utc, #187)",
     [r"\bSLACK_KT\s*=", r"\bNEAR_SLACK\s*=", r"time_utc\)\s*-\s*now\s*<\s*\d", r"now\s*-\s*Date\.parse\([^)]*time_utc\)\s*<\s*\d"]),
]


def retired(root=ROOT):
    problems = []
    site = os.path.join(root, "site")
    for dirpath, _, files in os.walk(site):
        for name in sorted(files):
            if not name.endswith(".js") or name == "sw.js":
                continue
            path = os.path.join(dirpath, name)
            rel = os.path.relpath(path, root).replace(os.sep, "/")
            with open(path, encoding="utf-8", errors="replace") as fh:
                text = fh.read()
            for label, pats in RETIRED:
                for pat in pats:
                    m = re.search(pat, text)
                    if m:
                        problems.append(f"{label}: {rel} keeps its own copy again ({m.group(0)!r}); read the single source instead")
    return problems


def run(root=ROOT):
    problems = []
    for spec in MIRRORS:
        problems += compare(root, spec)
    return problems + retired(root)


def main():
    problems, notes = run(), [n for spec in MIRRORS for n in unchecked(ROOT, spec)]
    if problems:
        print("check_mirrors: FAIL")
        for p in problems:
            print("  -", p)
        return 1
    print(f"check_mirrors: PASS ({len(MIRRORS)} mirrors, {len(RETIRED)} retired copy kept out)")
    for n in notes:
        print("  · " + n)
    return 0


if __name__ == "__main__":
    sys.exit(main())
