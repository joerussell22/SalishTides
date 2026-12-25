#!/usr/bin/env python3
"""Tests for scripts/feed_guard.py and the collectors that use it: a broken feed number fails that station closed,
and no collector can write NaN or Infinity. No network."""
import io
import json
import math
import os
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import feed_guard as fg
import fetch_live_obs as lo
import fetch_predictions as fp
import fetch_water_temp as wt


class Guard(unittest.TestCase):
    def test_real_numbers_pass(self):
        self.assertEqual(fg.num("9.12", "tide_ft_mllw"), 9.12)
        self.assertEqual(fg.num(-2.4, "tide_ft_mllw"), -2.4)
        self.assertEqual(fg.num("-4.51", "current_kt"), -4.51)
        self.assertEqual(fg.num(0, "wind_kt"), 0.0)
        self.assertIsNone(fg.opt(None, "direction_deg"))

    def test_broken_numbers_raise(self):
        for v, kind in [("500", "tide_ft_mllw"), ("NaN", "tide_ft_mllw"), ("inf", "current_kt"), ("1e309", "current_kt"),
                        ("-Infinity", "water_temp_c"), ("999.0", "water_temp_c"), ("abc", "wind_kt"), ("", "wind_kt"),
                        (None, "wind_kt"), (True, "wind_kt"), ({}, "wind_kt"), ("400", "direction_deg"), ("-1", "wind_kt")]:
            with self.assertRaises(fg.FeedValueError, msg=f"{v!r} {kind}"):
                fg.num(v, kind)

    def test_dump_refuses_nan_and_infinity(self):
        for bad in (math.nan, math.inf, -math.inf):
            with self.assertRaises(ValueError):
                fg.dump({"v": bad}, io.StringIO())
            with self.assertRaises(ValueError):
                fg.dumps({"v": bad})
        buf = io.StringIO()
        fg.dump({"v": 1.5}, buf)
        self.assertEqual(json.loads(buf.getvalue()), {"v": 1.5})


def pred_answer(params, tide_v="9.1", cur_v="1.2"):
    if params["product"] == "currents_predictions":
        rows = [{"Type": "slack", "Time": "2026-12-25 04:10", "Velocity_Major": 0, "Depth": "19", "meanFloodDir": 217, "meanEbbDir": 31},
                {"Type": "flood", "Time": "2026-12-25 06:00", "Velocity_Major": cur_v, "Depth": "19", "meanFloodDir": 217, "meanEbbDir": 31}]
        return {"current_predictions": {"cp": rows}}, "https://api.tidesandcurrents.noaa.gov/x"
    if params.get("interval") == "hilo":
        return {"predictions": [{"t": "2026-12-25 03:19", "v": tide_v, "type": "H"}, {"t": "2026-12-25 09:40", "v": "-1.2", "type": "L"}]}, "u"
    return {"predictions": [{"t": "2026-12-25 03:00", "v": tide_v}, {"t": "2026-12-25 03:30", "v": "8.8"}]}, "u"


class Predictions(unittest.TestCase):
    def run_main(self, answer):
        with tempfile.TemporaryDirectory() as d:
            out = os.path.join(d, "predictions.json")
            with mock.patch.object(fp, "OUT", out), mock.patch.object(fp, "get", side_effect=answer), mock.patch.object(fp.time, "sleep"):
                fp.main()
            with open(out, encoding="utf-8") as fh:
                return json.loads(fh.read(), parse_constant=lambda c: self.fail(f"non-JSON constant {c} written"))

    def test_good_answers_are_ok(self):
        doc = self.run_main(pred_answer)
        self.assertTrue(doc["tides"] and all(v["status"] == "ok" for v in doc["tides"].values()))
        self.assertTrue(doc["currents"] and all(v["status"] == "ok" for v in doc["currents"].values()))

    def test_a_500_ft_tide_marks_the_station_unavailable(self):
        doc = self.run_main(lambda p: pred_answer(p, tide_v="500"))
        for v in doc["tides"].values():
            self.assertEqual(v["status"], "unavailable")
            self.assertIn("tide_ft_mllw", v["error"])
            self.assertNotIn("events", v)

    def test_nan_and_infinite_currents_never_reach_the_file(self):
        for bad in ("NaN", "Infinity", "1e309"):
            doc = self.run_main(lambda p, b=bad: pred_answer(p, cur_v=b))
            self.assertTrue(all(v["status"] == "unavailable" for v in doc["currents"].values()), bad)


NDBC = "#YY  MM DD hh mm WDIR WSPD GST  WVHT   DPD   APD MWD   PRES  ATMP  WTMP  DEWP  VIS PTDY  TIDE\n" \
       "#yr  mo dy hr mn degT m/s  m/s     m   sec   sec degT   hPa  degC  degC  degC  nmi  hPa    ft\n" \
       "2026 12 25 21 00 {wdir} {wspd} {gst} MM MM MM MM {pres} 7.1 {wtmp} MM MM MM MM\n"


class Response(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


class LiveObs(unittest.TestCase):
    def read(self, **kw):
        row = dict(wdir="200", wspd="5.0", gst="7.0", pres="1012.3", wtmp="8.4")
        row.update(kw)
        with mock.patch.object(lo.urllib.request, "urlopen", return_value=Response(NDBC.format(**row).encode())):
            return lo.read_ndbc("WPOW1")

    def test_good_row(self):
        r = self.read()
        self.assertEqual((r["status"], r["wind_kt"], r["wind_dir_deg"]), ("ok", 9.7, 200.0))

    def test_missing_mm_stays_none(self):
        self.assertIsNone(self.read(gst="MM", wtmp="MM")["gust_kt"])

    def test_broken_numbers_raise(self):
        for kw in ({"wspd": "999"}, {"wdir": "720"}, {"pres": "9999.0"}, {"wtmp": "NaN"}, {"gst": "inf"}):
            with self.assertRaises(ValueError, msg=str(kw)):
                self.read(**kw)


class WaterTemp(unittest.TestCase):
    def test_a_coops_point_out_of_range_raises(self):
        body = json.dumps({"data": [{"t": "2026-12-25 20:00", "v": "8.1"}, {"t": "2026-12-25 21:00", "v": "99.9"}]})
        with mock.patch.object(wt, "get_text", return_value=body):
            with self.assertRaises(ValueError):
                wt.read_coops("9447130", __import__("datetime").datetime(2026, 12, 25, 22, tzinfo=__import__("datetime").timezone.utc))


if __name__ == "__main__":
    unittest.main()
