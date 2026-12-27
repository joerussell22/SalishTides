#!/usr/bin/env python3
"""Unit tests for scripts/fetch_predictions.py: an empty NOAA answer is retried and never written as "ok"; NOAA's 403 is
waited out by a client that asks one station at a time; a tide height right now comes from NOAA's 30-minute series or not
at all (a subordinate station has none). No network."""
import datetime as dt
import json
import os
import sys
import unittest
import urllib.error
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fetch_predictions as fp

SLACK = {"Type": "slack", "Time": "2026-12-25 04:10", "Velocity_Major": 0, "Depth": "19", "meanFloodDir": 217, "meanEbbDir": 31}
FLOOD = {"Type": "flood", "Time": "2026-12-25 06:00", "Velocity_Major": 0.8, "Depth": "19", "meanFloodDir": 217, "meanEbbDir": 31}
BEGIN = "20261226 01:00"
HILO = ({"predictions": [{"t": "2026-12-26 04:10", "v": "8.1", "type": "H"}, {"t": "2026-12-26 10:40", "v": "-1.2", "type": "L"}]}, "url#hilo")
HALF_HOUR = ({"predictions": [{"t": "2026-12-26 00:00", "v": "3.2"}, {"t": "2026-12-26 00:30", "v": "2.9"}]}, "url#30")
NO_SERIES = fp.NO_TIDE_SERIES + ". Please make sure the Datum input is valid."


def cur(*rows):
    return {"current_predictions": {"cp": list(rows)}}, "url"


class Answer:
    def __init__(self, body):
        self.body = json.dumps(body).encode("utf-8")

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def read(self):
        return self.body


def refused(code):
    return urllib.error.HTTPError("https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?station=9447130", code, "refused", None, None)


def SOURCE():
    with open(fp.__file__, encoding="utf-8") as fh:
        return fh.read()


class Throttle(unittest.TestCase):
    """NOAA answers HTTP 403 to a client that asks too fast (2026-12-26: about 480 requests in two minutes; a 12-station
    table fetched with six threads hit it on every request). The fetcher asks one station at a time and waits a 403 out."""

    def setUp(self):
        p = mock.patch.object(fp.time, "sleep")
        p.start()
        self.addCleanup(p.stop)

    def get(self, *answers):
        with mock.patch.object(fp.urllib.request, "urlopen", side_effect=list(answers)) as opened:
            result = fp.get({"station": "9447130", "product": "predictions"})
        return result, opened, [c.args[0] for c in fp.time.sleep.call_args_list]

    def test_a_403_is_waited_out_and_the_same_request_is_asked_again(self):
        (data, _), opened, sleeps = self.get(refused(403), refused(429), Answer({"predictions": HILO[0]["predictions"]}))
        self.assertEqual(data["predictions"][0]["v"], "8.1")
        self.assertEqual(opened.call_count, 3)
        self.assertEqual([c.args[0].full_url for c in opened.call_args_list][1:], [c.args[0].full_url for c in opened.call_args_list][:-1], "the same URL each time, not a different request")
        self.assertEqual(sleeps, [fp.THROTTLE_WAITS_S[0], fp.REQUEST_GAP_S, fp.THROTTLE_WAITS_S[1], fp.REQUEST_GAP_S, fp.REQUEST_GAP_S])
        self.assertLessEqual(fp.REQUEST_GAP_S, 0.5)
        self.assertEqual(fp.THROTTLE_WAITS_S, (30, 60))

    def test_a_403_that_stays_is_raised_after_the_waits(self):
        tries = 1 + len(fp.THROTTLE_WAITS_S)
        with mock.patch.object(fp.urllib.request, "urlopen", side_effect=[refused(403)] * tries) as opened, self.assertRaises(urllib.error.HTTPError):
            fp.get({"station": "9447130", "product": "predictions"})
        self.assertEqual(opened.call_count, tries, "one try, then one after each wait, then it is raised")
        self.assertEqual([c.args[0] for c in fp.time.sleep.call_args_list], [fp.THROTTLE_WAITS_S[0], fp.REQUEST_GAP_S, fp.THROTTLE_WAITS_S[1], fp.REQUEST_GAP_S, fp.REQUEST_GAP_S])

    def test_another_http_error_is_raised_at_once(self):
        for code in (400, 404, 500):
            with self.subTest(code), self.assertRaises(urllib.error.HTTPError):
                self.get(refused(code))
        self.assertEqual(fp.time.sleep.call_count, 3, "only the pause after each answer")

    def test_the_requests_go_one_at_a_time(self):
        source = SOURCE()
        for word in ("ThreadPoolExecutor", "concurrent", "threading", "as_completed"):
            self.assertNotIn(word, source, word)
        self.assertEqual(fp.THROTTLE_WAITS_S, (30, 60))


