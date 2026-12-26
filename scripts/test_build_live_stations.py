#!/usr/bin/env python3
"""Unit tests for scripts/build_live_stations.py and the gate check_data.py holds its table to: the wind station table is
every NDBC station within range of a place that reports wind, plus the stations it already had; the probe reads NDBC's
real-time file and fails closed. No network.
Run: python3 scripts/test_build_live_stations.py
"""
import contextlib
import io
import json
import os
import shutil
import sys
import tempfile
import unittest
import urllib.error
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_live_stations as bl
import check_data as cd

AS_OF = "2026-12-26"
# Lines of NDBC's station_table.txt as it prints them (https://www.ndbc.noaa.gov/data/stations/station_table.txt).
TABLE = """# STATION_ID | OWNER | TTYPE | HULL | NAME | PAYLOAD | LOCATION | TIMEZONE | FORECAST | NOTE
#
wpow1|N|C-MAN Station||West Point, WA||47.662 N 122.435 W (47&#176;39'43" N 122&#176;26'6" W)|C| |
bmtw1|PT|Water Level Observation Network||9445958 - Bremerton, WA||47.562 N 122.626 W (47&#176;33'43" N 122&#176;37'34" W)|| |
tcmw1|PT|Water Level Observation Network||9446482 - Tacoma Met, WA||47.276 N 122.418 W (47&#176;16'34" N 122&#176;25'4" W)|| |
ebaw1|O|Water Level Observation Network||9446484 - East Bay, WA||47.900 N 122.600 W (47&#176;54'0" N 122&#176;36'0" W)|| |
frdw1|O|Water Level Observation Network||9449880 - Friday Harbor, WA||48.545 N 123.012 W (48&#176;32'42" N 123&#176;0'43" W)|| |
46087|N|3-meter discus buoy w/ seal cage||Neah Bay - 6 NM North of Cape Flattery||48.493 N 124.727 W (48&#176;29'35" N 124&#176;43'37" W)|| |
46129|N|fixed buoy||A buoy with no position|||||
x1|N|short||An id too short||47.700 N 122.400 W (47&#176;42'0" N 122&#176;24'0" W)|| |
"""
TWANOH = {"id": "46123", "owner": "WA", "name": "Twanoh - Hood Canal, WA (U of Wash)", "lat": 47.375, "lon": -123.008}
# Places: Port Orchard (3.10 nm from Bremerton), Hoodsport (4.81 nm from Twanoh), Tacoma (1.72 nm from Tacoma Met),
# Friday Harbor town (0.55 nm from Friday Harbor). Port Orchard is 12.39 nm from West Point; Hoodsport 31.35 nm.
PORT_ORCHARD, HOODSPORT, TACOMA, FRIDAY_HARBOR = (47.512, -122.645), (47.412, -123.113), (47.253, -122.443), (48.536, -123.015)
# NDBC's real-time files as it prints them: newest row first, MM where a sensor is missing.
WIND = """#YY  MM DD hh mm WDIR WSPD GST  WVHT   DPD   APD MWD  PRES  ATMP  WTMP  DEWP  VIS  TIDE
#yr  mo dy hr mn degT m/s  m/s     m   sec   sec degT  hpa  degC  degC  degC  nmi    ft
2026 12 26 04 18  150   3.1  4.1   MM    MM    MM  MM 1017.1   4.5   8.9    MM   MM    MM
2026 12 26 04 12  150   3.3  4.1   MM    MM    MM  MM 1017.1   4.5   8.9    MM   MM    MM
"""
NO_WIND = """#YY  MM DD hh mm WDIR WSPD GST  PRES  ATMP  WTMP
#yr  mo dy hr mn degT m/s  m/s  hpa  degC  degC
2026 12 26 04 00  MM    MM   MM  1017.1   4.5   8.9
2026 12 26 03 54  MM    MM   MM  1017.1   4.5   8.9
"""
WIND_ONE_ROW = NO_WIND.replace("2026 12 26 04 00  MM    MM   MM", "2026 12 26 04 00  150   3.1  4.1")
NO_WIND_COLUMN = """#YY  MM DD hh mm  PRES  ATMP  WTMP
#yr  mo dy hr mn  hpa  degC  degC
2026 12 26 04 00  1017.1   4.5   8.9
"""


