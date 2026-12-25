#!/usr/bin/env python3
"""Unit tests for scripts/safe_read.py against a local HTTP server, and for what the collectors keep when it refuses."""
import contextlib
import glob
import http.server
import io
import json
import os
import sys
import tempfile
import threading
import time
import unittest
import urllib.request
from unittest import mock

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import fetch_lake_profiles as lakes
import fetch_marine_areas as areas
import safe_read as sr


class Handler(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *a):
        pass

    def do_GET(self):
        kind, n = self.path.strip("/").split("/")
        n = int(n)
        self.send_response(200)
        self.send_header("Connection", "close")
        if kind == "chunked":
            self.send_header("Transfer-Encoding", "chunked")
        elif kind != "nolength":
            self.send_header("Content-Length", str(n))
        self.end_headers()
        self.close_connection = True
        with contextlib.suppress(OSError):  # the reader hangs up when it refuses
            if kind == "chunked":
                self.wfile.write(b"%x\r\n" % n + b"x" * n + b"\r\n0\r\n\r\n")
            elif kind == "short":
                self.wfile.write(b"x" * (n // 2))
            elif kind == "drip":
                for _ in range(n):
                    self.wfile.write(b"x")
                    time.sleep(0.05)
            else:
                self.wfile.write(b"x" * n)


class ReadCapped(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        cls.srv.daemon_threads = True
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.srv.shutdown()
        cls.srv.server_close()

    def read(self, path, **kw):
        self.log = io.StringIO()
        with urllib.request.urlopen(f"http://127.0.0.1:{self.srv.server_port}/{path}", timeout=5) as resp:
            with contextlib.redirect_stderr(self.log):
                return sr.read_capped(resp, **kw)

    def test_whole_bodies_up_to_the_cap(self):
        for kind in ("plain", "chunked", "nolength"):
            for n in (0, 1, 200_000):
                self.assertEqual(len(self.read(f"{kind}/{n}", max_bytes=200_000)), n, (kind, n))

    def test_over_the_cap_raises_and_is_logged(self):
        for kind in ("plain", "chunked", "nolength"):
            with self.assertRaises(sr.ResponseTooBig):
                self.read(f"{kind}/200001", max_bytes=200_000)
            self.assertIn("refused 127.0.0.1", self.log.getvalue())

    def test_a_slow_drip_hits_the_deadline(self):
        t = time.monotonic()
        with self.assertRaises(TimeoutError):
            self.read("drip/100", seconds=0.3)
        self.assertLess(time.monotonic() - t, 2)

    def test_a_cut_body_is_never_returned(self):
        with self.assertRaises(ConnectionError):
            self.read("short/1000")


class Collectors(unittest.TestCase):
    def test_no_collector_reads_a_body_unguarded(self):
        for path in glob.glob(os.path.join(HERE, "fetch_*.py")):
            with open(path, encoding="utf-8") as fh:
                text = fh.read()
            self.assertNotRegex(text, r"\br(esp)?\.read\(|json\.load\(r(esp)?\)", path)
            self.assertEqual(text.count("urlopen(") + text.count("OPENER.open("), text.count("read_capped("), path)

    def test_over_the_cap_keeps_the_committed_file(self):
        with tempfile.TemporaryDirectory() as d:
            out = os.path.join(d, "areas.json")
            with open(out, "w") as fh:
                fh.write("last good")
            with mock.patch.object(areas, "OUT", out), mock.patch.object(areas.urllib.request, "urlopen"), \
                    mock.patch.object(areas, "read_capped", side_effect=sr.ResponseTooBig("big")), \
                    mock.patch.object(sys, "argv", ["x"]), contextlib.redirect_stdout(io.StringIO()) as log:
                self.assertEqual(areas.main(), 1)
            with open(out) as fh:
                self.assertEqual(fh.read(), "last good")
            self.assertIn("existing file kept [ResponseTooBig", log.getvalue())

    def test_over_the_cap_keeps_the_last_lake_cast_but_other_errors_do_not(self):
        old = {"status": "ok", "observed_utc": "2026-12-01T00:00:00+00:00", "cast_label": "old"}
        for exc, status in ((sr.ResponseTooBig("big"), "ok"), (OSError("down"), "unavailable")):
            with tempfile.TemporaryDirectory() as d:
                out = os.path.join(d, "lakes.json")
                with open(lakes.BUOYS, encoding="utf-8") as fh:
                    ids = [line.split(",")[0] for line in fh.read().splitlines()[1:]]
                with open(out, "w") as fh:
                    json.dump({"lakes": {i: old for i in ids}}, fh)
                with mock.patch.object(lakes, "OUT", out), mock.patch.object(lakes, "ROOT", d), \
                        mock.patch.object(lakes, "latest_cast", return_value="12/24/2026 1:00:00 PM"), \
                        mock.patch.object(lakes, "download", side_effect=exc), contextlib.redirect_stdout(io.StringIO()):
                    lakes.main()
                with open(out) as fh:
                    got = json.load(fh)["lakes"]
            self.assertEqual({v["status"] for v in got.values()}, {status})
            if status == "ok":
                self.assertTrue(all(v["age_hours"] > 24 for v in got.values()))


if __name__ == "__main__":
    unittest.main()