class TideSeries(unittest.TestCase):
    """What NOAA publishes for a tide station: every station's high and low times and heights, but 30-minute heights for a
    harmonic station (R) only. A subordinate one (S) is asked for them in vain: NOAA answers with an error message."""

    def setUp(self):
        p = mock.patch.object(fp.time, "sleep")
        p.start()
        self.addCleanup(p.stop)

    def test_a_subordinate_station_is_not_asked_for_heights_it_does_not_have(self):
        with mock.patch.object(fp, "get", return_value=HILO) as g:
            st = fp.tides("9445683", BEGIN, "S")  # Port Jefferson, 0.4 nm from Jefferson Head
        self.assertEqual((st["status"], st["series_ft"], len(st["events"])), ("ok", [], 2))
        self.assertEqual(g.call_count, 1, "its high and low events, once")
        self.assertEqual(g.call_args_list[0].args[0]["interval"], "hilo")

    def test_a_harmonic_station_s_30_minute_heights_are_read(self):
        with mock.patch.object(fp, "get", side_effect=[HILO, HALF_HOUR]) as g:
            st = fp.tides("9447130", BEGIN, "R")
        self.assertEqual(st["series_ft"], [["2026-12-26T00:00:00Z", 3.2], ["2026-12-26T00:30:00Z", 2.9]])
        self.assertEqual(st["events"][0], {"time_utc": "2026-12-26T04:10:00Z", "type": "high", "height_ft_mllw": 8.1})
        series = g.call_args_list[1].args[0]
        self.assertEqual((series["interval"], series["range"], series["datum"]), ("30", 36, "MLLW"))

    def test_noaa_s_no_series_answer_is_an_empty_series_not_a_failed_station(self):
        with mock.patch.object(fp, "get", side_effect=[HILO, ValueError(NO_SERIES)]):
            st = fp.tides("9445639", BEGIN, "")
        self.assertEqual((st["status"], st["series_ft"]), ("ok", []), "a station of no stated class is asked, and its events are kept")

    def test_any_other_failure_of_the_heights_fails_the_station(self):
        with mock.patch.object(fp, "get", side_effect=[HILO, ValueError("Invalid station id")]):
            with self.assertRaisesRegex(ValueError, "Invalid station id"):
                fp.tides("9447130", BEGIN, "R")
        with mock.patch.object(fp, "get", side_effect=[HILO, OSError("connection reset")]):
            row = fp.tide_station({"station_id": "9447130", "name": "Seattle", "lat": "47.602640", "lon": "-122.339300", "station_type": "R"}, BEGIN)
        self.assertEqual(row[0], "9447130")
        self.assertEqual((row[1]["status"], row[1]["lat"], row[1]["lon"]), ("unavailable", 47.60264, -122.3393))

    def test_the_row_s_class_reaches_the_request(self):
        with mock.patch.object(fp, "tides", return_value={"status": "ok"}) as t:
            fp.tide_station({"station_id": " 9445683 ", "name": "Port Jefferson", "station_type": " s "}, BEGIN)
        self.assertEqual(t.call_args.args, ("9445683", BEGIN, "S"))

    def test_the_file_is_written_compact_and_ends_with_a_newline(self):
        source = SOURCE()
        self.assertIn('fh.write(json.dumps(out, separators=(",", ":")) + "\\n")', source)
        self.assertIn('{"station_id": TIDE_STATION[0], "name": TIDE_STATION[1], "station_type": "R"}', source, "the fallback row is a harmonic one")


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