def geo(*points):
    return {"type": "FeatureCollection", "features": [
        {"type": "Feature", "properties": {"name": "P%d" % i, "kind": "launch"}, "geometry": {"type": "Point", "coordinates": [lon, lat]}} for i, (lat, lon) in enumerate(points)]}


class NoPause:
    """The probe's pauses: the pause after every answer is dropped, and throttle waits are whatever the test says."""

    def __init__(self, waits=()):
        self.waits = waits

    def __enter__(self):
        self.old = bl.REQUEST_GAP_S, bl.THROTTLE_WAITS_S
        bl.REQUEST_GAP_S, bl.THROTTLE_WAITS_S = 0, self.waits
        return self

    def __exit__(self, *exc):
        bl.REQUEST_GAP_S, bl.THROTTLE_WAITS_S = self.old


class Parse(unittest.TestCase):
    def test_station_table_lines(self):
        st = bl.parse_station_table(TABLE)
        self.assertEqual([s["id"] for s in st], ["WPOW1", "BMTW1", "TCMW1", "EBAW1", "FRDW1", "46087"], "ids in capitals, as NDBC names its files")
        w = st[0]
        self.assertEqual((w["owner"], w["name"], w["lat"], w["lon"]), ("N", "West Point, WA", 47.662, -122.435))
        self.assertEqual((st[1]["name"], st[1]["lat"], st[1]["lon"]), ("9445958 - Bremerton, WA", 47.562, -122.626))
        self.assertEqual(st[-1]["id"], "46087", "a numbered buoy keeps its number")

    def test_south_and_east_are_negative(self):
        st = bl.parse_station_table("siss1|N|x||South||47.662 S 122.435 E (…)||\n")
        self.assertEqual((st[0]["lat"], st[0]["lon"]), (-47.662, 122.435))

    def test_place_points_are_the_named_point_places(self):
        fc = geo(PORT_ORCHARD, HOODSPORT)
        fc["features"].append({"type": "Feature", "properties": {"name": "No position"}, "geometry": {"type": "Point", "coordinates": []}})
        fc["features"].append({"type": "Feature", "properties": {"name": "A line"}, "geometry": {"type": "LineString", "coordinates": [[-122.6, 47.5], [-122.7, 47.6]]}})
        fc["features"].append({"type": "Feature", "properties": {}, "geometry": {"type": "Point", "coordinates": [-122.6, 47.5]}})
        self.assertEqual(bl.place_points(fc), [PORT_ORCHARD, HOODSPORT])

    def test_distance_is_the_page_s(self):
        self.assertAlmostEqual(bl.nm(PORT_ORCHARD, (47.562, -122.626)), 3.097, places=2)
        self.assertAlmostEqual(bl.nm(HOODSPORT, (47.375, -123.008)), 4.807, places=2)
        self.assertAlmostEqual(bl.nm(PORT_ORCHARD, (47.662, -122.435)), 12.387, places=2)

    def test_serves(self):
        bremerton, west_point, friday = {"lat": 47.562, "lon": -122.626}, {"lat": 47.662, "lon": -122.435}, {"lat": 48.545, "lon": -123.012}
        self.assertTrue(bl.serves(bremerton, [PORT_ORCHARD]))
        self.assertTrue(bl.serves(west_point, [PORT_ORCHARD]), "12.39 nm is inside 15")
        self.assertFalse(bl.serves(west_point, [HOODSPORT]), "31 nm is outside")
        self.assertFalse(bl.serves(friday, [PORT_ORCHARD, HOODSPORT, TACOMA]))
        self.assertTrue(bl.serves(friday, [PORT_ORCHARD, FRIDAY_HARBOR]))
        self.assertFalse(bl.serves(friday, []), "no places: nothing is served")


