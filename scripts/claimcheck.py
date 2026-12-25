#!/usr/bin/env python3
"""Number honesty gate for the Rigs & knots data (data/rigs/<id>.json).

Joe's rule: "No size without a source" -- the cited page must actually print
the number. This module makes that rule mechanical:

  1. Every printed field that contains a number (one_line, a part's name or
     note, a step, a tip) must cite a source ("source": n or [n, ...], a
     number from the item's "sources") and carry "quote": a list of short
     fragments copied word for word from that source (20 words or fewer each).
  2. Every number in the field must appear in those quote fragments
     (or in an optional "calc" note that shows the arithmetic, for example a
     unit conversion). A range printed wider or narrower than the source
     fails, because its end numbers will not be in the quote.
  3. Every number written into a rig/knot SVG label (site/rigs/<id>*.svg)
     (text, title and aria-label, in site/rigs/ and site/rigs/print/) must
     also appear in that item's JSON text, so drawings can never print a
     number the data (and so a source) does not carry. Bare integers (step
     badges, dial positions, chart ticks) are exempt.

The quotes are checked offline against the data; scripts/claimcheck.py
--online re-fetches each cited page and reports fragments it can no longer
find (best effort: some sites block scripted fetches).

Usage:
  python3 scripts/claimcheck.py            # check all rigs, exit 1 on problems
  python3 scripts/claimcheck.py --online   # also look for each quote on its page
"""
import glob
import html
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RIGS_DIR = os.path.join(ROOT, "data", "rigs")
SITE = os.path.join(ROOT, "site")
MAX_QUOTE_WORDS = 20

FRACS = {"½": "1/2", "¼": "1/4", "¾": "3/4", "⅓": "1/3", "⅔": "2/3",
         "⅛": "1/8", "⅜": "3/8", "⅝": "5/8", "⅞": "7/8"}
WORDS = {"one": "1", "two": "2", "three": "3", "four": "4", "five": "5", "six": "6",
         "seven": "7", "eight": "8", "nine": "9", "ten": "10", "eleven": "11",
         "twelve": "12", "fifteen": "15", "twenty": "20", "thirty": "30", "forty": "40",
         "fifty": "50", "sixty": "60"}
NUM = re.compile(r"\d+(?:\.\d+)?(?:/\d+)?(?!st\b|nd\b|rd\b|th\b)")  # 2nd, 3rd: order, not a size


def _norm(s, words=False):
    s = str(s)
    for k, v in FRACS.items():
        s = re.sub(r"(\d)\s*" + k, r"\1 " + v, s)  # 8½ -> 8 1/2
        s = s.replace(k, v)
    s = s.replace("\u2013", "-").replace("\u2014", "-").replace("\u2044", "/")
    s = re.sub(r"(?<![\d.])\.(\d)", r"0.\1", s)  # .8 -> 0.8
    if words:  # quotes may spell numbers out ("eight- to nine-foot", "one quarter")
        s = re.sub(r"\b(?:one|a)[ -]quarter\b", "1/4", s, flags=re.I)
        s = re.sub(r"\b(?:one|a)[ -]third\b", "1/3", s, flags=re.I)
        s = re.sub(r"\b(?:one|a)[ -]half\b", "1/2", s, flags=re.I)
        s = re.sub(r"\b(" + "|".join(WORDS) + r")\b", lambda m: WORDS[m.group(1).lower()], s, flags=re.I)
    return s


def numbers(s, words=False):
    """Number tokens a reader sees in s: 8½ -> {'8', '1/2'}, 0.8-1.4 -> {'0.8', '1.4'}.
    words=True also reads spelled-out numbers (for source quotes)."""
    out = set()
    for t in NUM.findall(_norm(s, words)):
        if "." in t and "/" not in t:
            t = t.rstrip("0").rstrip(".") if t.rstrip("0").rstrip(".") else "0"
        out.add(t)
    return out


def has_number(s):
    return bool(numbers(s))


def _fields(item):
    """(label, text, holder) for every printed field; holder carries source/quote/calc."""
    yield "one_line", item.get("one_line", ""), item.get("one_line_claim") or {}
    for i, p in enumerate(item.get("parts") or []):
        yield f"part {i + 1} ({p.get('name', '')})", f"{p.get('name', '')} {p.get('note', '')}", p
    for i, st in enumerate(item.get("steps") or []):
        yield f"step {i + 1}", st.get("text", ""), st
    for i, t in enumerate(item.get("tips") or []):
        yield f"tip {i + 1}", t.get("text", ""), t


def item_problems(item):
    """Problems with sourcing and quoting of the numbers one item prints."""
    p = []
    nums = {s.get("n") for s in item.get("sources") or [] if isinstance(s, dict)}
    for label, text, h in _fields(item):
        want = numbers(text)
        if not want:
            continue
        src = h.get("source")
        srcs = src if isinstance(src, list) else ([src] if src is not None else [])
        if not srcs:
            p.append(f"{label}: prints {sorted(want)} but cites no source")
            continue
        bad = [s for s in srcs if s not in nums]
        if bad:
            p.append(f"{label}: cites unknown source {bad}")
        quotes = h.get("quote")
        if isinstance(quotes, str):
            quotes = [quotes]
        if not quotes or not all(isinstance(q, str) and q.strip() for q in quotes):
            p.append(f"{label}: prints {sorted(want)} but has no quote from the source")
            continue
        for q in quotes:
            if len(q.split()) > MAX_QUOTE_WORDS:
                p.append(f"{label}: quote over {MAX_QUOTE_WORDS} words; keep only the line with the number")
        have = set()
        for q in quotes:
            have |= numbers(q, words=True)
        have |= numbers(h.get("calc", ""))
        missing = sorted(want - have)
        if missing:
            p.append(f"{label}: {missing} not in the quoted source line(s) {quotes!r}")
    return p


