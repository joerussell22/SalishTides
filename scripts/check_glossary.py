#!/usr/bin/env python3
"""Fail the build when a local term is printed without a source, on the wrong
fish, in the wrong season, or when a name the project made up is offered as a
local name.

Source of truth: data/glossary.json. Checks:
  1. Every entry is well formed. A 'sourced' entry has at least one source with
     an https url and a word-for-word quote. 'unverified' entries are listed,
     never treated as checked.
  2. Every nickname a species guide prints (data/species/*.json `also_called`
     and the bracket in `name`, e.g. "Coho (silver)") has a glossary entry that
     names that species. A nickname tied to another fish fails.
  3. Season terms: a run in data/runs.json whose id or name uses a term with
     `season_months` (blackmouth) may only list months inside that season, and
     so may any hotspot species_calendar entry that points at such a run.
  4. A project name (`invented: true`) never appears as a species nickname, a
     hotspot local_alias, or a data/place_aliases.csv alias.

Exit 1 on any problem. Run: python3 scripts/check_glossary.py
"""
import csv
import glob
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
KINDS = {"species_nickname", "technique", "gear", "place", "project_name"}
STATUSES = {"sourced", "unverified", "project"}


def norm(s):
    return re.sub(r"\s+", " ", (s or "").strip().lower())


def load(rel):
    with open(os.path.join(ROOT, rel), encoding="utf-8") as f:
        return json.load(f)


def index(terms):
    idx = {}
    for t in terms:
        for name in [t.get("term")] + list(t.get("variants") or []):
            if name:
                idx.setdefault(norm(name), []).append(t)
    return idx


def check_entries(terms):
    problems, unverified = [], []
    for i, t in enumerate(terms):
        where = "glossary.terms[%d] %r" % (i, t.get("term"))
        if not t.get("term"):
            problems.append(where + ": missing term")
        if t.get("kind") not in KINDS:
            problems.append(where + ": kind must be one of " + ", ".join(sorted(KINDS)))
        st = t.get("status")
        if st not in STATUSES:
            problems.append(where + ": status must be one of " + ", ".join(sorted(STATUSES)))
        if t.get("kind") == "project_name" and not t.get("invented"):
            problems.append(where + ": a project_name must say invented: true")
        if t.get("invented") and st != "project":
            problems.append(where + ": an invented name must have status 'project', never 'sourced'")
        if t.get("kind") in ("species_nickname", "technique") and not t.get("species"):
            problems.append(where + ": say which species the term belongs to")
        if st == "sourced":
            srcs = t.get("sources") or []
            ok = [s for s in srcs if str(s.get("url", "")).startswith("https://") and (s.get("quote") or "").strip()]
            if not ok:
                problems.append(where + ": 'sourced' needs at least one https url with a word-for-word quote")
        if st == "unverified":
            unverified.append(t.get("term"))
        sm = t.get("season_months")
        if sm is not None and (not isinstance(sm, list) or not sm or any(not isinstance(m, int) or not 1 <= m <= 12 for m in sm)):
            problems.append(where + ": season_months must be a list of months 1-12")
    return problems, unverified


def species_nicknames(doc):
    out = []
    for a in doc.get("also_called") or []:
        out.append(a)
    # "Coho (silver)" prints a nickname; "Bass (largemouth & smallmouth)" names kinds, not a nickname.
    m = re.search(r"\(([^)]+)\)", doc.get("name") or "")
    if m and not re.search(r"[&,]| and ", m.group(1)):
        out.append(m.group(1))
    # "blackmouth (resident winter Chinook)" -> "blackmouth"
    return [re.sub(r"\s*\(.*\)\s*$", "", x).strip() for x in out if x and x.strip()]


def check_species(idx, species_docs):
    problems = []
    for sid, doc in species_docs.items():
        for nick in species_nicknames(doc):
            hits = idx.get(norm(nick), [])
            if not hits:
                problems.append("data/species/%s.json: prints nickname %r with no entry in data/glossary.json" % (sid, nick))
                continue
            if not any(sid in (t.get("species") or []) for t in hits):
                owners = sorted({s for t in hits for s in (t.get("species") or [])})
                problems.append("data/species/%s.json: nickname %r belongs to %s in data/glossary.json, not %s" % (sid, nick, ", ".join(owners) or "no fish", sid))
            if any(t.get("invented") for t in hits):
                problems.append("data/species/%s.json: %r is a SalishTides name, not a local nickname" % (sid, nick))
    return problems


