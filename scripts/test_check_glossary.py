#!/usr/bin/env python3
"""Unit tests for scripts/check_glossary.py. Run: python3 scripts/test_check_glossary.py"""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import check_glossary as cg  # noqa: E402

BM = {"term": "blackmouth", "variants": [], "kind": "species_nickname", "species": ["chinook"],
      "season_months": [10, 11, 12, 1, 2, 3, 4], "status": "sourced",
      "sources": [{"url": "https://wdfw.wa.gov/x", "quote": "Blackmouth (immature)"}]}
SILVER = {"term": "silver", "variants": ["silvers"], "kind": "species_nickname", "species": ["coho"],
          "status": "sourced", "sources": [{"url": "https://wdfw.wa.gov/y", "quote": "Silver salmon"}]}
BB = {"term": "Blackboard Rigs", "kind": "project_name", "invented": True, "status": "project", "sources": []}


def run(terms, species=None, runs=None, hotspots=None, rows=None):
    return cg.run_checks({"terms": terms}, species or {}, runs or [], hotspots or [], rows or [])[0]


class T(unittest.TestCase):
    def test_real_repo_passes(self):
        cg.main()  # exits 1 on any problem

    def test_nickname_without_entry_fails(self):
        p = run([SILVER], {"coho": {"id": "coho", "name": "Coho (silver)", "also_called": ["hooknose"]}})
        self.assertTrue(any("'hooknose'" in x and "no entry" in x for x in p), p)

    def test_nickname_on_wrong_fish_fails(self):
        p = run([SILVER], {"chinook": {"id": "chinook", "name": "Chinook", "also_called": ["silvers"]}})
        self.assertTrue(any("belongs to coho" in x for x in p), p)

    def test_bracket_in_name_is_checked(self):
        p = run([SILVER], {"pink": {"id": "pink", "name": "Pink (silver)", "also_called": []}})
        self.assertTrue(any("belongs to coho" in x for x in p), p)

    def test_sourced_needs_quote(self):
        t = dict(SILVER, sources=[{"url": "https://wdfw.wa.gov/y", "quote": ""}])
        self.assertTrue(any("word-for-word quote" in x for x in run([t])))

    def test_summer_blackmouth_run_fails(self):
        runs = [{"id": "chinook-summer-blackmouth", "name": "Summer blackmouth", "months": [{"m": 7, "s": 2}]}]
        p = run([BM], runs=runs)
        self.assertTrue(any("outside its season" in x for x in p), p)

    def test_hotspot_calendar_on_blackmouth_run_outside_season_fails(self):
        runs = [{"id": "chinook-winter-blackmouth", "name": "Winter blackmouth", "months": [{"m": 1, "s": 2}]}]
        hs = [("data/hotspots/x.json", {"spot_id": "x", "species_calendar": [{"run": "chinook-winter-blackmouth", "months": [1, 7, 8]}]})]
        p = run([BM], runs=runs, hotspots=hs)
        self.assertTrue(any("[7, 8]" in x for x in p), p)

    def test_note_mentioning_blackmouth_on_summer_run_is_fine(self):
        runs = [{"id": "chinook-summer-kings", "name": "Summer kings", "months": [{"m": 7, "s": 2}]}]
        hs = [("h", {"spot_id": "pnp", "species_calendar": [{"run": "chinook-summer-kings", "months": [7, 8], "note": "the guide notes winter blackmouth too"}]})]
        self.assertEqual(run([BM], runs=runs, hotspots=hs), [])

    def test_invented_name_as_local_alias_fails(self):
        hs = [("h", {"spot_id": "x", "local_aliases": ["Blackboard Rigs"]})]
        self.assertTrue(any("SalishTides name" in x for x in run([BB], hotspots=hs)))

    def test_invented_name_cannot_be_marked_sourced(self):
        self.assertTrue(any("status 'project'" in x for x in run([dict(BB, status="sourced")])))


if __name__ == "__main__":
    unittest.main()
