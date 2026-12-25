#!/usr/bin/env python3
"""Unit tests for SalishTides R3-C shore-access colour rules, fail-closed collector, and snapshots."""
import glob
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
            {"kind": "seattle_street_end", "UNITID": "SSE-144", "CURRENT_STATUS": "INSVC", "CATEGORY": "SSE-WATER"},
            {"kind": "seattle_street_end", "UNITID": "SSE-129", "CURRENT_STATUS": "INSVC", "CATEGORY": "SSE-KAYAK"},
            {"kind": "seattle_street_end", "UNITID": "SSE-10", "CURRENT_STATUS": "INSVC", "CATEGORY": "SSE-BOAT"},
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

    def test_purple_tribal_whole_word_only(self):
        self.assertEqual(sr.classify_shore_access({"kind": "tribal"}), "purple")
        self.assertEqual(sr.classify_shore_access({"kind": "dnr_aquatic", "OWNER_AGENT_NM": "COLVILLE TRIBE"}), "purple")
        self.assertEqual(sr.classify_shore_access({"kind": "dnr_aquatic", "OWNER_AGENT_NM": "CONFEDERATED TRIBES"}), "purple")
        # Substrings like 'indian' or 'reservation' must NOT trigger purple
        self.assertIsNone(sr.classify_shore_access({"kind": "dnr_aquatic", "OWNER_AGENT_NM": "INDIANOLA BEACH CLUB"}))
        self.assertIsNone(sr.classify_shore_access({"kind": "dnr_aquatic", "OWNER_AGENT_NM": "RESERVATION ROAD HOA"}))

    def test_none_when_no_data_excluded_manager_or_view_only_sse(self):
        for rec in (
            {},
            None,
            {"kind": "dnr_aquatic", "OWNER_AGENT_NM": "UNDETERMINED"},
            {"kind": "public_land", "MANAGER": "US Dept of Defense", "has_public_way_in": True},
            {"kind": "public_land", "MANAGER": "WA Dept of Corrections", "has_public_way_in": True},
            {"kind": "public_land", "MANAGER": "State University", "has_public_way_in": True},
            {"kind": "public_land", "MANAGER": "US Forest Service", "has_public_way_in": False},
            {"kind": "seattle_street_end", "UNITID": "SSE-1", "CURRENT_STATUS": "OUTSVC", "CATEGORY": "SSE-WATER"},
            {"kind": "seattle_street_end", "UNITID": "SSE-2", "CURRENT_STATUS": "INSVC", "CATEGORY": "SSE-VIEW"},
            {"kind": "seattle_street_end", "UNITID": "SSE-3", "CURRENT_STATUS": "INSVC", "CATEGORY": " "},
        ):
            self.assertIsNone(sr.classify_shore_access(rec), rec)

    def test_freshness_120_day_and_seasonal_meta(self):
        self.assertEqual(sr.freshness_label("green", "2026-09-01", as_of="2026-12-30"), "green")
        self.assertEqual(sr.freshness_label("green", "2026-08-31", as_of="2026-12-30"), "not rechecked")
        self.assertEqual(sr.freshness_label("amber", "2025-01-01", as_of="2026-12-30"), "amber")
        meta = sr.access_season_meta({"ClosureType": "Seasonal", "OpenDates": "May 1 - Oct 31"})
        self.assertEqual(meta, {"closure_type": "Seasonal", "open_dates": "May 1 - Oct 31"})


