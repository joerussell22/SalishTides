#!/usr/bin/env python3
"""Validate the river and lake run calendars in data/waters/*.json and merge
them into site/data/waters.json for the Rivers & Lakes calendar (waters.js).

Checks per run (bad runs are dropped with a warning, never block the build):
  - species is a known id (see SPECIES)
  - months is a non-empty list, each m in 1..12 once, s in 1..3
  - at least one source with an https URL
A water with no valid runs left is dropped too. A lake with an agency
species list and a sourced fishing facility can explicitly omit timing.

Map positions come ONLY from official sources, never from guesswork:
  - lakes: WDFW FishWA Lowland Lakes points (the same service
    scripts/fetch_stocking.py uses), matched by lake name, and by county
    when the water's region names one. Exactly one distinct point or none.
  - rivers: USGS GNIS (The National Map Gazetteer) Domestic Names for
    Washington; a stream's primary point is its mouth.
  - a lat/lon already in data/waters/<id>.json wins (its author sourced it).
Every coordinate carries its source URL. Positions found are cached in
data/waters_coords.json so the build still works offline or when a service
is down (rerunnable; --offline skips the network entirely).

Standard library only. Usage: python3 scripts/build_waters.py [--offline]
"""
import datetime as dt
import glob
import io
import json
import os
import re
import sys
import urllib.parse
import urllib.request
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "data", "waters")
CACHE = os.path.join(ROOT, "data", "waters_coords.json")
OUT = os.path.join(ROOT, "site", "data", "waters.json")
UA = "SalishTides/0.1 (github.com/joerussell22/SalishTides)"

SPECIES = {"chinook", "coho", "pink", "chum", "sockeye", "steelhead", "kokanee", "trout",
           "lake-trout", "sturgeon", "walleye", "bass", "tiger-muskie", "perch"}
KINDS = {"agency", "guide", "magazine", "forum"}
NOTE = "A run being present doesn't mean fishing is open. River rules change often: check WDFW."
RULES = "https://wdfw.wa.gov/fishing/regulations"

LAKES = "https://geodataservices.wdfw.wa.gov/arcgis/rest/services/ApplicationServices/FishWA_2014_AllLakes_PROD/MapServer"
GNIS_ZIP = "https://prd-tnm.s3.amazonaws.com/StagedProducts/GeographicNames/DomesticNames/DomesticNames_WA_Text.zip"
GNIS_PAGE = "https://edits.nationalmap.gov/apps/gaz-domestic/public/search/names/{}"
# Washington, generous box (same as scripts/check_data.py).
LAT_MIN, LAT_MAX, LON_MIN, LON_MAX = 45.5, 49.1, -125.0, -116.9


def warn(msg):
    print("  warn:", msg)


def get(url, timeout=90):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def https(u):
    return isinstance(u, str) and u.startswith("https://")


def in_wa(lat, lon):
    return isinstance(lat, (int, float)) and isinstance(lon, (int, float)) and LAT_MIN <= lat <= LAT_MAX and LON_MIN <= lon <= LON_MAX


def name_key(name):
    n = re.sub(r"\(.*?\)", " ", (name or "").upper().replace("'", ""))
    n = re.sub(r"[^A-Z0-9 ]", " ", n).replace(" LK ", " LAKE ")
    return " ".join(sorted(w for w in n.split() if w not in ("LAKE", "THE", "RESERVOIR")))


def county_hint(w):
    if w.get("county"):
        return str(w["county"]).replace(" County", "").strip().upper()
    m = re.search(r"([A-Z][A-Za-z ]+?) County", w.get("region") or "")
    return m.group(1).strip().upper() if m else None


