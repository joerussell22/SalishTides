#!/usr/bin/env python3
"""Unit tests for scripts/slack_window.py (NOAA Table 4 slack windows) and the two feeds that write them. No network.

Run: python3 -m unittest scripts/test_slack_window.py
"""
import datetime as dt
import json
import os
import sys
import unittest
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import slack_window as sw  # noqa: E402
import fetch_predictions as fp  # noqa: E402
import fetch_boot as fb  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def ev(kind, hhmm, kt=0.0):
    return {"time_utc": f"2026-12-25T{hhmm}:00Z", "type": kind, "speed_kt": kt}


class TableA(unittest.TestCase):
    def test_rows_are_noaas_0_5_knot_column(self):
        # NOAA Tidal Current Tables 2018 (Pacific), p. 267, Table 4, Table A, "0.5 knot" column, word for word.
        self.assertEqual(sw.TABLE_A, ((1.0, 120), (1.5, 78), (2.0, 58), (3.0, 38), (4.0, 29), (5.0, 23), (6.0, 19),
                                      (7.0, 16), (8.0, 14), (9.0, 13), (10.0, 11)))
        self.assertEqual(sw.TABLE_B[:3], ((1.0, 89), (1.5, 52), (2.0, 36)))
        self.assertEqual(sw.WEAK_KT, 0.5)

    def test_row_that_most_nearly_agrees(self):
        self.assertEqual(sw.weak_minutes(6.37), 19)   # Tacoma Narrows max flood 6.37 kt, 2026-12-25
        self.assertEqual(sw.weak_minutes(3.04), 38)
        self.assertEqual(sw.weak_minutes(1.25), 78, "a tie takes the faster row: the shorter window")
        self.assertEqual(sw.weak_minutes(1.0), 120)
        self.assertEqual(sw.weak_minutes(1.0, sw.TABLE_B), 89)
        for table in (sw.TABLE_A, sw.TABLE_B):
            for peak in (0, 0.4, -0.99, 0.999, float("nan")):
                self.assertIsNone(sw.weak_minutes(peak, table), peak)
            self.assertEqual(sw.weak_minutes(table[-1][0], table), table[-1][1])
        self.assertIsNone(sw.weak_minutes(10.6), "past the table: no window (fail closed)")
        self.assertIsNone(sw.weak_minutes(None))

    def test_table_b_only_for_noaas_listed_places(self):
        self.assertIs(sw.table_for("Deception Pass (narrows)"), sw.TABLE_B)
        self.assertIs(sw.table_for("The Narrows, 0.3 miles North of Bridge"), sw.TABLE_A)

    def test_no_station_here_needs_table_b(self):
        import csv
        with open(os.path.join(ROOT, "data", "current_stations.csv"), newline="", encoding="utf-8") as fh:
            names = [r["station_name"] for r in csv.DictReader(fh)]
        self.assertTrue(names)
        self.assertEqual([n for n in names if sw.table_for(n) is sw.TABLE_B], [],
                         "a Deception Pass station needs Table B: check slack_window.table_for covers it")


class Annotate(unittest.TestCase):
    def test_half_before_half_after_average_of_both_maxima(self):
        evs = sw.annotate([ev("flood", "11:00", 6.37), ev("slack", "15:07"), ev("ebb", "18:00", 3.04)], "The Narrows")
        s = evs[1]
        self.assertEqual(s["weak_min"], 28)  # (19 + 38) / 2 = 28.5 min: weak_min is whole minutes, the window the exact span
        self.assertEqual((s["win_start_utc"], s["win_end_utc"]), ("2026-12-25T14:52:45Z", "2026-12-25T15:21:15Z"))
        self.assertNotIn("weak_min", evs[0])

    def test_a_slack_at_either_end_gets_no_window(self):
        evs = sw.annotate([ev("slack", "04:10"), ev("flood", "06:00", 0.8), ev("slack", "09:00")])
        self.assertNotIn("win_start_utc", evs[0])
        self.assertNotIn("win_start_utc", evs[2])

    def test_first_printed_row_still_gives_two_hours(self):
        evs = sw.annotate([ev("ebb", "10:00", 1.0), ev("slack", "13:23"), ev("flood", "16:00", 1.0)])
        self.assertEqual((evs[1]["win_start_utc"], evs[1]["win_end_utc"]), ("2026-12-25T12:23:00Z", "2026-12-25T14:23:00Z"))

    def test_below_range_on_either_side_removes_only_the_estimate(self):
        turn = dict(ev("slack", "13:23"), label="before flood")
        for before, after in ((0.9, 1.0), (2.0, 0.99), (0.41, 0.36)):
            with self.subTest(before=before, after=after):
                events = sw.annotate([ev("ebb", "10:00", 1.0), turn.copy(), ev("flood", "16:00", 1.0)])
                self.assertEqual(events[1]["weak_min"], 120)
                events[0]["speed_kt"], events[2]["speed_kt"] = before, after
                self.assertEqual(sw.annotate(events)[1], turn, "remove stale bounds, keep time and label")

    def test_rule_names_its_source(self):
        r = sw.feed_rule()
        self.assertEqual(r["weak_kt"], 0.5)
        self.assertTrue(r["source"]["url"].startswith("https://tidesandcurrents.noaa.gov/"))
        self.assertIn("only momentary", r["source"]["quote"])


