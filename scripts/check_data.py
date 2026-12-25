#!/usr/bin/env python3
"""Data gate for SalishTides gathered tables in data/.

Every CSV row must have source_url (http/https) and as_of (YYYY-MM-DD).
Rows with lat/lon must sit inside a Washington bounding box.
Columns named depth_* must say MLLW in the file's datum column or header.
data/live_stations.csv (the wind stations) carries NDBC's id in capitals and NDBC's own page for that station.
Derby JSON links must be https, must not use a retired URL that now 404s,
and the published site/data/derbies copies must carry the same links.
No file in site/ or data/ may carry a link listed in data/retired_urls.json
(check_links.py).
Exit 1 on any problem. Run: python3 scripts/check_data.py
"""
import csv
import datetime
import glob
import json
import math
import os
import re
import sys
import unicodedata
import urllib.parse

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# Washington State, generous box (includes the Strait and the coast).
LAT_MIN, LAT_MAX = 45.5, 49.1
LON_MIN, LON_MAX = -125.0, -116.9
DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
# Dead or redirected links live in one registry, data/retired_urls.json, checked
# across every published file by check_links.py. Derby rows keep their own
# per-row message so the derby gate reads the same set.
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import check_links  # noqa: E402
import check_rules_2026  # noqa: E402

RETIRED_DERBY_URLS = check_links.retired_set(ROOT)
DERBY_URL_FIELDS = (
    "source_url",
    "prize_source_url",
    "ticket_registration_url",
    "official_website",
)


def check_csv(path):
    problems = []
    rel = os.path.relpath(path, ROOT)
    with open(path, newline="", encoding="utf-8") as fh:
        reader = csv.DictReader(fh)
        cols = reader.fieldnames or []
        for need in ("source_url", "as_of"):
            if need not in cols:
                problems.append(f"{rel}: missing column {need}")
        depth_cols = [c for c in cols if c.startswith("depth")]
        has_datum = "datum" in cols or any("mllw" in c.lower() for c in depth_cols)
        if depth_cols and not has_datum:
            problems.append(f"{rel}: depth columns need a datum column or _mllw in the name")
        for n, row in enumerate(reader, start=2):
            src = (row.get("source_url") or "").strip()
            if not src.startswith(("http://", "https://")):
                problems.append(f"{rel}:{n}: source_url missing or not a link")
            if not DATE.match((row.get("as_of") or "").strip()):
                problems.append(f"{rel}:{n}: as_of must be YYYY-MM-DD")
            lat, lon = row.get("lat"), row.get("lon")
            if lat and lon:
                try:
                    la, lo = float(lat), float(lon)
                    if not (LAT_MIN <= la <= LAT_MAX and LON_MIN <= lo <= LON_MAX):
                        problems.append(f"{rel}:{n}: {la},{lo} is outside Washington")
                except ValueError:
                    problems.append(f"{rel}:{n}: lat/lon not numbers")
            if "datum" in cols and depth_cols and (row.get("datum") or "").strip().upper() != "MLLW":
                problems.append(f"{rel}:{n}: depths must be MLLW")
    return problems


# data/live_stations.csv: the wind stations the page picks from. build_live_stations.py writes it from NDBC's own list,
# which writes an id in capitals (the name its real-time files are stored under) and its page in lower case.
LIVE_STATION_ID = re.compile(r"^[A-Z0-9]{5}$")
STATION_PAGE = "https://www.ndbc.noaa.gov/station_page.php?station="


