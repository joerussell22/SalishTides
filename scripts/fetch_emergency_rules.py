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
WSR_REPEALS_FILE = Path(__file__).resolve().parents[1] / "data" / "wsr_repeals.json"
OUT = DATA / "emergency_rules.json"
SOURCE = "https://wdfw.wa.gov/fishing/regulations/emergency-rules"
RSS = SOURCE + "/rss"
WSR_SOURCE_BASE = "https://lawfilesext.leg.wa.gov/law/wsr/"
SCHEMA_VERSION = 2
TTL = dt.timedelta(hours=24)
MAX_BYTES = 4 * 1024 * 1024
NOTICE = re.compile(re.escape(SOURCE) + r"/(?!(?:rss|search)/?$)[\w-]+/?", re.ASCII)
SPECIES = ("chinook", "coho", "chum", "sockeye", "pink", "salmon", "steelhead", "trout",
           "halibut", "lingcod", "crab", "shrimp", "shellfish", "clam", "oyster",
           "dungeness", "spot shrimp", "sturgeon", "smelt", "rockfish", "bottomfish",
           "bass", "walleye", "perch", "kokanee", "whitefish")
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
    ("ma:4", "ma:4/east-bonilla-tatoosh-to-sail-rock",
     re.compile(r"\beast\s+of\s+(?:the\s+)?(?:bonilla[- ]tatoosh|tatoosh[- ]bonilla)(?:\s+line)?\s+(?:to|through)\s+sail\s+rock\b", re.I)),
    ("ma:4", "ma:4/east-of-bonilla-tatoosh",
     re.compile(r"\beast\s+of\s+(?:the\s+)?(?:bonilla[- ]tatoosh|tatoosh[- ]bonilla)(?:\s+line)?\b", re.I)),
    ("ma:4", "ma:4/west-of-bonilla-tatoosh",
     re.compile(r"\bwest\s+of\s+(?:the\s+)?(?:bonilla[- ]tatoosh|tatoosh[- ]bonilla)(?:\s+line)?\b", re.I)),
    ("ma:4", "ma:4/sail-rock-to-sekiu",
     re.compile(r"\bsail\s+rock\s+(?:to|through)\s+sekiu\b", re.I)),
    ("ma:4", "ma:4/kydaka-point",
     re.compile(r"\bkydaka\s+point\b", re.I)),
    ("ma:12", "ma:12/north-ayock",
     re.compile(r"\bnorth\s+of\s+(?:a\s+line(?:\s+projected)?(?:\s+due)?\s+east\s+from\s+)?ayock\s+point\b", re.I)),
    ("ma:12", "ma:12/south-ayock",
     re.compile(r"\bsouth\s+of\s+(?:a\s+line(?:\s+projected)?(?:\s+due)?\s+east\s+from\s+)?ayock\s+point\b", re.I)),
    ("ma:12", "ma:12/north-of-turner-creek",
     re.compile(r"\bnorth\s+of\s+(?:a\s+line(?:\s+projected)?(?:\s+due)?\s+east\s+from\s+)?turner\s+creek\b", re.I)),
    ("ma:12", "ma:12/south-of-turner-creek",
     re.compile(r"\bsouth\s+of\s+(?:a\s+line(?:\s+projected)?(?:\s+due)?\s+east\s+from\s+)?turner\s+creek\b", re.I)),
)
PARTIAL_BOUNDARY_RE = re.compile(
    r"\b(?:portions?\s+of|(?:north|south|east|west)\s+of|between\s+[^.;\n]{2,80}\s+and\s+[^.;\n]{2,80}|(?:upstream|downstream)\s+of|inside\s+(?:a\s+line|the)|within\s+\d)\b",
    re.I,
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
FIELD_LABEL_RE = re.compile(
    r"(?im)^[ \t]*(locations?|effective\s+dates?|species(?:\s+affected)?|action|other\s+information|additional\s+information|reason\s+for\s+action|information\s+contact|who|rule\s+change)\s*:[ \t]*(.*)$"
)
SUPERSEDE_RE = re.compile(
    r"\b(?:repeals?|supersedes?|rescinds?|revokes?|replaces?)\s+(?:emergency\s+(?:rule|notice)\s+|notice\s+|wsr\s*#?\s*)?([a-z0-9][a-z0-9-]{4,120})\b",
    re.I,
)


ORDER_ID_RE = re.compile(r"^(\d{2}-\d{2,4})(?=-|$)")
WSR_ORDER_RE = re.compile(r"\[\s*Order\s+(\d{2}-\d{2,4})\b[^\]]*\]", re.I)
WSR_TITLE_NUM_RE = re.compile(r"\bWSR\s+(\d{2}-\d{2}-\d{3})\b", re.I)
WSR_WAC_RE = re.compile(r"\bWAC\s+(\d{3}-\d{3}-\d{5}[A-Z0-9]*)\b", re.I)


def extract_order_id(guid, title=None):
    m = ORDER_ID_RE.match(str(guid or "").strip())
    if m:
        return m.group(1)
    if title:
        m2 = WSR_ORDER_RE.search(str(title))
        if m2:
            return m2.group(1)
    return None


def parse_wsr_html(html_text, source_url=None):
    """Parse saved official Washington State Register HTML into a cited repealer/clause record.

    Strictly offline: inspects only supplied official WSR HTML bytes (e.g. 26-21-018.htm, 26-20-034.htm).
    Extracts WSR number, Order ID, effective date, adopted WAC, express REPEALER table entries,
    and numbered marine-area clauses separately from RSS notice Locations.
    """
    raw = str(html_text or "")
    block = re.sub(r"(?i)</(?:p|div|li|tr|h[1-6])>|<br\s*/?>", "\n", raw)
    plain = html.unescape(re.sub(r"<[^>]*>", " ", block))
    lines = [re.sub(r"[ \t]+", " ", ln).strip() for ln in plain.splitlines() if ln.strip()]
    joined = "\n".join(lines)

    wsr_m = WSR_TITLE_NUM_RE.search(joined)
    order_m = WSR_ORDER_RE.search(joined)
    eff_m = re.search(r"Effective\s+Date\s+of\s+Rule:\s*([A-Za-z]+\.?\s+\d{1,2},\s*\d{4})", joined, re.I)
    eff_date = _parse_date_token(eff_m.group(1)) if eff_m else None
    new_sec_idx = joined.find("NEW SECTION")
    repealer_idx = joined.find("REPEALER")
    body_text = joined[new_sec_idx:repealer_idx if repealer_idx > new_sec_idx else len(joined)] if new_sec_idx >= 0 else ""
    adopts_m = WSR_WAC_RE.search(body_text)
    adopts_wac = ("WAC " + adopts_m.group(1).upper()) if adopts_m else None

    repealers = []
    if repealer_idx >= 0:
        rep_block = joined[repealer_idx:]
        rep_eff_m = re.search(r"repealed\s+effective\s+([A-Za-z]+\.?\s+\d{1,2},\s*\d{4})", rep_block, re.I)
        rep_eff = _parse_date_token(rep_eff_m.group(1)) if rep_eff_m else eff_date
        for rm in re.finditer(r"\bWAC\s+(\d{3}-\d{3}-\d{5}[A-Z0-9]*)\b[^\n]*?(?:\((\d{2}-\d{2,4})\))?", rep_block, re.I):
            wac = "WAC " + rm.group(1).upper()
            ord_id = rm.group(2)
            if not ord_id:
                tail = rep_block[rm.end():rm.end() + 120]
                om = re.search(r"\((\d{2}-\d{2,4})\)", tail)
                ord_id = om.group(1) if om else None
            repealers.append({
                "wac": wac,
                "order_id": ord_id,
                "effective_date": rep_eff,
            })

    # Parse overall effective window from the NEW SECTION preamble if stated.
    overall_start, overall_end = extract_effective_dates(body_text[:600])
    clauses = []
    wsr_num = wsr_m.group(1) if wsr_m else None
    ord_num = order_m.group(1) if order_m else None
    if body_text:
        for cm in re.finditer(r"(?m)^\s*(\d+)\)\s*(.+)$", body_text):
            idx_num = cm.group(1)
            clause_line = cm.group(2).strip()
            colon = clause_line.find(":")
            if colon <= 0:
                continue
            loc_part = clause_line[:colon].strip()
            rule_part = clause_line[colon + 1:].strip()
            c_scope = extract_scope(f"Locations: {loc_part}", [], wsr_source=joined)
            if not c_scope["unit_ids"] and re.search(r"\bmarine\s+area\s+7\b", loc_part, re.I):
                # WSR 26-20-034 / 26-21-018 sections 2) & 3) partition all of MA 7 (south/west + north/east) with identical dates.
                c_scope = {
                    "unit_ids": ["ma:7"],
                    "water_ids": [],
                    "reach_ids": [],
                    "sub_area_ids": [],
                    "marine_area_codes": ["7"],
                    "partial_areas": [],
                    "excluded_unit_ids": [],
                    "wsr_numbers": [wsr_num] if wsr_num else [],
                    "scope_level": "marine_area",
                    "unresolved": False,
                    "location_missing": False,
                    "location_source": "explicit_field",
                }
            if re.search(r"\bclosed\b", rule_part, re.I):
                clauses.append({
                    "id": f"wsr-{wsr_num or 'unknown'}-s{idx_num}-closed",
                    "title": f"WSR {wsr_num} ({adopts_wac or 'emergency rule'}) closed until further notice",
                    "action": "closure",
                    "species": ["crab", "dungeness"] if re.search(r"\bcrab\b", body_text[:400], re.I) else [],
                    "effective_start": overall_start or eff_date,
                    "effective_end": overall_end,
                    "until_further_notice": bool(re.search(r"\buntil\s+further\s+notice\b", rule_part, re.I)),
                    "rule_text": f"Closed until further notice under WSR {wsr_num} ({adopts_wac}).",
                    "scope": c_scope,
                })
            elif re.search(r"\bpermissible\b|\bopen\b", rule_part, re.I):
                c_start, c_end = extract_effective_dates(rule_part)
                clauses.append({
                    "id": f"wsr-{wsr_num or 'unknown'}-s{idx_num}-allow",
                    "title": f"WSR {wsr_num} (Order {ord_num} / {adopts_wac}) winter recreational crab season",
                    "action": "allow",
                    "species": ["crab", "dungeness"] if re.search(r"\bcrab\b", rule_part + " " + body_text[:400], re.I) else [],
                    "effective_start": c_start or overall_start or eff_date,
                    "effective_end": c_end or overall_end,
                    "scope": c_scope,
                })

    if not source_url and wsr_num:
        parts = wsr_num.split("-")
        source_url = f"{WSR_SOURCE_BASE}20{parts[0]}/{parts[1]}/{wsr_num}.htm"

    return {
        "wsr_number": wsr_num,
        "order_id": ord_num,
        "effective_date": eff_date,
        "adopts_wac": adopts_wac,
        "source_url": source_url,
        "repealers": repealers,
        "clauses": clauses,
    }


def load_wsr_repeals(path=WSR_REPEALS_FILE):
    try:
        data = json.loads(Path(path).read_text(encoding="utf-8"))
        recs = data.get("records") if isinstance(data, dict) else None
        return recs if isinstance(recs, list) else []
    except (OSError, ValueError, TypeError):
        return []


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


def extract_labeled_fields(text):
    """Extract explicitly labeled WDFW fields from RSS description/content HTML."""
    block = re.sub(r"(?i)</(?:p|div|li|tr|h[1-6])>|<br\s*/?>", "\n", str(text or ""))
    plain = html.unescape(re.sub(r"<[^>]*>", " ", block))
    lines = [re.sub(r"[ \t]+", " ", ln).strip() for ln in plain.splitlines()]
    fields = {}
    current = None
    key_map = {
        "location": "location",
        "locations": "location",
        "effective date": "effective_date",
        "effective dates": "effective_date",
        "species": "species",
        "species affected": "species",
        "action": "action",
        "other information": "other",
        "additional information": "other",
        "reason for action": "other",
        "information contact": "contact",
        "who": "who",
        "rule change": "action",
    }
    for ln in lines:
        if not ln:
            continue
        m = FIELD_LABEL_RE.match(ln)
        if m:
            raw_key = re.sub(r"\s+", " ", m.group(1).strip().lower())
            current = key_map.get(raw_key)
            val = m.group(2).strip()
            if current:
                fields[current] = (fields[current] + " " + val).strip() if current in fields and val else (val or fields.get(current, ""))
        elif current:
            fields[current] = (fields[current] + " " + ln).strip()
    return fields


def extract_effective_dates(text, labeled=None):
    """Extract PT inclusive YYYY-MM-DD effective_start and effective_end from labeled Effective date(s) field."""
    src = labeled["effective_date"] if labeled and "effective_date" in labeled else text
    if labeled and "effective_date" in labeled and not src.strip():
        return None, None
    clean = " ".join(html.unescape(re.sub(r"<[^>]*>", " ", str(src or ""))).split())
    if re.search(r"\buntil\s+further\s+notice\b|\bto\s+be\s+determined\b|\btbd\b", clean, re.I):
        return None, None
    date_pat = r"(?:\d{4}-\d{2}-\d{2}|(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+\d{1,2}(?:,\s*\d{4})?)"
    m = re.search(
        rf"(?:\beffective(?:\s+dates?)?(?:\s*:|\s+on)?\s+)?({date_pat})\s*(?:through|thru|to|until|\u2013|\u2014|-)\s*({date_pat})\b",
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
    elif labeled and "effective_date" in labeled:
        m_only = re.search(rf"\b({date_pat})\b", clean, re.I)
        if m_only:
            start = _parse_date_token(m_only[1])
    m_end = re.search(rf"\b(?:through|thru|until|expires(?:\s+after)?|ends)\s+({date_pat})\b", clean, re.I)
    if m_end:
        end = _parse_date_token(m_end[1], fallback_year=start[:4] if start else None)
    if start and end and start > end:
        return None, None
    return start, end


def extract_action_and_supersedes(labeled):
    """Extract explicit rule action (never emitting the word 'open') and superseded notice IDs."""
    action_text = (labeled.get("action") or "").strip()
    other_text = (labeled.get("other") or "").strip()
    combined = (action_text + "\n" + other_text).strip()
    low = action_text.lower()
    if re.search(r"\b(?:repeals?|rescinds?|supersedes?|revokes?)\b", low):
        action = "repeal"
    elif re.search(r"\b(?:closes?|closing|closed|closure|prohibits?)\b", low):
        action = "closure"
    elif re.search(r"\b(?:restricts?|reduces?|limits?|selective|release|barbless|gear)\b", low):
        action = "restriction"
    elif re.search(r"\b(?:opens?|reopens?|opening|reopening|allows?|retention)\b", low):
        action = "allow"
    else:
        action = "unknown"
    supersedes = []
    seen = set()
    for m in SUPERSEDE_RE.finditer(combined):
        tok = m.group(1).strip().lower()
        if tok and tok not in ("notice", "rule", "rules", "emergency", "prior", "previous", "order") and tok not in seen:
            if any(ch.isdigit() for ch in tok):
                seen.add(tok)
                supersedes.append(tok)
    return action, sorted(supersedes)


def extract_species(labeled):
    """Extract species ONLY from explicitly labeled Species affected: / Species: field."""
    if not labeled or "species" not in labeled:
        return [], True
    clean = " ".join(labeled["species"].lower().split())
    if not clean or re.search(r"\b(?:various|unspecified|unknown|tbd|see\s+below|multiple\s+species)\b", clean):
        return [], True
    found = sorted(s for s in SPECIES if re.search(r"\b" + re.escape(s) + r"s?\b", clean))
    return found, len(found) == 0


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


def extract_scope(text, waters, wsr_source=None):
    """Strict canonical unit_id / water_id / reach_id / sub_area_id scoping.

    Geographic scope is derived ONLY from explicitly labeled WDFW Location: / Locations: fields.
    Headline and unlabeled body mentions are NEVER matched.
    """
    labeled = extract_labeled_fields(text)
    full_clean = " ".join(html.unescape(re.sub(r"<[^>]*>", " ", str(wsr_source or text or ""))).lower().split())
    wsr_numbers = sorted(set(WSR_RE.findall(full_clean)))
    loc_text = (labeled.get("location") or "").strip()
    if not loc_text:
        return {
            "unit_ids": [],
            "water_ids": [],
            "reach_ids": [],
            "sub_area_ids": [],
            "marine_area_codes": [],
            "partial_areas": [],
            "excluded_unit_ids": [],
            "wsr_numbers": wsr_numbers,
            "scope_level": "unverified",
            "unresolved": True,
            "location_missing": True,
            "location_source": "missing",
        }

    clean = " ".join(loc_text.lower().split())
    excluded_units = set()
    for ex_m in EXCEPT_CLAUSE_RE.finditer(clean):
        _, ex_ma = extract_marine_areas(ex_m.group(0))
        excluded_units.update(ex_ma)
    primary = EXCEPT_CLAUSE_RE.sub(" ", clean)
    # Remove parenthetical descriptive names so commas inside them don't split clauses,
    # while preserving explicit parenthetical geographic restrictions (sub-areas or partial boundaries).
    def _filter_paren(m):
        inner = m.group(1)
        if any(pat.search(inner) for _, _, pat in SUB_AREA_RULES) or PARTIAL_BOUNDARY_RE.search(inner):
            return " " + inner.replace(",", " ").replace(";", " ") + " "
        return " "
    clauses_src = re.sub(r"\(([^)]*)\)", _filter_paren, primary)
    clauses = [c.strip(" ,;.") for c in re.split(
        r"(?:[;]|,\s*(?=(?:marine areas?|ma)\s*#?\s*\d|hood\s+canal)|\band\s+(?=(?:marine areas?|ma)\s*#?\s*\d|hood\s+canal))",
        clauses_src, flags=re.I,
    ) if c.strip(" ,;.")]

    ma_codes_set = set()
    units = set()
    water_ids = set()
    reach_ids = set()
    sub_area_ids = set()
    partial_areas = set()
    unresolved = False

    for clause in clauses:
        if re.search(r"\bremains?\s+closed\b", clause):
            _, rem_ma = extract_marine_areas(clause)
            excluded_units.update(rem_ma)
            continue
        matched_subs_parents = set()
        remaining_clause = clause
        for parent_ma, sub_id, pattern in SUB_AREA_RULES:
            if pattern.search(remaining_clause):
                sub_area_ids.add(sub_id)
                units.add(sub_id)
                matched_subs_parents.add(parent_ma)
                remaining_clause = pattern.sub(" ", remaining_clause)

        c_codes, c_units = extract_marine_areas(remaining_clause)
        if re.search(r"\bhood\s+canal\b", clause) and "12" not in c_codes:
            c_codes = sorted(set(c_codes) | {"12"})
            c_units = sorted(set(c_units) | {"ma:12"})

        has_partial_qual = bool(PARTIAL_BOUNDARY_RE.search(remaining_clause))
        for code in c_codes:
            parent_ma = "ma:" + code
            if parent_ma in matched_subs_parents:
                continue
            if has_partial_qual:
                partial_areas.add(parent_ma)
                unresolved = True
                continue
            ma_codes_set.add(code)
            units.add(parent_ma)

    for unit in waters:
        name = unit.removeprefix("water:").replace("-", " ")
        if re.search(r"\b" + re.escape(name) + r"s?\b", primary):
            units.add(unit)
            water_ids.add(unit.removeprefix("water:"))
    for pattern, unit in WATER_ALIASES:
        if unit.startswith("water:") and re.search(pattern, primary):
            units.add(unit)
            water_ids.add(unit.removeprefix("water:"))

    # Specific piers (e.g. pier:edmonds).
    for pier_id, pattern in PIER_RULES:
        if pattern.search(primary):
            units.add(pier_id)

    # Strict canonical reach scoping (e.g. Kent S 212th / WSR 26-23-013 vs Hwy 18 EB).
    for parent_unit, reach_id, wsr_set, pattern in REACH_RULES:
        parent_water = parent_unit.removeprefix("water:")
        has_wsr = any(w in wsr_numbers for w in wsr_set)
        if parent_unit in units and (has_wsr or pattern.search(primary)):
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

    ma_codes = sorted(ma_codes_set)
    if unresolved:
        scope_level = "unverified"
    elif reach_ids:
        scope_level = "reach"
    elif sub_area_ids and not ma_codes:
        scope_level = "sub_area"
    elif water_ids:
        scope_level = "water"
    elif ma_codes or sub_area_ids:
        scope_level = "marine_area"
    elif units:
        scope_level = "place"
    else:
        scope_level = "unmapped"
        unresolved = True

    return {
        "unit_ids": sorted(units),
        "water_ids": sorted(water_ids),
        "reach_ids": sorted(reach_ids),
        "sub_area_ids": sorted(sub_area_ids),
        "marine_area_codes": ma_codes,
        "partial_areas": sorted(partial_areas),
        "excluded_unit_ids": sorted(excluded_units),
        "wsr_numbers": wsr_numbers,
        "scope_level": scope_level,
        "unresolved": unresolved,
        "location_missing": False,
        "location_source": "explicit_field",
    }


def flags(text, waters):
    """Canonical scoping hints for notice review."""
    labeled = extract_labeled_fields(text)
    scope = extract_scope(text, waters)
    species, _ = extract_species(labeled)
    return {
        "units": scope["unit_ids"],
        "species": species,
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
        labeled = extract_labeled_fields(body)
        scope = extract_scope(body, waters, wsr_source=title + "\n" + body)
        eff_start, eff_end = extract_effective_dates(body, labeled=labeled)
        species_list, species_unresolved = extract_species(labeled)
        action, supersedes = extract_action_and_supersedes(labeled)
        row = {
            "guid": guid,
            "order_id": extract_order_id(guid, title),
            "title": title,
            "link": link,
            "pub_date": pub,
            "effective_start": eff_start,
            "effective_end": eff_end,
            "date_unresolved": not (eff_start and eff_end),
            "species_unresolved": species_unresolved,
            "action": action,
            "supersedes": supersedes,
            "scope": scope,
            "flags": {"units": scope["unit_ids"], "species": species_list},
        }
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
    out = {"schema_version": SCHEMA_VERSION, "generated_utc": zulu(now), "feed_url": RSS, "source_url": SOURCE,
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
               wsr_records=load_wsr_repeals(),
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
