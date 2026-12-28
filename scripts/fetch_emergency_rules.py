#!/usr/bin/env python3
"""WDFW emergency-rule alerts, not legal determinations. Standard library only.

One public statewide RSS request per build, with no user coordinates or queries.
An RSS window is not an exhaustive list of rules in force. A unit match is a
review hint only. Absence of a notice can never establish permission to fish.
See docs/RFC-11-DATA-LAYOUT.md and the WDFW source below.
"""
import datetime as dt
import email.utils
import hashlib
import html
import http.client
import json
import os
from pathlib import Path
import re
import tempfile
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET

DATA = Path(__file__).resolve().parents[1] / "site" / "data"
OUT = DATA / "emergency_rules.json"
SOURCE = "https://wdfw.wa.gov/fishing/regulations/emergency-rules"
RSS = SOURCE + "/rss"
TTL = dt.timedelta(hours=24)
MAX_BYTES = 4 * 1024 * 1024
NOTICE = re.compile(re.escape(SOURCE) + r"/(?!(?:rss|search)/?$)[\w-]+/?", re.ASCII)
SPECIES = ("chinook", "coho", "chum", "sockeye", "pink", "salmon", "steelhead", "trout",
           "halibut", "lingcod", "crab", "shrimp", "shellfish", "clam", "oyster")


def zulu(t):
    return t.astimezone(dt.timezone.utc).isoformat().replace("+00:00", "Z")


def timestamp(value, now):
    if not isinstance(value, str):
        raise ValueError("Missing timestamp")
    try:
        date = dt.datetime.fromisoformat(value)
    except ValueError:
        date = email.utils.parsedate_to_datetime(value)
    if date.tzinfo is None or date > now:
        raise ValueError("Unverified timestamp")
    return date.astimezone(dt.timezone.utc)