def svg_text(path):
    try:
        s = open(path, encoding="utf-8").read()
    except OSError:
        return []
    out = re.findall(r'aria-label="([^"]*)"', s)
    for m in re.findall(r"<(?:text|title)\b[^>]*>(.*?)</(?:text|title)>", s, re.S):
        t = html.unescape(re.sub(r"<[^>]+>", " ", m)).strip()
        if t:
            out.append(t)
    return out


def svg_problems(item):
    """Numbers in an item's SVG labels must be numbers its JSON text prints."""
    data_nums = set()
    for _, text, _h in _fields(item):
        data_nums |= numbers(text)
    p = []
    rels = [item.get("diagram")] + [st.get("svg") for st in item.get("steps") or []]
    paths = []
    for rel in rels:
        if isinstance(rel, str):
            paths.append(rel)
            paths.append(os.path.join(os.path.dirname(rel), "print", os.path.basename(rel)))
    for rel in paths:
        for t in svg_text(os.path.join(SITE, rel)):
            t = re.sub(r"^\d\s+(?=[a-z])", "", t.strip())  # "1 drop to bottom": a list marker
            if re.fullmatch(r"\d{1,2}", t.strip()):
                continue  # step badge, dial position or chart tick
            t = re.sub(r"\bstep \d+\b", "", t, flags=re.I)  # "Egg loop, step 2: ..." names the step
            extra = sorted(numbers(t) - data_nums)
            if extra:
                p.append(f"{rel}: label {t!r} prints {extra}, which the item's data does not")
    return p


def keep_claims(d, path):
    """Carry the number claims (source, quote, calc; see scripts/claimcheck.py) and any
    extra sources from the JSON already on disk, for every field whose text is unchanged.
    The quotes are hand-checked against the page, so a rewrite must not drop them; a
    changed text loses its claim and claimcheck fails until it is re-quoted."""
    if not path.exists():
        return
    old = json.loads(path.read_text(encoding="utf-8"))
    have = {s["n"] for s in d["sources"]}
    for s in old.get("sources", []):
        if s["n"] not in have and s["url"] not in {x["url"] for x in d["sources"]}:
            d["sources"].append(s)
    def by_text(rows, key):
        return {(r.get("name"), r.get("note")) if key == "part" else r.get("text"): r for r in rows}
    for key, new_rows, old_rows in (("part", d["parts"], old.get("parts", [])),
                                    ("step", d["steps"], old.get("steps", [])),
                                    ("tip", d["tips"], old.get("tips", []))):
        olds = by_text(old_rows, key)
        for r in new_rows:
            o = olds.get((r.get("name"), r.get("note")) if key == "part" else r.get("text"))
            if not o:
                continue
            for k in ("source", "quote", "calc"):
                if k in o:
                    r[k] = o[k]


def load(src_dir=RIGS_DIR):
    items = []
    for f in sorted(glob.glob(os.path.join(src_dir, "*.json"))):
        with open(f, encoding="utf-8") as fh:
            items.append((os.path.basename(f), json.load(fh)))
    return items


def check_all(src_dir=RIGS_DIR):
    problems = []
    for fname, item in load(src_dir):
        for msg in item_problems(item) + svg_problems(item):
            problems.append(f"data/rigs/{fname}: {msg}")
    return problems


def online(src_dir=RIGS_DIR):
    """Best effort: fetch each cited page and look for each quote (prints, never fails)."""
    import urllib.request
    cache, missing = {}, 0
    for fname, item in load(src_dir):
        urls = {s["n"]: s["url"] for s in item.get("sources") or []}
        for label, text, h in _fields(item):
            if not has_number(text):
                continue
            src = h.get("source")
            for n in (src if isinstance(src, list) else [src]):
                u = urls.get(n)
                if not u:
                    continue
                if u not in cache:
                    try:
                        req = urllib.request.Request(u, headers={"User-Agent": "Mozilla/5.0 SalishTides-claimcheck"})
                        raw = urllib.request.urlopen(req, timeout=20).read().decode("utf-8", "replace")
                        cache[u] = re.sub(r"\s+", " ", _norm(html.unescape(re.sub(r"<[^>]+>", " ", raw))))
                    except Exception as e:  # noqa: BLE001 - report and continue
                        cache[u] = None
                        print(f"claimcheck --online: could not fetch {u} ({e})")
            page = " ".join(cache.get(urls.get(n)) or "" for n in (src if isinstance(src, list) else [src]))
            if not page:
                continue
            for q in h.get("quote") or []:
                if re.sub(r"\s+", " ", _norm(q)).lower().rstrip(".") not in page.lower():
                    missing += 1
                    print(f"claimcheck --online: {fname} {label}: quote not found on page: {q!r}")
    print(f"claimcheck --online: {missing} quote(s) not found on fetched pages")


def main(argv):
    problems = check_all()
    if problems:
        print("claimcheck: FAIL")
        for m in problems:
            print("  -", m)
    else:
        print(f"claimcheck: PASS (every number in {len(load())} rigs/knots/lures cites a quoted source line)")
    if "--online" in argv:
        online()
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