def check_live_stations(path):
    problems = []
    rel = os.path.relpath(path, ROOT)
    seen = set()
    with open(path, newline="", encoding="utf-8") as fh:
        for n, row in enumerate(csv.DictReader(fh), start=2):
            sid, where = (row.get("station_id") or "").strip(), f"{rel}:{n}"
            if not LIVE_STATION_ID.match(sid):
                problems.append(f"{where}: station_id must be the five capitals or digits NDBC writes ({sid!r})")
            elif sid in seen:
                problems.append(f"{where}: {sid} is listed twice")
            seen.add(sid)
            if (row.get("source") or "").strip() != "ndbc":
                problems.append(f"{where}: source must be ndbc; fetch_live_obs.py reads NDBC stations only")
            if not (row.get("name") or "").strip():
                problems.append(f"{where}: name missing")
            if (row.get("source_url") or "").strip() != STATION_PAGE + sid.lower():
                problems.append(f"{where}: source_url must be NDBC's page for {sid}: {STATION_PAGE}{sid.lower()}")
    return problems


def _derby_urls(row):
    urls = []
    srcs = row.get("sources")
    if isinstance(srcs, list):
        urls.extend(srcs)
    for field in DERBY_URL_FIELDS:
        val = row.get(field)
        if isinstance(val, str) and val.strip():
            urls.append(val.strip())
    return urls


def check_derbies_json(path):
    problems = []
    rel = os.path.relpath(path, ROOT)
    data = json.load(open(path, encoding="utf-8"))
    rows = data if isinstance(data, list) else [r for v in data.values() if isinstance(v, list) for r in v] if isinstance(data, dict) else []
    if not rows:
        return [f"{rel}: expected non-empty JSON records"]
    for i, r in enumerate(rows):
        if not DATE.match(str(r.get("date_checked") or "")):
            problems.append(f"{rel}[{i}]: date_checked must be YYYY-MM-DD")
        srcs = r.get("sources") or ([r["source_url"]] if r.get("source_url") else [])
        if not srcs or not all(str(u).startswith("https://") for u in srcs):
            problems.append(f"{rel}[{i}]: sources must be https:// links")
        redact_url = os.path.basename(path) == "winners.json" and _is_youth_or_ambiguous_row(r)
        for url in _derby_urls(r):
            shown = "<redacted youth URL>" if redact_url else url
            if url.startswith("http://"):
                problems.append(f"{rel}[{i}]: {shown} must be https:// (http links are not published)")
            if url in RETIRED_DERBY_URLS:
                problems.append(f"{rel}[{i}]: retired derby URL {shown} (live page is gone)")
            if url.startswith("http") and not url.startswith("https://"):
                problems.append(f"{rel}[{i}]: {shown} is not an https link")
    return problems


def check_published_derby_copies():
    """site/data/derbies is what the derbies page reads; it must not drift back to dead links."""
    problems = []
    src_dir = os.path.join(ROOT, "data", "derbies")
    pub_dir = os.path.join(ROOT, "site", "data", "derbies")
    for name in ("derbies.json", "winners.json", "records.json", "wdfw_contests.json"):
        pub = os.path.join(pub_dir, name)
        if not os.path.exists(pub):
            problems.append(f"site/data/derbies/{name}: missing published copy")
            continue
        problems += check_derbies_json(pub)
        src = os.path.join(src_dir, name)
        if os.path.exists(src):
            src_urls = set()
            pub_urls = set()
            for blob, bucket in ((json.load(open(src, encoding="utf-8")), src_urls),
                                 (json.load(open(pub, encoding="utf-8")), pub_urls)):
                rows = blob if isinstance(blob, list) else [r for v in blob.values() if isinstance(v, list) for r in v] if isinstance(blob, dict) else []
                for r in rows:
                    if isinstance(r, dict):
                        bucket.update(u for u in _derby_urls(r) if str(u).startswith("http"))
            youth_urls = set()
            if name == "winners.json":
                for p in (src, pub):
                    blob = json.load(open(p, encoding="utf-8"))
                    if isinstance(blob, list):
                        for r in blob:
                            if isinstance(r, dict) and _is_youth_or_ambiguous_row(r):
                                youth_urls.update(_derby_urls(r))
            missing = sorted(src_urls - pub_urls)
            extra_dead = sorted(u for u in (pub_urls - src_urls) if u in RETIRED_DERBY_URLS)
            if missing:
                shown = "<redacted youth URL>" if missing[0] in youth_urls else missing[0]
                problems.append(f"site/data/derbies/{name}: missing source URL(s) from data/derbies/{name}: {shown}")
            if extra_dead:
                shown = "<redacted youth URL>" if extra_dead[0] in youth_urls else extra_dead[0]
                problems.append(f"site/data/derbies/{name}: published copy still has retired URL {shown}")
    return problems


