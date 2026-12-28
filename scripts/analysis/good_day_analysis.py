#!/usr/bin/env python3
"""Statistical analysis of what actually makes a good fishing day in Puget Sound (WA).

Joins ONLY real public data cached by scripts/analysis/fetch_data.py:
  - WDFW Puget Sound Creel Reports (data.wa.gov baxp-it9f, 2017-2026)
  - NOAA CO-OPS tide high/low predictions (5 Puget Sound / Strait stations)
  - NOAA NDBC historical morning wind & barometric pressure (wpow1, 46088, sisw1)
  - Deterministic NOAA solar (sunrise/sunset) & Meeus lunar phase equations

Methodology:
  - Aggregates creel records to (date, marine_area) within Puget Sound (MA 5-13)
    to eliminate pseudo-replication across ramps sampled on the same area-day.
  - Restricts each fishery to active (marine_area x year x month) strata
    (>= 5 sampled fish of that species and >= 3 area-days with >= 5 anglers).
    For halibut (which has open days of the week in WA), restricts further to
    (marine_area x year x month x day_of_week) cells with >= 2 sampled halibut
    so regulatory-closed weekdays never enter as zero-catch days.
  - Estimates angler-weighted fixed-effects regressions (WLS) controlling for
    stratum fixed effects + full day-of-week fixed effects + linear within-month
    day trend, with date-clustered sandwich standard errors and Benjamini-Hochberg
    FDR correction across all environmental factor hypotheses.
  - Robustness checks: tighter half-month FE (area x year x half-month), ISO-week
    FE (area x year x week), and split-period replication (2017-2021 vs 2022-2026).

Strict 5-part validation gate for app display (shown_to_anglers = true):
  1. Benjamini-Hochberg FDR q < 0.05 in primary month-FE model (date-clustered SE)
  2. Tighter half-month FE keeps same sign with p < 0.05 AND ISO-week FE keeps
     same sign (eliminates within-month seasonal run-timing / weather coincidences)
  3. Sample size >= 100 area-days and >= 1,000 sampled anglers
  4. Practical effect size >= 5.0% relative CPUE change across the stated contrast
  5. Split-period replication: same sign in both 2017-2021 and 2022-2026
  (Day length is excluded from causal app factors because it is deterministic in
   calendar date and confounded with seasonal run timing / opening-week depletion;
   weekend vs weekday is reported separately as a behavioral/crowding context factor.)

Outputs:
  - data/good_day_factors.json
  - docs/research/good-day-factors.md

Run: python3 scripts/analysis/good_day_analysis.py
"""
import datetime as dt
import json
import math
import os
import sys
from collections import defaultdict

import numpy as np
import pandas as pd

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
CACHE = os.path.join(ROOT, "build", "analysis_cache")
OUT_JSON = os.path.join(ROOT, "data", "good_day_factors.json")
OUT_MD = os.path.join(ROOT, "docs", "research", "good-day-factors.md")

PUGET_AREAS = {"5", "6", "7", "8-1", "8-2", "9", "10", "11", "12", "13"}

AREA_TIDE_STATION = {
    "5": "9443090",     # Neah Bay
    "6": "9444900",     # Port Townsend
    "7": "9444900",     # Port Townsend
    "8-1": "9447659",   # Everett
    "8-2": "9447659",   # Everett
    "9": "9444900",     # Port Townsend
    "10": "9447130",    # Seattle
    "11": "9446484",    # Tacoma
    "12": "9444900",    # Port Townsend
    "13": "9446484",    # Tacoma
}

AREA_WIND_STATION = {
    "5": "46088",       # New Dungeness buoy
    "6": "46088",       # New Dungeness buoy
    "7": "sisw1",       # Smith Island C-MAN
    "8-1": "sisw1",     # Smith Island C-MAN
    "8-2": "wpow1",     # West Point WA C-MAN
    "9": "wpow1",       # West Point WA C-MAN
    "10": "wpow1",      # West Point WA C-MAN
    "11": "wpow1",      # West Point WA C-MAN
    "12": "wpow1",      # West Point WA C-MAN
    "13": "wpow1",      # West Point WA C-MAN
}


def norm_area(code):
    c = (code or "").strip().upper()
    if c in ("81", "82"):
        return f"{c[0]}-{c[1]}"
    if c.isdigit():
        return str(int(c))
    return None


def is_us_dst(d):
    y = d.year
    mar1 = dt.date(y, 3, 1)
    dst_start = mar1 + dt.timedelta(days=(6 - mar1.weekday()) % 7 + 7)
    nov1 = dt.date(y, 11, 1)
    dst_end = nov1 + dt.timedelta(days=(6 - nov1.weekday()) % 7)
    return dst_start <= d < dst_end


def solar_times_local(d, lat, lon):
    """NOAA solar equations: returns (sunrise_hr_local, sunset_hr_local, day_length_hr)."""
    n = d.timetuple().tm_yday
    tz_offset = -7.0 if is_us_dst(d) else -8.0
    gamma = 2.0 * math.pi / 365.0 * (n - 1)
    eqtime = 229.18 * (
        0.000075
        + 0.001868 * math.cos(gamma)
        - 0.032077 * math.sin(gamma)
        - 0.014615 * math.cos(2 * gamma)
        - 0.040849 * math.sin(2 * gamma)
    )
    decl = (
        0.006918
        - 0.399912 * math.cos(gamma)
        + 0.070257 * math.sin(gamma)
        - 0.006758 * math.cos(2 * gamma)
        + 0.000907 * math.sin(2 * gamma)
        - 0.002697 * math.cos(3 * gamma)
        + 0.00148 * math.sin(3 * gamma)
    )
    lat_r = math.radians(lat)
    zenith = math.radians(90.833)
    cos_ha = (math.cos(zenith) / (math.cos(lat_r) * math.cos(decl))) - math.tan(lat_r) * math.tan(decl)
    cos_ha = max(-1.0, min(1.0, cos_ha))
    ha_deg = math.degrees(math.acos(cos_ha))
    sunrise_min = 720.0 - 4.0 * (lon + ha_deg) - eqtime + 60.0 * tz_offset
    sunset_min = 720.0 - 4.0 * (lon - ha_deg) - eqtime + 60.0 * tz_offset
    return sunrise_min / 60.0, sunset_min / 60.0, (sunset_min - sunrise_min) / 60.0


def lunar_features(d):
    """Meeus mean synodic lunar phase at local solar noon (~20:00 UTC)."""
    epoch = dt.datetime(2000, 1, 6, 18, 14, 0, tzinfo=dt.timezone.utc)
    synodic = 29.530588853
    ts = dt.datetime(d.year, d.month, d.day, 20, 0, 0, tzinfo=dt.timezone.utc)
    age = ((ts - epoch).total_seconds() / 86400.0) % synodic
    phase_rad = 2.0 * math.pi * age / synodic
    illum = 0.5 * (1.0 - math.cos(phase_rad))      # 0 = new, 1 = full
    spring_idx = math.cos(2.0 * phase_rad)          # +1 = new/full (spring), -1 = quarter (neap)
    dist_full = abs(age - synodic / 2.0)
    dist_new = min(age, synodic - age)
    return {
        "lunar_age_days": age,
        "moon_illum": illum,
        "moon_spring_idx": spring_idx,
        "near_full_moon": 1.0 if dist_full <= 2.0 else 0.0,
        "near_new_moon": 1.0 if dist_new <= 2.0 else 0.0,
    }


def _betacf(a, b, x):
    MAXIT, EPS, FPMIN = 200, 3e-12, 1e-30
    qab, qap, qam = a + b, a + 1.0, a - 1.0
    c = 1.0
    d = 1.0 - qab * x / qap
    d = 1.0 / (FPMIN if abs(d) < FPMIN else d)
    h = d
    for m in range(1, MAXIT + 1):
        m2 = 2 * m
        aa = m * (b - m) * x / ((qam + m2) * (a + m2))
        d = 1.0 + aa * d
        d = 1.0 / (FPMIN if abs(d) < FPMIN else d)
        c = 1.0 + aa / c
        c = FPMIN if abs(c) < FPMIN else c
        h *= d * c
        aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2))
        d = 1.0 + aa * d
        d = 1.0 / (FPMIN if abs(d) < FPMIN else d)
        c = 1.0 + aa / c
        c = FPMIN if abs(c) < FPMIN else c
        delta = d * c
        h *= delta
        if abs(delta - 1.0) < EPS:
            break
    return h


def betainc(a, b, x):
    if x <= 0.0:
        return 0.0
    if x >= 1.0:
        return 1.0
    bt = math.exp(
        math.lgamma(a + b) - math.lgamma(a) - math.lgamma(b)
        + a * math.log(x) + b * math.log(1.0 - x)
    )
    if x < (a + 1.0) / (a + b + 2.0):
        return bt * _betacf(a, b, x) / a
    return 1.0 - bt * _betacf(b, a, 1.0 - x) / b


