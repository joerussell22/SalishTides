#!/usr/bin/env python3
"""Legal shore-access colour classification and 120-day freshness check.

Colour rule (SalishTides R3-C, Joe's rule: only legal places):
  - green:  listed public access or allowed public land with a public way in
  - amber:  state-owned aquatic bed with no known way in, or boat-only access
  - red:    private tidelands, shorelands, or uplands
  - purple: tribal land or tribal-owned aquatic parcels
  - None:   no data, excluded public manager (DoD, Corrections, etc.), or closed/inactive
"""
import datetime as dt

ALLOWED_PUBLIC_MANAGERS = frozenset({
    "Army Corps of Engineers",
    "City or Municipality",
    "County",
    "National Park Service",
    "US Bureau of Land Management",
    "US Bureau of Reclamation",
    "US Fish and Wildlife Service",
    "US Forest Service",
    "WA Dept of Fish and Wildlife",
    "WA State Parks and Recreation Commission",
})

EXCLUDED_PUBLIC_MANAGERS = frozenset({
    "US Dept of Defense",
    "WA Dept of Corrections",
    "WA Dept of Social and Health Services",
    "US Department of Energy",
    "State University",
    "Other",
    "Unknown",
})

LISTED_ACCESS_KINDS = frozenset({
    "wdfw_access",
    "wdfw_easement",
    "wdfw_shore_fishing",
    "wdfw_pier",
    "state_park",
    "seattle_street_end",
})

_BOAT_ONLY_HINTS = ("no overland public route", "boat access only", "boat-only")
_TRIBAL_HINTS = ("tribe", "tribal", "indian", "reservation", "confederated")


def _is_tribal_owner(owner):
    text = (owner or "").strip().lower()
    return any(h in text for h in _TRIBAL_HINTS)


def _is_boat_only(rec):
    if rec.get("boat_only"):
        return True
    notes = (rec.get("notes") or rec.get("Notes") or "").lower()
    return any(h in notes for h in _BOAT_ONLY_HINTS)


def classify_shore_access(record):
    """Return 'green', 'amber', 'red', 'purple', or None for a shore-access record."""
    if not isinstance(record, dict) or not record:
        return None
    kind = (record.get("kind") or "").strip().lower()
    owner = (record.get("owner") or record.get("OWNER_AGENT_NM") or "").strip()

    if kind == "tribal" or owner.lower() == "tribal" or _is_tribal_owner(owner):
        return "purple"
    if _is_boat_only(record):
        return "amber"
    if kind in LISTED_ACCESS_KINDS:
        if kind == "seattle_street_end" and record.get("CURRENT_STATUS") not in (None, "INSVC"):
            return None
        if kind == "state_park" and (record.get("PublicRoadAccess") or "").strip().lower() == "no":
            return "amber"
        return "green"
    if kind == "public_land":
        mgr = (record.get("manager") or record.get("MANAGER") or "").strip()
        if mgr not in ALLOWED_PUBLIC_MANAGERS:
            return None
        return "green" if record.get("has_public_way_in") else None
    if kind == "dnr_aquatic" or owner:
        up = owner.upper()
        if "PRIVATE" in up:
            return "red"
        if up in ("STATE OF WASHINGTON", "STATE_BED"):
            return "green" if record.get("has_public_way_in") else "amber"
    return None


def freshness_label(colour, fetched_at, as_of=None, max_age_days=120):
    """Green records older than max_age_days degrade to 'not rechecked'."""
    if colour != "green" or not fetched_at:
        return colour
    fetched = dt.date.fromisoformat(str(fetched_at)[:10])
    ref = dt.date.fromisoformat(str(as_of)[:10]) if as_of else dt.date.today()
    return "not rechecked" if (ref - fetched).days > max_age_days else "green"
