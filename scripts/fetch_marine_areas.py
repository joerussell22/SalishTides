#!/usr/bin/env python3
"""One-time (run by hand when WDFW changes boundaries): download WDFW
Recreational Marine Fishing Area polygons and write
site/data/marine_areas.geojson (a static, committed file).

Source: WDFW ArcGIS MapServer "Marine_Areas", layer 3 "Recreational Fishing
Areas" (keyless). Geometry is simplified server-side with
maxAllowableOffset (degrees, ~50 m) and 5-decimal precision to keep the file
well under 2 MB. Simplified edges are for display only — the legal
boundaries are the WAC 220-311-010 descriptions ("Marine area codes").

A feature's `wac` is WDFW's own WAC field, written only when the legislature's
site serves that citation as a section of the current WAC (current_wac). WDFW
prints 220-056-185 for every marine area, a chapter repealed in 1980, so the
file carries none: the card names no WAC of its own, and the legal definition
of the areas is the one cited in Sources (220-311-010).

Fail-closed: if the download fails or looks wrong, the existing file is left
untouched and the script exits 1. Standard library only.
"""
import datetime as dt
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "site", "data", "marine_areas.geojson")
OUT_LINES = os.path.join(ROOT, "site", "data", "marine_area_lines.geojson")
UA = "SalishTides/0.1 (github.com/joerussell22/SalishTides)"
LAYER = ("https://geodataservices.wdfw.wa.gov/arcgis/rest/services/ApplicationServices/"
         "Marine_Areas/MapServer/3")
OFFSET_DEG = 0.0005
SHARED_TOL_DEG = 0.0006
MAX_BYTES = 2_000_000
LICENSE = ("WDFW GIS data (copyright text: 'WDFW'); public map service, no license stated. "
           "Display only: legal boundaries are defined in WAC 220-311-010.")
# WDFW GIS WebsiteURL still points at retired /fishing/washington/MarineArea/ pages (HTTP 404).
# Map each Catch Record Card area to the live WDFW Marine Area page.
WAC_URL = "https://app.leg.wa.gov/WAC/default.aspx?cite="
# Title, chapter (two or three digits, an optional letter), section: 220-311-010.
WAC_CITE = re.compile(r"^\d{3}-\d{2,3}[A-Z]?-\d{3}$")
LIVE_URLS = {
    "1": "https://wdfw.wa.gov/fishing/locations/marine-areas/ilwaco",
    "2": "https://wdfw.wa.gov/fishing/locations/marine-areas/westport-ocean-shores",
    "2-1": "https://wdfw.wa.gov/fishing/locations/marine-areas/willapa-bay",
    "2-2": "https://wdfw.wa.gov/fishing/locations/marine-areas/grays-harbor",
    "3": "https://wdfw.wa.gov/fishing/locations/marine-areas/lapush",
    "4": "https://wdfw.wa.gov/fishing/locations/marine-areas/neah-bay",
    "5": "https://wdfw.wa.gov/fishing/locations/marine-areas/sekiu-pillar-point",
    "6": "https://wdfw.wa.gov/fishing/locations/marine-areas/east-juan-de-fuca-strait",
    "7": "https://wdfw.wa.gov/fishing/locations/marine-areas/san-juan-islands",
    "8-1": "https://wdfw.wa.gov/fishing/locations/marine-areas/deception-pass-hope-island-skagit-bay",
    "8-2": "https://wdfw.wa.gov/fishing/locations/marine-areas/ports-susan-gardner",
    "9": "https://wdfw.wa.gov/fishing/locations/marine-areas/admiralty-inlet",
    "10": "https://wdfw.wa.gov/fishing/locations/marine-areas/seattle-bremerton-area",
    "11": "https://wdfw.wa.gov/fishing/locations/marine-areas/tacoma-vashon-island",
    "12": "https://wdfw.wa.gov/fishing/locations/marine-areas/hood-canal",
    "13": "https://wdfw.wa.gov/fishing/locations/marine-areas/south-puget-sound",
}


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    """The legislature's site answers a repealed or unknown citation with a redirect to the title's disposition page;
    following none makes that show up as the refusal it is."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def current_wac(cite):
    """The citation if the legislature's site serves it as a section of the current WAC, else None."""
    cite = str(cite or "").strip()
    if not WAC_CITE.match(cite):
        return None
    try:
        with urllib.request.build_opener(_NoRedirect).open(urllib.request.Request(WAC_URL + cite, headers={"User-Agent": UA}), timeout=30) as resp:
            if resp.status == 200:
                return cite
        reason = f"HTTP {resp.status}"
    except (urllib.error.HTTPError, urllib.error.URLError, OSError) as exc:
        reason = f"{type(exc).__name__}: {exc}"
    print(f"marine_areas: WDFW's WAC {cite} is not served as a current section ({reason}); not written"[:300])
    return None


def _seg_dist_sq(px, py, ax, ay, bx, by):
    dx, dy = bx - ax, by - ay
    t = 0.0 if dx == 0.0 and dy == 0.0 else max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
    return (px - (ax + t * dx)) ** 2 + (py - (ay + t * dy)) ** 2


def _chain_segments(segs):
    rem, lines = [[list(a), list(b)] for a, b in segs], []
    while rem:
        cur, hit = rem.pop(0), True
        while hit:
            hit = False
            for idx, s in enumerate(rem):
                if s[0] == cur[-1]: cur.append(s[1])
                elif s[1] == cur[-1]: cur.append(s[0])
                elif s[1] == cur[0]: cur.insert(0, s[0])
                elif s[0] == cur[0]: cur.insert(0, s[1])
                else: continue
                rem.pop(idx); hit = True; break
        lines.append(cur)
    return lines


