#!/usr/bin/env python3
"""Stdlib-only collector for WA statewide legal shore & bank access snapshots.

Writes atomic plain-JSON snapshots under data/shore/ with full legal precision
(geometryPrecision=6, no maxAllowableOffset, generalization_m <= 1 m). Any
source whose plain JSON exceeds 25 MB is split by WA county under
data/shore/<source_id>/<county>.json (no gzip). Run by hand; never in pages.yml.

Fail-closed: on HTTP/JSON error, schema drift, or >20% count drop vs the last
good snapshot, keeps the existing snapshot(s) untouched and exits non-zero.
Ecology Public Beach Access (layer 2004) is omitted pending commercial terms.
"""
import datetime as dt
import glob
import json
import os
import re
import sys
import tempfile
import urllib.parse
import urllib.request

from safe_read import read_capped

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, "data", "shore")
UA = "Mozilla/5.0 (SalishTides shore-access refresh)"
MAX_PAGES = 100
DROP_RATIO = 0.80
MAX_FILE_BYTES = 25 * 1024 * 1024
MAX_REPLY_BYTES = 64 * 1024 * 1024  # over the shared 20 MB cap: one page of DNR aquatic parcels is 31 MB (2026-12-25)
WA_COUNTIES_URL = "https://gis.dnr.wa.gov/site3/rest/services/Public_Boundaries/WADNR_PUBLIC_Cadastre_OpenData/FeatureServer/11"

DNR_ALLOWED_WHERE = (
    "MANAGER IN ("
    "'WA Dept of Fish and Wildlife','WA State Parks and Recreation Commission',"
    "'US Forest Service','US Bureau of Land Management','US Bureau of Reclamation',"
    "'Army Corps of Engineers','US Fish and Wildlife Service','National Park Service',"
    "'County','City or Municipality')"
)

SOURCES = [
    {
        "id": "wdfw_water_access_points", "is_boundary": False,
        "url": "https://geodataservices.wdfw.wa.gov/arcgis/rest/services/WP_RealEstate/WaterAccessSites/MapServer/1",
        "where": "1=1",
        "out_fields": "ManagedPlaceOID,WaterAccessSiteName,County,ManagingEntity,ClosureType,OpenDates,ParkingLots,ADAParkingStalls,BoatRamps,HandLaunches,FishingPlatforms,Restrooms,ADARestrooms,CampingAllowed,Notes",
        "required_fields": ("ManagedPlaceOID", "WaterAccessSiteName", "County", "ManagingEntity", "ClosureType", "OpenDates"),
        "min_count": 400, "page_size": 1000, "geom_prec": 6, "max_offset": None,
        "attribution": "WA Dept. of Fish and Wildlife (WDFW)",
    },
    {
        "id": "wdfw_water_access_boundaries", "is_boundary": True,
        "url": "https://geodataservices.wdfw.wa.gov/arcgis/rest/services/WP_RealEstate/WaterAccessSites/MapServer/0",
        "where": "1=1",
        "out_fields": "ManagedPlaceOID,WaterAccessSiteName,County,ManagingEntity,ClosureType,OpenDates,Notes",
        "required_fields": ("ManagedPlaceOID", "WaterAccessSiteName", "County", "ClosureType", "OpenDates"),
        "min_count": 400, "page_size": 500, "geom_prec": 6, "max_offset": None,
        "attribution": "WA Dept. of Fish and Wildlife (WDFW)",
    },
    {
        "id": "wdfw_shore_fishing_sites", "is_boundary": False,
        "url": "https://geodataservices.wdfw.wa.gov/arcgis/rest/services/FP_FishMaps/ShoreFishingSites/MapServer/0",
        "where": "1=1",
        "out_fields": "AccessSiteID,LakeName,County,Description,Latitude,Longitude",
        "required_fields": ("AccessSiteID", "LakeName", "County"),
        "min_count": 600, "page_size": 1000, "geom_prec": 6, "max_offset": None,
        "attribution": "WA Dept. of Fish and Wildlife (WDFW)",
    },
    {
        "id": "wdfw_public_fishing_piers", "is_boundary": False,
        "url": "https://geodataservices.wdfw.wa.gov/arcgis/rest/services/FP_Projects/MajorFishingArea/MapServer/1",
        "where": "1=1",
        "out_fields": "*",
        "required_fields": ("GeoWeb.DBO.MFA_Public_Pier.PierID", "GeoWeb.dbo.Fish_MapsPiers_V.PierName"),
        "min_count": 50, "page_size": 500, "geom_prec": 6, "max_offset": None,
        "attribution": "WA Dept. of Fish and Wildlife (WDFW)",
    },
    {
        "id": "dnr_aquatic_parcels", "is_boundary": True,
        "url": "https://gis.dnr.wa.gov/site3/rest/services/Aquatics/Washington_State_Aquatic_Lands_and_Boundaries/MapServer/1",
        "where": "1=1",
        "out_fields": "OBJECTID,AQPRCL_TYPE_CD,AQPRCL_CLASS_CD,AQPRCL_DESG_CD,OWNER_AGENT_NM,MANAGER_AGENT_NM",
        "required_fields": ("OBJECTID", "AQPRCL_TYPE_CD", "OWNER_AGENT_NM"),
        "min_count": 40000, "page_size": 5000, "geom_prec": 6, "max_offset": None,
        "attribution": "WA Dept. of Natural Resources (DNR)",
    },
    {
        "id": "dnr_major_public_lands", "is_boundary": True,
        "url": "https://gis.dnr.wa.gov/site3/rest/services/Public_Boundaries/WADNR_PUBLIC_Major_Public_Lands_NonDNR/MapServer/1",
        "where": DNR_ALLOWED_WHERE,
        "out_fields": "OBJECTID,NAME,OWNER,MANAGER",
        "required_fields": ("OBJECTID", "NAME", "MANAGER"),
        "min_count": 5000, "page_size": 1000, "geom_prec": 6, "max_offset": None,
        "attribution": "WA Dept. of Natural Resources (DNR)",
    },
    {
        "id": "wa_state_parks", "is_boundary": True,
        "url": "https://services5.arcgis.com/4LKAHwqnBooVDUlX/arcgis/rest/services/ParkBoundaries/FeatureServer/2",
        "where": "1=1",
        "out_fields": "OBJECTID,ParkName,Category,WebPage,PublicRoadAccess,Lat_Entrance,Long_Entrance",
        "required_fields": ("OBJECTID", "ParkName", "PublicRoadAccess"),
        "min_count": 180, "page_size": 500, "geom_prec": 6, "max_offset": None,
        "attribution": "WA State Parks and Recreation Commission",
    },
    {
        "id": "seattle_shoreline_street_ends", "is_boundary": False,
        "url": "https://services.arcgis.com/ZOyb2t4B0UYuYNYH/arcgis/rest/services/Shoreline_Street_Ends/FeatureServer/0",
        "where": "CURRENT_STATUS = 'INSVC'",
        "out_fields": "OBJECTID,UNITID,UNITDESC,INTERSECTION,CURRENT_STATUS,CATEGORY,SHORELINE_IMAGE",
        "required_fields": ("UNITID", "CURRENT_STATUS", "CATEGORY"),
        "min_count": 80, "page_size": 500, "geom_prec": 6, "max_offset": None,
        "attribution": "Seattle Dept. of Transportation (SDOT)",
    },
]


