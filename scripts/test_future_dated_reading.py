#!/usr/bin/env python3
"""Unit tests for one rule, in the three collectors that read observations: a reading dated after the clock that read it is
not a reading. A station's clock can run ahead; before this rule such a row was the station's reading, and the page
worked out its age as "now minus the reading's time", which is never too old. No network.
Run: python3 scripts/test_future_dated_reading.py
"""
import datetime as dt
import json
import os
import sys
import unittest
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fetch_live_obs as flo
import fetch_rivers as fr
import fetch_water_temp as fwt

NOW = dt.datetime(2026, 12, 26, 4, 0, tzinfo=dt.timezone.utc)
# NDBC realtime2 layout: a comment header, a units row, then the newest row first.
HEADER = "#YY  MM  DD  hh  mm WDIR WSPD GST  WVHT   DPD   APD MWD  PRES  PTDY  ATMP  WTMP  DEWP  VIS  TIDE  \n" \
         "#yr  mo dy   hr  mn degT  m/s  m/s     m   sec   sec degT  hPa  hPa  degC  degC  degC  nmi    m   \n"


def row(day, hh, mm, wdir, wspd, gst, wtmp="MM"):
    return f"2026 12  {day:02d}  {hh:02d}  {mm:02d}  {wdir}  {wspd} {gst}   MM    MM    MM  MM 1015.1   MM   6.4   {wtmp}   MM   MM    MM\n"


def reply(text):
    class Reply:
        def __enter__(self):
            return self

        def __exit__(self, *exc):
            return False

        def read(self):
            return text.encode("utf-8")
    return Reply()


def usgs(*rows):
    """USGS instantaneous values as it prints them: one gauge, discharge (00060)."""
    values = [{"dateTime": when, "value": val, "qualifiers": ["P"]} for when, val in rows]
    doc = {"value": {"timeSeries": [{"sourceInfo": {"siteCode": [{"value": "14144700"}]},
                                     "variable": {"variableCode": [{"value": "00060"}]},
                                     "values": [{"value": values}]}]}}
    return json.dumps(doc)


class Wind(unittest.TestCase):
    def read(self, *rows):
        with mock.patch.object(flo.urllib.request, "urlopen", return_value=reply(HEADER + "".join(rows))):
            return flo.read_ndbc("WPOW1", NOW)

    def test_rows_dated_after_the_clock_are_passed_over_for_the_next_one(self):
        s = self.read(row(26, 9, 0, 180, "9.8", "11.3"), row(26, 8, 50, 180, "9.8", "11.3"), row(26, 3, 50, 170, "9.3", "10.8", "9.1"))
        self.assertEqual((s["status"], s["observed_utc"], s["wind_kt"], s["water_temp_c"]), ("ok", "2026-12-26T03:50:00Z", 18.1, 9.1))

    def test_a_row_dated_on_the_clock_is_a_reading(self):
        s = self.read(row(26, 4, 0, 180, "9.8", "11.3"))
        self.assertEqual(s["observed_utc"], "2026-12-26T04:00:00Z")

    def test_only_rows_dated_after_the_clock_is_unavailable_and_says_why(self):
        with self.assertRaises(ValueError) as caught:
            self.read(row(26, 9, 0, 180, "9.8", "11.3"), row(26, 8, 50, 180, "9.8", "11.3"))
        self.assertEqual(str(caught.exception), "no recent wind observation rows; 2 are dated after the clock that read them")

    def test_without_a_clock_the_collector_s_owns_is_used(self):
        with mock.patch.object(flo.urllib.request, "urlopen", return_value=reply(HEADER + row(26, 3, 50, 170, "9.3", "10.8"))):
            s = flo.read_ndbc("WPOW1")
        self.assertEqual(s["observed_utc"], "2026-12-26T03:50:00Z")


class WaterTemperature(unittest.TestCase):
    def test_ndbc_rows_dated_after_the_clock_are_left_out(self):
        text = HEADER + row(26, 9, 0, 180, "9.8", "11.3", "9.9") + row(26, 3, 50, 170, "9.3", "10.8", "9.1")
        with mock.patch.object(fwt, "get_text", return_value=text):
            pts, _ = fwt.read_ndbc("46088", NOW)
        self.assertEqual([(t.isoformat(), v) for t, v in pts], [("2026-12-26T03:50:00+00:00", 9.1)])

    def test_coops_points_dated_after_the_clock_are_left_out(self):
        data = json.dumps({"data": [{"t": "2026-12-25 03:00", "v": "8.0"}, {"t": "2026-12-26 03:00", "v": "8.9"}, {"t": "2026-12-26 05:00", "v": "9.9"}]})  # oldest first, as CO-OPS answers
        with mock.patch.object(fwt, "get_text", return_value=data):
            pts, _ = fwt.read_coops("9446482", NOW)
        self.assertEqual([t.isoformat() for t, _ in pts], ["2026-12-25T03:00:00+00:00", "2026-12-26T03:00:00+00:00"])


class Rivers(unittest.TestCase):
    def test_readings_dated_after_the_clock_are_not_in_the_series(self):
        body = usgs(("2026-12-25T19:55:00.000-08:00", "139000"), ("2026-12-25T19:56:00.000-08:00", "139100"),
                    ("2026-12-25T20:05:00.000-08:00", "999999"), ("2026-12-25T20:30:00.000-08:00", "888888"))
        with mock.patch.object(fr.urllib.request, "urlopen", return_value=reply(body)):
            series, _ = fr.fetch(["14144700"], NOW)
        pts = series[("14144700", "00060")]
        self.assertEqual([(t.isoformat(), v) for t, v, _ in pts], [("2026-12-26T03:55:00+00:00", 139000.0), ("2026-12-26T03:56:00+00:00", 139100.0)],
                         "20:05 and 20:30 Pacific are 04:05 and 04:30Z: after the 04:00Z clock")

    def test_a_reading_that_cannot_be_dated_is_not_a_reading_either(self):
        body = usgs(("2026-12-25T19:55:00.000-08:00", "139000"), ("not a date", "139100"), ("", "139200"))
        with mock.patch.object(fr.urllib.request, "urlopen", return_value=reply(body)):
            series, _ = fr.fetch(["14144700"], NOW)
        self.assertEqual([v for _, v, _ in series[("14144700", "00060")]], [139000.0])


if __name__ == "__main__":
    unittest.main()
