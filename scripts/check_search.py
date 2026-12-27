#!/usr/bin/env python3
"""Search matching checks for SalishTides.

Loads site/search-match.js in Node when available, otherwise mirrors the same
ranking in Python. Confirms multi-word place queries, verified aliases, and
crab/squid WDFW link rows. Exit 1 on any problem.
Run: python3 scripts/check_search.py
"""
import csv
import json
import math
import os
import shutil
import subprocess
import sys
import unicodedata

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MATCH_JS = os.path.join(ROOT, "site", "search-match.js")
PLACES = os.path.join(ROOT, "site", "data", "places.geojson")
SEARCH = os.path.join(ROOT, "site", "data", "search.json")
ALIASES = os.path.join(ROOT, "data", "place_aliases.csv")

KIND = {
    "launch": "Boat launch launch",
    "pier": "Fishing pier pier",
    "beach": "Public beach beach",
}
# The same table discover.js builds its search text from: WDFW's own Marine Area names, as the WDFW pages that
# data/marine_areas.csv cites print them. scripts/check_mirrors.py fails the build if this copy or discover.js's drifts.
AREA = {
    "5": "Sekiu and Pillar Point",
    "6": "East Juan de Fuca Strait",
    "7": "San Juan Islands",
    "8-1": "Deception Pass, Hope Island, and Skagit Bay",
    "8-2": "Ports Susan and Gardner",
    "9": "Admiralty Inlet",
    "10": "Seattle-Bremerton Area",
    "11": "Tacoma-Vashon Island",
    "12": "Hood Canal",
    "13": "South Puget Sound",
}


def py_norm(s):
    s = "" if s is None else str(s)
    s = unicodedata.normalize("NFD", s.lower())
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    out = []
    for ch in s:
        out.append(ch if ch.isalnum() else " ")
    return " ".join("".join(out).split())


def py_score(q, title, more="", aliases=None):
    qn = py_norm(q)
    if not qn:
        return 0
    words = qn.split(" ")
    t = py_norm(title)
    alias_list = aliases or []
    alias_norm = [py_norm(a) for a in alias_list if py_norm(a)]
    extra = " ".join([more or ""] + list(alias_list))
    tw = " " + t
    aw = " " + t + " " + " ".join(alias_norm)
    mw = " " + t + " " + py_norm(extra)

    def all_starts(hay):
        return all((" " + w) in hay for w in words)

    if t == qn:
        return 100
    if qn in alias_norm:
        return 98
    if t.startswith(qn):
        return 90 - min(20, len(t) / 10)
    for a in alias_norm:
        if a.startswith(qn):
            return 88 - min(16, len(a) / 10)
    if all_starts(tw):
        return 70 - min(20, len(t) / 10)
    if all_starts(aw):
        return 60 - min(16, len(t) / 10)
    if all_starts(mw):
        return 40
    return 0


def load_js_score():
    # Only a missing runtime permits the Python mirror. A broken Node must fail CI.
    node = shutil.which("node") or shutil.which("nodejs")
    if not node:
        return None
    helper = r"""
const fs = require('fs');
const vm = require('vm');
const ctx = { console };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(process.argv[1], 'utf8'), ctx);
const rows = JSON.parse(fs.readFileSync(0, 'utf8'));
const scores = rows.map(row => ctx.SalishSearchMatch.score(...row));
process.stdout.write(JSON.stringify(scores));
"""

    def score(rows):
        # One subprocess per query. Keep duplicate rows and their input order.
        out = subprocess.check_output([node, "-e", helper, MATCH_JS], input=json.dumps(rows).encode(), cwd=ROOT)
        scores = json.loads(out, parse_int=float)
        if (not isinstance(scores, list) or len(scores) != len(rows)
                or any(type(s) is not float or not math.isfinite(s) for s in scores)):
            raise ValueError(f"Expected {len(rows)} finite search scores, got {out[:120]!r}")
        return scores

    return score


def py_scores(rows):
    return [py_score(*row) for row in rows]


def place_more(props):
    bits = [KIND.get(props.get("kind"), ""), props.get("owner") or ""]
    ma = props.get("marine_area") or ""
    if ma:
        bits.append("marine area " + ma)
        bits.append(AREA.get(ma, ""))
    if props.get("squid"):
        bits.append("squid jigging")
    return " ".join(bits)


def hits_for(score, feats, q, limit=30):
    ranked = []
    props = [f["properties"] for f in feats]
    rows = [(q, p.get("name"), place_more(p), p.get("aliases") or []) for p in props]
    for p, s in zip(props, score(rows)):
        if s > 0:
            ranked.append((s, p.get("name"), p.get("kind")))
    ranked.sort(key=lambda x: (-x[0], x[1]))
    return ranked[:limit]


def link_hits(score, links, q):
    words = py_norm(q).split(" ")
    out = []
    rows = [(q, link.get("title"), " ".join(link.get("queries") or []), link.get("queries") or [])
            for link in links]
    for link, s in zip(links, score(rows)):
        if s > 0:
            title = " " + py_norm(link.get("title"))
            title_hit = 1 if words and all((" " + w) in title for w in words) else 0
            out.append((title_hit, s, link.get("title"), link.get("url")))
    out.sort(key=lambda x: (-x[0], -x[1], x[2]))
    return [(s, title, url) for _, s, title, url in out]


