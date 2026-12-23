#!/usr/bin/env python3
"""Build site/data/launch_details.json from data/launch_details/batch*.json.

Each batch is a list of researched launch records (name, lat, lon, operator,
lanes, fee, ..., photo, sources[]). This script:

  * merges the batches and matches each record to a kind=launch feature in
    site/data/places.geojson by exact name and position within 100 m
    (unmatched records are reported and left out);
  * normalizes field names (hazards_notes / hazards/notes / notes -> hazards,
    low_tide_notes -> low_tide) and value types;
  * validates sourcing: a record keeps its detail fields only if it has at
    least one source with an https URL; a photo needs url, page_url, author
    and license;
  * flags closures as status closed|caution|open, citing the source that
    reported it (rules below, applied to the record's own text);
  * pulls a numeric low-tide launch limit (ft, MLLW) when a source states one
    ("Minimum tide recommended for launching: 0.0 ft", "launched up to a
    zero tide").

Keyed by a stable id: slug(name)-<lat 4dp>-<lon 4dp> (from the places
feature). Standard library only. Never blocks the build: on a problem it
reports and drops the record. Run: python3 scripts/build_launch_details.py
"""
import datetime
import glob
import json
import math
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC_GLOB = os.path.join(ROOT, "data", "launch_details", "batch*.json")
PLACES = os.path.join(ROOT, "site", "data", "places.geojson")
OUT = os.path.join(ROOT, "site", "data", "launch_details.json")
MAX_M = 100

ALIASES = {
    "hazards_notes": "hazards", "hazards/notes": "hazards", "notes": "hazards", "hazards": "hazards",
    "low_tide_notes": "low_tide", "low_tide": "low_tide",
}
TEXT_FIELDS = ["operator", "address", "official_url", "surface", "boarding_float", "fee", "payment", "parking",
               "hours", "restrooms", "fuel_nearby", "low_tide", "hazards", "nearby_fishing"]
GENERIC_SRC = re.compile(r"gis\.ecology\.wa\.gov|commons\.wikimedia\.org", re.I)

# Status rules, checked in order against hazards + hours + low_tide text.
# months: only applies in those months (seasonal float/dock removal).
# src: regex for the source URL that reported it (else first non-generic source).
RULES = [
    {"status": "closed", "re": r"closed indefinitely", "say": "Boat launch closed indefinitely"},
    {"status": "closed", "re": r"permanently closed", "say": "Ramp listed as permanently closed", "src": r"whidbeycamano|southwhidbeyrecord"},
    {"status": "caution", "re": r"marina construction area is closed to public access", "say": "Marina construction area closed to public access (USACE emergency repairs); call City of Ocean Shores (360) 289-2022 to confirm launch access", "src": r"osgov\.com", "date": True},
    {"status": "caution", "re": r"road to (the )?boat launch closed", "say": "Road to the launch closed", "date": True},
    {"status": "caution", "re": r"docks? removed for the winter", "say": "Docks removed for the winter", "months": [10, 11, 12, 1, 2, 3, 4], "date": True},
    {"status": "caution", "re": r"floats? removed for (the )?winter", "say": "Boarding floats removed for the winter", "months": [10, 11, 12, 1, 2, 3, 4]},
    {"status": "caution", "re": r"float removed in november", "say": "Float removed for the winter (back in May)", "months": [11, 12, 1, 2, 3, 4]},
    {"status": "caution", "re": r"launch docks are removed in winter", "say": "Launch docks removed for the winter", "months": [11, 12, 1, 2, 3]},
    {"status": "caution", "re": r"dock installed in april and removed in october", "say": "Dock removed for the winter (back in April)", "months": [10, 11, 12, 1, 2, 3]},
]
HAND_CARRY = re.compile(r"hand[- ]?(carry|launched)\b[^.]{0,40}\bonly|\bhand[- ]carry only", re.I)
LIMIT_RES = [
    re.compile(r"minimum tide[^.:]*:?\s*(-?\d+(?:\.\d+)?)\s*ft", re.I),
    re.compile(r"launch(?:ed)? (?:up )?to an? (zero|-?\d+(?:\.\d+)? ?ft) tide", re.I),
]


def slug(s):
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


def metres(lat1, lon1, lat2, lon2):
    k = math.pi / 180
    x = (lon2 - lon1) * k * math.cos((lat1 + lat2) / 2 * k)
    return math.hypot(x, (lat2 - lat1) * k) * 6371000


def https(u):
    return isinstance(u, str) and u.lower().startswith("https://")


def clean_text(v):
    if v is None:
        return None
    if isinstance(v, (int, float)) and not isinstance(v, bool):
        return v
    v = re.sub(r"\s+", " ", str(v)).strip()
    return v or None


def pick_source(sources, pattern=None):
    if pattern:
        for s in sources:
            if re.search(pattern, s["url"], re.I):
                return s
    for s in sources:
        if not GENERIC_SRC.search(s["url"]):
            return s
    return sources[0]


