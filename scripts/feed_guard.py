#!/usr/bin/env python3
"""One physical-range guard for every number the collectors read from a public feed.

A feed can answer 200 with a broken number: NaN, Infinity, a 9999 sentinel, a unit slip, or an outright
bad value. Without this guard the collectors wrote it as it came. json.dump turned NaN and Infinity into
tokens that browsers refuse, so the whole file failed to parse, and a plain bad number (a 500 ft tide) was
shown as a NOAA reading. Each collector already turns an exception into status "unavailable" for that
station, so the guard raises and the station fails closed. It never clamps or invents a value.

The limits are guard rails, not facts the site prints. Each is far outside anything the stations we read
can report, so only a broken reply trips one. Standard library only.
"""
import json
import math

LIMITS = {
    "tide_ft_mllw": (-15.0, 30.0),    # tide height, ft above MLLW
    "current_kt": (-15.0, 15.0),      # tidal current, signed knots (flood +, ebb -)
    "direction_deg": (0.0, 360.0),    # compass direction the wind comes from or the current runs
    "wind_kt": (0.0, 150.0),          # sustained wind or gust, knots
    "wind_ms": (0.0, 77.0),           # the same in m/s, as NDBC reports it
    "pressure_hpa": (850.0, 1100.0),  # sea-level pressure
    "water_temp_c": (-3.0, 35.0),     # sea or lake surface water
}


class FeedValueError(ValueError):
    """A feed number that is missing, not a number, not finite, or outside its physical range."""


def num(value, kind):
    """The value as a float, or FeedValueError. kind names a LIMITS row."""
    lo, hi = LIMITS[kind]
    if isinstance(value, bool):
        raise FeedValueError(f"{kind}: {value!r} is not a number")
    try:
        x = float(value)
    except (TypeError, ValueError):
        raise FeedValueError(f"{kind}: {str(value)[:40]!r} is not a number") from None
    if not math.isfinite(x):
        raise FeedValueError(f"{kind}: {x} is not finite")
    if not lo <= x <= hi:
        raise FeedValueError(f"{kind}: {x} is outside {lo}..{hi}")
    return x


def opt(value, kind):
    """num() for an optional field: None stays None."""
    return None if value is None else num(value, kind)


def dump(obj, fh, **kw):
    """json.dump that refuses NaN and Infinity, which would make the whole file unreadable in a browser."""
    json.dump(obj, fh, allow_nan=False, **kw)


def dumps(obj, **kw):
    return json.dumps(obj, allow_nan=False, **kw)