class Feeds(unittest.TestCase):
    def test_predictions_feed_writes_windows(self):
        rows = [{"Type": t, "Time": f"2026-12-25 {h}", "Velocity_Major": v, "Depth": "19", "meanFloodDir": 217, "meanEbbDir": 31}
                for t, h, v in (("ebb", "10:00", -2.0), ("slack", "12:00", 0), ("flood", "14:00", 2.0))]
        answers = [({"current_predictions": {"cp": rows}}, "url"), ({"current_predictions": {"cp": rows}}, "url")]
        with mock.patch.object(fp, "get", side_effect=answers):
            st = fp.currents("PUG1509", "20261225 01:00", "20261224 16:00", "Point Jefferson, East of")
        s = st["events"][1]
        self.assertEqual((s["weak_min"], s["win_start_utc"], s["win_end_utc"]), (58, "2026-12-25T11:31:00Z", "2026-12-25T12:29:00Z"))

    def test_both_collectors_preserve_the_turn_when_a_peak_is_below_range(self):
        rows = [{"Type": kind, "Time": f"2026-12-25 {time}", "Velocity_Major": speed}
                for kind, time, speed in (("ebb", "10:00", -0.9), ("slack", "12:00", 0), ("flood", "14:00", 2.0))]
        station = {"station_id": "PUG1515", "station_name": "West Point, West of", "spot": "West Point"}
        with mock.patch.object(fp, "get_rows", return_value=(rows, "url")), mock.patch.object(fp, "current_series", return_value=[]):
            pred = fp.currents("PUG1515", "20261225 01:00", "20261224 16:00", station["station_name"])
        self.assertEqual(pred["events"][1], dict(ev("slack", "12:00"), label="before flood"))
        now = dt.datetime(2026, 12, 25, 11, 0, tzinfo=dt.timezone.utc)
        with mock.patch.object(fb, "read_table", return_value=[station]), \
                mock.patch.object(fb, "noaa", return_value=({"current_predictions": {"cp": rows}}, "url")):
            nxt = fb.slack_from_noaa(now)
        self.assertEqual((nxt["time_utc"], nxt["label"]), ("2026-12-25T12:00:00Z", "before flood"))
        self.assertTrue({"weak_min", "win_start_utc", "win_end_utc"}.isdisjoint(nxt))

    def test_west_point_turn_without_a_window_reaches_boot_and_pulse(self):
        with open(os.path.join(ROOT, "scripts", "fixtures", "ao0291_predictions.json"), encoding="utf-8") as fh:
            station = json.load(fh)["currents"]["PUG1515"]
        now = dt.datetime(2026, 12, 24, 3, 30, tzinfo=dt.timezone.utc)
        expected = {"time_utc": "2026-12-24T03:46:00Z", "label": "before flood"}
        # West Point's 0.60 kt ebb and 1.46 kt flood previously produced a 99-minute window.
        sw.annotate(station["events"], station["station_name"])
        currents = {"PUG1515": station}
        nxt = fb.next_slack_from_currents(currents, now)
        pulse = fb.pulse_facts({"currents": currents}, {}, now)
        for row in (nxt, nxt["upcoming"][0], pulse["current"]["slacks"][0]):
            self.assertEqual({k: row[k] for k in expected}, expected)
            self.assertTrue({"weak_min", "win_start_utc", "win_end_utc"}.isdisjoint(row))

    def test_boot_feed_copies_the_window(self):
        now = dt.datetime(2026, 12, 25, 11, 0, tzinfo=dt.timezone.utc)
        events = sw.annotate([ev("ebb", "10:00", 2.0), ev("slack", "12:00"), ev("flood", "14:00", 2.0)])
        currents = {"PUG1509": {"status": "ok", "spot": "Jefferson Head", "station_name": "Point Jefferson", "events": events,
                                "series_kt": [[f"2026-12-25T{h:02d}:{m:02d}:00Z", 0.1] for h in range(10, 16) for m in (0, 30)],
                                "lat": 47.74, "lon": -122.47, "flood_dir_deg": 217, "ebb_dir_deg": 31}}
        nxt = fb.next_slack_from_currents(currents, now)
        self.assertEqual((nxt["win_start_utc"], nxt["win_end_utc"]), ("2026-12-25T11:31:00Z", "2026-12-25T12:29:00Z"))
        self.assertEqual(nxt["upcoming"][0]["weak_min"], 58)
        pulse = fb.pulse_facts({"currents": currents}, {}, now)
        self.assertEqual(pulse["current"]["slacks"][0]["win_end_utc"], "2026-12-25T12:29:00Z")


if __name__ == "__main__":
    unittest.main()
