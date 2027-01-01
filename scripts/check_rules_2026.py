#!/usr/bin/env python3
"""Fail-closed guard for data/rules_2026.json.

Every row must cite an https official_url, carry a verbatim quoted_line from
that source, and keep official_text aligned with the quote. Puget Sound winter
crab seasons must be one Marine Area (or crab sub-area) per row, and each
quoted_line must match the live WDFW crab table line recorded for that area.

Run: python3 scripts/check_rules_2026.py
"""
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RULES_PATH = os.path.join(ROOT, "data", "rules_2026.json")
SITE_COPY = os.path.join(ROOT, "site", "data", "rules_2026.json")
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
STATUSES = {"confirmed", "different", "unverified"}
REQUIRED = (
    "id",
    "fishery",
    "claim",
    "status",
    "quoted_line",
    "official_text",
    "official_url",
    "agency",
    "as_of",
)
# Live WDFW crab table lines, looked up 2026-12-25:
# https://wdfw.wa.gov/fishing/shellfishing-regulations/crab
CRAB_WINTER_QUOTES = {
    "4E": "Open daily from October 1 through December 31.",
    "5": "Open daily from October 1 through December 31.",
    "6": "Open daily from October 1 through December 31.",
    "7S": "Open daily from October 1 through December 31.",
    "7N": "Open daily from October 1 through December 31.",
    "8-1": "Open daily from October 10 through December 31.",
    "8-2": "Open daily from October 10 through December 31.",
    "9A": "The portion of Marine Area 9 EXCLUDING waters north of the Hood Canal bridge to a line connecting Olele Point and Foulweather Bluff. Open daily from October 1 through December 31.",
    "9P": "The portion of Marine Area 9 north of the Hood Canal bridge to a line connecting Olele Point and Foulweather Bluff. Open daily from October 1 through December 31.",
    "10": "Closed until summer 2027.",
    "11": "Closed until summer 2027.",
    "12N": "Open daily from October 1 through December 31.",
    "12S": "Closed until further notice.",
    "13": "Closed until further notice.",
}
LUMPED_WINTER = re.compile(
    r"(?:MA\s*)?5\s*[-–,]\s*(?:6|7|8|9)|areas?\s+5\s*[-–]\s*9|5,\s*6,\s*7,\s*8-1,\s*8-2,\s*9",
    re.I,
)
OCT1 = re.compile(r"Oct(?:ober)?\.?\s*1\b", re.I)


def _https(url):
    return isinstance(url, str) and url.startswith("https://") and len(url) > len("https://")


def check_rules_doc(rows, rel="data/rules_2026.json"):
    problems = []
    if not isinstance(rows, list) or not rows:
        return [f"{rel}: expected a non-empty JSON list"]

    seen = set()
    winter_areas = {}
    for i, row in enumerate(rows):
        loc = f"{rel}[{i}]"
        if not isinstance(row, dict):
            problems.append(f"{loc}: expected an object")
            continue
        rid = str(row.get("id") or "")
        loc = f"{rel}[{rid or i}]"
        for key in REQUIRED:
            if not str(row.get(key) or "").strip():
                problems.append(f"{loc}: missing {key}")
        if rid:
            if rid in seen:
                problems.append(f"{loc}: duplicate id")
            seen.add(rid)
        if row.get("status") not in STATUSES:
            problems.append(f"{loc}: status must be confirmed, different, or unverified")
        if not DATE_RE.match(str(row.get("as_of") or "")):
            problems.append(f"{loc}: as_of must be YYYY-MM-DD")
        if not _https(row.get("official_url")):
            problems.append(f"{loc}: official_url must be https")
        quoted = str(row.get("quoted_line") or "").strip()
        official = str(row.get("official_text") or "")
        claim = str(row.get("claim") or "")
        if quoted and quoted not in official:
            problems.append(f"{loc}: official_text must contain quoted_line verbatim")

        blob = f"{claim} {official} {quoted}"
        winter = rid.startswith("crab-winter-")
        if winter:
            area = str(row.get("marine_area") or "").strip()
            if not area:
                problems.append(f"{loc}: winter crab rows need marine_area")
            elif area in winter_areas:
                problems.append(f"{loc}: duplicate winter crab marine_area {area}")
            else:
                winter_areas[area] = row
            if LUMPED_WINTER.search(blob):
                problems.append(f"{loc}: winter crab season dates must not lump Marine Areas")
            expected = CRAB_WINTER_QUOTES.get(area)
            if expected and quoted != expected:
                problems.append(
                    f"{loc}: quoted_line must match live WDFW crab table for MA {area}"
                )
            if area in {"8-1", "8-2"} and OCT1.search(blob) and "October 10" not in quoted:
                problems.append(
                    f"{loc}: MA {area} winter crab starts October 10, not October 1"
                )
        elif LUMPED_WINTER.search(claim) and "dungeness_crab" in str(row.get("fishery") or ""):
            problems.append(f"{loc}: crab season claim lumps Marine Areas; split per area")

    missing = [area for area in CRAB_WINTER_QUOTES if area not in winter_areas]
    if missing:
        problems.append(
            f"{rel}: missing winter crab rows for marine_area {', '.join(missing)}"
        )
    extra = [area for area in winter_areas if area not in CRAB_WINTER_QUOTES]
    if extra:
        problems.append(
            f"{rel}: unknown winter crab marine_area {', '.join(sorted(extra))}"
        )
    return problems


def check(path=RULES_PATH):
    rel = os.path.relpath(path, ROOT)
    if not os.path.exists(path):
        return [f"{rel}: missing"]
    try:
        with open(path, encoding="utf-8") as fh:
            rows = json.load(fh)
    except Exception as exc:
        return [f"{rel}: invalid JSON ({exc})"]
    problems = check_rules_doc(rows, rel)
    if os.path.exists(SITE_COPY):
        try:
            with open(SITE_COPY, encoding="utf-8") as fh:
                site_rows = json.load(fh)
        except Exception as exc:
            problems.append(f"site/data/rules_2026.json: invalid JSON ({exc})")
        else:
            if site_rows != rows:
                problems.append(
                    "site/data/rules_2026.json: published copy does not match data/rules_2026.json"
                )
    return problems


def main():
    problems = check()
    if problems:
        print("check_rules_2026: FAIL")
        for p in problems:
            print("  -", p)
        return 1
    print("check_rules_2026: PASS")
    return 0


if __name__ == "__main__":
    sys.exit(main())
