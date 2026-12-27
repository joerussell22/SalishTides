#!/usr/bin/env python3
"""How long the current stays weak around each NOAA slack (one rule for the whole site).

NOAA's slack time is an instant: "The predicted times of slack water given in this publication indicate
the instant of zero speed, which is only momentary." The time on either side when the current is weak
enough to ignore comes from the same publication, Table 4 (Duration of slack), and it depends on how hard
the current runs: about 2 h where the maximum is 1 kt, under 20 min where it is 6 kt (Tacoma Narrows).

This module writes that window onto every slack event once, in the feeds (predictions.json via
fetch_predictions.py, and boot.json via fetch_boot.py), so every page reads the same window instead of
each one inventing its own (it was a fixed +-1 h in four readers and 20 min in two others).

Rule, word for word from NOAA where quoted:
- Weak current = "weak currents not exceeding 0.1 to 0.5 knot"; we use the 0.5 knot column (WEAK_KT).
- "Table A should be used for all places except those listed below for Table B." Table B is for
  "Deception Pass, Seymour Narrows, Sergius Narrows, Isanotski Strait and all stations in table 2 which
  are referred to them." No station in data/current_stations.csv is one of those (a test checks it).
- "half of the duration will be before and half after the time of slack water."
- "find a separate duration for each maximum speed and take the average of the two as the duration of
  the weak current."
- The row used is the one whose maximum current most nearly agrees with NOAA's predicted maximum (NOAA's
  wording for Table 3). A tie takes the faster row, which gives the shorter window.
- Below 1.0 kt the table prints no row. The 1.0 kt row (120 min) is used: a weaker current stays under
  0.5 kt at least that long, so the window shown is never longer than the weak current.
- Above the last printed row (10.0 kt) there is no window (fail closed). No station here runs that hard.
"""

import datetime as dt

SOURCE = {
    "title": "NOAA Tidal Current Tables 2018, Pacific Coast of North America and Asia, Table 4. Duration of slack",
    "url": "https://tidesandcurrents.noaa.gov/tidetables/2018/pcct2018FullBook.pdf",
    "page": 267,
    "quote": "The predicted times of slack water given in this publication indicate the instant of zero speed, "
             "which is only momentary. There is a period on each side of the slack water, however, during which "
             "the current is so weak that for practical purposes it may be considered negligible.",
}
WEAK_KT = 0.5
# Table A, column "0.5 knot": (maximum current in knots, minutes with a speed not more than 0.5 knot).
TABLE_A = ((1.0, 120), (1.5, 78), (2.0, 58), (3.0, 38), (4.0, 29), (5.0, 23), (6.0, 19), (7.0, 16), (8.0, 14), (9.0, 13), (10.0, 11))
# Table B, same column (Deception Pass and stations referred to it). Kept so a station added there gets its own table.
TABLE_B = ((1.0, 89), (1.5, 52), (2.0, 36), (3.0, 22), (4.0, 17), (5.0, 13), (6.0, 11), (7.0, 9), (8.0, 8))
TABLE_B_PLACES = ("deception pass", "seymour narrows", "sergius narrows", "isanotski strait")


def table_for(station_name):
    name = (station_name or "").lower()
    return TABLE_B if any(p in name for p in TABLE_B_PLACES) else TABLE_A


def weak_minutes(max_kt, table=TABLE_A):
    """Minutes the current stays at or under WEAK_KT around a slack next to a maximum of max_kt; None past the table."""
    if max_kt is None:
        return None
    v = abs(float(max_kt))
    if v <= table[0][0]:
        return table[0][1]
    if v > table[-1][0]:
        return None
    best = None
    for kt, mins in table:
        d = abs(kt - v)
        if best is None or d < best[0] or (d == best[0] and kt > best[1]):
            best = (d, kt, mins)
    return best[2]


def _parse(s):
    return dt.datetime.fromisoformat(s.replace("Z", "+00:00"))


def _iso(t):
    return t.astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def annotate(events, station_name=""):
    """Add weak_min, win_start_utc and win_end_utc to every slack event that has a NOAA maximum on both sides
    (NOAA averages the two). A slack at either end of the list, or next to a maximum beyond the table, gets no
    window (fail closed). Returns events."""
    table = table_for(station_name)
    for i, ev in enumerate(events):
        if ev.get("type") != "slack":
            continue
        for k in ("weak_min", "win_start_utc", "win_end_utc"):
            ev.pop(k, None)
        before = next((e for e in reversed(events[:i]) if e.get("type") in ("flood", "ebb")), None)
        after = next((e for e in events[i + 1:] if e.get("type") in ("flood", "ebb")), None)
        if before is None or after is None:
            continue
        mins = [weak_minutes(e.get("speed_kt"), table) for e in (before, after)]
        if any(m is None for m in mins):
            continue
        dur = sum(mins) / len(mins)
        t = _parse(ev["time_utc"])
        half = dt.timedelta(minutes=dur / 2)
        ev["weak_min"] = int(round(dur))
        ev["win_start_utc"] = _iso(t - half)
        ev["win_end_utc"] = _iso(t + half)
    return events


def feed_rule():
    """What the feed says about its windows, so a reader can show where the number comes from."""
    return {"weak_kt": WEAK_KT, "rule": "NOAA Table 4 (Duration of slack), Table A, 0.5 knot column; half before and half after the slack",
            "source": SOURCE}
