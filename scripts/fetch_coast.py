#!/usr/bin/env python3
"""Fetch official Washington ocean-coast bar safety reports, NWS bar forecasts,
and NDBC wave buoy observations, and write site/data/coast.json.

Sources (official U.S. government public domain, keyless, standard library only):
  - USCG District 13 Local Bar Observations & Restrictions via NOAA/NWS Portland:
      https://www.weather.gov/source/pqr/barcams/AllBars.xml
      (human page: https://www.weather.gov/pqr/allbars)
  - NWS Coastal Waters Forecasts & active marine alerts via api.weather.gov:
      SEW CWF zone PZZ110 (Grays Harbor Bar), PQR CWF zone PZZ210 (Columbia River Bar),
      plus active alerts for PZZ110, PZZ210, PZZ153.
  - NOAA NDBC wave buoys (realtime2 stdmet):
      46211 Grays Harbor (CDIP 036), 46029 Columbia River Bar,
      46041 Cape Elizabeth / La Push, 46087 Neah Bay.
  - WDFW official Marine Area & ocean species pages (links only — never stated seasons).

Fail-closed: every bar and buoy records status "ok" or "unavailable" with its
own observation/issue timestamp. Stale or missing readings are never guessed.
Run: python3 scripts/fetch_coast.py
"""
import datetime as dt
import json
import os
import re
import sys
import urllib.request
import xml.etree.ElementTree as ET

try:
    from zoneinfo import ZoneInfo
except ImportError:  # pragma: no cover
    ZoneInfo = None

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "site", "data", "coast.json")
UA = "SalishTides/0.1 (github.com/joerussell22/SalishTides)"
M_TO_FT = 3.28084
MS_TO_KT = 1.943844

ALLBARS_XML = "https://www.weather.gov/source/pqr/barcams/AllBars.xml"
ALLBARS_PAGE = "https://www.weather.gov/pqr/allbars"
NWS_API = "https://api.weather.gov"

BARS_CFG = {
    "grays-harbor": {
        "name": "Grays Harbor Bar",
        "xml_name": "Grays Harbor",
        "marine_areas": ["2", "2-2"],
        "unit_ids": ["ma:2", "ma:2-2"],
        "lat": 46.915,
        "lon": -124.133,
        "cwf_office": "SEW",
        "nws_zone": "PZZ110",
        "nws_page": "https://forecast.weather.gov/MapClick.php?lat=46.91&lon=-124.11",
        "uscg_station": "USCG Station Grays Harbor",
        "uscg_phone": "206-815-6661 / 360-268-0622",
        "uscg_radio": "VHF Ch 16 / 22A · 1610 AM",
        "uscg_lights": "Flashing amber bar-restriction lights at Westhaven Cove and Westport boat ramp",
        "wave_buoy": "46211",
        "tide_station": "9441102",
        "current_stations": ["PCT1291", "PCT1316"],
    },
    "columbia-river": {
        "name": "Columbia River Bar",
        "xml_name": "Cape Disappointment",
        "marine_areas": ["1"],
        "unit_ids": ["ma:1"],
        "lat": 46.267,
        "lon": -124.060,
        "cwf_office": "PQR",
        "nws_zone": "PZZ210",
        "nws_page": "https://forecast.weather.gov/MapClick.php?lat=46.27&lon=-124.06",
        "uscg_station": "USCG Station Cape Disappointment",
        "uscg_phone": "206-815-6678",
        "uscg_radio": "VHF Ch 16 / 22A",
        "uscg_lights": None,
        "wave_buoy": "46029",
        "tide_station": "9439040",
        "current_stations": [],
    },
    "quillayute-river": {
        "name": "Quillayute River Bar",
        "xml_name": "Quillayute River",
        "marine_areas": ["3"],
        "unit_ids": ["ma:3"],
        "lat": 47.905,
        "lon": -124.645,
        "cwf_office": None,
        "nws_zone": "PZZ153",
        "nws_page": "https://forecast.weather.gov/MapClick.php?lat=47.91&lon=-124.64",
        "uscg_station": "USCG Station Quillayute River",
        "uscg_phone": "206-815-6960",
        "uscg_radio": "VHF Ch 16 / 22A",
        "uscg_lights": None,
        "wave_buoy": "46041",
        "tide_station": "9442396",
        "current_stations": [],
    },
}

