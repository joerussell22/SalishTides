#!/usr/bin/env python3
"""The tide table is built by one rule and held to its coverage (ZCODE-SCRUB-R2-A).

The tide the app shows at a place is the nearest station of data/tide_stations.csv (app.js nearestTide, tideAt).
Hand-picked, that table had five stations: most places borrowed a tide 10 to 31 nm away and Hood Canal had none
(2026-12-26). scripts/build_stations.py now writes it from NOAA's own station list, and scripts/check_data.py holds
it to its coverage. No network.
Run: python3 scripts/test_tide_stations.py
"""
import csv
import io
import json
import os
import shutil
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_stations as bs  # noqa: E402
import check_data as cd  # noqa: E402

# One nautical mile of longitude at 47 degrees of latitude, and the same squared distance in the map's units.
NM_LON = 1 / (60 * 0.6819983600624985)
# What the table held until 2026-12-26: rows as the old table had them.
FIVE_STATIONS = (("9447130", "47.60264", "-122.3393"), ("9444900", "48.11122", "-122.759674"), ("9446484", "47.2667", "-122.4133"),
                 ("9447659", "47.98", "-122.223"), ("9443090", "48.370724", "-124.601585"))


def area(area_id, lat0, lon0, lat1, lon1):
    """A square marine area."""
    ring = [[lon0, lat0], [lon1, lat0], [lon1, lat1], [lon0, lat1], [lon0, lat0]]
    return {"type": "Feature", "properties": {"area": area_id, "name": area_id}, "geometry": {"type": "Polygon", "coordinates": [ring]}}


# A toy sea: area 12 from 46.9 to 47.1 N, area 13 from 47.3 to 47.5 N, both from 122.7 to 122.5 W where noted.
GEO = {"type": "FeatureCollection", "features": [area("12", 46.9, -122.6, 47.1, -122.4), area("13", 47.3, -122.7, 47.5, -122.5)]}
IN_12, IN_13, BETWEEN = (47.0, -122.5), (47.4, -122.55), (47.2, -122.5)


def station(lat, lng, sid="9440000", name="TEST, HOOD CANAL", stype="S"):
    """A row as NOAA's station list prints it."""
    return {"id": sid, "name": name, "lat": lat, "lng": lng, "type": stype}


def place(name, lat, lon, marine_area=""):
    return {"name": name, "lat": str(lat), "lon": str(lon), "marine_area": marine_area}


