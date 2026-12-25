#!/usr/bin/env python3
"""Unit tests for the rules_2026 source guard."""
import copy
import json
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import check_rules_2026 as chk

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RULES_PATH = os.path.join(ROOT, "data", "rules_2026.json")


def load_rows():
    with open(RULES_PATH, encoding="utf-8") as fh:
        return json.load(fh)


class TestRules2026Guard(unittest.TestCase):
    def test_repo_file_passes(self):
        self.assertEqual(chk.check(), [])

    def test_lumped_winter_oct1_for_areas_5_to_9_fails(self):
        rows = load_rows()
        rows = [r for r in rows if not str(r.get("id", "")).startswith("crab-winter-")]
        rows.append(
            {
                "id": "crab-winter-open",
                "fishery": "dungeness_crab",
                "marine_area": "5",
                "claim": "Winter 7 days/wk Oct 1-Dec 31 in MA 5, 6, 7, 8-1, 8-2, 9, N. Hood Canal",
                "status": "confirmed",
                "quoted_line": "Open daily from October 1 through December 31.",
                "official_text": "Most Puget Sound areas (5-9, 12 north of Ayock Point) open daily Oct 1-Dec 31 where quota allows.",
                "official_url": "https://wdfw.wa.gov/fishing/shellfishing-regulations/crab",
                "agency": "WDFW",
                "as_of": "2026-12-23",
            }
        )
        problems = chk.check_rules_doc(rows)
        joined = "\n".join(problems)
        self.assertTrue(problems)
        self.assertIn("lump", joined.lower())
        self.assertIn("8-1", joined)
        self.assertIn("8-2", joined)

    def test_ma_8_1_october_1_fails(self):
        rows = copy.deepcopy(load_rows())
        for row in rows:
            if row.get("id") == "crab-winter-ma8-1":
                row["quoted_line"] = "Open daily from October 1 through December 31."
                row["official_text"] = "Deception Pass - Area 8-1. Open daily from October 1 through December 31."
                row["claim"] = "Winter crab MA 8-1 open daily October 1 through December 31"
        problems = chk.check_rules_doc(rows)
        self.assertTrue(any("8-1" in p and "October 10" in p for p in problems))

    def test_quoted_line_must_appear_in_official_text(self):
        rows = copy.deepcopy(load_rows())
        rows[0]["quoted_line"] = "this sentence is not in official_text"
        problems = chk.check_rules_doc(rows)
        self.assertTrue(any("quoted_line verbatim" in p for p in problems))

    def test_missing_quoted_line_fails(self):
        rows = copy.deepcopy(load_rows())
        rows[0]["quoted_line"] = ""
        problems = chk.check_rules_doc(rows)
        self.assertTrue(any("missing quoted_line" in p for p in problems))


if __name__ == "__main__":
    unittest.main()
