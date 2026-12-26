#!/usr/bin/env python3
"""Unit tests for the river trends of scripts/fetch_rivers.py: a trend is the same three hours of two days against each
other, a negative discharge is not a reading, and a gauge that has reported the river all but stopping states no trend.
On the live feed (2026-12-26 01:28Z) the Columbia at Vancouver read "rising 3664 %": its latest reading against one
glitched sample in a plunge to below zero that the gauge prints every afternoon. No network.
Run: python3 scripts/test_fetch_rivers.py
"""
import datetime as dt
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fetch_rivers as fr

T0 = dt.datetime(2026, 12, 19, tzinfo=dt.timezone.utc)
WEEK = 7 * 24


def readings(fn, hours=WEEK, step_min=15, stop_hours_ago=0):
    """(time, value, qualifiers) every step_min minutes from T0 for `hours`, ending stop_hours_ago before T0 + hours."""
    n = int((hours - stop_hours_ago) * 60 / step_min)
    return [(T0 + dt.timedelta(minutes=step_min * i), fn(i * step_min / 60), ["P"]) for i in range(n)]


def flat(v):
    return lambda h: v


def stepped(before, after, at_h):
    return lambda h: before if h < at_h else after


def vancouver(h):
    """The Columbia at Vancouver as USGS printed it on 2026-12-25: near 150,000 cfs, and between 22:00 and 24:00Z of
    every day a plunge through 2,120, -810, 6,460 and 2,460."""
    minute = int(h * 60) % (24 * 60)
    return [2120, -810, 6460, 2460][(minute // 15) % 4] if 22 * 60 <= minute < 24 * 60 else 150000


class Readings(unittest.TestCase):
    def test_a_negative_discharge_is_not_a_reading(self):
        pts = readings(lambda h: -810 if 3 <= h < 3.25 else 150000)
        self.assertEqual(len(fr.valid_flow(pts)), len(pts) - 1)
        self.assertTrue(all(p[1] >= 0 for p in fr.valid_flow(pts)))

    def test_the_newest_reading_is_the_newest_valid_one_and_keeps_its_own_time(self):
        pts = readings(flat(150000), hours=4, stop_hours_ago=0)
        pts[-1] = (pts[-1][0], -810, ["P"])
        rec = fr.summarize("x", {("x", "00060"): pts}, "url")
        latest = rec["readings"]["flow_cfs"]
        self.assertEqual((latest["value"], latest["observed_utc"]), (150000, fr.zulu(pts[-2][0])))
        self.assertGreaterEqual(rec["flow_7d"]["min"], 0)
        self.assertTrue(all(p[1] >= 0 for p in rec["series_flow_cfs_hourly"]))

    def test_a_window_is_the_three_hours_ending_at_its_moment(self):
        pts = readings(lambda h: h, hours=6, step_min=15)
        end = pts[-1][0] + dt.timedelta(minutes=15)
        self.assertAlmostEqual(fr.window_mean(pts, end), 4.5, places=6)  # the readings at 3.25, 3.5, … 5.75 h
        self.assertIsNone(fr.window_mean(pts[:2], end), "two readings are not a window")
        self.assertIsNone(fr.window_mean([], end))

    def test_the_trend_s_words(self):
        self.assertEqual(fr.trend(1050, 1000), {"direction": "steady", "change_pct": 5.0, "from": 1000.0})
        self.assertEqual(fr.trend(1051, 1000)["direction"], "rising")
        self.assertEqual(fr.trend(949, 1000), {"direction": "falling", "change_pct": -5.1, "from": 1000.0})
        for then in (None, 0, -810):
            self.assertIsNone(fr.trend(150000, then))

    def test_a_gauge_that_reported_the_river_stopping(self):
        low = fr.stopped_reading(fr.valid_flow(readings(vancouver, hours=48)))
        self.assertEqual((low[1], low[2]), (2120, 150000.0))
        self.assertEqual(low[0], T0 + dt.timedelta(hours=22), "the first low valid reading of the first afternoon's plunge, not the negative one")
        # A freshet is a river rising several times over: its low is the base flow it returns to, well over 5 % of the median.
        freshet = lambda h: 8000 if 48 <= h < 96 else 1000
        self.assertIsNone(fr.stopped_reading(readings(freshet)))
        self.assertIsNone(fr.stopped_reading(readings(flat(3000))[:3]), "too few readings to judge")


class Trends(unittest.TestCase):
    def test_the_same_three_hours_a_day_apart(self):
        pts = readings(stepped(1000, 1600, WEEK - 24))
        rec = fr.summarize("x", {("x", "00060"): pts}, "url")
        self.assertEqual(rec["trend_24h"], {"direction": "rising", "change_pct": 60.0, "from": 1000.0})
        self.assertEqual(rec["trend_7d"], {"direction": "rising", "change_pct": 60.0, "from": 1000.0}, "the same three hours at the start of the window")
        rec = fr.summarize("x", {("x", "00060"): readings(stepped(1600, 1000, WEEK - 24))}, "url")
        self.assertEqual(rec["trend_24h"], {"direction": "falling", "change_pct": -37.5, "from": 1600.0})

    def test_one_wrong_reading_cannot_swing_it(self):
        clean = readings(stepped(1000, 1600, WEEK - 24))
        glitch = [(t, (-810 if t == T0 + dt.timedelta(hours=WEEK - 25) else 2120 if t == T0 + dt.timedelta(hours=WEEK - 24, minutes=15) else v), q) for t, v, q in clean]
        a = fr.summarize("a", {("a", "00060"): clean}, "url")["trend_24h"]
        b = fr.summarize("b", {("b", "00060"): glitch}, "url")["trend_24h"]
        self.assertEqual(a, b, "a -810 inside yesterday's window and a 2,120 inside today's change nothing")
        # The collector used to compare the newest reading with the one nearest 24 h earlier: on the same readings that
        # prints "rising 65 %" or "falling 24 %" depending on which minute it ran.
        last, day = clean[-1][1], clean[-1 - 24 * 4 + 1][1]
        self.assertNotEqual(round(100 * (1600 - 2120) / 2120, 1), a["change_pct"])

    def test_the_columbia_at_vancouver_states_no_trend(self):
        pts = readings(vancouver, step_min=5)
        pts[-1] = (pts[-1][0], 79800, ["P"])  # the recovery ramp, as live at 2026-12-26 01:28Z
        rec = fr.summarize("x", {("x", "00060"): pts}, "url")
        self.assertNotIn("trend_24h", rec)
        self.assertNotIn("trend_7d", rec)
        self.assertIn("No trend is stated for this gauge: it reported 2120 cfs at", rec["trend_note"])
        self.assertIn("(150000 cfs)", rec["trend_note"])
        self.assertEqual((rec["flow_7d"]["min"], rec["flow_7d"]["max"]), (2120, 150000), "no negative in the week's range")
        self.assertEqual(rec["readings"]["flow_cfs"]["value"], 79800, "its newest valid reading is still its own")

    def test_no_window_no_trend_and_no_trend_from_less_than_six_days(self):
        hourly = readings(stepped(1000, 1600, WEEK - 24), step_min=60)
        rec = fr.summarize("x", {("x", "00060"): hourly}, "url")
        self.assertEqual(rec["trend_24h"]["direction"], "rising", "an hourly gauge gives three readings to a window")
        gap = [p for p in hourly if not (WEEK - 27 <= (p[0] - T0).total_seconds() / 3600 < WEEK - 24)]
        self.assertIsNone(fr.summarize("x", {("x", "00060"): gap}, "url")["trend_24h"], "yesterday's window is missing: no 24 h trend")
        short = readings(stepped(1000, 1600, 72 - 24), hours=72)
        rec = fr.summarize("x", {("x", "00060"): short}, "url")
        self.assertIn("trend_24h", rec)
        self.assertNotIn("trend_7d", rec, "three days of readings say nothing about the week")

    def test_a_stage_only_gauge_has_no_trend_and_is_ok(self):
        stage = [(t, 4.2, ["P"]) for t, _, _ in readings(flat(1), hours=48)]
        rec = fr.summarize("x", {("x", "00065"): stage}, "url")
        self.assertEqual((rec["status"], "readings" in rec, sorted(rec["readings"])), ("ok", True, ["stage_ft"]))
        self.assertNotIn("flow_7d", rec)
        self.assertEqual(fr.summarize("y", {}, "url")["status"], "unavailable")


if __name__ == "__main__":
    unittest.main()
