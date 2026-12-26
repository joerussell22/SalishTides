#!/usr/bin/env python3
"""Link registry gate: a retired link anywhere in site/ or data/ must fail.

Before this, only derby files were checked, so the DFO tidal-waters link (now a
redirect to the DFO home page) sat in units.json and border.json unnoticed.

Run: python3 scripts/test_check_links.py
"""
import json
import os
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts"))
import check_links  # noqa: E402

DFO_OLD = "https://www.pac.dfo-mpo.gc.ca/fm-gp/rec/tidal-maree/index-eng.html"
DFO_NEW = "https://www.pac.dfo-mpo.gc.ca/fm-gp/rec/bc-zones-cb-eng.html"
CREEL_OLD = "https://wdfw.wa.gov/fishing/reports/creel/puget-sound"
CREEL_LIVE = "https://wdfw.wa.gov/fishing/reports/creel/puget"
DEAD = "https://example.org/gone.pdf"


def write(root, rel, data):
    path = os.path.join(root, rel)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(data if isinstance(data, str) else json.dumps(data))


def main():
    problems = []
    probs, _ = check_links.check(ROOT)
    if probs:
        problems.append("live repo should pass: " + probs[0])
    for rel in ("data/units/units.json", "site/data/units.json", "site/data/border.json"):
        text = open(os.path.join(ROOT, rel), encoding="utf-8").read()
        if DFO_OLD in text or DFO_NEW not in text:
            problems.append(f"{rel}: DFO limits link must be the live bc-zones-cb page")
    if DFO_OLD not in check_links.retired_set(ROOT):
        problems.append("retired DFO link must stay in data/retired_urls.json")
    # The map's "WDFW Puget Sound creel reports" link was this 404 until #218; the registry keeps it out of every file.
    if CREEL_OLD not in check_links.retired_set(ROOT):
        problems.append("the dead WDFW Puget Sound creel link must stay in data/retired_urls.json")
    for rel in ("site/map.html", "site/today.js", "site/recon.js"):
        if CREEL_LIVE not in open(os.path.join(ROOT, rel), encoding="utf-8").read():
            problems.append(f"{rel}: must link WDFW's live Puget Sound creel page")

    with tempfile.TemporaryDirectory() as tmp:
        write(tmp, check_links.REGISTRY, {
            "retired": [{"url": DFO_OLD, "checked": "2026-12-25", "why": "302 to home", "replacement": DFO_NEW}],
            "dead_unreplaced": [{"url": DEAD, "checked": "2026-12-25", "why": "404", "tracked_in": "#203",
                                 "files": ["data/waters/a.json"]}],
        })
        # A retired link in a non-derby file (rigs, hotspots, waters, html) must fail.
        write(tmp, "site/data/rigs.json", {"items": [{"sources": [{"url": DFO_OLD}]}]})
        write(tmp, "site/map.html", '<a href="%s">DFO</a>' % DFO_OLD)
        write(tmp, "data/waters/a.json", {"sources": [{"url": DEAD}]})
        write(tmp, "data/waters/b.json", {"sources": [{"url": DEAD}]})
        probs, notes = check_links.check(tmp)
        if not any("site/data/rigs.json" in p and DFO_OLD in p for p in probs):
            problems.append("retired link in site/data/rigs.json was not caught")
        if not any("site/map.html" in p for p in probs):
            problems.append("retired link in site/map.html was not caught")
        if not any("data/waters/b.json" in p and "spread" in p for p in probs):
            problems.append("known-dead link spreading to a new file was not caught")
        if any("data/waters/a.json" in p for p in probs):
            problems.append("known-dead link in its listed file should be a note, not a failure")
        if not notes:
            problems.append("known-dead links must be printed as notes")

        # Registry hygiene: no tracked_in on an unreplaced dead link fails.
        write(tmp, check_links.REGISTRY, {"retired": [], "dead_unreplaced": [{"url": DEAD, "checked": "2026-12-25", "why": "404"}]})
        probs, _ = check_links.check(tmp)
        if not any("tracked_in" in p for p in probs):
            problems.append("dead link without tracked_in must fail")

    if problems:
        print("test_check_links: FAIL")
        for p in problems:
            print("  -", p)
        return 1
    print("test_check_links: PASS")
    return 0


if __name__ == "__main__":
    sys.exit(main())