BUOYS_CFG = [
    {"id": "46211", "name": "Grays Harbor (CDIP 036)", "lat": 46.857, "lon": -124.243, "marine_area": "2"},
    {"id": "46029", "name": "Columbia River Bar", "lat": 46.148, "lon": -124.508, "marine_area": "1"},
    {"id": "46041", "name": "Cape Elizabeth (La Push)", "lat": 47.351, "lon": -124.741, "marine_area": "3"},
    {"id": "46087", "name": "Neah Bay (Cape Flattery)", "lat": 48.493, "lon": -124.727, "marine_area": "4"},
]

# Official WDFW links only — never state seasons or limits.
OCEAN_SPECIES_LINKS = [
    {"id": "chinook", "label": "Chinook", "url": "https://wdfw.wa.gov/species-habitats/species/oncorhynchus-tshawytscha"},
    {"id": "coho", "label": "Coho", "url": "https://wdfw.wa.gov/species-habitats/species/oncorhynchus-kisutch"},
    {"id": "bottomfish", "label": "Bottomfish", "url": "https://wdfw.wa.gov/fishing/regulations/halibut"},
    {"id": "lingcod", "label": "Lingcod", "url": "https://wdfw.wa.gov/species-habitats/species/ophiodon-elongatus"},
    {"id": "halibut", "label": "Halibut", "url": "https://wdfw.wa.gov/species-habitats/species/hippoglossus-stenolepis"},
    {"id": "albacore", "label": "Albacore", "url": "https://wdfw.wa.gov/species-habitats/species/thunnus-alalunga"},
]

AREA_LINKS = {
    "1": {
        "name": "Marine Area 1 · Ilwaco",
        "unit_id": "ma:1",
        "area_url": "https://wdfw.wa.gov/fishing/locations/marine-areas/ilwaco",
        "rules_url": "https://www.eregulations.com/washington/fishing/marine-area-1",
        "emergency_url": "https://wdfw.wa.gov/fishing/regulations/emergency-rules",
    },
    "2": {
        "name": "Marine Area 2 · Westport–Ocean Shores",
        "unit_id": "ma:2",
        "area_url": "https://wdfw.wa.gov/fishing/locations/marine-areas/westport-ocean-shores",
        "harbor_url": "https://wdfw.wa.gov/fishing/locations/marine-areas/grays-harbor",
        "rules_url": "https://www.eregulations.com/washington/fishing/marine-area-2",
        "emergency_url": "https://wdfw.wa.gov/fishing/regulations/emergency-rules",
    },
    "3": {
        "name": "Marine Area 3 · La Push",
        "unit_id": "ma:3",
        "area_url": "https://wdfw.wa.gov/fishing/locations/marine-areas/lapush",
        "rules_url": "https://www.eregulations.com/washington/fishing/marine-area-3",
        "emergency_url": "https://wdfw.wa.gov/fishing/regulations/emergency-rules",
    },
    "4": {
        "name": "Marine Area 4 · Neah Bay",
        "unit_id": "ma:4",
        "area_url": "https://wdfw.wa.gov/fishing/locations/marine-areas/neah-bay",
        "rules_url": "https://www.eregulations.com/washington/fishing/marine-area-4",
        "emergency_url": "https://wdfw.wa.gov/fishing/regulations/emergency-rules",
    },
}


def fetch_text(url, timeout=20, accept=None):
    headers = {"User-Agent": UA}
    if accept:
        headers["Accept"] = accept
    req = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read().decode("utf-8", "replace")


def fetch_json(url, timeout=20, accept="application/ld+json"):
    return json.loads(fetch_text(url, timeout=timeout, accept=accept))