# ---- Non-identifying youth derby winners schema & bidirectional sync guard ----
YOUTH_REQUIRED_KEYS = frozenset({"derby_id", "year", "division", "place", "species", "weight_lb", "prize", "source_url", "date_checked"})
YOUTH_OPTIONAL_KEYS = frozenset({"length_in", "ranked_by"})
YOUTH_ALLOWED_KEYS = YOUTH_REQUIRED_KEYS | YOUTH_OPTIONAL_KEYS
YOUTH_FORBIDDEN_KEYS = ("name", "note")
YOUTH_DERBY_ID_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
YOUTH_SIGNAL_RE = re.compile(
    r"(?:\b(?:youths?|kids?|juniors?|jr\.?|child(?:ren)?|minors?|students?|teens?|teenagers?|juveniles?|"
    r"u\s*[-_]?\s*\d{1,2}|under\s*[-_]?\s*\d{1,2}|age\s*[-_]?\s*brackets?|ages?\s*\d{1,2})\b|"
    r"\b\d{1,2}\s*(?:&|and)\s*under\b|^\s*\d{1,2}\s*[-–—]\s*(?:1[0-8]|[1-9])\s*$)", re.I,
)
YOUTH_AMBIGUOUS_DIV_RE = re.compile(r"\b(?:all\s+ages?|family)\b", re.I)
YOUTH_PLACE_RE = re.compile(
    r"^(?:(?:youth|kids?|junior|child)\s*[-–—·]?\s*)?(?:\d{1,3}(?:st|nd|rd|th)(?:\s+(?:place|overall|runner[- ]up|youth|kids?|junior))?|"
    r"(?:grand\s+prize|winner|champion|mystery\s+(?:weight|fish)|(?:biggest|heaviest|longest|largest|top)\s+fish))"
    r"(?:\s*\((?:(?:youth|kids?|junior|child(?:ren)?|juvenile)(?:\s+(?:category|division))?|ages?\s*\d{1,2}\s*[-–—]\s*\d{1,2}|\d{1,2}\s*[-–—]\s*\d{1,2}|under\s*\d{1,2}|\d{1,2}\s*(?:&|and)\s*under)\))?$", re.I,
)
YOUTH_SPECIES_CORE = frozenset("salmon chinook king coho silver pink chum sockeye steelhead trout rainbow cutthroat brown brook mackinaw kokanee halibut lingcod rockfish cabezon flounder sole sanddab perch walleye bass crappie bluegill sunfish catfish sturgeon burbot pike muskie tuna albacore crab squid smelt shad carp whitefish char fish".split())
YOUTH_SPECIES_MOD = frozenset("lake river pacific yellow largemouth smallmouth tiger dungeness dolly varden bull hatchery wild resident blackmouth winter summer fall spring sea run landlocked marked unmarked adult jack".split())
YOUTH_PRIZE_CURRENCY_RE = re.compile(r"^\$\d{1,3}(?:,\d{3})*(?:\.\d{2})?$")
YOUTH_PRIZE_TOKENS = frozenset("cash gift card certificate trophy plaque medal ribbon rod reel combo tackle box pack kit gear bag net cooler boat kayak bike bicycle scholarship bond savings merchandise prize package grand first second third place youth kids junior division winner award voucher pass license charter trip guided hat shirt hoodie jacket vest waders lures line spool knife fillet scale electronics fishfinder sonar motor trolling downrigger life pfd plus and or worth value up to in of with set pair new custom fishing derby store shop credit tickets raffle drawing entry free bonus big fish heaviest longest largest mystery weight length overall runner champion check cheque payout awarded sponsored equipment outdoors outdoor sporting goods".split())
YOUTH_URL_BAD_PARAM_RE = re.compile(r"^(?:name|winner|angler|entrant|participant|person|user|profile|kid|child|youth|student|email|phone|member|first|last)$", re.I)
YOUTH_URL_BAD_SEG_RE = re.compile(r"^(?:profile|profiles|user|users|member|members|angler|anglers|entrant|entrants|participant|participants|person|people)$", re.I)


