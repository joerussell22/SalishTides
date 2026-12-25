#!/usr/bin/env python3
"""Unit tests for SalishTides R3-C shore-access colour rules, fail-closed collector, and snapshots."""
import json
import os
import re
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fetch_shore_access as fsa
import shore_rules as sr

DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


class TestColourRule(unittest.TestCase):
    def test_green_listed_access_and_public_land_with_way_in(self):
        for rec in (
            {"kind": "wdfw_access", "WaterAccessSiteName": "Faber Ferry"},
            {"kind": "wdfw_easement", "Notes": "25-ft strip on north bank"},
            {"kind": "wdfw_shore_fishing", "LakeName": "Banks Lake"},
            {"kind": "wdfw_pier", "PierName": "Edmonds Pier"},
            {"kind": "state_park", "ParkName": "Deception Pass", "PublicRoadAccess": "Yes"},
            {"kind": "seattle_street_end", "UNITID": "SSE-144", "CURRENT_STATUS": "INSVC"},
            {"kind": "public_land", "MANAGER": "US Forest Service", "has_public_way_in": True},
            {"kind": "public_land", "MANAGER": "US Bureau of Land Management", "has_public_way_in": True},
            {"kind": "dnr_aquatic", "OWNER_AGENT_NM": "STATE OF WASHINGTON", "has_public_way_in": True},
        ):
            self.assertEqual(sr.classify_shore_access(rec), "green", rec)

    def test_amber_state_bed_no_way_in_or_boat_only(self):
        for rec in (
            {"kind": "dnr_aquatic", "OWNER_AGENT_NM": "STATE OF WASHINGTON"},
            {"kind": "dnr_aquatic", "OWNER_AGENT_NM": "STATE OF WASHINGTON", "has_public_way_in": False},
            {"kind": "wdfw_access", "Notes": "No overland public route to this access area"},
            {"kind": "wdfw_access", "boat_only": True},
            {"kind": "state_park", "ParkName": "Sucia Island", "PublicRoadAccess": "No"},
        ):
            self.assertEqual(sr.classify_shore_access(rec), "amber", rec)

    def test_red_private(self):
        self.assertEqual(sr.classify_shore_access({"kind": "dnr_aquatic", "OWNER_AGENT_NM": "PRIVATE UNKNOWN"}), "red")
        self.assertEqual(sr.classify_shore_access({"owner": "private"}), "red")

    def test_purple_tribal(self):
        self.assertEqual(sr.classify_shore_access({"kind": "tribal"}), "purple")
        self.assertEqual(sr.classify_shore_access({"kind": "dnr_aquatic", "OWNER_AGENT_NM": "COLVILLE TRIBE"}), "purple")
        self.assertEqual(sr.classify_shore_access({"kind": "dnr_aquatic", "OWNER_AGENT_NM": "QUINAULT INDIAN NATION"}), "purple")

    def test_none_when_no_data_or_excluded_manager_or_out_of_service(self):
        for rec in (
            {},
            None,
            {"kind": "dnr_aquatic", "OWNER_AGENT_NM": "UNDETERMINED"},
            {"kind": "public_land", "MANAGER": "US Dept of Defense", "has_public_way_in": True},
            {"kind": "public_land", "MANAGER": "WA Dept of Corrections", "has_public_way_in": True},
            {"kind": "public_land", "MANAGER": "State University", "has_public_way_in": True},
            {"kind": "public_land", "MANAGER": "US Forest Service", "has_public_way_in": False},
            {"kind": "seattle_street_end", "UNITID": "SSE-1", "CURRENT_STATUS": "OUTSVC"},
        ):
            self.assertIsNone(sr.classify_shore_access(rec), rec)

    def test_freshness_120_day_rule(self):
        self.assertEqual(sr.freshness_label("green", "2026-09-01", as_of="2026-12-30"), "green")
        self.assertEqual(sr.freshness_label("green", "2026-08-31", as_of="2026-12-30"), "not rechecked")
        self.assertEqual(sr.freshness_label("amber", "2025-01-01", as_of="2026-12-30"), "amber")


