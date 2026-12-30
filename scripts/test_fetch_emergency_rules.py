"""Offline RSS contract. Synthetic XML and dates, with historical WDFW notice URLs.
Run with python -B scripts/test_fetch_emergency_rules.py.
"""
import datetime as dt
import io
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError

import fetch_emergency_rules as rules

NOW = dt.datetime(2026, 12, 28, 15, tzinfo=dt.timezone.utc)
KLICKITAT = "chinook-retention-allowed-lower-klickitat"
COHO = "limit-reduced-to-1-coho-salmon-daily"


def item(slug=KLICKITAT, body="Location: Only the lower Klickitat River\nSpecies affected: Chinook salmon", title="Chinook update",
         stamp="Fri, 12 Jul 2019 07:00:00 -0700"):
    return (f"<item><guid>{slug}</guid><title>{title}</title><link>{rules.SOURCE}/{slug}</link>"
            f"<pubDate>{stamp}</pubDate><description><![CDATA[{body}]]></description></item>")


def rss(*items):
    return ("<rss version='2.0'><channel><title>WDFW</title>" + "".join(items) + "</channel></rss>").encode()


class Notices(unittest.TestCase):
    def setUp(self):
        root = tempfile.TemporaryDirectory()
        self.addCleanup(root.cleanup)
        self.cache = Path(root.name) / "emergency_rules.json"

    def get(self, raw, now=NOW):
        with patch.object(rules, "download", return_value=raw):
            return rules.collect(now, self.cache)

    def test_multiple_notices_are_review_hints_never_legal_permissions(self):
        marine = item(COHO, "Location: Marine Areas 9 through 12 except piers\nSpecies affected: Coho salmon", "Coho salmon update")
        out = self.get(rss(item(), marine))
        self.assertEqual(out["status"], "ok")
        self.assertEqual(out["coverage"], "advisory_only")
        self.assertEqual(out["fetched_ok_at"], "2026-12-28T15:00:00Z")
        by_id = {n["guid"]: n for n in out["notices"]}
        self.assertEqual(by_id[KLICKITAT]["flags"]["units"], ["water:klickitat-river"])
        self.assertEqual(by_id[KLICKITAT]["pub_date"], "2019-07-12T14:00:00Z")
        self.assertEqual(set(by_id[COHO]["flags"]["units"]), {"ma:9", "ma:10", "ma:11", "ma:12"})
        self.assertIn("coho", by_id[COHO]["flags"]["species"])
        self.assertNotIn("open", json.dumps(out))
        self.assertEqual(self.get(rss(marine, item()))["snapshot_hash"], out["snapshot_hash"])

    def test_body_edit_with_stable_guid_changes_snapshot(self):
        old = self.get(rss(item()))
        self.cache.write_text(json.dumps(old))
        new = self.get(rss(item(body="Klickitat River, revised reach")), NOW + dt.timedelta(minutes=1))
        self.assertNotEqual(new["snapshot_hash"], old["snapshot_hash"])
        self.assertEqual(new["notices"][0]["first_seen"], old["fetched_ok_at"])
        self.assertEqual(new["notices"][0]["changed_at"], new["fetched_ok_at"])

    def test_bad_item_never_publishes_a_partial_success(self):
        for body in (b"", b"<html/>", rss(), rss(item(), item()), rss(item())[:-7],
                     rss(item(), "<item/>"), rss(item(), '<link rel="next"/>'),
                     rss(item().replace("wdfw.wa.gov", "example.org")),
                     rss(item().replace(KLICKITAT, "..")), rss(item(body="")),
                     rss(item(stamp="invalid")), rss(item(stamp="2026-12-28T15:00:01Z")),
                     rss(item(stamp="2026-12-28T14:00:00")),
                     rss("<lastBuildDate>2026-12-29T10:00:00Z</lastBuildDate>", item()),
                     b'<!DOCTYPE rss [<!ENTITY test "x">]>' + rss(item())):
            with self.subTest(raw=body[:80]):
                out = self.get(body)
                self.assertEqual((out["status"], out["fetched_ok_at"], out["snapshot_hash"], out["notices"]),
                                 ("unavailable", None, None, []))

    def test_failed_check_never_renews_the_last_good_timestamp(self):
        old = self.get(rss(item()))
        self.cache.write_text(json.dumps(old))
        for age, status in ((60, "unavailable"), (86400, "unavailable"), (86401, "stale")):
            with patch.object(rules, "download", side_effect=HTTPError(rules.RSS, 403, "blocked", None, None)):
                out = rules.collect(NOW + dt.timedelta(seconds=age), self.cache)
            self.assertEqual(out["status"], status)
            self.assertEqual(out["notices"], old["notices"])
            self.assertEqual(out["fetched_ok_at"], old["fetched_ok_at"])
            self.assertIn("403", out["error"])

    def test_future_and_corrupt_cache_are_never_reused(self):
        old = self.get(rss(item()))
        for bad in ({**old, "snapshot_hash": "unknown"}, {**old, "fetched_ok_at": "2026-12-29T00:00:00Z"}):
            self.cache.write_text(json.dumps(bad))
            self.assertEqual(self.get(b"")["notices"], [])

    def test_http_is_statewide_and_rejects_partial_and_stale_responses(self):
        for code, headers in [(206, {}), (200, {"Content-Length": "99"}), (200, {"Age": "86401"}),
                              (200, {"Content-Range": "bytes 0-200/410"})]:
            r = io.BytesIO(rss(item()))
            r.status, r.headers, r.geturl = code, headers, lambda: rules.RSS
            with patch.object(rules.urllib.request, "urlopen", return_value=r) as call:
                out = rules.collect(NOW, self.cache)
            self.assertEqual(out["status"], "unavailable")
            self.assertEqual(call.call_args.args[0].full_url, "https://wdfw.wa.gov/fishing/regulations/emergency-rules/rss")


if __name__ == "__main__":
    unittest.main()
