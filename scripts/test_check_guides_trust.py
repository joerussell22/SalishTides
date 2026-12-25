#!/usr/bin/env python3
"""Tests for the money and trust link gate in scripts/check_guides.py (bad actor run 1). No network.

A PR or data change must not be able to slip in a lookalike PayPal, license-lookup or affiliate host, or
edit the copy the site reads (site/data/guides.json, sponsors.json) so it differs from the checked source."""
import copy
import json
import os
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import check_guides as cg

ROOT = cg.ROOT


def load(rel):
    with open(os.path.join(ROOT, rel), encoding="utf-8") as fh:
        return json.load(fh)


VERIFIED = {
    "id": "test-charter", "business_name": "Test Charter", "port": "Edmonds", "service_type": "charter",
    "home_waters": ["MA 9"], "species": ["coho"], "contact_url": "https://test-charter.example.com/", "sponsored": False,
    "verification": {"status": "verified", "wdfw_guide_license": "FFG-0000", "license_lookup_url": "https://wdfw.wa.gov/fishing/commercial/charters-guides",
                     "checked_on": "2026-12-25", "checked_by": "Joe"},
}


class TrustedUrl(unittest.TestCase):
    def test_real_hosts_pass(self):
        H = cg.TRUST_HOSTS
        self.assertIsNone(cg.trusted_url_problem("https://www.paypal.com/ncp/payment/ABC", H["paypal"], "x"))
        self.assertIsNone(cg.trusted_url_problem("https://paypal.me/SalishVibes", H["paypal"], "x"))
        self.assertIsNone(cg.trusted_url_problem("https://wdfw.wa.gov/fishing/commercial/charters-guides", H["license_lookup"], "x"))
        self.assertIsNone(cg.trusted_url_problem("https://www.dco.uscg.mil/nmc/", H["license_lookup"], "x"))

    def test_lookalikes_and_tricks_fail(self):
        H = cg.TRUST_HOSTS
        for url, role in [
            ("https://paypal.me.example.com/x", "paypal"), ("https://www.paypal.com.example/x", "paypal"),
            ("https://www.paypa1.com/x", "paypal"), ("http://paypal.me/x", "paypal"), ("https://user:pw@paypal.me/x", "paypal"),
            ("https://paypal.me:8443/x", "paypal"), (" https://paypal.me/x", "paypal"), ("https://paypal.me/x y", "paypal"),
            ("javascript:alert(1)//paypal.me", "paypal"), ("https://xn--paypl-7ve.com/x", "paypal"),
            ("https://wdfw.wa.gov.example.com/lookup", "license_lookup"), ("https://wdfw-wa.gov/lookup", "license_lookup"),
            ("https://evil.example/uscg.mil", "license_lookup"), ("https://uscg.mil.example.com/", "license_lookup"),
            ("https://homeport.uscg.mil/", "license_lookup"), ("", "license_lookup"), (None, "license_lookup"), (42, "license_lookup"),
        ]:
            self.assertIsNotNone(cg.trusted_url_problem(url, H[role], "x"), f"{role}: {url!r}")


class Docs(unittest.TestCase):
    def test_shipped_data_passes(self):
        self.assertEqual(cg.check_affiliates_doc(load("site/data/affiliates.json")), [])
        self.assertEqual(cg.check_support_doc(load("site/data/support.json")), [])
        self.assertEqual(cg.check_guides_doc(load("data/guides/listings.json")), [])

    def test_verified_listing_needs_an_agency_lookup_link(self):
        doc = load("data/guides/listings.json")
        doc["listings"] = [copy.deepcopy(VERIFIED)]
        self.assertEqual(cg.check_guides_doc(doc), [])
        doc["listings"][0]["verification"]["license_lookup_url"] = "https://wdfw-license-check.example.com/FFG-0000"
        self.assertTrue(any("license_lookup_url" in p for p in cg.check_guides_doc(doc)))
        doc = load("data/guides/listings.json")
        doc["wdfw_license_lookup_url"] = "https://wdfw.wa.gov.example.net/charters-guides"
        self.assertTrue(any("wdfw_license_lookup_url" in p for p in cg.check_guides_doc(doc)))

    def test_paypal_lookalike_fails(self):
        self.assertTrue(cg.check_support_doc({"paypal_url": "https://paypal.me.example.com/joe"}))
        self.assertTrue(cg.check_support_doc({"paypal_url": "https://paypal.me/"}))
        self.assertEqual(cg.check_support_doc({"paypal_url": ""}), [])

    def test_affiliate_link_needs_a_pinned_host(self):
        doc = load("site/data/affiliates.json")
        doc["programs"]["amazon"]["link_template"] = "https://evil.example/r?u={url}&tag=someone-20"
        probs = cg.check_affiliates_doc(doc)
        self.assertTrue(any("no link host is pinned" in p for p in probs), probs)
        with mock.patch.dict(cg.AFFILIATE_LINK_HOSTS, {"amazon": {"www.amazon.com"}}):
            self.assertTrue(any("not one of" in p for p in cg.check_affiliates_doc(doc)))
            doc["programs"]["amazon"]["link_template"] = "https://www.amazon.com/dp/x?u={url}&tag=salish-20"
            self.assertEqual(cg.check_affiliates_doc(doc), [])
            doc["programs"]["amazon"]["link_template"] = "https://www.amazon.com/dp/x?tag=salish-20"
            self.assertTrue(any("{url}" in p for p in cg.check_affiliates_doc(doc)))
        self.assertTrue(cg.check_affiliates_doc({"programs": {"x": {"link_template": 5}}, "disclosure": "d"}))
        self.assertTrue(cg.check_affiliates_doc({"programs": {}, "disclosure": ""}))
        self.assertTrue(cg.check_affiliates_doc([]))


class PublishedCopies(unittest.TestCase):
    def test_repo_copies_match(self):
        self.assertEqual(cg.check_published_copies(load("data/guides/listings.json"), load("data/sponsors/sponsors.json")), [])

    def test_a_listing_added_only_to_the_site_copy_is_caught(self):
        with tempfile.TemporaryDirectory() as d:
            g, s = os.path.join(d, "guides.json"), os.path.join(d, "sponsors.json")
            src_g, src_s = load("data/guides/listings.json"), load("data/sponsors/sponsors.json")
            bad = copy.deepcopy(src_g)
            bad["listings"] = [copy.deepcopy(VERIFIED)]
            json.dump(bad, open(g, "w"))
            json.dump(src_s, open(s, "w"))
            with mock.patch.object(cg, "GUIDES_OUT", g), mock.patch.object(cg, "SPONSORS_OUT", s):
                probs = cg.check_published_copies(src_g, src_s)
            self.assertEqual(len(probs), 1)
            self.assertIn("differs from the checked source", probs[0])

    def test_unverified_listings_never_publish(self):
        src = load("data/guides/listings.json")
        pend = copy.deepcopy(VERIFIED)
        pend["id"], pend["verification"]["status"] = "pending-one", "pending"
        src["listings"] = [copy.deepcopy(VERIFIED), pend]
        pub, _ = cg.published(src, {})
        self.assertEqual([x["id"] for x in pub["listings"]], ["test-charter"])


if __name__ == "__main__":
    unittest.main()
