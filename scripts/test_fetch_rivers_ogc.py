"""Offline USGS v1 observations and tidal station contract. Run with python -B scripts/test_fetch_rivers_ogc.py."""
import csv
import datetime as dt
import io
import json
import unittest
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

import fetch_rivers as fr

NOW = dt.datetime(2026, 12, 28, 15, tzinfo=dt.timezone.utc)
TUKWILA, AUBURN, VANCOUVER = "12113390", "12113000", "14144700"


def feature(value, hours=0, sid=TUKWILA, code="00060", sensor="a", **fields):
    return {"type": "Feature", "properties": {
        "monitoring_location_id": "USGS-" + sid, "parameter_code": code, "time_series_id": sensor,
        "value": str(value), "time": fr.zulu(NOW - dt.timedelta(hours=hours)),
        "approval_status": "Provisional", "qualifier": None, **fields}}


def page(rows, href=None):
    links = [{"rel": "next", "href": href}] if href else []
    return io.BytesIO(json.dumps({"type": "FeatureCollection", "features": rows, "links": links}).encode())


class Continuous(unittest.TestCase):
    def test_scoped_cql_query_preserves_filters_across_pages(self):
        nxt = fr.API + "?cursor=next&limit=10000"
        replies = [page([feature(-31, qualifier="e"), feature(88, 1), feature(999, sensor="other")], nxt),
                   page([feature(88, 1), feature(90, 2), feature(4.2, code="00065"),
                         feature(9, sid=AUBURN, code="00010", approval_status="Approved")])]
        with patch.object(fr.urllib.request, "urlopen", side_effect=replies) as request:
            series, url = fr.fetch([TUKWILA, AUBURN], NOW)
        self.assertEqual(url.split("?")[0], "https://api.waterdata.usgs.gov/ogcapi/v1/collections/continuous/items")
        self.assertEqual(parse_qs(urlsplit(url).query)["datetime"], ["2026-12-21T15:00:00Z/2026-12-28T15:00:00Z"])
        first, second = [call.args[0] for call in request.call_args_list]
        self.assertEqual(first.get_header("Content-type"), "application/query-cql-json")
        self.assertEqual(second.full_url, nxt)
        self.assertEqual(second.data, first.data)
        body = json.loads(first.data)
        self.assertEqual(body["op"], "and")
        self.assertEqual({arg["args"][0]["property"]: set(arg["args"][1]) for arg in body["args"]}, {
            "monitoring_location_id": {"USGS-" + TUKWILA, "USGS-" + AUBURN},
            "parameter_code": {"00060", "00065", "00010"}})
        self.assertEqual([v for t, v, q in series[(TUKWILA, "00060")]], [90, 88, -31])
        self.assertEqual(series[(TUKWILA, "00060")][-1][2], ["P", "e"])
        self.assertEqual(series[(AUBURN, "00010")][0][2], ["A"])
        self.assertEqual(series[(TUKWILA, "00065")][0][1], 4.2)

    def test_foreign_future_invalid_and_out_of_window_values_do_not_leak(self):
        rows = [feature(3, time="2026-12-28T07:00:00-08:00"), feature(1, hours=-1), feature(4, hours=169),
                feature(0, time="2026-12-28T14:00:00"), feature(8, sid=VANCOUVER), feature(5, code="00095"),
                feature(9, monitoring_location_id="OTHER-" + TUKWILA), feature("NaN"), feature("inf"),
                feature("-999999"), feature(0, time="invalid"), feature("Ice")]
        with patch.object(fr.urllib.request, "urlopen", return_value=page(rows)):
            series, _ = fr.fetch([TUKWILA], NOW)
        self.assertEqual(series, {(TUKWILA, "00060"): [(NOW, 3.0, ["P"])]})

    def test_invalid_or_repeated_next_links_fail_the_batch(self):
        for link in ["https://example.org/next", fr.API + "?cursor=same"]:
            replies = [page([feature(1)], link), page([feature(2)], link)]
            with patch.object(fr.urllib.request, "urlopen", side_effect=replies), self.assertRaises(ValueError):
                fr.fetch([TUKWILA], NOW)

    def test_tidal_reversals_keep_their_own_time_and_suppress_percentages(self):
        pts = [(NOW - dt.timedelta(hours=h), 100 if h else -31, ["P"]) for h in range(168, -1, -1)]
        for sid in (TUKWILA, VANCOUVER):
            rec = fr.summarize(sid, {(sid, "00060"): pts}, fr.API)
            self.assertTrue(rec["tidal"])
            self.assertEqual(rec["flow_7d"]["min"], -31)
            self.assertEqual(rec["readings"]["flow_cfs"]["observed_utc"], fr.zulu(NOW))
            self.assertEqual(rec["series_flow_cfs_hourly"][-1], [fr.zulu(NOW), -31])
            self.assertNotIn("trend_24h", rec)
            self.assertNotIn("trend_7d", rec)
        normal = fr.summarize(AUBURN, {(AUBURN, "00060"): pts}, fr.API)
        self.assertFalse(normal["tidal"])
        self.assertEqual(normal["trend_24h"]["direction"], "steady")
        self.assertEqual(normal["flow_7d"]["min"], 100)

    def test_tukwila_is_a_separate_reach_with_auburn_still_primary(self):
        # https://waterdata.usgs.gov/monitoring-location/USGS-12113390/ (WGS84)
        with open(fr.GAUGES, encoding="utf-8", newline="") as fh:
            reaches = {g["site_id"]: g for g in csv.DictReader(fh) if g["water_id"] == "green-river"}
        self.assertEqual([sid for sid, g in reaches.items() if g["primary"] == "yes"], [AUBURN])
        self.assertEqual(reaches[TUKWILA]["primary"], "no")
        self.assertEqual(reaches[TUKWILA]["source_url"], "https://waterdata.usgs.gov/monitoring-location/USGS-12113390/")
        self.assertAlmostEqual(float(reaches[TUKWILA]["lat"]), 47.4789861111111, places=5)
        self.assertAlmostEqual(float(reaches[TUKWILA]["lon"]), -122.258733333333, places=5)


if __name__ == "__main__":
    unittest.main()