def pt_is_dst(naive_dt):
    """US Pacific DST fallback when IANA tzdata is absent on minimal Windows builds."""
    y = naive_dt.year
    # Second Sunday of March 02:00 to first Sunday of November 02:00
    mar1 = dt.date(y, 3, 1)
    dst_start = dt.datetime(y, 3, 1 + ((6 - mar1.weekday()) % 7) + 7, 2, 0)
    nov1 = dt.date(y, 11, 1)
    dst_end = dt.datetime(y, 11, 1 + ((6 - nov1.weekday()) % 7), 2, 0)
    return dst_start <= naive_dt < dst_end


def parse_pt_clock(raw):
    """Parse 'MM/DD/YYYY H:MM:SS' in America/Los_Angeles -> ISO UTC string."""
    s = (raw or "").strip()
    for fmt in ("%m/%d/%Y %H:%M:%S", "%m/%d/%Y %H:%M"):
        try:
            naive = dt.datetime.strptime(s, fmt)
            if ZoneInfo is not None:
                try:
                    aware = naive.replace(tzinfo=ZoneInfo("America/Los_Angeles"))
                    return aware.astimezone(dt.timezone.utc).isoformat().replace("+00:00", "Z")
                except Exception:
                    pass
            offset = dt.timezone(dt.timedelta(hours=-7 if pt_is_dst(naive) else -8))
            return naive.replace(tzinfo=offset).astimezone(dt.timezone.utc).isoformat().replace("+00:00", "Z")
        except ValueError:
            continue
    return None


def parse_allbars():
    xml_text = fetch_text(ALLBARS_XML, timeout=20)
    root = ET.fromstring(xml_text)
    out = {}
    for el in root.findall("barstatus"):
        name = (el.findtext("name") or "").strip()
        if not name:
            continue
        raw_time = (el.findtext("time") or "").strip()
        status_raw = (el.findtext("status") or "").strip()
        restrictions = re.sub(r"\s+", " ", (el.findtext("restrictions") or "")).strip()
        conditions = re.sub(r"\s+", " ", (el.findtext("conditions") or "")).strip()
        # Fail-closed restriction flag: only False if status explicitly says Unrestricted
        # or No Restrictions AND restrictions contain no active vessel restriction.
        status_clear = status_raw.lower() in ("unrestricted", "no restrictions", "none")
        rec_none = bool(re.fullmatch(
            r"(?:no restrictions\.?|unrestricted\.?|none\.?|"
            r"(?:recreational\s*:\s*(?:none|n/a|unrestricted|no restrictions)\s*/?\s*)*"
            r"(?:uninspected\s+passenger\s+vessels\s*:\s*(?:none|n/a|unrestricted|no restrictions)\.?)?)",
            restrictions, re.I))
        has_restriction = not (status_clear and rec_none)
        out[name.lower()] = {
            "status": "ok",
            "observed_utc": parse_pt_clock(raw_time),
            "observed_pt_raw": raw_time,
            "bar_status": status_raw,
            "restrictions": restrictions,
            "conditions": conditions,
            "has_restriction_or_notice": has_restriction,
            "source_url": ALLBARS_XML,
            "page_url": ALLBARS_PAGE,
        }
    return out


def fetch_cwf_zone(office, zone_code):
    lst = fetch_json(f"{NWS_API}/products/types/CWF/locations/{office}")
    graph = lst.get("@graph") or []
    if not graph:
        raise ValueError(f"no CWF products for {office}")
    pid = graph[0]["id"]
    prod = fetch_json(f"{NWS_API}/products/{pid}")
    text = prod.get("productText") or ""
    # Extract the zone block starting with e.g. PZZ110-... until $$
    m = re.search(rf"(?ms)^{re.escape(zone_code)}[^\n]*\n(.*?)(?:\n\$\$|\Z)", text)
    if not m:
        raise ValueError(f"zone {zone_code} not found in CWF {office}")
    block = m.group(1).strip()
    lines = [ln.strip() for ln in block.splitlines()]
    # Pull headline advisories (...SMALL CRAFT ADVISORY...) and main forecast body
    headlines = []
    body_lines = []
    in_hl = False
    buf = []
    for ln in lines[2:]:  # skip zone title + local timestamp line
        if ln.startswith("..."):
            in_hl = True
            buf.append(ln)
            if ln.endswith("...") and len(ln) > 3:
                headlines.append(re.sub(r"\s+", " ", " ".join(buf)).strip(". "))
                buf = []
                in_hl = False
        elif in_hl:
            buf.append(ln)
            if ln.endswith("..."):
                headlines.append(re.sub(r"\s+", " ", " ".join(buf)).strip(". "))
                buf = []
                in_hl = False
        elif ln:
            body_lines.append(ln)
    body = re.sub(r"\s+", " ", " ".join(body_lines)).strip()
    if len(body) > 600:
        body = body[:599].rsplit(" ", 1)[0].rstrip(".,;:") + "…"
    return {
        "status": "ok",
        "office": office,
        "zone": zone_code,
        "issued_utc": prod.get("issuanceTime"),
        "headlines": headlines,
        "summary": body,
        "source_url": f"{NWS_API}/products/{pid}",
    }


