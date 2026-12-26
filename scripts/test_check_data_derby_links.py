#!/usr/bin/env python3
"""Derby link gate: retired URLs and http links must fail check_data.

Run: python3 scripts/test_check_data_derby_links.py
"""
import json
import os
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts"))
import check_data  # noqa: E402


def write_json(path, data):
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(data, fh)


def main():
    problems = []
    live = os.path.join(ROOT, "site", "data", "derbies", "derbies.json")
    rows = json.load(open(live, encoding="utf-8"))
    brewster = next(r for r in rows if r.get("id") == "brewster-king-salmon-derby")
    if brewster.get("ticket_registration_url") != "https://www.brewsterkingsalmonderby.com/fishing/":
        problems.append("published Brewster registration is not the live /fishing/ page")
    ilwaco = next(r for r in rows if r.get("id") == "black-lake-derby-ilwaco")
    if ilwaco.get("ticket_registration_url") != "https://www.ilwaco-wa.gov/black-lake-fishing-derby":
        problems.append("published Ilwaco registration is not the live derby page")

    with tempfile.TemporaryDirectory() as tmp:
        bad = os.path.join(tmp, "derbies.json")
        write_json(bad, [{
            "id": "dead-link",
            "date_checked": "2026-12-25",
            "sources": ["https://everettcohoderby.com/prizes/"],
            "ticket_registration_url": "https://www.brewsterkingsalmonderby.com/registration-tickets",
        }])
        found = check_data.check_derbies_json(bad)
        if not any("retired derby URL" in p for p in found):
            problems.append("retired derby URL was not rejected: " + "; ".join(found))

        http_path = os.path.join(tmp, "http.json")
        write_json(http_path, [{
            "id": "http-link",
            "date_checked": "2026-12-25",
            "sources": ["http://brewstersalmonderby.com/"],
        }])
        found = check_data.check_derbies_json(http_path)
        if not any("https" in p for p in found):
            problems.append("http derby source was not rejected: " + "; ".join(found))

    if check_data.main() != 0:
        problems.append("check_data.py failed on the current tree")

    if problems:
        print("test_check_data_derby_links: FAIL")
        for p in problems:
            print("  -", p)
        return 1
    print("test_check_data_derby_links: PASS")
    return 0


if __name__ == "__main__":
    sys.exit(main())
