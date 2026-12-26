#!/usr/bin/env python3
"""Unit tests for scripts/fetch_creel.py. The dataset's boats column ("Boats Sampled") is WDFW's "# interviews (Boat or
Shore)": a count of interviews, boat or shore. On WDFW's page for 2026-11-01, Hoodsport Shore has 12 anglers in 6
interviews and no boats. The feed must carry that count as `interviews`, say where it came from, and fail closed.
No network.
Run: python3 scripts/test_fetch_creel.py
"""
import contextlib
import io
import json
import os
import shutil
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fetch_creel as fc

# Rows as the dataset prints them (https://data.wa.gov/resource/baxp-it9f.json, read 2026-12-26).
SHORE = {"sample_date": "2026-11-01T00:00:00.000", "location_code": "2100", "location_name": "Hoodsport Shore",
         "marine_area_code": "12", "catch_area_code": "26", "boats": "6", "anglers": "12", "chum": "8",
         "chinook": "0", "coho": "0", "chinook_per_angler": "0.00"}
RAMP = {"sample_date": "2026-12-19T00:00:00.000", "location_code": "1126", "location_name": "Luhr Beach Ramp",
        "marine_area_code": "13", "catch_area_code": "13", "boats": "1", "anglers": "2"}
NO_PLACES = {"type": "FeatureCollection", "features": []}


def place(name, lon, lat, kind="launch"):
    return {"type": "Feature", "properties": {"name": name, "kind": kind}, "geometry": {"type": "Point", "coordinates": [lon, lat]}}


class Case(unittest.TestCase):
    """run_feed() runs the collector into a temporary folder, with the dataset and the places file stubbed."""

    def run_feed(self, rows, places=NO_PLACES, error=None):
        folder = tempfile.mkdtemp(prefix="st-creel-")
        self.addCleanup(shutil.rmtree, folder, True)
        out, places_path = os.path.join(folder, "creel.json"), os.path.join(folder, "places.geojson")
        with open(places_path, "w", encoding="utf-8") as fh:
            json.dump(places, fh)

        def fetch_rows(since):
            if error is not None:
                raise error
            return rows
        old = fc.OUT, fc.PLACES, fc.fetch_rows
        fc.OUT, fc.PLACES, fc.fetch_rows = out, places_path, fetch_rows
        try:
            with contextlib.redirect_stdout(io.StringIO()):
                code = fc.main()
        finally:
            fc.OUT, fc.PLACES, fc.fetch_rows = old
        self.assertEqual(code, 0)
        with open(out, encoding="utf-8") as fh:
            return json.load(fh)


class InterviewCount(Case):
    def test_the_boats_column_is_written_as_interviews(self):
        feed = self.run_feed([SHORE])
        self.assertEqual(feed["status"], "ok")
        row = feed["rows"][0]
        self.assertEqual(row, {"date": "2026-11-01", "site": "2100", "area": "12", "catch_area": "26",
                               "interviews": 6, "anglers": 12, "catch": {"chum": 8}})

    def test_boat_ramp(self):
        row = self.run_feed([RAMP])["rows"][0]
        self.assertEqual((row["interviews"], row["anglers"], row["catch"]), (1, 2, {}))
        self.assertEqual((row["date"], row["area"], row["catch_area"], row["site"]), ("2026-12-19", "13", "13", "1126"))

    def test_feed_says_what_the_count_is(self):
        fields = self.run_feed([SHORE])["fields"]
        self.assertIn("# interviews (Boat or Shore)", fields["interviews"])
        self.assertIn("boats", fields["interviews"])

    def test_a_count_that_is_not_a_whole_positive_number_is_left_out(self):
        for bad in ("-1", "2.5", "", "n/a", None):
            row = dict(SHORE, boats=bad)
            self.assertIsNone(self.run_feed([row])["rows"][0]["interviews"], bad)

    def test_area_codes(self):
        self.assertEqual(fc.area("09"), "9")
        self.assertEqual(fc.area("82"), "8-2")
        self.assertEqual(fc.area("13"), "13")
        self.assertIsNone(fc.area("na"))
        self.assertIsNone(fc.area(None))

    def test_latest_date_and_order(self):
        feed = self.run_feed([SHORE, RAMP])
        self.assertEqual(feed["latest_date"], "2026-12-19")
        self.assertEqual([r["date"] for r in feed["rows"]], ["2026-12-19", "2026-11-01"])
        self.assertEqual(feed["row_count"], 2)
        self.assertEqual(feed["sites"]["2100"], {"name": "Hoodsport Shore", "places": []})
        self.assertEqual(feed["source_url"], "https://wdfw.wa.gov/fishing/reports/creel/puget")


