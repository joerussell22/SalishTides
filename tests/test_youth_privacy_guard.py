#!/usr/bin/env python3
"""Disjoint synthetic unit tests for ST29-YOUTH-PRIVACY-01 / R1 youth guard.
100% synthetic data only. Zero personal values. Zero edits to existing tests.
"""
import copy
import io
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import check_data  # noqa: E402

SYNTH_SENTINELS = (
    "SYNTH_PERSON_ALPHA",
    "SYNTH_NOTE_BETA",
    "synth-profile-gamma",
    "SYNTH_EXTRA_DELTA",
    "SYNTH_FIELD_EPSILON",
)

SHARED_EVENT_URL = "https://example.org/derbies/synth-classic"
SHARED_RESULTS_URL = "https://example.org/news/synth-classic-2026-results"
KIDS_EVENT_URL = "https://example.org/derbies/synth-kids-day"


def valid_derbies():
    return [
        {
            "id": "synth-classic",
            "name": "Synthetic Classic Derby",
            "category": "salmon derby",
            "official_website": SHARED_EVENT_URL,
            "sources": [SHARED_EVENT_URL],
            "date_checked": "2026-06-01",
        },
        {
            "id": "synth-kids-day",
            "name": "Synthetic Kids Fishing Day",
            "category": "kids derby",
            "official_website": KIDS_EVENT_URL,
            "sources": [KIDS_EVENT_URL],
            "date_checked": "2026-06-01",
        },
    ]


def valid_adult_row():
    return {
        "derby_id": "synth-classic",
        "year": 2026,
        "division": "adult",
        "place": "1st",
        "name": "SYNTH_ADULT_OMEGA",
        "species": "Chinook",
        "weight_lb": 21.4,
        "prize": "$5,000",
        "source_url": SHARED_RESULTS_URL,
        "date_checked": "2026-06-01",
        "note": "Synthetic adult note",
    }


def valid_youth_row():
    return {
        "derby_id": "synth-classic",
        "year": 2026,
        "division": "youth",
        "place": "1st",
        "species": "Rainbow trout",
        "weight_lb": 4.2,
        "prize": "$100 gift card",
        "source_url": SHARED_EVENT_URL,
        "date_checked": "2026-06-01",
    }


def valid_length_youth_row():
    return {
        "derby_id": "synth-kids-day",
        "year": 2026,
        "division": "youth",
        "place": "1st (ages 6-12)",
        "species": "Kokanee",
        "weight_lb": None,
        "length_in": 14.5,
        "ranked_by": "length",
        "prize": None,
        "source_url": KIDS_EVENT_URL,
        "date_checked": "2026-06-01",
    }


def write_fixture(tmp_dir, src_winners, pub_winners=None):
    base = Path(tmp_dir)
    for rel in ("data/derbies", "site/data/derbies"):
        (base / rel).mkdir(parents=True, exist_ok=True)
        (base / rel / "derbies.json").write_text(json.dumps(valid_derbies()), encoding="utf-8")
        (base / rel / "records.json").write_text(json.dumps([{"date_checked": "2026-06-01", "source_url": SHARED_EVENT_URL}]), encoding="utf-8")
        (base / rel / "wdfw_contests.json").write_text(json.dumps([{"date_checked": "2026-06-01", "source_url": SHARED_EVENT_URL}]), encoding="utf-8")
    (base / "data/derbies/winners.json").write_text(json.dumps(src_winners), encoding="utf-8")
    (base / "site/data/derbies/winners.json").write_text(
        json.dumps(src_winners if pub_winners is None else pub_winners), encoding="utf-8"
    )
    (base / "data/retired_urls.json").write_text(json.dumps({"urls": ["https://retired.example.org/dead"]}), encoding="utf-8")
    return str(base)


