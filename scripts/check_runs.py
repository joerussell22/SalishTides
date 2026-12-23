#!/usr/bin/env python3
"""Validate data/runs.json (the salmon run calendar) and copy it to site/data/runs.json.

Checks: unique stable ids, species ids, months 1-12 (each once), strength 1-3,
non-empty where/path/text, odd_years_only bool, >=1 source with an https URL.
Usage: python3 scripts/check_runs.py [--no-copy]
Merging new runs (e.g. from another research pass): append to "runs" with a new
id; never reuse or rename an id. Exit 1 on any problem.
"""
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "data", "runs.json")
OUT = os.path.join(ROOT, "site", "data", "runs.json")
SPECIES = {"chinook", "coho", "pink", "chum", "sockeye"}
KINDS = {"agency", "guide", "magazine", "forum"}


def check(doc):
    p = []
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
        if not isinstance(r.get("odd_years_only"), bool):
            p.append(f"{rid}: odd_years_only must be true/false")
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


def main():
    with open(SRC, encoding="utf-8") as fh:
        doc = json.load(fh)
    problems = check(doc)
    if problems:
        print("check_runs: FAIL")
        for x in problems:
            print("  -", x)
        return 1
    if "--no-copy" not in sys.argv:
        os.makedirs(os.path.dirname(OUT), exist_ok=True)
        with open(OUT + ".tmp", "w", encoding="utf-8") as fh:
            json.dump(doc, fh, ensure_ascii=False, separators=(",", ":"))
        os.replace(OUT + ".tmp", OUT)
    n = len({s["url"] for r in doc["runs"] for s in r["sources"]})
    print(f"check_runs: PASS ({len(doc['runs'])} runs, {n} sources)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