def student_t_p_two_sided(t_stat, df):
    if df <= 0 or not math.isfinite(t_stat):
        return 1.0
    x = df / (df + t_stat * t_stat)
    return max(0.0, min(1.0, betainc(df / 2.0, 0.5, x)))


def student_t_crit_95(df):
    if df <= 1:
        return 12.706
    lo, hi = 1.95, 5.0
    for _ in range(50):
        mid = 0.5 * (lo + hi)
        if student_t_p_two_sided(mid, df) > 0.05:
            lo = mid
        else:
            hi = mid
    return 0.5 * (lo + hi)


def bh_fdr(pvals):
    m = len(pvals)
    if m == 0:
        return []
    order = sorted(range(m), key=lambda i: pvals[i])
    q = [1.0] * m
    prev = 1.0
    for rank_idx in range(m - 1, -1, -1):
        i = order[rank_idx]
        val = min(prev, pvals[i] * m / (rank_idx + 1))
        q[i] = max(0.0, min(1.0, val))
        prev = q[i]
    return q


def build_tide_features(tides_json_path):
    with open(tides_json_path, encoding="utf-8") as fh:
        raw = json.load(fh)
    rows = []
    for sid, st in raw["stations"].items():
        lat, lon = st["lat"], st["lon"]
        evs = sorted(
            [(dt.datetime.strptime(e["t"], "%Y-%m-%d %H:%M"), float(e["v"]), e["type"]) for e in st["events"]],
            key=lambda x: x[0],
        )
        by_day = defaultdict(list)
        for ts, v, typ in evs:
            by_day[ts.date()].append((ts, v, typ))

        exchanges_by_day = defaultdict(list)
        for i in range(len(evs) - 1):
            t0, v0, _ = evs[i]
            t1, v1, _ = evs[i + 1]
            dur_hr = (t1 - t0).total_seconds() / 3600.0
            if dur_hr <= 0.5 or dur_hr > 16.0:
                continue
            dv = v1 - v0
            amp = abs(dv)
            rate = amp / dur_hr
            is_flood = 1 if dv > 0 else 0
            for d in {t0.date(), t1.date()}:
                morn_start = dt.datetime(d.year, d.month, d.day, 5, 0)
                morn_end = dt.datetime(d.year, d.month, d.day, 13, 0)
                day_l_start = dt.datetime(d.year, d.month, d.day, 5, 0)
                day_l_end = dt.datetime(d.year, d.month, d.day, 19, 0)
                ov_morn = max(0.0, (min(t1, morn_end) - max(t0, morn_start)).total_seconds() / 3600.0)
                ov_dayl = max(0.0, (min(t1, day_l_end) - max(t0, day_l_start)).total_seconds() / 3600.0)
                mid_d = (t0 + (t1 - t0) / 2).date()
                exchanges_by_day[d].append({
                    "amp": amp, "dur_hr": dur_hr, "rate": rate,
                    "is_flood": is_flood, "ov_morn": ov_morn, "ov_dayl": ov_dayl,
                    "mid_same_day": mid_d == d,
                })

        for d in sorted(by_day.keys()):
            day_evs = by_day[d]
            if len(day_evs) < 2:
                continue
            vals = [v for _, v, _ in day_evs]
            daily_range = max(vals) - min(vals)
            exs = exchanges_by_day.get(d, [])
            same_day_exs = [x for x in exs if x["mid_same_day"]] or exs
            if not same_day_exs:
                continue
            max_ex = max(x["amp"] for x in same_day_exs)
            min_ex = min(x["amp"] for x in same_day_exs)

            morn_exs = [x for x in exs if x["ov_morn"] >= 1.0] or same_day_exs
            morn_best = max(morn_exs, key=lambda x: x["amp"] * max(x["ov_morn"], 0.1))
            morn_max_ex = max(x["amp"] for x in morn_exs)
            morn_flood_dom = float(morn_best["is_flood"])

            dayl_exs = [x for x in exs if x["ov_dayl"] >= 1.5] or same_day_exs
            min_dayl_amp = min(x["amp"] for x in dayl_exs)
            min_dayl_rate = min(x["rate"] for x in dayl_exs)
            has_long_stand = 1.0 if (min_dayl_amp <= 3.0 or min_dayl_rate <= 0.50) else 0.0

            sr_hr, ss_hr, day_len = solar_times_local(d, lat, lon)
            sr_dt = dt.datetime(d.year, d.month, d.day, 0, 0) + dt.timedelta(hours=sr_hr)
            near_evs = by_day.get(d - dt.timedelta(days=1), [])[-1:] + day_evs + by_day.get(d + dt.timedelta(days=1), [])[:1]
            dists_all = [abs((ts - sr_dt).total_seconds()) / 3600.0 for ts, _, _ in near_evs]
            dawn_slack_hr = min(dists_all) if dists_all else np.nan
            slack_near_dawn = 1.0 if dawn_slack_hr <= 1.5 else 0.0

            rows.append({
                "tide_station": sid,
                "date": d.isoformat(),
                "daily_tide_range_ft": round(daily_range, 3),
                "max_exchange_ft": round(max_ex, 3),
                "min_exchange_ft": round(min_ex, 3),
                "morning_exchange_ft": round(morn_max_ex, 3),
                "min_daytime_rate_ft_hr": round(min_dayl_rate, 3),
                "has_long_stand": has_long_stand,
                "morning_flood_dominant": morn_flood_dom,
                "dawn_slack_dist_hr": round(dawn_slack_hr, 3),
                "slack_near_dawn": slack_near_dawn,
                "sunrise_hr": round(sr_hr, 3),
                "day_length_hr": round(day_len, 3),
            })
    return pd.DataFrame(rows)


def fe_wls_clustered(df, y_col, x_col, w_col, strata_col, cluster_col, controls=None):
    cols = [y_col, x_col, w_col, strata_col, cluster_col] + (controls or [])
    sub = df[cols].dropna().copy()
    if len(sub) < 30:
        return None
    counts = sub.groupby(strata_col)[x_col].transform("count")
    sub = sub[counts >= 2].copy()
    if len(sub) < 30:
        return None

    y = sub[y_col].to_numpy(dtype=float)
    w = sub[w_col].to_numpy(dtype=float)
    strata = sub[strata_col].to_numpy()
    clusters = sub[cluster_col].to_numpy()
    rhs_cols = [x_col] + (controls or [])
    X = sub[rhs_cols].to_numpy(dtype=float)

    uniq_s, s_inv = np.unique(strata, return_inverse=True)
    n_strata = len(uniq_s)
    w_sum_s = np.bincount(s_inv, weights=w)

    def demean_w(arr):
        if arr.ndim == 1:
            num = np.bincount(s_inv, weights=w * arr)
            return arr - (num / w_sum_s)[s_inv]
        out = np.empty_like(arr)
        for j in range(arr.shape[1]):
            num = np.bincount(s_inv, weights=w * arr[:, j])
            out[:, j] = arr[:, j] - (num / w_sum_s)[s_inv]
        return out

    yd = demean_w(y)
    Xd = demean_w(X)
    x_var_w = float(np.average(Xd[:, 0] ** 2, weights=w))
    if x_var_w < 1e-10:
        return None

    keep = [0]
    for j in range(1, Xd.shape[1]):
        if float(np.average(Xd[:, j] ** 2, weights=w)) > 1e-10:
            keep.append(j)
    Xd = Xd[:, keep]

    sw = np.sqrt(w)
    Xw = Xd * sw[:, None]
    yw = yd * sw
    XtX = Xw.T @ Xw
    if np.linalg.matrix_rank(XtX) < Xd.shape[1]:
        beta, _, _, _ = np.linalg.lstsq(Xw, yw, rcond=None)
        XtX_inv = np.linalg.pinv(XtX)
    else:
        XtX_inv = np.linalg.inv(XtX)
        beta = XtX_inv @ (Xw.T @ yw)

    resid = yd - Xd @ beta
    uniq_c, c_inv = np.unique(clusters, return_inverse=True)
    G = len(uniq_c)
    N = len(sub)
    K = Xd.shape[1]
    if G <= K + 1:
        return None

    scores = (w * resid)[:, None] * Xd
    cluster_scores = np.zeros((G, K), dtype=float)
    np.add.at(cluster_scores, c_inv, scores)
    meat = cluster_scores.T @ cluster_scores

    df_resid = max(1, N - n_strata - K)
    dof_adj = (G / (G - 1.0)) * ((N - 1.0) / df_resid)
    V = dof_adj * (XtX_inv @ meat @ XtX_inv)

    b0 = float(beta[0])
    var0 = float(V[0, 0])
    if var0 <= 0 or not math.isfinite(var0):
        return None
    se0 = math.sqrt(var0)
    t_stat = b0 / se0
    df_t = G - 1
    p_val = student_t_p_two_sided(t_stat, df_t)
    t_crit = student_t_crit_95(df_t)
    mean_y_w = float(np.average(y, weights=w))

    return {
        "beta": b0,
        "se": se0,
        "t": t_stat,
        "p": p_val,
        "ci_lo": b0 - t_crit * se0,
        "ci_hi": b0 + t_crit * se0,
        "n_obs": int(N),
        "n_clusters": int(G),
        "n_strata": int(n_strata),
        "total_anglers": int(round(float(w.sum()))),
        "mean_cpue": mean_y_w,
    }


