#!/usr/bin/env python3
"""Offline unit and integration tests for R2-T7:
1. USGS Water Data OGC API v1 migration in scripts/fetch_rivers.py
   - OGC API v1 continuous items CQL2 POST + pagination parsing
   - Optional build-time USGS_API_KEY header with zero leakage to output JSON/URLs/errors
   - Fail-closed user-facing message 'Latest USGS readings unavailable in SalishTides'
   - Explicit tidal gauge handling for 12113390 (Duwamish/Tukwila) and 14144700 (Columbia/Vancouver)
2. King County Lake WA buoy thermocline continuity & full YYYY-MM-DD date handling in
   scripts/fetch_lake_profiles.py

Zero live network calls; all HTTP responses are mocked offline.
"""
import csv
import datetime as dt
import io
import json
import os
import re
import sys
import tempfile
import unittest
import urllib.request
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts"))

import fetch_lake_profiles as fl
import fetch_rivers as fr

NOW = dt.datetime(2026, 12, 28, 15, 0, tzinfo=dt.timezone.utc)
TUKWILA = "12113390"
VANCOUVER = "14144700"
AUBURN = "12113000"
UNAVAILABLE_MSG = "Latest USGS readings unavailable in SalishTides"


def ogc_feature(value, hours_ago=0, sid=AUBURN, code="00060", sensor="ts-1", **extra):
    return {
        "type": "Feature",
        "properties": {
            "monitoring_location_id": f"USGS-{sid}",
            "parameter_code": code,
            "time_series_id": sensor,
            "value": str(value),
            "time": fr.zulu(NOW - dt.timedelta(hours=hours_ago)),
            "approval_status": "Provisional",
            "qualifier": None,
            **extra,
        },
    }


def ogc_page(features, next_href=None):
    links = [{"rel": "next", "href": next_href}] if next_href else []
    payload = {"type": "FeatureCollection", "features": features, "links": links}
    return io.BytesIO(json.dumps(payload).encode("utf-8"))


LAKE_HEADER = (
    "Date\tDepth (m)\tTemperature (\u00b0C)\tSpecific Conductance (\u00b5S/cm)\t"
    "DO Concentration (mg/l)\tDO Saturation (%)\tpH\tChlorophyll (\u00b5g/l)\t"
    "Turbidity (NTU)\tPhycocyanin (\u00b5g/l)\tProvisional\tEnd Check Condition\t"
    "ParametersOutOfRange\tSonde\tProfile Number"
)


def lake_profile_map(deepest=54):
    """Synthetic stratified Lake Washington cast: 23 C to 9 m, drop to 14 C at 13 m, tapering below."""
    return {
        m: (23.0 if m <= 9 else 23.0 - 2.25 * (m - 9) if m <= 13 else 14.0 - 5.6 * (m - 13) / 41)
        for m in range(1, deepest + 1)
    }


def lake_rows(profile, num="1", fmt="county", year=2026, month=8, day=15, hour=4):
    start = dt.datetime(year, month, day, hour, 3, tzinfo=fl.PST)
    step = dt.timedelta(seconds=84)
    out = []
    for i, (depth_m, temp_c) in enumerate(profile.items()):
        t = start + i * step
        if fmt == "county":
            stamp = f"{t.month}/{t.day}/{t.year} {t.hour % 12 or 12}:{t:%M:%S} {'AM' if t.hour < 12 else 'PM'}"
        elif fmt == "iso":
            stamp = t.strftime("%Y-%m-%d %H:%M:%S")
        elif fmt == "iso_tz":
            stamp = t.isoformat()
        else:
            stamp = fmt
        out.append("\t".join([
            stamp, str(depth_m), str(temp_c), "109", "9.0", "104", "8.1", "3",
            "0.5", "0.2", "No", "DO (Good);", "", "William", num,
        ]))
    return out


def lake_file(*cast_lists):
    return "\n".join([LAKE_HEADER] + [r for c in cast_lists for r in c])