# ---- validation ----
def clean_run(wid, r, i):
    rid = r.get("id") if isinstance(r, dict) else None
    label = f"{wid}: run {rid or '#%d' % i}"
    if not isinstance(r, dict):
        return None, f"{label}: not an object"
    if not isinstance(rid, str) or not rid.strip():
        return None, f"{label}: missing id"
    if r.get("species") not in SPECIES:
        return None, f"{label}: unknown species {r.get('species')!r}"
    ms = r.get("months")
    if not isinstance(ms, list) or not ms:
        return None, f"{label}: months must be a non-empty list"
    seen, months = set(), []
    for m in ms:
        if not isinstance(m, dict) or not isinstance(m.get("m"), int) or isinstance(m.get("m"), bool) or not 1 <= m["m"] <= 12:
            return None, f"{label}: month {m!r} needs m in 1..12"
        if not isinstance(m.get("s"), int) or isinstance(m.get("s"), bool) or not 1 <= m["s"] <= 3:
            return None, f"{label}: month {m['m']} strength must be 1..3"
        if m["m"] in seen:
            return None, f"{label}: month {m['m']} listed twice"
        seen.add(m["m"])
        months.append({"m": m["m"], "s": m["s"]})
    srcs = [s for s in (r.get("sources") or []) if isinstance(s, dict) and https(s.get("url"))]
    if not srcs:
        return None, f"{label}: needs at least one source with an https URL"
    months.sort(key=lambda m: m["m"])
    raw_units = r.get("units")
    if isinstance(raw_units, list) and raw_units and all(isinstance(u, str) and u.strip() for u in raw_units):
        units = list(dict.fromkeys(u.strip() for u in raw_units))
    else:
        units = [f"water:{wid}"]
    odd = r.get("odd_years_only") is True
    yp = r.get("year_parity") if r.get("year_parity") in ("any", "odd", "even") else ("odd" if odd else "any")
    return {
        "id": rid.strip(), "species": r["species"], "name": str(r.get("name") or r["species"]).strip(),
        "units": units,
        "months": months, "odd_years_only": odd, "year_parity": yp,
        "text": str(r.get("text") or "").strip(),
        "sources": [{"title": str(s.get("title") or s["url"]).strip(), "url": s["url"],
                     "kind": s.get("kind") if s.get("kind") in KINDS else "guide",
                     "as_of": s.get("as_of")} for s in srcs],
    }, None


def access_leads(wid):
    """Documented site types only. These never certify current access."""
    path = os.path.join(ROOT, "data", "lake_recon", wid + ".json")
    if not os.path.isfile(path):
        return []
    with open(path, encoding="utf-8") as source:
        row = json.load(source)
    methods = set()
    for p in row.get("spots", []):
        kind = p.get("type")
        if not https(p.get("source_url")):
            continue
        if kind == "boat-launch":
            methods.add("boat")
        if kind in {"pier/dock", "shore"}:
            methods.add("shore")
    return sorted(methods)


def load_waters():
    out, ids = [], set()
    for path in sorted(glob.glob(os.path.join(SRC, "*.json"))):
        base = os.path.basename(path)
        try:
            with open(path, encoding="utf-8") as fh:
                w = json.load(fh)
        except Exception as exc:
            warn(f"{base}: unreadable ({type(exc).__name__}: {exc}); skipped")
            continue
        if not isinstance(w, dict):
            warn(f"{base}: not a water object; skipped")
            continue
        wid = w.get("id") or base[:-5]
        if w.get("type") not in ("river", "lake"):
            warn(f"{base}: type must be river or lake; skipped")
            continue
        if not w.get("name"):
            warn(f"{base}: missing name; skipped")
            continue
        if wid in ids:
            warn(f"{base}: duplicate id {wid}; skipped")
            continue
        runs, rids = [], set()
        for i, r in enumerate(w.get("runs") or []):
            run, problem = clean_run(wid, r, i)
            if problem:
                warn(problem + "; run dropped")
                continue
            if run["id"] in rids:
                warn(f"{wid}: duplicate run id {run['id']}; run dropped")
                continue
            rids.add(run["id"])
            runs.append(run)
        # A civic street address is useful without a verified entrance pin.
        # Whitelist display fields so a lake center cannot become a route.
        address = None
        access = w.get("accessPoint")
        if isinstance(access, dict) and access.get("type") == "address":
            source = access.get("source")
            if (isinstance(source, dict) and https(source.get("url")) and source.get("title")
                    and all(isinstance(access.get(k), str) and access[k].strip()
                            for k in ("name", "address", "landmark"))):
                address = {k: access[k] for k in ("type", "name", "address", "landmark")}
                address["source"] = {"title": source["title"], "url": source["url"]}
        listed_only = (w["type"] == "lake" and address is not None and w.get("runs") == []
                       and in_wa(w.get("lat"), w.get("lon"))
                       and re.match(r"^https://wdfw\.wa\.gov/fishing/locations/lowland-lakes/", str(w.get("coords_url")))
                       and isinstance(w.get("species"), list) and bool(w["species"])
                       and all(isinstance(s, str) and s in SPECIES for s in w["species"]))
        if not runs and not listed_only:
            warn(f"{base}: no valid runs; water dropped")
            continue
        ids.add(wid)
        species = list(dict.fromkeys(w["species"])) if listed_only else []
        for r in runs:
            if r["species"] not in species:
                species.append(r["species"])
        note = w.get("note") if isinstance(w.get("note"), str) and "WDFW" in w.get("note", "") else NOTE
        lat, lon = w.get("lat"), w.get("lon")
        out.append({
            "id": wid, "name": w["name"].strip(), "type": w["type"], "region": (w.get("region") or "Other").strip(),
            "enters": w.get("enters"), "county_hint": county_hint(w),
            "lat": lat if in_wa(lat, lon) else None, "lon": lon if in_wa(lat, lon) else None,
            "coords": ({"source": "data/waters/" + base, "url": w.get("coords_url") if https(w.get("coords_url")) else None}
                       if in_wa(lat, lon) else None),
            "species": species, "runs": runs, "note": note,
            "rules_url": w.get("rules_url") if https(w.get("rules_url")) else RULES,
        })
        if address:
            out[-1]["accessPoint"] = address
        leads = access_leads(wid)
        if leads:
            out[-1]["accessLeads"] = leads
        if listed_only:
            out[-1]["coords"] = {"source": "WDFW", "point": "lake center", "url": w["coords_url"]}
    return out


