#!/usr/bin/env python3
"""Validate data/runs.json (the salmon run calendar) and data/waters/*.json run units,
and copy data/runs.json to site/data/runs.json.

Checks: unique stable ids, species ids, months 1-12 (each once), strength 1-3,
non-empty where/path/text, normalized units[] against data/units/units.json,
odd_years_only bool + year_parity consistency, >=1 source with an https URL.
Usage: python3 scripts/check_runs.py [--no-copy]
Merging new runs (e.g. from another research pass): append to "runs" with a new
id; never reuse or rename an id. Exit 1 on any problem.
"""
import glob
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "data", "runs.json")
OUT = os.path.join(ROOT, "site", "data", "runs.json")
UNITS_PATH = os.path.join(ROOT, "data", "units", "units.json")
WATERS_GLOB = os.path.join(ROOT, "data", "waters", "*.json")
SPECIES = {"chinook", "coho", "pink", "chum", "sockeye"}
KINDS = {"agency", "guide", "magazine", "forum"}
PARITIES = {"any", "odd", "even"}
UNIT_ID_RE = re.compile(r"^(group|ma|pier|mpa|water|dfo):[a-z0-9-]+(?:/[a-z0-9-]+)?(?:#[a-z0-9-]+)?$")


def load_unit_ids():
    if not os.path.exists(UNITS_PATH):
        return None
    with open(UNITS_PATH, encoding="utf-8") as fh:
        doc = json.load(fh)
    return {u["id"] for u in doc.get("units", []) if isinstance(u, dict) and isinstance(u.get("id"), str)}


def check_units_field(label, r, valid_units):
    p = []
    units = r.get("units")
    if not isinstance(units, list) or not units or not all(isinstance(u, str) and u for u in units):
        return [f"{label}: units must be a non-empty list of unit id strings"]
    seen = set()
    for u in units:
        if u in seen:
            p.append(f"{label}: duplicate unit id {u!r}")
            continue
        seen.add(u)
        if not UNIT_ID_RE.match(u):
            p.append(f"{label}: invalid unit id grammar {u!r}")
        elif valid_units is not None and u not in valid_units:
            p.append(f"{label}: unit id {u!r} not found in data/units/units.json")
    return p


def check_parity_field(label, r):
    p = []
    odd = r.get("odd_years_only")
    yp = r.get("year_parity")
    if yp is not None:
        if yp not in PARITIES:
            p.append(f"{label}: year_parity must be one of {sorted(PARITIES)} (got {yp!r})")
        elif isinstance(odd, bool):
            if odd and yp != "odd":
                p.append(f"{label}: odd_years_only=true conflicts with year_parity={yp!r}")
            elif not odd and yp == "odd":
                p.append(f"{label}: odd_years_only=false conflicts with year_parity='odd'")
    return p


def check(doc, valid_units=None):
    p = []
    if valid_units is None:
        valid_units = load_unit_ids()
    if valid_units is None:
        p.append("missing data/units/units.json registry")
    if not isinstance(doc.get("runs"), list) or not doc["runs"]:
        return ["runs must be a non-empty list"]
    if "check WDFW" not in doc.get("note", ""):
        p.append("top-level note must tell readers to check WDFW")
    seen = set()
    for i, r in enumerate(doc["runs"]):
        rid = r.get("id") or f"#{i}"
        if not isinstance(r.get("id"), str) or not r["id"]:
            p.append(f"{rid}: missing id")
        elif r["id"] in seen:
            p.append(f"{rid}: duplicate id")
        seen.add(rid)
        if r.get("species") not in SPECIES:
            p.append(f"{rid}: species must be one of {sorted(SPECIES)}")
        for f in ("name", "path", "text"):
            if not isinstance(r.get(f), str) or not r[f].strip():
                p.append(f"{rid}: {f} must be a non-empty string")
        if not isinstance(r.get("where"), list) or not r["where"] or not all(isinstance(w, str) and w for w in r["where"]):
            p.append(f"{rid}: where must be a non-empty list of strings")
        p += check_units_field(rid, r, valid_units)
        if not isinstance(r.get("odd_years_only"), bool):
            p.append(f"{rid}: odd_years_only must be true/false")
        if "year_parity" not in r:
            p.append(f"{rid}: missing year_parity")
        p += check_parity_field(rid, r)
        ms = r.get("months")
        if not isinstance(ms, list) or not ms:
            p.append(f"{rid}: months must be a non-empty list")
        else:
            got = set()
            for m in ms:
                if not isinstance(m, dict) or not isinstance(m.get("m"), int) or not 1 <= m["m"] <= 12:
                    p.append(f"{rid}: month {m!r} must have m in 1..12")
                    continue
                if m["m"] in got:
                    p.append(f"{rid}: month {m['m']} listed twice")
                got.add(m["m"])
                if not isinstance(m.get("s"), int) or not 1 <= m["s"] <= 3:
                    p.append(f"{rid}: month {m['m']} strength must be 1..3")
        srcs = r.get("sources")
        if not isinstance(srcs, list) or not srcs:
            p.append(f"{rid}: needs at least one source")
        else:
            for s in srcs:
                if not isinstance(s, dict) or not str(s.get("url", "")).startswith("https://") or not s.get("title"):
                    p.append(f"{rid}: source {s!r} needs a title and an https url")
                elif s.get("kind") not in KINDS:
                    p.append(f"{rid}: source kind must be one of {sorted(KINDS)}")
                elif s["kind"] == "forum" and "angler consensus" not in r.get("text", "").lower():
                    p.append(f"{rid}: forum sources must be called 'angler consensus' in text")
    return p


def check_water_runs(valid_units=None):
    p = []
    if valid_units is None:
        valid_units = load_unit_ids()
    water_files = sorted(glob.glob(WATERS_GLOB))
    run_count = 0
    for wp in water_files:
        rel = os.path.relpath(wp, ROOT)
        with open(wp, encoding="utf-8") as fh:
            w = json.load(fh)
        for i, r in enumerate(w.get("runs") or []):
            run_count += 1
            label = f"{rel}:{r.get('id') or f'#{i}'}"
            p += check_units_field(label, r, valid_units)
            p += check_parity_field(label, r)
    return p, len(water_files), run_count


def validate_only():
    valid_units = load_unit_ids()
    with open(SRC, encoding="utf-8") as fh:
        doc = json.load(fh)
    problems = check(doc, valid_units)
    w_problems, w_files, w_runs = check_water_runs(valid_units)
    problems += w_problems
    if problems:
        print("check_runs: FAIL")
        for x in problems:
            print("  -", x)
        return 1, doc
    n = len({s["url"] for r in doc["runs"] for s in r["sources"]})
    print(f"check_runs: PASS ({len(doc['runs'])} runs, {w_runs} water runs across {w_files} waters, {n} sources)")
    return 0, doc


def main():
    rc, doc = validate_only()
    if rc != 0:
        return rc
    if "--no-copy" not in sys.argv:
        os.makedirs(os.path.dirname(OUT), exist_ok=True)
        with open(OUT + ".tmp", "w", encoding="utf-8") as fh:
            json.dump(doc, fh, ensure_ascii=False, separators=(",", ":"))
        os.replace(OUT + ".tmp", OUT)
    return 0


if __name__ == "__main__":
    sys.exit(main())