def season_terms(terms):
    return [(norm(n), set(t["season_months"]), t["term"]) for t in terms if t.get("season_months")
            for n in [t["term"]] + list(t.get("variants") or [])]


def run_months(run):
    return [m.get("m") for m in run.get("months") or [] if (m.get("s") or 0) > 0]


def check_seasons(terms, runs, hotspots):
    problems = []
    rules = season_terms(terms)
    seasonal_runs = {}
    for r in runs:
        label = norm((r.get("id") or "").replace("-", " ") + " " + (r.get("name") or ""))
        for name, months, term in rules:
            if re.search(r"\b" + re.escape(name) + r"\b", label):
                seasonal_runs[r.get("id")] = (months, term)
                bad = sorted(set(run_months(r)) - months)
                if bad:
                    problems.append("data/runs.json run %r uses %r but lists months %s, outside its season %s" % (r.get("id"), term, bad, sorted(months)))
    for rel, h in hotspots:
        stack = [h]
        while stack:
            o = stack.pop()
            for c in o.get("species_calendar") or []:
                rid = c.get("run")
                if rid in seasonal_runs:
                    months, term = seasonal_runs[rid]
                    bad = sorted(set(c.get("months") or []) - months)
                    if bad:
                        problems.append("%s %s: species_calendar run %r (%s) lists months %s, outside %s" % (rel, o.get("spot_id"), rid, term, bad, sorted(months)))
            stack.extend(o.get("sub_holes") or [])
    return problems


def check_invented(terms, hotspots, place_alias_rows):
    problems = []
    invented = {norm(n): t["term"] for t in terms if t.get("invented") for n in [t["term"]] + list(t.get("variants") or [])}
    for rel, h in hotspots:
        stack = [h]
        while stack:
            o = stack.pop()
            for a in o.get("local_aliases") or []:
                if norm(a) in invented:
                    problems.append("%s %s: local_alias %r is a SalishTides name, not a local name" % (rel, o.get("spot_id"), a))
            stack.extend(o.get("sub_holes") or [])
    for row in place_alias_rows:
        if norm(row.get("alias")) in invented:
            problems.append("data/place_aliases.csv: alias %r is a SalishTides name, not a local name" % row.get("alias"))
    return problems


def run_checks(glossary, species_docs, runs, hotspots, place_alias_rows):
    terms = glossary.get("terms") or []
    problems, unverified = check_entries(terms)
    idx = index(terms)
    problems += check_species(idx, species_docs)
    problems += check_seasons(terms, runs, hotspots)
    problems += check_invented(terms, hotspots, place_alias_rows)
    return problems, unverified


def main():
    glossary = load("data/glossary.json")
    species_docs = {}
    for p in sorted(glob.glob(os.path.join(ROOT, "data", "species", "*.json"))):
        d = json.load(open(p, encoding="utf-8"))
        species_docs[d.get("id") or os.path.basename(p)[:-5]] = d
    runs = load("data/runs.json").get("runs") or []
    hotspots = []
    for p in sorted(glob.glob(os.path.join(ROOT, "data", "hotspots", "*.json"))):
        hotspots.append((os.path.relpath(p, ROOT), json.load(open(p, encoding="utf-8"))))
    rows = []
    pa = os.path.join(ROOT, "data", "place_aliases.csv")
    if os.path.exists(pa):
        rows = list(csv.DictReader(open(pa, encoding="utf-8")))
    problems, unverified = run_checks(glossary, species_docs, runs, hotspots, rows)
    if unverified:
        print("check_glossary: printed but UNVERIFIED (no citable page yet): " + ", ".join(unverified))
    if problems:
        for p in problems:
            print("check_glossary: FAIL " + p)
        sys.exit(1)
    print("check_glossary: PASS (%d terms, %d species, %d runs, %d hotspot files)" % (len(glossary.get("terms") or []), len(species_docs), len(runs), len(hotspots)))


if __name__ == "__main__":
    main()