def _has_invisible_or_ctrl(s):
    for ch in s:
        o = ord(ch)
        if o < 0x20 or o == 0x7F or unicodedata.category(ch) == "Cf":
            return True
    return False


def _norm_classify(val):
    if not isinstance(val, str):
        return ""
    cleaned = "".join(ch for ch in unicodedata.normalize("NFKC", val) if unicodedata.category(ch) != "Cf")
    return " ".join(cleaned.split())


def _norm_url(url):
    p = urllib.parse.urlsplit(url.strip())
    return (p.scheme.lower(), p.netloc.lower(), p.path.rstrip("/"), p.query, "")


def load_shared_derby_meta(derbies_path):
    meta = {}
    if not os.path.isfile(derbies_path):
        return meta
    with open(derbies_path, encoding="utf-8") as fh:
        data = json.load(fh)
    if not isinstance(data, list):
        return meta
    for d in data:
        if not isinstance(d, dict) or not isinstance(d.get("id"), str):
            continue
        urls = set()
        ow = d.get("official_website")
        if isinstance(ow, str) and ow.strip().startswith("https://"):
            urls.add(_norm_url(ow))
        for u in (d.get("sources") or []):
            if isinstance(u, str) and u.strip().startswith("https://"):
                urls.add(_norm_url(u))
        cat = _norm_classify(d.get("category") or "")
        is_kids = bool(re.search(r"\b(?:kids?|youth)\b", cat, re.I))
        meta[d["id"]] = {"urls": urls, "is_kids_derby": is_kids}
    return meta


def _is_youth_or_ambiguous_row(row, shared_meta=None):
    if not isinstance(row, dict):
        return False
    has_div = "division" in row
    div = row.get("division")
    if div == "youth":
        return True
    if has_div and div is not None and not isinstance(div, str):
        return True
    if isinstance(div, str):
        nd = _norm_classify(div)
        if nd == "" or YOUTH_SIGNAL_RE.search(nd) or YOUTH_AMBIGUOUS_DIV_RE.search(nd):
            return True
    elif has_div and div is None:
        return True
    pl = row.get("place")
    if isinstance(pl, str) and YOUTH_SIGNAL_RE.search(_norm_classify(pl)):
        return True
    if shared_meta and isinstance(row.get("derby_id"), str):
        if shared_meta.get(row["derby_id"], {}).get("is_kids_derby"):
            return True
    return False


def _valid_youth_species(val):
    if val is None:
        return True
    if not isinstance(val, str) or not val or val != val.strip() or len(val) > 50 or _has_invisible_or_ctrl(val):
        return False
    if not re.match(r"^[A-Za-z][A-Za-z\s\-/()]{0,49}$", val):
        return False
    words = [w.lower() for w in re.findall(r"[A-Za-z]+", val)]
    if not (1 <= len(words) <= 5):
        return False
    return any(w in YOUTH_SPECIES_CORE for w in words) and all(w in YOUTH_SPECIES_CORE or w in YOUTH_SPECIES_MOD for w in words)


