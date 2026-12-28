#!/usr/bin/env python3
"""Validate data/guides/listings.json and data/sponsors/sponsors.json, and
publish verified entries to site/data/guides.json and site/data/sponsors.json.

Fail-closed rules:
  - Unverified guide/charter listings (verification.status != 'verified' or
    missing WDFW/USCG license + https lookup + checked_on date) are NEVER
    published to site/data/guides.json.
  - Optional listing units[] are verified against data/units/units.json.
  - Sponsors require https:// url and FTC disclosure mentioning 'Sponsored'.
  - Money and trust links (PayPal, license lookups, affiliate links) may point only
    at the hosts in TRUST_HOSTS below. A data change cannot add a host: that is a
    code change in this file, which a reviewer sees.
  - site/data/guides.json and site/data/sponsors.json (what the site reads) must be
    exactly what publishing the checked sources gives, so the copy cannot differ
    from what was checked.

Usage: python3 scripts/check_guides.py [--no-copy]
"""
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
AFFILIATES_PATH = os.path.join(ROOT, "site", "data", "affiliates.json")
UNITS_PATH = os.path.join(ROOT, "data", "units", "units.json")
ISSUE_FORM = os.path.join(ROOT, ".github", "ISSUE_TEMPLATE", "guide-listing.yml")

SLUG_RE = re.compile(r"^[a-z0-9][a-z0-9-]*$")
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
MAILTO_RE = re.compile(r"^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$", re.I)
SERVICE_TYPES = {"guide", "charter", "both"}
VER_STATUSES = {"verified", "pending", "suspended"}

# Money and trust links, by role: the only hosts each may point at. Exact host names; an entry starting with "." also
# allows its subdomains (only for domains a government agency owns). Adding a host is a code change here, on purpose.
TRUST_HOSTS = {
    "paypal": {"www.paypal.com", "paypal.me"},
    # "License lookup" on a verified guide card is the proof behind the Verified badge: it must be the agency itself.
    "license_lookup": {"wdfw.wa.gov", ".uscg.mil"},
}
RETIRED_HOSTS = {"homeport.uscg.mil"}  # USCG Homeport, shut down April 2025
# Affiliate programs: program id -> the hosts its link_template may use. Empty until Joe is approved for a program;
# then the program's real link host goes here in the same PR that fills link_template.
AFFILIATE_LINK_HOSTS = {}


def is_https(val):
    return isinstance(val, str) and val.startswith("https://") and len(val) > len("https://")


def trusted_url_problem(val, hosts, what):
    """None if val is an https URL on one of hosts (no credentials, a real path or query), else the problem."""
    if not isinstance(val, str) or not val.strip():
        return f"{what} must be a non-empty https:// URL"
    s = val.strip()
    if s != val or any(c.isspace() for c in s):
        return f"{what} must not contain spaces"
    u = urllib.parse.urlsplit(s)
    host = (u.hostname or "").lower()
    if u.scheme != "https" or not host:
        return f"{what} must be https://"
    if u.username or u.password or u.port not in (None, 443):
        return f"{what} must not carry credentials or a port"
    if host in RETIRED_HOSTS:
        return f"{what}: {host} is retired"
    if not any(host == h or (h.startswith(".") and host.endswith(h)) for h in hosts):
        return f"{what}: host {host!r} is not one of {sorted(hosts)}"
    return None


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
    bad = trusted_url_problem(doc.get("wdfw_license_lookup_url"), TRUST_HOSTS["license_lookup"], "data/guides/listings.json: wdfw_license_lookup_url")
    if bad:
        p.append(bad)
    if "homeport.uscg.mil" in json.dumps(doc).lower():
        p.append("data/guides/listings.json: retired homeport.uscg.mil URL is not allowed")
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
            if not isinstance(item["units"], list) or not all(isinstance(u, str) and u for u in item["units"]):
                p.append(f"{label}: units must be a list of unit id strings")
            elif valid_units is not None:
                for u in item["units"]:
                    if u not in valid_units:
                        p.append(f"{label}: unit {u!r} not found in data/units/units.json")

        ver = item.get("verification")
        if not isinstance(ver, dict):
            p.append(f"{label}: missing verification object")
            continue
        status = ver.get("status")
        if status not in VER_STATUSES:
            p.append(f"{label}: verification.status must be one of {sorted(VER_STATUSES)}")
        if status == "verified":
            wdfw = ver.get("wdfw_guide_license")
            uscg = ver.get("uscg_captain_license")
            has_wdfw = isinstance(wdfw, str) and bool(wdfw.strip())
            has_uscg = isinstance(uscg, str) and bool(uscg.strip())
            if not (has_wdfw or has_uscg):
                p.append(f"{label}: verified listing needs wdfw_guide_license and/or uscg_captain_license")
            bad = trusted_url_problem(ver.get("license_lookup_url"), TRUST_HOSTS["license_lookup"], f"{label}: verification.license_lookup_url")
            if bad:
                p.append(bad)
            if not DATE_RE.match(str(ver.get("checked_on") or "")):
                p.append(f"{label}: verification.checked_on must be YYYY-MM-DD")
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
    bad = trusted_url_problem(raw, TRUST_HOSTS["paypal"], "site/data/support.json: paypal_url")
    if bad:
        p.append(bad + " (https://www.paypal.com/... or https://paypal.me/...)")
    elif urllib.parse.urlsplit(s).path in ("", "/"):
        p.append("site/data/support.json: paypal_url must include a valid path with no embedded credentials")
    return p


