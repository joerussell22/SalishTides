#!/usr/bin/env python3
"""Unit tests for scripts/check_mirrors.py: a drifted copy fails, and so does a copy the gate can no longer find,
so a renamed constant cannot quietly slip out of the check. No network."""
import json
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import check_mirrors as cm

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
NAMES = ("Marine Area names", ("site/data/marine_areas.geojson", cm.geojson_table),
         [("site/today.js", lambda t: cm.js_table("AREA_NAMES", t))], "table")
CENTRE, WINDOW = cm.MIRRORS[1], cm.MIRRORS[2]


def write(root, rel, text):
    path = os.path.join(root, *rel.split("/"))
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="\n") as fh:
        fh.write(text)


def geo(names):
    return json.dumps({"type": "FeatureCollection", "features": [{"type": "Feature", "properties": {"area": a, "name": n}, "geometry": None} for a, n in names.items()]})


SOURCE = {"8-1": "Deception Pass, Hope Island, and Skagit Bay", "10": "Seattle-Bremerton Area"}
TABLE_JS = 'var AREA_NAMES = { "8-1": %s, "10": %s };\n'


class Tree:
    """A little repo with only the files a mirror reads."""

    def __init__(self):
        self.dir = tempfile.mkdtemp(prefix="h3-mirrors-")

    def put(self, rel, text):
        write(self.dir, rel, text)
        return self

    def problems(self, spec):
        return cm.compare(self.dir, spec)


class Tables(unittest.TestCase):
    def test_a_copy_that_matches_passes_and_may_hold_fewer_areas(self):
        t = Tree().put("site/data/marine_areas.geojson", geo(SOURCE)).put("site/today.js", TABLE_JS % tuple('"%s"' % v for v in SOURCE.values()))
        self.assertEqual(t.problems(NAMES), [])

    def test_every_drifted_name_is_named_with_both_spellings(self):
        t = Tree().put("site/data/marine_areas.geojson", geo(SOURCE)).put("site/today.js", TABLE_JS % ('"Deception Pass and Skagit Bay"', '"Seattle-Bremerton Area"'))
        problems = t.problems(NAMES)
        self.assertEqual(len(problems), 1, problems)
        self.assertIn("area 8-1 is 'Deception Pass, Hope Island, and Skagit Bay' in site/data/marine_areas.geojson but 'Deception Pass and Skagit Bay' in site/today.js", problems[0])

    def test_an_area_the_source_does_not_have_is_not_checked_and_the_pass_line_says_so(self):
        t = Tree().put("site/data/marine_areas.geojson", geo(SOURCE))
        t.put("site/today.js", 'var AREA_NAMES = { "8-1": "Deception Pass, Hope Island, and Skagit Bay", "10": "Seattle-Bremerton Area", "3": "whatever" };\n')
        self.assertEqual(t.problems(NAMES), [], "the source has no row for area 3, so it cannot say the name is wrong")
        self.assertEqual(cm.unchecked(t.dir, NAMES), ["Marine Area names: site/today.js also has area(s) 3; site/data/marine_areas.geojson has no row for them, so their names are not checked"])
        self.assertEqual(cm.unchecked(t.dir, CENTRE), [], "only table mirrors can leave areas unchecked")

    def test_the_production_mirror_reads_the_csv_as_its_source(self):
        self.assertEqual(cm.MIRRORS[0][1], ("data/marine_areas.csv", cm.csv_table))
        self.assertEqual([f for f, _ in cm.MIRRORS[0][2]], ["site/today.js", "site/discover.js", "scripts/check_search.py", "site/reports.js", "site/places.js", "data/units/units.json", "site/data/marine_areas.geojson"])

    def test_a_missing_source_file_or_empty_source_fails_never_passes(self):
        self.assertRegex(Tree().put("site/today.js", TABLE_JS % ('"a"', '"b"')).problems(NAMES)[0], r"cannot read site/data/marine_areas\.geojson")
        t = Tree().put("site/data/marine_areas.geojson", "not json").put("site/today.js", TABLE_JS % ('"a"', '"b"'))
        self.assertRegex(t.problems(NAMES)[0], r"cannot read it from site/data/marine_areas\.geojson \(the source changed")

    def test_a_copy_the_gate_cannot_find_fails(self):
        t = Tree().put("site/data/marine_areas.geojson", geo(SOURCE))
        for renamed in ("", 'var AREA_LABELS = { "8-1": "x" };\n', "var AREA_NAMES = { };\n", "var AREA_NAMES = { 1: 2 };\n"):
            with self.subTest(today_js=renamed):
                self.assertRegex(t.put("site/today.js", renamed).problems(NAMES)[0], r"cannot find the copy in site/today\.js .* update scripts/check_mirrors\.py")

    def test_the_python_table_is_read_like_the_js_one(self):
        t = Tree().put("site/data/marine_areas.geojson", geo(SOURCE))
        t.put("scripts/check_search.py", 'KIND = {\n    "a": "b",\n}\nAREA = {\n    "8-1": "Deception Pass, Hope Island, and Skagit Bay",\n    "10": "Seattle-Bremerton Area",\n}\n\n\ndef main():\n    pass\n')
        self.assertEqual(cm.compare(t.dir, ("n", NAMES[1], [("scripts/check_search.py", lambda x: cm.py_table("AREA", x))], "table")), [])
        self.assertIsNone(cm.py_table("AREA", 'KIND = {\n    "a": "b",\n}\n'), "a table with another name is not this one")