class TestYouthPrivacyGuard(unittest.TestCase):
    def assert_no_leak(self, problems, extra_text=""):
        blob = "\n".join(problems) + "\n" + extra_text
        for s in SYNTH_SENTINELS:
            self.assertNotIn(s, blob, f"Error output leaked synthetic sentinel {s}")

    def test_valid_positive_cases_and_unchanged_adults(self):
        molson_style = copy.deepcopy(valid_youth_row())
        molson_style["place"] = "2nd"
        molson_style["source_url"] = SHARED_RESULTS_URL
        rows = [valid_adult_row(), valid_youth_row(), molson_style, valid_length_youth_row()]
        with tempfile.TemporaryDirectory() as td:
            base = write_fixture(td, rows)
            with mock.patch.object(check_data, "ROOT", base):
                probs = check_data.check_youth_winners(base)
                self.assertEqual(probs, [])
                buf = io.StringIO()
                with mock.patch("sys.stdout", buf):
                    rc = check_data.main()
                self.assertEqual(rc, 0, buf.getvalue())

    def test_disallowed_name_note_and_unknown_keys_in_either_copy(self):
        bad_variants = [
            {"name": "SYNTH_PERSON_ALPHA"},
            {"name": ""},
            {"name": None},
            {"note": "SYNTH_NOTE_BETA"},
            {"note": ""},
            {"note": None},
            {"angler": "SYNTH_EXTRA_DELTA"},
            {"age": 11},
            {"hometown": "SYNTH_EXTRA_DELTA"},
            {"prize_source_url": SHARED_EVENT_URL},
        ]
        for patch_kv in bad_variants:
            for target in ("data", "site"):
                y_bad = {**valid_youth_row(), **patch_kv}
                y_ok = valid_youth_row()
                src = [valid_adult_row(), y_bad if target == "data" else y_ok]
                pub = [valid_adult_row(), y_bad if target == "site" else y_ok]
                with tempfile.TemporaryDirectory() as td:
                    base = write_fixture(td, src, pub)
                    probs = check_data.check_youth_winners(base)
                    self.assertTrue(probs, f"Expected failure for {patch_kv} in {target}")
                    self.assert_no_leak(probs)

    def test_permitted_field_identifiers_and_bad_measures_or_dates(self):
        bad_fields = [
            {"species": "Chinook by SYNTH_PERSON_ALPHA"},
            {"species": "Trout (age 10)"},
            {"species": "unknown"},
            {"prize": "$100 to SYNTH_PERSON_ALPHA"},
            {"prize": "rod"},
            {"prize": "Contact @SYNTH_FIELD_EPSILON"},
            {"place": "1st SYNTH_PERSON_ALPHA"},
            {"ranked_by": "SYNTH_FIELD_EPSILON"},
            {"ranked_by": "length", "length_in": None},
            {"ranked_by": "weight", "weight_lb": None},
            {"weight_lb": -2.0},
            {"weight_lb": True},
            {"length_in": 0},
            {"year": "2026"},
            {"date_checked": "2026-02-30"},
            {"date_checked": None},
            {"derby_id": "unknown-derby"},
        ]
        for patch_kv in bad_fields:
            y = {**valid_youth_row(), **patch_kv}
            with tempfile.TemporaryDirectory() as td:
                base = write_fixture(td, [valid_adult_row(), y])
                probs = check_data.check_youth_winners(base)
                self.assertTrue(probs, f"Expected failure for {patch_kv}")
                self.assert_no_leak(probs)

    def test_identifying_or_nonshared_urls_fail_with_zero_url_leak(self):
        bad_urls = [
            "https://example.org/winners/synth-profile-gamma",
            f"{SHARED_EVENT_URL}?winner=synth-profile-gamma",
            f"{SHARED_EVENT_URL}#synth-profile-gamma",
            "https://example.org/profile/synth-profile-gamma",
            "http://example.org/derbies/synth-classic?u=synth-profile-gamma",
            "https://unshared.example.org/synth-profile-gamma",
        ]
        for bad_u in bad_urls:
            y = {**valid_youth_row(), "source_url": bad_u}
            with tempfile.TemporaryDirectory() as td:
                base = write_fixture(td, [valid_adult_row(), y])
                with mock.patch.object(check_data, "ROOT", base):
                    probs = check_data.check_derbies_json(os.path.join(base, "data/derbies/winners.json"))
                    probs += check_data.check_published_derby_copies()
                    probs += check_data.check_youth_winners(base)
                    self.assertTrue(probs, "Expected failure for URL case")
                    self.assert_no_leak(probs)
                    self.assertNotIn("synth-profile-gamma", "\n".join(probs))

    def test_kids_only_derby_cannot_self_vouch_unshared_url(self):
        y1 = {**valid_length_youth_row(), "source_url": "https://unshared.example.org/synth-profile-gamma"}
        y2 = {**valid_length_youth_row(), "place": "2nd", "source_url": "https://unshared.example.org/synth-profile-gamma"}
        with tempfile.TemporaryDirectory() as td:
            base = write_fixture(td, [y1, y2])
            probs = check_data.check_youth_winners(base)
            self.assertTrue(probs)
            self.assert_no_leak(probs)

    def test_classification_variants_never_escape_guard(self):
        variants = [
            "Youth", "YOUTH", " youth ", "\tyouth\n", "kid", "kids", "Kids",
            "junior", "Junior", "jr", "Jr.", "child", "children", "minor",
            "student", "teen", "U12", "U-14", "Under 14", "12 & under",
            "ages 6-12", "0-6", "family", "all ages", "", None, 123,
            "you\u200bth",
        ]
        for div in variants:
            row = {**valid_youth_row(), "division": div, "name": "SYNTH_PERSON_ALPHA"}
            with tempfile.TemporaryDirectory() as td:
                base = write_fixture(td, [valid_adult_row(), row])
                probs = check_data.check_youth_winners(base)
                self.assertTrue(probs, f"Classification variant escaped: {div!r}")
                self.assert_no_leak(probs)
        disguised = {**valid_length_youth_row(), "division": "adult", "name": "SYNTH_PERSON_ALPHA"}
        with tempfile.TemporaryDirectory() as td:
            base = write_fixture(td, [disguised])
            probs = check_data.check_youth_winners(base)
            self.assertTrue(probs)
            self.assert_no_leak(probs)

    def test_bidirectional_drift_detection(self):
        y1 = valid_youth_row()
        y2 = {**valid_youth_row(), "place": "2nd", "weight_lb": 3.5}
        y1_mut = {**valid_youth_row(), "weight_lb": 4.9}
        cases = [
            ([valid_adult_row(), y1], [valid_adult_row(), y1, y2]),
            ([valid_adult_row(), y1, y2], [valid_adult_row(), y1]),
            ([valid_adult_row(), y1], [valid_adult_row(), y1_mut]),
            ([valid_adult_row(), y1_mut], [valid_adult_row(), y1]),
            ([valid_adult_row(), y1], [valid_adult_row(), {**y1, "name": "SYNTH_PERSON_ALPHA"}]),
            ([valid_adult_row(), {**y1, "note": "SYNTH_NOTE_BETA"}], [valid_adult_row(), y1]),
        ]
        for src, pub in cases:
            with tempfile.TemporaryDirectory() as td:
                base = write_fixture(td, src, pub)
                probs = check_data.check_youth_winners(base)
                self.assertTrue(probs)
                self.assert_no_leak(probs)

    def test_final_repo_artifacts_clean_and_redacted(self):
        probs = check_data.check_youth_winners(str(ROOT))
        self.assertEqual(probs, [], f"Repo winners tables failed youth privacy guard: {probs}")
        src = json.loads((ROOT / "data/derbies/winners.json").read_text(encoding="utf-8"))
        pub = json.loads((ROOT / "site/data/derbies/winners.json").read_text(encoding="utf-8"))
        src_y = [r for r in src if r.get("division") == "youth"]
        pub_y = [r for r in pub if r.get("division") == "youth"]
        self.assertEqual(len(src_y), 6)
        self.assertEqual(len(pub_y), 6)
        for r in src_y + pub_y:
            self.assertNotIn("name", r)
            self.assertNotIn("note", r)
            self.assertTrue(set(r.keys()) <= check_data.YOUTH_ALLOWED_KEYS)
        self.assertEqual(
            [json.dumps(r, sort_keys=True) for r in src_y],
            [json.dumps(r, sort_keys=True) for r in pub_y],
        )


if __name__ == "__main__":
    unittest.main()
