#!/usr/bin/env python3
"""Validate data/guides/listings.json and data/sponsors/sponsors.json, and
publish verified entries to site/data/guides.json and site/data/sponsors.json.

Fail-closed rules:
  - Unverified guide/charter listings (verification.status != 'verified' or
    missing human checks, official lookup or review date) are NEVER
    published to site/data/guides.json.
  - Optional listing units[] are verified against data/units/units.json.
  - Sponsors require https:// url and FTC disclosure mentioning 'Sponsored'.

Usage: python3 scripts/check_guides.py [--no-copy]
"""
from datetime import date, datetime, timezone
import json
import os
import re
import sys
import urllib.parse

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GUIDES_SRC = os.path.join(ROOT, "data", "guides", "listings.json")
GUIDES_OUT = os.path.join(ROOT, "site", "data", "guides.json")
SPONSORS_SRC = os.path.join(ROOT, "data", "sponsors", "sponsors.json")
SPONSORS_OUT = os.path.join(ROOT, "site", "data", "sponsors.json")
SUPPORT_PATH = os.path.join(ROOT, "site", "data", "support.json")
UNITS_PATH = os.path.join(ROOT, "data", "units", "units.json")
ISSUE_FORM = os.path.join(ROOT, ".github", "ISSUE_TEMPLATE", "guide-listing.yml")

SLUG_RE = re.compile(r"^[a-z0-9][a-z0-9-]*$")
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
MAILTO_RE = re.compile(r"^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$", re.I)
SERVICE_TYPES = {"guide", "charter", "both"}
VER_STATUSES = {"verified", "pending", "suspended"}


WDFW_LOOKUP = "https://wdfw.wa.gov/fishing/commercial/charters-guides"
PUBLIC_META = ("schema", "as_of", "verification_policy", "ftc_disclosure", "wdfw_license_lookup_url", "submission_url")
PUBLIC_FIELDS = ["id","business_name","port","contact_url","service_type","water_type","home_waters","species","units","sponsored","summary"]
CHECK_FIELDS = ["status","checked_on","wdfw_verified","uscg_verified","license_lookup_url"]
CREDENTIAL = re.compile(r"(?:wdfw|uscg|oupv|mmc|licen[cs]e|credential)(?:[\s#:_./-]+(?:guide|captain|number|no|id|mmc|license|credential))*[\s#:_./-]*[a-z-]*\d", re.I)
MARINE = re.compile(r"\b(marine|ocean|saltwater|salt water|sound|strait|coast|bay|offshore|tidal|ma\s*\d)\b", re.I)


def is_inland_guide(item):
    units = item.get("units")
    waters = item.get("home_waters")
    return (item.get("service_type") == "guide" and item.get("water_type") == "freshwater"
            and isinstance(units, list) and bool(units)
            and all(isinstance(u, str) and re.fullmatch(r"water:[a-z0-9/-]+", u) for u in units)
            and isinstance(waters, list) and not MARINE.search(" ".join(map(str, waters))))


def public_directory(doc):
    """Project reviewed public fields only. Validation runs before any site write."""
    public = {key: doc[key] for key in PUBLIC_META if key in doc}
    public["listings"] = []
    for item in doc["listings"]:
        v = item["verification"]
        if v["status"] != "verified":
            continue
        safe = {key: item[key] for key in PUBLIC_FIELDS if key in item}
        safe["verification"] = {key: v[key] for key in CHECK_FIELDS}
        public["listings"].append(safe)
    return public


def is_https(val):
    return isinstance(val, str) and val.startswith("https://") and len(val) > len("https://")


def is_contact_url(val):
    return isinstance(val, str) and (is_https(val) or bool(MAILTO_RE.match(val.strip())))


def load_unit_ids():
    if not os.path.exists(UNITS_PATH):
        return None
    with open(UNITS_PATH, encoding="utf-8") as fh:
        doc = json.load(fh)
    return {u["id"] for u in doc.get("units", []) if isinstance(u, dict) and isinstance(u.get("id"), str)}


