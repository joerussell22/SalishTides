#!/usr/bin/env python3
"""Unit tests for the wind reading in boot.json's pulse block (scripts/fetch_boot.py pulse_facts): it is written only
inside the freshness window its feed states, and that window is passed on to the page. No network."""
import datetime as dt
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fetch_boot as fb

NOW = dt.datetime(2026, 12, 25, 21, 9, 17, tzinfo=dt.timezone.utc)
WHOLE_MINUTE = NOW.replace(second=0, microsecond=0)


def station(sid, lat, lon, hours_old, **extra):
    st = {"name": sid, "lat": lat, "lon": lon, "status": "ok", "observed_utc": (WHOLE_MINUTE - dt.timedelta(hours=hours_old)).isoformat().replace("+00:00", "Z"),
          "wind_dir_deg": 140.0, "wind_kt": 15.6}
    st.update(extra)
    return st


class WindWindow(unittest.TestCase):
    def wind(self, feed):
        return fb.pulse_facts(None, feed, NOW)["wind"]

    def test_the_feed_states_nothing(self):
        for feed in (None, {}, {"stations": {}}, {"stale_after_h": None}, {"stale_after_h": "soon"}, {"stale_after_h": 0},
                     {"stale_after_h": -2}, {"stale_after_h": float("nan")}, {"stale_after_h": float("inf")}):
            with self.subTest(feed=feed):
                self.assertEqual(fb.stale_after_h(feed), 0.0)

    def test_the_feed_states_its_window_as_a_number(self):
        self.assertEqual(fb.stale_after_h({"stale_after_h": 2}), 2.0)
        self.assertEqual(fb.stale_after_h({"stale_after_h": "3"}), 3.0)
        self.assertEqual(fb.stale_after_h({"stale_after_h": 0.5}), 0.5)

    def test_a_reading_inside_the_window_is_written_with_the_window_attached(self):
        # Point Wells (46120) as live_obs.json had it on 2026-12-25 19:50Z, read at 21:09Z (1 h 19 min old).
        w = self.wind({"stale_after_h": 2, "stations": {"46120": station("46120", 47.761, -122.397, 79 / 60)}})
        self.assertEqual(w, {"status": "ok", "station_id": "46120", "name": "46120", "dir_deg": 140.0, "kt": 15.6,
                             "observed_utc": "2026-12-25T19:50:00Z", "stale_after_h": 2.0})

    def test_a_reading_past_the_window_is_not_written(self):
        self.assertEqual(self.wind({"stale_after_h": 2, "stations": {"X": station("X", 47.761, -122.397, 2.5)}}), {"status": "unavailable"})
        fresh = self.wind({"stale_after_h": 2, "stations": {"X": station("X", 47.761, -122.397, 119 / 60)}})
        self.assertEqual(fresh["status"], "ok", "one minute inside the window")

    def test_the_window_is_the_feed_s_number_not_this_file_s(self):
        w = self.wind({"stale_after_h": 3, "stations": {"X": station("X", 47.761, -122.397, 2.5)}})
        self.assertEqual((w["status"], w["stale_after_h"]), ("ok", 3.0))

    def test_a_feed_that_states_no_window_is_not_trusted_even_for_a_brand_new_reading(self):
        for feed in ({"stations": {"X": station("X", 47.761, -122.397, 0)}}, {"stale_after_h": 0, "stations": {"X": station("X", 47.761, -122.397, 0)}},
                     {"stale_after_h": 0, "stations": {"X": station("X", 47.761, -122.397, -0.25)}}):
            with self.subTest(feed=feed):
                self.assertEqual(self.wind(feed), {"status": "unavailable"}, "a reading stamped in the future changes nothing")

    def test_a_reading_with_no_direction_or_speed_is_not_written(self):
        base = {"stale_after_h": 2, "stations": {"X": station("X", 47.761, -122.397, 1)}}
        for key, value in (("wind_dir_deg", None), ("wind_kt", None)):
            feed = {"stale_after_h": 2, "stations": {"X": station("X", 47.761, -122.397, 1, **{key: value})}}
            with self.subTest(missing=key):
                self.assertEqual(self.wind(feed), {"status": "unavailable"})
        self.assertEqual(self.wind(base)["status"], "ok")


if __name__ == "__main__":
    unittest.main()