class TestFailClosedCollector(unittest.TestCase):
    def _src(self):
        return {
            "id": "mock_sites", "is_boundary": False, "url": "https://example.test/MapServer/0",
            "where": "1=1", "out_fields": "*", "required_fields": ("ID", "Name"), "min_count": 5,
            "page_size": 100, "geom_prec": 6, "max_offset": None, "attribution": "Test",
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

            def err_fetch(u, p):
                raise RuntimeError("boom")
            ok, _ = fsa.refresh_source(src, out_dir=tmp, fetcher=err_fetch, today="2026-12-25")
            self.assertFalse(ok)
            with open(snap, encoding="utf-8") as fh:
                self.assertEqual(fh.read(), before)

            ok, _ = fsa.refresh_source(src, out_dir=tmp, fetcher=lambda u, p: {} if p is None else {"features": good[:7]}, today="2026-12-25")
            self.assertFalse(ok)
            with open(snap, encoding="utf-8") as fh:
                self.assertEqual(fh.read(), before)

            bad_schema = [{"attributes": {"ID": i}} for i in range(10)]
            ok, _ = fsa.refresh_source(src, out_dir=tmp, fetcher=lambda u, p: {} if p is None else {"features": bad_schema}, today="2026-12-25")
            self.assertFalse(ok)
            with open(snap, encoding="utf-8") as fh:
                self.assertEqual(fh.read(), before)


class TestCommittedSnapshots(unittest.TestCase):
    def _source_files(self, src_id):
        single = os.path.join(fsa.OUT_DIR, f"{src_id}.json")
        if os.path.exists(single):
            return [single]
        return sorted(glob.glob(os.path.join(fsa.OUT_DIR, src_id, "*.json")))

    def test_legal_boundary_tolerance_under_1m_and_file_size_under_25mb(self):
        for src in fsa.SOURCES:
            if src["is_boundary"]:
                self.assertIsNone(src["max_offset"], f"{src['id']} must not set maxAllowableOffset")
                self.assertGreaterEqual(src["geom_prec"], 6, f"{src['id']} needs geometryPrecision >= 6")
                self.assertLessEqual(fsa.generalization_m(src), 1.0, f"{src['id']} tolerance > 1 m")
        for root, _, names in os.walk(fsa.OUT_DIR):
            for name in names:
                self.assertFalse(name.endswith(".gz"), f"gzip not allowed: {name}")
                path = os.path.join(root, name)
                self.assertLessEqual(os.path.getsize(path), fsa.MAX_FILE_BYTES, f"{name} exceeds 25 MB")

    def test_snapshots_present_valid_and_no_ecology(self):
        entries = os.listdir(fsa.OUT_DIR)
        self.assertFalse(any("ecology" in f.lower() for f in entries), "Ecology layer must be omitted")
        for src in fsa.SOURCES:
            paths = self._source_files(src["id"])
            self.assertTrue(paths, f"Missing snapshot(s) for {src['id']}")
            total = 0
            for path in paths:
                with open(path, encoding="utf-8") as fh:
                    data = json.load(fh)
                self.assertTrue(str(data.get("source_url", "")).startswith("https://"))
                self.assertRegex(str(data.get("fetched_at", "")), DATE_RE)
                self.assertLessEqual(float(data.get("generalization_m", 999)), 1.0, f"{path} generalization_m > 1 m")
                self.assertEqual(data["count"], len(data["features"]))
                total += data["count"]
            self.assertGreaterEqual(total, src["min_count"], f"{src['id']} total count below min")

        for was_id in ("wdfw_water_access_points", "wdfw_water_access_boundaries"):
            with open(self._source_files(was_id)[0], encoding="utf-8") as fh:
                feats = json.load(fh)["features"]
            self.assertTrue(all("ClosureType" in f["attributes"] and "OpenDates" in f["attributes"] for f in feats))

        pub_mgrs = set()
        for path in self._source_files("dnr_major_public_lands"):
            with open(path, encoding="utf-8") as fh:
                pub_mgrs.update(f["attributes"].get("MANAGER") for f in json.load(fh)["features"])
        self.assertTrue(pub_mgrs.isdisjoint(sr.EXCLUDED_PUBLIC_MANAGERS), f"Excluded managers: {pub_mgrs & sr.EXCLUDED_PUBLIC_MANAGERS}")

        with open(self._source_files("seattle_shoreline_street_ends")[0], encoding="utf-8") as fh:
            sse = json.load(fh)
        self.assertTrue(all(f["attributes"].get("CURRENT_STATUS") == "INSVC" for f in sse["features"]))


if __name__ == "__main__":
    unittest.main()
