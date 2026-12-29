#!/usr/bin/env python3
"""WDFW emergency-rule alerts, not legal determinations. Standard library only.

One public statewide RSS request per build, with no user coordinates or queries.
An RSS window is not an exhaustive list of rules in force. A unit match is a
review hint only. Absence of a notice can never establish permission to fish.
See docs/RFC-11-DATA-LAYOUT.md and the WDFW source below.
"""
import datetime as dt
import email.utils
import hashlib
import html
import http.client
import json
import os
from pathlib import Path
import re
import tempfile
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET

DATA = Path(__file__).resolve().parents[1] / "site" / "data"
OUT = DATA / "emergency_rules.json"
SOURCE = "https://wdfw.wa.gov/fishing/regulations/emergency-rules"
RSS = SOURCE + "/rss"
TTL = dt.timedelta(hours=24)
MAX_BYTES = 4 * 1024 * 1024
NOTICE = re.compile(re.escape(SOURCE) + r"/(?!(?:rss|search)/?$)[\w-]+/?", re.ASCII)
SPECIES = ("chinook", "coho", "chum", "sockeye", "pink", "salmon", "steelhead", "trout",
           "halibut", "lingcod", "crab", "shrimp", "shellfish", "clam", "oyster")
MA_ORDER = ("1", "2", "2-1", "2-2", "3", "4", "5", "6", "7", "8-1", "8-2", "9", "10", "11", "12", "13")
MA_INDEX = {code: idx for idx, code in enumerate(MA_ORDER)}
MA_TOKEN = r"(?:(?:2|8)-[12]|1[0-3]|[1-9])"
MA_RANGE_SEP = r"(?:\bthrough\b|\bthru\b|\bto\b|\u2013|\u2014)"
MA_PHRASE = re.compile(
    rf"\b(?:marine areas?|ma)\s*#?\s*(?<![\d-])({MA_TOKEN}(?![\d-])(?:\s*(?:,\s*and\b|,|/|&|\band\b|{MA_RANGE_SEP})\s*(?<![\d-]){MA_TOKEN}(?![\d-]))*)",
    re.I,
)
MA_SCAN = re.compile(rf"(?<![\d-])({MA_TOKEN})(?![\d-])|({MA_RANGE_SEP})", re.I)
WSR_RE = re.compile(r"\bwsr\s*#?\s*(\d{2}-\d{2}-\d{3})\b", re.I)
MONTHS = {
    "jan": 1, "january": 1, "feb": 2, "february": 2, "mar": 3, "march": 3,
    "apr": 4, "april": 4, "may": 5, "jun": 6, "june": 6, "jul": 7, "july": 7,
    "aug": 8, "august": 8, "sep": 9, "sept": 9, "september": 9,
    "oct": 10, "october": 10, "nov": 11, "november": 11, "dec": 12, "december": 12,
}
WATER_ALIASES = (
    (r"\bgreen\s*[/\-]\s*duwamish(?:\s+river)?\b", "water:green-river"),
    (r"\bduwamish(?:\s+(?:river|waterway))?\b", "water:green-river"),
    (r"\bgreen\s+lake\b", "water:green-lake"),
    (r"\bcolumbia\s+river\b", "water:lower-columbia-river"),
    (r"\bcarbon\s+river\b", "water:carbon-river"),
    (r"\bwillapa\s+river\b", "water:willapa-naselle-rivers"),
    (r"\bnaselle\s+river\b", "water:willapa-naselle-rivers"),
    (r"\bfinch\s+creek\b", "water:hoodsport-hatchery-finch-creek"),
    (r"\bhoodsport\s+hatchery\b", "water:hoodsport-hatchery-finch-creek"),
    (r"\bhood\s+canal\b", "ma:12"),
)
SUB_AREA_RULES = (
    ("ma:8-2", "ma:8-2/tulalip-terminal", re.compile(r"\btulalip\s+(?:terminal(?:\s+area)?|bay)\b", re.I)),
)
PIER_RULES = (
    ("pier:edmonds", re.compile(r"\bedmonds(?:\s+fishing)?\s+pier\b", re.I)),
)
REACH_RULES = (
    ("water:green-river", "water:green-river/kent-s-212th", ("26-23-013",),
     re.compile(r"\b(?:kent\s+)?(?:s\.?|south)\s*212(?:th)?(?:\s+(?:st\.?|street))?(?:\s+bridge)?\b|\b212(?:th)?\s+(?:st\.?|street)(?:\s+bridge)?\b", re.I)),
    ("water:green-river", "water:green-river/hwy-18-eb", (),
     re.compile(r"\b(?:hwy\.?|highway|sr)\s*18\s*(?:eb|eastbound)\b", re.I)),
)
EXCEPT_CLAUSE_RE = re.compile(
    r"\b(?:except(?:\s+for)?|excluding|not\s+including|outside\s+of|other\s+than)\b[^.;\n]*",
    re.I,
)
UNRESOLVED_REACH_RE = re.compile(
    r"\b(?:between\s+[^.;\n]{2,80}\s+and\s+[^.;\n]{2,80}|(?:upstream|downstream)\s+of\s+[^.;\n]{2,60}|from\s+[^.;\n]{2,60}\s+(?:bridge|dam|hatchery|road|rd|street|st|highway|hwy|creek|park|mile)\b)",
    re.I,
)