def main():
    problems = []
    js_score = load_js_score()
    score = js_score or py_scores
    engine = "node+search-match.js" if js_score else "python-mirror"
    if not os.path.exists(PLACES) or not os.path.exists(SEARCH):
        print("check_search: FAIL")
        print("  - build site/data/places.geojson and site/data/search.json first")
        return 1
    feats = json.load(open(PLACES, encoding="utf-8"))["features"]
    links = json.load(open(SEARCH, encoding="utf-8"))["links"]

    def expect_place(q, name):
        hits = hits_for(score, feats, q)
        names = [h[1] for h in hits]
        if name not in names:
            problems.append(f"{q!r}: expected place {name!r}, got {names[:8]}")
        return hits

    def expect_link(q, needle):
        hits = link_hits(score, links, q)
        urls = [h[2] for h in hits]
        if not any(needle in u for u in urls):
            problems.append(f"{q!r}: expected WDFW link containing {needle!r}, got {urls}")
        for h in hits:
            blob = (h[1] + " " + h[2]).lower()
            if any(bad in blob for bad in ("daily limit", "bag limit", "open daily", "closed until")):
                problems.append(f"{q!r}: search link text states a season or limit: {h}")
        return hits

    # Multi-word and alias queries
    ed = expect_place("Edmonds pier", "Edmonds Pier")
    if ed and ed[0][1] != "Edmonds Pier":
        problems.append(f"'Edmonds pier' should rank Edmonds Pier first, got {ed[0]}")
    expect_place("Edmonds fishing pier", "Edmonds Pier")
    br = hits_for(score, feats, "Edmonds fishing pier")
    if any(h[1] == "Brackett's Landing South" for h in br[:3]):
        problems.append("'Edmonds fishing pier' should not rank Brackett's Landing South above the WDFW pier")
    dm = expect_place("Des Moines pier", "Des Moines Marina Pier")
    if dm and dm[0][1] != "Des Moines Marina Pier":
        problems.append(f"'Des Moines pier' should rank Des Moines Marina Pier first, got {dm[0]}")
    expect_place("Hood Canal", "Hood Canal Saltwater Park")
    hc = hits_for(score, feats, "Hood Canal")
    ma12 = [f["properties"]["name"] for f in feats if f["properties"].get("marine_area") == "12"]
    if ma12 and not any(h[1] in ma12 for h in hc):
        problems.append("'Hood Canal' should match Marine Area 12 places")
    expect_place("Point Wilson beach", "Point Wilson Beach (Fort Worden)")

    # Single-word regressions
    expect_place("Edmonds", "Edmonds Pier")
    expect_place("Shipwreck", "Shipwreck")  # may be absent from places; skip if missing
    names = {f["properties"]["name"] for f in feats}
    if "Shipwreck" not in names:
        problems[:] = [p for p in problems if "Shipwreck" not in p]
    expect_place("Point No Point", "Point No Point")
    expect_place("Alki", "Alki Beach Park")

    # crab / squid -> WDFW links; squid also finds tagged piers
    for q in ("crab", "dungeness", "red rock crab", "crabbing"):
        expect_link(q, "wdfw.wa.gov/fishing/shellfishing-regulations/crab")
        place = hits_for(score, feats, q)
        if place:
            problems.append(f"{q!r}: crab queries should not invent place matches, got {[h[1] for h in place[:5]]}")
    for q in ("squid", "squid jigging"):
        hits = expect_link(q, "wdfw.wa.gov/fishing/basics/squid")
        if hits and "squid" not in hits[0][1].lower():
            problems.append(f"{q!r}: dedicated squid WDFW page should rank first, got {[h[1] for h in hits]}")
        sq = hits_for(score, feats, q)
        if not any(h[1] == "Edmonds Pier" for h in sq):
            problems.append(f"{q!r}: expected tagged squid pier Edmonds Pier, got {[h[1] for h in sq[:8]]}")

    # Alias rows must point at real places and https sources
    feat_keys = {(f["properties"]["kind"], f["properties"]["name"]) for f in feats}
    with open(ALIASES, newline="", encoding="utf-8") as fh:
        for i, row in enumerate(csv.DictReader(fh), start=2):
            key = ((row.get("kind") or "").strip(), (row.get("name") or "").strip())
            if key not in feat_keys:
                problems.append(f"place_aliases.csv:{i}: {key} is not a built place")
            src = (row.get("source_url") or "").strip()
            if not src.startswith("https://"):
                problems.append(f"place_aliases.csv:{i}: source_url must be https")

    # Brackett's Landing South is a different Edmonds park, not the fishing pier
    aliases = []
    with open(ALIASES, newline="", encoding="utf-8") as fh:
        aliases = list(csv.DictReader(fh))
    if any((r.get("name") or "") == "Brackett's Landing South" for r in aliases):
        problems.append("Brackett's Landing South must not be aliased as Edmonds pier")

    if problems:
        print("check_search: FAIL")
        for p in problems:
            print("  -", p)
        return 1
    print(f"check_search: PASS ({engine}; {len(feats)} places; {len(links)} WDFW links)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