def check_guides_doc(doc, valid_units=None):
    p = []
    if not isinstance(doc, dict):
        return ["data/guides/listings.json: top-level must be a JSON object"]
    if doc.get("schema") != "salishtides.guides.v1":
        p.append(f"data/guides/listings.json: schema must be 'salishtides.guides.v1' (got {doc.get('schema')!r})")
    if not DATE_RE.match(str(doc.get("as_of") or "")):
        p.append("data/guides/listings.json: as_of must be YYYY-MM-DD")
    if "Sponsored" not in str(doc.get("ftc_disclosure") or ""):
        p.append("data/guides/listings.json: ftc_disclosure must mention 'Sponsored'")
    for url_field in ("wdfw_license_lookup_url", "submission_url"):
        if not is_https(doc.get(url_field)):
            p.append(f"data/guides/listings.json: {url_field} must be https://")
    if "homeport.uscg.mil" in json.dumps(doc).lower():
        p.append("data/guides/listings.json: retired homeport.uscg.mil URL is not allowed")
    if doc.get("wdfw_license_lookup_url") != WDFW_LOOKUP:
        p.append("data/guides/listings.json: use the public WDFW lookup without identifiers")
    if set(doc) - set(PUBLIC_META) - {"listings"} or CREDENTIAL.search(json.dumps(doc)):
        p.append("data/guides/listings.json: remove private fields and credential references")
    listings = doc.get("listings")
    if not isinstance(listings, list):
        return p + ["data/guides/listings.json: listings must be a list"]

    seen = set()
    for i, item in enumerate(listings):
        label = f"listings[{i}]"
        if not isinstance(item, dict):
            p.append(f"{label}: must be an object")
            continue
        lid = item.get("id")
        if not isinstance(lid, str) or not SLUG_RE.match(lid):
            p.append(f"{label}: invalid slug id {lid!r}")
        elif lid in seen:
            p.append(f"{lid}: duplicate listing id")
        else:
            seen.add(lid)
            label = lid

        for field in ("business_name", "port"):
            if not isinstance(item.get(field), str) or not item[field].strip():
                p.append(f"{label}: {field} must be a non-empty string")
        if item.get("service_type") not in SERVICE_TYPES:
            p.append(f"{label}: service_type must be one of {sorted(SERVICE_TYPES)}")
        for arr_field in ("home_waters", "species"):
            vals = item.get(arr_field)
            if not isinstance(vals, list) or not vals or not all(isinstance(x, str) and x.strip() for x in vals):
                p.append(f"{label}: {arr_field} must be a non-empty list of strings")
        if not is_contact_url(item.get("contact_url")):
            p.append(f"{label}: contact_url must be https:// or mailto:")
        if not isinstance(item.get("sponsored"), bool):
            p.append(f"{label}: sponsored must be boolean true/false")
        if "units" in item and item["units"] is not None:
            if not isinstance(item["units"], list) or not item["units"] or not all(isinstance(u, str) and u for u in item["units"]):
                p.append(f"{label}: units must be a list of unit id strings")
            elif valid_units is not None:
                for u in item["units"]:
                    if u not in valid_units:
                        p.append(f"{label}: unit {u!r} not found in data/units/units.json")

        if set(item) - set(PUBLIC_FIELDS) - {"verification"}:
            p.append(f"{label}: remove non-public listing fields")
        if item.get("summary") is not None and not isinstance(item["summary"], str):
            p.append(f"{label}: summary must be text")
        if item.get("water_type") not in ("freshwater", "marine", "both"):
            p.append(f"{label}: water_type must be freshwater, marine or both")
        ver = item.get("verification")
        if not isinstance(ver, dict):
            p.append(f"{label}: missing verification object")
            continue
        if set(ver) - set(CHECK_FIELDS) - {"checked_by"}:
            p.append(f"{label}: remove raw credentials and unknown verification fields")
        status = ver.get("status")
        if status not in VER_STATUSES:
            p.append(f"{label}: verification.status must be one of {sorted(VER_STATUSES)}")
        if status == "verified":
            if ver.get("wdfw_verified") is not True:
                p.append(f"{label}: requires human WDFW verification")
            if not isinstance(ver.get("uscg_verified"), bool) or (not is_inland_guide(item) and ver["uscg_verified"] is not True):
                p.append(f"{label}: marine trips and charters require both WDFW and USCG verification")
            if ver.get("license_lookup_url") != WDFW_LOOKUP:
                p.append(f"{label}: use the public WDFW license lookup")
            stamp = ver.get("checked_on")
            try:
                if not isinstance(stamp, str) or not DATE_RE.fullmatch(stamp) or date.fromisoformat(stamp) > datetime.now(timezone.utc).date():
                    raise ValueError
            except ValueError:
                p.append(f"{label}: verification.checked_on must be a valid nonfuture date")
            if not isinstance(ver.get("checked_by"), str) or not ver["checked_by"].strip():
                p.append(f"{label}: verification.checked_by must be a non-empty string")
    return p