def derive_shared_lines(areas_fc):
    """Extract LineStrings only where two WDFW Marine Area polygons meet."""
    tol, tol2, areas, feats = SHARED_TOL_DEG, SHARED_TOL_DEG ** 2, [], []
    for f in areas_fc.get("features") or []:
        g = f.get("geometry") or {}
        rings = g.get("coordinates") or [] if g.get("type") == "Polygon" else [r for p in (g.get("coordinates") or []) for r in p] if g.get("type") == "MultiPolygon" else []
        segs = [(r[k][0], r[k][1], r[k + 1][0], r[k + 1][1]) for r in rings for k in range(len(r) - 1) if r[k] != r[k + 1]]
        if segs:
            xs, ys = [p for s in segs for p in (s[0], s[2])], [p for s in segs for p in (s[1], s[3])]
            areas.append((str((f.get("properties") or {}).get("area") or ""), segs, (min(xs), min(ys), max(xs), max(ys))))
    for i, (aid, asegs, abox) in enumerate(areas):
        for bid, bsegs, bbox in areas[i + 1:]:
            if abox[2] + tol < bbox[0] or bbox[2] + tol < abox[0] or abox[3] + tol < bbox[1] or bbox[3] + tol < abox[1]:
                continue
            b_near = [s for s in bsegs if not (max(s[0], s[2]) + tol < abox[0] or min(s[0], s[2]) - tol > abox[2] or max(s[1], s[3]) + tol < abox[1] or min(s[1], s[3]) - tol > abox[3])]
            near = lambda px, py: any(_seg_dist_sq(px, py, x1, y1, x2, y2) <= tol2 for x1, y1, x2, y2 in b_near)
            shared = [((ax, ay), (bx, by)) for ax, ay, bx, by in asegs if b_near and near((ax + bx) * 0.5, (ay + by) * 0.5) and near(ax, ay) and near(bx, by)]
            for coords in _chain_segments(shared):
                feats.append({"type": "Feature", "properties": {"areas": [aid, bid], "label": f"MA {aid} / MA {bid}"},
                              "geometry": {"type": "LineString", "coordinates": coords}})
    return {"type": "FeatureCollection", "generated_utc": areas_fc.get("generated_utc"), "status": "ok",
            "source_url": areas_fc.get("source_url") or LAYER, "license": areas_fc.get("license") or LICENSE,
            "derived_from": "site/data/marine_areas.geojson (shared inter-area boundaries only; no coastlines)", "features": feats}


def write_shared_lines(areas_fc):
    lines_fc = derive_shared_lines(areas_fc)
    if len(lines_fc["features"]) < 10:
        print(f"marine_area_lines: only {len(lines_fc['features'])} shared boundaries derived; existing file kept")
        return 1
    text = json.dumps(lines_fc, separators=(",", ":"))
    os.makedirs(os.path.dirname(OUT_LINES), exist_ok=True)
    with open(OUT_LINES, "w", encoding="utf-8") as fh:
        fh.write(text)
    print(f"marine_area_lines: {len(lines_fc['features'])} shared lines, {len(text)} B -> {os.path.relpath(OUT_LINES, ROOT)}")
    return 0


def main():
    if "--derive-only" in sys.argv[1:]:
        with open(OUT, encoding="utf-8") as fh:
            return write_shared_lines(json.load(fh))
    q = {"where": "1=1", "outFields": "MACN,WAC,maNumber,maName,WebsiteURL", "outSR": 4326,
         "maxAllowableOffset": OFFSET_DEG, "geometryPrecision": 5, "orderByFields": "OBJECTID", "f": "geojson"}
    url = LAYER + "/query?" + urllib.parse.urlencode(q)
    try:
        req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/geo+json"})
        with urllib.request.urlopen(req, timeout=120) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        if data.get("exceededTransferLimit") or data.get("properties", {}).get("exceededTransferLimit"):
            raise ValueError("server truncated the result (exceededTransferLimit)")
        feats = data.get("features") or []
        if len(feats) < 10:
            raise ValueError(f"only {len(feats)} areas returned")
    except Exception as exc:
        print(f"marine_areas: unavailable, existing file kept [{type(exc).__name__}: {exc}]"[:300])
        return 1
    out = {"type": "FeatureCollection",
           "generated_utc": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z"),
           "status": "ok", "source_url": LAYER, "api_url": url, "license": LICENSE,
           "simplified": f"maxAllowableOffset {OFFSET_DEG} deg, 5 decimals",
           "features": []}
    wacs = {}
    for f in feats:
        p = f.get("properties") or {}
        area = p.get("maNumber") or p.get("MACN")
        web = LIVE_URLS.get(str(area)) or ((p.get("WebsiteURL") or "").replace("http://", "https://") or None)
        props = {"area": area, "name": p.get("maName"), "wdfw_url": web}
        if p.get("WAC") not in wacs:
            wacs[p.get("WAC")] = current_wac(p.get("WAC"))
        if wacs[p.get("WAC")]:
            props["wac"] = wacs[p.get("WAC")]
        out["features"].append({"type": "Feature", "properties": props, "geometry": f.get("geometry")})
    out["features"].sort(key=lambda f: [int(x) for x in str(f["properties"]["area"]).split("-") if x.isdigit()])
    text = json.dumps(out, separators=(",", ":"))
    if len(text) > MAX_BYTES:
        print(f"marine_areas: result is {len(text)} bytes (> {MAX_BYTES}); existing file kept")
        return 1
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as fh:
        fh.write(text)
    print(f"marine_areas: {len(out['features'])} areas, {len(text)//1024} KB -> {os.path.relpath(OUT, ROOT)}")
    return write_shared_lines(out)


if __name__ == "__main__":
    sys.exit(main())