class TestFailClosedCollector(unittest.TestCase):
    def _src(self):
        return {
            "id": "mock_sites", "url": "https://example.test/MapServer/0", "where": "1=1",
            "out_fields": "*", "required_fields": ("ID", "Name"), "min_count": 5,
            "page_size": 100, "geom_prec": 5, "max_offset": None, "attribution": "Test",
        }

    def test_keeps_last_good_on_error_drop_or_schema_drift(self):
        src = self._src()
        good = [{"attributes": {"ID": i, "Name": f"S{i}"}} for i in range(10)]
        with tempfile.TemporaryDirectory() as tmp:
            ok, _ = fsa.refresh_source(src, out_dir=tmp, fetcher=lambda u, p: {} if p is None else {"features": good}, today="2026-12-24")
            self.assertTrue(ok)
            snap = os.path.join(tmp, "mock_sites.json")
            with open(snap, encoding="utf-8") as fh:
                before = fh.read()

            # 1. Error keeps previous file
            def err_fetch(u, p):
                raise RuntimeError("boom")
            ok, _ = fsa.refresh_source(src, out_dir=tmp, fetcher=err_fetch, today="2026-12-25")
            self.assertFalse(ok)
            with open(snap, encoding="utf-8") as fh:
                self.assertEqual(fh.read(), before)

            # 2. >20% count drop (10 -> 7) keeps previous file
            ok, _ = fsa.refresh_source(src, out_dir=tmp, fetcher=lambda u, p: {} if p is None else {"features": good[:7]}, today="2026-12-25")
            self.assertFalse(ok)
            with open(snap, encoding="utf-8") as fh:
                self.assertEqual(fh.read(), before)

            # 3. Missing required field keeps previous file
            bad_schema = [{"attributes": {"ID": i}} for i in range(10)]
            ok, _ = fsa.refresh_source(src, out_dir=tmp, fetcher=lambda u, p: {} if p is None else {"features": bad_schema}, today="2026-12-25")
            self.assertFalse(ok)
            with open(snap, encoding="utf-8") as fh:
                self.assertEqual(fh.read(), before)


class TestCommittedSnapshots(unittest.TestCase):
    def test_snapshots_present_valid_and_no_ecology(self):
        files = sorted(os.listdir(fsa.OUT_DIR))
        self.assertFalse(any("ecology" in f.lower() for f in files), "Ecology layer must be omitted")
        for src in fsa.SOURCES:
            path = os.path.join(fsa.OUT_DIR, f"{src['id']}.json")
            self.assertTrue(os.path.exists(path), f"Missing snapshot {path}")
            with open(path, encoding="utf-8") as fh:
                data = json.load(fh)
            self.assertTrue(str(data.get("source_url", "")).startswith("https://"))
            self.assertRegex(str(data.get("fetched_at", "")), DATE_RE)
            self.assertEqual(data["count"], len(data["features"]))
            self.assertGreaterEqual(data["count"], src["min_count"])

        with open(os.path.join(fsa.OUT_DIR, "dnr_major_public_lands.json"), encoding="utf-8") as fh:
            pub = json.load(fh)
        mgrs = {f["attributes"].get("MANAGER") for f in pub["features"]}
        self.assertTrue(mgrs.isdisjoint(sr.EXCLUDED_PUBLIC_MANAGERS), f"Excluded managers found: {mgrs & sr.EXCLUDED_PUBLIC_MANAGERS}")

        with open(os.path.join(fsa.OUT_DIR, "seattle_shoreline_street_ends.json"), encoding="utf-8") as fh:
            sse = json.load(fh)
        self.assertTrue(all(f["attributes"].get("CURRENT_STATUS") == "INSVC" for f in sse["features"]))


if __name__ == "__main__":
    unittest.main()
