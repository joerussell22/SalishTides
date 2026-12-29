#!/usr/bin/env python3
"""Repo hygiene gate for SalishTides (runs in CI and locally).

Fails (exit 1) on:
  - any tracked file over 50 MB
  - raw rasters (.tif/.tiff/.nc) anywhere
  - likely secrets (API keys, tokens, private keys)
  - absolute paths in site/ (must be relative: ./data/, ./tiles/)
  - uncited claims that were removed by a ruling and must not come back (UNCITED_CLAIMS)
  - retired colour literals in site/ that now live in one token (RETIRED_LITERALS)
"""
import os
import re
import sys

SCRIPTS_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPTS_DIR not in sys.path:
    sys.path.insert(0, SCRIPTS_DIR)
import check_guides
import check_mirrors
import check_runs
import check_units

ROOT = os.path.dirname(SCRIPTS_DIR)
MAX_BYTES = 50 * 1024 * 1024
SKIP_DIRS = {".git", "node_modules", "build", "tmp", "__pycache__"}
RASTER = (".tif", ".tiff", ".nc")
TEXT = (".py", ".js", ".mjs", ".json", ".html", ".css", ".md", ".yml", ".yaml", ".csv", ".geojson", ".webmanifest", ".txt")
SECRET_PATTERNS = [
    re.compile(r"AKIA[0-9A-Z]{16}"),
    re.compile(r"AIza[0-9A-Za-z_\-]{35}"),
    re.compile(r"gh[pousr]_[0-9A-Za-z]{36,}"),
    re.compile(r"sk_(live|test)_[0-9A-Za-z]{16,}"),
    re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----"),
]
# In site/, these would break when the site moves hosts or folders.
ABS_PATH = re.compile(r"""(?:src|href|fetch\()\s*=?\s*["'(]\s*/(?!/)""")
SW_SHELL_LINE = 'const SHELL = "st-shell-__BUILD__";'
# AO-029.1 §3: no agency source prints a fixed window around a tide high/low (NOAA CO-OPS gives the
# instant and the height). The ±1 h "turn window" was invented in one line of app.js and copied into the
# chart band, its legend, its aria-label and "Tide turn now". It must not be re-added in any wording.
UNCITED_CLAIMS = [
    (re.compile(r"\btide[- ]turn windows?\b|\bturn windows?\b|\bTide turn now\b|\bTide turning\b", re.I), "a window around a tide turn (AO-029.1 §3: show the exact NOAA high/low instead)"),
    (re.compile(r"(?:hour|1 h) either side of (?:each|the|every) (?:turn|high|low)", re.I), "a fixed hour around a tide turn (AO-029.1 §3)"),
]
# AO-029.1 §4.6: Light amber text ink is var(--st-amber-ink) (#92400E, site/tokens.css). The old ink
# was copied as a literal in eight places, which is how one value drifted below WCAG AA.
RETIRED_LITERALS = [
    (re.compile(r"#B45309\b|rgba\(\s*180\s*,\s*83\s*,\s*9\s*,", re.I), "old Light amber ink; use var(--st-amber-ink) / var(--st-amber-tint)"),
]


def walk():
    for base, dirs, files in os.walk(ROOT):
        dirs[:] = [d for d in dirs if d not in SKIP_DIRS]
        for name in files:
            yield os.path.join(base, name)


def main():
    problems = []
    for path in walk():
        rel = os.path.relpath(path, ROOT)
        if rel == os.path.join("scripts", "check_repo.py"):
            continue
        size = os.path.getsize(path)
        if size > MAX_BYTES:
            problems.append(f"{rel}: {size / 1e6:.1f} MB is over the 50 MB limit")
        if rel.lower().endswith(RASTER):
            problems.append(f"{rel}: raw rasters do not go in git (build PMTiles instead)")
        if rel.lower().endswith(TEXT) and size < 5 * 1024 * 1024:
            with open(path, encoding="utf-8", errors="replace") as fh:
                text = fh.read()
            for pat in SECRET_PATTERNS:
                if pat.search(text):
                    problems.append(f"{rel}: looks like a secret ({pat.pattern[:20]}...)")
            if rel.startswith("site" + os.sep) and rel.endswith((".html", ".js", ".css")):
                for m in ABS_PATH.finditer(text):
                    line = text.count("\n", 0, m.start()) + 1
                    problems.append(f"{rel}:{line}: absolute path; use ./ relative paths")
                for pat, why in ([] if rel.startswith(os.path.join("site", "vendor")) else UNCITED_CLAIMS + RETIRED_LITERALS):
                    for m in pat.finditer(text):
                        # AO-037 permits only this Light advisory border, never general amber text.
                        if (rel == os.path.join("site", "tokens.css") and m.group(0) == "#B45309"
                                and text[:m.start()].endswith("--st-warn-pill-border: 1.5px solid ")
                                and text[m.end():].startswith(";")
                                and text[:m.start()].rfind('html[data-theme="light"] {') > text[:m.start()].rfind("}")):
                            continue
                        line = text.count("\n", 0, m.start()) + 1
                        problems.append(f"{rel}:{line}: {m.group(0)!r}: {why}")
    sw_path = os.path.join(ROOT, "site", "sw.js")
    if os.path.exists(sw_path):
        with open(sw_path, encoding="utf-8") as fh:
            sw_lines = [ln.strip() for ln in fh.read().splitlines()]
        if SW_SHELL_LINE not in sw_lines:
            problems.append(
                f"site/sw.js: SHELL must stay {SW_SHELL_LINE!r} (CI stamps the deploy sha; PRs never edit SHELL)"
            )
    if problems:
        print("check_repo: FAIL")
        for p in problems:
            print("  -", p)
        return 1
    if check_units.main() != 0:
        return 1
    rc, _ = check_runs.validate_only()
    if rc != 0:
        return 1
    rc, _, _ = check_guides.validate_only()
    if rc != 0:
        return 1
    # Constants that copy a sourced table (or each other) must still match it.
    problems = check_mirrors.run(ROOT)
    if problems:
        print("check_mirrors: FAIL")
        for p in problems:
            print("  -", p)
        return 1
    print("check_mirrors: PASS (%d mirrors)" % len(check_mirrors.MIRRORS))
    print("check_repo: PASS")
    return 0


if __name__ == "__main__":
    sys.exit(main())