def digest(data):
    raw = json.dumps(data, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return "sha256:" + hashlib.sha256(raw.encode("utf-8")).hexdigest()


def fingerprint(rows):
    return digest(sorted((r["guid"], r["hash"]) for r in rows))


def flags(text, waters):
    """Over-inclusive hints for notice review. Never assign a subreach from prose."""
    text = " ".join(html.unescape(re.sub(r"<[^>]*>", " ", text)).lower().split())
    units = set()
    for unit in waters:
        name = unit.removeprefix("water:").replace("-", " ")
        if re.search(r"\b" + re.escape(name) + r"s?\b", text):
            units.add(unit)
    for alias, unit in (("duwamish", "water:green-river"), ("columbia river", "water:lower-columbia-river"),
                        ("carbon river", "water:puyallup-river"), ("hood canal", "ma:12")):
        if alias in text:
            units.add(unit)
    # Lists and ranges are hints. Range notation can also mean a sub-area.
    for match in re.finditer(r"\b(?:marine areas?|ma)\s*#?\s*(\d{1,2}(?:\s*(?:, and|,|/|&|and|through|–|-)\s*\d{1,2})*)", text):
        numbers = set(re.findall(r"(?:2|8)-[12]\b|\d+", match[1]))
        for a, b in re.findall(r"\b(\d{1,2})\s*(?:through|–|-)\s*(\d{1,2})\b", match[1]):
            if 1 <= int(a) < int(b) <= 13:
                numbers.update(str(i) for i in range(int(a), int(b) + 1))
        for number in numbers:
            if number in ("2-1", "2-2", "8-1", "8-2") or (1 <= int(number) <= 13 and number != "8"):
                units.add("ma:" + number)
            elif number == "8":
                units.update(("ma:8-1", "ma:8-2"))
    return {"units": sorted(units), "species": sorted(s for s in SPECIES if re.search(r"\b" + s + r"s?\b", text))}


def parse(raw, now, waters):
    """Reject the whole response if even one row is incomplete or duplicated."""
    if not raw or len(raw) > MAX_BYTES:
        raise ValueError("Bad RSS size")
    xml = raw.decode("utf-8-sig")
    if re.search(r"<!DOCTYPE|<!ENTITY|\x00", xml, re.I):
        raise ValueError("Unsupported XML")
    root = ET.fromstring(xml)
    if root.tag != "rss" or len(root.findall("channel")) != 1:
        raise ValueError("Expected one RSS channel")
    channel = root.find("channel")
    if (not channel.findall("item") or len(channel.findall("item")) != len(root.findall(".//item"))
            or any(x.get("rel") == "next" for x in channel)):
        raise ValueError("Empty or paginated RSS")
    for tag in ("lastBuildDate", "pubDate"):
        for node in channel.findall(tag):
            timestamp(node.text, now)
    rows, seen, links = [], set(), set()
    for item in channel.findall("item"):
        fields = {}
        for field in ("title", "guid", "link", "pubDate", "description"):
            nodes = item.findall(field)
            if len(nodes) != 1 or not (nodes[0].text or "").strip():
                raise ValueError("Missing or duplicate RSS field")
            fields[field] = nodes[0].text.strip()
        guid, link, title = fields["guid"], fields["link"], fields["title"]
        if (not NOTICE.fullmatch(link) or guid in seen or link in links or len(title) > 600 or len(guid) > 512
                or any(c in title + guid for c in "<>")):
            raise ValueError("Invalid notice identity")
        seen.add(guid)
        links.add(link)
        body = fields["description"] + "\n" + (item.findtext("{http://purl.org/rss/1.0/modules/content/}encoded") or "")
        pub = zulu(timestamp(fields["pubDate"], now))
        row = {"guid": guid, "title": title, "link": link, "pub_date": pub,
               "flags": flags(title + "\n" + body, waters)}
        row["hash"] = digest([row, body])
        rows.append(row)
    return sorted(rows, key=lambda r: (r["pub_date"], r["guid"]), reverse=True)


def download():
    req = urllib.request.Request(RSS, headers={
        "User-Agent": "SalishTides/0.1 (+https://github.com/joerussell22/SalishTides)",
        "Accept": "application/rss+xml, application/xml, text/xml", "Cache-Control": "no-cache"})
    with urllib.request.urlopen(req, timeout=15) as r:
        if (r.status != 200 or r.geturl().rstrip("/") != RSS or r.headers.get("Content-Range")
                or not 0 <= int(r.headers.get("Age", 0)) <= TTL.total_seconds()):
            raise ValueError("Unverified RSS response")
        raw = r.read(MAX_BYTES + 1)
        if len(raw) != int(r.headers.get("Content-Length", len(raw))):
            raise ValueError("Truncated RSS response")
        return raw


def historical(path, now):
    """Only retain a previously checked snapshot. Never advance its freshness clock."""
    try:
        old = json.loads(path.read_text(encoding="utf-8"))
        checked = timestamp(old["fetched_ok_at"], now)
        rows = old["notices"]
        if old["feed_url"] != RSS or not rows or old["snapshot_hash"] != fingerprint(rows):
            return None, []
        for r in rows:
            if (not NOTICE.fullmatch(r["link"]) or not r["title"] or not r["guid"]
                    or not re.fullmatch(r"sha256:[0-9a-f]{64}", r["hash"])):
                return None, []
            for field in ("pub_date", "first_seen", "changed_at"):
                if field == "pub_date" or r.get(field) is not None:
                    timestamp(r[field], checked)
        return checked, rows
    except (OSError, ValueError, TypeError, KeyError, OverflowError):
        return None, []


def collect(now, path=OUT):
    out = {"generated_utc": zulu(now), "feed_url": RSS, "source_url": SOURCE,
           "coverage": "advisory_only", "status": "unavailable"}
    previous, old_rows = historical(path, now)
    try:
        units = json.loads((DATA / "units.json").read_text(encoding="utf-8"))["units"]
        waters = [u["id"] for u in units if u["id"].startswith("water:") and "/" not in u["id"]]
        rows = parse(download(), now, waters)
        prior = {r["guid"]: r for r in old_rows}
        for row in rows:
            old = prior.get(row["guid"], {})
            row["first_seen"] = old.get("first_seen", zulu(now))
            row["changed_at"] = zulu(now) if old and old["hash"] != row["hash"] else old.get("changed_at")
        checked, out["status"] = now, "ok"
    except (OSError, ValueError, TypeError, LookupError, OverflowError, ET.ParseError, http.client.HTTPException) as exc:
        checked, rows = previous, old_rows
        if checked and now - checked > TTL:
            out["status"] = "stale"
        out["error"] = "WDFW emergency notices could not be verified"
        if isinstance(exc, urllib.error.HTTPError):
            out["error"] += f" (HTTP {exc.code})"
    out.update(fetched_ok_at=zulu(checked) if checked else None, notices=rows,
               snapshot_hash=fingerprint(rows) if rows else None)
    return out


def main():
    out = collect(dt.datetime.now(dt.timezone.utc))
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile("w", encoding="utf-8", dir=OUT.parent, delete=False) as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(f.name, OUT)
    print("WDFW emergency notices:", out["status"], "stored:", len(out["notices"]))


if __name__ == "__main__":
    main()
