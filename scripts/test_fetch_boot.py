#!/usr/bin/env python3
"""Unit tests for scripts/fetch_boot.py. The tide of boot.json is picked by the map's own rule, never named in the file
(tide_from_pred, tide_from_noaa, pulse_facts): the nearest verified same-basin tide station to the original home point. The wind
reading of the pulse block is written only inside the freshness window its feed states, and that window is passed on
to the page. No network."""
import csv
import datetime as dt
import os
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fetch_boot as fb

NOW = dt.datetime(2026, 12, 25, 21, 9, 17, tzinfo=dt.timezone.utc)
WHOLE_MINUTE = NOW.replace(second=0, microsecond=0)


def iso(t):
    return t.isoformat().replace("+00:00", "Z")


def station(sid, lat, lon, hours_old, **extra):
    st = {"name": sid, "lat": lat, "lon": lon, "status": "ok", "observed_utc": iso(WHOLE_MINUTE - dt.timedelta(hours=hours_old)),
          "wind_dir_deg": 140.0, "wind_kt": 15.6}
    st.update(extra)
    return st


# Where NOAA puts the stations around the map's opening centre (47.78, -122.48), as data/*.csv hold them (2026-12-26).
JEFFERSON_HEAD = (47.744469, -122.468018)   # PUG1509, the current station nearest the centre (2.2 nm)
WEST_POINT = (47.662071, -122.441681)       # PUG1515, the next one (7.2 nm)
PORT_JEFFERSON = (47.7467, -122.477)        # 9445683, subordinate (high and low only): 0.4 nm from Jefferson Head
KINGSTON = (47.7967, -122.493)              # 9445639, subordinate: 3.3 nm
BANGOR = (47.7483, -122.727)                # 9445133, harmonic (30-minute heights): 10.4 nm
SEATTLE = (47.602639, -122.339306)          # 9447130, harmonic: 10.0 nm


def tide_events(now):
    """A low 4.5 h before `now`, a high 1.5 h before, then a low 1.5 h after `now` (2.0 ft) and a high 4.5 h after (11.0 ft)."""
    out = []
    for hours, (kind, height) in zip((-4.5, -1.5, 1.5, 4.5, 7.5), [("low", -1.0), ("high", 12.0), ("low", 2.0), ("high", 11.0), ("low", -0.5)]):
        out.append({"time_utc": iso(now + dt.timedelta(hours=hours)), "type": kind, "height_ft_mllw": height})
    return out


def heights(first, last):
    """NOAA's 30-minute heights around NOW, from half-hour index `first` to `last`: 8 ft at NOW, half a foot a step."""
    return [[iso(NOW + dt.timedelta(minutes=30 * i)), 8.0 + 0.5 * i] for i in range(first, last + 1)]


def tide_block(sid, pos, name, series=(), **extra):
    """(id, block) of predictions.json's tides, as fetch_predictions.py writes a station that answered."""
    st = {"status": "ok", "name": name, "lat": pos[0], "lon": pos[1], "datum": "MLLW", "events": tide_events(NOW), "series_ft": list(series),
          "source_url": f"https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?station={sid}"}
    st.update(extra)
    return sid, st


def current_block(sid, pos, spot):
    return sid, {"status": "ok", "spot": spot, "station_name": spot, "lat": pos[0], "lon": pos[1], "flood_dir_deg": 217, "ebb_dir_deg": 31,
                 "events": tide_events(NOW), "series_kt": heights(-14, 8)}


HOME_CURRENTS = (current_block("PUG1509", JEFFERSON_HEAD, "Jefferson Head"), current_block("PUG1515", WEST_POINT, "West Point"))
HOME_TIDES = (tide_block("9445683", PORT_JEFFERSON, "Port Jefferson"), tide_block("9445639", KINGSTON, "Kingston, Appletree Cove"),
              tide_block("9447130", SEATTLE, "Seattle", heights(-14, 8)), tide_block("9445133", BANGOR, "Bangor Wharf", heights(-14, 8)))