class SkipsWhatCanNotBeRead(Case):
    def test_rows_without_a_date_code_name_or_anglers_are_skipped(self):
        # 27 of the dataset's 37,807 rows (2017 to 2026-12-26) print 0 anglers: nobody interviewed, so no sample.
        rows = [dict(SHORE, anglers=""), dict(SHORE, anglers="-2"), dict(SHORE, anglers="2.5"), dict(SHORE, anglers="abc"),
                dict(SHORE, anglers="0", boats="1"), dict(SHORE, sample_date="11/01/2026"), dict(SHORE, sample_date=""),
                dict(SHORE, location_code=" "), dict(SHORE, location_name="")]
        feed = self.run_feed(rows)
        self.assertEqual(feed["rows"], [])
        self.assertEqual(feed["row_count"], 0)
        self.assertNotIn("latest_date", feed)
        self.assertEqual(feed["status"], "ok")

    def test_a_date_without_a_time_is_kept(self):
        self.assertEqual(self.run_feed([dict(SHORE, sample_date="2026-11-01")])["row_count"], 1)

    def test_species_counts_need_a_whole_positive_number(self):
        feed = self.run_feed([dict(SHORE, chum="8.0", chinook="-1", coho="2.5", sockeye="abc")])
        self.assertEqual(feed["rows"][0]["catch"], {"chum": 8})

    def test_feed_down_fails_closed(self):
        feed = self.run_feed([], error=OSError("timed out"))
        self.assertEqual(feed["status"], "unavailable")
        self.assertIn("OSError", feed["error"])
        self.assertEqual((feed["rows"], feed["row_count"], feed["sites"]), ([], 0, {}))
        self.assertNotIn("latest_date", feed)

    def test_unexpected_response_fails_closed(self):
        class Boom(Exception):
            pass
        feed = self.run_feed([], error=Boom("unexpected response"))
        self.assertEqual(feed["status"], "unavailable")
        self.assertTrue(feed["error"].startswith("Boom"))


class PlaceLinks(Case):
    def test_linked_only_through_the_table_and_an_exact_unique_name(self):
        places = {"type": "FeatureCollection", "features": [place("Luhr\u2019s Landing", -122.7, 47.1)]}
        feed = self.run_feed([RAMP], places)
        self.assertEqual([(p["name"], p["lon"], p["lat"]) for p in feed["sites"]["1126"]["places"]],
                         [("Luhr\u2019s Landing", -122.7, 47.1)])

    def test_two_places_of_that_name_link_none(self):
        places = {"type": "FeatureCollection", "features": [place("Luhr\u2019s Landing", -122.7, 47.1), place("Luhr\u2019s Landing", -122.8, 47.2)]}
        self.assertEqual(self.run_feed([RAMP], places)["sites"]["1126"]["places"], [])

    def test_a_site_not_in_the_table_links_nothing(self):
        self.assertEqual(self.run_feed([SHORE])["sites"]["2100"]["places"], [])

    def test_a_place_file_that_can_not_be_read_links_nothing(self):
        feed = self.run_feed([RAMP], places={"no": "features"})
        self.assertEqual(feed["sites"]["1126"]["places"], [])


if __name__ == "__main__":
    unittest.main()