class Probe(unittest.TestCase):
    def answer(self, files):
        """A get_text stub: the station list, then each station's real-time file; a missing one is a 404."""
        calls = []

        def get_text(url, timeout=60):
            if url == bl.STATION_TABLE:
                return TABLE
            calls.append(url)
            sid = url.rsplit("/", 1)[1][:-4]
            if sid not in files:
                raise urllib.error.HTTPError(url, 404, "Not Found", None, None)
            return files[sid]
        return get_text, calls

    def test_a_station_that_reports_wind(self):
        get_text, calls = self.answer({"BMTW1": WIND})
        with NoPause(), mock.patch.object(bl, "get_text", get_text):
            self.assertIs(bl.reports_wind("BMTW1"), True)
        self.assertEqual(calls, [bl.REALTIME.format("BMTW1")], "one request, under the name NDBC stores the file as")

    def test_the_probe_asks_for_the_upper_case_file(self):
        get_text, calls = self.answer({"BMTW1": WIND})
        with NoPause(), mock.patch.object(bl, "get_text", get_text):
            self.assertIs(bl.reports_wind("bmtw1"), True)
        self.assertEqual(calls, [bl.REALTIME.format("BMTW1")], "bmtw1.txt is a 404 on NDBC; BMTW1.txt is the file")

    def test_one_wind_row_among_missing_ones_counts(self):
        get_text, _ = self.answer({"WPOW1": WIND_ONE_ROW})
        with NoPause(), mock.patch.object(bl, "get_text", get_text):
            self.assertIs(bl.reports_wind("WPOW1"), True, "a station that reports wind is kept through an outage")

    def test_stations_that_do_not_report_wind(self):
        for name, text in (("wind sensor missing", NO_WIND), ("no wind column", NO_WIND_COLUMN)):
            with self.subTest(file=name):
                get_text, _ = self.answer({"WPOW1": text})
                with NoPause(), mock.patch.object(bl, "get_text", get_text):
                    self.assertIs(bl.reports_wind("WPOW1"), False)
        get_text, _ = self.answer({})
        with NoPause(), mock.patch.object(bl, "get_text", get_text):
            self.assertIs(bl.reports_wind("WPOW1"), False, "a 404 is NDBC's answer: there is no real-time file")
        get_text, _ = self.answer({"WPOW1": ""})
        with NoPause(), mock.patch.object(bl, "get_text", get_text):
            self.assertIs(bl.reports_wind("WPOW1"), False, "an empty file")

    def test_an_answer_that_is_not_an_answer_stops_the_run(self):
        for answer in (urllib.error.HTTPError("u", 403, "Forbidden", None, None), urllib.error.HTTPError("u", 500, "Server Error", None, None),
                       OSError("connection reset")):
            with self.subTest(answer=type(answer).__name__ + str(getattr(answer, "code", ""))):
                def failing(url, timeout=60):
                    raise answer
                with NoPause(), mock.patch.object(bl, "get_text", failing), self.assertRaises(SystemExit):
                    bl.reports_wind("WPOW1")

    def test_a_throttle_is_waited_out_then_asked_again(self):
        state = {"n": 0, "waits": []}

        def get_text(url, timeout=60):
            state["n"] += 1
            if state["n"] == 1:
                raise urllib.error.HTTPError(url, 403, "Forbidden", None, None)
            return WIND
        with NoPause(waits=(30, 60)), mock.patch.object(bl, "get_text", get_text), \
                mock.patch.object(bl.time, "sleep", lambda s: state["waits"].append(s)), contextlib.redirect_stderr(io.StringIO()):
            self.assertIs(bl.reports_wind("BMTW1"), True)
        self.assertEqual(state["n"], 2)
        self.assertEqual([w for w in state["waits"] if w], [30], "one 30 s wait before asking again")

    def test_a_throttle_that_does_not_lift_stops_the_run(self):
        def get_text(url, timeout=60):
            raise urllib.error.HTTPError(url, 403, "Forbidden", None, None)
        sleeps = []
        with NoPause(waits=(30, 60)), mock.patch.object(bl, "get_text", get_text), mock.patch.object(bl.time, "sleep", sleeps.append), \
                contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
            bl.reports_wind("WPOW1")
        self.assertEqual([w for w in sleeps if w], [30, 60])


OLD = [{"station_id": "WPOW1", "source": "ndbc", "name": "West Point WA (C-MAN)", "lat": "47.662", "lon": "-122.435",
        "source_url": "https://www.ndbc.noaa.gov/station_page.php?station=wpow1", "as_of": "2026-12-24"},
       {"station_id": "46087", "source": "ndbc", "name": "Neah Bay (Strait of Juan de Fuca buoy)", "lat": "48.493", "lon": "-124.727",
        "source_url": "https://www.ndbc.noaa.gov/station_page.php?station=46087", "as_of": "2026-12-24"},
       {"station_id": "FRDW1", "source": "ndbc", "name": "Friday Harbor WA (NOAA)", "lat": "48.545", "lon": "-123.012",
        "source_url": "https://www.ndbc.noaa.gov/station_page.php?station=frdw1", "as_of": "2026-12-24"}]