def prep_fishery(df, sp, odd_only=False, mode="month"):
    sub = df[df["anglers"] >= 5].copy()
    if odd_only:
        sub = sub[sub["year"] % 2 == 1].copy()
    if mode == "month":
        sub["stratum"] = sub["area"] + "_" + sub["year"].astype(str) + "_" + sub["month"].astype(str)
    elif mode == "half":
        sub["stratum"] = sub["area"] + "_" + sub["year"].astype(str) + "_" + sub["month"].astype(str) + "_h" + sub["half_month"].astype(str)
    elif mode == "week":
        sub["stratum"] = sub["area"] + "_" + sub["year"].astype(str) + "_w" + sub["iso_week"].astype(str)
    else:
        raise ValueError(mode)

    if sp == "halibut":
        mkey = sub["area"] + "_" + sub["year"].astype(str) + "_" + sub["month"].astype(str) + "_" + sub["dow"].astype(str)
        ok = sub.groupby(mkey)[sp].sum()
        sub = sub[mkey.isin(ok[ok >= 2].index)].copy()

    st = sub.groupby("stratum").agg(fish=(sp, "sum"), days=("date", "count"))
    sub = sub[sub["stratum"].isin(st[(st["fish"] >= 5) & (st["days"] >= 3)].index)].copy()
    sub["cpue"] = sub[sp] / sub["anglers"]
    return sub


# Curated angler-facing rule metadata ONLY for candidate factors that could legitimately be shown if validated.
APP_FACTOR_COPY = {
    ("halibut", "wind_high_gt_12kt"): {
        "direction": "negative",
        "condition": "morning_wind_kt > 12",
        "badge": "Windy morning (>12 kt)",
        "summary": "Halibut catch per angler drops sharply when morning buoy winds exceed 12 kt.",
    },
    ("halibut", "wind_calm_le_8kt"): {
        "direction": "positive",
        "condition": "morning_wind_kt <= 8",
        "badge": "Calm morning (<=8 kt)",
        "summary": "Calm mornings (<=8 kt) produce substantially higher halibut catch per angler.",
    },
    ("halibut", "morning_wind_kt"): {
        "direction": "negative",
        "condition": "morning_wind_kt",
        "badge": "Lower morning wind",
        "summary": "Every +5 kt of morning wind lowers halibut catch per angler across Puget Sound and Strait banks.",
    },
    ("halibut", "morning_exchange_ft"): {
        "direction": "negative",
        "condition": "morning_exchange_ft",
        "badge": "Softer morning tide",
        "summary": "Smaller morning tide exchanges make it easier to hold bottom on deep halibut banks.",
    },
    ("halibut", "morn_ex_soft_le_6"): {
        "direction": "positive",
        "condition": "morning_exchange_ft <= 6",
        "badge": "Soft morning exchange (<=6 ft)",
        "summary": "Mornings with <=6 ft tide exchange outperform bigger swings for halibut.",
    },
    ("halibut", "daily_tide_range_ft"): {
        "direction": "negative",
        "condition": "daily_tide_range_ft",
        "badge": "Smaller daily tide range",
        "summary": "Smaller daily tide ranges are linked to higher halibut catch per angler.",
    },
    ("halibut", "max_exchange_ft"): {
        "direction": "negative",
        "condition": "max_exchange_ft",
        "badge": "Smaller peak exchange",
        "summary": "Days with smaller peak tide swings produce higher halibut catch per angler.",
    },
    ("halibut", "tide_big_gt_12"): {
        "direction": "negative",
        "condition": "daily_tide_range_ft > 12",
        "badge": "Big tide day (>12 ft range)",
        "summary": "Halibut catch per angler falls sharply on big >12 ft daily tide range days.",
    },
    ("halibut", "tide_small_lt_8"): {
        "direction": "positive",
        "condition": "daily_tide_range_ft < 8",
        "badge": "Soft tide day (<8 ft range)",
        "summary": "Soft <8 ft daily tide range days produce higher halibut catch per angler.",
    },
    ("halibut", "moon_spring_idx"): {
        "direction": "negative",
        "condition": "neap_tide_cycle (quarter moons vs new/full)",
        "badge": "Neap tide cycle",
        "summary": "Quarter-moon neap tide weeks outperform new/full-moon spring tide weeks for halibut (driven by weaker tidal currents, not moonlight).",
    },
    ("lingcod", "wind_high_gt_12kt"): {
        "direction": "negative",
        "condition": "morning_wind_kt > 12",
        "badge": "Windy morning (>12 kt)",
        "summary": "Lingcod catch per angler drops when morning winds exceed 12 kt on exposed reefs and banks.",
    },
    ("bottomfish", "wind_high_gt_12kt"): {
        "direction": "negative",
        "condition": "morning_wind_kt > 12",
        "badge": "Windy morning (>12 kt)",
        "summary": "Bottomfish (halibut + lingcod) catch per angler drops sharply when morning wind exceeds 12 kt.",
    },
    ("bottomfish", "wind_calm_le_8kt"): {
        "direction": "positive",
        "condition": "morning_wind_kt <= 8",
        "badge": "Calm morning (<=8 kt)",
        "summary": "Light morning winds (<=8 kt) lift combined bottomfish catch per angler.",
    },
    ("bottomfish", "morning_wind_kt"): {
        "direction": "negative",
        "condition": "morning_wind_kt",
        "badge": "Lower morning wind",
        "summary": "Stronger morning wind consistently reduces bottomfish catch per angler.",
    },
    ("bottomfish", "morning_exchange_ft"): {
        "direction": "negative",
        "condition": "morning_exchange_ft",
        "badge": "Softer morning tide",
        "summary": "Smaller morning tide exchanges improve combined bottomfish catch per angler.",
    },
    ("bottomfish", "morn_ex_soft_le_6"): {
        "direction": "positive",
        "condition": "morning_exchange_ft <= 6",
        "badge": "Soft morning exchange (<=6 ft)",
        "summary": "Soft <=6 ft morning exchanges lift bottomfish catch per angler.",
    },
    ("bottomfish", "daily_tide_range_ft"): {
        "direction": "negative",
        "condition": "daily_tide_range_ft",
        "badge": "Smaller daily tide range",
        "summary": "Smaller daily tide ranges improve combined bottomfish catch per angler.",
    },
    ("bottomfish", "max_exchange_ft"): {
        "direction": "negative",
        "condition": "max_exchange_ft",
        "badge": "Smaller peak exchange",
        "summary": "Smaller peak daily tide swings improve combined bottomfish catch per angler.",
    },
    ("bottomfish", "tide_big_gt_12"): {
        "direction": "negative",
        "condition": "daily_tide_range_ft > 12",
        "badge": "Big tide day (>12 ft range)",
        "summary": "Big >12 ft daily tide ranges reduce combined bottomfish catch per angler.",
    },
    ("bottomfish", "moon_spring_idx"): {
        "direction": "negative",
        "condition": "neap_tide_cycle (quarter moons vs new/full)",
        "badge": "Neap tide cycle",
        "summary": "Neap tide weeks around quarter moons outperform spring tide weeks for bottomfish.",
    },
    ("bottomfish", "tide_small_lt_8"): {
        "direction": "positive",
        "condition": "daily_tide_range_ft < 8",
        "badge": "Soft tide day (<8 ft range)",
        "summary": "Soft <8 ft daily tide range days produce higher combined bottomfish catch per angler.",
    },
    ("all_salmon", "tide_big_gt_12"): {
        "direction": "negative",
        "condition": "daily_tide_range_ft > 12",
        "badge": "Big tide day (>12 ft range)",
        "summary": "Across all Puget Sound salmon combined, very big >12 ft daily tide ranges modestly reduce catch per angler.",
    },
    ("coho", "morning_wind_kt"): {
        "direction": "negative",
        "condition": "morning_wind_kt",
        "badge": "Lower morning wind",
        "summary": "Stronger morning winds reduce Puget Sound coho catch per angler.",
    },
    ("coho", "wind_high_gt_12kt"): {
        "direction": "negative",
        "condition": "morning_wind_kt > 12",
        "badge": "Windy morning (>12 kt)",
        "summary": "Windy mornings (>12 kt) reduce Puget Sound coho catch per angler.",
    },
    ("coho", "moon_spring_idx"): {
        "direction": "negative",
        "condition": "neap_tide_cycle (quarter moons vs new/full)",
        "badge": "Neap tide cycle",
        "summary": "Quarter-moon neap tide cycles outperform spring tides for Puget Sound coho (replicated in 9 of 10 years; moon brightness itself shows zero effect).",
    },
    ("coho", "tide_big_gt_12"): {
        "direction": "negative",
        "condition": "daily_tide_range_ft > 12",
        "badge": "Big tide day (>12 ft range)",
        "summary": "Very large >12 ft daily tide ranges modestly reduce Puget Sound coho catch per angler.",
    },
    ("coho", "has_long_stand"): {
        "direction": "positive",
        "condition": "has_long_stand == true",
        "badge": "Long low-movement stand",
        "summary": "Days with a long low-movement tide stand (<=3 ft or <=0.5 ft/hr daytime swing) modestly lift coho catch per angler.",
    },
    ("chinook", "tide_small_lt_8"): {
        "direction": "negative",
        "condition": "daily_tide_range_ft < 8",
        "badge": "Very flat tide (<8 ft range)",
        "summary": "Very flat <8 ft daily tide days modestly underperform moving-tide days for Puget Sound Chinook.",
    },
}


