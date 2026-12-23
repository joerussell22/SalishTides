#!/usr/bin/env python3
"""Unit tests for scripts/fetch_counts.py (Ballard Locks HTML + Columbia DART CSV, fail-closed, signed counts, range rows)."""
import datetime as dt
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fetch_counts as fc

SAMPLE_BALLARD_HTML = """
<h2>Daily coho counts</h2>
<table><caption>2026 daily counts</caption>
<tr><th>Date</th><th>Daily Count</th><th>Running Total</th></tr>
<tr><td>6/12-8/31</td><td>420</td><td>420</td></tr>
<tr><td>9/1</td><td>13</td><td>433</td></tr>
<tr><td>9/3</td><td>20</td><td>453</td></tr>
</table>
<h2>Daily sockeye counts</h2>
<table><caption>2026 daily counts</caption>
<tr><th>Date</th><th>Daily Count</th><th>Running Total</th></tr>
<tr><td>6/12-6/30</td><td>50</td><td>50</td></tr>
</table>
<h2>Daily Chinook counts</h2>
<table><caption>2026 daily counts</caption>
<tr><th>Date</th><th>Daily Count</th><th>Running Total</th></tr>
<tr><td>6/18-6/30</td><td>0</td><td>0</td></tr>
<tr><td>10/2</td><td>2</td><td>14,675</td></tr>
</table>
"""

SAMPLE_DART_CSV = """Project,Date,Chinook Run,Chin,JChin,Stlhd,WStlhd,Sock,Coho,JCoho,Shad,LmpryDay,TempC
Bonneville,2026-10-01,Fa,1200,45,320,110,10,850,30,,,16.2
Bonneville,2026-10-02,Fa,1100,40,-7,100,-1,900,-5,,,16.0
"DART Data Citation. Columbia River DART, Columbia Basin Research, University of Washington."
"""


class TestFetchCounts(unittest.TestCase):
    def test_ballard_range_rows_excluded_from_last_7_days(self):
        # On Sep 4, 6/12-8/31 (420) is inside the 7-day calendar window of 9/3,
        # but must NOT be added to last_7_days_to_latest (only 9/1 + 9/3 = 33).
        now = dt.datetime(2026, 9, 4, 18, 0, tzinfo=dt.timezone.utc)
        res = fc.parse_ballard_locks_html(SAMPLE_BALLARD_HTML, now)
        self.assertEqual(res["status"], "ok")
        self.assertEqual(res["water_id"], "lake-washington")
        coho = res["species"]["coho"]
        self.assertFalse(coho["stale"])
        self.assertEqual(coho["running_total"], 453)
        self.assertEqual(coho["last_7_days_to_latest"], 33)
        self.assertTrue(coho["daily"][0]["is_range"])
        self.assertFalse(coho["daily"][1]["is_range"])

        # Range-only species (sockeye 6/12-6/30): last_7_days_to_latest is None, range label preserved
        sock_now = dt.datetime(2026, 7, 2, 18, 0, tzinfo=dt.timezone.utc)
        res_s = fc.parse_ballard_locks_html(SAMPLE_BALLARD_HTML, sock_now)
        sock = res_s["species"]["sockeye"]
        self.assertIsNone(sock["last_7_days_to_latest"])
        self.assertEqual(sock["latest_range_label"], "6/12-6/30")
        self.assertEqual(sock["latest_range_count"], 50)

        # Off-season (Dec 23): all stale
        stale_now = dt.datetime(2026, 12, 23, 16, 0, tzinfo=dt.timezone.utc)
        res_stale = fc.parse_ballard_locks_html(SAMPLE_BALLARD_HTML, stale_now)
        self.assertTrue(res_stale["stale"])

    def test_ballard_locks_fail_closed_on_bad_html(self):
        with self.assertRaises(ValueError):
            fc.parse_ballard_locks_html("<html><body>no tables</body></html>", dt.datetime(2026, 10, 5, tzinfo=dt.timezone.utc))

    def test_dart_signed_corrections_and_water_mapping(self):
        fresh_now = dt.datetime(2026, 10, 5, 18, 0, tzinfo=dt.timezone.utc)
        res = fc.parse_dart_csv("BON", SAMPLE_DART_CSV, 2026, "https://example.test", fresh_now)
        self.assertEqual(res["status"], "ok")
        self.assertEqual(res["water_id"], "lower-columbia-river")
        self.assertFalse(res["stale"])
        self.assertNotIn("Chinook Run", res["columns"])
        # Signed negative daily corrections summed as-is
        self.assertEqual(res["year_to_date"]["Stlhd"], 313)
        self.assertEqual(res["year_to_date"]["Sock"], 9)
        self.assertEqual(res["last_7_days_to_latest"]["JCoho"], 25)

        # Upstream dams (TDA, JDA, MCN, IHR, LWG) must NOT map to lower-columbia-river
        for upstream in ("TDA", "JDA", "MCN", "IHR", "LWG"):
            up = fc.parse_dart_csv(upstream, SAMPLE_DART_CSV, 2026, "https://example.test", fresh_now)
            self.assertIsNone(up["water_id"])

        with self.assertRaises(ValueError):
            fc.parse_dart_csv("BON", "<html><body>error</body></html>", 2026, "https://example.test", fresh_now)


if __name__ == "__main__":
    unittest.main()