def fetch_zone_alerts(zone_code):
    data = fetch_json(f"{NWS_API}/alerts/active/zone/{zone_code}", accept="application/geo+json")
    out = []
    for f in data.get("features") or []:
        p = f.get("properties") or {}
        if not p.get("event"):
            continue
        out.append({
            "event": p.get("event"),
            "severity": p.get("severity"),
            "headline": p.get("headline"),
            "sent_utc": p.get("sent"),
            "expires_utc": p.get("expires"),
        })
    return out


def num(v):
    return None if v in ("MM", "", None) else float(v)


def read_ndbc_wave(cfg):
    sid = cfg["id"]
    url = f"https://www.ndbc.noaa.gov/data/realtime2/{sid}.txt"
    page = f"https://www.ndbc.noaa.gov/station_page.php?station={sid.lower()}"
    lines = fetch_text(url, timeout=20).splitlines()
    if len(lines) < 3:
        raise ValueError("empty NDBC file")
    header = lines[0].lstrip("#").split()
    now_utc = dt.datetime.now(dt.timezone.utc)
    # Scan up to 18 recent rows (within 6 hours) for latest valid wave height (WVHT).
    for line in lines[2:20]:
        vals = line.split()
        if len(vals) != len(header):
            continue
        row = dict(zip(header, vals))
        try:
            obs = dt.datetime(int(row["YY"]), int(row["MM"]), int(row["DD"]),
                              int(row["hh"]), int(row["mm"]), tzinfo=dt.timezone.utc)
        except (KeyError, ValueError):
            continue
        if (now_utc - obs).total_seconds() > 6 * 3600:
            break
        wvht_m = num(row.get("WVHT"))
        if wvht_m is None:
            continue
        dpd = num(row.get("DPD"))
        apd = num(row.get("APD"))
        mwd = num(row.get("MWD"))
        wtmp_c = num(row.get("WTMP"))
        wspd = num(row.get("WSPD"))
        gst = num(row.get("GST"))
        return {
            "status": "ok",
            "id": sid,
            "name": cfg["name"],
            "lat": cfg["lat"],
            "lon": cfg["lon"],
            "marine_area": cfg["marine_area"],
            "observed_utc": obs.isoformat().replace("+00:00", "Z"),
            "wvht_m": round(wvht_m, 2),
            "wvht_ft": round(wvht_m * M_TO_FT, 1),
            "dpd_s": None if dpd is None else round(dpd, 1),
            "apd_s": None if apd is None else round(apd, 1),
            "mwd_deg": None if mwd is None else round(mwd),
            "wind_kt": None if wspd is None else round(wspd * MS_TO_KT, 1),
            "gust_kt": None if gst is None else round(gst * MS_TO_KT, 1),
            "water_temp_c": wtmp_c,
            "water_temp_f": None if wtmp_c is None else round(wtmp_c * 9 / 5 + 32, 1),
            "source_url": url,
            "page_url": page,
        }
    raise ValueError("no recent wave height (WVHT) within 6 hours")


