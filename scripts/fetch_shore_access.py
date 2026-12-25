#!/usr/bin/env python3
"""Stdlib-only collector for WA statewide legal shore & bank access snapshots.

Writes atomic JSON snapshots under data/shore/<source_id>.json with source_url,
fetched_at, last_edit_date, attribution, and count. Run by hand or from the
monthly workflow (.github/workflows/refresh_shore_data.yml) — never in pages.yml.

Fail-closed: on HTTP/JSON error, schema drift, or >20% count drop vs the last
good snapshot, keeps the existing snapshot untouched and exits non-zero.
Ecology Public Beach Access (layer 2004) is intentionally omitted pending
commercial-use clearance.
"""
import datetime as dt
import json
import os
import sys
import tempfile
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, "data", "shore")
UA = "Mozilla/5.0 (SalishTides shore-access refresh)"
MAX_PAGES = 100
DROP_RATIO = 0.80

DNR_ALLOWED_WHERE = (
    "MANAGER IN ("
    "'WA Dept of Fish and Wildlife','WA State Parks and Recreation Commission',"
    "'US Forest Service','US Bureau of Land Management','US Bureau of Reclamation',"
    "'Army Corps of Engineers','US Fish and Wildlife Service','National Park Service',"
    "'County','City or Municipality')"
)

SOURCES = [
    {
        "id": "wdfw_water_access_points",
        "url": "https://geodataservices.wdfw.wa.gov/arcgis/rest/services/WP_RealEstate/WaterAccessSites/MapServer/1",
        "where": "1=1",
        "out_fields": "ManagedPlaceOID,WaterAccessSiteName,County,ManagingEntity,ClosureType,OpenDates,ParkingLots,ADAParkingStalls,BoatRamps,HandLaunches,FishingPlatforms,Restrooms,ADARestrooms,CampingAllowed,Notes",
        "required_fields": ("ManagedPlaceOID", "WaterAccessSiteName", "County", "ManagingEntity"),
        "min_count": 400, "page_size": 1000, "geom_prec": 5, "max_offset": None,
        "attribution": "WA Dept. of Fish and Wildlife (WDFW)",
    },
    {
        "id": "wdfw_water_access_boundaries",
        "url": "https://geodataservices.wdfw.wa.gov/arcgis/rest/services/WP_RealEstate/WaterAccessSites/MapServer/0",
        "where": "1=1",
        "out_fields": "ManagedPlaceOID,WaterAccessSiteName,County,ManagingEntity,ClosureType,Notes",
        "required_fields": ("ManagedPlaceOID", "WaterAccessSiteName", "County"),
        "min_count": 400, "page_size": 500, "geom_prec": 4, "max_offset": 0.0002,
        "attribution": "WA Dept. of Fish and Wildlife (WDFW)",
    },
    {
        "id": "wdfw_shore_fishing_sites",
        "url": "https://geodataservices.wdfw.wa.gov/arcgis/rest/services/FP_FishMaps/ShoreFishingSites/MapServer/0",
        "where": "1=1",
        "out_fields": "AccessSiteID,LakeName,County,Description,Latitude,Longitude",
        "required_fields": ("AccessSiteID", "LakeName", "County"),
        "min_count": 600, "page_size": 1000, "geom_prec": 5, "max_offset": None,
        "attribution": "WA Dept. of Fish and Wildlife (WDFW)",
    },
    {
        "id": "wdfw_public_fishing_piers",
        "url": "https://geodataservices.wdfw.wa.gov/arcgis/rest/services/FP_Projects/MajorFishingArea/MapServer/1",
        "where": "1=1",
        "out_fields": "*",
        "required_fields": ("GeoWeb.DBO.MFA_Public_Pier.PierID", "GeoWeb.dbo.Fish_MapsPiers_V.PierName"),
        "min_count": 50, "page_size": 500, "geom_prec": 5, "max_offset": None,
        "attribution": "WA Dept. of Fish and Wildlife (WDFW)",
    },
    {
        "id": "dnr_aquatic_parcels",
        "url": "https://gis.dnr.wa.gov/site3/rest/services/Aquatics/Washington_State_Aquatic_Lands_and_Boundaries/MapServer/1",
        "where": "1=1",
        "out_fields": "OBJECTID,AQPRCL_TYPE_CD,AQPRCL_CLASS_CD,AQPRCL_DESG_CD,OWNER_AGENT_NM,MANAGER_AGENT_NM",
        "required_fields": ("OBJECTID", "AQPRCL_TYPE_CD", "OWNER_AGENT_NM"),
        "min_count": 40000, "page_size": 5000, "geom_prec": 4, "max_offset": 0.0005,
        "attribution": "WA Dept. of Natural Resources (DNR)",
    },
    {
        "id": "dnr_major_public_lands",
        "url": "https://gis.dnr.wa.gov/site3/rest/services/Public_Boundaries/WADNR_PUBLIC_Major_Public_Lands_NonDNR/MapServer/1",
        "where": DNR_ALLOWED_WHERE,
        "out_fields": "OBJECTID,NAME,OWNER,MANAGER",
        "required_fields": ("OBJECTID", "NAME", "MANAGER"),
        "min_count": 5000, "page_size": 1000, "geom_prec": 4, "max_offset": 0.0005,
        "attribution": "WA Dept. of Natural Resources (DNR)",
    },
    {
        "id": "wa_state_parks",
        "url": "https://services5.arcgis.com/4LKAHwqnBooVDUlX/arcgis/rest/services/ParkBoundaries/FeatureServer/2",
        "where": "1=1",
        "out_fields": "OBJECTID,ParkName,Category,WebPage,PublicRoadAccess,Lat_Entrance,Long_Entrance",
        "required_fields": ("OBJECTID", "ParkName", "PublicRoadAccess"),
        "min_count": 180, "page_size": 500, "geom_prec": 4, "max_offset": 0.0002,
        "attribution": "WA State Parks and Recreation Commission",
    },
    {
        "id": "seattle_shoreline_street_ends",
        "url": "https://services.arcgis.com/ZOyb2t4B0UYuYNYH/arcgis/rest/services/Shoreline_Street_Ends/FeatureServer/0",
        "where": "CURRENT_STATUS = 'INSVC'",
        "out_fields": "OBJECTID,UNITID,UNITDESC,INTERSECTION,CURRENT_STATUS,CATEGORY,SHORELINE_IMAGE",
        "required_fields": ("UNITID", "CURRENT_STATUS"),
        "min_count": 80, "page_size": 500, "geom_prec": 5, "max_offset": None,
        "attribution": "Seattle Dept. of Transportation (SDOT)",
    },
]


