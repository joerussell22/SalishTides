#!/usr/bin/env python3
"""Tests for scripts/claimcheck.py: every printed rig/knot number cites a quoted source line."""
import json
import os
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import claimcheck as cc  # noqa: E402

ROOT = os.path.dirname(HERE)


def item(**over):
    base = {
        "id": "t", "one_line": "A test rig.",
        "parts": [], "steps": [], "tips": [],
        "sources": [{"n": 1, "title": "S", "url": "https://example.org/a"}],
    }
    base.update(over)
    return base


class Numbers(unittest.TestCase):
    def test_fractions_ranges_and_decimals(self):
        self.assertEqual(cc.numbers("8½–10½ ft"), {"8", "10", "1/2"})
        self.assertEqual(cc.numbers("troll 0.8–1.4 mph"), {"0.8", "1.4"})
        self.assertEqual(cc.numbers("speeds range from .8 to 1.8 mph"), {"0.8", "1.8"})
        self.assertEqual(cc.numbers("2/0 to 4/0 hooks"), {"2/0", "4/0"})
        self.assertEqual(cc.numbers("an 8 1/2- or 9-foot rod"), cc.numbers("8½–9 ft rod"))

    def test_words_only_count_in_quotes(self):
        self.assertEqual(cc.numbers("Two single hooks"), set())
        self.assertEqual(cc.numbers("a stout eight- to nine-foot rod", words=True), {"8", "9"})
        self.assertEqual(cc.numbers("about one quarter to one third the length", words=True), {"1/4", "1/3"})

    def test_ordinals_are_not_sizes(self):
        self.assertEqual(cc.numbers("2nd pass = surgeon's loop"), set())


class ItemRules(unittest.TestCase):
    def test_number_in_a_step_needs_a_source(self):
        p = cc.item_problems(item(steps=[{"n": 1, "text": "Tie a 12–24 in leader.", "svg": "x"}]))
        self.assertTrue(any("cites no source" in m for m in p), p)

    def test_source_without_quote_fails(self):
        p = cc.item_problems(item(tips=[{"text": "Use a 12–24 in leader.", "source": 1}]))
        self.assertTrue(any("no quote" in m for m in p), p)

    def test_widened_range_fails(self):
        # The page says "10 x for braid"; printing 8–10 widens it.
        p = cc.item_problems(item(tips=[{"text": "Braid: about 8–10 turns.", "source": 1,
                                         "quote": ["(10 x for braid or 5 x for mono/fluoro)"]}]))
        self.assertTrue(any("['8']" in m for m in p), p)

    def test_exact_quote_passes(self):
        p = cc.item_problems(item(tips=[{"text": "Braid: about 10 turns, mono about 5.", "source": 1,
                                         "quote": ["(10 x for braid or 5 x for mono/fluoro)"]}]))
        self.assertEqual(p, [])

    def test_unknown_source_and_long_quote(self):
        long_q = " ".join(["word"] * 21) + " 12"
        p = cc.item_problems(item(parts=[{"name": "Leader 12 in", "note": "", "source": 9, "quote": [long_q]}]))
        self.assertTrue(any("unknown source" in m for m in p), p)
        self.assertTrue(any("over 20 words" in m for m in p), p)

    def test_calc_shows_a_unit_conversion(self):
        part = {"name": "Rod", "note": "8–10½ ft", "source": 1, "quote": ["8′ to 10’6″ rod."]}
        self.assertTrue(cc.item_problems(item(parts=[dict(part)])))
        part["calc"] = "10’6″ = 10½ ft"
        self.assertEqual(cc.item_problems(item(parts=[part])), [])


class SvgRule(unittest.TestCase):
    def test_svg_label_number_must_be_in_the_data(self):
        with tempfile.TemporaryDirectory() as d:
            os.makedirs(os.path.join(d, "rigs"))
            with open(os.path.join(d, "rigs", "t.svg"), "w") as fh:
                fh.write('<svg aria-label="Test, step 2: tie it"><text>2</text><text>1 drop to bottom</text>'
                         '<text>Leader 12–24 in</text><text>trim, leave 1/8 in</text></svg>')
            old = cc.SITE
            cc.SITE = d
            try:
                it = item(diagram="rigs/t.svg", parts=[{"name": "Leader 12–24 in", "note": "", "source": 1,
                                                       "quote": ['12-24" leader']}])
                p = cc.svg_problems(it)
            finally:
                cc.SITE = old
        self.assertEqual(len(p), 1, p)
        self.assertIn("1/8", p[0])


class RepoData(unittest.TestCase):
    def test_every_rig_number_is_quoted(self):
        self.assertEqual(cc.check_all(), [])

    def test_fixed_numbers_match_their_sources(self):
        egg = json.load(open(os.path.join(ROOT, "data", "rigs", "egg-loop.json")))
        self.assertIn("about 15 times", egg["steps"][1]["text"])   # Animated Knots: "about 15 times"
        self.assertIn("about 7 more", egg["steps"][3]["text"])     # "about another 7 times"
        ling = json.load(open(os.path.join(ROOT, "data", "rigs", "lingcod-jig-swimbait.json")))
        self.assertNotIn("7–9", json.dumps(ling, ensure_ascii=False))  # HeraldNet: a 7-foot rod

    def test_build_ships_no_quotes(self):
        with tempfile.TemporaryDirectory() as d:
            out = os.path.join(d, "rigs.json")
            r = subprocess.run([sys.executable, os.path.join(HERE, "build_rigs.py"), "--strict", "--out", out],
                               capture_output=True, text=True)
            self.assertEqual(r.returncode, 0, r.stderr)
            doc = json.load(open(out))
        self.assertEqual(doc["count"], 33)
        self.assertNotIn('"quote"', json.dumps(doc))

    def test_river_lake_generator_keeps_claims(self):
        import pathlib
        with tempfile.TemporaryDirectory() as d:
            p = pathlib.Path(d) / "x.json"
            p.write_text(json.dumps({"sources": [{"n": 1, "url": "u1"}, {"n": 2, "url": "u2"}],
                                     "parts": [{"name": "Leader 12 in", "note": "n", "source": 1, "quote": ["12 in"]}],
                                     "steps": [{"text": "old 5 ft", "source": 1, "quote": ["5 ft"]}], "tips": []}))
            new = {"sources": [{"n": 1, "url": "u1"}],
                   "parts": [{"name": "Leader 12 in", "note": "n"}],
                   "steps": [{"text": "new 6 ft"}], "tips": []}
            cc.keep_claims(new, p)
        self.assertEqual(new["parts"][0]["quote"], ["12 in"])
        self.assertNotIn("quote", new["steps"][0])  # changed text loses its claim
        self.assertEqual([s["n"] for s in new["sources"]], [1, 2])


if __name__ == "__main__":
    unittest.main()