def zulu(t):
    return t.astimezone(dt.timezone.utc).isoformat().replace("+00:00", "Z")


def timestamp(value, now):
    if not isinstance(value, str):
        raise ValueError("Missing timestamp")
    try:
        date = dt.datetime.fromisoformat(value)
    except ValueError:
        date = email.utils.parsedate_to_datetime(value)
    if date.tzinfo is None or date > now:
        raise ValueError("Unverified timestamp")
    return date.astimezone(dt.timezone.utc)


def digest(data):
    raw = json.dumps(data, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return "sha256:" + hashlib.sha256(raw.encode("utf-8")).hexdigest()


def fingerprint(rows):
    return digest(sorted((r["guid"], r["hash"]) for r in rows))


def _iso_date(year, month, day):
    try:
        return dt.date(int(year), int(month), int(day)).isoformat()
    except ValueError:
        return None


def _parse_date_token(token, fallback_year=None):
    token = token.strip()
    m = re.fullmatch(r"(\d{4})-(\d{2})-(\d{2})", token)
    if m:
        return _iso_date(m[1], m[2], m[3])
    m = re.fullmatch(r"([a-z]+)\.?\s+(\d{1,2})(?:,\s*(\d{4}))?", token, re.I)
    if m:
        month = MONTHS.get(m[1].lower())
        year = m[3] or fallback_year
        if month and year:
            return _iso_date(year, month, m[2])
    return None


def extract_effective_dates(text):
    """Extract PT inclusive YYYY-MM-DD effective_start and effective_end from notice text."""
    clean = " ".join(html.unescape(re.sub(r"<[^>]*>", " ", text)).split())
    date_pat = r"(?:\d{4}-\d{2}-\d{2}|(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+\d{1,2}(?:,\s*\d{4})?)"
    m = re.search(
        rf"\beffective(?:\s+dates?)?(?:\s*:|\s+on)?\s+({date_pat})\s*(?:through|thru|to|until|\u2013|\u2014|-)\s*({date_pat})\b",
        clean, re.I,
    )
    if m:
        end = _parse_date_token(m[2])
        end_year = end[:4] if end else None
        start = _parse_date_token(m[1], fallback_year=end_year)
        if start and end and start <= end:
            return start, end
    m = re.search(rf"\beffective\s+(?:immediately|now)\s+(?:through|thru|until)\s+({date_pat})\b", clean, re.I)
    if m:
        end = _parse_date_token(m[1])
        if end:
            return None, end
    start = None
    end = None
    m_start = re.search(rf"\beffective(?:\s+dates?)?(?:\s*:|\s+on)?\s+({date_pat})\b", clean, re.I)
    if m_start:
        start = _parse_date_token(m_start[1])
    m_end = re.search(rf"\b(?:through|thru|until|expires(?:\s+after)?|ends)\s+({date_pat})\b", clean, re.I)
    if m_end:
        end = _parse_date_token(m_end[1], fallback_year=start[:4] if start else None)
    if start and end and start > end:
        return None, None
    return start, end


def extract_marine_areas(text):
    """Strictly parse marine area codes and explicit ranges.

    MA 8 != 8-1 != 8-2 (never silently expand bare MA 8 to 8-1/8-2).
    Ranges expand ONLY on explicit range separators (through/thru/to/en-dash/em-dash).
    Invalid codes like MA 8-3 or MA 14 produce no matches.
    """
    codes, units = set(), set()
    range_seps = ("through", "thru", "to", "\u2013", "\u2014")
    for match in MA_PHRASE.finditer(text):
        tokens = [(m[1] or m[2]).lower() for m in MA_SCAN.finditer(match[1])]
        i = 0
        while i < len(tokens):
            tok = tokens[i]
            if tok in range_seps:
                i += 1
                continue
            if i + 2 < len(tokens) and tokens[i + 1] in range_seps:
                end_tok = tokens[i + 2]
                start_key = "8-1" if tok == "8" else tok
                end_key = "8-2" if end_tok == "8" else ("2-2" if end_tok == "2" else end_tok)
                if start_key in MA_INDEX and end_key in MA_INDEX and MA_INDEX[start_key] <= MA_INDEX[end_key]:
                    for code in MA_ORDER[MA_INDEX[start_key]:MA_INDEX[end_key] + 1]:
                        codes.add(code)
                        units.add("ma:" + code)
                    i += 3
                    continue
            if tok == "8":
                codes.add("8")
                units.add("ma:8")
            elif tok in MA_INDEX:
                codes.add(tok)
                units.add("ma:" + tok)
            i += 1
    return sorted(codes), sorted(units)


def extract_scope(text, waters):
    """Strict canonical unit_id / water_id / reach_id / marine_area_code scoping."""
    clean = " ".join(html.unescape(re.sub(r"<[^>]*>", " ", text)).lower().split())
    primary = EXCEPT_CLAUSE_RE.sub(" ", clean)
    wsr_numbers = sorted(set(WSR_RE.findall(clean)))
    ma_codes, ma_units = extract_marine_areas(primary)
    units = set(ma_units)
    water_ids = set()
    reach_ids = set()
    sub_area_ids = set()
    unresolved = False

    for unit in waters:
        name = unit.removeprefix("water:").replace("-", " ")
        if re.search(r"\b" + re.escape(name) + r"s?\b", primary):
            units.add(unit)
            water_ids.add(unit.removeprefix("water:"))
    for pattern, unit in WATER_ALIASES:
        if re.search(pattern, primary):
            units.add(unit)
            if unit.startswith("water:"):
                water_ids.add(unit.removeprefix("water:"))
            elif unit.startswith("ma:"):
                ma_codes = sorted(set(ma_codes) | {unit.removeprefix("ma:")})

    # Specific marine sub-areas (e.g. ma:8-2/tulalip-terminal is NOT entire ma:8-2).
    for parent_ma, sub_id, pattern in SUB_AREA_RULES:
        if pattern.search(primary):
            sub_area_ids.add(sub_id)
            units.add(sub_id)
            units.discard(parent_ma)
            parent_code = parent_ma.removeprefix("ma:")
            if parent_code in ma_codes:
                ma_codes = [c for c in ma_codes if c != parent_code]

    # Specific piers (e.g. pier:edmonds).
    for pier_id, pattern in PIER_RULES:
        if pattern.search(primary):
            units.add(pier_id)

    # Strict canonical reach scoping (e.g. Kent S 212th / WSR 26-23-013 vs Hwy 18 EB).
    for parent_unit, reach_id, wsr_set, pattern in REACH_RULES:
        parent_water = parent_unit.removeprefix("water:")
        has_wsr = any(w in wsr_numbers for w in wsr_set)
        if has_wsr or (parent_unit in units and pattern.search(primary)):
            reach_ids.add(reach_id)
            water_ids.add(parent_water)
            units.add(reach_id)

    # When explicit reach_ids exist for a water, drop the broad parent water unit_id
    # so reach-scoped notices never mis-match sibling reaches or generic river targets.
    for reach_id in reach_ids:
        parent_unit = reach_id.split("/", 1)[0]
        units.discard(parent_unit)

    # Unresolved sub-reach prose (e.g. "Green River between Unknown Bridge A and Unknown Bridge B")
    # must NEVER cover the whole river; mark unresolved so JS fails closed as unverified.
    if water_ids and not reach_ids and UNRESOLVED_REACH_RE.search(primary):
        unresolved = True
        for wid in water_ids:
            units.discard("water:" + wid)

    if unresolved:
        scope_level = "unverified"
    elif reach_ids:
        scope_level = "reach"
    elif sub_area_ids:
        scope_level = "sub_area"
    elif water_ids:
        scope_level = "water"
    elif ma_codes:
        scope_level = "marine_area"
    elif units:
        scope_level = "place"
    else:
        scope_level = "unmapped"

    return {
        "unit_ids": sorted(units),
        "water_ids": sorted(water_ids),
        "reach_ids": sorted(reach_ids),
        "sub_area_ids": sorted(sub_area_ids),
        "marine_area_codes": sorted(ma_codes),
        "wsr_numbers": wsr_numbers,
        "scope_level": scope_level,
        "unresolved": unresolved,
    }


def flags(text, waters):
    """Canonical scoping hints for notice review."""
    clean = " ".join(html.unescape(re.sub(r"<[^>]*>", " ", text)).lower().split())
    scope = extract_scope(text, waters)
    return {
        "units": scope["unit_ids"],
        "species": sorted(s for s in SPECIES if re.search(r"\b" + s + r"s?\b", clean)),
    }


def parse(raw, now, waters):
    """Reject the whole response if even one row is incomplete or duplicated."""
    if not raw or len(raw) > MAX_BYTES:
        raise ValueError("Bad RSS size")
    xml = raw.decode("utf-8-sig")
    if re.search(r"<!DOCTYPE|<!ENTITY|\x00", xml, re.I):
        raise ValueError("Unsupported XML")
    root = ET.fromstring(xml)
    if root.tag != "rss" or len(root.findall("channel")) != 1:
        raise ValueError("Expected one RSS channel")
    channel = root.find("channel")
    if (not channel.findall("item") or len(channel.findall("item")) != len(root.findall(".//item"))
            or any(x.get("rel") == "next" for x in channel)):
        raise ValueError("Empty or paginated RSS")
    for tag in ("lastBuildDate", "pubDate"):
        for node in channel.findall(tag):
            timestamp(node.text, now)
    rows, seen, links = [], set(), set()
    for item in channel.findall("item"):
        fields = {}
        for field in ("title", "guid", "link", "pubDate", "description"):
            nodes = item.findall(field)
            if len(nodes) != 1 or not (nodes[0].text or "").strip():
                raise ValueError("Missing or duplicate RSS field")
            fields[field] = nodes[0].text.strip()
        guid, link, title = fields["guid"], fields["link"], fields["title"]
        if (not NOTICE.fullmatch(link) or guid in seen or link in links or len(title) > 600 or len(guid) > 512
                or any(c in title + guid for c in "<>")):
            raise ValueError("Invalid notice identity")
        seen.add(guid)
        links.add(link)
        body = fields["description"] + "\n" + (item.findtext("{http://purl.org/rss/1.0/modules/content/}encoded") or "")
        pub = zulu(timestamp(fields["pubDate"], now))
        full_text = title + "\n" + body
        scope = extract_scope(full_text, waters)
        eff_start, eff_end = extract_effective_dates(full_text)
        row = {"guid": guid, "title": title, "link": link, "pub_date": pub,
               "effective_start": eff_start, "effective_end": eff_end,
               "scope": scope,
               "flags": {"units": scope["unit_ids"],
                         "species": sorted(s for s in SPECIES if re.search(
                             r"\b" + s + r"s?\b",
                             " ".join(html.unescape(re.sub(r"<[^>]*>", " ", full_text)).lower().split())))}}
        row["hash"] = digest([row, body])
        rows.append(row)
    return sorted(rows, key=lambda r: (r["pub_date"], r["guid"]), reverse=True)


def download():
    req = urllib.request.Request(RSS, headers={
        "User-Agent": "SalishTides/0.1 (+https://github.com/joerussell22/SalishTides)",
        "Accept": "application/rss+xml, application/xml, text/xml", "Cache-Control": "no-cache"})
    with urllib.request.urlopen(req, timeout=15) as r:
        if (r.status != 200 or r.geturl().rstrip("/") != RSS or r.headers.get("Content-Range")
                or not 0 <= int(r.headers.get("Age", 0)) < TTL.total_seconds()):
            raise ValueError("Unverified RSS response")
        raw = r.read(MAX_BYTES + 1)
        if len(raw) != int(r.headers.get("Content-Length", len(raw))):
            raise ValueError("Truncated RSS response")
        return raw


def historical(path, now):
    """Only retain a previously checked snapshot. Never advance its freshness clock."""
    try:
        old = json.loads(path.read_text(encoding="utf-8"))
        checked = timestamp(old["fetched_ok_at"], now)
        rows = old["notices"]
        if old["feed_url"] != RSS or not rows or old["snapshot_hash"] != fingerprint(rows):
            return None, []
        for r in rows:
            if (not NOTICE.fullmatch(r["link"]) or not r["title"] or not r["guid"]
                    or not re.fullmatch(r"sha256:[0-9a-f]{64}", r["hash"])):
                return None, []
            for field in ("pub_date", "first_seen", "changed_at"):
                if field == "pub_date" or r.get(field) is not None:
                    timestamp(r[field], checked)
        return checked, rows
    except (OSError, ValueError, TypeError, KeyError, OverflowError):
        return None, []


def collect(now, path=OUT):
    out = {"generated_utc": zulu(now), "feed_url": RSS, "source_url": SOURCE,
           "coverage": "advisory_only", "status": "unavailable"}
    previous, old_rows = historical(path, now)
    try:
        units = json.loads((DATA / "units.json").read_text(encoding="utf-8"))["units"]
        waters = [u["id"] for u in units if u["id"].startswith("water:") and "/" not in u["id"]]
        rows = parse(download(), now, waters)
        prior = {r["guid"]: r for r in old_rows}
        for row in rows:
            old = prior.get(row["guid"], {})
            row["first_seen"] = old.get("first_seen", zulu(now))
            row["changed_at"] = zulu(now) if old and old["hash"] != row["hash"] else old.get("changed_at")
        checked, out["status"] = now, "ok"
    except (OSError, ValueError, TypeError, LookupError, OverflowError, ET.ParseError, http.client.HTTPException) as exc:
        checked, rows = previous, old_rows
        if checked and now - checked > TTL:
            out["status"] = "stale"
        out["error"] = "WDFW emergency notices could not be verified"
        if isinstance(exc, urllib.error.HTTPError):
            out["error"] += f" (HTTP {exc.code})"
    out.update(fetched_ok_at=zulu(checked) if checked else None, notices=rows,
               snapshot_hash=fingerprint(rows) if rows else None)
    return out


def main():
    out = collect(dt.datetime.now(dt.timezone.utc))
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile("w", encoding="utf-8", dir=OUT.parent, delete=False) as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(f.name, OUT)
    print("WDFW emergency notices:", out["status"], "stored:", len(out["notices"]))


if __name__ == "__main__":
    main()
