"""One guarded body read for every scripts/fetch_*.py: a byte cap and a deadline (standard library only).

urlopen's timeout= limits each wait on the socket, not the whole reply, so a slow drip or an endless body could hold a
deploy until the job is killed. Over a limit this logs the host and raises; the collector's own fail-closed path then
marks that source "unavailable" or keeps the committed file.
"""
import sys
import time
import urllib.parse

MAX_BYTES = 20 * 1024 * 1024
READ_SECONDS = 180  # USGS river batches can legitimately take over a minute
CHUNK = 64 * 1024


class ResponseTooBig(ValueError):
    """The reply is over the byte cap."""


def _refuse(resp, exc):
    u = urllib.parse.urlsplit(resp.geturl())
    print(f"safe_read: refused {u.netloc}{u.path}: {exc}", file=sys.stderr)
    raise exc


def read_capped(resp, max_bytes=MAX_BYTES, seconds=READ_SECONDS):
    """The whole body of an open urllib response as bytes, or an exception. Never a partial body."""
    end = time.monotonic() + seconds
    length = resp.headers.get("Content-Length") or ""
    want = int(length) if length.isdigit() else None
    if want is not None and want > max_bytes:
        _refuse(resp, ResponseTooBig(f"{want} bytes announced, cap is {max_bytes}"))
    parts, got = [], 0
    while want is None or got < want:
        chunk = resp.read1(CHUNK)  # returns what has arrived, so the deadline is checked between network reads
        if not chunk:
            break
        parts.append(chunk)
        got += len(chunk)
        if got > max_bytes:
            _refuse(resp, ResponseTooBig(f"over the {max_bytes} byte cap"))
        if time.monotonic() > end:
            _refuse(resp, TimeoutError(f"body not finished in {seconds} s"))
    if want is not None and got < want:
        _refuse(resp, ConnectionError(f"body cut short at {got} of {want} bytes"))
    return b"".join(parts)