def _valid_youth_prize(val):
    if val is None:
        return True
    if not isinstance(val, str) or not val or val != val.strip() or len(val) > 80 or _has_invisible_or_ctrl(val):
        return False
    if re.search(r'''[()"'@<>]|https?://|www\.''', val, re.I):
        return False
    cleaned = re.sub(r"\bnorth\s+40\b", "store", val, flags=re.I)
    raw_tokens = [t for t in re.split(r"[\s+&/,;-]+", cleaned) if t]
    if not (1 <= len(raw_tokens) <= 10):
        return False
    has_currency = False
    for tok in raw_tokens:
        if YOUTH_PRIZE_CURRENCY_RE.match(tok):
            has_currency = True
        elif tok.lower() in YOUTH_PRIZE_TOKENS:
            continue
        else:
            return False
    if len(raw_tokens) == 1 and not has_currency and raw_tokens[0].lower() == "rod":
        return False
    return True


def _valid_youth_source_url(url, derby_id, year, shared_meta, adult_shared_urls):
    if not isinstance(url, str) or not url or url != url.strip() or _has_invisible_or_ctrl(url):
        return False, "invalid_source_url_type"
    if not url.startswith("https://"):
        return False, "source_url_not_https"
    if url in RETIRED_DERBY_URLS:
        return False, "source_url_retired"
    p = urllib.parse.urlsplit(url)
    if not p.hostname or p.username is not None or p.password is not None or p.fragment:
        return False, "source_url_disallowed_component"
    for k, _ in urllib.parse.parse_qsl(p.query, keep_blank_values=True):
        if YOUTH_URL_BAD_PARAM_RE.match(k.strip()):
            return False, "source_url_identifying_query"
    segs = [s for s in p.path.split("/") if s]
    if any(YOUTH_URL_BAD_SEG_RE.match(s) for s in segs):
        return False, "source_url_identifying_path"
    nu = _norm_url(url)
    meta = (shared_meta or {}).get(derby_id)
    if not meta:
        return False, "unknown_derby_id"
    if nu in meta["urls"]:
        return True, ""
    if not meta["is_kids_derby"] and nu in adult_shared_urls.get((derby_id, year), set()):
        return True, ""
    return False, "source_url_not_shared_event"


def _youth_err(rel, idx, code, detail):
    return f"{rel}[{idx}]: youth privacy guard: {code} ({detail})"