# ---- official positions ----
def wdfw_lakes():
    q = urllib.parse.urlencode({"where": "1=1", "outFields": "OBJECTID,LakeName,CountyName", "returnGeometry": "true",
                                "outSR": "4326", "f": "json"})
    d = json.loads(get(f"{LAKES}/2/query?{q}").decode("utf-8"))
    if d.get("error"):
        raise RuntimeError(str(d["error"])[:120])
    pts = []
    for f in d.get("features") or []:
        a, g = f.get("attributes") or {}, f.get("geometry") or {}
        if g.get("x") is None or not a.get("LakeName"):
            continue
        pts.append({"oid": a.get("OBJECTID"), "name": a["LakeName"].strip(), "county": (a.get("CountyName") or "").strip().upper(),
                    "lat": round(g["y"], 5), "lon": round(g["x"], 5)})
    if len(pts) < 300:  # the layer holds about 650 lowland lakes
        raise RuntimeError(f"only {len(pts)} lake points")
    return pts


def match_lake(w, pts):
    k = name_key(w["name"])
    cands = [p for p in pts if name_key(p["name"]) == k]
    hint = w.get("county_hint")
    if hint:
        cands = [p for p in cands if p["county"] == hint]
    spots = {(round(p["lat"], 3), round(p["lon"], 3)) for p in cands}
    if len(spots) != 1:
        return None, f"{len(cands)} WDFW lake points named like '{w['name']}'" + (f" in {hint.title()} County" if hint else "")
    p = cands[0]
    url = f"{LAKES}/2/query?" + urllib.parse.urlencode({"where": f"OBJECTID={p['oid']}", "outFields": "*", "f": "html"})
    return {"lat": p["lat"], "lon": p["lon"], "source": "WDFW FishWA Lowland Lakes", "url": url,
            "matched": f"{p['name']} ({p['county'].title()} County)", "point": "lake point"}, None


def gnis_streams():
    z = zipfile.ZipFile(io.BytesIO(get(GNIS_ZIP, timeout=180)))
    name = [n for n in z.namelist() if n.lower().endswith(".txt")][0]
    rows = z.read(name).decode("utf-8-sig").splitlines()
    head = rows[0].split("|")
    ix = {h: i for i, h in enumerate(head)}
    out = []
    for line in rows[1:]:
        c = line.split("|")
        if len(c) < len(head) or c[ix["feature_class"]] != "Stream":
            continue
        try:
            lat, lon = float(c[ix["prim_lat_dec"]]), float(c[ix["prim_long_dec"]])
        except ValueError:
            continue
        out.append({"id": c[ix["feature_id"]], "name": c[ix["feature_name"]], "county": c[ix["county_name"]].upper(), "lat": lat, "lon": lon})
    if len(out) < 1000:
        raise RuntimeError(f"only {len(out)} streams")
    return out


