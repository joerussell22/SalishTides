#!/usr/bin/env python3
"""Validate rigs, knots and lures (data/rigs/<id>.json) and merge them into
site/data/rigs.json for the Rigs & knots screen (site/rigs.js).

Checks (see data/rigs/SCHEMA.md), per item:
  - required fields present and the right type: id (matches file name), kind
    (rig | knot | lure), name, for, water (salt | river | lake), level
    (beginner | intermediate | pro), one_line, parts, diagram, steps, sources
  - the diagram and every step SVG exist under site/
  - steps are numbered 1..N and each has text and an svg (step count == SVGs)
  - every id in "knots" is a knot item that exists
  - every tip cites a source number listed in "sources", and every source has
    an http(s) url and a title
  - with --strict, every printed number cites a quoted source line
    (scripts/claimcheck.py; check_data.py runs the same gate in CI)
An item that fails is left out of rigs.json with a warning (the deploy never
blocks on one bad drawing). With --strict any problem exits 1 (use locally
and in review).

Usage: python3 scripts/build_rigs.py [--strict] [--src DIR] [--out FILE]
"""
import argparse
import datetime
import glob
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = os.path.join(ROOT, "site")
KINDS = {"rig", "knot", "lure"}
WATERS = {"salt", "river", "lake"}
LEVELS = {"beginner", "intermediate", "pro"}
STR = ["id", "kind", "name", "level", "one_line", "diagram"]
LISTS = ["for", "water", "parts", "steps", "sources"]


def is_url(u):
    return isinstance(u, str) and (u.startswith("https://") or u.startswith("http://"))


def svg_ok(rel):
    # Paths are relative to site/ ("rigs/x.svg"); no climbing out of it.
    if not isinstance(rel, str) or not rel.endswith(".svg") or rel.startswith("/") or ".." in rel:
        return False
    return os.path.isfile(os.path.join(SITE, rel))


def check(item, fname):
    """Return a list of problems for one item (empty = good)."""
    p = []
    for k in STR:
        if not isinstance(item.get(k), str) or not item.get(k).strip():
            p.append(f"missing or empty {k!r}")
    for k in LISTS:
        if not isinstance(item.get(k), list) or not item.get(k):
            p.append(f"missing or empty list {k!r}")
    if p:
        return p
    if item["id"] != os.path.splitext(os.path.basename(fname))[0]:
        p.append(f"id {item['id']!r} does not match file name")
    if item["kind"] not in KINDS:
        p.append(f"kind {item['kind']!r} not one of {sorted(KINDS)}")
    if item["level"] not in LEVELS:
        p.append(f"level {item['level']!r} not one of {sorted(LEVELS)}")
    bad_w = [w for w in item["water"] if w not in WATERS]
    if bad_w:
        p.append(f"unknown water {bad_w}")
    if not all(isinstance(s, str) and s for s in item["for"]):
        p.append("'for' must be species ids")
    for i, part in enumerate(item["parts"]):
        if not isinstance(part, dict) or not part.get("name"):
            p.append(f"part {i + 1} has no name")
    if not svg_ok(item["diagram"]):
        p.append(f"diagram {item['diagram']!r} not found under site/")
    for i, st in enumerate(item["steps"]):
        if not isinstance(st, dict):
            p.append(f"step {i + 1} is not an object")
            continue
        if st.get("n") != i + 1:
            p.append(f"step {i + 1} is numbered {st.get('n')!r}")
        if not isinstance(st.get("text"), str) or not st["text"].strip():
            p.append(f"step {i + 1} has no text")
        if not st.get("svg"):
            p.append(f"step {i + 1} has no svg (step count must equal step drawings)")
        elif not svg_ok(st["svg"]):
            p.append(f"step {i + 1} svg {st['svg']!r} not found under site/")
    nums = set()
    for s in item["sources"]:
        if not isinstance(s, dict) or not isinstance(s.get("n"), int):
            p.append("source without a number")
            continue
        if s["n"] in nums:
            p.append(f"source {s['n']} listed twice")
        nums.add(s["n"])
        if not is_url(s.get("url")):
            p.append(f"source {s['n']} has no http(s) url")
        if not s.get("title"):
            p.append(f"source {s['n']} has no title")
    for i, t in enumerate(item.get("tips") or []):
        if not isinstance(t, dict) or not t.get("text"):
            p.append(f"tip {i + 1} has no text")
            continue
        src = t.get("source")
        srcs = src if isinstance(src, list) else [src]
        if not srcs or any(s not in nums for s in srcs):
            p.append(f"tip {i + 1} cites unknown source {src!r}")
    if not isinstance(item.get("knots", []), list):
        p.append("'knots' must be a list")
    return p


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--src", default=os.path.join(ROOT, "data", "rigs"))
    ap.add_argument("--out", default=os.path.join(SITE, "data", "rigs.json"))
    ap.add_argument("--strict", action="store_true", help="exit 1 on any problem")
    a = ap.parse_args()

    raw, problems = {}, 0
    for f in sorted(glob.glob(os.path.join(a.src, "*.json"))):
        try:
            with open(f, encoding="utf-8") as fh:
                raw[f] = json.load(fh)
        except (OSError, ValueError) as e:
            print(f"build_rigs: WARN {os.path.basename(f)}: unreadable ({e}), skipped", file=sys.stderr)
            problems += 1
    good = {}
    for f, item in raw.items():
        p = check(item, f) if isinstance(item, dict) else ["not an object"]
        if p:
            problems += len(p)
            for msg in p:
                print(f"build_rigs: WARN {os.path.basename(f)}: {msg}", file=sys.stderr)
            print(f"build_rigs: WARN {os.path.basename(f)}: left out", file=sys.stderr)
            continue
        good[item["id"]] = item
    # Knot links must point at a knot that made it in.
    for item in list(good.values()):
        for k in item.get("knots") or []:
            if k not in good or good[k]["kind"] != "knot":
                problems += 1
                print(f"build_rigs: WARN {item['id']}: knot {k!r} does not exist, link dropped", file=sys.stderr)
        item["knots"] = [k for k in item.get("knots") or [] if k in good and good[k]["kind"] == "knot" and k != item["id"]]

    # Number claims (quote, calc) are review data checked by scripts/claimcheck.py;
    # the app shows the sources list, so leave them out of the shipped JSON.
    for item in good.values():
        for row in (item.get("parts") or []) + (item.get("steps") or []) + (item.get("tips") or []):
            row.pop("quote", None)
            row.pop("calc", None)
    if a.strict:
        import claimcheck
        for msg in claimcheck.check_all(a.src):
            problems += 1
            print(f"build_rigs: WARN {msg}", file=sys.stderr)

    order = {"knot": 0, "rig": 1, "lure": 1}
    lv = {"beginner": 0, "intermediate": 1, "pro": 2}
    items = sorted(good.values(), key=lambda i: (order[i["kind"]], lv[i["level"]], i["name"].lower()))
    doc = {"generated": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
           "count": len(items), "items": items}
    os.makedirs(os.path.dirname(a.out), exist_ok=True)
    with open(a.out, "w", encoding="utf-8") as fh:
        json.dump(doc, fh, ensure_ascii=False, separators=(",", ":"))
    kinds = {}
    for i in items:
        kinds[i["kind"]] = kinds.get(i["kind"], 0) + 1
    print(f"build_rigs: wrote {len(items)} items {kinds} to {os.path.relpath(a.out, ROOT)}"
          + (f" ({problems} problem(s))" if problems else ""))
    return 1 if (a.strict and problems) else 0


if __name__ == "__main__":
    sys.exit(main())
