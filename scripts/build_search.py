#!/usr/bin/env python3
"""Build site/data/search.json from data/search_links.csv.

Each row is a WDFW (or other official) page that search can open. Seasons and
limits stay on those pages; this file stores titles, query phrases and URLs
only. Standard library only. Run: python3 scripts/build_search.py
"""
import csv
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "data", "search_links.csv")
OUT = os.path.join(ROOT, "site", "data", "search.json")


def main():
    if not os.path.exists(SRC):
        print("build_search: missing data/search_links.csv", file=sys.stderr)
        return 1
    links = []
    with open(SRC, newline="", encoding="utf-8") as fh:
        for row in csv.DictReader(fh):
            url = (row.get("url") or "").strip()
            title = (row.get("title") or "").strip()
            if not title or not url.startswith("https://"):
                continue
            queries = [q.strip() for q in (row.get("queries") or "").split("|") if q.strip()]
            links.append({
                "id": (row.get("id") or "").strip(),
                "title": title,
                "queries": queries,
                "url": url,
                "sub": (row.get("sub") or "").strip(),
                "source_url": (row.get("source_url") or url).strip(),
                "as_of": (row.get("as_of") or "").strip(),
            })
    if not links:
        print("build_search: no search links", file=sys.stderr)
        return 1
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as fh:
        json.dump({"as_of": "2026-12-23", "note": "Official regulation and access pages. Seasons and limits live on WDFW, not in this file.", "links": links}, fh, ensure_ascii=False, indent=2)
        fh.write("\n")
    print(f"build_search: wrote {len(links)} links to {os.path.relpath(OUT, ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