class TestUsgsOgcApiV1(unittest.TestCase):
    def test_ogc_v1_parsing_and_pagination(self):
        next_url = fr.API + "?cursor=page2&limit=10000"
        replies = [
            ogc_page([
                ogc_feature(1200, hours_ago=0, sid=AUBURN, code="00060"),
                ogc_feature(1150, hours_ago=1, sid=AUBURN, code="00060"),
                ogc_feature(5.4, hours_ago=0, sid=AUBURN, code="00065"),
            ], next_href=next_url),
            ogc_page([
                ogc_feature(1150, hours_ago=1, sid=AUBURN, code="00060"),  # duplicate boundary sample
                ogc_feature(1100, hours_ago=2, sid=AUBURN, code="00060"),
                ogc_feature(10.0, hours_ago=0, sid=AUBURN, code="00010", approval_status="Approved"),
                ogc_feature(-999999, hours_ago=0, sid=AUBURN, code="00060"),  # sentinel filtered
                ogc_feature(999, hours_ago=-2, sid=AUBURN, code="00060"),  # future filtered
            ]),
        ]
        with patch.dict(os.environ, {}, clear=True), \
             patch.object(fr.urllib.request, "urlopen", side_effect=replies) as mock_open:
            series, url = fr.fetch([AUBURN], NOW)

        self.assertEqual(url.split("?", 1)[0], "https://api.waterdata.usgs.gov/ogcapi/v1/collections/continuous/items")
        self.assertEqual(parse_qs(urlsplit(url).query)["f"], ["json"])
        self.assertEqual(mock_open.call_count, 2)
        req1, req2 = [c.args[0] for c in mock_open.call_args_list]
        self.assertEqual(req1.get_header("Accept"), "application/geo+json")
        self.assertEqual(req1.get_header("Content-type"), "application/query-cql-json")
        self.assertIsNone(req1.get_header("X-api-key"))
        self.assertEqual(req2.full_url, next_url)
        self.assertEqual([v for _, v, _ in series[(AUBURN, "00060")]], [1100.0, 1150.0, 1200.0])
        rec = fr.summarize(AUBURN, series, url)
        self.assertEqual(rec["status"], "ok")
        self.assertEqual(rec["readings"]["flow_cfs"]["value"], 1200.0)
        self.assertEqual(rec["readings"]["stage_ft"]["value"], 5.4)
        self.assertEqual(rec["readings"]["water_temp_c"]["value_f"], 50.0)
        self.assertEqual(rec["readings"]["water_temp_c"]["qualifiers"], ["A"])

    def test_build_time_usgs_api_key_header_only_and_zero_leakage(self):
        secret = "usgs-build-secret-DO-NOT-LEAK-98765"
        next_url = fr.API + "?cursor=p2&limit=10000"
        replies = [
            ogc_page([ogc_feature(420, hours_ago=0, sid=AUBURN)], next_href=next_url),
            ogc_page([ogc_feature(410, hours_ago=1, sid=AUBURN)]),
        ]
        with patch.dict(os.environ, {"USGS_API_KEY": secret}, clear=False), \
             patch.object(fr.urllib.request, "urlopen", side_effect=replies) as mock_open:
            series, url = fr.fetch([AUBURN], NOW)

        self.assertNotIn(secret, url)
        self.assertEqual(mock_open.call_count, 2)
        redirect_handler = urllib.request.HTTPRedirectHandler()
        for call in mock_open.call_args_list:
            req = call.args[0]
            self.assertEqual(req.get_header("X-api-key"), secret)
            self.assertNotIn("X-api-key", req.headers)
            self.assertEqual(req.unredirected_hdrs.get("X-api-key"), secret)
            self.assertNotIn(secret, req.full_url)
            self.assertNotIn(secret, req.data.decode("utf-8"))
            # Redirect requests must NEVER receive X-Api-Key.
            redirected = redirect_handler.redirect_request(
                req, None, 302, "Found", {}, "https://example.org/redirected"
            )
            self.assertIsNone(redirected.get_header("X-api-key"))
            self.assertNotIn("X-api-key", redirected.headers)
            self.assertNotIn("X-api-key", redirected.unredirected_hdrs)

        # Verify end-to-end main() emits ONLY the clean fixed message and NEVER leaks
        # raw exception text or build-time secrets into rivers.json.
        with tempfile.TemporaryDirectory() as tmp:
            gauges_csv = os.path.join(tmp, "river_gauges.csv")
            out_json = os.path.join(tmp, "rivers.json")
            with open(gauges_csv, "w", encoding="utf-8", newline="") as fh:
                w = csv.writer(fh)
                w.writerow(["water_id", "site_id", "name", "lat", "lon", "primary", "source_url", "as_of"])
                w.writerow(["green-river", AUBURN, "GREEN RIVER NEAR AUBURN, WA", "47.31", "-122.20", "yes",
                            "https://waterdata.usgs.gov/monitoring-location/12113000/", "2026-12-23"])

            def failing_urlopen(req, timeout=60):
                raise RuntimeError(f"internal-upstream-10.0.0.5 rejected key {secret}")

            with patch.dict(os.environ, {"USGS_API_KEY": secret}, clear=False), \
                 patch.object(fr, "GAUGES", gauges_csv), \
                 patch.object(fr, "OUT", out_json), \
                 patch.object(fr.urllib.request, "urlopen", side_effect=failing_urlopen):
                rc = fr.main()

            self.assertEqual(rc, 0)
            raw_json = open(out_json, encoding="utf-8").read()
            self.assertNotIn(secret, raw_json)
            self.assertNotIn("RuntimeError", raw_json)
            self.assertNotIn("internal-upstream-10.0.0.5", raw_json)
            self.assertNotIn("error_detail", raw_json)
            data = json.loads(raw_json)
            self.assertEqual(data["status"], "unavailable")
            self.assertEqual(data["message"], UNAVAILABLE_MSG)
            self.assertEqual(data["error"], UNAVAILABLE_MSG)
            self.assertEqual(data["gauges"][AUBURN]["status"], "unavailable")
            self.assertEqual(data["gauges"][AUBURN]["message"], UNAVAILABLE_MSG)
            self.assertEqual(data["gauges"][AUBURN]["error"], UNAVAILABLE_MSG)
            self.assertNotIn("error_detail", data)
            self.assertNotIn("error_detail", data["gauges"][AUBURN])

    def test_fail_closed_message_when_station_has_no_readings(self):
        rec = fr.summarize(AUBURN, {}, fr.API)
        self.assertEqual(rec["status"], "unavailable")
        self.assertEqual(rec["message"], UNAVAILABLE_MSG)
        self.assertEqual(rec["error"], UNAVAILABLE_MSG)
        self.assertEqual(rec["readings"], {})

    def test_explicit_tidal_gauges_12113390_and_14144700(self):
        self.assertTrue(fr.is_tidal(TUKWILA))
        self.assertTrue(fr.is_tidal("USGS-" + TUKWILA))
        self.assertTrue(fr.is_tidal(VANCOUVER))
        self.assertTrue(fr.is_tidal("USGS-" + VANCOUVER))
        self.assertFalse(fr.is_tidal(AUBURN))

        # Both tidal gauges retain negative flow and suppress flow trend percentages.
        pts = [(NOW - dt.timedelta(hours=h), 250.0 if h else -45.0, ["P"]) for h in range(168, -1, -1)]
        for sid in (TUKWILA, VANCOUVER):
            rec = fr.summarize(sid, {(sid, "00060"): pts}, fr.API)
            self.assertEqual(rec["status"], "ok")
            self.assertTrue(rec["tidal"])
            self.assertEqual(rec["readings"]["flow_cfs"]["value"], -45.0)
            self.assertEqual(rec["readings"]["flow_cfs"]["observed_utc"], fr.zulu(NOW))
            self.assertEqual(rec["flow_7d"]["min"], -45.0)
            self.assertEqual(rec["series_flow_cfs_hourly"][-1], [fr.zulu(NOW), -45.0])
            self.assertNotIn("trend_24h", rec)
            self.assertNotIn("trend_7d", rec)
            self.assertIn("Tides can reverse flow", rec["trend_note"])

        # Non-tidal gauge excludes negative discharge and computes steady 24h trend.
        non_tidal = fr.summarize(AUBURN, {(AUBURN, "00060"): pts}, fr.API)
        self.assertFalse(non_tidal["tidal"])
        self.assertEqual(non_tidal["readings"]["flow_cfs"]["value"], 250.0)
        self.assertEqual(non_tidal["flow_7d"]["min"], 250.0)
        self.assertEqual(non_tidal["trend_24h"]["direction"], "steady")

        # Both tidal gauges are present in data/river_gauges.csv.
        with open(fr.GAUGES, encoding="utf-8", newline="") as fh:
            sids = {row["site_id"].strip() for row in csv.DictReader(fh)}
        self.assertIn(TUKWILA, sids)
        self.assertIn(VANCOUVER, sids)