APP_JS = """(function () {
  "use strict";
  var HOUR = 3600000;
  var map = new maplibregl.Map({ center: [-122.46, 47.80] });
  var bootStale = false;
  var BOOT_MAX_AGE = 2 * 3600000;
  function currentState(st, now) {
    if (Math.abs(speed) < 0.15) phase = "slack";
    if (nextSlack && Date.parse(nextSlack.time_utc) - now < 20 * 60000) phase = "slack";
    if (prev && prev.type === "slack" && now - Date.parse(prev.time_utc) < 20 * 60000) phase = "slack";
    return phase;
  }
  function hero(lat, lon) {}
})();
"""
HOME_JS = "  var HOUR = 3600000, STALE = %s * HOUR, SLACK_KT = %s, NEAR_SLACK = %s * 60000;\n"
HOME = (2, 0.15, 20)
WIND_RANGE = cm.MIRRORS[-1]


class Values(unittest.TestCase):
    def setUp(self):
        self.t = Tree().put("site/app.js", APP_JS).put("scripts/fetch_boot.py", "HOME_CENTRE = (47.80, -122.46)\n")
        self.t.put("site/map-start.js", "return { center: [-122.46, 47.80] };\n")
        self.home(*HOME)
        self.wind_range(15)

    def wind_range(self, page, builder=None):
        self.t.put("site/weather.js", "  var TTL = 30 * 60000, WIND_TTL = 5 * 60000, WIND_MAX_NM = %s;\n" % page)
        self.t.put("scripts/build_live_stations.py", "EDGE_NM = %s\n" % (page if builder is None else builder))
        return self.t

    def home(self, stale, kt, near):
        return self.t.put("site/home.js", HOME_JS % (stale, kt, near))

    def test_the_real_repo_passes_every_mirror(self):
        self.assertEqual(cm.run(ROOT), [])

    def test_a_matching_tree_passes(self):
        for spec in cm.MIRRORS[1:]:
            with self.subTest(mirror=spec[0]):
                self.assertEqual(cm.compare(self.t.dir, spec), [])

    def test_the_centre_is_compared_as_lat_lon_whichever_way_each_file_writes_it(self):
        self.assertEqual(cm.compare(self.t.dir, CENTRE), [])
        self.t.put("scripts/fetch_boot.py", "HOME_CENTRE = (-122.46, 47.80)\n")
        self.assertRegex(cm.compare(self.t.dir, CENTRE)[0], r"site/app\.js says \(47\.8, -122\.46\) but scripts/fetch_boot\.py says \(-122\.46, 47\.8\)")

    def test_the_preview_cannot_drift_from_the_interactive_chart(self):
        self.t.put("site/map-start.js", "return { center: [-122.48, 47.78] };\n")
        self.assertIn("site/map-start.js", cm.compare(self.t.dir, CENTRE)[0])

    def test_boot_s_freshness_window_is_the_same_on_the_map_and_on_home(self):
        self.assertEqual(cm.compare(self.t.dir, WINDOW), [])
        self.home(3, 0.15, 20)
        self.assertRegex(cm.compare(self.t.dir, WINDOW)[0], r"site/app\.js says \(2\.0,\) but site/home\.js says \(3\.0,\)")

    def test_the_wind_station_range_is_the_same_on_the_page_and_in_the_station_builder(self):
        self.assertEqual(WIND_RANGE[1], ("site/weather.js", cm.nm_js))
        self.assertEqual(WIND_RANGE[2], [("scripts/build_live_stations.py", cm.nm_py)])
        self.assertEqual(cm.compare(self.t.dir, WIND_RANGE), [])
        self.wind_range(15, builder=20)
        self.assertRegex(cm.compare(self.t.dir, WIND_RANGE)[0], r"site/weather\.js says \(15\.0,\) but scripts/build_live_stations\.py says \(20\.0,\)")

    def test_a_mirror_whose_source_cannot_be_read_fails(self):
        self.t.put("site/app.js", "nothing here\n")
        for spec in (CENTRE, WINDOW):
            with self.subTest(mirror=spec[0]):
                self.assertRegex(cm.compare(self.t.dir, spec)[0], r"cannot read it from site/app\.js")


class Retired(unittest.TestCase):
    def test_the_real_repo_keeps_no_retired_copy(self):
        self.assertEqual(cm.retired(ROOT), [])

    def test_a_page_that_re_derives_the_slack_window_fails(self):
        for line in ("var SLACK_KT = 0.15;", "var NEAR_SLACK = 20 * 60000;",
                     "if (Date.parse(nextSlack.time_utc) - now < 20 * 60000) x = 1;",
                     "if (now - Date.parse(prev.time_utc) < 20 * 60000) x = 1;"):
            with self.subTest(line=line):
                t = Tree().put("site/home.js", line + "\n")
                self.assertRegex(cm.retired(t.dir)[0], r"site/home\.js keeps its own copy again")

    def test_reading_the_feed_window_passes(self):
        t = Tree().put("site/home.js", "var a = Date.parse(s.win_start_utc), b = Date.parse(s.win_end_utc);\n")
        self.assertEqual(cm.retired(t.dir), [])


if __name__ == "__main__":
    unittest.main()