class BuildRule(unittest.TestCase):
    def test_a_station_inside_an_area_is_in_it_and_so_is_one_just_outside(self):
        self.assertEqual(bs.covered(*IN_12, GEO), "12")
        self.assertEqual(bs.covered(47.0, -122.6 - 1.4 * NM_LON, GEO), "12", "a dock 1.4 nm outside WDFW's clipped line is in the water body")
        self.assertIsNone(bs.covered(47.0, -122.6 - 3 * NM_LON, GEO), "a river station miles above the mouth is not")
        self.assertIsNone(bs.covered(47.0, -122.6 - 1.6 * NM_LON, GEO), "1.6 nm off the middle of the long west side, past the edge")
        self.assertEqual(bs.covered(*IN_13, GEO), "13", "the ring a point is in names its own area")
        self.assertIsNone(bs.covered(*BETWEEN, GEO), "6 nm from both areas is in neither")

    def test_rows_carry_noaa_s_id_name_position_record_and_class(self):
        listed = [station(*IN_12, "9445478", "UNION", "R"), station(46.95, -122.45, "9446000", "Hoodsport", "S"), station(*IN_13, "TWC1131", "SEKIU", "R")]
        rows = bs.tide_rows(GEO, listed, {}, "2026-12-26", probe=False)
        self.assertEqual([r["station_id"] for r in rows], ["TWC1131", "9445478", "9446000"], "north to south, west to east")
        self.assertEqual(tuple(rows[0]), bs.COLUMNS)
        self.assertEqual((rows[0]["name"], rows[0]["lat"], rows[0]["lon"]), ("Sekiu", "47.400000", "-122.550000"))
        self.assertEqual(rows[1]["source_url"], "https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations/9445478.json")
        self.assertEqual([r["station_type"] for r in rows], ["R", "R", "S"])
        self.assertEqual({r["as_of"] for r in rows}, {"2026-12-26"})
        text = bs.csv_text(rows)
        self.assertEqual(text.splitlines()[0], ",".join(bs.COLUMNS))
        self.assertEqual(list(csv.DictReader(io.StringIO(text)))[0]["name"], "Sekiu")

    def test_a_display_name_the_table_had_is_kept_and_noaa_s_is_otherwise_left_alone(self):
        self.assertEqual(bs.display_name("SEATTLE (Madison St.), Elliott Bay", "Seattle"), "Seattle")
        for noaa in ("McMicken Island, Case Inlet", "Spee-Bi-Dah", "Burrows Bay (Allan Island)", "Fort Canby, Jetty 'A', Wash.", "Point Jefferson"):
            with self.subTest(noaa=noaa):
                self.assertEqual(bs.display_name(noaa, None), noaa, "a word is never re-cased below what NOAA wrote")
        self.assertEqual(bs.display_name("NEAH BAY", None), "Neah Bay")
        self.assertEqual(bs.display_name("POINT ROBERTS, PUGET SOUND", None), "Point Roberts, Puget Sound")
        self.assertEqual(bs.display_name("NAS WHIDBEY ISLAND", None), "NAS Whidbey Island", "an acronym stays one")

    def test_only_stations_in_the_areas_that_noaa_answers_for_are_written(self):
        listed = [station(*IN_12, "9440001"), station(46.95, -122.45, "9440002"), station(*IN_13, "9440003"), station(*BETWEEN, "9440009")]
        with mock.patch.object(bs, "answers_predictions", side_effect=lambda s: s["id"] != "9440002") as asked:
            rows = bs.tide_rows(GEO, listed, {}, "2026-12-26", probe=True)
        self.assertEqual([r["station_id"] for r in rows], ["9440003", "9440001"], "a station NOAA has no predictions for is left out")
        self.assertEqual([c.args[0]["id"] for c in asked.call_args_list], ["9440001", "9440002", "9440003"], "one outside every area is never asked")

    def test_the_probe_asks_noaa_for_one_station_at_a_time_and_retries_an_empty_answer(self):
        url = f"{bs.DATA_API}?station=9440001&product=predictions"
        with mock.patch.object(bs, "get_json", side_effect=[{}, {"predictions": [{"t": "2026-12-26 04:10", "v": "8.1", "type": "H"}]}]) as get, \
                mock.patch.object(bs.time, "sleep") as sleep:
            self.assertTrue(bs.answers_predictions(station(*IN_12, "9440001")))
        self.assertEqual(get.call_count, 2)
        self.assertTrue(get.call_args_list[0].args[0].startswith(url))
        self.assertIn("interval=hilo", get.call_args_list[0].args[0])
        self.assertEqual(sleep.call_args_list[0].args, (bs.REQUEST_GAP_S,), "a pause after every answer, before the next station")

    def test_a_station_noaa_never_answers_for_is_dropped_after_the_tries(self):
        with mock.patch.object(bs, "get_json", return_value={"predictions": []}) as get, mock.patch.object(bs.time, "sleep"):
            self.assertFalse(bs.answers_predictions(station(*IN_12, "9440001")))
        self.assertEqual(get.call_count, bs.PROBE_TRIES)

    def test_a_403_is_waited_out_without_counting_as_a_try_and_one_that_stays_stops_the_run(self):
        err = bs.urllib.error.HTTPError("url", 403, "Forbidden", None, None)
        good = {"predictions": [{"t": "2026-12-26 04:10", "v": "8.1", "type": "H"}]}
        with mock.patch.object(bs, "get_json", side_effect=[err, err, {}, good]) as get, mock.patch.object(bs.time, "sleep") as sleep:
            self.assertTrue(bs.answers_predictions(station(*IN_12, "9440001")))
        self.assertEqual(get.call_count, 4, "two refusals, then two tries")
        self.assertEqual([c.args[0] for c in sleep.call_args_list if c.args[0] in bs.THROTTLE_WAITS_S], list(bs.THROTTLE_WAITS_S))
        with mock.patch.object(bs, "get_json", side_effect=err) as get, mock.patch.object(bs.time, "sleep"):
            with self.assertRaisesRegex(SystemExit, "kept answering 403 for station 9440001; nothing was written"):
                bs.answers_predictions(station(*IN_12, "9440001"))
        self.assertEqual(get.call_count, 1 + len(bs.THROTTLE_WAITS_S), "one try, then one after each wait, then it stops")

    def test_a_station_noaa_does_not_know_is_dropped_at_once_and_a_network_fault_stops_the_run(self):
        missing = bs.urllib.error.HTTPError("url", 404, "Not Found", None, None)
        with mock.patch.object(bs, "get_json", side_effect=missing) as get, mock.patch.object(bs.time, "sleep"):
            self.assertFalse(bs.answers_predictions(station(*IN_12, "9440001")))
        self.assertEqual(get.call_count, 1)
        down = bs.urllib.error.URLError("name resolution failed")
        with mock.patch.object(bs, "get_json", side_effect=down), mock.patch.object(bs.time, "sleep"):
            with self.assertRaisesRegex(SystemExit, "could not be reached for station 9440001"):
                bs.answers_predictions(station(*IN_12, "9440001"))

    def test_the_check_compares_stations_positions_and_records_not_the_day(self):
        a = [{"station_id": "1", "lat": "47.000000", "lon": "-122.500000", "source_url": "u1", "as_of": "2026-12-26", "name": "A"},
             {"station_id": "2", "lat": "47.100000", "lon": "-122.500000", "source_url": "u2", "as_of": "2026-12-26", "name": "B"}]
        self.assertTrue(bs.same_rows(a, [dict(a[1], name="Seattle", as_of="2027-01-01"), dict(a[0])]), "order, the day and a kept display name are not a change")
        for changed in ([dict(a[0], lat="47.000001"), a[1]], [a[0]], a + [dict(a[0], station_id="3", source_url="u3")]):
            with self.subTest(changed=changed):
                self.assertFalse(bs.same_rows(a, changed))