KEPT = {r["station_id"]: r["name"] for r in OLD}


class Rows(unittest.TestCase):
    stations = staticmethod(lambda: bl.parse_station_table(TABLE) + [TWANOH])

    def build(self, points, probe):
        with mock.patch.object(bl, "reports_wind", probe):
            return bl.live_rows(self.stations(), points, KEPT, AS_OF)

    def test_every_station_in_range_that_reports_wind_is_in_the_table(self):
        rows = self.build([PORT_ORCHARD, HOODSPORT, TACOMA, FRIDAY_HARBOR], lambda sid: sid in {"BMTW1", "TCMW1", "46123"})
        self.assertEqual([r["station_id"] for r in rows], ["WPOW1", "46087", "FRDW1", "46123", "BMTW1", "TCMW1"],
                         "the table's own stations first, then the new ones by id; East Bay is in range of no place")

    def test_the_table_s_own_stations_stay_whatever_the_probe_would_say(self):
        asked = []
        rows = self.build([PORT_ORCHARD], lambda sid: asked.append(sid) or False)
        self.assertEqual([r["station_id"] for r in rows], ["WPOW1", "46087", "FRDW1"], "a rebuild removes nothing the table had")
        self.assertEqual(asked, ["BMTW1"], "only the new stations are asked; Neah Bay serves no place and is down, and stays")

    def test_a_station_in_range_that_does_not_report_wind_is_left_out(self):
        rows = self.build([PORT_ORCHARD, HOODSPORT], lambda sid: False)
        self.assertEqual([r["station_id"] for r in rows], ["WPOW1", "46087", "FRDW1"])

    def test_a_station_no_place_is_in_range_of_is_left_out(self):
        asked = []
        rows = self.build([HOODSPORT], lambda sid: asked.append(sid) or True)
        self.assertEqual([r["station_id"] for r in rows], ["WPOW1", "46087", "FRDW1", "46123"])
        self.assertEqual(asked, ["46123"], "Friday Harbor reports wind, but no place here is in range of it")

    def test_a_station_ndbc_no_longer_lists_cannot_be_kept(self):
        stations = [s for s in self.stations() if s["id"] != "46087"]
        with mock.patch.object(bl, "reports_wind", lambda sid: False):
            rows = bl.live_rows(stations, [PORT_ORCHARD], KEPT, AS_OF)
        self.assertNotIn("46087", [r["station_id"] for r in rows])

    def test_row_fields(self):
        rows = self.build([PORT_ORCHARD, HOODSPORT], lambda sid: True)
        by = {r["station_id"]: r for r in rows}
        self.assertEqual(by["WPOW1"]["name"], "West Point WA (C-MAN)", "a display name the table had is kept")
        self.assertEqual(by["WPOW1"]["source_url"], "https://www.ndbc.noaa.gov/station_page.php?station=wpow1")
        self.assertEqual(by["WPOW1"]["as_of"], AS_OF, "every row carries the date NDBC was read for it")
        self.assertEqual(by["BMTW1"], {"station_id": "BMTW1", "source": "ndbc", "name": "Bremerton, WA", "lat": "47.562", "lon": "-122.626",
                                        "source_url": "https://www.ndbc.noaa.gov/station_page.php?station=bmtw1", "as_of": AS_OF})
        self.assertEqual(by["46123"]["name"], "Twanoh - Hood Canal, WA (U of Wash)")

    def test_display_name(self):
        self.assertEqual(bl.display_name("9445958 - Bremerton, WA", None), "Bremerton, WA")
        self.assertEqual(bl.display_name("  Twanoh   - Hood Canal, WA ", None), "Twanoh - Hood Canal, WA")
        self.assertEqual(bl.display_name("9445958 - Bremerton, WA", "Bremerton"), "Bremerton")
        self.assertEqual(bl.display_name("46087 buoy", None), "46087 buoy", "a number that is not a station prefix stays")

    def test_csv_round_trip(self):
        rows = bl.live_rows(self.stations(), [PORT_ORCHARD], KEPT, AS_OF, probe=False)
        text = bl.csv_text(rows)
        self.assertEqual(text.splitlines()[0], ",".join(bl.COLUMNS), "the columns the table has always had")
        self.assertIn('FRDW1,ndbc,Friday Harbor WA (NOAA)', text)
        folder = tempfile.mkdtemp(prefix="st-wind-")
        try:
            path = os.path.join(folder, "live_stations.csv")
            with open(path, "w", encoding="utf-8", newline="") as fh:
                fh.write(text)
            self.assertEqual(bl.read_table(path), rows)
        finally:
            shutil.rmtree(folder, True)

    def test_in_range_counts_places_and_lists_the_rest(self):
        rows = [{"station_id": "BMTW1", "lat": "47.562", "lon": "-122.626"}]
        self.assertEqual(bl.in_range([PORT_ORCHARD, HOODSPORT], rows), (1, [HOODSPORT]))
        self.assertEqual(bl.in_range([PORT_ORCHARD], rows), (1, []))


