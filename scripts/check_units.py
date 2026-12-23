#!/usr/bin/env python3
"""Units registry gate for SalishTides (runs in CI via check_repo.py and standalone).

Validates data/units/units.json against RFC #11 (docs/RFC-11-DATA-LAYOUT.md):
  - Unique IDs matching <kind>:<id>[/<sub>][#<reach>]
  - Prefix-to-kind and jurisdiction (WA/CA) consistency; CA units never link WDFW/WAC/eReg
  - Every unit has https:// source_url & rules_url and YYYY-MM-DD as_of
  - Every non-null parent exists and parent graph is acyclic
  - Every Marine Area in site/data/marine_areas.geojson and data/marine_areas.csv has a unit
  - Every water in data/waters/*.json has a water:<id> unit with matching water_type
  - Every kind=pier row in data/places.csv is mapped to a pier: unit
  - Sub-areas/MPAs with geometry=null provide boundary.text and https:// boundary.text_source
  - Coordinates (when non-null) sit inside Washington / Salish Sea bounds
  - Every rule row unit id in data/rules/*.json and data/rules/**/*.json exists in units.json

Exit 1 on any problem. Run: python3 scripts/check_units.py
"""
import csv
import glob
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
UNITS_PATH = os.path.join(ROOT, "data", "units", "units.json")
SITE_UNITS_PATH = os.path.join(ROOT, "site", "data", "units.json")
GEOJSON_PATH = os.path.join(ROOT, "site", "data", "marine_areas.geojson")
MA_CSV_PATH = os.path.join(ROOT, "data", "marine_areas.csv")
PLACES_CSV_PATH = os.path.join(ROOT, "data", "places.csv")
WATERS_GLOB = os.path.join(ROOT, "data", "waters", "*.json")
RULES_GLOB = os.path.join(ROOT, "data", "rules", "**", "*.json")

ID_RE = re.compile(r"^(group|ma|pier|mpa|water|dfo):[a-z0-9-]+(?:/[a-z0-9-]+)?(?:#[a-z0-9-]+)?$")
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
VALID_KINDS = {"group", "marine_area", "sub_area", "pier", "mpa", "water", "dfo"}
VALID_JURISDICTIONS = {"WA", "CA"}
WA_ONLY_DOMAINS = ("wdfw.wa.gov", "eregulations.com", "leg.wa.gov")

# Generous Washington + southern Vancouver Island / Salish Sea box
LAT_MIN, LAT_MAX = 45.5, 49.5
LON_MIN, LON_MAX = -126.0, -116.9


def is_https(val):
    return isinstance(val, str) and val.startswith("https://") and len(val) > len("https://")


def expected_kind(uid):
    prefix, _, rest = uid.partition(":")
    if prefix == "group":
        return "group"
    if prefix == "ma":
        return "sub_area" if "/" in rest else "marine_area"
    if prefix == "pier":
        return "pier"
    if prefix == "mpa":
        return "mpa"
    if prefix == "water":
        return "water"
    if prefix == "dfo":
        return "dfo"
    return None