def check_affiliates_doc(doc):
    """site/data/affiliates.json: a link_template draws a paid link on every rig and spot card, so it may only use
    the host pinned for its program in AFFILIATE_LINK_HOSTS, and must carry {url} exactly once."""
    rel = "site/data/affiliates.json"
    if not isinstance(doc, dict) or not isinstance(doc.get("programs"), dict):
        return [f"{rel}: must be an object with a programs object"]
    p = []
    if not isinstance(doc.get("disclosure"), str) or not doc["disclosure"].strip():
        p.append(f"{rel}: disclosure must be a non-empty string")
    for pid, prog in doc["programs"].items():
        if not isinstance(prog, dict):
            p.append(f"{rel}: programs.{pid} must be an object")
            continue
        tpl = prog.get("link_template", "")
        if not isinstance(tpl, str):
            p.append(f"{rel}: programs.{pid}.link_template must be a string (empty until approved)")
            continue
        if tpl:
            if tpl.count("{url}") != 1:
                p.append(f"{rel}: programs.{pid}.link_template must contain {{url}} exactly once")
            hosts = AFFILIATE_LINK_HOSTS.get(pid, set())
            bad = trusted_url_problem(tpl.replace("{url}", "x"), hosts, f"{rel}: programs.{pid}.link_template") if hosts else \
                f"{rel}: programs.{pid}.link_template is set but no link host is pinned for {pid!r} in AFFILIATE_LINK_HOSTS (scripts/check_guides.py)"
            if bad:
                p.append(bad)
        tgt = prog.get("target")
        if tgt is not None and not is_https(tgt):
            p.append(f"{rel}: programs.{pid}.target must be https://")
    return p


def published(guides_doc, sponsors_doc):
    """What the site must serve: only verified listings, and the sponsors document as checked."""
    pub_guides = dict(guides_doc)
    pub_guides["listings"] = [
        x for x in guides_doc["listings"]
        if isinstance(x.get("verification"), dict) and x["verification"].get("status") == "verified"
    ]
    return pub_guides, sponsors_doc


def check_published_copies(guides_doc, sponsors_doc):
    """The site reads site/data/*.json, not the sources this file checks: the copies must match the checked sources."""
    p = []
    want_g, want_s = published(guides_doc, sponsors_doc)
    for path, want in ((GUIDES_OUT, want_g), (SPONSORS_OUT, want_s)):
        rel = os.path.relpath(path, ROOT)
        try:
            with open(path, encoding="utf-8") as fh:
                have = json.load(fh)
        except (OSError, ValueError) as exc:
            p.append(f"{rel}: unreadable ({type(exc).__name__})")
            continue
        if have != want:
            p.append(f"{rel}: differs from the checked source; edit data/guides or data/sponsors and run python3 scripts/check_guides.py")
    return p


def validate_only(check_copies=True):
    """check_copies=False only for main(), which is about to rewrite the copies from the checked sources."""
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

    if not os.path.exists(AFFILIATES_PATH):
        problems.append("missing site/data/affiliates.json")
    else:
        with open(AFFILIATES_PATH, encoding="utf-8") as fh:
            problems += check_affiliates_doc(json.load(fh))

    if check_copies and not problems:
        problems += check_published_copies(guides_doc, sponsors_doc)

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
    rc, guides_doc, sponsors_doc = validate_only(check_copies="--no-copy" in sys.argv)
    if rc != 0:
        return rc
    if "--no-copy" not in sys.argv:
        # Fail-closed publish: only verified listings ever reach site/data/guides.json
        pub_guides, pub_sponsors = published(guides_doc, sponsors_doc)
        publish_json(GUIDES_OUT, pub_guides)
        publish_json(SPONSORS_OUT, pub_sponsors)
    return 0


if __name__ == "__main__":
    sys.exit(main())