def check_youth_winners_file(path, shared_meta=None, rel=None):
    rel = rel or os.path.relpath(path, ROOT)
    if not os.path.isfile(path):
        return [f"{rel}: youth privacy guard: missing_file (required winners table absent)"]
    try:
        with open(path, encoding="utf-8") as fh:
            rows = json.load(fh)
    except Exception:
        return [f"{rel}: youth privacy guard: invalid_json (parse failed)"]
    if not isinstance(rows, list):
        return [f"{rel}: youth privacy guard: invalid_root_type (expected list)"]
    problems = []
    adult_shared_urls = {}
    for r in rows:
        if isinstance(r, dict) and not _is_youth_or_ambiguous_row(r, shared_meta):
            did, yr, u = r.get("derby_id"), r.get("year"), r.get("source_url")
            if isinstance(did, str) and isinstance(yr, int) and not isinstance(yr, bool) and isinstance(u, str) and u.strip().startswith("https://"):
                adult_shared_urls.setdefault((did, yr), set()).add(_norm_url(u))
    for i, r in enumerate(rows):
        if not isinstance(r, dict):
            problems.append(_youth_err(rel, i, "invalid_row_type", "expected object"))
            continue
        if not _is_youth_or_ambiguous_row(r, shared_meta):
            continue
        div = r.get("division")
        if div != "youth":
            problems.append(_youth_err(rel, i, "invalid_youth_classification", "division must be exact 'youth'"))
        for fk in YOUTH_FORBIDDEN_KEYS:
            if fk in r:
                problems.append(_youth_err(rel, i, "forbidden_key", f"disallowed key '{fk}'"))
        extra = set(r.keys()) - YOUTH_ALLOWED_KEYS - set(YOUTH_FORBIDDEN_KEYS)
        if extra:
            problems.append(_youth_err(rel, i, "disallowed_unknown_keys", f"count={len(extra)}"))
        missing = sorted(YOUTH_REQUIRED_KEYS - set(r.keys()))
        if missing:
            problems.append(_youth_err(rel, i, "missing_required_keys", ",".join(missing)))
        did = r.get("derby_id")
        if not isinstance(did, str) or not YOUTH_DERBY_ID_RE.match(did) or (shared_meta is not None and did not in shared_meta):
            problems.append(_youth_err(rel, i, "invalid_derby_id", "must match known derby slug"))
        yr = r.get("year")
        if isinstance(yr, bool) or not isinstance(yr, int) or not (1900 <= yr <= 2100):
            problems.append(_youth_err(rel, i, "invalid_year", "expected integer year 1900..2100"))
        pl = r.get("place")
        if not isinstance(pl, str) or not pl or pl != pl.strip() or len(pl) > 48 or _has_invisible_or_ctrl(pl) or not YOUTH_PLACE_RE.match(pl):
            problems.append(_youth_err(rel, i, "invalid_place", "non-identifying rank label required"))
        if not _valid_youth_species(r.get("species")):
            problems.append(_youth_err(rel, i, "invalid_species", "controlled fish species or null required"))
        wt = r.get("weight_lb")
        wt_ok = wt is None or (not isinstance(wt, bool) and isinstance(wt, (int, float)) and math.isfinite(wt) and 0 < wt <= 500)
        if not wt_ok:
            problems.append(_youth_err(rel, i, "invalid_weight_lb", "positive number <=500 or null required"))
        ln_present = "length_in" in r
        ln = r.get("length_in")
        if (not ln_present) or ln is None:
            ln_ok = True
        elif not isinstance(ln, bool) and isinstance(ln, (int, float)):
            ln_ok = math.isfinite(ln) and 0 < ln <= 150
        elif isinstance(ln, str) and re.fullmatch(r"\d{1,3}(?:\.\d{1,2})?", ln):
            ln_ok = 0 < float(ln) <= 150
        else:
            ln_ok = False
        if not ln_ok:
            problems.append(_youth_err(rel, i, "invalid_length_in", "positive number <=150 or null required"))
        rb_present = "ranked_by" in r
        rb = r.get("ranked_by")
        if rb_present and rb not in ("weight", "length"):
            problems.append(_youth_err(rel, i, "invalid_ranked_by", "must be 'weight' or 'length'"))
        if rb == "length" and (ln is None or not ln_ok):
            problems.append(_youth_err(rel, i, "missing_length_for_rank", "ranked_by='length' requires length_in"))
        if rb == "weight" and (wt is None or not wt_ok):
            problems.append(_youth_err(rel, i, "missing_weight_for_rank", "ranked_by='weight' requires weight_lb"))
        if not _valid_youth_prize(r.get("prize")):
            problems.append(_youth_err(rel, i, "invalid_prize", "non-identifying prize or null required"))
        dc = r.get("date_checked")
        dc_ok = False
        if isinstance(dc, str) and DATE.match(dc):
            try:
                d_obj = datetime.date.fromisoformat(dc)
                dc_ok = 2020 <= d_obj.year <= 2100
            except ValueError:
                dc_ok = False
        if not dc_ok:
            problems.append(_youth_err(rel, i, "invalid_date_checked", "valid YYYY-MM-DD required"))
        ok_u, u_code = _valid_youth_source_url(r.get("source_url"), did, yr, shared_meta, adult_shared_urls)
        if not ok_u:
            problems.append(_youth_err(rel, i, u_code, "shared non-identifying event https URL required"))
    return problems


def _youth_projection(rows, shared_meta):
    out = []
    for r in rows:
        if isinstance(r, dict) and _is_youth_or_ambiguous_row(r, shared_meta):
            out.append(json.dumps(r, sort_keys=True, ensure_ascii=False))
    return out