def check_sponsors_doc(doc):
    p = []
    if not isinstance(doc, dict):
        return ["data/sponsors/sponsors.json: top-level must be a JSON object"]
    if doc.get("schema") != "salishtides.sponsors.v1":
        p.append(f"data/sponsors/sponsors.json: schema must be 'salishtides.sponsors.v1' (got {doc.get('schema')!r})")
    if not DATE_RE.match(str(doc.get("as_of") or "")):
        p.append("data/sponsors/sponsors.json: as_of must be YYYY-MM-DD")
    if "Sponsored" not in str(doc.get("ftc_disclosure") or ""):
        p.append("data/sponsors/sponsors.json: ftc_disclosure must mention 'Sponsored'")
    email = doc.get("contact_email")
    if not isinstance(email, str):
        p.append("data/sponsors/sponsors.json: contact_email must be a string (empty until real address is set)")
    elif email.strip():
        s = email.strip()
        if "@" not in s or " " in s or s.lower().endswith(".example"):
            p.append("data/sponsors/sponsors.json: contact_email must be empty or a real non-.example email address")
    sponsors = doc.get("sponsors")
    if not isinstance(sponsors, list):
        return p + ["data/sponsors/sponsors.json: sponsors must be a list"]
    for i, s in enumerate(sponsors):
        label = f"sponsors[{i}]"
        if not isinstance(s, dict):
            p.append(f"{label}: must be an object")
            continue
        if not isinstance(s.get("name"), str) or not s["name"].strip():
            p.append(f"{label}: name must be a non-empty string")
        if not is_https(s.get("url")):
            p.append(f"{label}: url must be https://")
    return p


def check_support_doc(doc):
    p = []
    if not isinstance(doc, dict):
        return ["site/data/support.json: top-level must be a JSON object"]
    raw = doc.get("paypal_url")
    if not isinstance(raw, str):
        return ["site/data/support.json: paypal_url must be a string (empty when disabled)"]
    s = raw.strip()
    if not s:
        return p
    parsed = urllib.parse.urlparse(s)
    if parsed.scheme != "https" or (parsed.hostname or "").lower() not in {"www.paypal.com", "paypal.me"}:
        p.append("site/data/support.json: paypal_url must start with https://www.paypal.com/ or https://paypal.me/")
    elif parsed.username or parsed.password or not parsed.path or parsed.path == "/":
        p.append("site/data/support.json: paypal_url must include a valid path with no embedded credentials")
    return p


def validate_only():
    problems = []
    if not os.path.exists(ISSUE_FORM):
        problems.append("missing .github/ISSUE_TEMPLATE/guide-listing.yml")
    else:
        with open(ISSUE_FORM, encoding="utf-8") as fh:
            form_txt = fh.read()
        for need in ("business_name", "public_website", "wdfw_license_lookup", "Do not post private information", "Sponsored"):
            if need not in form_txt:
                problems.append(f".github/ISSUE_TEMPLATE/guide-listing.yml: missing required field/disclosure '{need}'")
        # The form is a public GitHub issue (AO-035 §2): it must not ask for phone, home address, email or license/credential numbers.
        for pii in ("id: phone", "id: address", "id: email", "wdfw_guide_license", "uscg_captain_license", "contact_url"):
            if pii in form_txt:
                problems.append(f".github/ISSUE_TEMPLATE/guide-listing.yml: public form must not ask for '{pii}'")
        if "homeport.uscg.mil" in form_txt.lower():
            problems.append(".github/ISSUE_TEMPLATE/guide-listing.yml: retired homeport.uscg.mil URL is not allowed")

    valid_units = load_unit_ids()
    with open(GUIDES_SRC, encoding="utf-8") as fh:
        guides_doc = json.load(fh)
    with open(SPONSORS_SRC, encoding="utf-8") as fh:
        sponsors_doc = json.load(fh)

    problems += check_guides_doc(guides_doc, valid_units)
    problems += check_sponsors_doc(sponsors_doc)

    if not os.path.exists(SUPPORT_PATH):
        problems.append("missing site/data/support.json")
    else:
        with open(SUPPORT_PATH, encoding="utf-8") as fh:
            support_doc = json.load(fh)
        problems += check_support_doc(support_doc)

    if problems:
        print("check_guides: FAIL")
        for x in problems:
            print("  -", x)
        return 1, guides_doc, sponsors_doc

    verified_count = sum(
        1 for x in guides_doc["listings"]
        if isinstance(x.get("verification"), dict) and x["verification"].get("status") == "verified"
    )
    print(
        f"check_guides: PASS ({verified_count}/{len(guides_doc['listings'])} verified guides, "
        f"{len(sponsors_doc['sponsors'])} sponsors)"
    )
    return 0, guides_doc, sponsors_doc


def publish_json(path, doc):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path + ".tmp", "w", encoding="utf-8", newline="\n") as fh:
        json.dump(doc, fh, indent=1, ensure_ascii=False)
        fh.write("\n")
    os.replace(path + ".tmp", path)


def main():
    rc, guides_doc, sponsors_doc = validate_only()
    if rc != 0:
        return rc
    if "--no-copy" not in sys.argv:
        # Fail-closed publish: only verified listings ever reach site/data/guides.json
        publish_json(GUIDES_OUT, public_directory(guides_doc))
        publish_json(SPONSORS_OUT, sponsors_doc)
    return 0


if __name__ == "__main__":
    sys.exit(main())
