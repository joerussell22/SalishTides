#!/usr/bin/env python3
"""Merge species guides (data/species/<id>.json) into site/data/species.json.

Rules (see data/species/SCHEMA.md):
  - a guide needs id, name and a non-empty sources list, or it is skipped
  - every item that cites a source number must cite one listed in sources;
    items with a missing or unknown source are dropped with a warning
  - source and rules links must be http(s)
Always exits 0 so a bad guide never blocks the deploy; it just goes missing
and the app shows "Guide coming soon" for that species.

Usage: python3 scripts/build_species.py [--src DIR] [--out FILE]
"""
import argparse
import datetime
import glob
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ORDER = ["chinook", "coho", "pink", "chum", "sockeye", "halibut", "lingcod", "rockfish"]
DEFAULT_GROUPS = [
    {"id": "saltwater", "label": "Saltwater", "species": ["chinook", "coho", "pink", "chum", "sockeye", "halibut", "lingcod", "rockfish"]},
    {"id": "rivers", "label": "Rivers", "species": ["chinook", "coho", "pink", "chum", "sockeye", "steelhead", "cutthroat"]},
    {"id": "lakes", "label": "Lakes", "species": ["sockeye", "chinook", "coho", "rainbow-trout", "cutthroat", "kokanee", "bass", "walleye", "catfish", "tiger-muskie", "perch"]},
]
CATALOG_DEFAULTS = {
    "chinook": {"label": "Chinook", "color": "#8FB8DE"},
    "coho": {"label": "Coho", "color": "#C9D6E3"},
    "pink": {"label": "Pink", "color": "#E9A6B8"},
    "chum": {"label": "Chum", "color": "#B7A6E0"},
    "sockeye": {"label": "Sockeye", "color": "#E0715F"},
    "halibut": {"label": "Halibut", "color": "#D8C08A"},
    "lingcod": {"label": "Lingcod", "color": "#7FC79A"},
    "rockfish": {"label": "Rockfish", "color": "#D99679"},
    "steelhead": {"label": "Steelhead", "color": "#8FB4FF"},
    "cutthroat": {"label": "Cutthroat", "color": "#E5B97A"},
    "rainbow-trout": {"label": "Rainbow trout", "color": "#5ED6C0"},
    "kokanee": {"label": "Kokanee", "color": "#FF8A4C"},
    "bass": {"label": "Bass", "color": "#4FA36B"},
    "walleye": {"label": "Walleye", "color": "#D9E35A"},
    "catfish": {"label": "Catfish", "color": "#A9B5C2"},
    "tiger-muskie": {"label": "Tiger muskie", "color": "#C58CFF"},
    "perch": {"label": "Perch", "color": "#FFD23F"},
}
# Lists whose items must each carry a valid "source" number.
SOURCED = ["when", "depth", "where", "methods", "gear", "tide_current", "id_tips", "pro_tips"]
TEXT_FIELDS = ["also_called", "one_line", "short_name", "color", "group", "groups", "water_type", "water_types"]


def warn(msg):
    print("build_species: WARN " + msg, file=sys.stderr)


def is_url(u):
    return isinstance(u, str) and (u.startswith("https://") or u.startswith("http://"))


def num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def clean_item(key, item, nums, where):
    if not isinstance(item, dict):
        warn(f"{where}: {key} item is not an object, dropped")
        return None
    src = item.get("source")
    if isinstance(src, list):
        if not src or any(s not in nums for s in src):
            warn(f"{where}: {key} item cites unknown source {src}, dropped")
            return None
    elif src not in nums:
        warn(f"{where}: {key} item cites unknown source {src!r}, dropped")
        return None
    if key == "depth":
        # null is allowed (a source gave text but no number); the chart skips it
        # or draws an open-ended band. Negative, non-numeric or inverted is dropped.
        lo, hi = item.get("min_ft"), item.get("max_ft")
        bad = any(v is not None and not (num(v) and v >= 0) for v in (lo, hi))
        if bad or (num(lo) and num(hi) and lo > hi):
            warn(f"{where}: depth item {item.get('label')!r} has bad min_ft/max_ft, dropped")
            return None
    if key == "methods":
        ts = item.get("troll_speed_kt")
        if ts is not None and not (isinstance(ts, list) and len(ts) == 2 and all(num(x) for x in ts)):
            warn(f"{where}: methods item {item.get('name')!r} troll_speed_kt ignored (want [min, max])")
            item = dict(item, troll_speed_kt=None)
    return item