def check_youth_winners_sync(src_path, pub_path, shared_meta=None):
    if not (os.path.isfile(src_path) and os.path.isfile(pub_path)):
        return ["data/derbies/winners.json <-> site/data/derbies/winners.json: youth privacy guard: missing_table_for_sync (one or both copies missing)"]
    try:
        with open(src_path, encoding="utf-8") as sf, open(pub_path, encoding="utf-8") as pf:
            src_rows, pub_rows = json.load(sf), json.load(pf)
    except Exception:
        return ["data/derbies/winners.json <-> site/data/derbies/winners.json: youth privacy guard: sync_parse_error (invalid JSON)"]
    if not (isinstance(src_rows, list) and isinstance(pub_rows, list)):
        return ["data/derbies/winners.json <-> site/data/derbies/winners.json: youth privacy guard: sync_type_error (expected lists)"]
    sp = _youth_projection(src_rows, shared_meta)
    pp = _youth_projection(pub_rows, shared_meta)
    if sp != pp:
        src_set, pub_set = set(sp), set(pp)
        return [
            "data/derbies/winners.json <-> site/data/derbies/winners.json: youth privacy guard: "
            f"youth_projection_drift (data_count={len(sp)}, site_count={len(pp)}, "
            f"only_in_data={len(src_set - pub_set)}, only_in_site={len(pub_set - src_set)})"
        ]
    return []


def check_youth_winners(root=None):
    base = root or ROOT
    src_meta = load_shared_derby_meta(os.path.join(base, "data", "derbies", "derbies.json"))
    pub_meta = load_shared_derby_meta(os.path.join(base, "site", "data", "derbies", "derbies.json"))
    src_w = os.path.join(base, "data", "derbies", "winners.json")
    pub_w = os.path.join(base, "site", "data", "derbies", "winners.json")
    problems = []
    problems += check_youth_winners_file(src_w, src_meta, rel="data/derbies/winners.json")
    problems += check_youth_winners_file(pub_w, pub_meta, rel="site/data/derbies/winners.json")
    problems += check_youth_winners_sync(src_w, pub_w, src_meta or pub_meta)
    return problems


def check_shore_json(path):
    problems = []
    rel = os.path.relpath(path, ROOT)
    with open(path, encoding="utf-8") as fh:
        data = json.load(fh)
    if not str(data.get("source_url") or "").startswith(("http://", "https://")):
        problems.append(f"{rel}: source_url missing or not a link")
    if not DATE.match(str(data.get("fetched_at") or "")):
        problems.append(f"{rel}: fetched_at must be YYYY-MM-DD")
    feats = data.get("features")
    if not isinstance(feats, list) or not feats or data.get("count") != len(feats):
        problems.append(f"{rel}: count must match non-empty features list")
    return problems