def main():
    now_iso = dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
    out = {
        "generated_utc": now_iso,
        "status": "ok",
        "note": "Official NWS bar forecasts, USCG District 13 bar observations/restrictions, and NOAA NDBC wave buoys. Fail-closed: hide or disregard stale readings; always verify live on VHF Ch 16/22A before crossing a bar.",
        "bars": {},
        "buoys": {},
        "areas": AREA_LINKS,
        "ocean_species_links": OCEAN_SPECIES_LINKS,
    }

    try:
        allbars = parse_allbars()
        allbars_err = None
    except Exception as exc:
        allbars = {}
        allbars_err = f"{type(exc).__name__}: {exc}"[:200]

    cwf_cache = {}
    for bar_id, cfg in BARS_CFG.items():
        uscg = allbars.get(cfg["xml_name"].lower())
        if not uscg:
            uscg = {
                "status": "unavailable",
                "error": allbars_err or f"{cfg['xml_name']} not present in AllBars.xml",
                "source_url": ALLBARS_XML,
                "page_url": ALLBARS_PAGE,
            }

        nws_fc = {"status": "unavailable", "zone": cfg["nws_zone"], "page_url": cfg["nws_page"]}
        if cfg["cwf_office"]:
            key = (cfg["cwf_office"], cfg["nws_zone"])
            if key not in cwf_cache:
                try:
                    cwf_cache[key] = fetch_cwf_zone(cfg["cwf_office"], cfg["nws_zone"])
                except Exception as exc:
                    cwf_cache[key] = {
                        "status": "unavailable",
                        "office": cfg["cwf_office"],
                        "zone": cfg["nws_zone"],
                        "error": f"{type(exc).__name__}: {exc}"[:200],
                    }
            nws_fc = dict(cwf_cache[key], page_url=cfg["nws_page"])
        else:
            nws_fc["note"] = "No dedicated NWS bar zone CWF; check coastal marine zone alerts."

        try:
            alerts = fetch_zone_alerts(cfg["nws_zone"])
            alerts_status = "ok"
        except Exception:
            alerts = []
            alerts_status = "unavailable"

        out["bars"][bar_id] = {
            "id": bar_id,
            "name": cfg["name"],
            "marine_areas": cfg["marine_areas"],
            "unit_ids": cfg["unit_ids"],
            "lat": cfg["lat"],
            "lon": cfg["lon"],
            "wave_buoy": cfg["wave_buoy"],
            "tide_station": cfg["tide_station"],
            "current_stations": cfg["current_stations"],
            "uscg_station": cfg["uscg_station"],
            "uscg_phone": cfg["uscg_phone"],
            "uscg_radio": cfg["uscg_radio"],
            "uscg_lights": cfg["uscg_lights"],
            "uscg": uscg,
            "nws_forecast": nws_fc,
            "alerts_status": alerts_status,
            "alerts": alerts,
        }

    for bcfg in BUOYS_CFG:
        bid = bcfg["id"]
        try:
            out["buoys"][bid] = read_ndbc_wave(bcfg)
        except Exception as exc:
            out["buoys"][bid] = {
                "status": "unavailable",
                "id": bid,
                "name": bcfg["name"],
                "lat": bcfg["lat"],
                "lon": bcfg["lon"],
                "marine_area": bcfg["marine_area"],
                "error": f"{type(exc).__name__}: {exc}"[:200],
                "page_url": f"https://www.ndbc.noaa.gov/station_page.php?station={bid.lower()}",
            }

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    tmp = OUT + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(out, fh, ensure_ascii=False, indent=1)
    os.replace(tmp, OUT)

    ok_bars = sum(1 for b in out["bars"].values() if b["uscg"]["status"] == "ok")
    nws_expected = sum(1 for c in BARS_CFG.values() if c["cwf_office"])
    ok_nws = sum(1 for b in out["bars"].values() if b["nws_forecast"]["status"] == "ok")
    ok_buoys = sum(1 for b in out["buoys"].values() if b["status"] == "ok")
    print(f"coast: {ok_bars}/{len(out['bars'])} USCG bars ok; {ok_nws}/{nws_expected} NWS bar forecasts ok; "
          f"{ok_buoys}/{len(out['buoys'])} NDBC wave buoys ok -> {os.path.relpath(OUT, ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
