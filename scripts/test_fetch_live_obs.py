#!/usr/bin/env python3
"""Unit tests for scripts/fetch_live_obs.py: the wind feed states its freshness window, a reading keeps its own
time, and a station that cannot be read is written unavailable with its error. No network."""
import datetime as dt
import io
import json
import os
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fetch_live_obs as flo

# NDBC realtime2 layout: a comment header, a units row, then the newest row first.
HEADER = "#YY  MM  DD  hh  mm WDIR WSPD GST  WVHT   DPD   APD MWD  PRES  PTDY  ATMP  WTMP  DEWP  VIS  TIDE  \n" \
         "#yr  mo dy   hr  mn degT  m/s  m/s     m   sec   sec degT  hPa  hPa  degC  degC  degC  nmi    m   \n"


def row(day, hh, mm, wdir, wspd, gst, wtmp="MM"):
    return f"2026 12  {day:02d}  {hh:02d}  {mm:02d}  {wdir}  {wspd} {gst}   MM    MM    MM  MM 1015.1   MM   6.4   {wtmp}   MM   MM    MM\n"


def feed(*rows):
    class Reply:
        def __enter__(self):
            return self

        def __exit__(self, *exc):
            return False

        def read(self):
            return (HEADER + "".join(rows)).encode("utf-8")

    return Reply()


class LiveObs(unittest.TestCase):
    @staticmethod
    def reply(answers):
        def urlopen(req, timeout):
            answer = answers[req.full_url.rsplit("/", 1)[-1]]
            if isinstance(answer, BaseException):
                raise answer
            return answer
        return urlopen

    def run_main(self, stations, answers):
        """Run main() against a stations table and one fake NDBC reply per station; return the file it wrote."""
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        stations_csv = os.path.join(tmp.name, "live_stations.csv")
        out = os.path.join(tmp.name, "live_obs.json")
        with open(stations_csv, "w", encoding="utf-8", newline="") as fh:
            fh.write("station_id,source,name,lat,lon,source_url,as_of\n")
            for sid, name in stations:
                fh.write(f"{sid},ndbc,{name},47.662,-122.435,https://www.ndbc.noaa.gov/data/realtime2/{sid}.txt,2026-12-23\n")
        with mock.patch.object(flo, "STATIONS", stations_csv), mock.patch.object(flo, "OUT", out), \
                mock.patch.object(flo.urllib.request, "urlopen", self.reply(answers)), redirect_stdout(io.StringIO()) as said:
            self.assertEqual(flo.main(), 0, said.getvalue())
        with open(out, encoding="utf-8") as fh:
            return json.load(fh)

    def test_the_feed_states_its_window_and_a_reading_keeps_its_own_time(self):
        out = self.run_main([("WPOW1", "West Point WA (C-MAN)")], {"WPOW1.txt": feed(row(25, 20, 30, 180, "9.8", "11.3"), row(25, 20, 0, 170, "9.3", "10.8"))})
        self.assertEqual(out["stale_after_h"], flo.STALE_AFTER_H)
        self.assertEqual(out["stale_after_h"], 2)
        w = out["stations"]["WPOW1"]
        self.assertEqual(w["status"], "ok")
        self.assertEqual(w["observed_utc"], "2026-12-25T20:30:00Z", "the row's own time, from its newest line, never the clock")
        self.assertEqual(w["wind_kt"], 19.0, "9.8 m/s in knots, to one decimal")
        self.assertEqual(w["gust_kt"], 22.0)
        self.assertEqual((w["wind_dir_deg"], w["name"], w["lat"], w["lon"]), (180.0, "West Point WA (C-MAN)", 47.662, -122.435))
        self.assertTrue(w["source_url"].endswith("/WPOW1.txt"))

    def test_an_old_row_is_written_with_its_own_time_and_status_ok_the_readers_apply_the_window(self):
        # Neah Bay (46087) on 2026-12-25: its newest row was 27 h old. The collector rewrites nothing.
        out = self.run_main([("46087", "Neah Bay")], {"46087.txt": feed(row(24, 18, 0, 70, "4.0", "6.0", "9.8"))})
        s = out["stations"]["46087"]
        self.assertEqual((s["status"], s["observed_utc"], s["wind_kt"], s["water_temp_c"]), ("ok", "2026-12-24T18:00:00Z", 7.8, 9.8))
        self.assertIn("stale_after_h", out, "so a reader can tell that reading is stale")

    def test_a_station_with_no_wind_row_is_unavailable_with_its_error_never_a_value(self):
        out = self.run_main([("BAD1", "Broken")], {"BAD1.txt": feed(row(25, 20, 30, 999, "MM", "MM"))})
        s = out["stations"]["BAD1"]
        self.assertEqual(s["status"], "unavailable")
        self.assertRegex(s["error"], r"no recent wind observation rows")
        self.assertNotIn("wind_kt", s)
        self.assertNotIn("observed_utc", s)
        self.assertEqual(s["name"], "Broken", "the station is still named, so the map can say which one is out")

    def test_a_station_that_cannot_be_read_is_unavailable_with_its_error(self):
        out = self.run_main([("DOWN1", "Down")], {"DOWN1.txt": OSError("connection reset")})
        s = out["stations"]["DOWN1"]
        self.assertEqual(s["status"], "unavailable")
        self.assertRegex(s["error"], r"^OSError: connection reset")
        self.assertNotIn("wind_kt", s)
        self.assertEqual(out["stale_after_h"], flo.STALE_AFTER_H, "one station down does not take the window away")

    def test_m_s_to_knots_is_the_only_conversion_and_gusts_stay_optional(self):
        r = mock.Mock()
        r.__enter__ = mock.Mock(return_value=r)
        r.__exit__ = mock.Mock(return_value=False)
        r.read.return_value = (HEADER + row(25, 19, 50, 140, "8.0", "MM")).encode("utf-8")
        with mock.patch.object(flo.urllib.request, "urlopen", return_value=r):
            s = flo.read_ndbc("46120")
        self.assertEqual((s["wind_kt"], s["gust_kt"], s["wind_dir_deg"]), (15.6, None, 140.0), "Point Wells on 2026-12-25 19:50Z, as the live file has it")


if __name__ == "__main__":
    unittest.main()