def river_names(name):
    """'Cedar River (Lake Washington system)' -> ['Cedar River'];
    'Green / Duwamish River' -> ['Duwamish River', 'Green River'] (the last name is the lower river, so its mouth first);
    'Hoodsport Hatchery (Finch Creek)' -> ['Hoodsport Hatchery', 'Finch Creek']."""
    out = []
    base = re.sub(r"\s*\(.*?\)", "", name).strip()
    m = re.match(r"^(.+?)\s+(River|Creek)$", base)
    if "/" in base and m:
        out += [p.strip() + " " + m.group(2) for p in reversed(m.group(1).split("/")) if p.strip()]
    else:
        out.append(base)
    for inner in re.findall(r"\(([^)]*)\)", name):
        if re.search(r"\b(River|Creek)$", inner.strip()):
            out.append(inner.strip())
    return out


def match_river(w, streams):
    why = []
    for want in river_names(w["name"]):
        cands = [s for s in streams if s["name"].lower() == want.lower()]
        if len(cands) > 1 and w.get("county_hint"):
            cands = [s for s in cands if s["county"] == w["county_hint"]]
        if len(cands) == 1:
            break
        why.append(f"{len(cands)} GNIS streams named '{want}'")
    else:
        return None, "; ".join(why)
    s = cands[0]
    return {"lat": round(s["lat"], 5), "lon": round(s["lon"], 5), "source": "USGS GNIS (The National Map Gazetteer)",
            "url": GNIS_PAGE.format(s["id"]), "matched": f"{s['name']}, GNIS feature {s['id']} ({s['county'].title()} County)",
            "point": "stream mouth"}, None


def load_cache():
    try:
        with open(CACHE, encoding="utf-8") as fh:
            d = json.load(fh)
        return d.get("coords", {}) if isinstance(d, dict) else {}
    except (OSError, ValueError):
        return {}


def place(waters, offline):
    cache, today = load_cache(), dt.date.today().isoformat()
    need = [w for w in waters if w["lat"] is None]
    lakes = streams = None
    if not offline and any(w["type"] == "lake" for w in need):
        try:
            lakes = wdfw_lakes()
        except Exception as exc:
            warn(f"WDFW lake points unavailable ({type(exc).__name__}: {exc}); using cached positions")
    if not offline and any(w["type"] == "river" for w in need):
        try:
            streams = gnis_streams()
        except Exception as exc:
            warn(f"USGS GNIS unavailable ({type(exc).__name__}: {exc}); using cached positions")
    for w in need:
        pts = lakes if w["type"] == "lake" else streams
        hit = why = None
        if pts is not None:
            hit, why = (match_lake if w["type"] == "lake" else match_river)(w, pts)
            if hit:
                hit["as_of"] = today
                cache[w["id"]] = hit
            else:
                cache.pop(w["id"], None)  # the official source no longer gives one place
        else:
            hit = cache.get(w["id"])
            why = "no cached position"
        if hit and in_wa(hit.get("lat"), hit.get("lon")) and https(hit.get("url")):
            w["lat"], w["lon"] = hit["lat"], hit["lon"]
            w["coords"] = {k: hit.get(k) for k in ("source", "url", "matched", "point", "as_of")}
        else:
            warn(f"{w['id']}: no map position ({why})")
    if not offline and (lakes is not None or streams is not None):
        with open(CACHE, "w", encoding="utf-8") as fh:
            json.dump({"note": "Map positions found by scripts/build_waters.py from WDFW FishWA lake points and USGS GNIS. "
                               "Regenerated on each online build; used when those services are down.",
                       "coords": dict(sorted(cache.items()))}, fh, indent=1, ensure_ascii=False)
            fh.write("\n")


def main():
    offline = "--offline" in sys.argv
    waters = load_waters()
    place(waters, offline)
    waters.sort(key=lambda w: (w["region"].lower(), w["type"] != "river", w["name"].lower()))
    for w in waters:
        w.pop("county_hint", None)
    doc = {"generated_utc": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z"),
           "note": NOTE, "rules_url": RULES,
           "coords_note": "Map positions only from official sources: WDFW FishWA lake points (lakes) and USGS GNIS river mouths (rivers). Waters without one are listed only.",
           "count": len(waters), "run_count": sum(len(w["runs"]) for w in waters), "waters": waters}
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as fh:
        json.dump(doc, fh, indent=1, ensure_ascii=False)
    placed = sum(1 for w in waters if w["lat"] is not None)
    print(f"build_waters: {len(waters)} waters, {doc['run_count']} runs, {placed} on the map -> {os.path.relpath(OUT, ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
