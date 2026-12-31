#!/usr/bin/env python3
"""Safe local CLI importer for SalishTides Dock angler trip reports.

Dry-run by default: validates a candidate JSON report, rejects GPS coordinates,
emails, phone numbers, disallowed fields, and minor-name/private-info markers,
prints a human-readable preview, and writes to site/data/dock_reports.json ONLY
when --approve is explicitly passed.

Stdlib only (Python 3.12+). Zero network calls.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import re
import sys
import tempfile
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_TARGET = REPO_ROOT / "site" / "data" / "dock_reports.json"

ALLOWED_REGIONS = ("Puget Sound", "Coast & Strait", "Rivers", "Lakes")
REQUIRED_FIELDS = ("region", "water", "date", "conditions", "notes", "source", "privacy_attested")
FORBIDDEN_KEYS = {
    "lat", "lon", "lng", "latitude", "longitude", "coord", "coords", "coordinates",
    "gps", "waypoint", "email", "phone", "tel", "mobile", "address", "home_address",
    "street", "private_note", "private_notes", "minor_name", "license_number",
}
SLUG_RE = re.compile(r"^[a-z0-9][a-z0-9-]{2,72}$")
ISO_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")

# Privacy & location scrubbing patterns.
EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}\b")
# US / North American & international phone patterns; avoids matching ISO dates (YYYY-MM-DD) or short IDs.
PHONE_RE = re.compile(
    r"(?<!\d)(?:\+?1[\s.\-]?)?(?:\(\s*[2-9]\d{2}\s*\)|[2-9]\d{2})[\s.\-]\d{3}[\s.\-]\d{4}(?!\d)"
    r"|(?<!\d)\+\d{1,3}[\s.\-]?\d{2,4}[\s.\-]?\d{3,4}[\s.\-]?\d{3,4}(?!\d)"
)
# GPS: Decimal degrees (DD) pair, e.g. 47.905, -122.52 or 47.9051°N 122.5210°W
GPS_DD_PAIR_RE = re.compile(
    r"(?<!\d)[+-]?(?:[1-8]?\d|90)\.\d{3,}\s*°?\s*[NSns]?\s*[,;/\s]\s*[+-]?(?:1[0-7]\d|0?\d{1,2})\.\d{3,}\s*°?\s*[EWew]?(?!\d)"
)
GPS_DD_LABELED_RE = re.compile(
    r"\b(?:[1-8]?\d|90)\.\d{2,}\s*°?\s*[NSns]\b|\b(?:1[0-7]\d|0?\d{1,2})\.\d{2,}\s*°?\s*[EWew]\b"
)
# GPS: Degrees decimal minutes (DDM), e.g. 47° 54.300' N or 122 31.2W
GPS_DDM_RE = re.compile(
    r"\b(?:[1-8]?\d|1[0-7]\d)\s*(?:°|deg\.?|\s)\s*[0-5]?\d\.\d+\s*['’′]?\s*[NSEWnsew]?\b"
)
# GPS: Degrees minutes seconds (DMS), e.g. 47°54'18"N or 122° 31' 12.4" W
GPS_DMS_RE = re.compile(
    r"\b(?:[1-8]?\d|1[0-7]\d)\s*(?:°|deg\.?)\s*[0-5]?\d\s*['’′]\s*[0-5]?\d(?:\.\d+)?\s*(?:\"|”|″|''|sec\.?)?\s*[NSEWnsew]?\b"
)
# Minor-name / child-identifying markers (permits generic phrases like "kids' derby" or "youth division").
MINOR_NAME_PATTERNS = (
    re.compile(r"\b(?:[Mm]y|[Oo]ur)\s+(?:son|daughter|kid|child|grandson|granddaughter|nephew|niece|toddler|baby)\s+[A-Z][a-z]{1,24}\b"),
    re.compile(r"\b(?:son|daughter|grandson|granddaughter|nephew|niece)\s*[,:-]?\s*(?:named|called)\s+[A-Z][a-z]{1,24}\b"),
    re.compile(r"\b(?:minor|child|kid)\s*(?:name|named)\s*[:=\-]?\s*[A-Za-z]{2,24}\b", re.I),
    re.compile(r"\b(?:[4-9]|1[0-7])\s*[- ]?year[- ]?old\s+[A-Z][a-z]{1,24}\b"),
    re.compile(r"\bminor\s*:\s*\S+", re.I),
)
PRIVATE_MARKER_PATTERNS = (
    re.compile(r"\b(?:home|street|mailing)\s+address\b", re.I),
    re.compile(r"\b(?:license|licence|dl|driver'?s?\s*license|ssn)\s*(?:#|no\.?|number)\s*[:=]?\s*[A-Za-z0-9\-]{3,}\b", re.I),
    re.compile(r"\bprivate\s+note[s]?\s*:", re.I),
)


def make_slug(water: str, date_str: str) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", water.lower()).strip("-")[:48]
    return f"{date_str}-{base}" if base else f"{date_str}-report"


def iter_strings(obj: Any, path: str = "$"):
    if isinstance(obj, str):
        yield path, obj
    elif isinstance(obj, list):
        for i, item in enumerate(obj):
            yield from iter_strings(item, f"{path}[{i}]")
    elif isinstance(obj, dict):
        for k, v in obj.items():
            yield from iter_strings(v, f"{path}.{k}")


def check_forbidden_keys(obj: Any, path: str = "$") -> list[str]:
    issues: list[str] = []
    if isinstance(obj, dict):
        for k, v in obj.items():
            lk = str(k).strip().lower()
            if lk in FORBIDDEN_KEYS:
                issues.append(f"Forbidden private/location field '{path}.{k}'")
            issues.extend(check_forbidden_keys(v, f"{path}.{k}"))
    elif isinstance(obj, list):
        for i, item in enumerate(obj):
            issues.extend(check_forbidden_keys(item, f"{path}[{i}]"))
    return issues


def scan_privacy(text: str, field: str) -> list[str]:
    issues: list[str] = []
    if GPS_DMS_RE.search(text):
        issues.append(f"{field}: contains DMS GPS coordinates (blocked)")
    if GPS_DDM_RE.search(text):
        issues.append(f"{field}: contains DDM GPS coordinates (blocked)")
    if GPS_DD_PAIR_RE.search(text) or GPS_DD_LABELED_RE.search(text):
        issues.append(f"{field}: contains decimal-degree GPS coordinates (blocked)")
    if EMAIL_RE.search(text):
        issues.append(f"{field}: contains an email address (blocked)")
    if PHONE_RE.search(text):
        issues.append(f"{field}: contains a phone number (blocked)")
    for pat in MINOR_NAME_PATTERNS:
        if pat.search(text):
            issues.append(f"{field}: contains a possible minor-name marker (blocked)")
            break
    for pat in PRIVATE_MARKER_PATTERNS:
        if pat.search(text):
            issues.append(f"{field}: contains a private-information marker (blocked)")
            break
    return issues


def validate_candidate(raw: Any) -> tuple[dict[str, Any] | None, list[str]]:
    issues: list[str] = []
    if not isinstance(raw, dict):
        return None, ["Candidate report must be a JSON object."]

    issues.extend(check_forbidden_keys(raw))

    for field in REQUIRED_FIELDS:
        if field not in raw or raw[field] is None:
            issues.append(f"Missing required field '{field}'.")

    region = str(raw.get("region") or "").strip()
    if region and region not in ALLOWED_REGIONS:
        issues.append(f"Invalid region {region!r}; expected one of: {', '.join(ALLOWED_REGIONS)}.")

    water = str(raw.get("water") or "").strip()
    if "water" in raw and (not water or len(water) > 80):
        issues.append("Field 'water' must be a non-empty general water name (<= 80 chars).")

    date_str = str(raw.get("date") or "").strip()
    if "date" in raw:
        if not ISO_DATE_RE.match(date_str):
            issues.append("Field 'date' must be ISO format YYYY-MM-DD.")
        else:
            try:
                dt.date.fromisoformat(date_str)
            except ValueError:
                issues.append(f"Field 'date' is not a valid calendar date: {date_str!r}.")

    conditions = str(raw.get("conditions") or "").strip()
    if "conditions" in raw and (not conditions or len(conditions) > 200):
        issues.append("Field 'conditions' must be non-empty (<= 200 chars).")

    notes = str(raw.get("notes") or "").strip()
    if "notes" in raw and (not notes or len(notes) > 800):
        issues.append("Field 'notes' must be non-empty (<= 800 chars).")

    source = str(raw.get("source") or "").strip()
    if "source" in raw and (not source or len(source) > 160):
        issues.append("Field 'source' must be non-empty (<= 160 chars).")

    if raw.get("privacy_attested") is not True:
        issues.append("Field 'privacy_attested' must be boolean true.")

    source_url = raw.get("source_url")
    if source_url is not None:
        su = str(source_url).strip()
        if su and not su.startswith("https://"):
            issues.append("Optional 'source_url' must use https://.")
    else:
        su = ""

    species_raw = raw.get("species", [])
    if isinstance(species_raw, str):
        species = [s.strip() for s in species_raw.split(",") if s.strip()]
    elif isinstance(species_raw, list):
        species = [str(s).strip() for s in species_raw if str(s).strip()]
    else:
        issues.append("Optional 'species' must be a list or comma-separated string.")
        species = []

    method = str(raw.get("method") or "").strip()
    tide_phase = str(raw.get("tide_phase") or "").strip()

    report_id = str(raw.get("id") or "").strip()
    if not report_id and water and ISO_DATE_RE.match(date_str):
        report_id = make_slug(water, date_str)
    if report_id and not SLUG_RE.match(report_id):
        issues.append(f"Invalid report id {report_id!r}; expected lowercase slug (a-z, 0-9, hyphen).")

    # Scan every string value in the payload for privacy/location leaks.
    for path, text in iter_strings(raw):
        issues.extend(scan_privacy(text, path))

    if issues:
        return None, issues

    cleaned: dict[str, Any] = {
        "id": report_id,
        "region": region,
        "water": water,
        "date": date_str,
        "conditions": conditions,
        "notes": notes,
        "source": source,
        "privacy_attested": True,
    }
    if tide_phase:
        cleaned["tide_phase"] = tide_phase
    if method:
        cleaned["method"] = method
    if species:
        cleaned["species"] = species
    if su:
        cleaned["source_url"] = su
    return cleaned, []


def format_preview(report: dict[str, Any]) -> str:
    lines = [
        "=== SalishTides Dock Report Preview ===",
        f"ID:         {report['id']}",
        f"Region:     {report['region']}",
        f"Water:      {report['water']}",
        f"Date:       {report['date']}",
        f"Conditions: {report['conditions']}",
    ]
    if report.get("tide_phase"):
        lines.append(f"Tide phase: {report['tide_phase']}")
    if report.get("method"):
        lines.append(f"Method:     {report['method']}")
    if report.get("species"):
        lines.append(f"Species:    {', '.join(report['species'])}")
    lines.append(f"Notes:      {report['notes']}")
    lines.append(f"Source:     {report['source']}")
    if report.get("source_url"):
        lines.append(f"Source URL: {report['source_url']}")
    lines.append("Privacy:    PASSED (no GPS/email/phone/minor/private markers found; attested=true)")
    return "\n".join(lines)


def write_atomic_json(path: Path, data: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(prefix=".dock_reports_", suffix=".tmp", dir=str(path.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as fh:
            json.dump(data, fh, indent=2, ensure_ascii=False)
            fh.write("\n")
        os.replace(tmp_name, path)
    except Exception:
        try:
            os.unlink(tmp_name)
        except OSError:
            pass
        raise


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="import_dock_report.py",
        description=(
            "Validate and preview a candidate SalishTides Dock trip report JSON. "
            "Dry-run by default; writes to site/data/dock_reports.json ONLY with --approve."
        ),
    )
    parser.add_argument("candidate", help="Path to candidate trip report JSON file.")
    parser.add_argument(
        "--target",
        default=str(DEFAULT_TARGET),
        help="Target dock_reports.json path (default: site/data/dock_reports.json).",
    )
    parser.add_argument(
        "--approve",
        action="store_true",
        help="Explicit human approval gate required to write the validated report to --target.",
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)

    cand_path = Path(args.candidate)
    if not cand_path.is_file():
        print(f"ERROR: Candidate file not found: {cand_path}", file=sys.stderr)
        return 1

    try:
        raw = json.loads(cand_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        print(f"ERROR: Failed to parse candidate JSON: {exc}", file=sys.stderr)
        return 1

    report, issues = validate_candidate(raw)
    if issues or report is None:
        print("REJECTED: Candidate report failed validation/privacy checks:", file=sys.stderr)
        for issue in issues:
            print(f"  - {issue}", file=sys.stderr)
        return 1

    print(format_preview(report))
    target_path = Path(args.target)

    if not args.approve:
        print(
            f"\nDRY RUN: No file modified. Re-run with --approve after human review to publish to {target_path}."
        )
        return 0

    if target_path.is_file():
        try:
            store = json.loads(target_path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as exc:
            print(f"ERROR: Failed to read target store {target_path}: {exc}", file=sys.stderr)
            return 1
    else:
        store = {
            "schema_version": 1,
            "generated_utc": None,
            "moderation": "Human-reviewed local approval via scripts/import_dock_report.py --approve",
            "note": "No verified angler reports have been published yet. General-water reports appear here only after privacy screening and explicit local approval.",
            "regions": list(ALLOWED_REGIONS),
            "reports": [],
        }

    existing = store.get("reports")
    if not isinstance(existing, list):
        print(f"ERROR: Target store 'reports' is not a list: {target_path}", file=sys.stderr)
        return 1

    if any(isinstance(r, dict) and r.get("id") == report["id"] for r in existing):
        print(f"REJECTED: Report id {report['id']!r} already exists in {target_path}.", file=sys.stderr)
        return 1

    now_iso = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    approved_record = dict(report)
    approved_record["approved_utc"] = now_iso
    existing.append(approved_record)
    existing.sort(key=lambda r: (str(r.get("date", "")), str(r.get("id", ""))), reverse=True)
    store["generated_utc"] = now_iso
    store["reports"] = existing

    write_atomic_json(target_path, store)
    print(f"\nAPPROVED & WRITTEN: {report['id']} -> {target_path} (total reports: {len(existing)})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