def generalization_m(src):
    deg = src.get("max_offset") or (10 ** -src["geom_prec"])
    return round(deg * 111320.0, 2)


def fetch_json(url, params=None, timeout=180):
    full = url + ("/query?" + urllib.parse.urlencode(params) if params else "?f=json")
    req = urllib.request.Request(full, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        if resp.status != 200:
            raise RuntimeError(f"HTTP {resp.status} for {url}")
        data = json.loads(read_capped(resp, MAX_REPLY_BYTES))
    if "error" in data:
        raise RuntimeError(f"ArcGIS error for {url}: {data['error']}")
    return data


def _epoch_ms_to_iso(ms):
    return dt.datetime.fromtimestamp(ms / 1000, tz=dt.timezone.utc).strftime("%Y-%m-%d") if ms else None


def fetch_layer(src, fetcher=fetch_json):
    meta = fetcher(src["url"], None)
    last_edit = _epoch_ms_to_iso((meta.get("editingInfo") or {}).get("lastEditDate"))
    features, offset = [], 0
    for _ in range(MAX_PAGES):
        params = {
            "where": src["where"], "outFields": src["out_fields"], "outSR": 4326,
            "geometryPrecision": src["geom_prec"], "resultOffset": offset,
            "resultRecordCount": src["page_size"], "f": "json",
        }
        if src.get("max_offset"):
            params["maxAllowableOffset"] = src["max_offset"]
        page = fetcher(src["url"], params)
        batch = page.get("features") or []
        features.extend(batch)
        if not page.get("exceededTransferLimit") or not batch:
            break
        offset += len(batch)
    else:
        raise RuntimeError(f"{src['id']}: exceeded {MAX_PAGES} pages")
    return features, last_edit


def validate_features(src, features, prev_count=None):
    n = len(features)
    if n < src["min_count"]:
        raise ValueError(f"{src['id']}: count {n} below minimum {src['min_count']}")
    if prev_count and n < prev_count * DROP_RATIO:
        raise ValueError(f"{src['id']}: count {n} dropped >20% from previous {prev_count}")
    sample = features[0].get("attributes") or {}
    missing = [f for f in src["required_fields"] if f not in sample]
    if missing:
        raise ValueError(f"{src['id']}: missing required fields {missing}")


def write_atomic_bytes(path, raw_bytes):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=os.path.dirname(path), prefix=".tmp-", suffix=".json")
    try:
        with os.fdopen(fd, "wb") as fh:
            fh.write(raw_bytes)
        os.replace(tmp, path)
    except Exception:
        if os.path.exists(tmp):
            os.unlink(tmp)
        raise