def status_for(rec, sources, today):
    text = " ".join(str(rec.get(k) or "") for k in ("hazards", "hours", "low_tide"))
    for r in RULES:
        if not re.search(r["re"], text, re.I):
            continue
        if r.get("months") and today.month not in r["months"]:
            continue
        s = pick_source(sources, r.get("src"))
        as_of = s.get("as_of")
        if r.get("date"):
            m = re.search(r"(?:alert\s*)?(20\d\d-\d\d-\d\d)", text, re.I)
            if m:
                as_of = m.group(1)
        return {"status": r["status"], "say": r["say"], "source": {"title": s["title"], "url": s["url"]}, "as_of": as_of}
    return {"status": "open"}


def low_tide_limit(text):
    if not text:
        return None
    for rx in LIMIT_RES:
        m = rx.search(text)
        if m:
            g = m.group(1).lower().replace("ft", "").strip()
            return 0.0 if g == "zero" else float(g)
    return None


def main():
    today = datetime.date.today()
    with open(PLACES, encoding="utf-8") as fh:
        launches = [f for f in json.load(fh)["features"] if f["properties"].get("kind") == "launch"]
    by_name = {}
    for f in launches:
        by_name.setdefault(f["properties"]["name"], []).append(f)

    out, unmatched, dropped, seen = {}, [], [], set()
    files = sorted(glob.glob(SRC_GLOB))
    total = 0
    for path in files:
        try:
            with open(path, encoding="utf-8") as fh:
                batch = json.load(fh)
        except (OSError, ValueError) as e:
            print(f"build_launch_details: skipping {os.path.basename(path)}: {e}", file=sys.stderr)
            continue
        for raw in batch:
            total += 1
            name = raw.get("name")
            try:
                lat, lon = float(raw["lat"]), float(raw["lon"])
            except (KeyError, TypeError, ValueError):
                dropped.append(f"{name}: no position")
                continue
            feat = None
            for f in by_name.get(name, []):
                c = f["geometry"]["coordinates"]
                if metres(lat, lon, c[1], c[0]) <= MAX_M:
                    feat = f
                    break
            if not feat:
                unmatched.append(name)
                continue
            c = feat["geometry"]["coordinates"]
            pid = f"{slug(name)}-{c[1]:.4f}-{c[0]:.4f}"
            if pid in seen:
                dropped.append(f"{name}: duplicate record")
                continue
            seen.add(pid)

            rec = {}
            for k, v in raw.items():
                nk = ALIASES.get(k, k)
                if rec.get(nk) is None:
                    rec[nk] = v
            sources = [{"title": clean_text(s.get("title")) or s["url"], "url": s["url"], "as_of": s.get("as_of")}
                       for s in (rec.get("sources") or []) if isinstance(s, dict) and https(s.get("url"))]
            d = {"name": name, "lat": c[1], "lon": c[0]}
            if raw.get("marine_area"):
                d["marine_area"] = str(raw["marine_area"])
            for meta_key in ("ocean_marine_area", "unit_id", "coast_bar", "wave_buoy", "tide_station", "current_station"):
                if raw.get(meta_key):
                    d[meta_key] = str(raw[meta_key])
            fields = {k: clean_text(rec.get(k)) for k in TEXT_FIELDS}
            if fields.get("official_url") and not https(fields["official_url"]):
                fields["official_url"] = None
            lanes = rec.get("lanes")
            try:
                fields["lanes"] = int(lanes) if lanes not in (None, "") else None
            except (TypeError, ValueError):
                fields["lanes"] = None
            photo = rec.get("photo")
            if isinstance(photo, dict) and all(https(photo.get(k)) for k in ("url", "page_url")) and photo.get("author") and photo.get("license"):
                fields["photo"] = {k: clean_text(photo.get(k)) for k in ("url", "page_url", "author", "license", "caption_note") if photo.get(k)}
            elif photo:
                dropped.append(f"{name}: photo missing url/page_url/author/license")
            known = {k: v for k, v in fields.items() if v is not None}
            if known and not sources:
                dropped.append(f"{name}: {len(known)} fields with no https source; fields dropped")
                known = {}
            d.update(known)
            d["sources"] = sources
            d.update(status_for(d, sources, today) if sources else {"status": "open"})
            if (d.get("surface") and HAND_CARRY.search(d["surface"])) or HAND_CARRY.search(d.get("hazards") or ""):
                d["hand_carry_only"] = True
            lim = low_tide_limit(d.get("low_tide"))
            if lim is not None:
                d["low_tide_limit_ft"] = lim
            out[pid] = d

    doc = {
        "generated_utc": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "note": "Researched launch details; each record lists its sources. Status from operator/news notices as of the dates given. Check on site.",
        "launches": dict(sorted(out.items())),
    }
    tmp = OUT + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(doc, fh, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, OUT)
    st = {}
    for d in out.values():
        st[d["status"]] = st.get(d["status"], 0) + 1
    print(f"build_launch_details: {len(out)}/{total} records matched to {len(launches)} launches; status {st}; "
          f"hand-carry {sum(1 for d in out.values() if d.get('hand_carry_only'))}; "
          f"low-tide limits {sum(1 for d in out.values() if 'low_tide_limit_ft' in d)}; photos {sum(1 for d in out.values() if 'photo' in d)}")
    for n in unmatched:
        print(f"  unmatched: {n}")
    for n in dropped:
        print(f"  dropped: {n}")
    for d in out.values():
        if d["status"] != "open":
            print(f"  {d['status']}: {d['name']} — {d['say']} ({d['source']['title']}, {d['as_of']})")


if __name__ == "__main__":
    main()
