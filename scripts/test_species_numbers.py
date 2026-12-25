#!/usr/bin/env python3
"""HONEST H1: species-guide numbers that no cited page prints stay out of the Fish guide."""
import json
import os
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def guide(sid):
    with open(os.path.join(ROOT, "data", "species", f"{sid}.json"), encoding="utf-8") as fh:
        return json.load(fh)


def shipped(sid):
    with open(os.path.join(ROOT, "site", "data", "species.json"), encoding="utf-8") as fh:
        return json.load(fh)["species"][sid]


class SpeciesNumbers(unittest.TestCase):
    def test_lingcod_rod_matches_heraldnet(self):
        # HeraldNet (source 5): "the 7-foot Ugly Stik", "Ugly Stiks in a medium action". No page says 7 to 9 ft.
        for g in (guide("lingcod"), shipped("lingcod")):
            rod = g["gear"][5]
            self.assertEqual(rod["source"], 5)
            self.assertIn("7 ft medium-action", rod["text"])
            self.assertNotIn("9 foot", json.dumps(g))

    def test_coyote_bank_has_no_unsourced_distance(self):
        # Peninsula Daily News (source 8) says only "Farther out is Coyote Bank"; it gives no mileage.
        for g in (guide("halibut"), shipped("halibut")):
            self.assertNotIn("13 miles", json.dumps(g))
            self.assertNotIn("in Strait current", json.dumps(g))  # Leeroy: "lead-head jigs in sizes up to 32oz"

    def test_sockeye_length_was_not_on_the_page(self):
        # NWFR 540 (source 1) prints weights ("3-6 pounds", "4-10 pounds") but no length.
        for g in (guide("sockeye"), shipped("sockeye")):
            self.assertNotIn("20-28 inches", json.dumps(g))
            self.assertIn("4-10 lb", g["id_tips"][5]["text"])


if __name__ == "__main__":
    unittest.main()