def pred(tides=HOME_TIDES, currents=HOME_CURRENTS):
    """A predictions.json as the collector writes it."""
    return {"currents": dict(currents), "tides": dict(tides)}


def unreadable(blocks, sid):
    """The same (id, block) pairs with station sid marked as NOAA could not read."""
    return tuple((i, {**st, "status": "unavailable", "error": "HTTPError: 500"}) if i == sid else (i, st) for i, st in blocks)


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
        self.assertEqual(w, {"status": "ok", "station_id": "46120", "name": "46120", "lat": 47.761, "lon": -122.397, "dir_deg": 140.0, "kt": 15.6,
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


class TideByRule(unittest.TestCase):
    """A current outage must not move the origin for the independent tide lookup."""

    def test_nearest_home_tide_is_selected_from_the_original_point(self):
        t = fb.tide_from_pred(pred(), NOW)
        self.assertEqual((t["status"], t["station_id"], t["name"], t["datum"]), ("ok", "9445639", "Kingston, Appletree Cove", "MLLW"))
        self.assertEqual(t["source_url"], "https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?station=9445639")
        self.assertEqual((t["next_high"]["time_utc"], t["next_high"]["height_ft_mllw"]), (iso(NOW + dt.timedelta(hours=4.5)), 11.0))
        self.assertEqual((t["next_low"]["time_utc"], t["next_low"]["height_ft_mllw"]), (iso(NOW + dt.timedelta(hours=1.5)), 2.0))
        self.assertEqual([(e["type"], e["time_utc"]) for e in t["upcoming"]], [("low", iso(NOW + dt.timedelta(hours=1.5))), ("high", iso(NOW + dt.timedelta(hours=4.5))),
                                                                             ("low", iso(NOW + dt.timedelta(hours=7.5)))])

    def test_a_station_noaa_could_not_read_is_skipped_for_the_next_nearest(self):
        t = fb.tide_from_pred(pred(tides=unreadable(HOME_TIDES, "9445639")), NOW)
        self.assertEqual((t["station_id"], t["name"]), ("9447130", "Seattle"), "Reject Bangor across the peninsula and unclassified shoreline points")

    def test_fallback_current_does_not_shift_the_home_tide(self):
        near_west = (tide_block("9440001", (WEST_POINT[0] + 0.02, WEST_POINT[1]), "Near West Point"),)
        t = fb.tide_from_pred(pred(tides=near_west + HOME_TIDES, currents=unreadable(HOME_CURRENTS, "PUG1509")), NOW)
        self.assertEqual((t["station_id"], t["name"]), ("9445639", "Kingston, Appletree Cove"), "Current failure cannot move the selected water")

    def test_with_no_readable_current_station_the_centre_itself_anchors(self):
        at_centre = (tide_block("9440002", (fb.HOME_CENTRE[0] + 0.01, fb.HOME_CENTRE[1]), "At the centre"),)
        currents = unreadable(unreadable(HOME_CURRENTS, "PUG1509"), "PUG1515")
        t = fb.tide_from_pred(pred(tides=at_centre + HOME_TIDES, currents=currents), NOW)
        self.assertEqual(t["station_id"], "9440002")

    def test_nothing_usable_raises_so_the_caller_asks_noaa(self):
        for tides in ((), unreadable(unreadable(unreadable(unreadable(HOME_TIDES, "9445683"), "9445639"), "9447130"), "9445133")):
            with self.subTest(tides=len(tides)), self.assertRaisesRegex(ValueError, "no readable tide station"):
                fb.tide_from_pred(pred(tides=tides), NOW)
        with self.assertRaisesRegex(ValueError, "no readable tide station"):
            fb.tide_from_pred(None, NOW)
        yesterday = (tide_block("9445639", KINGSTON, "Kingston, Appletree Cove", events=tide_events(NOW - dt.timedelta(days=1))),)
        with self.assertRaisesRegex(ValueError, "no upcoming high/low in station 9445639"):
            fb.tide_from_pred(pred(tides=yesterday), NOW)

    def test_a_station_without_a_position_is_never_the_nearest(self):
        nowhere = ("9440003", {**HOME_TIDES[0][1], "lat": None, "lon": None})
        self.assertEqual([sid for sid, _ in fb.tide_stations(dict((nowhere,) + HOME_TIDES), *JEFFERSON_HEAD)], ["9445639", "9447130"])
        self.assertEqual(fb.tide_stations(dict((nowhere,)), *JEFFERSON_HEAD), [])

    def test_no_station_is_named_in_the_file(self):
        self.assertFalse(hasattr(fb, "SEATTLE"), "no station is wired in")
        with open(fb.__file__, encoding="utf-8") as fh:
            source = fh.read()
        self.assertNotIn("9447130", source)
        self.assertIn('out["tide"] = tide_from_pred(pred, now) if pred else tide_from_noaa(now)', source)


    def test_peninsula_and_freshwater_boundaries(self):
        from basin import distance
        import math
        park = (47.738286, -122.649351)
        hood = {"lat": 47.854740, "lon": -122.629417}
        head = {"lat": 47.744469, "lon": -122.468018}
        self.assertAlmostEqual(distance(head, *park, marine_area="10"), 13.58, places=1)
        self.assertTrue(math.isinf(distance(hood, *park, marine_area="10")))
        self.assertTrue(math.isinf(distance(head, *park, marine_area="10", water_type="lake")))
        self.assertTrue(math.isinf(distance(head, 47.62, -122.25)))
        self.assertTrue(math.isinf(distance(head, 48.5, -122.48, marine_area="10")))


class PulseTideByRule(unittest.TestCase):
    """The bar reads a tide curve, so its station is the nearest one to the home water that publishes NOAA's 30-minute
    heights (a subordinate station has none): Seattle by distance here (10.0 nm, Bangor 10.4 nm), not by name."""

    def pulse_tide(self, tides=HOME_TIDES, currents=HOME_CURRENTS):
        return fb.pulse_facts(pred(tides, currents), None, NOW)["tide"]

    def test_the_curve_is_the_nearest_station_that_has_one(self):
        t = self.pulse_tide()
        self.assertEqual((t["status"], t["station_id"], t["name"]), ("ok", "9447130", "Seattle"))
        self.assertEqual(t["series"][0], [iso(NOW - dt.timedelta(hours=fb.CURVE_BEFORE)), 8.0 - 0.5 * 2 * fb.CURVE_BEFORE])
        self.assertEqual(t["series"][-1], [iso(NOW + dt.timedelta(hours=fb.CURVE_AFTER)), 8.0 + 0.5 * 2 * fb.CURVE_AFTER])
        self.assertEqual(len(t["series"]), 2 * (fb.CURVE_BEFORE + fb.CURVE_AFTER) + 1)

    def test_a_nearer_station_with_a_curve_wins(self):
        near = (tide_block("9445000", (JEFFERSON_HEAD[0] + 0.01, JEFFERSON_HEAD[1]), "Near and harmonic", heights(-14, 8)),)
        self.assertEqual(self.pulse_tide(near + HOME_TIDES)["station_id"], "9445000")

    def test_a_curve_that_does_not_reach_now_is_skipped(self):
        stale = (tide_block("9445000", (JEFFERSON_HEAD[0] + 0.01, JEFFERSON_HEAD[1]), "Yesterday's curve", heights(-60, -40)),)
        self.assertEqual(self.pulse_tide(stale + HOME_TIDES)["station_id"], "9447130")
        self.assertEqual(self.pulse_tide(stale + HOME_TIDES[:2]), {"status": "unavailable"}, "no curve anywhere: none is passed on")

    def test_without_a_current_station_the_centre_anchors(self):
        at_centre = (tide_block("9440002", (fb.HOME_CENTRE[0] + 0.01, fb.HOME_CENTRE[1]), "At the centre", heights(-14, 8)),)
        self.assertEqual(self.pulse_tide(at_centre + HOME_TIDES, currents=())["station_id"], "9440002")


class TideWithoutPredictions(unittest.TestCase):
    """With no predictions.json to read, NOAA is asked for the nearest stations of the home water in turn."""

    TIDE_ROWS = (("9445683", "Port Jefferson", *PORT_JEFFERSON, "u", "2026-12-26", "S"), ("9445639", "Kingston, Appletree Cove", *KINGSTON, "u", "2026-12-26", "S"),
                 ("9445133", "Bangor Wharf", *BANGOR, "u", "2026-12-26", "R"), ("9447130", "Seattle", *SEATTLE, "u", "2026-12-26", "R"))

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)

    def tables(self, tide_rows, current_rows):
        paths = {}
        for name, header, rows in (("current_stations.csv", ["spot", "station_id", "station_name", "lat", "lon", "source_url", "as_of"], current_rows),
                                   ("tide_stations.csv", ["station_id", "name", "lat", "lon", "source_url", "as_of", "station_type"], tide_rows)):
            paths[name] = os.path.join(self.tmp.name, name)
            with open(paths[name], "w", newline="", encoding="utf-8") as fh:
                w = csv.writer(fh, lineterminator="\n")
                w.writerow(header)
                w.writerows(rows)
        currents, tides = paths["current_stations.csv"], paths["tide_stations.csv"]
        p = mock.patch.multiple(fb, STATIONS=currents, TIDE_STATIONS=tides)
        p.start()
        self.addCleanup(p.stop)

    @staticmethod
    def noaa_answer(sid):
        rows = [{"t": "2026-12-26 00:09", "v": "12.0", "type": "H"}, {"t": "2026-12-26 06:09", "v": "2.0", "type": "L"}]
        return {"predictions": rows}, f"https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?station={sid}"

    def test_noaa_is_asked_for_the_nearest_stations_in_turn_until_one_answers(self):
        currents = (("Jefferson Head", "PUG1509", "Point Jefferson, East of", *JEFFERSON_HEAD, "u", "2026-12-23"),
                    ("West Point", "PUG1515", "West Point, West of", *WEST_POINT, "u", "2026-12-23"))
        self.tables(self.TIDE_ROWS, currents)

        def noaa(params):
            if params["station"] == "9445639":
                raise ValueError("NOAA error")
            return self.noaa_answer(params["station"])
        with mock.patch.object(fb, "noaa", side_effect=noaa) as asked:
            t = fb.tide_from_noaa(NOW)
        self.assertEqual([c.args[0]["station"] for c in asked.call_args_list], ["9445639", "9447130"], "Both in the opening basin and within 25 km of the original point")
        self.assertEqual((t["station_id"], t["name"], t["next_high"]["height_ft_mllw"]), ("9447130", "Seattle", 12.0))
        self.assertEqual(t["source_url"], "https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?station=9447130")
        self.assertEqual(asked.call_args_list[0].args[0]["interval"], "hilo")

    def test_no_more_than_three_are_asked_and_none_answering_raises_naming_them(self):
        self.tables(self.TIDE_ROWS, ())
        with mock.patch.object(fb, "noaa", side_effect=ValueError("No Predictions data was found")) as asked:
            with self.assertRaisesRegex(ValueError, "9445639.*9447130"):
                fb.tide_from_noaa(NOW)
        self.assertEqual([c.args[0]["station"] for c in asked.call_args_list], ["9445639", "9447130"], "from the centre itself with no current-station table")

    def test_no_table_at_all_is_a_failure_not_a_guess(self):
        nowhere = os.path.join(self.tmp.name, "none.csv")
        p = mock.patch.multiple(fb, STATIONS=nowhere, TIDE_STATIONS=nowhere)
        p.start()
        self.addCleanup(p.stop)
        with mock.patch.object(fb, "noaa") as asked, self.assertRaisesRegex(ValueError, "has no station"):
            fb.tide_from_noaa(NOW)
        asked.assert_not_called()


if __name__ == "__main__":
    unittest.main()