class Main(unittest.TestCase):
    # NDBC's line for the Twanoh buoy, standing in for Friday Harbor's in the toy station list.
    WITH_TWANOH = "\n".join(
        '46123|WA|Buoy||Twanoh - Hood Canal, WA (U of Wash)||47.375 N 123.008 W (47&#176;22\'30" N 123&#176;0\'29" W)|| |' if line.startswith("frdw1|") else line
        for line in TABLE.splitlines())
    WITHOUT_FRIDAY = "\n".join(line for line in TABLE.splitlines() if not line.startswith("frdw1|"))

    def repo(self, files, places=(PORT_ORCHARD, HOODSPORT), old=None, station_list=TABLE):
        folder = tempfile.mkdtemp(prefix="st-wind-main-")
        self.addCleanup(shutil.rmtree, folder, True)
        table = os.path.join(folder, "live_stations.csv")
        with open(os.path.join(folder, "places.geojson"), "w", encoding="utf-8") as fh:
            json.dump(geo(*places), fh)
        if old is not None:
            with open(table, "w", encoding="utf-8", newline="") as fh:
                fh.write(bl.csv_text(old))

        def get_text(url, timeout=60):
            if url == bl.STATION_TABLE:
                return station_list
            sid = url.rsplit("/", 1)[1][:-4]
            if sid not in files:
                raise urllib.error.HTTPError(url, 404, "Not Found", None, None)
            return files[sid]
        return folder, table, get_text

    def run_main(self, folder, table, get_text, argv=()):
        out = io.StringIO()
        with NoPause(), mock.patch.object(bl, "get_text", get_text), mock.patch.object(bl, "PLACES", os.path.join(folder, "places.geojson")), \
                mock.patch.object(bl, "TABLE", table), mock.patch.object(bl, "ROOT", folder), contextlib.redirect_stdout(out):
            code = bl.main(list(argv))
        return code, out.getvalue()

    def test_it_writes_the_table_and_says_what_changed(self):
        folder, table, get_text = self.repo({"BMTW1": WIND, "46123": WIND}, places=(PORT_ORCHARD, HOODSPORT), old=OLD[:1], station_list=self.WITH_TWANOH)
        code, out = self.run_main(folder, table, get_text)
        self.assertEqual(code, 0)
        self.assertEqual([r["station_id"] for r in bl.read_table(table)], ["WPOW1", "46123", "BMTW1"], out)
        self.assertIn("places with a station within 15 nm: 1 -> 2 of 2", out, out)
        self.assertNotIn("in range of no NDBC wind station", out)

    def test_it_names_the_places_no_station_can_serve(self):
        folder, table, get_text = self.repo({"BMTW1": WIND}, places=(PORT_ORCHARD, HOODSPORT), old=OLD[:1])
        code, out = self.run_main(folder, table, get_text)
        self.assertEqual(code, 0)
        self.assertIn("places with a station within 15 nm: 1 -> 1 of 2", out)
        self.assertIn("1 places are in range of no NDBC wind station (lat 47.41 to 47.41)", out)

    def test_check_passes_on_a_table_that_matches_and_names_a_difference(self):
        folder, table, get_text = self.repo({"BMTW1": WIND, "WPOW1": WIND}, places=(PORT_ORCHARD,), old=OLD[:1])
        self.assertEqual(self.run_main(folder, table, get_text, ["--check"])[0], 1, "Bremerton is in range of Port Orchard and missing")
        code, out = self.run_main(folder, table, get_text)
        self.assertEqual((code, [r["station_id"] for r in bl.read_table(table)]), (0, ["WPOW1", "BMTW1"]))
        code, out = self.run_main(folder, table, get_text, ["--check"])
        self.assertEqual((code, out.strip().splitlines()[-1]), (0, "build_live_stations: the table matches NDBC's list (2 stations)"))

    def test_check_names_a_station_ndbc_no_longer_lists(self):
        folder, table, get_text = self.repo({"WPOW1": WIND}, places=(PORT_ORCHARD,), old=OLD, station_list=self.WITHOUT_FRIDAY)
        code, out = self.run_main(folder, table, get_text, ["--check"])
        self.assertEqual(code, 1)
        self.assertIn("no longer: FRDW1", out)

    def test_usage(self):
        for argv in (["--no-probe"], ["tide"], ["--check", "x"]):
            with self.subTest(argv=argv), contextlib.redirect_stderr(io.StringIO()):
                self.assertEqual(bl.main(argv), 2)


