#!/usr/bin/env python3
"""Unit tests for scripts/fetch_lake_profiles.py (county profile file, full-depth pick, thermal line)."""
import datetime as dt
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fetch_lake_profiles as fl

HEADER = ("Date\tDepth (m)\tTemperature (°C)\tSpecific Conductance (µS/cm)\tDO Concentration (mg/l)\tDO Saturation (%)\t"
          "pH\tChlorophyll (µg/l)\tTurbidity (NTU)\tPhycocyanin (µg/l)\tProvisional\tEnd Check Condition\t"
          "ParametersOutOfRange\tSonde\tProfile Number")
DAY = dt.timedelta(seconds=84)  # the buoy descends about 1 m in 84 s


def stamp(t):
    return f"{t.month}/{t.day}/{t.year} {t.hour % 12 or 12}:{t:%M:%S} {'AM' if t.hour < 12 else 'PM'}"


def rows(hour, profile, num, day=15):
    """Rows of one cast started at 8/<day>/2026 <hour> PST; profile is {depth_m: temp_c}."""
    start = dt.datetime(2026, 8, day, hour, 3, tzinfo=fl.PST)
    return ["\t".join([stamp(start + i * DAY), str(m), str(c), "109", "9", "104", "8.1", "3", "0.5", "0.2", "No",
                       "DO (Good); Temperature (N/A);", "pH;" if m == 20 else "", "William", num])
            for i, (m, c) in enumerate(profile.items())]


def august(deepest=54):
    """A stratified lake: 23 °C to 9 m, a straight drop to 14 °C at 13 m, then easing to 8.4 °C."""
    return {m: (23.0 if m <= 9 else 23.0 - 2.25 * (m - 9) if m <= 13 else 14.0 - 5.6 * (m - 13) / 41)
            for m in range(1, deepest + 1)}


def file(*casts):
    return "\n".join(["Warning: The record count exceeds limit prior to MS Excel 2007.", HEADER] + [r for c in casts for r in c])