class TestKingCountyThermoclineContinuityAndDates(unittest.TestCase):
    def test_plus_minus_2m_depth_continuity_enforced(self):
        prof = lake_profile_map(54)
        z = list(prof.keys())
        t = list(prof.values())
        self.assertTrue(fl.depth_continuous(z))
        self.assertTrue(fl.depth_continuous(z, center=11.0))
        self.assertFalse(fl.depth_continuous(z, center=2.0))   # d - 2 = 0 < z[0] (1.0)
        self.assertFalse(fl.depth_continuous(z, center=53.0))  # d + 2 = 55 > z[-1] (54.0)

        # Removing a single stop (11 m) creates a 2.0 m gap (> MAX_STEP_M 1.5 m) and must fail closed.
        z_gap = [d for d in z if d != 11]
        t_gap = [prof[d] for d in z_gap]
        self.assertFalse(fl.depth_continuous(z_gap))
        self.assertFalse(fl.complete(z_gap, "Washington"))
        self.assertIsNone(fl.thermal(z_gap, t_gap))

        # temp_at must never extrapolate outside the measured cast.
        with self.assertRaises(ValueError):
            fl.temp_at(z, t, 0.5)
        with self.assertRaises(ValueError):
            fl.temp_at(z, t, 55.0)

        # Valid cast produces ±2 m window_ft centered on steepest_ft (11 m -> 9..13 m = 29.5..42.7 ft).
        layer = fl.thermal(z, t)
        self.assertIsNotNone(layer)
        self.assertEqual(layer["steepest_ft"], 36.1)
        self.assertEqual(layer["window_ft"], [29.5, 42.7])
        self.assertAlmostEqual(layer["window_ft"][1] - layer["window_ft"][0], 4.0 * fl.FT, delta=0.2)

    def test_full_yyyy_mm_dd_date_parsing_and_output(self):
        # Accept King County M/D/YYYY and full YYYY-MM-DD formats.
        self.assertEqual(fl.format_iso_date(fl.parse_county_time("8/15/2026 4:03:00 AM")), "2026-08-15")
        self.assertEqual(fl.format_iso_date(fl.parse_county_time("2026-08-15")), "2026-08-15")
        self.assertEqual(fl.format_iso_date(fl.parse_county_time("2026-08-15 04:03:00")), "2026-08-15")
        self.assertEqual(fl.format_iso_date(fl.parse_county_time("2026-08-15T12:03:00Z")), "2026-08-15")
        self.assertEqual(fl.format_iso_date(fl.parse_county_time("2026-08-15T04:03:00-08:00")), "2026-08-15")

        # Reject 2-digit years and invalid calendar dates.
        for bad in ("8/15/26 4:03:00 AM", "26-08-15", "2026-02-30", "08-15-2026", "not-a-date", ""):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                fl.parse_county_time(bad)

        # Full YYYY-MM-DD cast rows parse cleanly and emit observed_date in YYYY-MM-DD.
        now = dt.datetime(2026, 8, 16, 0, 0, tzinfo=dt.timezone.utc)
        for fmt, label in (("county", "8/15/2026 4:03:00 AM"), ("iso", "2026-08-15 04:03:00"),
                           ("iso_tz", "2026-08-15T12:03:00Z")):
            text = lake_file(lake_rows(lake_profile_map(54), num="1", fmt=fmt))
            rec = fl.lake_record(text, label, buoy="Washington", now=now)
            self.assertEqual(rec["observed_date"], "2026-08-15")
            self.assertRegex(rec["observed_date"], r"^\d{4}-\d{2}-\d{2}$")
            self.assertEqual(rec["observed_utc"], "2026-08-15T12:03:00Z")
            self.assertFalse(rec["behind"])
            self.assertEqual(rec["layer"]["window_ft"], [29.5, 42.7])

    def test_reusable_enforces_yyyy_mm_dd_and_plus_minus_2m_window(self):
        now = dt.datetime(2026, 8, 16, 0, 0, tzinfo=dt.timezone.utc)
        text = lake_file(lake_rows(lake_profile_map(54), num="1", fmt="iso"))
        rec = fl.lake_record(text, "2026-08-15 04:03:00", buoy="Washington", now=now)
        cached = {**rec, "buoy": "Washington", "checked_utc": fl.zulu(now)}
        self.assertTrue(fl.reusable(cached, "Washington", now))

        # Missing or empty observed_date must invalidate cache (fail closed).
        missing_date = dict(cached)
        del missing_date["observed_date"]
        self.assertFalse(fl.reusable(missing_date, "Washington", now))
        self.assertFalse(fl.reusable({**cached, "observed_date": ""}, "Washington", now))

        # Mismatched observed_date vs observed_utc in fixed PST (UTC-8) must be rejected.
        self.assertFalse(fl.reusable({**cached, "observed_date": "2024-01-01"}, "Washington", now))
        self.assertFalse(fl.reusable({**cached, "observed_date": "2026-08-16"}, "Washington", now))

        # Bad observed_date formats fail closed.
        for bad_date in ("08/15/2026", "26-08-15", "2026-02-30", None, 20260815):
            self.assertFalse(fl.reusable({**cached, "observed_date": bad_date}, "Washington", now))

        # Corrupted window_ft width OR shifted endpoints around steepest_ft (36.1 ft) fail closed.
        bad_width = {**cached, "layer": {**cached["layer"], "window_ft": [20.0, 52.0]}}
        self.assertFalse(fl.reusable(bad_width, "Washington", now))
        shifted = {**cached, "layer": {**cached["layer"], "window_ft": [32.5, 45.7]}}
        self.assertFalse(fl.reusable(shifted, "Washington", now))

    def test_main_offline_webforms_flow_for_lake_washington(self):
        now = dt.datetime(2026, 8, 15, 16, 0, tzinfo=dt.timezone.utc)
        cast_html = (
            '<input type="hidden" name="ctl00$kcMasterPagePlaceHolder$c_HiddenField" '
            'value="2026-08-15 04:03:00" />'
        )
        form_html = (
            '<input name="__VIEWSTATE" value="vs1" />'
            '<input name="__VIEWSTATEGENERATOR" value="vg1" />'
            '<input name="__VIEWSTATEENCRYPTED" value="" />'
            '<input name="__EVENTVALIDATION" value="ev1" />'
        )
        profile_txt = lake_file(lake_rows(lake_profile_map(54), num="1", fmt="iso"))
        responses = [
            io.BytesIO(cast_html.encode("utf-8")),
            io.BytesIO(form_html.encode("utf-8")),
            io.BytesIO(form_html.encode("utf-8")),
            io.BytesIO(profile_txt.encode("utf-8")),
        ]
        with tempfile.TemporaryDirectory() as tmp:
            buoys_csv = os.path.join(tmp, "lake_buoys.csv")
            out_json = os.path.join(tmp, "lake_profiles.json")
            with open(buoys_csv, "w", encoding="utf-8", newline="") as fh:
                w = csv.writer(fh)
                w.writerow(["water_id", "buoy", "name", "source_url", "as_of"])
                w.writerow(["lake-washington", "Washington", "Lake Washington",
                            "https://green2.kingcounty.gov/lake-buoy/CastView.aspx?buoy=Washington", "2026-12-24"])

            class FixedDateTime(dt.datetime):
                @classmethod
                def now(cls, tz=None):
                    return now if tz else now.replace(tzinfo=None)

            with patch.object(fl, "BUOYS", buoys_csv), \
                 patch.object(fl, "OUT", out_json), \
                 patch.object(fl.OPENER, "open", side_effect=responses), \
                 patch.object(fl.dt, "datetime", FixedDateTime):
                rc = fl.main()

            self.assertEqual(rc, 0)
            data = json.loads(open(out_json, encoding="utf-8").read())
            self.assertEqual(data["status"], "ok")
            lw = data["lakes"]["lake-washington"]
            self.assertEqual(lw["status"], "ok")
            self.assertEqual(lw["observed_date"], "2026-08-15")
            self.assertEqual(lw["observed_utc"], "2026-08-15T12:03:00Z")
            self.assertEqual(lw["layer"]["steepest_ft"], 36.1)
            self.assertEqual(lw["layer"]["window_ft"], [29.5, 42.7])


if __name__ == "__main__":
    unittest.main()