class CoverageGate(unittest.TestCase):
    """scripts/check_data.py check_tide_stations, on a data/ directory of the test's own."""

    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.dir)
        self.areas = os.path.join(self.dir, "areas.geojson")
        with open(self.areas, "w", encoding="utf-8") as fh:
            json.dump(GEO, fh)

    def table(self, *stations):
        """stations as (id, lat, lon), or (id, lat, lon, type), or (id, lat, lon, type, source_url)."""
        with open(os.path.join(self.dir, "tide_stations.csv"), "w", newline="", encoding="utf-8") as fh:
            w = csv.DictWriter(fh, fieldnames=cd.TIDE_COLUMNS, lineterminator="\n")
            w.writeheader()
            for s in stations:
                sid, lat, lon = s[:3]
                w.writerow({"station_id": sid, "name": sid, "lat": str(lat), "lon": str(lon), "as_of": "2026-12-26", "station_type": s[3] if len(s) > 3 else "R",
                            "source_url": s[4] if len(s) > 4 else f"https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations/{sid}.json"})

    def places(self, *rows):
        with open(os.path.join(self.dir, "places.csv"), "w", newline="", encoding="utf-8") as fh:
            w = csv.DictWriter(fh, fieldnames=["name", "lat", "lon", "marine_area"], lineterminator="\n")
            w.writeheader()
            w.writerows(rows)

    def check(self, areas=None):
        return cd.check_tide_stations(data_dir=self.dir, areas_path=areas or self.areas)

    def test_a_table_with_a_station_in_every_area_and_near_every_place_passes(self):
        self.table(("9445478", *IN_12), ("9447000", *IN_13))
        self.places(place("Canal Pier", 47.0, -122.52, "12"), place("South Bay", 47.42, -122.62, "13"), place("A beach with no area", 47.01, -122.51))
        self.assertEqual(self.check(), [])

    def test_an_area_with_places_and_no_station_of_its_own_fails(self):
        # A station 0.6 nm from the Canal pier, but on the far side of the area's line: a different water's tide.
        self.table(("9447000", *IN_13), ("9449000", 47.1001, -122.5))
        self.places(place("Canal Pier", 47.09, -122.5, "12"), place("South Bay", 47.42, -122.62, "13"))
        found = self.check()
        self.assertEqual(found, ["data/tide_stations.csv: no tide station inside marine area 12, which has places (run scripts/build_stations.py tide)"])

    def test_a_place_far_from_every_station_fails_and_says_how_far(self):
        self.table(("9445478", *IN_12), ("9447000", *IN_13))
        self.places(place("South Bay", 47.42, -122.62, "13"), place("Far Beach", 47.9, -122.55, "13"))
        self.assertEqual(self.check(), ["data/places.csv:3: 'Far Beach' is 30.0 nm from its nearest tide station 9447000, over 6 nm (run scripts/build_stations.py tide)"])

    def test_a_malformed_row_fails_and_says_which(self):
        record = "https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations/{}.json"
        base = [("9445478", *IN_12), ("9447000", *IN_13)]
        self.places(place("Canal Pier", 47.0, -122.52, "12"), place("South Bay", 47.42, -122.62, "13"))
        bad = [
            ("a duplicate station", base + [("9445478", 47.0, -122.51)], "data/tide_stations.csv:4: station_id 9445478 is listed twice"),
            ("a station class the fetcher does not know", [("9445478", *IN_12, "X"), base[1]], "data/tide_stations.csv:2: station_type must be R (harmonic) or S (subordinate)"),
            ("a source that is not NOAA's record of the station", [("9445478", *IN_12, "R", "https://tidesandcurrents.noaa.gov/stationhome.html?id=9445478"), base[1]],
             "data/tide_stations.csv:2: source_url must be NOAA's own record of station 9445478"),
            ("a mistyped id", [("944547", *IN_12), base[1]], "data/tide_stations.csv:2: station_id '944547' is not a NOAA station id"),
            ("a position that is not a number", [("9445478", "n/a", -122.5), base[1]], "data/tide_stations.csv:2: lat/lon not numbers"),
        ]
        for label, rows, text in bad:
            with self.subTest(label):
                self.table(*rows)
                found = self.check()
                self.assertIn(text, found)
                self.assertTrue(all(p.startswith("data/tide_stations.csv") for p in found), "every place is covered here: " + "; ".join(found))
        with open(os.path.join(self.dir, "tide_stations.csv"), "w", encoding="utf-8") as fh:
            fh.write("station_id,name,lat,lon,source_url,as_of\n")
        self.assertEqual(self.check(), ["data/tide_stations.csv: missing column station_type"], "the old six-column table has no class for the fetcher to read")

    def test_the_five_station_table_fails_on_the_real_places(self):
        # The table as it was until 2026-12-26, with rows well formed, judged against the app's own places and marine areas.
        for name in cd.TIDE_PLACE_TABLES:
            shutil.copy(os.path.join(cd.ROOT, "data", name), self.dir)
        self.table(*(s + ("R",) for s in FIVE_STATIONS))
        found = self.check(areas=cd.TIDE_AREAS)
        no_station = [p for p in found if "no tide station inside" in p]
        self.assertTrue({"12", "13"} <= {p.split("area ")[1].split(",")[0] for p in no_station}, no_station)
        distant = [p for p in found if "nm from its nearest" in p]
        self.assertGreater(len(distant), 300, f"{len(distant)} places over 6 nm")
        self.assertGreater(max(float(p.split(" is ")[1].split(" nm")[0]) for p in distant), 30.0)

    def test_the_live_table_passes_and_check_data_runs_the_gate(self):
        self.assertEqual(cd.check_tide_stations(), [])
        failure = ["data/tide_stations.csv: no tide station inside marine area 12, which has places (run scripts/build_stations.py tide)"]
        with mock.patch.object(cd, "check_tide_stations", return_value=failure), mock.patch("builtins.print") as printed:
            self.assertEqual(cd.main(), 1)
        self.assertTrue(any(c.args and "tide station" in str(c.args) for c in printed.call_args_list), "the failure is printed by check_data")
        self.assertEqual(cd.main(), 0)

    def test_the_gate_reads_every_table_of_places_the_app_draws_a_tide_for(self):
        for table in ("places.csv", "shore_access.csv", "shore_piers.csv", "squid_piers.csv"):
            self.assertIn(table, cd.TIDE_PLACE_TABLES)
        self.assertLess(cd.TIDE_MAX_NM, 15, "places.js drops the tide line at 15 nm: the gate has to fail first")


if __name__ == "__main__":
    unittest.main()