def check_species_json(path):
    problems = []
    rel = os.path.relpath(path, ROOT)
    with open(path, encoding="utf-8") as fh:
        g = json.load(fh)
    if not isinstance(g, dict) or not g.get("id") or not g.get("name"):
        return [f"{rel}: missing required id or name"]
    sources = g.get("sources")
    if not isinstance(sources, list) or not sources:
        return [f"{rel}: missing or empty sources list"]
    nums = set()
    for i, s in enumerate(sources):
        if not isinstance(s, dict) or not isinstance(s.get("n"), int) or isinstance(s.get("n"), bool):
            problems.append(f"{rel}: sources[{i}] missing integer n")
            continue
        if not str(s.get("url") or "").startswith(("http://", "https://")):
            problems.append(f"{rel}: source {s['n']} url missing or not a link")
        if not str(s.get("title") or "").strip():
            problems.append(f"{rel}: source {s['n']} missing title")
        nums.add(s["n"])
    for sec in ("when", "depth", "where", "methods", "gear", "tide_current", "id_tips", "pro_tips"):
        items = g.get(sec) or []
        if not isinstance(items, list):
            problems.append(f"{rel}: {sec} must be a list")
            continue
        for i, it in enumerate(items):
            if not isinstance(it, dict):
                problems.append(f"{rel}: {sec}[{i}] must be an object")
                continue
            src = it.get("source")
            src_list = src if isinstance(src, list) else [src]
            if not src_list or any(s not in nums for s in src_list):
                problems.append(f"{rel}: {sec}[{i}] cites missing or unknown source {src!r}")
            if sec == "depth":
                lo, hi = it.get("min_ft"), it.get("max_ft")
                for label, v in (("min_ft", lo), ("max_ft", hi)):
                    if v is not None and (isinstance(v, bool) or not isinstance(v, (int, float)) or v < 0):
                        problems.append(f"{rel}: depth[{i}] bad {label}={v!r}")
                if isinstance(lo, (int, float)) and not isinstance(lo, bool) and isinstance(hi, (int, float)) and not isinstance(hi, bool) and lo > hi:
                    problems.append(f"{rel}: depth[{i}] inverted min_ft={lo} > max_ft={hi}")
            if sec == "methods" and it.get("troll_speed_kt") is not None:
                ts = it["troll_speed_kt"]
                if not (isinstance(ts, list) and len(ts) == 2 and all(isinstance(x, (int, float)) and not isinstance(x, bool) for x in ts) and 0 <= ts[0] <= ts[1] <= 10):
                    problems.append(f"{rel}: methods[{i}] bad troll_speed_kt={ts!r}")
    for i, rl in enumerate(g.get("rules_links") or []):
        if not isinstance(rl, dict) or not str(rl.get("url") or "").startswith(("http://", "https://")):
            problems.append(f"{rel}: rules_links[{i}] url missing or not a link")
    return problems


def main():
    files = sorted(glob.glob(os.path.join(ROOT, "data", "*.csv")))
    derby_files = sorted(glob.glob(os.path.join(ROOT, "data", "derbies", "*.json")))
    shore_files = sorted(
        glob.glob(os.path.join(ROOT, "data", "shore", "*.json"))
        + glob.glob(os.path.join(ROOT, "data", "shore", "*", "*.json"))
    )
    species_files = sorted(glob.glob(os.path.join(ROOT, "data", "species", "*.json")))
    problems = []
    for path in files:
        problems += check_csv(path)
    live = os.path.join(ROOT, "data", "live_stations.csv")
    if os.path.isfile(live):
        problems += check_live_stations(live)
    for path in derby_files:
        problems += check_derbies_json(path)
    problems += check_published_derby_copies()
    problems += check_youth_winners(ROOT)
    for path in shore_files:
        problems += check_shore_json(path)
    for path in species_files:
        problems += check_species_json(path)
    built_sp = os.path.join(ROOT, "site", "data", "species.json")
    if species_files and os.path.isfile(built_sp):
        built_doc = json.load(open(built_sp, encoding="utf-8")).get("species") or {}
        for path in species_files:
            src_doc = json.load(open(path, encoding="utf-8"))
            sid = src_doc.get("id")
            if sid not in built_doc:
                problems.append(f"site/data/species.json: missing built guide for {sid!r}")
            elif (built_doc[sid].get("id_tips") != src_doc.get("id_tips")) or (built_doc[sid].get("depth") != src_doc.get("depth")):
                problems.append(f"site/data/species.json: {sid!r} out of sync with data/species/{sid}.json (run build_species.py)")
    link_problems, link_notes = check_links.check(ROOT)
    for n in link_notes:
        print("  note:", n)
    problems += link_problems
    problems += check_rules_2026.check()
    if problems:
        print("check_data: FAIL")
        for p in problems:
            print("  -", p)
        return 1
    print(f"check_data: PASS ({len(files)} CSV files, {len(derby_files)} derby JSON files, {len(shore_files)} shore JSON files, {len(species_files)} species JSON files)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