def fetch_json(url, params=None, timeout=120):
    full = url + ("/query?" + urllib.parse.urlencode(params) if params else "?f=json")
    req = urllib.request.Request(full, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        if resp.status != 200:
            raise RuntimeError(f"HTTP {resp.status} for {url}")
        data = json.load(resp)
    if "error" in data:
        raise RuntimeError(f"ArcGIS error for {url}: {data['error']}")
    return data


def _epoch_ms_to_iso(ms):
    if not ms:
        return None
    return dt.datetime.fromtimestamp(ms / 1000, tz=dt.timezone.utc).strftime("%Y-%m-%d")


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


def write_atomic(path, payload):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=os.path.dirname(path), prefix=".tmp-", suffix=".json")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            json.dump(payload, fh, separators=(",", ":"), ensure_ascii=False)
        os.replace(tmp, path)
    except Exception:
        if os.path.exists(tmp):
            os.unlink(tmp)
        raise


def refresh_source(src, out_dir=OUT_DIR, fetcher=fetch_json, today=None):
    path = os.path.join(out_dir, f"{src['id']}.json")
    prev_count = None
    if os.path.exists(path):
        try:
            with open(path, encoding="utf-8") as fh:
                prev_count = json.load(fh).get("count")
        except Exception:
            prev_count = None
    try:
        features, last_edit = fetch_layer(src, fetcher=fetcher)
        validate_features(src, features, prev_count=prev_count)
        fetched_at = today or dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")
        payload = {
            "source_id": src["id"],
            "source_url": src["url"],
            "attribution": src["attribution"],
            "fetched_at": fetched_at,
            "last_edit_date": last_edit,
            "count": len(features),
            "features": features,
        }
        write_atomic(path, payload)
        return True, f"{src['id']}: {len(features)} features (saved)"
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