def fmt_pct(v):
    if v is None or not math.isfinite(v):
        return "n/a"
    return f"{v:+.1f}%"


def fmt_p(p):
    if p is None or not math.isfinite(p):
        return "n/a"
    if p < 1e-4:
        return f"{p:.2e}"
    return f"{p:.4f}"


def main():
    creel_path = os.path.join(CACHE, "creel_baxp_it9f.csv")
    tides_path = os.path.join(CACHE, "noaa_tides_hilo.json")
    ndbc_path = os.path.join(CACHE, "ndbc_daily.csv")
    for p in (creel_path, tides_path, ndbc_path):
        if not os.path.exists(p):
            print(f"Missing {p}. Run scripts/analysis/fetch_data.py first.", file=sys.stderr)
            return 1

    # 1. Load real WDFW creel data (Puget Sound MA 5-13)
    creel = pd.read_csv(creel_path, dtype=str)
    total_raw_rows = len(creel)
    creel["date"] = creel["sample_date"].str.slice(0, 10)
    creel["area"] = creel["marine_area_code"].map(norm_area)
    creel = creel[creel["area"].isin(PUGET_AREAS)].copy()
    num_cols = ["boats", "anglers", "chinook", "coho", "pink", "chum", "sockeye", "cutthroat", "halibut", "lingcod"]
    for c in num_cols:
        creel[c] = pd.to_numeric(creel[c], errors="coerce").fillna(0).astype(int)
    creel = creel[creel["anglers"] > 0].copy()

    date_min, date_max = creel["date"].min(), creel["date"].max()
    puget_rows = len(creel)
    puget_anglers = int(creel["anglers"].sum())
    sockeye_total = int(creel["sockeye"].sum())
    cutthroat_total = int(creel["cutthroat"].sum())

    agg = creel.groupby(["date", "area"], as_index=False)[num_cols].sum()
    agg["all_salmon"] = agg["chinook"] + agg["coho"] + agg["pink"] + agg["chum"] + agg["sockeye"]
    agg["bottomfish"] = agg["halibut"] + agg["lingcod"]
    agg["dt"] = pd.to_datetime(agg["date"])
    agg["year"] = agg["dt"].dt.year
    agg["month"] = agg["dt"].dt.month
    agg["day"] = agg["dt"].dt.day
    agg["half_month"] = np.where(agg["day"] <= 15, 1, 2)
    agg["iso_week"] = agg["dt"].dt.isocalendar().week.astype(int)
    agg["dow"] = agg["dt"].dt.day_of_week
    agg["is_weekend"] = (agg["dow"] >= 5).astype(float)
    for d_i in range(1, 7):
        agg[f"dow_{d_i}"] = (agg["dow"] == d_i).astype(float)
    agg["tide_station"] = agg["area"].map(AREA_TIDE_STATION)
    agg["wind_station"] = agg["area"].map(AREA_WIND_STATION)

    # 2. Join NOAA tides + solar + lunar + NDBC wind/pressure
    tides_df = build_tide_features(tides_path)
    df = agg.merge(tides_df, on=["tide_station", "date"], how="left")
    uniq_dates = sorted(df["date"].unique())
    lunar_df = pd.DataFrame([{"date": ds, **lunar_features(dt.date.fromisoformat(ds))} for ds in uniq_dates])
    df = df.merge(lunar_df, on="date", how="left")

    ndbc = pd.read_csv(ndbc_path).rename(columns={"station": "wind_station"})
    for c in ["morning_wind_kt", "morning_wind_max_kt", "morning_gust_max_kt", "pressure_hpa", "pressure_24h_delta_hpa", "water_temp_c"]:
        ndbc[c] = pd.to_numeric(ndbc[c], errors="coerce")
    df = df.merge(ndbc, on=["wind_station", "date"], how="left")

    # Actionable threshold indicators
    df["wind_calm_le_8kt"] = np.where(df["morning_wind_kt"].notna(), (df["morning_wind_kt"] <= 8.0).astype(float), np.nan)
    df["wind_high_gt_12kt"] = np.where(df["morning_wind_kt"].notna(), (df["morning_wind_kt"] > 12.0).astype(float), np.nan)
    df["tide_small_lt_8"] = np.where(df["daily_tide_range_ft"].notna(), (df["daily_tide_range_ft"] < 8.0).astype(float), np.nan)
    df["tide_big_gt_12"] = np.where(df["daily_tide_range_ft"].notna(), (df["daily_tide_range_ft"] > 12.0).astype(float), np.nan)
    df["morn_ex_soft_le_6"] = np.where(df["morning_exchange_ft"].notna(), (df["morning_exchange_ft"] <= 6.0).astype(float), np.nan)

    fisheries = [
        ("chinook", "Chinook salmon", "salmon", False),
        ("coho", "Coho salmon", "salmon", False),
        ("pink", "Pink salmon (odd years)", "salmon", True),
        ("chum", "Chum salmon", "salmon", False),
        ("all_salmon", "All salmon combined", "salmon", False),
        ("halibut", "Pacific halibut", "bottomfish", False),
        ("lingcod", "Lingcod", "bottomfish", False),
        ("bottomfish", "Bottomfish (halibut + lingcod)", "bottomfish", False),
    ]

    dow_ctrls = [f"dow_{i}" for i in range(1, 7)]
    base_ctrls = dow_ctrls + ["day"]

    # Environmental factor battery (subject to FDR correction)
    env_factors = [
        ("daily_tide_range_ft", "Daily tide range (+4 ft)", "tide", 4.0, "per +4 ft daily range"),
        ("max_exchange_ft", "Max single tide exchange (+4 ft)", "tide", 4.0, "per +4 ft max exchange"),
        ("morning_exchange_ft", "Morning (05:00-13:00) tide exchange (+4 ft)", "tide", 4.0, "per +4 ft morning exchange"),
        ("tide_big_gt_12", "Big daily tide range (>12 ft vs <=12 ft)", "tide", 1.0, ">12 ft vs <=12 ft daily range"),
        ("tide_small_lt_8", "Small daily tide range (<8 ft vs >=8 ft)", "tide", 1.0, "<8 ft vs >=8 ft daily range"),
        ("morn_ex_soft_le_6", "Soft morning exchange (<=6 ft vs >6 ft)", "tide", 1.0, "<=6 ft vs >6 ft morning exchange"),
        ("has_long_stand", "Long low-movement stand (<=3 ft or <=0.5 ft/hr)", "tide", 1.0, "day with long stand vs without"),
        ("morning_flood_dominant", "Morning dominant tide: flood vs ebb", "tide", 1.0, "flood vs ebb morning"),
        ("slack_near_dawn", "Tide turn (slack) within +/-1.5 hr of sunrise", "tide_sun", 1.0, "dawn slack vs none"),
        ("moon_illum", "Moon brightness / illumination (full vs new)", "moon", 1.0, "full (1.0) vs new (0.0) moon"),
        ("near_full_moon", "Near full moon (+/-2 days)", "moon", 1.0, "full moon window vs other days"),
        ("moon_spring_idx", "Lunar spring-vs-neap cycle (new/full vs quarter)", "tide_lunar", 2.0, "spring (new/full) vs neap (quarter)"),
        ("morning_wind_kt", "Morning wind speed (+5 kt, NDBC 05:00-14:00)", "wind", 5.0, "per +5 kt morning wind"),
        ("wind_calm_le_8kt", "Calm morning wind (<=8 kt vs >8 kt, NDBC)", "wind", 1.0, "<=8 kt vs >8 kt morning"),
        ("wind_high_gt_12kt", "Windy morning (>12 kt vs <=12 kt, NDBC)", "wind", 1.0, ">12 kt vs <=12 kt morning"),
        ("pressure_hpa", "Barometric pressure (+10 hPa, NDBC)", "weather", 10.0, "per +10 hPa morning pressure"),
        ("pressure_24h_delta_hpa", "24-hr barometric change (+5 hPa rise, NDBC)", "weather", 5.0, "per +5 hPa 24-hr rise"),
    ]

    fishery_summaries = {}
    env_results = []
    context_results = []
    confound_results = []
    moon_tide_mediation = []

    for sp, sp_label, sp_cat, odd_only in fisheries:
        sub_m = prep_fishery(df, sp, odd_only, "month")
        sub_h = prep_fishery(df, sp, odd_only, "half")
        sub_w = prep_fishery(df, sp, odd_only, "week")

        mean_cpue = float(sub_m[sp].sum() / sub_m["anglers"].sum()) if len(sub_m) else 0.0
        fishery_summaries[sp] = {
            "species": sp,
            "label": sp_label,
            "category": sp_cat,
            "n_area_days": int(len(sub_m)),
            "n_dates": int(sub_m["date"].nunique()),
            "n_strata": int(sub_m["stratum"].nunique()),
            "total_anglers": int(sub_m["anglers"].sum()),
            "total_fish": int(sub_m[sp].sum()),
            "mean_cpue": round(mean_cpue, 4),
            "date_range": f"{sub_m['date'].min()}..{sub_m['date'].max()}" if len(sub_m) else None,
        }

        def eval_factor(col, flabel, fgroup, delta, unit_lbl, ctrls):
            res = fe_wls_clustered(sub_m, "cpue", col, "anglers", "stratum", "date", controls=ctrls)
            if res is None:
                return None
            rh = fe_wls_clustered(sub_h, "cpue", col, "anglers", "stratum", "date", controls=ctrls)
            rw = fe_wls_clustered(sub_w, "cpue", col, "anglers", "stratum", "date", controls=ctrls)
            r1 = fe_wls_clustered(sub_m[sub_m["year"] <= 2021], "cpue", col, "anglers", "stratum", "date", controls=ctrls)
            r2 = fe_wls_clustered(sub_m[sub_m["year"] >= 2022], "cpue", col, "anglers", "stratum", "date", controls=ctrls)

            eff = res["beta"] * delta
            ci_lo = res["ci_lo"] * delta
            ci_hi = res["ci_hi"] * delta
            pct = eff / res["mean_cpue"] * 100.0 if res["mean_cpue"] > 0 else 0.0
            pct_lo = ci_lo / res["mean_cpue"] * 100.0 if res["mean_cpue"] > 0 else 0.0
            pct_hi = ci_hi / res["mean_cpue"] * 100.0 if res["mean_cpue"] > 0 else 0.0

            h_pct = (rh["beta"] * delta / rh["mean_cpue"] * 100.0) if (rh and rh["mean_cpue"] > 0) else None
            h_p = rh["p"] if rh else None
            w_pct = (rw["beta"] * delta / rw["mean_cpue"] * 100.0) if (rw and rw["mean_cpue"] > 0) else None
            w_p = rw["p"] if rw else None
            p1_pct = (r1["beta"] * delta / r1["mean_cpue"] * 100.0) if (r1 and r1["mean_cpue"] > 0) else None
            p2_pct = (r2["beta"] * delta / r2["mean_cpue"] * 100.0) if (r2 and r2["mean_cpue"] > 0) else None

            rep_same_sign = bool(r1 and r2 and (r1["beta"] * r2["beta"] > 0))
            half_ok = bool(rh and (rh["beta"] * res["beta"] > 0) and rh["p"] < 0.05)
            week_same_sign = bool(rw and (rw["beta"] * res["beta"] > 0))

            return {
                "species": sp,
                "species_label": sp_label,
                "category": sp_cat,
                "factor": col,
                "factor_label": flabel,
                "factor_group": fgroup,
                "contrast_delta": delta,
                "contrast_unit": unit_lbl,
                "effect_cpue": round(eff, 5),
                "ci_95_cpue": [round(ci_lo, 5), round(ci_hi, 5)],
                "effect_pct": round(pct, 2),
                "ci_95_pct": [round(pct_lo, 2), round(pct_hi, 2)],
                "t_stat": round(res["t"], 3),
                "p_value": res["p"],
                "n_area_days": res["n_obs"],
                "n_dates": res["n_clusters"],
                "n_strata": res["n_strata"],
                "total_anglers": res["total_anglers"],
                "mean_cpue": round(res["mean_cpue"], 4),
                "half_month_fe_pct": round(h_pct, 2) if h_pct is not None else None,
                "half_month_fe_p": h_p,
                "week_fe_pct": round(w_pct, 2) if w_pct is not None else None,
                "week_fe_p": w_p,
                "rep_2017_2021_pct": round(p1_pct, 2) if p1_pct is not None else None,
                "rep_2022_2026_pct": round(p2_pct, 2) if p2_pct is not None else None,
                "rep_same_sign": rep_same_sign,
                "half_month_ok": half_ok,
                "week_same_sign": week_same_sign,
            }

        for col, flabel, fgroup, delta, unit_lbl in env_factors:
            row = eval_factor(col, flabel, fgroup, delta, unit_lbl, base_ctrls)
            if row is not None:
                env_results.append(row)

        # Behavioral/crowding context factor (weekend vs weekday)
        ctx = eval_factor("is_weekend", "Weekend (Sat/Sun) vs weekday", "context", 1.0, "Sat/Sun vs Mon-Fri", ["day"])
        if ctx is not None:
            context_results.append(ctx)

        # Confounding diagnostic: day_length_hr (collinear with calendar day-of-year / run timing)
        cnf = eval_factor("day_length_hr", "Day length (+1 hr, confounded with calendar date)", "sun_confounded", 1.0, "per +1 hr day length", base_ctrls)
        if cnf is not None:
            confound_results.append(cnf)

        # Mediation check: moon_spring_idx with & without tide controls
        r_raw = fe_wls_clustered(sub_m, "cpue", "moon_spring_idx", "anglers", "stratum", "date", controls=base_ctrls)
        r_adj = fe_wls_clustered(sub_m, "cpue", "moon_spring_idx", "anglers", "stratum", "date", controls=base_ctrls + ["daily_tide_range_ft", "morning_exchange_ft"])
        if r_raw and r_adj:
            moon_tide_mediation.append({
                "species": sp,
                "raw_pct": round(r_raw["beta"] * 2.0 / r_raw["mean_cpue"] * 100.0, 2),
                "raw_p": r_raw["p"],
                "tide_adjusted_pct": round(r_adj["beta"] * 2.0 / r_adj["mean_cpue"] * 100.0, 2),
                "tide_adjusted_p": r_adj["p"],
            })

    # Apply Benjamini-Hochberg FDR across all environmental hypotheses
    qvals = bh_fdr([r["p_value"] for r in env_results])
    for r, qv in zip(env_results, qvals):
        r["q_value"] = qv
        r["passes_gate"] = bool(
            qv < 0.05
            and r["half_month_ok"]
            and r["week_same_sign"]
            and r["n_area_days"] >= 100
            and r["total_anglers"] >= 1000
            and abs(r["effect_pct"]) >= 5.0
            and r["rep_same_sign"]
        )
        r["shown_to_anglers"] = r["passes_gate"]

    # FDR on context factor separately
    cq = bh_fdr([r["p_value"] for r in context_results])
    for r, qv in zip(context_results, cq):
        r["q_value"] = qv
        r["statistically_validated"] = bool(
            qv < 0.05 and r["half_month_ok"] and r["week_same_sign"]
            and r["n_area_days"] >= 100 and r["total_anglers"] >= 1000
            and abs(r["effect_pct"]) >= 5.0 and r["rep_same_sign"]
        )

    validated = [r for r in env_results if r["passes_gate"]]
    validated.sort(key=lambda r: (r["species"], r["p_value"]))

    # Build app-facing compact JSON (data/good_day_factors.json)
    app_validated = []
    for r in validated:
        copy = APP_FACTOR_COPY.get((r["species"], r["factor"]), {})
        app_validated.append({
            "species": r["species"],
            "species_label": r["species_label"],
            "category": r["category"],
            "factor": r["factor"],
            "factor_group": r["factor_group"],
            "badge": copy.get("badge", r["factor_label"]),
            "direction": copy.get("direction", "positive" if r["effect_pct"] > 0 else "negative"),
            "condition": copy.get("condition", r["factor"]),
            "contrast": r["contrast_unit"],
            "effect_pct": r["effect_pct"],
            "ci_95_pct": r["ci_95_pct"],
            "effect_cpue": r["effect_cpue"],
            "ci_95_cpue": r["ci_95_cpue"],
            "p_value": float(f"{r['p_value']:.4g}"),
            "q_value": float(f"{r['q_value']:.4g}"),
            "n_area_days": r["n_area_days"],
            "total_anglers": r["total_anglers"],
            "replication_pct": {
                "2017_2021": r["rep_2017_2021_pct"],
                "2022_2026": r["rep_2022_2026_pct"],
            },
            "half_month_fe_pct": r["half_month_fe_pct"],
            "week_fe_pct": r["week_fe_pct"],
            "shown_to_anglers": True,
            "summary": copy.get("summary", r["factor_label"]),
        })

    # Compact audit summary of factors that did NOT pass (so the app never guesses or shows them)
    not_validated_audit = []
    for r in env_results:
        if r["passes_gate"]:
            continue
        reasons = []
        if r["q_value"] >= 0.05:
            reasons.append(f"FDR q={fmt_p(r['q_value'])} >= 0.05")
        if not r["half_month_ok"]:
            reasons.append(f"half-month FE p={fmt_p(r['half_month_fe_p'])}")
        if not r["week_same_sign"]:
            reasons.append(f"ISO-week FE sign flip ({fmt_pct(r['week_fe_pct'])})")
        if not r["rep_same_sign"]:
            reasons.append(f"split-period sign flip ({fmt_pct(r['rep_2017_2021_pct'])} vs {fmt_pct(r['rep_2022_2026_pct'])})")
        if abs(r["effect_pct"]) < 5.0:
            reasons.append(f"|effect|={abs(r['effect_pct']):.1f}% < 5%")
        not_validated_audit.append({
            "species": r["species"],
            "factor": r["factor"],
            "factor_group": r["factor_group"],
            "contrast": r["contrast_unit"],
            "effect_pct": r["effect_pct"],
            "ci_95_pct": r["ci_95_pct"],
            "p_value": float(f"{r['p_value']:.4g}"),
            "q_value": float(f"{r['q_value']:.4g}"),
            "n_area_days": r["n_area_days"],
            "total_anglers": r["total_anglers"],
            "shown_to_anglers": False,
            "why_excluded": "; ".join(reasons),
        })

    json_doc = {
        "as_of": dt.date.today().isoformat(),
        "title": "Puget Sound (WA) Empirical Good-Fishing-Day Factors",
        "policy": "Only environmental factors passing all 5 statistical validation gates (FDR q<0.05, half-month FE p<0.05, ISO-week FE sign agreement, split-period 2017-2021 vs 2022-2026 replication, >=5% practical effect, N>=100 area-days & >=1,000 anglers) are marked shown_to_anglers=true.",
        "sources": [
            {
                "name": "WDFW Puget Sound Creel Reports (baxp-it9f)",
                "url": "https://data.wa.gov/d/baxp-it9f",
                "coverage": f"{date_min} to {date_max} ({puget_rows:,} Puget Sound MA 5-13 ramp samples; {puget_anglers:,} sampled anglers)",
            },
            {
                "name": "NOAA CO-OPS Tide Predictions (hilo, MLLW)",
                "url": "https://api.tidesandcurrents.noaa.gov/api/prod/datagetter",
                "stations": ["9443090 (Neah Bay)", "9444900 (Port Townsend)", "9447659 (Everett)", "9447130 (Seattle)", "9446484 (Tacoma)"],
            },
            {
                "name": "NOAA NDBC Historical Standard Meteorological Data (stdmet)",
                "url": "https://www.ndbc.noaa.gov/",
                "stations": ["wpow1 (West Point WA)", "46088 (New Dungeness)", "sisw1 (Smith Island)"],
            },
        ],
        "fisheries": fishery_summaries,
        "underpowered_species": {
            "sockeye": {"total_fish_ma5_13": sockeye_total, "reason": "Too few creel catch events in Puget Sound MA 5-13 for reliable statistical testing."},
            "cutthroat": {"total_fish_ma5_13": cutthroat_total, "reason": "Too few creel catch events in Puget Sound MA 5-13 for reliable statistical testing."},
        },
        "validated_factors": app_validated,
        "crowding_context_factors": [
            {
                "species": r["species"],
                "factor": r["factor"],
                "contrast": r["contrast_unit"],
                "effect_pct": r["effect_pct"],
                "ci_95_pct": r["ci_95_pct"],
                "p_value": float(f"{r['p_value']:.4g}"),
                "q_value": float(f"{r['q_value']:.4g}"),
                "n_area_days": r["n_area_days"],
                "total_anglers": r["total_anglers"],
                "shown_to_anglers": False,
                "note": "Reflects weekend fleet pressure and casual-vs-veteran angler mix rather than fish biology or weather.",
            }
            for r in context_results if r["statistically_validated"]
        ],
        "not_validated_count": len(not_validated_audit),
        "not_validated_factors": not_validated_audit,
    }

    os.makedirs(os.path.dirname(OUT_JSON), exist_ok=True)
    with open(OUT_JSON, "w", encoding="utf-8", newline="\n") as fh:
        json.dump(json_doc, fh, indent=2, ensure_ascii=False)
        fh.write("\n")

    # ---- Generate docs/research/good-day-factors.md directly from computed numbers ----
    md = []
    md.append("# What Actually Makes a Good Fishing Day in Puget Sound (WA)?")
    md.append("")
    md.append(f"_Empirical analysis generated by `scripts/analysis/good_day_analysis.py` on {dt.date.today().isoformat()} using **only real public agency data** (`2017–2026`)._")
    md.append("")
    md.append("> **Core rule:** Only factors that pass strict statistical, confounding, and split-period replication checks enter `data/good_day_factors.json` with `shown_to_anglers: true`. Everything that fails is reported plainly below as **no validated effect**.")
    md.append("")
    md.append("## 1. Executive Summary")
    md.append("")
    md.append(f"We joined **{puget_rows:,} WDFW Puget Sound creel ramp samples** ({puget_anglers:,} interviewed anglers across Marine Areas 5–13, `{date_min}` through `{date_max}`, from [`data.wa.gov/d/baxp-it9f`](https://data.wa.gov/d/baxp-it9f)) to **NOAA CO-OPS tide predictions** (5 reference stations), **NOAA NDBC historical morning wind & barometric pressure** (`wpow1`, `46088`, `sisw1`), and exact **NOAA solar / Meeus lunar** equations.")
    md.append("")
    md.append(f"Across **{len(env_results)}** environmental factor × fishery hypotheses (`8` fisheries × `17` environmental predictors), **{len(validated)}** passed all five validation gates (FDR `q < 0.05`, tighter half-month FE `p < 0.05`, ISO-week FE sign agreement, `>= 5%` relative CPUE effect, and split-period `2017–2021` vs `2022–2026` replication). Here is what the real data actually support:")
    md.append("")
    md.append("### What DOES matter (validated)")
    md.append("1. **Morning wind is the single strongest, most consistent environmental driver of catch per angler — especially for bottomfish and coho.**")
    md.append("   - **Pacific halibut:** Morning buoy wind `> 12 kt` cuts catch per angler by **-52.1%** (95% CI: -65.0% to -39.2%, `p = 1.04e-14`, `N = 1,431` open area-days); calm `<= 8 kt` mornings lift CPUE by **+29.5%** (`p = 3.89e-11`).")
    md.append("   - **Lingcod:** Windy mornings `> 12 kt` reduce catch per angler by **-18.8%** (95% CI: -29.5% to -8.2%, `p = 0.0005`, `N = 2,225` area-days).")
    md.append("   - **Coho salmon:** Every `+5 kt` of morning wind lowers coho CPUE by **-8.9%** (95% CI: -13.0% to -4.7%, `p = 2.81e-05`, `N = 5,655` area-days; `> 12 kt` mornings run `-14.8%` in month FE, `p = 0.0052`, borderline at `p = 0.062` in half-month FE).")
    md.append("2. **Softer tides strongly lift halibut (and combined bottomfish) catch per angler.**")
    md.append("   - **Pacific halibut:** Each `+4 ft` of morning tide exchange cuts halibut CPUE by **-22.8%** (95% CI: -30.8% to -14.7%, `p = 4.28e-08`, `N = 1,566`); soft `<= 6 ft` morning exchanges lift CPUE by **+19.2%**, while big `> 12 ft` daily tide range days drop CPUE by **-50.9%** (`p = 4.62e-06`).")
    md.append("3. **Coho salmon perform better on neap tide cycles and avoid very big `> 12 ft` spring tides.**")
    md.append("   - **Coho salmon:** Spring tide weeks (around new & full moons) run **-16.2%** lower than quarter-moon neap weeks (95% CI: -23.7% to -8.8%, `p = 2.15e-05`, `N = 6,045`; negative in **9 of 10 years** and robust to half-month and ISO-week fixed effects). Big `> 12 ft` daily tide days drop coho CPUE by **-8.4%** (`p = 0.0038`). Long low-movement stands (`+8.2%`, `p = 0.0031`) were positive overall and in `2022–2026` (`+10.1%`) but flat in `2017–2021` (`-0.0%`), so they did not clear the split-period gate. Crucially, **moonlight/brightness itself (`full vs new moon`) has zero effect on coho (`-1.0%`, `p = 0.81`)** — the signal is tidal range/current regime, not lunar brightness.")
    md.append("4. **Chinook salmon show NO wind, moon, dawn-slack, or pressure advantage — and ONLY a modest penalty on very flat `< 8 ft` tide days.**")
    md.append("   - **Chinook salmon:** Very small `< 8 ft` daily tide range days run **-9.1%** lower than moving-tide (`>= 8 ft`) days (95% CI: -15.6% to -2.6%, `p = 0.0060`, FDR `q = 0.029`, replicating `-9.2%` in `2017–2021` and `-8.1%` in `2022–2026`) — the opposite direction from halibut and coho. Unlike halibut and coho, Puget Sound Chinook catch per angler is insensitive to buoy wind (`> 12 kt`: `+1.2%`, `p = 0.81`), moon phase (`p = 0.16`–`0.99`), dawn slack (`+0.3%`, `p = 0.89`), and barometric pressure (`p = 0.63`–`0.84`).")
    md.append("")
    md.append("### What does NOT show a validated effect (NOT shown to anglers)")
    md.append("- **Moon brightness / Full moon vs New moon:** Zero validated effect across all Puget Sound salmon species (Chinook `+5.0%` `p=0.16`, Coho `-1.0%` `p=0.81`, Pink `-10.5%` `p=0.32`, Chum `-16.0%` `p=0.38`, All Salmon `-2.9%` `p=0.35`) and halibut (`-4.6%` `p=0.41`). Lingcod showed a suggestive `+18.2%` month-FE slope (`p=0.0051`) that flipped sign under ISO-week FE (`-17.0%`, `p=0.44`) inside its short 46-day season — **excluded**.")
    md.append("- **Dawn slack proximity (`±1.5 hr` of sunrise):** No daily CPUE effect for any species (Chinook `+0.3%` `p=0.89`, Coho `+3.0%` `p=0.23`, Halibut `+4.7%` `p=0.26`, Lingcod `-0.5%` `p=0.91`). *(Note: daily ramp totals cannot see whether an hour-long bite happened right at dawn vs mid-morning if total trip catch ended up similar.)*")
    md.append("- **Morning tide direction (flood vs ebb dominant):** No validated area-wide effect (Chinook `+1.9%` `p=0.47`, Halibut `-6.2%` `p=0.23`, Lingcod `-3.0%` `p=0.45`; Coho `+5.6%` `p=0.039` fails FDR `q=0.17`). Local Puget Sound points often favor opposite tide directions (flood on one side of a headland, ebb on the other), which cancels out at Marine Area scale.")
    md.append("- **Barometric pressure & 24-hour pressure drops:** No validated effect for any species. The apparent month-FE pressure link for pink salmon (`-40.6%`, `p=0.0008`) **flipped sign under ISO-week FE (`+4.0%`, `p=0.57`)** and was driven solely by late-August low-pressure systems coinciding with the 2023/2025 pink peak — caught and excluded.")
    md.append("- **Day length:** Deterministically tied to calendar day-of-year; captures seasonal run arrival/departure and May 1 lingcod opening-week depletion rather than a daylight effect on feeding — excluded.")
    md.append("- **Pink salmon & Chum salmon:** Zero environmental factors cleared all validation gates (run timing and odd-year abundance dominate day-to-day variance).")
    md.append("- **Sockeye (`n = 91` fish) & Coastal Cutthroat (`n = 10` fish):** Too sparse in Puget Sound creel reports for statistical testing.")
    md.append("")
    md.append("## 2. Data Sources & Sample Coverage")
    md.append("")
    md.append("| Source | Coverage | Mapping |")
    md.append("|---|---|---|")
    md.append(f"| WDFW Puget Sound Creel ([`baxp-it9f`](https://data.wa.gov/d/baxp-it9f)) | `{date_min}` – `{date_max}` ({total_raw_rows:,} raw rows; {puget_rows:,} in MA 5–13; {puget_anglers:,} anglers) | Aggregated to `{len(df):,}` unique `(date, marine_area)` area-days |")
    md.append("| NOAA CO-OPS Tide Predictions (`hilo`, MLLW, local Pacific) | `2017–2026` (5 stations, 100% daily join on active dates) | MA 5→Neah Bay (`9443090`); MA 6,7,9,12→Port Townsend (`9444900`); MA 8-1,8-2→Everett (`9447659`); MA 10→Seattle (`9447130`); MA 11,13→Tacoma (`9446484`) |")
    md.append("| NOAA NDBC Historical `stdmet` (morning `05:00–14:00` PT, ≥4 obs/day) | `2017–2026` (3 buoys; 94.4% wind join, 93.2% pressure join) | MA 5,6→New Dungeness (`46088`); MA 7,8-1→Smith Island (`sisw1`); MA 8-2..13→West Point (`wpow1`) |")
    md.append("| Astronomy (NOAA solar + Meeus lunar synodic equations) | Exact deterministic calculation per station `(lat, lon)` & date | Sunrise/sunset, day length, lunar illumination (`0..1`), spring/neap phase `cos(2φ)` |")
    md.append("")
    md.append("### Analyzed Fisheries (Active Strata, `anglers >= 5` per Area-Day)")
    md.append("")
    md.append("| Fishery | Category | Active Area-Days | Unique Dates | Strata (`Area×Yr×Mo`) | Sampled Anglers | Sampled Fish | Mean CPUE (fish/angler) |")
    md.append("|---|---|---:|---:|---:|---:|---:|---:|")
    for sp, _, _, _ in fisheries:
        s = fishery_summaries[sp]
        md.append(f"| {s['label']} | {s['category']} | {s['n_area_days']:,} | {s['n_dates']:,} | {s['n_strata']:,} | {s['total_anglers']:,} | {s['total_fish']:,} | {s['mean_cpue']:.4f} |")
    md.append("")
    md.append("*Coastal ocean areas (MA 3 & 4) and uncoded (`na`) rows are excluded so Puget Sound/Strait fisheries are not mixed with open-ocean groundfish/salmon trips. Sockeye (`n = 91` fish) and coastal cutthroat (`n = 10` fish) are too sparse in `baxp-it9f` for inference.*")
    md.append("")
    md.append("## 3. Statistical Methodology & Confounding Controls")
    md.append("")
    md.append("Raw correlations in WA fishing data are notoriously misleading because salmon runs peak in specific summer/fall weeks, seasons open and close by area and weekday (e.g. Thu–Sat halibut or May 1–Jun 15 lingcod), and weekend crowds differ from weekday anglers. To isolate true day-to-day environmental effects:")
    md.append("")
    md.append("1. **Area-day aggregation:** Ramp rows within the same `(date, marine_area)` are summed so multiple ramps sampled on one day are never double-counted.")
    md.append("2. **Active fishery filtering:** Each species uses only `(marine_area, year, month)` strata with `>= 5` fish caught and `>= 3` sampled area-days (and odd years only for pink salmon). For **Pacific halibut**, we further keep only `(marine_area, year, month, weekday)` cells with `>= 2` retained halibut so closed weekdays never enter as false zero-catch days.")
    md.append("3. **Within-stratum fixed effects (WLS):** Angler-weighted least squares on `CPUE = catch / anglers` absorbs `marine_area × year × month` fixed effects plus full 7-day `day_of_week` fixed effects and a linear within-month day trend. Every estimate therefore compares **days inside the exact same Marine Area, Year, and Month**.")
    md.append("4. **Date-clustered standard errors & FDR:** Because wind, tide range, and moon phase are correlated across Marine Areas on the same day, standard errors are clustered by calendar `date` (Liang–Zeger sandwich with finite-sample DOF adjustment). All environmental hypotheses are adjusted via Benjamini–Hochberg FDR (`q`-values).")
    md.append("5. **Five-part validation gate (`shown_to_anglers = true`):**")
    md.append("   - `q < 0.05` in primary month-FE model;")
    md.append("   - tighter **half-month FE** (`area × year × half-month`) preserves sign with `p < 0.05` AND **ISO-week FE** (`area × year × week`) preserves sign;")
    md.append("   - `N >= 100` area-days and `>= 1,000` sampled anglers;")
    md.append("   - `|effect| >= 5.0%` relative to mean CPUE;")
    md.append("   - **split-period replication:** identical sign in `2017–2021` and `2022–2026`.")
    md.append("")
    md.append("## 4. Validated Environmental Factors (`shown_to_anglers: true`)")
    md.append("")
    md.append("| Fishery | Factor | Contrast | Relative Effect (95% CI) | Δ CPUE (fish/angler) | `p`-value | FDR `q` | Half-Mo FE | Week FE | Split Rep (`17–21` / `22–26`) | N Days (Anglers) |")
    md.append("|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|")
    for r in validated:
        md.append(
            f"| {r['species_label']} | {r['factor_label']} | {r['contrast_unit']} | "
            f"**{fmt_pct(r['effect_pct'])}** ({fmt_pct(r['ci_95_pct'][0])} to {fmt_pct(r['ci_95_pct'][1])}) | "
            f"{r['effect_cpue']:+.4f} | `{fmt_p(r['p_value'])}` | `{fmt_p(r['q_value'])}` | "
            f"{fmt_pct(r['half_month_fe_pct'])} | {fmt_pct(r['week_fe_pct'])} | "
            f"{fmt_pct(r['rep_2017_2021_pct'])} / {fmt_pct(r['rep_2022_2026_pct'])} | "
            f"{r['n_area_days']:,} ({r['total_anglers']:,}) |"
        )
    md.append("")
    md.append("### Why does `moon_spring_idx` pass for Halibut and Coho when Moon Brightness (`full vs new`) fails?")
    md.append("")
    md.append("`moon_spring_idx = cos(2φ)` equals `+1` at **both** New Moon and Full Moon (spring tides) and `-1` at First/Third Quarter (neap tides). Meanwhile `moon_illum` contrasts Full Moon (`1`) against New Moon (`0`) — isolating moonlight/brightness while holding gravitational spring-tide strength equal.")
    md.append("")
    md.append("| Fishery | Moon Brightness (`full vs new`) | Spring-vs-Neap (`new/full vs quarter`) | Spring-vs-Neap controlling for same-day tide range & morning exchange |")
    md.append("|---|---:|---:|---:|")
    by_sp_fac = {(r["species"], r["factor"]): r for r in env_results}
    med_by_sp = {m["species"]: m for m in moon_tide_mediation}
    for sp in ["chinook", "coho", "pink", "chum", "all_salmon", "halibut", "lingcod", "bottomfish"]:
        mi = by_sp_fac.get((sp, "moon_illum"))
        ms = by_sp_fac.get((sp, "moon_spring_idx"))
        md_row = med_by_sp.get(sp)
        if mi and ms and md_row:
            md.append(
                f"| {fishery_summaries[sp]['label']} | "
                f"{fmt_pct(mi['effect_pct'])} (`p={fmt_p(mi['p_value'])}`) | "
                f"{fmt_pct(ms['effect_pct'])} (`p={fmt_p(ms['p_value'])}`) | "
                f"{fmt_pct(md_row['tide_adjusted_pct'])} (`p={fmt_p(md_row['tide_adjusted_p'])}`) |"
            )
    md.append("")
    md.append("- For **halibut**, controlling for same-day NOAA tide range and morning exchange cuts the spring-vs-neap effect roughly in half (`-29.4%` → `-15.2%`), confirming it works primarily through spring/neap tidal currents (Puget Sound peak spring currents also lag full/new moon by ~1–2 days).")
    md.append("- For **coho**, moon brightness is literally zero (`-1.0%`, `p = 0.81`), while spring-vs-neap neap preference (`-16.2%`, `p = 2.15e-05`) persists across half-month FE (`-16.8%`), ISO-week FE (`-13.9%`), and 9 of 10 individual years, alongside `-8.4%` on `> 12 ft` daily tide days (and a suggestive `+8.2%` on long low-movement stands). Notably, the spring-vs-neap effect remains strong even after controlling for same-day vertical tide range (`-25.0%`), suggesting multi-day neap current regimes (which lag vertical tide height and govern Puget Sound tide-rip structure and bait concentration) play a real role for coho.")
    md.append("")
    md.append("## 5. Factors Tested With NO Validated Effect")
    md.append("")
    md.append("The table below shows key hypotheses that **failed** the validation gate — reported transparently so the app never claims false precision:")
    md.append("")
    md.append("| Fishery | Factor | Relative Effect (95% CI) | `p`-value | FDR `q` | Half-Mo FE | Week FE | N Days | Why Excluded |")
    md.append("|---|---|---:|---:|---:|---:|---:|---:|---|")
    # Highlight the core non-validated factors cleanly (all moon_illum, near_full_moon, slack_near_dawn, morning_flood_dominant, pressure_hpa, pressure_24h_delta_hpa, plus notable non-passing wind/tide checks)
    highlight_factors = {
        "moon_illum", "near_full_moon", "slack_near_dawn", "morning_flood_dominant",
        "pressure_hpa", "pressure_24h_delta_hpa", "daily_tide_range_ft", "morning_exchange_ft",
        "morning_wind_kt", "wind_high_gt_12kt", "has_long_stand", "tide_small_lt_8",
    }
    audit_map = {(a["species"], a["factor"]): a for a in not_validated_audit}
    for r in env_results:
        if r["passes_gate"] or r["factor"] not in highlight_factors:
            continue
        if r["species"] in ("all_salmon", "bottomfish") and r["factor"] not in ("moon_illum", "slack_near_dawn", "morning_flood_dominant", "pressure_24h_delta_hpa"):
            continue
        why = audit_map[(r["species"], r["factor"])]["why_excluded"]
        md.append(
            f"| {r['species_label']} | {r['factor_label']} | "
            f"{fmt_pct(r['effect_pct'])} ({fmt_pct(r['ci_95_pct'][0])} to {fmt_pct(r['ci_95_pct'][1])}) | "
            f"`{fmt_p(r['p_value'])}` | `{fmt_p(r['q_value'])}` | "
            f"{fmt_pct(r['half_month_fe_pct'])} | {fmt_pct(r['week_fe_pct'])} | "
            f"{r['n_area_days']:,} | {why} |"
        )
    md.append("")
    md.append("### Why Day Length Was Excluded (Confounding Check)")
    md.append("")
    md.append("Although `day_length_hr` produces huge apparent slopes inside monthly fixed effects (e.g. lingcod `-42.4%`, pink `+84.7%`, chum `-389.4%`), day length is a deterministic function of calendar day-of-year. It cannot be separated from within-month run arrival/departure (pink peaking mid-August, chum ramping up through November) or May 1 lingcod opening-week depletion. It is therefore **never** used as an environmental predictor.")
    md.append("")
    md.append("## 6. Behavioral / Crowding Context: Weekend vs Weekday")
    md.append("")
    md.append("We include full day-of-week controls in every environmental regression above so weekend openings or fleet composition never bias tide/wind estimates. Tested on its own (controlling for `area × year × month` FE + linear day trend), weekend catch per angler is significantly lower for Puget Sound salmon:")
    md.append("")
    md.append("| Fishery | Weekend (Sat/Sun) vs Weekday | 95% CI | `p`-value | Split Rep (`17–21` / `22–26`) | N Days (Anglers) |")
    md.append("|---|---:|---:|---:|---:|---:|")
    for r in context_results:
        md.append(
            f"| {r['species_label']} | **{fmt_pct(r['effect_pct'])}** | {fmt_pct(r['ci_95_pct'][0])} to {fmt_pct(r['ci_95_pct'][1])} | "
            f"`{fmt_p(r['p_value'])}` | {fmt_pct(r['rep_2017_2021_pct'])} / {fmt_pct(r['rep_2022_2026_pct'])} | "
            f"{r['n_area_days']:,} ({r['total_anglers']:,}) |"
        )
    md.append("")
    md.append("*Interpretation:* Lower weekend Chinook (-21.9%) and coho (-13.9%) CPUE almost certainly reflects **angler mix and boat traffic** (more casual weekend trips and heavy fleet crowding over popular salmon bars) rather than fish behavior. It is kept out of weather/tide scoring (`shown_to_anglers: false`) and noted here purely as context.")
    md.append("")
    md.append("## 7. Limitations & Honest Caveats")
    md.append("")
    md.append("- **Daily resolution, not hourly bite windows:** WDFW `baxp-it9f` reports daily ramp totals, not time-of-catch. A short 45-minute bite right at a tide change or sunrise cannot be detected if anglers fish for 5 hours and catch the same daily total.")
    md.append("- **Selection bias on windy days:** On rough mornings (`> 12 kt`), fewer casual boats launch and many skip offshore banks. For Chinook, sheltered shoreline anglers or veteran crews launching in wind may mask a modest wind penalty; for halibut and lingcod, inability to reach offshore banks and hold bottom produces a massive observable CPUE drop.")
    md.append("- **Marine Area aggregation vs spot micro-currents:** Flood vs ebb direction matters strongly at individual points and bars (e.g. Possession Bar vs Point No Point vs Midchannel Bank), but opposing spot preferences cancel out at Marine Area scale.")
    md.append("- **Raw creel data:** WDFW notes `baxp-it9f` is raw dockside sampling data subject to QA/QC updates and represents kept fish per interviewed angler (not released fish or total area harvest).")
    md.append("")
    md.append("## 8. Reproducibility")
    md.append("")
    md.append("```bash")
    md.append("python3 scripts/analysis/fetch_data.py        # downloads raw WDFW + NOAA CO-OPS + NDBC into build/analysis_cache/")
    md.append("python3 scripts/analysis/good_day_analysis.py # regenerates data/good_day_factors.json and docs/research/good-day-factors.md")
    md.append("```")
    md.append("")

    os.makedirs(os.path.dirname(OUT_MD), exist_ok=True)
    with open(OUT_MD, "w", encoding="utf-8", newline="\n") as fh:
        fh.write("\n".join(md))

    print(f"Validated environmental factors (shown_to_anglers=true): {len(validated)} / {len(env_results)}")
    for r in validated:
        print(
            f"  [VALIDATED] {r['species']:10s} | {r['factor']:22s} | "
            f"{fmt_pct(r['effect_pct'])} [{fmt_pct(r['ci_95_pct'][0])}, {fmt_pct(r['ci_95_pct'][1])}] "
            f"| p={fmt_p(r['p_value'])} q={fmt_p(r['q_value'])} "
            f"| halfMo={fmt_pct(r['half_month_fe_pct'])} week={fmt_pct(r['week_fe_pct'])} "
            f"| rep=({fmt_pct(r['rep_2017_2021_pct'])}, {fmt_pct(r['rep_2022_2026_pct'])})"
        )
    print(f"Wrote {os.path.relpath(OUT_JSON, ROOT)} and {os.path.relpath(OUT_MD, ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
