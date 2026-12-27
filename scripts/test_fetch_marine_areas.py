#!/usr/bin/env python3
"""Unit tests for the WAC citation of scripts/fetch_marine_areas.py: a feature's `wac` is written only when the
legislature's site serves that citation as a section of the current WAC. WDFW's layer prints 220-056-185 for every
marine area, a chapter repealed in 1980 (WSR 80-03-064), which the site answers with a redirect. No network.
Run: python3 scripts/test_fetch_marine_areas.py
"""
import io
import json
import os
import sys
import tempfile
import unittest
import urllib.error
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fetch_marine_areas as fma


class Answer:
    def __init__(self, status=200, body=b""):
        self.status, self.body = status, body

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def read(self):
        return self.body


def wdfw(wac, n=12):
    """A WDFW MapServer answer with n areas that all print `wac` in their WAC field."""
    feats = [{"type": "Feature", "properties": {"maNumber": str(i), "maName": "Area " + str(i), "WAC": wac},
             "geometry": {"type": "Polygon", "coordinates": [[[-124 + i, 47], [-123 + i, 47], [-123 + i, 48], [-124 + i, 48], [-124 + i, 47]]]}} for i in range(1, n + 1)]
    return Answer(200, json.dumps({"features": feats}).encode("utf-8"))


class CurrentWac(unittest.TestCase):
    def ask(self, cite, answer):
        with mock.patch.object(fma.urllib.request, "build_opener") as build:
            opener = build.return_value
            if isinstance(answer, Exception):
                opener.open.side_effect = answer
            else:
                opener.open.return_value = answer
            found = fma.current_wac(cite)
        return found, opener.open.call_args, build.call_args

    def test_a_citation_the_site_serves_is_written(self):
        found, call, build = self.ask("220-311-010", Answer(200))
        self.assertEqual(found, "220-311-010")
        self.assertEqual(call.args[0].full_url, fma.WAC_URL + "220-311-010")
        self.assertEqual(call.kwargs, {"timeout": 30})
        opener_class = build.args[0]
        self.assertEqual(opener_class.__name__, "_NoRedirect")
        self.assertIsNone(opener_class().redirect_request(None, None, 302, "Found", {}, "https://app.leg.wa.gov/WAC/default.aspx?dispo=true&cite=220"),
                         "a redirect is never followed: it is how the site refuses a citation")

    def test_the_repealed_chapter_wdfw_prints_is_refused_by_redirect(self):
        for answer in (urllib.error.HTTPError(fma.WAC_URL + "220-056-185", 302, "Found", {}, io.BytesIO(b"")),
                       urllib.error.HTTPError(fma.WAC_URL + "220-056-185", 404, "Not Found", {}, io.BytesIO(b"")), Answer(500)):
            with self.subTest(answer=answer):
                self.assertEqual(self.ask(" 220-056-185 ", answer)[0], None)

    def test_a_site_that_cannot_be_reached_writes_no_citation_and_says_so(self):
        with mock.patch("builtins.print") as printed:
            self.assertEqual(self.ask("220-056-185", urllib.error.URLError("name resolution failed"))[0], None)
        self.assertIn("220-056-185", printed.call_args.args[0])
        self.assertIn("not written", printed.call_args.args[0])

    def test_anything_that_is_not_a_citation_is_never_asked(self):
        for cite in (None, "", "  ", "220-056-185 ↗", "220-311-010'><script>", "WAC 220-311-010", "220-311-010&x=1", "220-3111-010", "220-3-010"):
            with self.subTest(cite=cite):
                found, call, _ = self.ask(cite, Answer(200))
                self.assertEqual(found, None)
                self.assertIsNone(call, "no request")

    def test_both_of_the_state_s_citation_shapes_are_asked_about(self):
        # A chapter has two or three digits and an optional letter: 220-311-010, 220-56-010, 173-201A-300.
        for cite in ("220-311-010", "220-56-010", "173-201A-300"):
            with self.subTest(cite=cite):
                self.assertEqual(self.ask(cite, Answer(200))[0], cite)

    def test_the_redirect_handler_follows_nothing(self):
        self.assertIsNone(fma._NoRedirect().redirect_request(None, None, 302, "Found", {}, "https://app.leg.wa.gov/WAC/default.aspx?dispo=true&cite=220"))


class TheFile(unittest.TestCase):
    def build(self, wac, served):
        """What main() writes when WDFW prints `wac` and the legislature's site serves it (200) or refuses it (a redirect)."""
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        areas, lines = os.path.join(tmp.name, "marine_areas.geojson"), os.path.join(tmp.name, "lines.geojson")
        site = mock.Mock()
        if served:
            site.open.return_value = Answer(200)
        else:
            site.open.side_effect = urllib.error.HTTPError(fma.WAC_URL + wac, 302, "Found", {}, io.BytesIO(b""))
        with mock.patch.multiple(fma, OUT=areas, OUT_LINES=lines), mock.patch.object(fma.urllib.request, "urlopen", return_value=wdfw(wac)), \
                mock.patch.object(fma.urllib.request, "build_opener", return_value=site), mock.patch("builtins.print"), \
                mock.patch.object(fma, "write_shared_lines", return_value=0) as shared:
            code = fma.main()
        with open(areas, encoding="utf-8") as fh:
            return code, json.load(fh), shared.call_args.args[0], site.open.call_count

    def test_with_wdfw_s_repealed_citation_no_feature_carries_a_wac(self):
        code, doc, _, asked = self.build("220-056-185", served=False)
        self.assertEqual(code, 0)
        self.assertEqual(len(doc["features"]), 12)
        self.assertTrue(all("wac" not in f["properties"] for f in doc["features"]), "nothing is written in its place")
        self.assertEqual(sorted(doc["features"][0]["properties"]), ["area", "name", "wdfw_url"])
        self.assertIn("WAC 220-311-010", doc["license"], "the legal definition of the areas is still cited in the file")
        self.assertEqual(asked, 1, "asked once: every area prints the same citation")

    def test_a_citation_the_site_serves_is_carried(self):
        _, doc, _, asked = self.build("220-311-010", served=True)
        self.assertEqual({f["properties"].get("wac") for f in doc["features"]}, {"220-311-010"})
        self.assertEqual(asked, 1)

    def test_the_committed_file_names_no_wac_of_an_area(self):
        with open(os.path.join(fma.ROOT, "site", "data", "marine_areas.geojson"), encoding="utf-8") as fh:
            doc = json.load(fh)
        self.assertEqual(len(doc["features"]), 16)
        self.assertEqual([f["properties"].get("wac") for f in doc["features"] if f["properties"].get("wac")], [], "WDFW's 220-056-185 is a chapter repealed in 1980")


if __name__ == "__main__":
    unittest.main()
