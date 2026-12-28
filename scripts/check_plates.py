#!/usr/bin/env python3
"""Plate fact gate.

Plates are paintings, so any number painted into one is invisible to the
claim check. This check closes that gap:

1. Every plate in site/assets/plates/manifest.json has an entry in
   site/assets/plates/facts.json with a status of CLEAR, REVIEW or HOLD.
2. Every image file the manifest lists exists on disk.
3. A site page (site/**/*.html, site/**/*.js) may reference a plate only if
   its status is CLEAR. A plate that was already live before this gate is
   allowed only through a live_exception naming its tracking issue and the
   exact page, so it can't spread to new pages unnoticed.

Joe: "i dont want anything fake on this site at all" / "No size without a source".
"""
import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
SITE = ROOT / "site"
PLATES = SITE / "assets" / "plates"
STATUSES = {"CLEAR", "REVIEW", "HOLD"}


def main() -> int:
    manifest = json.loads((PLATES / "manifest.json").read_text(encoding="utf-8"))["plates"]
    facts = json.loads((PLATES / "facts.json").read_text(encoding="utf-8"))["plates"]
    errors = []

    slug_to_id = {}
    for pid, entry in manifest.items():
        slug_to_id[entry["slug"]] = pid
        f = facts.get(pid)
        if f is None:
            errors.append(f"{pid}: no entry in facts.json")
            continue
        if f.get("status") not in STATUSES:
            errors.append(f"{pid}: status {f.get('status')!r} is not one of {sorted(STATUSES)}")
        if f.get("status") != "CLEAR" and not f.get("problems"):
            errors.append(f"{pid}: status {f.get('status')} must list its problems")
        if entry.get("drop") == "V2":
            if not (SITE / entry["print_src"]).is_file():
                errors.append(f"{pid}: missing print asset")
            for key in ("source_sha256", "web_widths", "native_px", "print_px", "print_provenance"):
                if not entry.get(key) or entry[key] != f.get(key):
                    errors.append(f"{pid}: missing or mismatched {key}")
        for theme, sizes in entry.get("editions", {}).items():
            for w, files in sizes.items():
                for kind in ("avif", "webp"):
                    path = SITE / files[kind]
                    if not path.is_file():
                        errors.append(f"{pid}: missing {files[kind]}")

    pat = re.compile(r"assets/plates/(?:dark|light|v2|print)/(" + "|".join(map(re.escape, slug_to_id)) + r")-")
    for page in sorted(list(SITE.rglob("*.html")) + list(SITE.rglob("*.js"))):
        if "assets" in page.relative_to(SITE).parts[:1]:
            continue
        rel = page.relative_to(ROOT).as_posix()
        used = {slug_to_id[m] for m in pat.findall(page.read_text(encoding="utf-8", errors="replace"))}
        for pid in sorted(used):
            f = facts.get(pid, {})
            if f.get("status") == "CLEAR":
                continue
            exc = f.get("live_exception") or {}
            where = [w.split(" ")[0] for w in exc.get("where", [])]
            if isinstance(exc.get("issue"), int) and rel in where:
                print(f"WARN {rel}: shows {pid} ({f.get('status')}) under live exception, issue #{exc['issue']}")
                continue
            errors.append(f"{rel}: shows {pid} but its fact status is {f.get('status')}: "
                          + "; ".join(f.get("problems", [])))

    for e in errors:
        print("FAIL", e)
    if errors:
        return 1
    n = sum(1 for f in facts.values() if f.get("status") == "CLEAR")
    print(f"check_plates: OK ({len(manifest)} plates, {n} CLEAR)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