def check_units():
    problems = []

    if not os.path.exists(UNITS_PATH):
        return [f"missing {os.path.relpath(UNITS_PATH, ROOT)}"], 0

    try:
        with open(UNITS_PATH, encoding="utf-8") as fh:
            doc = json.load(fh)
    except Exception as exc:
        return [f"data/units/units.json: invalid JSON ({exc})"], 0

    if not isinstance(doc, dict) or not isinstance(doc.get("units"), list):
        return ["data/units/units.json: top-level must be an object with a 'units' list"], 0

    if doc.get("schema") != "salishtides.units.v1":
        problems.append(f"data/units/units.json: schema must be 'salishtides.units.v1' (got {doc.get('schema')!r})")
    if not DATE_RE.match(str(doc.get("as_of") or "")):
        problems.append("data/units/units.json: top-level as_of must be YYYY-MM-DD")

    units = doc["units"]
    by_id = {}

    for idx, u in enumerate(units):
        label = f"units[{idx}]"
        if not isinstance(u, dict):
            problems.append(f"{label}: entry must be an object")
            continue

        uid = u.get("id")
        if not isinstance(uid, str) or not ID_RE.match(uid):
            problems.append(f"{label}: invalid id {uid!r}")
            continue
        label = uid

        if uid in by_id:
            problems.append(f"{uid}: duplicate unit id")
            continue
        by_id[uid] = u

        kind = u.get("kind")
        if kind not in VALID_KINDS:
            problems.append(f"{uid}: invalid kind {kind!r}")
        else:
            exp_kind = expected_kind(uid)
            if kind != exp_kind:
                problems.append(f"{uid}: kind {kind!r} does not match id prefix/shape (expected {exp_kind!r})")

        jur = u.get("jurisdiction")
        if jur not in VALID_JURISDICTIONS:
            problems.append(f"{uid}: invalid jurisdiction {jur!r}")

        name = u.get("name")
        if not isinstance(name, str) or not name.strip():
            problems.append(f"{uid}: missing non-empty name")

        if not DATE_RE.match(str(u.get("as_of") or "")):
            problems.append(f"{uid}: as_of must be YYYY-MM-DD")

        src = u.get("source_url")
        rules = u.get("rules_url")
        if not is_https(src):
            problems.append(f"{uid}: source_url must be https://")
        if not is_https(rules):
            problems.append(f"{uid}: rules_url must be https://")

        emerg = u.get("emergency_rules_url")
        if emerg is not None and not is_https(emerg):
            problems.append(f"{uid}: emergency_rules_url must be https:// when set")

        # Jurisdiction consistency
        if jur == "CA":
            if kind not in {"dfo", "group"} or (kind == "group" and uid != "group:dfo"):
                problems.append(f"{uid}: CA jurisdiction only allowed for dfo:* or group:dfo")
            for field in ("source_url", "rules_url", "emergency_rules_url"):
                val = u.get(field) or ""
                for dom in WA_ONLY_DOMAINS:
                    if dom in val:
                        problems.append(f"{uid}: CA unit must not link WA source {dom} in {field}")
        elif jur == "WA":
            if kind == "dfo" or uid == "group:dfo":
                problems.append(f"{uid}: dfo unit must use jurisdiction 'CA'")

        # Parent presence requirements by kind
        parent = u.get("parent")
        if kind == "group":
            if parent is not None:
                problems.append(f"{uid}: group unit must have parent=null")
        elif kind in {"marine_area", "sub_area", "pier", "mpa", "dfo"}:
            if not isinstance(parent, str) or not parent:
                problems.append(f"{uid}: {kind} unit must specify a non-null parent")
        elif kind == "water":
            if "#" in uid and not parent:
                problems.append(f"{uid}: river reach unit must specify its parent water:<id>")
            wt = u.get("water_type")
            if wt not in {"river", "lake"}:
                problems.append(f"{uid}: water unit must have water_type 'river' or 'lake'")

        # Sub-area & MPA boundary honesty check
        if kind in {"sub_area", "mpa"}:
            b = u.get("boundary")
            if not isinstance(b, dict):
                problems.append(f"{uid}: {kind} unit must include a boundary object")
            else:
                if b.get("geometry") is None:
                    if not isinstance(b.get("text"), str) or not b["text"].strip():
                        problems.append(f"{uid}: boundary.text required when boundary.geometry is null")
                    if not is_https(b.get("text_source")):
                        problems.append(f"{uid}: boundary.text_source must be https://")
                elif not isinstance(b.get("geometry"), str):
                    problems.append(f"{uid}: boundary.geometry must be null or a source path string")

        if kind == "pier":
            if u.get("place_type") != "pier":
                problems.append(f"{uid}: pier unit must have place_type='pier'")
            if not isinstance(u.get("marine_area"), str) or not u["marine_area"]:
                problems.append(f"{uid}: pier unit must specify marine_area")

        # Coordinate bounds
        lat, lon = u.get("lat"), u.get("lon")
        if (lat is None) != (lon is None):
            problems.append(f"{uid}: lat and lon must both be numbers or both be null")
        elif lat is not None:
            if not isinstance(lat, (int, float)) or not isinstance(lon, (int, float)):
                problems.append(f"{uid}: lat/lon must be numeric")
            elif not (LAT_MIN <= lat <= LAT_MAX and LON_MIN <= lon <= LON_MAX):
                problems.append(f"{uid}: coordinates ({lat}, {lon}) outside WA / Salish Sea bounds")

    # Parent existence, hierarchy rules, and cycle detection
    for uid, u in by_id.items():
        parent = u.get("parent")
        if parent is None:
            continue
        if parent not in by_id:
            problems.append(f"{uid}: parent {parent!r} does not exist in units.json")
            continue
        if parent == uid:
            problems.append(f"{uid}: unit cannot be its own parent")
            continue

        # Kind-specific parent checks
        kind = u.get("kind")
        p_kind = by_id[parent].get("kind")
        if kind == "marine_area" and p_kind != "group":
            problems.append(f"{uid}: marine_area parent {parent!r} must be a group")
        if kind == "sub_area" and p_kind != "marine_area":
            problems.append(f"{uid}: sub_area parent {parent!r} must be a marine_area")
        if kind == "pier" and p_kind not in {"marine_area", "sub_area"}:
            problems.append(f"{uid}: pier parent {parent!r} must be a marine_area or sub_area")
        if kind == "mpa" and p_kind not in {"marine_area", "sub_area"}:
            problems.append(f"{uid}: mpa parent {parent!r} must be a marine_area or sub_area")
        if kind == "dfo" and parent != "group:dfo":
            problems.append(f"{uid}: dfo parent must be 'group:dfo' (got {parent!r})")

        # Walk up to detect cycles
        seen = {uid}
        cur = parent
        while cur is not None:
            if cur in seen:
                problems.append(f"{uid}: parent cycle detected through {cur!r}")
                break
            seen.add(cur)
            cur = by_id[cur].get("parent") if cur in by_id else None

    # Coverage 1: every Marine Area in site/data/marine_areas.geojson
    if os.path.exists(GEOJSON_PATH):
        with open(GEOJSON_PATH, encoding="utf-8") as fh:
            gj = json.load(fh)
        for feat in gj.get("features", []):
            props = feat.get("properties", {})
            area = str(props.get("area") or "").strip()
            official_name = str(props.get("name") or "").strip()
            expected_id = f"ma:{area}"
            if expected_id not in by_id:
                problems.append(f"missing Marine Area from marine_areas.geojson: {expected_id} ({official_name})")
            elif official_name and by_id[expected_id].get("name") != official_name:
                problems.append(
                    f"{expected_id}: name {by_id[expected_id].get('name')!r} != geojson official name {official_name!r}"
                )
    else:
        problems.append("missing site/data/marine_areas.geojson")

    # Coverage 2: every Marine Area in data/marine_areas.csv
    if os.path.exists(MA_CSV_PATH):
        with open(MA_CSV_PATH, newline="", encoding="utf-8") as fh:
            for row in csv.DictReader(fh):
                area = (row.get("area_id") or "").strip()
                expected_id = f"ma:{area}"
                if expected_id not in by_id:
                    problems.append(f"missing Marine Area from data/marine_areas.csv: {expected_id}")

    # Coverage 3: every water in data/waters/*.json
    water_files = sorted(glob.glob(WATERS_GLOB))
    if not water_files:
        problems.append("no data/waters/*.json files found")
    for wp in water_files:
        with open(wp, encoding="utf-8") as fh:
            wdoc = json.load(fh)
        wid = str(wdoc.get("id") or "").strip()
        wtype = str(wdoc.get("type") or "").strip()
        expected_id = f"water:{wid}"
        if expected_id not in by_id:
            problems.append(f"missing water unit for {os.path.relpath(wp, ROOT)}: {expected_id}")
        else:
            if by_id[expected_id].get("water_type") != wtype:
                problems.append(
                    f"{expected_id}: water_type {by_id[expected_id].get('water_type')!r} != {wtype!r}"
                )

    # Coverage 4: every kind == 'pier' row in data/places.csv is mapped to a pier: unit
    if os.path.exists(PLACES_CSV_PATH):
        mapped_pier_names = set()
        for uid, u in by_id.items():
            if u.get("kind") == "pier":
                mapped_pier_names.add(u.get("name", "").strip().lower())
                for alias in u.get("places_csv_names") or []:
                    if isinstance(alias, str):
                        mapped_pier_names.add(alias.strip().lower())
        with open(PLACES_CSV_PATH, newline="", encoding="utf-8") as fh:
            for row in csv.DictReader(fh):
                if (row.get("kind") or "").strip().lower() == "pier":
                    pname = (row.get("name") or "").strip()
                    if pname.lower() not in mapped_pier_names:
                        problems.append(f"unmapped kind=pier row from data/places.csv: {pname!r}")

    # Coverage 5: every rule row unit id in data/rules/*.json and data/rules/**/*.json
    rule_files = sorted(set(glob.glob(RULES_GLOB, recursive=True)))
    missing_units = {}
    for rp in rule_files:
        rel = os.path.relpath(rp, ROOT)
        try:
            with open(rp, encoding="utf-8") as fh:
                rdoc = json.load(fh)
        except Exception as exc:
            problems.append(f"{rel}: invalid JSON ({exc})")
            continue

        if isinstance(rdoc, list):
            rows = rdoc
        elif isinstance(rdoc, dict):
            rows = None
            for key in ("rows", "rules"):
                val = rdoc.get(key)
                if isinstance(val, list):
                    rows = val
                    break
            if rows is None:
                problems.append(f"{rel}: rules shard must be a list of rows or an object with a 'rows' list")
                continue
        else:
            problems.append(f"{rel}: rules shard must be a list of rows or an object with a 'rows' list")
            continue

        for idx, row in enumerate(rows):
            if not isinstance(row, dict):
                problems.append(f"{rel}[{idx}]: rule row must be an object")
                continue
            uid = row.get("unit")
            if not isinstance(uid, str) or not uid.strip():
                problems.append(f"{rel}[{idx}]: missing unit id")
                continue
            uid = uid.strip()
            if uid not in by_id:
                missing_units.setdefault(uid, set()).add(rel)

    for uid in sorted(missing_units):
        files = ", ".join(sorted(missing_units[uid]))
        problems.append(f"missing unit id {uid!r} referenced by {files}")

    return problems, len(units)


def publish_site_units():
    with open(UNITS_PATH, encoding="utf-8") as fh:
        doc = json.load(fh)
    os.makedirs(os.path.dirname(SITE_UNITS_PATH), exist_ok=True)
    with open(SITE_UNITS_PATH + ".tmp", "w", encoding="utf-8", newline="\n") as fh:
        json.dump(doc, fh, ensure_ascii=False, separators=(",", ":"))
    os.replace(SITE_UNITS_PATH + ".tmp", SITE_UNITS_PATH)


def main():
    problems, count = check_units()
    if problems:
        print("check_units: FAIL")
        for p in problems:
            print("  -", p)
        return 1
    if "--publish" in sys.argv:
        publish_site_units()
    elif os.path.exists(SITE_UNITS_PATH):
        with open(UNITS_PATH, encoding="utf-8") as fh:
            src_doc = json.load(fh)
        with open(SITE_UNITS_PATH, encoding="utf-8") as fh:
            site_doc = json.load(fh)
        if src_doc != site_doc:
            print("check_units: FAIL")
            print("  - site/data/units.json is out of sync with data/units/units.json (run: python3 scripts/check_units.py --publish)")
            return 1
    print(f"check_units: PASS ({count} units)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