def _inside(px, py, ring):
    c = False
    for i in range(len(ring)):
        x1, y1 = ring[i - 1]
        x2, y2 = ring[i]
        if (y1 > py) != (y2 > py) and px < (x2 - x1) * (py - y1) / (y2 - y1) + x1:
            c = not c
    return c


def _load_wa_counties(fetcher=fetch_json):
    d = fetcher(WA_COUNTIES_URL, {
        "where": "1=1", "outFields": "JURISDICT_LABEL_NM", "outSR": 4326,
        "maxAllowableOffset": 0.002, "geometryPrecision": 4, "f": "json",
    })
    counties = []
    for f in d.get("features") or []:
        name = (f["attributes"].get("JURISDICT_LABEL_NM") or "").strip()
        slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
        rings = (f.get("geometry") or {}).get("rings") or []
        xs = [p[0] for r in rings for p in r]
        ys = [p[1] for r in rings for p in r]
        if slug and xs:
            counties.append((slug, name, (min(xs), min(ys), max(xs), max(ys)), rings, ((min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2)))
    return counties


def _feature_point(feat):
    g = feat.get("geometry") or {}
    if "x" in g and "y" in g:
        return g["x"], g["y"]
    rings = g.get("rings") or []
    if rings and rings[0]:
        return rings[0][0][0], rings[0][0][1]
    return None


def _assign_county(pt, counties):
    if not pt or not counties:
        return "unknown", "Unknown"
    px, py = pt
    for slug, name, (x0, y0, x1, y1), rings, _ in counties:
        if x0 <= px <= x1 and y0 <= py <= y1 and sum(_inside(px, py, r) for r in rings) % 2 == 1:
            return slug, name
    best = min(counties, key=lambda c: (px - c[4][0]) ** 2 + (py - c[4][1]) ** 2)
    return best[0], best[1]


def _previous_count(src_id, out_dir):
    single = os.path.join(out_dir, f"{src_id}.json")
    if os.path.exists(single):
        try:
            with open(single, encoding="utf-8") as fh:
                return json.load(fh).get("count")
        except Exception:
            return None
    shards = sorted(glob.glob(os.path.join(out_dir, src_id, "*.json")))
    if shards:
        total = 0
        for p in shards:
            try:
                with open(p, encoding="utf-8") as fh:
                    total += int(json.load(fh).get("count") or 0)
            except Exception:
                return None
        return total or None
    return None


def refresh_source(src, out_dir=OUT_DIR, fetcher=fetch_json, today=None, counties_cache=None):
    prev_count = _previous_count(src["id"], out_dir)
    try:
        features, last_edit = fetch_layer(src, fetcher=fetcher)
        validate_features(src, features, prev_count=prev_count)
        fetched_at = today or dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")
        base_meta = {
            "source_id": src["id"],
            "source_url": src["url"],
            "attribution": src["attribution"],
            "fetched_at": fetched_at,
            "last_edit_date": last_edit,
            "generalization_m": generalization_m(src),
        }
        payload = {**base_meta, "count": len(features), "features": features}
        raw = json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
        single = os.path.join(out_dir, f"{src['id']}.json")
        shard_dir = os.path.join(out_dir, src["id"])
        if len(raw) <= MAX_FILE_BYTES:
            write_atomic_bytes(single, raw)
            return True, f"{src['id']}: {len(features)} features ({len(raw)/1e6:.2f} MB, saved)"
        counties = counties_cache if counties_cache is not None else _load_wa_counties(fetcher=fetcher)
        by_county = {}
        for feat in features:
            slug, cname = _assign_county(_feature_point(feat), counties)
            by_county.setdefault((slug, cname), []).append(feat)
        written = set()
        for (slug, cname), feats in sorted(by_county.items()):
            shard_bytes = json.dumps(
                {**base_meta, "county": cname, "count": len(feats), "features": feats},
                separators=(",", ":"), ensure_ascii=False,
            ).encode("utf-8")
            if len(shard_bytes) > MAX_FILE_BYTES:
                raise ValueError(f"{src['id']}/{slug}: shard {len(shard_bytes)/1e6:.1f} MB exceeds 25 MB")
            shard_path = os.path.join(shard_dir, f"{slug}.json")
            write_atomic_bytes(shard_path, shard_bytes)
            written.add(os.path.abspath(shard_path))
        if os.path.exists(single):
            os.unlink(single)
        for old in glob.glob(os.path.join(shard_dir, "*.json")):
            if os.path.abspath(old) not in written:
                os.unlink(old)
        return True, f"{src['id']}: {len(features)} features split across {len(by_county)} counties (saved)"
    except Exception as exc:
        return False, f"{src['id']}: FAILED ({exc}); kept previous snapshot"


def main(argv=None):
    wanted = set(argv or sys.argv[1:])
    targets = [s for s in SOURCES if not wanted or s["id"] in wanted]
    failures = 0
    for src in targets:
        ok, msg = refresh_source(src)
        print(msg)
        if not ok:
            failures += 1
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
