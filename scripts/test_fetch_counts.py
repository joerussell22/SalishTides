#!/usr/bin/env python3
"""Unit tests for scripts/fetch_counts.py (Ballard Locks HTML + Columbia DART CSV, fail-closed & stale flagging)."""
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
<tr><td>10/2</td><td>5</td><td>13,494</td></tr>
</table>
<h2>Daily sockeye counts</h2>
<table><caption>2026 daily counts</caption>
<tr><th>Date</th><th>Daily Count</th><th>Running Total</th></tr>
<tr><td>6/12</td><td>0</td><td>0</td></tr>
<tr><td>9/10</td><td>12</td><td>31,302</td></tr>
</table>
<h2>Daily Chinook counts</h2>
<table><caption>2026 daily counts</caption>
<tr><th>Date</th><th>Daily Count</th><th>Running Total</th></tr>
<tr><td>6/18-6/30</td><td>0</td><td>0</td></tr>
<tr><td>10/2</td><td>2</td><td>14,675</td></tr>
</table>
"""

SAMPLE_DART_CSV = """Project,Date,Chinook Run,Chin,JChin,Stlhd,WStlhd,Sock,Coho,JCoho,Shad,LmpryDay,TempC
Bonneville,2026-10-01,Fa,1200,45,320,110,0,850,30,,,16.2
Bonneville,2026-10-02,Fa,1100,40,300,100,0,900,25,,,16.0
"DART Data Citation. Columbia River DART, Columbia Basin Research, University of Washington."
"""


class TestFetchCounts(unittest.TestCase):
    def test_ballard_locks_fresh_and_stale(self):
        fresh_now = dt.datetime(2026, 10, 5, 18, 0, tzinfo=dt.timezone.utc)
        res = fc.parse_ballard_locks_html(SAMPLE_BALLARD_HTML, fresh_now)
        self.assertEqual(res["status"], "ok")
        self.assertEqual(res["water_id"], "lake-washington")
        self.assertFalse(res["stale"])
        self.assertEqual(res["species"]["coho"]["running_total"], 13494)
        self.assertEqual(res["species"]["coho"]["latest_date"], "2026-10-02")
        self.assertFalse(res["species"]["coho"]["stale"])
        self.assertTrue(res["species"]["sockeye"]["stale"])  # 25 days old on Oct 5

        stale_now = dt.datetime(2026, 12, 23, 16, 0, tzinfo=dt.timezone.utc)
        res_stale = fc.parse_ballard_locks_html(SAMPLE_BALLARD_HTML, stale_now)
        self.assertTrue(res_stale["stale"])
        self.assertTrue(all(s["stale"] for s in res_stale["species"].values()))

    def test_ballard_locks_fail_closed_on_bad_html(self):
        with self.assertRaises(ValueError):
            fc.parse_ballard_locks_html("<html><body>no tables</body></html>", dt.datetime(2026, 10, 5, tzinfo=dt.timezone.utc))

    def test_dart_csv_fresh_stale_and_fail_closed(self):
        fresh_now = dt.datetime(2026, 10, 5, 18, 0, tzinfo=dt.timezone.utc)
        res = fc.parse_dart_csv("BON", SAMPLE_DART_CSV, 2026, "https://example.test", fresh_now)
        self.assertEqual(res["status"], "ok")
        self.assertEqual(res["water_id"], "lower-columbia-river")
        self.assertFalse(res["stale"])
        self.assertNotIn("Chinook Run", res["columns"])
        self.assertEqual(res["year_to_date"]["Chin"], 2300)
        self.assertEqual(res["last_7_days_to_latest"]["Coho"], 1750)

        stale_now = dt.datetime(2026, 12, 23, 16, 0, tzinfo=dt.timezone.utc)
        res_stale = fc.parse_dart_csv("BON", SAMPLE_DART_CSV, 2026, "https://example.test", stale_now)
        self.assertTrue(res_stale["stale"])

        with self.assertRaises(ValueError):
            fc.parse_dart_csv("BON", "<html><body>error</body></html>", 2026, "https://example.test", fresh_now)


if __name__ == "__main__":
    unittest.main()