def clean_guide(g, path):
    where = os.path.basename(path)
    if not isinstance(g, dict):
        warn(f"{where}: not a JSON object, skipped")
        return None
    for f in ("id", "name", "sources"):
        if not g.get(f):
            warn(f"{where}: missing required field {f!r}, skipped")
            return None
    if not isinstance(g["sources"], list):
        warn(f"{where}: sources must be a list, skipped")
        return None
    sources = []
    for s in g["sources"]:
        if isinstance(s, dict) and num(s.get("n")) and is_url(s.get("url")):
            sources.append(s)
        else:
            warn(f"{where}: bad source entry {s!r}, dropped")
    if not sources:
        warn(f"{where}: no usable sources, skipped")
        return None
    nums = {s["n"] for s in sources}
    out = {"id": str(g["id"]), "name": str(g["name"]), "sources": sources}
    for f in TEXT_FIELDS:
        if f in g:
            out[f] = g[f]
    for key in SOURCED:
        items = g.get(key) or []
        if not isinstance(items, list):
            warn(f"{where}: {key} is not a list, ignored")
            continue
        out[key] = [c for c in (clean_item(key, it, nums, where) for it in items) if c is not None]
    links = []
    for l in g.get("rules_links") or []:
        if isinstance(l, dict) and is_url(l.get("url")):
            links.append({"label": str(l.get("label") or l["url"]), "url": l["url"]})
        else:
            warn(f"{where}: bad rules link {l!r}, dropped")
    out["rules_links"] = links
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", default=os.path.join(ROOT, "data", "species"))
    ap.add_argument("--out", default=os.path.join(ROOT, "site", "data", "species.json"))
    a = ap.parse_args()
    species = {}
    for path in sorted(glob.glob(os.path.join(a.src, "*.json"))):
        try:
            with open(path, encoding="utf-8") as fh:
                g = json.load(fh)
        except (OSError, ValueError) as e:
            warn(f"{os.path.basename(path)}: unreadable ({e}), skipped")
            continue
        c = clean_guide(g, path)
        if c is None:
            continue
        if c["id"] in species:
            warn(f"{os.path.basename(path)}: duplicate id {c['id']!r}, skipped")
            continue
        if c["id"] not in ORDER:
            warn(f"{os.path.basename(path)}: id {c['id']!r} is not a known tab; kept but not shown")
        species[c["id"]] = c
    groups = [
        {"id": g["id"], "label": g["label"], "species": list(g["species"])}
        for g in DEFAULT_GROUPS
    ]
    group_by_id = {g["id"]: g for g in groups}
    catalog = {k: dict(v) for k, v in CATALOG_DEFAULTS.items()}
    order = list(ORDER)

    def _norm_groups(guide):
        raw = guide.get("groups") or guide.get("water_types")
        if raw is None:
            one = guide.get("group") or guide.get("water_type")
            raw = [one] if one else []
        if isinstance(raw, str):
            raw = [raw]
        out_g = []
        alias = {"salt": "saltwater", "marine": "saltwater", "river": "rivers", "stream": "rivers", "lake": "lakes", "freshwater": "lakes"}
        for item in raw if isinstance(raw, list) else []:
            key = alias.get(str(item or "").strip().lower(), str(item or "").strip().lower())
            if key in group_by_id and key not in out_g:
                out_g.append(key)
        return out_g

    for sid, guide in species.items():
        if sid not in catalog:
            lbl = str(guide.get("short_name") or guide.get("name") or sid).split("(")[0].strip()
            catalog[sid] = {"label": lbl or sid, "color": str(guide.get("color") or "#9FD3C7")}
        else:
            if guide.get("short_name"):
                catalog[sid]["label"] = str(guide["short_name"]).strip()
            if guide.get("color"):
                catalog[sid]["color"] = str(guide["color"]).strip()
        if sid not in order:
            order.append(sid)
        for gid in _norm_groups(guide):
            if sid not in group_by_id[gid]["species"]:
                group_by_id[gid]["species"].append(sid)

    doc = {
        "generated_utc": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "order": order,
        "groups": groups,
        "catalog": catalog,
        "species": species,
    }
    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    tmp = a.out + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(doc, fh, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, a.out)
    missing = [s for s in ORDER if s not in species]
    print(f"build_species: wrote {len(species)} guide(s) to {a.out}"
          + (f"; coming soon: {', '.join(missing)}" if missing else ""))
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as e:  # never block the deploy
        warn(f"unexpected error: {e}")
        sys.exit(0)