class Form(unittest.TestCase):
    """check_data.py's gate on the table (offline, in CI): NDBC's id in capitals, and NDBC's own page for that station."""

    def problems(self, text):
        folder = tempfile.mkdtemp(prefix="st-wind-form-")
        self.addCleanup(shutil.rmtree, folder, True)
        path = os.path.join(folder, "live_stations.csv")
        with open(path, "w", encoding="utf-8", newline="") as fh:
            fh.write(text)
        with mock.patch.object(cd, "ROOT", folder):
            return cd.check_live_stations(path)

    def test_the_real_table_passes(self):
        import build_live_stations as b
        with mock.patch.object(cd, "ROOT", os.path.dirname(os.path.dirname(os.path.abspath(__file__)))):
            self.assertEqual(cd.check_live_stations(b.TABLE), [])

    def test_the_table_s_form(self):
        header = "station_id,source,name,lat,lon,source_url,as_of\n"
        self.assertEqual(self.problems(header + "BMTW1,ndbc,Bremerton WA,47.562,-122.626,https://www.ndbc.noaa.gov/station_page.php?station=bmtw1,2026-12-26\n"), [])
        bad = ("bmtw1,ndbc,Bremerton,47.562,-122.626,https://www.ndbc.noaa.gov/station_page.php?station=bmtw1,2026-12-26\n"  # id in lower case
               "461234,ndbc,Six characters,47.375,-123.008,https://www.ndbc.noaa.gov/station_page.php?station=461234,2026-12-26\n"
               "TCMW1,other,Tacoma Met,47.276,-122.418,https://www.ndbc.noaa.gov/station_page.php?station=tcmw1,2026-12-26\n"  # not an NDBC row
               "PTWW1,ndbc,,48.111,-122.760,https://www.ndbc.noaa.gov/station_page.php?station=ptww1,2026-12-26\n"  # no name
               "WPOW1,ndbc,West Point,47.662,-122.435,https://www.ndbc.noaa.gov/station_page.php?station=WPOW1,2026-12-26\n"  # another spelling of its page
               "WPOW1,ndbc,West Point,47.662,-122.435,https://www.ndbc.noaa.gov/station_page.php?station=wpow1,2026-12-26\n")  # twice
        self.assertEqual(self.problems(header + bad), [
            "live_stations.csv:2: station_id must be the five capitals or digits NDBC writes ('bmtw1')",
            "live_stations.csv:3: station_id must be the five capitals or digits NDBC writes ('461234')",
            "live_stations.csv:4: source must be ndbc; fetch_live_obs.py reads NDBC stations only",
            "live_stations.csv:5: name missing",
            "live_stations.csv:6: source_url must be NDBC's page for WPOW1: https://www.ndbc.noaa.gov/station_page.php?station=wpow1",
            "live_stations.csv:7: WPOW1 is listed twice",
        ])


if __name__ == "__main__":
    unittest.main()
