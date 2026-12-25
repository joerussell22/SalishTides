#!/usr/bin/env python3
"""Unit tests for scripts/fetch_predictions.py: an empty NOAA answer is retried and never written as "ok". No network."""
import datetime as dt
import os
import sys
import unittest
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fetch_predictions as fp

SLACK = {"Type": "slack", "Time": "2026-12-25 04:10", "Velocity_Major": 0, "Depth": "19", "meanFloodDir": 217, "meanEbbDir": 31}
FLOOD = {"Type": "flood", "Time": "2026-12-25 06:00", "Velocity_Major": 0.8, "Depth": "19", "meanFloodDir": 217, "meanEbbDir": 31}


def cur(*rows):
    return {"current_predictions": {"cp": list(rows)}}, "url"


class EmptyAnswers(unittest.TestCase):
    def setUp(self):
        p = mock.patch.object(fp.time, "sleep")
        p.start()
        self.addCleanup(p.stop)

    def run_currents(self, answers):
        with mock.patch.object(fp, "get", side_effect=answers) as g:
            return fp.currents("PUG1509", "20261225 01:00", "20261224 16:00"), g

    def test_one_empty_answer_is_asked_again(self):
        st, g = self.run_currents([cur(), cur(SLACK, FLOOD), cur(FLOOD)])
        self.assertEqual((st["status"], len(st["events"]), st["events"][0]["label"], st["depth_ft"]), ("ok", 2, "before flood", 19.0))
        self.assertEqual(g.call_count, 3)

    def test_always_empty_raises_and_stops(self):
        with mock.patch.object(fp, "get", side_effect=lambda p: cur()) as g:
            with self.assertRaisesRegex(ValueError, "no rows in 3 tries"):
                fp.currents("PUG1509", "20261225 01:00", "20261224 16:00")
        self.assertEqual(g.call_count, 3)

    def test_empty_tides_raise_too(self):
        with mock.patch.object(fp, "get", side_effect=lambda p: ({"predictions": []}, "url")):
            with self.assertRaises(ValueError):
                fp.tides("9447130", "20261225 01:00")

    def test_a_noaa_error_is_not_retried(self):
        with mock.patch.object(fp, "get", side_effect=ValueError("NOAA error")) as g:
            with self.assertRaises(ValueError):
                fp.currents("PUG1509", "20261225 01:00", "20261224 16:00")
        self.assertEqual(g.call_count, 1)

    def test_event_list_starts_earlier_and_ends_at_the_same_moment(self):
        _, g = self.run_currents([cur(SLACK, FLOOD), cur(FLOOD)])
        ev, series = (c.args[0] for c in g.call_args_list)
        t = lambda p: dt.datetime.strptime(p["begin_date"], "%Y%m%d %H:%M")
        self.assertEqual(t(series) - t(ev), dt.timedelta(hours=9))
        self.assertEqual(t(ev) + dt.timedelta(hours=ev["range"]), t(series) + dt.timedelta(days=fp.EVENT_DAYS))


if __name__ == "__main__":
    unittest.main()