class TestFetchLakeProfiles(unittest.TestCase):
    def test_thermal_line_of_a_stratified_cast(self):
        z = list(august())
        line = fl.thermal(z, [august()[m] for m in z])
        self.assertEqual(line["steepest_ft"], 36.1)      # 11 m
        self.assertEqual(line["drop_f_per_ft"], 1.23)    # 2.25 °C per m
        self.assertEqual(line["band_ft"], [33, 151])     # 10 m to 46 m
        self.assertEqual((line["above_f"], line["below_f"]), (73.4, 57.2))

    def test_mixed_lake_and_short_cast_have_no_line(self):
        z = list(august())
        self.assertIsNone(fl.thermal(z, [9.5] * len(z)))
        self.assertIsNone(fl.thermal(z[:6], [20.0] * 6))

    def test_latest_full_depth_cast_wins_and_times_become_utc(self):
        text = file(rows(0, august(), "1"), rows(4, {m: c * 0.5 for m, c in august().items()}, "2"),
                    rows(8, dict(list(august().items())[:12]), "3"))
        rec = fl.lake_record(text, "8/15/2026 8:03:00 AM")
        self.assertEqual(rec["observed_utc"], "2026-08-15T12:03:00Z")  # the 04:03 PST cast, not the 12 m one
        self.assertEqual((len(rec["profile"]), rec["bottom_ft"]), (54, 177))
        self.assertEqual((rec["surface_f"], rec["bottom_f"]), (52.7, 39.6))  # the 04:03 cast at half temps
        self.assertEqual(rec["layer"]["steepest_ft"], 36.1)
        self.assertEqual(rec["range_24h_ft"], [36.1, 36.1])
        self.assertTrue(rec["behind"])  # the county page names the 08:03 cast, still descending
        self.assertFalse(fl.lake_record(text, "8/15/2026 4:03:00 AM")["behind"])

    def test_newer_complete_cast_wins_across_washington_stop_counts(self):
        now = dt.datetime(2026, 8, 16, tzinfo=dt.timezone.utc)
        for counts in ((55, 54, 54), (54, 54, 55)):
            text = file(*(rows(4 * i, august(n), str(i + 1)) for i, n in enumerate(counts)))
            rec = fl.lake_record(text, "8/15/2026 8:03:00 AM", "Washington", now)
            self.assertEqual(rec["observed_utc"], "2026-08-15T16:03:00Z")
            self.assertEqual(len(rec["profile"]), counts[-1])
            self.assertFalse(rec["behind"])
            self.assertEqual(rec["range_24h_ft"], [36.1, 36.1])

    def test_a_cast_still_descending_is_looked_at_again_at_most_once_an_hour(self):
        import json
        import tempfile
        files = {name: file(rows(0, august(m), "1"), rows(8, august(12), "3"))
                 for name, m in (("Washington", 54), ("Sammamish", 25))}
        calls, saved = [], {k: getattr(fl, k) for k in ("OUT", "latest_cast", "download")}
        with tempfile.TemporaryDirectory() as tmp:
            try:
                fl.OUT = os.path.join(tmp, "lake_profiles.json")
                fl.latest_cast = lambda buoy: "8/15/2026 8:03:00 AM"  # names the 12 m cast on both lakes
                fl.download = lambda *a: calls.append(a) or files[a[0]]
                fl.main()
                fl.main()
                self.assertEqual(len(calls), 2)  # one download per lake on the first run; the next run waits
                with open(fl.OUT, encoding="utf-8") as stream:
                    ages = json.load(stream)
                for lake in ages["lakes"].values():
                    lake["checked_utc"] = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(hours=2)).isoformat()
                with open(fl.OUT, "w", encoding="utf-8") as stream:
                    json.dump(ages, stream)
                fl.main()
                self.assertEqual(len(calls), 4)  # an hour has passed: look again
                for lake in ages["lakes"].values():
                    lake["behind"] = False
                with open(fl.OUT, "w", encoding="utf-8") as stream:
                    json.dump(ages, stream)
                fl.main()
                self.assertEqual(len(calls), 4)  # same complete cast: never download again
            finally:
                for k, v in saved.items():
                    setattr(fl, k, v)

    def test_warning_line_and_flagged_rows_are_handled(self):
        bad = "8/15/2026 12:03:00 AM\t5\t99\t109\t9\t104\t8.1\t3\t0.5\t0.2\tNo\t\tTemperature;pH;\tWilliam\t9"
        casts = fl.parse_profiles("\n".join([HEADER, bad] + rows(0, dict(list(august().items())[:10]), "9")))
        self.assertEqual([p[0] for p in casts[0]["pts"]], list(range(1, 11)))  # the 99 °C row is dropped

    def test_a_cast_that_runs_past_midnight_stays_one_cast(self):
        casts = fl.parse_profiles(file(rows(23, august(), "7")))
        self.assertEqual((len(casts), len(casts[0]["pts"])), (1, 54))
        self.assertEqual(casts[0]["start"], dt.datetime(2026, 8, 16, 7, 3, tzinfo=dt.timezone.utc))

    def test_county_error_page_fails_closed(self):
        with self.assertRaisesRegex(ValueError, "no table header"):
            fl.parse_profiles("<html><title>Lake Buoy Error</title></html>")

    def test_per_buoy_coverage_and_missing_samples(self):
        for buoy, count in (("Washington", 54), ("Washington", 55), ("Sammamish", 25)):
            profile = {m + (0.12 if m % 2 else -0.06): t for m, t in august(count).items()}
            rec = fl.lake_record(file(rows(0, profile, "1")), "", buoy)
            self.assertEqual(len(rec["profile"]), count)
            self.assertIsNotNone(rec["layer"])
            for bad in (august(1), august(count - 2), august(54 if count == 25 else 25),
                        {m: c for m, c in august(count).items() if m != 11},
                        {m + (0.4 if m == 8 else -0.4): c for m, c in august(count).items()}):
                with self.subTest(buoy=buoy, n=len(bad)), self.assertRaises(ValueError):
                    fl.lake_record(file(rows(0, bad, "1")), "", buoy)

    def test_missing_or_nonfinite_fields(self):
        for bad in ("NaN", "inf", "-Infinity", "1e309", "999", ""):
            for col in (1, 2):
                cast = rows(0, august(), "1")
                fields = cast[10].split("\t")
                fields[col] = bad
                cast[10] = "\t".join(fields)
                with self.subTest(value=bad, col=col), self.assertRaises(ValueError):
                    fl.lake_record(file(cast), "")
        cast = rows(0, august(), "1")
        cast[0] = cast[0].replace("\t109\t9\t", "\t109\tNaN\t")
        self.assertIsNone(fl.lake_record(file(cast), "")["profile"][0][2])

    def test_no_reversed_band_or_gap_spanning_gradient(self):
        z = list(range(1, 26))
        self.assertIsNone(fl.thermal(z, [10] * 5 + [8.8] * 20))
        self.assertIsNone(fl.thermal(z[:8] + z[10:], [17] * 8 + [9] * 15))
        # Deliberately irregular depths around a ramp. Endpoints are exactly 9 and
        # 13 m, not samples 8.8 and 13.2 m. Linear interpolation gives 1.9 C/m.
        z = [1, 2, 3, 4, 5, 6, 7, 8, 8.8, 9.8, 11, 12.2, 13.2, 14, 15]
        t = [20] * 9 + [19, 16, 13, 12, 12, 12]
        line = fl.thermal(z, t)
        self.assertEqual(line["steepest_ft"], 36.1)
        self.assertEqual(line["drop_f_per_ft"], round(1.9 * 1.8 / fl.FT, 2))

    def test_future_cast_and_cache_never_win(self):
        now = dt.datetime(2026, 8, 15, 4, 30, tzinfo=fl.PST)
        text = file(rows(0, august(), "1"), rows(4, august(), "2"), rows(8, august(), "3"))
        rec = fl.lake_record(text, "8/15/2026 4:03:00 AM", now=now)
        self.assertEqual(rec["observed_utc"], "2026-08-15T08:03:00Z")
        self.assertTrue(rec["behind"])
        with self.assertRaises(ValueError):
            fl.lake_record(text, "8/15/2026 8:03:00 AM", now=now)
        cached = {**rec, "buoy": "Washington", "checked_utc": now.isoformat()}
        self.assertTrue(fl.reusable(cached, "Washington", now))
        for change in ({"observed_utc": "2999-01-01T00:00:00Z"}, {"profile_version": 1}, {"profile_version": 2},
                       {"profile": rec["profile"][:1]}, {"checked_utc": "invalid"},
                       {"surface_f": float("nan")}):
            self.assertFalse(fl.reusable({**cached, **change}, "Washington", now))


if __name__ == "__main__":
    unittest.main()
