#!/usr/bin/env python3
"""Build indexable discovery pages, 1200x630 OG PNG cards, robots.txt, and sitemap.xml.

Reads only local public datasets already checked into the SalishTides repository:
  1. Holes (28): site/data/hotspots.json -> site/spots/<spot_id>/index.html
  2. Marine Areas (16): site/data/marine_areas.geojson + data/marine_areas.csv + data/rules/*.json
     -> site/areas/ma-<area>/index.html
  3. Launches, piers & beaches by locality (24 towns covering all 530 sites):
     site/data/places.geojson + site/data/launch_details.json + site/data/wa_places_index.json
     -> site/access/<slug>/index.html
  4. Rivers (36): site/data/waters.json (type == "river") + data/river_gauges.csv
     -> site/rivers/<id>/index.html
  5. Lakes (43): data/lake_recon/*.json (+ matching site/data/waters.json entries)
     -> site/lakes/<id>/index.html
  6. Derbies (45): site/data/derbies/derbies.json -> site/events/<id>/index.html (Event JSON-LD)
  7. Field Book topics (optional): site/data/book_topics.json -> site/topics/<id>/index.html (Article JSON-LD)

Generates 1200x630 PNG share cards under site/og/:
  - default.png, chart.png, book.png, dock.png
  - spot-<spot_id>.png (all 28 holes)
  - area-<area>.png (all 16 marine areas)

Uses Pillow (with Salish Tides Fraunces/Inter woff2 fonts) when installed, and
falls back deterministically to a pure-Python zlib/struct PNG encoder with a
built-in 5x7 bitmap font so builds succeed with zero external dependencies.

Incremental & deterministic:
  - Content-hash manifest stored at site/og/.discovery-manifest.json
  - Unchanged outputs are skipped on re-run; pass --force to rebuild everything.
  - All local links/assets use relative ../../ paths (never absolute /... paths).
  - Canonical, og:url, og:image, and JSON-LD URLs use --base-url / SALISH_BASE_URL.
"""
from __future__ import annotations

import argparse
import csv
import glob
import hashlib
import html
import json
import math
import os
import re
import struct
import sys
import urllib.parse
import zlib
from pathlib import Path
from typing import Any

# Optional Pillow backend; pure-Python PNG fallback always available.
try:
    from PIL import Image, ImageDraw, ImageFont  # type: ignore

    HAS_PIL = True
except ImportError:  # pragma: no cover - fallback tested separately
    HAS_PIL = False

ROOT = Path(__file__).resolve().parent.parent
SITE_DIR = ROOT / "site"
DATA_DIR = ROOT / "data"
SITE_DATA_DIR = SITE_DIR / "data"
FONTS_DIR = SITE_DIR / "fonts"
OG_DIR = SITE_DIR / "og"
MANIFEST_PATH = OG_DIR / ".discovery-manifest.json"

DEFAULT_BASE_URL = "https://joerussell22.github.io/SalishTides"
WDFW_RULES_URL = "https://wdfw.wa.gov/fishing/regulations"
WDFW_EMERGENCY_URL = "https://wdfw.wa.gov/fishing/regulations/emergency-rules"
DOH_SHELLFISH_URL = "https://doh.wa.gov/shellfishsafety"

RENDERER_VERSION = "glm-discovery-v2"
OG_WIDTH = 1200
OG_HEIGHT = 630

# Brand palette (Paper / Cover / Brass / Tide teal)
HEX_COVER = "#12362F"
HEX_COVER_DARK = "#0A1A17"
HEX_PAPER = "#F8F3E6"
HEX_PAPER_ALT = "#EFE6D0"
HEX_RULE = "#D6CBB3"
HEX_INK = "#1B2B27"
HEX_MUTED = "#4D5F59"
HEX_BRASS = "#C9A441"
HEX_BRASS_INK = "#8A6A12"
HEX_TIDE = "#1F7F78"
HEX_EBB = "#5C7FA3"

CSP_HEADER = (
    "default-src 'self'; "
    "script-src 'self' https://static.cloudflareinsights.com; "
    "style-src 'self' 'unsafe-inline'; "
    "img-src 'self' data: blob: https://tiles.openfreemap.org "
    "https://basemap.nationalmap.gov https://gis.charttools.noaa.gov "
    "https://commons.wikimedia.org https://upload.wikimedia.org https://thumb.wikimedia.org; "
    "connect-src 'self' https://api.weather.gov https://tiles.openfreemap.org "
    "https://basemap.nationalmap.gov https://gis.charttools.noaa.gov "
    "https://cloudflareinsights.com; "
    "font-src 'self'; worker-src 'self' blob:; child-src 'self' blob:; "
    "manifest-src 'self'; frame-src 'none'; object-src 'none'; "
    "base-uri 'self'; form-action 'none'; upgrade-insecure-requests"
)

MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
SPECIES_LABELS = {
    "chinook": "Chinook",
    "coho": "Coho",
    "pink": "Pink",
    "chum": "Chum",
    "sockeye": "Sockeye",
    "steelhead": "Steelhead",
    "halibut": "Halibut",
    "lingcod": "Lingcod",
    "bottomfish": "Bottomfish",
    "rockfish": "Rockfish",
    "crab": "Dungeness crab",
    "shrimp": "Spot shrimp",
    "squid": "Squid",
    "cutthroat": "Cutthroat",
    "kokanee": "Kokanee",
    "trout": "Trout",
    "walleye": "Walleye",
    "bass": "Bass",
}

GUARD_UNCITED = re.compile(
    r"\btide[- ]turn windows?\b|\bturn windows?\b|\bTide turn now\b|\bTide turning\b"
    r"|(?:hour|1 h) either side of (?:each|the|every) (?:turn|high|low)",
    re.I,
)
GUARD_RETIRED_HEX = re.compile(r"#B45309\b|rgba\(\s*180\s*,\s*83\s*,\s*9\s*,", re.I)
GUARD_ABS_PATH = re.compile(r"""(?:src|href|fetch\()\s*=?\s*["'(]\s*/(?!/)""")
ISO_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}")


# ---------------------------------------------------------------------------
# Pure-Python 5x7 bitmap font for zero-dependency PNG fallback
# ---------------------------------------------------------------------------
BITMAP_5X7: dict[str, list[str]] = {
    " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
    "-": ["00000", "00000", "00000", "11111", "00000", "00000", "00000"],
    ".": ["00000", "00000", "00000", "00000", "00000", "01100", "01100"],
    ",": ["00000", "00000", "00000", "00000", "00110", "00100", "01000"],
    ":": ["00000", "01100", "01100", "00000", "01100", "01100", "00000"],
    "/": ["00001", "00010", "00100", "00100", "01000", "10000", "00000"],
    "&": ["01100", "10010", "10100", "01000", "10101", "10010", "01101"],
    "(": ["00010", "00100", "01000", "01000", "01000", "00100", "00010"],
    ")": ["01000", "00100", "00010", "00010", "00010", "00100", "01000"],
    "'": ["00100", "00100", "00000", "00000", "00000", "00000", "00000"],
    "0": ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
    "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
    "2": ["01110", "10001", "00001", "00110", "01000", "10000", "11111"],
    "3": ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
    "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
    "5": ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
    "6": ["00110", "01000", "10000", "11110", "10001", "10001", "01110"],
    "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
    "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
    "9": ["01110", "10001", "10001", "01111", "00001", "00010", "01100"],
    "A": ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
    "B": ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
    "C": ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
    "D": ["11100", "10010", "10001", "10001", "10001", "10010", "11100"],
    "E": ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
    "F": ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
    "G": ["01110", "10001", "10000", "10111", "10001", "10001", "01110"],
    "H": ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
    "I": ["01110", "00100", "00100", "00100", "00100", "00100", "01110"],
    "J": ["00111", "00010", "00010", "00010", "10010", "10010", "01100"],
    "K": ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
    "L": ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
    "M": ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
    "N": ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
    "O": ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
    "P": ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
    "Q": ["01110", "10001", "10001", "10001", "10101", "10010", "01101"],
    "R": ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
    "S": ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
    "T": ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
    "U": ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
    "V": ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
    "W": ["10001", "10001", "10001", "10101", "10101", "11011", "10001"],
    "X": ["10001", "10001", "01010", "00100", "01010", "10001", "10001"],
    "Y": ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
    "Z": ["11111", "00001", "00010", "00100", "01000", "10000", "11111"],
}


def hex_rgb(h: str) -> tuple[int, int, int]:
    h = h.lstrip("#")
    return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)


def render_png_pure(spec: dict[str, Any]) -> bytes:
    """Deterministic pure-Python 1200x630 indexed-RGB PNG renderer (zero deps)."""
    w, h = OG_WIDTH, OG_HEIGHT
    palette = [
        hex_rgb(HEX_COVER),       # 0 cover green
        hex_rgb(HEX_PAPER),       # 1 cream paper
        hex_rgb(HEX_BRASS),       # 2 brass
        hex_rgb(HEX_INK),         # 3 ink
        hex_rgb(HEX_MUTED),       # 4 muted ink
        hex_rgb(HEX_RULE),        # 5 hairline rule
        hex_rgb(HEX_TIDE),        # 6 tide teal
        hex_rgb(HEX_PAPER_ALT),   # 7 paper alt
    ]
    buf = bytearray(w * h)  # filled with 0 (cover green)

    def fill_rect(x0: int, y0: int, x1: int, y1: int, c: int) -> None:
        x0 = max(0, x0)
        y0 = max(0, y0)
        x1 = min(w, x1)
        y1 = min(h, y1)
        if x1 <= x0 or y1 <= y0:
            return
        row = bytes([c]) * (x1 - x0)
        for y in range(y0, y1):
            base = y * w + x0
            buf[base : base + (x1 - x0)] = row

    def fill_circle(cx: int, cy: int, r: int, c: int) -> None:
        r2 = r * r
        for y in range(max(0, cy - r), min(h, cy + r + 1)):
            dy = y - cy
            dx = int(math.sqrt(max(0, r2 - dy * dy)))
            x0, x1 = max(0, cx - dx), min(w, cx + dx + 1)
            buf[y * w + x0 : y * w + x1] = bytes([c]) * (x1 - x0)

    def stroke_wave(x0: int, x1: int, cy: int, amp: float, freq: float, thick: int, c: int) -> None:
        for x in range(max(0, x0), min(w, x1)):
            wy = int(round(cy + math.sin((x - x0) * freq) * amp))
            fill_rect(x, wy - thick, x + 1, wy + thick + 1, c)

    def draw_text(text: str, x: int, y: int, scale: int, c: int, max_chars: int = 44) -> None:
        up = (
            text.upper()
            .replace("\u2013", "-")
            .replace("\u2014", "-")
            .replace("\u2019", "'")
            .replace("\u00b7", ".")
        )[:max_chars]
        cx = x
        for ch in up:
            glyph = BITMAP_5X7.get(ch, BITMAP_5X7[" "])
            for ry, bits in enumerate(glyph):
                for rx, bit in enumerate(bits):
                    if bit == "1":
                        fill_rect(cx + rx * scale, y + ry * scale, cx + (rx + 1) * scale, y + (ry + 1) * scale, c)
            cx += 6 * scale

    # Cream card body inside cover-green border
    fill_rect(28, 108, w - 28, h - 28, 1)
    fill_rect(28, 108, w - 28, 112, 2)  # brass top rule
    fill_rect(44, 124, w - 44, h - 44, 5)
    fill_rect(46, 126, w - 46, h - 46, 1)
    fill_rect(46, h - 98, w - 46, h - 96, 5)

    # Geometric roundel in header
    fill_circle(76, 56, 26, 2)
    fill_circle(76, 56, 23, 0)
    stroke_wave(57, 95, 52, 2.5, 0.22, 1, 2)
    stroke_wave(57, 95, 62, 2.5, 0.22, 1, 2)
    fill_circle(76, 44, 4, 2)
    draw_text("SALISH TIDES", 118, 42, 4, 1, 24)
    draw_text(spec.get("eyebrow", "FIELD GUIDE"), w - 390, 46, 3, 2, 20)

    # Subtle engraved tide lines in bottom-right corner
    for i in range(4):
        stroke_wave(740, w - 76, 340 + i * 28, 10.0 - i, 0.025, 1, 6 if i == 0 else 5)

    # Main title wrapped across 2 lines
    title = spec.get("title", "Salish Tides")
    words = title.split()
    lines: list[str] = []
    cur = ""
    for wd in words:
        cand = (cur + " " + wd).strip()
        if len(cand) <= 22 or not cur:
            cur = cand
        else:
            lines.append(cur)
            cur = wd
    if cur:
        lines.append(cur)
    ty = 175
    for ln in lines[:2]:
        draw_text(ln, 82, ty, 7, 3, 24)
        ty += 66

    sub = spec.get("subtitle", "")
    if sub:
        draw_text(sub, 82, ty + 16, 4, 4, 34)

    # Chips row
    cx = 82
    for chip in spec.get("chips", [])[:4]:
        tw = min(len(chip), 18) * 18 + 28
        if cx + tw > w - 82:
            break
        fill_rect(cx, 434, cx + tw, 478, 7)
        fill_rect(cx, 434, cx + tw, 437, 2)
        draw_text(chip, cx + 14, 446, 3, 0, 18)
        cx += tw + 16

    draw_text("PLANNING ONLY - NOT FOR NAVIGATION", 82, h - 78, 2, 4, 40)
    draw_text("NOAA . WDFW . USGS", w - 300, h - 78, 2, 6, 22)

    def chunk(ctype: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + ctype + data + struct.pack(">I", zlib.crc32(ctype + data) & 0xFFFFFFFF)

    ihdr = struct.pack(">IIBBBBB", w, h, 8, 3, 0, 0, 0)  # 8-bit indexed color
    plte = b"".join(bytes(rgb) for rgb in palette)
    # Build scanlines with filter byte 0 per row
    raw = bytearray()
    for y in range(h):
        raw.append(0)
        raw.extend(buf[y * w : (y + 1) * w])
    idat = zlib.compress(bytes(raw), level=9)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"PLTE", plte) + chunk(b"IDAT", idat) + chunk(b"IEND", b"")


def _load_font(path: Path, size: int) -> Any:
    if path.exists():
        try:
            return ImageFont.truetype(str(path), size)
        except OSError:
            pass
    return ImageFont.load_default()


def _wrap_pil(draw: Any, text: str, font: Any, max_w: int, max_lines: int = 2) -> list[str]:
    words = text.split()
    if not words:
        return []
    lines: list[str] = []
    cur = ""
    i = 0
    while i < len(words):
        wd = words[i]
        cand = (cur + " " + wd).strip()
        bbox = draw.textbbox((0, 0), cand, font=font)
        if bbox[2] - bbox[0] <= max_w or not cur:
            cur = cand
            i += 1
        elif len(lines) + 1 < max_lines:
            lines.append(cur)
            cur = wd
            i += 1
        else:
            # Last allowed line: append remaining words, then ellipsize only if wider than max_w
            cur = (cur + " " + " ".join(words[i:])).strip()
            break
    if cur:
        lines.append(cur)
    if len(lines) == max_lines:
        last = lines[-1]
        if draw.textbbox((0, 0), last, font=font)[2] > max_w:
            while draw.textbbox((0, 0), last + "\u2026", font=font)[2] > max_w and len(last) > 4:
                if " " in last:
                    last = last.rsplit(" ", 1)[0].rstrip(",;:- ")
                else:
                    last = last[:-1]
            lines[-1] = last.rstrip() + "\u2026"
    return lines


def render_png_pil(spec: dict[str, Any]) -> bytes:
    """High-craft 1200x630 PNG OG card rendered with Pillow + Salish Tides brand fonts."""
    import io

    img = Image.new("RGB", (OG_WIDTH, OG_HEIGHT), HEX_COVER)
    draw = ImageDraw.Draw(img)

    f_fraunces_path = FONTS_DIR / "fraunces-700.woff2"
    f_inter_path = FONTS_DIR / "inter-var.woff2"

    f_brand = _load_font(f_fraunces_path, 34)
    f_eyebrow = _load_font(f_inter_path, 22)
    # Title area: slightly smaller font for longer names so full spot names fit cleanly on 2 lines
    title_text = spec.get("title", "Salish Tides")
    t_size = 64 if len(title_text) <= 22 else (54 if len(title_text) <= 34 else 46)
    f_title = _load_font(f_fraunces_path, t_size)
    f_sub = _load_font(f_inter_path, 28)
    f_chip = _load_font(f_inter_path, 22)
    f_foot = _load_font(f_inter_path, 20)

    # Cream paper inner sheet with subtle double hairline border
    draw.rounded_rectangle([28, 108, OG_WIDTH - 28, OG_HEIGHT - 28], radius=14, fill=HEX_PAPER)
    draw.rectangle([28, 108, OG_WIDTH - 28, 114], fill=HEX_BRASS)
    draw.rounded_rectangle(
        [46, 128, OG_WIDTH - 46, OG_HEIGHT - 46],
        radius=10,
        outline=HEX_RULE,
        width=2,
    )

    # Header: Salish Tides roundel (cover green, brass ring, two brass tide waves, brass dot)
    cx, cy, r = 74, 56, 26
    draw.ellipse([cx - r, cy - r, cx + r, cy + r], fill=HEX_COVER_DARK, outline=HEX_BRASS, width=3)
    draw.ellipse([cx - 4, cy - 15, cx + 4, cy - 7], fill=HEX_BRASS)
    for wy in (cy - 1, cy + 9):
        pts = [(cx - 17 + i, wy + math.sin(i * 0.37) * 3.0) for i in range(35)]
        draw.line(pts, fill=HEX_BRASS, width=3)

    draw.text((114, 34), "Salish Tides", fill=HEX_PAPER, font=f_brand)
    eyebrow = spec.get("eyebrow", "FIELD GUIDE").upper()
    eb_w = draw.textbbox((0, 0), eyebrow, font=f_eyebrow)[2]
    draw.text((OG_WIDTH - 48 - eb_w, 44), eyebrow, fill=HEX_BRASS, font=f_eyebrow)

    # Decorative bathymetric contour motif (right side, subtle engraved lines)
    for i in range(5):
        base_y = 250 + i * 38
        amp = 16.0 - i * 1.6
        pts = [
            (780 + x, base_y + math.sin(x * 0.019 + i * 0.45) * amp)
            for x in range(0, 355, 6)
        ]
        color = HEX_TIDE if i == 0 else HEX_RULE
        draw.line(pts, fill=color, width=3 if i == 0 else 2)
    # Brass hole marker ring on the motif
    draw.ellipse([962, 232, 990, 260], fill=HEX_PAPER, outline=HEX_BRASS, width=5)

    # Kicker line
    kicker = spec.get("kicker", "")
    y = 158
    if kicker:
        draw.text((80, y), kicker.upper(), fill=HEX_BRASS_INK, font=f_eyebrow)
        y += 38

    # Fraunces display title
    title_lines = _wrap_pil(draw, title_text, f_title, 760, max_lines=2)
    line_step = t_size + 10
    for ln in title_lines:
        draw.text((80, y), ln, fill=HEX_INK, font=f_title)
        y += line_step

    # Subtitle
    subtitle = spec.get("subtitle", "")
    if subtitle:
        y += 12
        sub_lines = _wrap_pil(draw, subtitle, f_sub, 680, max_lines=2)
        for ln in sub_lines:
            draw.text((80, y), ln, fill=HEX_MUTED, font=f_sub)
            y += 36

    # Fact chips
    chip_x = 80
    chip_y = 446
    for chip in spec.get("chips", [])[:4]:
        chip_txt = str(chip)[:28]
        tb = draw.textbbox((0, 0), chip_txt, font=f_chip)
        cw = tb[2] - tb[0] + 34
        if chip_x + cw > OG_WIDTH - 80:
            break
        draw.rounded_rectangle([chip_x, chip_y, chip_x + cw, chip_y + 44], radius=22, fill=HEX_PAPER_ALT, outline=HEX_BRASS, width=2)
        draw.text((chip_x + 17, chip_y + 9), chip_txt, fill=HEX_INK, font=f_chip)
        chip_x += cw + 14

    # Footer bar inside sheet
    draw.line([(76, OG_HEIGHT - 102), (OG_WIDTH - 76, OG_HEIGHT - 102)], fill=HEX_RULE, width=2)
    draw.text((80, OG_HEIGHT - 84), "Planning only \u2014 not for navigation", fill=HEX_MUTED, font=f_foot)
    src_txt = spec.get("source_label", "NOAA \u00b7 WDFW \u00b7 USGS \u00b7 WA DOH")
    sw = draw.textbbox((0, 0), src_txt, font=f_foot)[2]
    draw.text((OG_WIDTH - 80 - sw, OG_HEIGHT - 84), src_txt, fill=HEX_TIDE, font=f_foot)

    # Adaptive 64-color palette quantization keeps 1200x630 PNGs super crisp & compact (~20-40 KB)
    q = img.quantize(colors=64, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    out = io.BytesIO()
    q.save(out, format="PNG", optimize=True)
    return out.getvalue()


def render_og_png(spec: dict[str, Any]) -> bytes:
    if HAS_PIL:
        return render_png_pil(spec)
    return render_png_pure(spec)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
def slugify(text: str) -> str:
    s = text.lower().strip()
    s = re.sub(r"[^a-z0-9]+", "-", s)
    return s.strip("-") or "item"


def esc(val: Any) -> str:
    return html.escape("" if val is None else str(val), quote=True)


def json_ld_tag(obj: dict[str, Any]) -> str:
    payload = json.dumps(obj, ensure_ascii=False, sort_keys=True, separators=(",", ":")).replace("</", "<\\/")
    return f'<script type="application/ld+json">{payload}</script>'


def load_json(path: Path, default: Any = None) -> Any:
    if not path.exists():
        return default
    with path.open(encoding="utf-8") as fh:
        return json.load(fh)


def load_retired_urls() -> dict[str, str | None]:
    raw = load_json(DATA_DIR / "retired_urls.json", {}) or {}
    mapping: dict[str, str | None] = {}
    for item in raw.get("retired", []):
        if isinstance(item, dict) and item.get("url"):
            mapping[item["url"].strip()] = item.get("replacement")
    for item in raw.get("dead_unreplaced", []):
        if isinstance(item, dict) and item.get("url"):
            mapping[item["url"].strip()] = None
    return mapping


def safe_url(url: str | None, retired: dict[str, str | None]) -> str | None:
    if not url or not isinstance(url, str):
        return None
    # Some source notes include an agency or second URL.
    u = url.strip().split()[0] if url.strip() else ""
    if not (u.startswith("https://") or u.startswith("http://")):
        return None
    if u in retired:
        rep = retired[u]
        if rep and (rep.startswith("https://") or rep.startswith("http://")):
            return rep
        return None
    return u


def ext_link(url: str | None, label: str, retired: dict[str, str | None], cls: str = "") -> str:
    su = safe_url(url, retired)
    if not su:
        return f"<span>{esc(label)}</span>"
    c = f' class="{esc(cls)}"' if cls else ""
    return f'<a{c} href="{esc(su)}" target="_blank" rel="noopener noreferrer">{esc(label)} \u2197</a>'


def sanitize_text(text: str) -> str:
    """Ensure generated prose never trips check_repo guards."""
    return text.replace("#B45309", "var(--st-amber-ink)")


def dist_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = math.radians(lat2 - lat1), math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2.0 * r * math.asin(math.sqrt(a))


def parse_iso_date(val: Any) -> str | None:
    if not val or not isinstance(val, str):
        return None
    m = ISO_DATE_RE.match(val.strip())
    return m.group(0) if m else None


def parse_derby_iso_dates(dates_text: str | None, status: str) -> tuple[str | None, str | None]:
    """Parse unambiguous single/range dates ONLY for confirmed events."""
    if not dates_text or "confirmed" not in status.lower():
        return None, None
    months = {
        "january": 1, "jan": 1, "february": 2, "feb": 2, "march": 3, "mar": 3,
        "april": 4, "apr": 4, "may": 5, "june": 6, "jun": 6, "july": 7, "jul": 7,
        "august": 8, "aug": 8, "september": 9, "sep": 9, "sept": 9,
        "october": 10, "oct": 10, "november": 11, "nov": 11, "december": 12, "dec": 12,
    }
    txt = dates_text.strip()
    # Cross-month range: "July 30 - August 1, 2027"
    m = re.search(r"([A-Za-z]+)\s+(\d{1,2})\s*[-\u2013]\s*([A-Za-z]+)\s+(\d{1,2}),?\s+(20\d{2})", txt)
    if m and m.group(1).lower() in months and m.group(3).lower() in months:
        y = int(m.group(5))
        return f"{y:04d}-{months[m.group(1).lower()]:02d}-{int(m.group(2)):02d}", f"{y:04d}-{months[m.group(3).lower()]:02d}-{int(m.group(4)):02d}"
    # Same-month range: "July 24-25, 2027"
    m = re.search(r"([A-Za-z]+)\s+(\d{1,2})\s*[-\u2013]\s*(\d{1,2}),?\s+(20\d{2})", txt)
    if m and m.group(1).lower() in months:
        y, mo = int(m.group(4)), months[m.group(1).lower()]
        return f"{y:04d}-{mo:02d}-{int(m.group(2)):02d}", f"{y:04d}-{mo:02d}-{int(m.group(3)):02d}"
    # Single date: "January 16, 2027"
    m = re.search(r"([A-Za-z]+)\s+(\d{1,2}),?\s+(20\d{2})", txt)
    if m and m.group(1).lower() in months:
        y, mo = int(m.group(3)), months[m.group(1).lower()]
        d = f"{y:04d}-{mo:02d}-{int(m.group(2)):02d}"
        return d, None
    return None, None


def fmt_months(months: list[int]) -> str:
    ms = sorted(set(int(m) for m in months if 1 <= int(m) <= 12))
    return ", ".join(MONTH_NAMES[m - 1] for m in ms)


def species_label(sp: str) -> str:
    key = sp.strip().lower()
    return SPECIES_LABELS.get(key, sp.replace("-", " ").title())


def parse_ma_list(raw: Any) -> list[str]:
    if not raw:
        return []
    found = re.findall(r"\b(2-[12]|8-[12](?!\d)|1[0-3]|[1-9])\b", str(raw))
    seen: list[str] = []
    for item in found:
        if item == "8":
            for part in ("8-1", "8-2"):
                if part not in seen:
                    seen.append(part)
            continue
        if item not in seen:
            seen.append(item)
    return seen


# ---------------------------------------------------------------------------
# Incremental writer with check_repo invariant assertions
# ---------------------------------------------------------------------------
class IncrementalWriter:
    def __init__(self, force: bool = False) -> None:
        self.force = force
        self.old_manifest: dict[str, str] = {}
        self.new_manifest: dict[str, str] = {}
        if MANIFEST_PATH.exists():
            data = load_json(MANIFEST_PATH, {}) or {}
            if isinstance(data, dict):
                self.old_manifest = data.get("files", {}) if "files" in data else {}
        self.written = 0
        self.skipped = 0

    def _assert_hygiene(self, rel_path: str, text: str) -> None:
        if rel_path.endswith(".html"):
            if m := GUARD_ABS_PATH.search(text):
                raise ValueError(f"{rel_path}: absolute path detected: {m.group(0)!r}")
            if m := GUARD_UNCITED.search(text):
                raise ValueError(f"{rel_path}: uncited claim detected: {m.group(0)!r}")
            if m := GUARD_RETIRED_HEX.search(text):
                raise ValueError(f"{rel_path}: retired hex literal detected: {m.group(0)!r}")

    def write_text(self, path: Path, content: str, digest_input: str | None = None) -> None:
        rel = path.relative_to(ROOT).as_posix()
        self._assert_hygiene(rel, content)
        h = hashlib.sha256((digest_input if digest_input is not None else content).encode("utf-8")).hexdigest()
        self.new_manifest[rel] = h
        if not self.force and self.old_manifest.get(rel) == h and path.exists():
            self.skipped += 1
            return
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8", newline="\n")
        self.written += 1

    def write_og_png(self, path: Path, spec: dict[str, Any]) -> None:
        rel = path.relative_to(ROOT).as_posix()
        key_payload = json.dumps(
            {"v": RENDERER_VERSION, "pil": HAS_PIL, "spec": spec},
            ensure_ascii=False,
            sort_keys=True,
        )
        h = hashlib.sha256(key_payload.encode("utf-8")).hexdigest()
        self.new_manifest[rel] = h
        if not self.force and self.old_manifest.get(rel) == h and path.exists():
            self.skipped += 1
            return
        data = render_og_png(spec)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        self.written += 1

    def save_manifest(self) -> None:
        sorted_files = dict(sorted(self.new_manifest.items()))
        manifest = {"version": RENDERER_VERSION, "files": sorted_files}
        MANIFEST_PATH.parent.mkdir(parents=True, exist_ok=True)
        serialized = json.dumps(manifest, indent=2, sort_keys=True) + "\n"
        if not MANIFEST_PATH.exists() or MANIFEST_PATH.read_text(encoding="utf-8") != serialized:
            MANIFEST_PATH.write_text(serialized, encoding="utf-8", newline="\n")


# ---------------------------------------------------------------------------
# HTML Template Shell (Paper / Cover tokens, 4-destination stnav, relative ../)
# ---------------------------------------------------------------------------
PAGE_STYLE = """
.disc{overflow-wrap:anywhere;max-width:960px;margin:0 auto;padding:24px 18px 56px;font-family:var(--font-sans,'Inter',system-ui,sans-serif);color:var(--ink,#1B2B27);line-height:1.55}
.disc a{color:var(--st-tide-ink,var(--tide,#1F7F78));text-decoration-thickness:1px;text-underline-offset:2px}
.disc a:hover{color:var(--ink,#1B2B27)}
.disc a:focus-visible,.disc summary:focus-visible{outline:2px solid var(--brass,#C9A441);outline-offset:2px;border-radius:4px}
.disc-crumb{display:flex;flex-wrap:wrap;gap:6px;align-items:center;font-size:13px;color:var(--muted,#4D5F59);margin:0 0 14px}
.disc-crumb a{color:var(--muted,#4D5F59);text-decoration:none}
.disc-crumb a:hover{text-decoration:underline}
.disc-hero{background:var(--surface,var(--board-elevated,#F8F3E6));border:1px solid var(--rule,#D6CBB3);border-top:4px solid var(--brass,#C9A441);border-radius:12px;padding:22px 24px;margin:0 0 22px}
.disc-eyebrow{font-size:12px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:var(--brass-ink,#8A6A12);margin:0 0 6px}
.disc h1{font-family:var(--font-display,'Fraunces',Georgia,serif);font-weight:700;font-size:clamp(28px,4vw,40px);line-height:1.12;margin:0 0 10px;color:var(--ink,#1B2B27)}
.disc-lead{font-family:var(--font-display,'Fraunces',Georgia,serif);font-size:clamp(18px,2.2vw,21px);line-height:1.35;margin:0 0 16px;color:var(--ink,#1B2B27)}
.disc-badges{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 16px}
.disc-badge{display:inline-flex;align-items:center;padding:4px 10px;border-radius:999px;font-size:12px;font-weight:600;border:1px solid var(--rule,#D6CBB3);background:var(--canvas,#EFE6D0);color:var(--ink,#1B2B27);font-variant-numeric:tabular-nums}
.disc-badge.is-go{border-color:#2F7D52;color:#2F7D52}
.disc-badge.is-warn{border-color:#C9573B;color:#C9573B}
.disc-badge.is-tide{border-color:#1F7F78;color:#1F7F78}
.disc-actions{display:flex;flex-wrap:wrap;gap:10px;margin:14px 0 0}
.disc-btn{display:inline-flex;align-items:center;gap:6px;min-height:44px;padding:0 16px;border-radius:12px;font-size:14px;font-weight:600;text-decoration:none;border:1px solid var(--rule,#D6CBB3);background:var(--canvas,#EFE6D0);color:var(--ink,#1B2B27)}
.disc-btn.primary{background:#12362F;border-color:#12362F;color:#F8F3E6}
.disc-btn.primary:hover{background:#1A4A41;color:#F8F3E6}
.disc-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px;margin:0 0 22px}
.disc-fact{background:var(--surface,var(--board-elevated,#F8F3E6));border:1px solid var(--rule,#D6CBB3);border-radius:12px;padding:12px 14px}
.disc-fact dt{font-size:12px;color:var(--muted,#4D5F59);margin:0 0 4px}
.disc-fact dd{font-size:15px;font-weight:600;margin:0;font-variant-numeric:tabular-nums}
.disc-sec{margin:0 0 26px}
.disc-sec h2{font-family:var(--font-display,'Fraunces',Georgia,serif);font-weight:700;font-size:22px;margin:0 0 10px;padding-bottom:6px;border-bottom:1px solid var(--rule,#D6CBB3)}
.disc-sec h3{font-size:15px;font-weight:700;margin:14px 0 6px}
.disc-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:12px}
.disc-card{background:var(--surface,var(--board-elevated,#F8F3E6));border:1px solid var(--rule,#D6CBB3);border-radius:12px;padding:14px 16px}
.disc-card p{margin:0;font-size:14px}
.disc-callout{border-left:4px solid var(--brass,#C9A441);background:var(--surface,var(--board-elevated,#F8F3E6));border-radius:0 12px 12px 0;padding:12px 16px;margin:12px 0;font-size:14px}
.disc-callout.warn{border-left-color:#C9573B}
.disc-table-wrap{overflow-x:auto;border:1px solid var(--rule,#D6CBB3);border-radius:12px;background:var(--surface,var(--board-elevated,#F8F3E6))}
.disc-table{overflow-wrap:normal;width:100%;border-collapse:collapse;font-size:14px;font-variant-numeric:tabular-nums}
.disc-table th,.disc-table td{padding:9px 12px;text-align:left;border-bottom:1px solid var(--rule,#D6CBB3);vertical-align:top}
.disc-table tr:last-child td{border-bottom:0}
.disc-table th{font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:var(--muted,#4D5F59);background:var(--canvas,#EFE6D0)}
.disc-months{display:grid;grid-template-columns:repeat(12,minmax(22px,1fr));gap:3px;min-width:290px}
.disc-m{display:block;text-align:center;font-size:11px;padding:3px 0;border-radius:4px;background:var(--canvas,#EFE6D0);color:var(--muted,#4D5F59)}
.disc-m.on-1{background:#B9D3CE;color:#12362F;font-weight:600}
.disc-m.on-2{background:#5D948F;color:#F8F3E6;font-weight:600}
.disc-m.on-3{background:#12362F;color:#F8F3E6;font-weight:700}
.disc-links{display:flex;flex-wrap:wrap;gap:8px;list-style:none;padding:0;margin:8px 0 0}
.disc-links a{display:inline-flex;align-items:center;min-height:36px;padding:4px 12px;border-radius:999px;border:1px solid var(--rule,#D6CBB3);background:var(--surface,var(--board-elevated,#F8F3E6));text-decoration:none;font-size:13px;font-weight:500}
.disc-sources{font-size:13px;color:var(--muted,#4D5F59);padding-left:20px;margin:8px 0}
.disc-sources li{margin:4px 0}
.disc .camp-sites{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,265px),1fr));gap:12px;padding:0;list-style:none}
.disc .camp-sites li{padding:8px 16px 12px;border:1px solid var(--rule,#D6CBB3);border-radius:12px;background:var(--surface,var(--board-elevated,#F8F3E6))}
.disc .camp-sites p{margin:2px 0;font-size:15px;line-height:1.45}
.disc .camp-sites a{display:inline-flex;align-items:center;min-height:44px;max-width:100%;overflow-wrap:anywhere}
.disc #camping{scroll-margin-top:12px}
.disc-foot{margin-top:36px;padding-top:16px;border-top:1px solid var(--rule,#D6CBB3);font-size:13px;color:var(--muted,#4D5F59)}
.disc-foot p{margin:4px 0}
html[data-theme="dark"] .disc{color:#EFE7D3}
html[data-theme="dark"] .disc a{color:#6CC9BD}
html[data-theme="dark"] .disc-hero,html[data-theme="dark"] .disc-fact,html[data-theme="dark"] .disc-card,html[data-theme="dark"] .disc-callout,html[data-theme="dark"] .disc-table-wrap,html[data-theme="dark"] .disc-links a{background:#0F2622;border-color:#26453E}
html[data-theme="dark"] .disc-table th,html[data-theme="dark"] .disc-badge,html[data-theme="dark"] .disc-btn{background:#12362F;border-color:#26453E;color:#EFE7D3}
html[data-theme="dark"] .disc-eyebrow{color:#D9B44A}
html[data-theme="dark"] .disc-badge.is-go{border-color:#7BD0A2;color:#7BD0A2}
html[data-theme="dark"] .disc-badge.is-warn{border-color:#F08A6C;color:#F08A6C}
html[data-theme="dark"] .disc-badge.is-tide{border-color:#6CC9BD;color:#6CC9BD}
html[data-theme="dark"] .disc-m{background:#0A1A17;color:#93B0CC}
html[data-theme="dark"] .disc-m.on-1{background:#1E5C5C;color:#EFE7D3}
html[data-theme="dark"] .disc-m.on-2{background:#6CC9BD;color:#0A1A17}
html[data-theme="dark"] .disc-m.on-3{background:#D9B44A;color:#0A1A17}
""".strip()


def render_page(
    *,
    base_url: str,
    rel_url_path: str,
    title: str,
    description: str,
    og_image_rel: str,
    og_image_alt: str,
    og_type: str = "website",
    breadcrumbs: list[tuple[str, str | None]],
    json_ld_nodes: list[dict[str, Any]],
    body_html: str,
    nav_current: str = "book",
    modified_date: str | None = None,
) -> str:
    canonical = f"{base_url}/{rel_url_path.strip('/')}/"
    og_image_url = f"{base_url}/{og_image_rel.lstrip('/')}"
    site_root_url = f"{base_url}/"

    # Build BreadcrumbList JSON-LD
    bc_items = []
    for idx, (label, rel_href) in enumerate(breadcrumbs, start=1):
        item: dict[str, Any] = {"@type": "ListItem", "position": idx, "name": label}
        if rel_href is not None:
            if rel_href == "../../":
                item["item"] = site_root_url
            elif rel_href.startswith("../../"):
                item["item"] = f"{base_url}/{rel_href[6:]}"
        else:
            item["item"] = canonical
        bc_items.append(item)

    graph: list[dict[str, Any]] = [
        {
            "@type": "WebSite",
            "@id": f"{site_root_url}#website",
            "name": "Salish Tides",
            "url": site_root_url,
            "potentialAction": {
                "@type": "SearchAction",
                "target": f"{base_url}/map.html?q={{search_term_string}}",
                "query-input": "required name=search_term_string",
            },
        },
        {"@type": "BreadcrumbList", "itemListElement": bc_items},
    ] + json_ld_nodes

    crumb_parts = []
    for idx, (label, rel_href) in enumerate(breadcrumbs):
        if idx > 0:
            crumb_parts.append('<span aria-hidden="true">/</span>')
        if rel_href is not None and idx < len(breadcrumbs) - 1:
            crumb_parts.append(f'<a href="{esc(rel_href)}">{esc(label)}</a>')
        else:
            crumb_parts.append(f'<span aria-current="page">{esc(label)}</span>')

    date_meta = f'\n<meta property="article:modified_time" content="{esc(modified_date)}">' if (og_type == "article" and modified_date) else ""

    def nav_attr(key: str) -> str:
        return ' aria-current="page"' if nav_current == key else ""

    page = f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="{esc(CSP_HEADER)}">
<meta name="referrer" content="strict-origin-when-cross-origin">
<script src="../../frame-bust.js"></script>
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#12362F">
<title>{esc(title)} | Salish Tides</title>
<meta name="description" content="{esc(description)}">
<link rel="canonical" href="{esc(canonical)}">
<link rel="icon" href="../../icon.svg" type="image/svg+xml">
<meta property="og:site_name" content="Salish Tides">
<meta property="og:type" content="{esc(og_type)}">
<meta property="og:title" content="{esc(title)} | Salish Tides">
<meta property="og:description" content="{esc(description)}">
<meta property="og:url" content="{esc(canonical)}">
<meta property="og:image" content="{esc(og_image_url)}">
<meta property="og:image:width" content="{OG_WIDTH}">
<meta property="og:image:height" content="{OG_HEIGHT}">
<meta property="og:image:alt" content="{esc(og_image_alt)}">{date_meta}
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="{esc(title)} | Salish Tides">
<meta name="twitter:description" content="{esc(description)}">
<meta name="twitter:image" content="{esc(og_image_url)}">
<script src="../../theme.js"></script>
<link rel="stylesheet" href="../../tokens.css">
<link rel="stylesheet" href="../../nav.css">
<style>{PAGE_STYLE}</style>
<script src="../../nav.js" defer></script>
{json_ld_tag({"@context": "https://schema.org", "@graph": graph})}
</head>
<body>
<header class="stnav">
  <a class="stnav-brand" href="../../"><img src="../../icon.svg" alt="" width="24" height="24"><span>Salish Tides</span></a>
  <button class="stnav-menu" id="stnavBtn" type="button" aria-expanded="false" aria-controls="stnavMenu" aria-label="Menu"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>
  <nav aria-label="Site"><ul class="stnav-list" id="stnavMenu">
    <li><a href="../../map.html"{nav_attr("chart")}>Chart</a></li>
    <li><a href="../../book.html"{nav_attr("book")}>Book</a></li>
    <li><a href="../../community.html"{nav_attr("dock")}>Dock</a></li>
    <li><a href="../../my-water.html"{nav_attr("my-water")}>My Water</a></li>
  </ul></nav>
</header>
<main class="disc">
  <nav class="disc-crumb" aria-label="Breadcrumb">{"".join(crumb_parts)}</nav>
  {body_html}
  <footer class="disc-foot">
    <p><strong>Planning only &mdash; not for navigation.</strong></p>
    <p>Not affiliated with WDFW, NOAA, USGS, NWS, or WA DOH. Always verify current regulations, emergency rule changes, biotoxin closures, and marine weather before heading out.</p>
    <p><a href="../../map.html">Live Chart</a> &middot; <a href="../../book.html">Field Book</a> &middot; <a href="../../community.html">The Dock</a> &middot; <a href="../../my-water.html">My Water</a> &middot; <a href="{WDFW_EMERGENCY_URL}" target="_blank" rel="noopener noreferrer">WDFW Emergency Rules &#x2197;</a></p>
  </footer>
</main>
</body>
</html>
"""
    return sanitize_text(page)


def month_strip_html(active_months: dict[int, int]) -> str:
    cells = []
    for m in range(1, 13):
        lvl = active_months.get(m, 0)
        cls = f"disc-m on-{min(max(lvl, 1), 3)}" if lvl > 0 else "disc-m"
        cells.append(f'<span class="{cls}" title="{MONTH_NAMES[m - 1]}">{MONTH_NAMES[m - 1][0]}</span>')
    return f'<div class="disc-months" role="img" aria-label="Typical months: {esc(fmt_months(list(active_months.keys())))}">{"".join(cells)}</div>'


def render_sources_list(sources: list[dict[str, Any] | str], retired: dict[str, str | None]) -> str:
    items = []
    for s in sources:
        if isinstance(s, str):
            su = safe_url(s, retired)
            if su:
                items.append(f'<li><a href="{esc(su)}" target="_blank" rel="noopener noreferrer">{esc(su)} \u2197</a></li>')
            elif s.strip().startswith(("http://", "https://")):
                host = s.strip().split("/", 3)[2] if "/" in s.strip()[8:] else "external site"
                items.append(f"<li>Archived reference on {esc(host)} (link no longer active)</li>")
            else:
                items.append(f"<li>{esc(s)}</li>")
        elif isinstance(s, dict):
            title = s.get("title") or s.get("label") or s.get("name") or s.get("url") or "Source"
            url = s.get("url") or s.get("source_url")
            as_of = s.get("as_of") or s.get("checked_on") or s.get("date_checked")
            suffix = f" <span>(checked {esc(as_of)})</span>" if as_of else ""
            if url:
                su = safe_url(url, retired)
                if su:
                    items.append(f'<li><a href="{esc(su)}" target="_blank" rel="noopener noreferrer">{esc(title)} \u2197</a>{suffix}</li>')
                else:
                    items.append(f"<li>{esc(title)}{suffix}</li>")
            else:
                items.append(f"<li>{esc(title)}{suffix}</li>")
    if not items:
        return f'<p>Official rules: {ext_link(WDFW_RULES_URL, "WDFW sport fishing regulations", retired)} &middot; {ext_link(WDFW_EMERGENCY_URL, "WDFW emergency rules", retired)}.</p>'
    return f'<ol class="disc-sources">{"".join(items)}</ol>'


# ---------------------------------------------------------------------------
# Generators
# ---------------------------------------------------------------------------
def build_core_og(writer: IncrementalWriter) -> int:
    cards = [
        (
            "default.png",
            {
                "eyebrow": "Field Guide",
                "kicker": "Washington Waters",
                "title": "Salish Tides",
                "subtitle": "Free NOAA tides, depth contours, WDFW rules, and sourced fishing notes.",
                "chips": ["28 Holes", "16 Marine Areas", "530 Access Sites", "Free"],
            },
        ),
        (
            "chart.png",
            {
                "eyebrow": "Live Chart",
                "kicker": "Puget Sound & Coast",
                "title": "Tides, Currents & Depth",
                "subtitle": "8-step MLLW depth bands, NOAA stations, holes, and shore access.",
                "chips": ["NOAA Tides", "BlueTopo Depth", "36h Scrubber"],
            },
        ),
        (
            "book.png",
            {
                "eyebrow": "Field Book",
                "kicker": "Reference Guide",
                "title": "Six Chapters & 25 Topics",
                "subtitle": "Plain-English guides, engraved plates, rigs, knots, and rules links.",
                "chips": ["Puget Sound", "Rivers & Lakes", "33 Rigs"],
            },
        ),
        (
            "dock.png",
            {
                "eyebrow": "The Dock",
                "kicker": "Washington Community",
                "title": "Reports, Digest & Links",
                "subtitle": "Sourced weekly digest, verified angler directory, and share cards.",
                "chips": ["General Water Only", "Zero Spam", "Sourced"],
            },
        ),
    ]
    for fname, spec in cards:
        writer.write_og_png(OG_DIR / fname, spec)
    return len(cards)


def build_spots(
    writer: IncrementalWriter,
    base_url: str,
    spots: list[dict[str, Any]],
    retired: dict[str, str | None],
    ma_names: dict[str, str],
) -> tuple[list[tuple[str, str | None]], int]:
    sitemap_entries: list[tuple[str, str | None]] = []
    spot_by_id = {s["spot_id"]: s for s in spots}
    png_count = 0

    for s in sorted(spots, key=lambda x: x["spot_id"]):
        sid = s["spot_id"]
        name = s["name"]
        ma = str(s.get("marine_area") or "").strip()
        ma_label = f"MA {ma}" if ma else "Verify jurisdiction"
        ma_name = ma_names.get(ma, "")
        band = s.get("prime_depth_band_ft_mllw") or []
        band_txt = f"{band[0]}\u2013{band[1]} ft MLLW" if len(band) == 2 and band[0] is not None else "Check chart depth"
        phase = (s.get("prime_tide_phase") or "tide-dependent").replace("_", " ").capitalize()
        sp_list = [species_label(c["species"]) for c in (s.get("species_calendar") or []) if c.get("species")]
        sp_unique = list(dict.fromkeys(sp_list))
        as_of = parse_iso_date(s.get("as_of"))

        # OG PNG for each hole
        chips = [ma_label, band_txt, f"{phase} tide"]
        if sp_unique:
            chips.append(", ".join(sp_unique[:2]))
        writer.write_og_png(
            OG_DIR / f"spot-{sid}.png",
            {
                "eyebrow": "Fishing Hole",
                "kicker": f"{ma_label} \u00b7 {ma_name}" if ma_name else ma_label,
                "title": name,
                "subtitle": s.get("summary") or f"{band_txt} \u00b7 {phase} tide play.",
                "chips": chips,
            },
        )
        png_count += 1

        desc_parts = [f"{name} ({ma_label}{', ' + ma_name if ma_name else ''}): {band_txt}, best on {phase.lower()} tide."]
        if sp_unique:
            desc_parts.append(f"Typical target species: {', '.join(sp_unique)}.")
        desc_parts.append("Sourced NOAA depth, currents, access, and WDFW rules links.")
        description = " ".join(desc_parts)

        # Badges
        badges = [f'<span class="disc-badge is-tide">{esc(ma_label)}</span>']
        if s.get("kind"):
            badges.append(f'<span class="disc-badge">{esc(s["kind"].capitalize())}</span>')
        if s.get("vessel_class"):
            badges.append(f'<span class="disc-badge">{esc(s["vessel_class"].replace("_", " "))}</span>')
        if s.get("border_alert"):
            badges.append('<span class="disc-badge is-warn">Border / jurisdiction alert</span>')

        # Facts grid
        cur_st = s.get("nearest_current_station") or {}
        cur_txt = f'{cur_st.get("name", "Nearest station")} ({cur_st.get("distance_nm")} nm)' if cur_st.get("name") else "Check NOAA currents"
        ma_link_html = f'<a href="../../areas/ma-{esc(ma)}/">{esc(ma_label)}{": " + esc(ma_name) if ma_name else ""}</a>' if ma else "Check WDFW boundary"
        facts_html = (
            f'<dl class="disc-grid">'
            f'<div class="disc-fact"><dt>Marine Area</dt><dd>{ma_link_html}</dd></div>'
            f'<div class="disc-fact"><dt>Prime depth (MLLW)</dt><dd>{esc(band_txt)}</dd></div>'
            f'<div class="disc-fact"><dt>Primary tide phase</dt><dd>{esc(phase)}</dd></div>'
            f'<div class="disc-fact"><dt>Structure &amp; bottom</dt><dd>{esc((s.get("structure_type") or "—").replace("_", " ").capitalize())}{" · " + esc(s["bottom_composition"]) if s.get("bottom_composition") else ""}</dd></div>'
            f'<div class="disc-fact"><dt>Nearest current station</dt><dd>{esc(cur_txt)}</dd></div>'
            f'<div class="disc-fact"><dt>Data checked</dt><dd>{esc(as_of or "See sources")}</dd></div>'
            f"</dl>"
        )

        # Tide plays (Flood / Ebb / Slack)
        plays = []
        for label, key in (("Flood play", "flood_plan"), ("Ebb play", "ebb_plan"), ("Slack / soft tide", "slack_plan")):
            blk = s.get(key)
            if isinstance(blk, dict) and blk.get("text"):
                plays.append(f'<div class="disc-card"><h3>{esc(label)}</h3><p>{esc(blk["text"])}</p></div>')
        for extra in s.get("other_plans") or []:
            if isinstance(extra, dict) and extra.get("text"):
                plays.append(f'<div class="disc-card"><h3>Additional approach</h3><p>{esc(extra["text"])}</p></div>')
        plays_html = f'<section class="disc-sec"><h2>Flood, Ebb &amp; Slack Plays</h2><div class="disc-cards">{"".join(plays)}</div></section>' if plays else ""

        # Species calendar (explicitly marked Typical)
        cal_rows = []
        for entry in s.get("species_calendar") or []:
            sp = species_label(entry.get("species", ""))
            ms = {int(m): 2 for m in entry.get("months") or [] if 1 <= int(m) <= 12}
            note = entry.get("note") or ""
            cal_rows.append(f"<tr><td><strong>{esc(sp)}</strong></td><td>{month_strip_html(ms)}</td><td>{esc(note)}</td></tr>")
        cal_html = (
            '<section class="disc-sec"><h2>Typical Species Calendar</h2>'
            '<p class="disc-callout"><strong>Typical pattern only:</strong> months shown reflect historical guide notes, not open seasons. Always verify WDFW seasons and emergency rules before fishing.</p>'
            f'<div class="disc-table-wrap"><table class="disc-table"><thead><tr><th>Species</th><th>Typical months</th><th>Note</th></tr></thead><tbody>{"".join(cal_rows)}</tbody></table></div></section>'
            if cal_rows
            else ""
        )

        # Rigs & tips
        rigs_parts = []
        if s.get("rigs"):
            chips_rigs = "".join(f'<li><a href="../../book.html#ch-rigs">{esc(r.replace("-", " ").title())}</a></li>' for r in s["rigs"])
            rigs_parts.append(f'<ul class="disc-links">{chips_rigs}</ul>')
        if isinstance(s.get("rig_notes"), dict) and s["rig_notes"].get("text"):
            rigs_parts.append(f'<p>{esc(s["rig_notes"]["text"])}</p>')
        if s.get("tips"):
            tips_li = "".join(f'<li>{esc(t["text"])}</li>' for t in s["tips"] if isinstance(t, dict) and t.get("text"))
            if tips_li:
                rigs_parts.append(f"<ul>{tips_li}</ul>")
        rigs_html = f'<section class="disc-sec"><h2>Rigs &amp; Local Notes</h2>{"".join(rigs_parts)}</section>' if rigs_parts else ""

        # Hazards / border / rules note
        safety_blocks = []
        if s.get("border_alert"):
            alert = s["border_alert"]
            if isinstance(alert, dict):
                alert = alert.get("text") or "Verify the boundary before fishing."
            safety_blocks.append(f'<div class="disc-callout warn"><strong>Border / jurisdiction alert:</strong> {esc(str(alert).replace("site/data/border.json", "the boundary reference"))}</div>')
        if isinstance(s.get("chop_trigger"), dict) and s["chop_trigger"].get("text"):
            safety_blocks.append(f'<div class="disc-callout warn"><strong>Wind &amp; chop:</strong> {esc(s["chop_trigger"]["text"])}</div>')
        if s.get("hazards"):
            h_li = "".join(f'<li>{esc(h["text"])}</li>' for h in s["hazards"] if isinstance(h, dict) and h.get("text"))
            if h_li:
                safety_blocks.append(f"<ul>{h_li}</ul>")
        safety_html = f'<section class="disc-sec"><h2>Hazards &amp; Sea State</h2>{"".join(safety_blocks)}</section>' if safety_blocks else ""

        # Launches
        launches = list(s.get("nearest_launches") or []) + list(s.get("extra_launches") or [])
        launch_rows = []
        seen_launches = set()
        for ln in launches:
            if not isinstance(ln, dict):
                continue
            launch_key = str(ln.get("name", "")).strip().casefold()
            if launch_key and launch_key in seen_launches:
                continue
            seen_launches.add(launch_key)
            launch_rows.append(
                f'<tr><td><strong>{esc(ln.get("name", "Launch"))}</strong></td>'
                f'<td>{esc(ln.get("notes") or "See access directory for amenities.")}</td></tr>'
            )
        launch_html = (
            '<section class="disc-sec"><h2>Nearest Launches &amp; Access</h2>'
            f'<div class="disc-table-wrap"><table class="disc-table"><thead><tr><th>Access site</th><th>Notes</th></tr></thead><tbody>{"".join(launch_rows)}</tbody></table></div></section>'
            if launch_rows
            else ""
        )

        # Sub-holes & sibling combo hops
        related_links = []
        for sub in s.get("sub_holes") or []:
            if isinstance(sub, dict) and sub.get("name"):
                related_links.append(f'<li><a href="../../map.html?spot=hole:{esc(sub.get("spot_id", sid))}">{esc(sub["name"])}</a></li>')
        for hop in s.get("combo_hop_spot_ids") or []:
            if hop in spot_by_id:
                related_links.append(f'<li><a href="../../spots/{esc(hop)}/">{esc(spot_by_id[hop]["name"])}</a></li>')
        rel_html = f'<section class="disc-sec"><h2>Nearby Sub-Holes &amp; Combo Spots</h2><ul class="disc-links">{"".join(related_links)}</ul></section>' if related_links else ""

        # Rules & sources
        rules_parts = []
        if isinstance(s.get("rules_note"), dict) and s["rules_note"].get("text"):
            rules_parts.append(f'<p class="disc-callout">{esc(s["rules_note"]["text"])}</p>')
        rl_items = [
            f'<li>{ext_link(rl.get("url"), rl.get("label", "Rules"), retired)}</li>'
            for rl in (s.get("rules_links") or [])
            if isinstance(rl, dict)
        ]
        rl_items.append(f'<li>{ext_link(WDFW_EMERGENCY_URL, "WDFW emergency rules", retired)}</li>')
        rules_parts.append(f'<ul class="disc-links">{"".join(rl_items)}</ul>')
        if s.get("depth_source"):
            rules_parts.append(f'<p><strong>Depth note:</strong> {esc(s["depth_source"])}</p>')
        if s.get("bottom_source"):
            rules_parts.append(f'<p><strong>Bottom note:</strong> {esc(s["bottom_source"])}</p>')
        rules_parts.append(render_sources_list(s.get("sources") or [], retired))

        book_anchor = "#ch-coast" if ma in {"1", "2", "2-1", "2-2", "3", "4", "5", "6"} else "#ch-salt"
        body = (
            f'<section class="disc-hero">'
            f'<p class="disc-eyebrow">Fishing Hole &middot; {esc(ma_label)}</p>'
            f"<h1>{esc(name)}</h1>"
            f'<p class="disc-lead">{esc(s.get("summary") or description)}</p>'
            f'<div class="disc-badges">{"".join(badges)}</div>'
            f'<div class="disc-actions">'
            f'<a class="disc-btn primary" href="../../map.html?spot=hole:{esc(sid)}">Open on Live Chart</a>'
            f'<a class="disc-btn" href="../../book.html{book_anchor}">Field Book Chapter</a>'
            f"</div></section>"
            f"{facts_html}{plays_html}{cal_html}{rigs_html}{safety_html}{launch_html}{rel_html}"
            f'<section class="disc-sec"><h2>Rules &amp; Sources</h2>{"".join(rules_parts)}</section>'
        )

        dataset_ld = {
            "@type": "Dataset",
            "name": f"{name} fishing hole dossier",
            "description": description,
            "url": f"{base_url}/spots/{sid}/",
            "spatialCoverage": {
                "@type": "Place",
                "name": name,
                "geo": {"@type": "GeoCoordinates", "latitude": s.get("lat"), "longitude": s.get("lon")},
            },
            "isAccessibleForFree": True,
            "license": "https://creativecommons.org/licenses/by/4.0/",
        }
        if as_of:
            dataset_ld["dateModified"] = as_of

        page_html = render_page(
            base_url=base_url,
            rel_url_path=f"spots/{sid}",
            title=f"{name} Fishing ({ma_label})",
            description=description,
            og_image_rel=f"og/spot-{sid}.png",
            og_image_alt=f"Salish Tides card for {name} in {ma_label}",
            breadcrumbs=[("Home", "../../"), ("Chart", "../../map.html"), (f"{name}", None)],
            json_ld_nodes=[dataset_ld],
            body_html=body,
            nav_current="chart",
            modified_date=as_of,
        )
        writer.write_text(SITE_DIR / "spots" / sid / "index.html", page_html)
        sitemap_entries.append((f"spots/{sid}/", as_of))

    return sitemap_entries, png_count


def _load_area_rules() -> dict[str, list[dict[str, Any]]]:
    by_ma: dict[str, list[dict[str, Any]]] = {}

    def ingest_rows(rows: list[dict[str, Any]]) -> None:
        for r in rows:
            unit = str(r.get("unit") or "")
            m = re.match(r"^ma:([0-9]+(?:-[0-9]+)?)(?:/|$)", unit)
            if not m:
                continue
            by_ma.setdefault(m.group(1), []).append(r)

    for rel in ("rules/ma1_4_coast.json", "rules/ma9_13_other.json"):
        rows = load_json(DATA_DIR / rel, [])
        if isinstance(rows, list):
            ingest_rows(rows)
    ns = load_json(DATA_DIR / "rules" / "nonsalmon_ma05-13.json", {}) or {}
    if isinstance(ns.get("rows"), list):
        ingest_rows(ns["rows"])
    return by_ma


def build_marine_areas(
    writer: IncrementalWriter,
    base_url: str,
    ma_geo: dict[str, Any],
    ma_csv: dict[str, dict[str, str]],
    spots: list[dict[str, Any]],
    places: list[dict[str, Any]],
    derbies: list[dict[str, Any]],
    retired: dict[str, str | None],
) -> tuple[list[tuple[str, str | None]], int]:
    rules_by_ma = _load_area_rules()
    sitemap_entries: list[tuple[str, str | None]] = []
    png_count = 0

    features = sorted(ma_geo.get("features", []), key=lambda f: f["properties"]["area"])
    for feat in features:
        props = feat["properties"]
        area = str(props["area"])
        name = props["name"]
        csv_row = ma_csv.get(area, {})
        wdfw_url = props.get("wdfw_url") or csv_row.get("source_url")
        regs_url = csv_row.get("regs_url") or WDFW_RULES_URL
        em_url = WDFW_EMERGENCY_URL
        as_of = parse_iso_date(csv_row.get("as_of") or "2026-12-23")

        area_spots = [s for s in spots if str(s.get("marine_area")) == area]
        area_places = [p for p in places if str(p["properties"].get("marine_area")) == area]
        area_rules = rules_by_ma.get(area, [])
        area_derbies = [d for d in derbies if area in parse_ma_list(d.get("wdfw_marine_area"))]

        n_launches = sum(1 for p in area_places if p["properties"].get("kind") == "launch")
        n_piers = sum(1 for p in area_places if p["properties"].get("kind") == "pier")
        n_beaches = sum(1 for p in area_places if p["properties"].get("kind") == "beach")

        chips = [f"MA {area}"]
        if area_spots:
            chips.append(f"{len(area_spots)} Holes")
        if area_places:
            chips.append(f"{n_launches} Launches")
        if area_rules:
            chips.append(f"{len(area_rules)} Rule Rows")
        else:
            chips.append("WDFW Rules")

        writer.write_og_png(
            OG_DIR / f"area-{area}.png",
            {
                "eyebrow": "Marine Area",
                "kicker": f"WDFW Marine Area {area}",
                "title": name,
                "subtitle": f"Tides, holes, launches, and sourced season rules for Marine Area {area}.",
                "chips": chips,
            },
        )
        png_count += 1

        description = (
            f"WDFW Marine Area {area} ({name}): fishing holes, boat launches, piers, "
            f"sourced rule snapshots, and official emergency rules links."
        )

        # Facts grid
        facts_html = (
            f'<dl class="disc-grid">'
            f'<div class="disc-fact"><dt>Area number</dt><dd>Marine Area {esc(area)}</dd></div>'
            f'<div class="disc-fact"><dt>Mapped holes</dt><dd>{len(area_spots)}</dd></div>'
            f'<div class="disc-fact"><dt>Shore access sites</dt><dd>{len(area_places)} ({n_launches} launches, {n_piers} piers, {n_beaches} beaches)</dd></div>'
            f'<div class="disc-fact"><dt>Rule rows indexed</dt><dd>{len(area_rules)}</dd></div>'
            f'<div class="disc-fact"><dt>Rules snapshot checked</dt><dd>{esc(as_of or "Check WDFW")}</dd></div>'
            f"</dl>"
        )

        # Holes section
        spots_html = ""
        if area_spots:
            links = "".join(f'<li><a href="../../spots/{esc(s["spot_id"])}/">{esc(s["name"])}</a></li>' for s in sorted(area_spots, key=lambda x: x["name"]))
            spots_html = f'<section class="disc-sec"><h2>Fishing Holes in Marine Area {esc(area)}</h2><ul class="disc-links">{links}</ul></section>'

        # Rules table (capped cleanly at 25 rows sorted by species/start for scannability)
        rules_html = ""
        if area_rules:
            sorted_rules = sorted(
                area_rules,
                key=lambda r: (str(r.get("species", "")), str(r.get("start", "")), str(r.get("unit", ""))),
            )
            shown = sorted_rules[:28]
            rows_html = []
            for r in shown:
                sp = species_label(str(r.get("species") or ""))
                status = str(r.get("status") or "check").replace("_", " ")
                window = f'{r.get("start") or "?"} to {r.get("end") or "?"}'
                txt = str(r.get("rule_text") or "")
                chk = parse_iso_date(r.get("checked_on")) or ""
                rows_html.append(
                    f"<tr><td><strong>{esc(sp)}</strong></td>"
                    f"<td>{esc(status)}</td>"
                    f"<td>{esc(window)}</td>"
                    f"<td>{esc(txt)}</td>"
                    f"<td>{esc(chk)}</td></tr>"
                )
            more_note = f'<p>Showing {len(shown)} of {len(sorted_rules)} indexed rule rows. Always verify full current wording and emergency changes on WDFW.</p>' if len(sorted_rules) > len(shown) else ""
            rules_html = (
                f'<section class="disc-sec"><h2>Season Rule Snapshot (Confirm Before Fishing)</h2>'
                f'<p class="disc-callout">Snapshot rows carry the date last checked and do not replace WDFW&rsquo;s current pamphlet or emergency rule notices. '
                f'{ext_link(em_url, "Check WDFW emergency rules", retired)}.</p>'
                f'<div class="disc-table-wrap"><table class="disc-table"><thead><tr><th>Species</th><th>Status</th><th>Dates</th><th>Summary</th><th>Checked</th></tr></thead>'
                f'<tbody>{"".join(rows_html)}</tbody></table></div>{more_note}</section>'
            )

        # Launches & piers table (top 20 prioritized by launch then pier)
        access_html = ""
        if area_places:
            lp = sorted(
                [p for p in area_places if p["properties"].get("kind") in ("launch", "pier")],
                key=lambda p: (0 if p["properties"].get("kind") == "launch" else 1, p["properties"].get("name", "")),
            )[:24]
            if lp:
                arows = []
                for p in lp:
                    pp = p["properties"]
                    arows.append(
                        f'<tr><td><strong>{esc(pp.get("name", ""))}</strong></td>'
                        f'<td>{esc(pp.get("kind", "").capitalize())}</td>'
                        f'<td>{esc(pp.get("fee") or "—")}</td>'
                        f'<td>{esc(pp.get("parking") or "—")}</td>'
                        f'<td>{esc(pp.get("restrooms") or "—")}</td></tr>'
                    )
                access_html = (
                    f'<section class="disc-sec"><h2>Boat Launches &amp; Fishing Piers</h2>'
                    f'<div class="disc-table-wrap"><table class="disc-table"><thead><tr><th>Site</th><th>Kind</th><th>Fee</th><th>Parking</th><th>Restrooms</th></tr></thead>'
                    f'<tbody>{"".join(arows)}</tbody></table></div></section>'
                )

        # Derbies
        derby_html = ""
        if area_derbies:
            dl = "".join(f'<li><a href="../../events/{esc(d["id"])}/">{esc(d["name"])}</a></li>' for d in sorted(area_derbies, key=lambda x: x["name"]))
            derby_html = f'<section class="disc-sec"><h2>Derbies &amp; Events</h2><ul class="disc-links">{dl}</ul></section>'

        book_anchor = "#ch-coast" if area in {"1", "2", "2-1", "2-2", "3", "4"} else "#ch-salt"
        sources = [
            {"title": f"WDFW Marine Area {area} — {name}", "url": wdfw_url, "as_of": as_of},
            {"title": f"Washington Sport Fishing Rules — Marine Area {area}", "url": regs_url, "as_of": as_of},
            {"title": "WDFW Emergency Rules", "url": em_url},
            {"title": "WA DOH Shellfish & Biotoxin Safety", "url": DOH_SHELLFISH_URL},
        ]

        body = (
            f'<section class="disc-hero">'
            f'<p class="disc-eyebrow">WDFW Marine Area {esc(area)}</p>'
            f"<h1>Marine Area {esc(area)}: {esc(name)}</h1>"
            f'<p class="disc-lead">Fishing holes, shore access, and sourced rule snapshots for {esc(name)}.</p>'
            f'<div class="disc-badges"><span class="disc-badge is-tide">MA {esc(area)}</span>'
            f'<span class="disc-badge">{len(area_spots)} holes</span>'
            f'<span class="disc-badge">{len(area_places)} access sites</span></div>'
            f'<div class="disc-actions">'
            f'<a class="disc-btn primary" href="../../map.html?area=ma-{esc(area)}">Open MA {esc(area)} on Chart</a>'
            f'<a class="disc-btn" href="../../book.html{book_anchor}">Field Book Chapter</a>'
            f"</div></section>"
            f"{facts_html}{spots_html}{rules_html}{access_html}{derby_html}"
            f'<section class="disc-sec"><h2>Official Rules &amp; Sources</h2>{render_sources_list(sources, retired)}</section>'
        )

        dataset_ld: dict[str, Any] = {
            "@type": "Dataset",
            "name": f"WDFW Marine Area {area} ({name}) fishing summary",
            "description": description,
            "url": f"{base_url}/areas/ma-{area}/",
            "isAccessibleForFree": True,
        }
        if as_of:
            dataset_ld["dateModified"] = as_of

        page_html = render_page(
            base_url=base_url,
            rel_url_path=f"areas/ma-{area}",
            title=f"Marine Area {area} ({name}) Fishing & Rules",
            description=description,
            og_image_rel=f"og/area-{area}.png",
            og_image_alt=f"Salish Tides card for Marine Area {area}: {name}",
            breadcrumbs=[("Home", "../../"), ("Chart", "../../map.html"), (f"MA {area}: {name}", None)],
            json_ld_nodes=[dataset_ld],
            body_html=body,
            nav_current="chart",
            modified_date=as_of,
        )
        writer.write_text(SITE_DIR / "areas" / f"ma-{area}" / "index.html", page_html)
        sitemap_entries.append((f"areas/ma-{area}/", as_of))

    return sitemap_entries, png_count


def build_access_pages(
    writer: IncrementalWriter,
    base_url: str,
    places: list[dict[str, Any]],
    launch_details: dict[str, dict[str, Any]],
    towns: list[list[Any]],
    spots: list[dict[str, Any]],
    retired: dict[str, str | None],
) -> list[tuple[str, str | None]]:
    # Index launch details by normalized lowercase name for enrichment
    ld_by_name: dict[str, dict[str, Any]] = {}
    for rec in launch_details.values():
        if isinstance(rec, dict) and rec.get("name"):
            ld_by_name[rec["name"].strip().lower()] = rec

    buckets: dict[str, dict[str, Any]] = {}
    for feat in places:
        lon, lat = feat["geometry"]["coordinates"][:2]
        best = min(towns, key=lambda t: dist_km(lat, lon, float(t[1]), float(t[2])))
        tname, tlat, tlon = best[0], float(best[1]), float(best[2])
        b = buckets.setdefault(tname, {"name": tname, "lat": tlat, "lon": tlon, "features": []})
        b["features"].append(feat)

    sitemap_entries: list[tuple[str, str | None]] = []
    for tname in sorted(buckets.keys()):
        b = buckets[tname]
        slug = slugify(tname)
        feats = sorted(b["features"], key=lambda f: (f["properties"].get("kind", ""), f["properties"].get("name", "")))
        launches = [f for f in feats if f["properties"].get("kind") == "launch"]
        piers = [f for f in feats if f["properties"].get("kind") == "pier"]
        beaches = [f for f in feats if f["properties"].get("kind") == "beach"]
        squid_count = sum(1 for f in piers if str(f["properties"].get("squid", "")).lower() == "true")

        mas = sorted(set(str(f["properties"]["marine_area"]) for f in feats if f["properties"].get("marine_area")))
        primary_ma = mas[0] if mas else ""
        as_of = parse_iso_date(feats[0]["properties"].get("as_of") or "2026-12-23")

        nearby_spots = [
            (dist_km(b["lat"], b["lon"], s["lat"], s["lon"]), s)
            for s in spots
            if s.get("lat") is not None and s.get("lon") is not None
        ]
        nearby_spots = [pair for pair in nearby_spots if pair[0] <= 28.0]
        nearby_spots.sort(key=lambda x: x[0])

        description = (
            f"Public boat launches ({len(launches)}), fishing piers ({len(piers)}), and beach access sites ({len(beaches)}) "
            f"near {tname}, WA. Amenities, fees, parking, restrooms, and source links from WA Ecology Coastal Atlas."
        )
        og_rel = f"og/area-{primary_ma}.png" if primary_ma and (OG_DIR / f"area-{primary_ma}.png").exists() else "og/default.png"
        # Ensure consistent OG path even on fresh runs before checking existence
        valid_mas = {"1", "2", "2-1", "2-2", "3", "4", "5", "6", "7", "8-1", "8-2", "9", "10", "11", "12", "13"}
        og_rel = f"og/area-{primary_ma}.png" if primary_ma in valid_mas else "og/default.png"

        def place_table(items: list[dict[str, Any]], heading: str, include_details: bool = False) -> str:
            if not items:
                return ""
            rows = []
            for f in items:
                p = f["properties"]
                nm = p.get("name", "Site")
                ld = ld_by_name.get(nm.strip().lower(), {}) if include_details else {}
                ma = str(p.get("marine_area") or "")
                ma_cell = f'<a href="../../areas/ma-{esc(ma)}/">MA {esc(ma)}</a>' if ma else "—"
                squid_tag = ' <span class="disc-badge is-tide">Squid</span>' if str(p.get("squid", "")).lower() == "true" else ""
                fee = ld.get("fee") or p.get("fee") or "—"
                parking = ld.get("parking") or p.get("parking") or "—"
                restrooms = ld.get("restrooms") or p.get("restrooms") or "—"
                ada = p.get("ada") or "—"
                src = ext_link(p.get("source_url"), "Record", retired)
                extra_note = f'<br><small>{esc(ld["hazards"])}</small>' if ld.get("hazards") else ""
                rows.append(
                    f"<tr><td><strong>{esc(nm)}</strong>{squid_tag}{extra_note}</td>"
                    f"<td>{ma_cell}</td>"
                    f"<td>{esc(fee)}</td>"
                    f"<td>{esc(parking)}</td>"
                    f"<td>{esc(restrooms)}</td>"
                    f"<td>{esc(ada)}</td>"
                    f"<td>{src}</td></tr>"
                )
            return (
                f'<section class="disc-sec"><h2>{esc(heading)} ({len(items)})</h2>'
                f'<div class="disc-table-wrap"><table class="disc-table"><thead>'
                f"<tr><th>Site</th><th>MA</th><th>Fee</th><th>Parking</th><th>Restrooms</th><th>ADA</th><th>Source</th></tr>"
                f'</thead><tbody>{"".join(rows)}</tbody></table></div></section>'
            )

        ma_links = "".join(f'<li><a href="../../areas/ma-{esc(m)}/">Marine Area {esc(m)}</a></li>' for m in mas)
        spot_links = "".join(
            f'<li><a href="../../spots/{esc(s["spot_id"])}/">{esc(s["name"])} ({d:.1f} km)</a></li>'
            for d, s in nearby_spots[:10]
        )

        map_href = f"../../map.html?activity=shore&area=ma-{primary_ma}" if primary_ma else "../../map.html?activity=shore"
        body = (
            f'<section class="disc-hero">'
            f'<p class="disc-eyebrow">Shore Access Directory &middot; {esc(tname)}</p>'
            f"<h1>Launches, Piers &amp; Beaches near {esc(tname)}</h1>"
            f'<p class="disc-lead">{len(feats)} mapped public access points grouped by straight-line proximity to {esc(tname)}. Check exact driving address and ferry crossings before leaving.</p>'
            f'<div class="disc-badges">'
            f'<span class="disc-badge is-tide">{len(launches)} launches</span>'
            f'<span class="disc-badge">{len(piers)} piers{" (" + str(squid_count) + " squid)" if squid_count else ""}</span>'
            f'<span class="disc-badge">{len(beaches)} beaches</span>'
            f"</div>"
            f'<div class="disc-actions">'
            f'<a class="disc-btn primary" href="{esc(map_href)}">Explore on Live Chart</a>'
            f'<a class="disc-btn" href="../../book.html#ch-salt">Field Book: Shore &amp; Piers</a>'
            f"</div></section>"
            f'{place_table(launches, "Boat Launches", include_details=True)}'
            f'{place_table(piers, "Fishing Piers")}'
            f'{place_table(beaches, "Beach & Shore Access")}'
            + (f'<section class="disc-sec"><h2>Marine Areas Covered</h2><ul class="disc-links">{ma_links}</ul></section>' if ma_links else "")
            + (f'<section class="disc-sec"><h2>Nearby Fishing Holes</h2><ul class="disc-links">{spot_links}</ul></section>' if spot_links else "")
            + f'<section class="disc-sec"><h2>Sources &amp; Rules</h2>'
            f"{render_sources_list([{'title': 'WA Dept. of Ecology Coastal Atlas — Public Access Sites', 'url': 'https://ecology.wa.gov/research-data/data-resources/coastal-atlas', 'as_of': as_of}, {'title': 'WDFW Emergency Rules', 'url': WDFW_EMERGENCY_URL}, {'title': 'WA DOH Shellfish Safety', 'url': DOH_SHELLFISH_URL}], retired)}"
            f"</section>"
        )

        dataset_ld: dict[str, Any] = {
            "@type": "Dataset",
            "name": f"Public boat launches, piers, and beach access near {tname}, WA",
            "description": description,
            "url": f"{base_url}/access/{slug}/",
            "isAccessibleForFree": True,
        }
        if as_of:
            dataset_ld["dateModified"] = as_of

        page_html = render_page(
            base_url=base_url,
            rel_url_path=f"access/{slug}",
            title=f"{tname} Fishing Piers, Launches & Beach Access",
            description=description,
            og_image_rel=og_rel,
            og_image_alt=f"Salish Tides shore access card for {tname}",
            breadcrumbs=[("Home", "../../"), ("Chart", "../../map.html?activity=shore"), (f"{tname} Access", None)],
            json_ld_nodes=[dataset_ld],
            body_html=body,
            nav_current="chart",
            modified_date=as_of,
        )
        writer.write_text(SITE_DIR / "access" / slug / "index.html", page_html)
        sitemap_entries.append((f"access/{slug}/", as_of))

    return sitemap_entries


def build_rivers(
    writer: IncrementalWriter,
    base_url: str,
    waters: list[dict[str, Any]],
    gauges_by_water: dict[str, list[dict[str, str]]],
    retired: dict[str, str | None],
) -> list[tuple[str, str | None]]:
    rivers = sorted([w for w in waters if w.get("type") == "river"], key=lambda w: w["id"])
    sitemap_entries: list[tuple[str, str | None]] = []

    for r in rivers:
        rid = r["id"]
        name = r["name"]
        region = r.get("region") or "Washington"
        enters = r.get("enters") or ""
        sp_list = [species_label(s) for s in (r.get("species") or [])]
        gauges = gauges_by_water.get(rid, [])
        coords = r.get("coords") or {}
        as_of = parse_iso_date(coords.get("as_of") or (gauges[0].get("as_of") if gauges else None))

        description = (
            f"{name} ({region}): typical salmon and steelhead run timing, "
            f"{len(gauges)} USGS river gauge link{'s' if len(gauges) != 1 else ''}, and WDFW freshwater rules."
        )

        # Runs table (freshwater guard: NO marine tide/current claims!)
        run_rows = []
        for run in r.get("runs") or []:
            ms = {int(x["m"]): int(x.get("s", 1)) for x in (run.get("months") or []) if isinstance(x, dict) and 1 <= int(x.get("m", 0)) <= 12}
            parity = " (odd years)" if run.get("odd_years_only") else ""
            run_rows.append(
                f'<tr><td><strong>{esc(run.get("name", species_label(run.get("species", ""))))}{esc(parity)}</strong></td>'
                f'<td>{esc(species_label(run.get("species", "")))}</td>'
                f"<td>{month_strip_html(ms)}</td></tr>"
            )
        runs_html = (
            '<section class="disc-sec"><h2>Typical Run Timing</h2>'
            '<p class="disc-callout"><strong>Presence does not mean open.</strong> River openings and emergency closures change frequently &mdash; check WDFW before fishing. '
            'This is a freshwater river profile (no marine tide or current prediction applies above tidal influence).</p>'
            f'<div class="disc-table-wrap"><table class="disc-table"><thead><tr><th>Run</th><th>Species</th><th>Typical months</th></tr></thead><tbody>{"".join(run_rows)}</tbody></table></div></section>'
            if run_rows
            else ""
        )

        # USGS gauges table
        gauge_rows = []
        for g in gauges:
            pflag = " (primary)" if str(g.get("primary", "")).lower() == "yes" else ""
            gauge_rows.append(
                f'<tr><td><strong>{esc(g.get("name", g.get("site_id", "")))}{pflag}</strong></td>'
                f'<td>{esc(g.get("site_id", ""))}</td>'
                f'<td>{ext_link(g.get("source_url"), "USGS flow & height", retired)}</td>'
                f'<td>{esc(g.get("as_of", ""))}</td></tr>'
            )
        gauges_html = (
            '<section class="disc-sec"><h2>USGS River Gauges</h2>'
            '<div class="disc-table-wrap"><table class="disc-table"><thead><tr><th>Gauge station</th><th>Site ID</th><th>Live data</th><th>Checked</th></tr></thead>'
            f'<tbody>{"".join(gauge_rows)}</tbody></table></div></section>'
            if gauge_rows
            else '<section class="disc-sec"><h2>USGS River Gauges</h2><p>No primary USGS gauge linked in this dataset yet. Check USGS Water Data for nearby gauges.</p></section>'
        )

        sources = [
            {"title": "WDFW Sport Fishing Regulations", "url": r.get("rules_url") or WDFW_RULES_URL, "as_of": as_of},
            {"title": "WDFW Emergency Rules", "url": WDFW_EMERGENCY_URL},
        ]
        if coords.get("url"):
            sources.append({"title": coords.get("source") or "USGS GNIS coordinates", "url": coords["url"], "as_of": as_of})
        for g in gauges:
            sources.append({"title": f"USGS Gauge {g.get('site_id')} — {g.get('name')}", "url": g.get("source_url"), "as_of": g.get("as_of")})

        body = (
            f'<section class="disc-hero">'
            f'<p class="disc-eyebrow">River Profile &middot; {esc(region)}</p>'
            f"<h1>{esc(name)}</h1>"
            f'<p class="disc-lead">{esc(enters or r.get("note") or description)}</p>'
            f'<div class="disc-badges">'
            f'<span class="disc-badge is-tide">{esc(region)}</span>'
            f'<span class="disc-badge">{len(r.get("runs") or [])} runs</span>'
            f'<span class="disc-badge">{len(gauges)} USGS gauge{"s" if len(gauges) != 1 else ""}</span>'
            f"</div>"
            f'<div class="disc-actions">'
            f'<a class="disc-btn primary" href="../../map.html?activity=rivers&amp;spot=water:{esc(rid)}">Open on Chart</a>'
            f'<a class="disc-btn" href="../../book.html#ch-rivers">Field Book: Rivers &amp; Runs</a>'
            f"</div></section>"
            f'<dl class="disc-grid">'
            f'<div class="disc-fact"><dt>Water type</dt><dd>Freshwater river</dd></div>'
            f'<div class="disc-fact"><dt>Species noted</dt><dd>{esc(", ".join(sp_list) or "Check WDFW")}</dd></div>'
            f'<div class="disc-fact"><dt>Outlet / confluence</dt><dd>{esc(enters or "See map")}</dd></div>'
            f'<div class="disc-fact"><dt>Data checked</dt><dd>{esc(as_of or "See sources")}</dd></div>'
            f"</dl>"
            f"{runs_html}{gauges_html}"
            f'<section class="disc-sec"><h2>Rules &amp; Sources</h2>{render_sources_list(sources, retired)}</section>'
        )

        dataset_ld: dict[str, Any] = {
            "@type": "Dataset",
            "name": f"{name} typical run calendar and USGS gauges",
            "description": description,
            "url": f"{base_url}/rivers/{rid}/",
            "isAccessibleForFree": True,
        }
        if as_of:
            dataset_ld["dateModified"] = as_of

        page_html = render_page(
            base_url=base_url,
            rel_url_path=f"rivers/{rid}",
            title=f"{name} Fishing, Run Timing & USGS Gauges",
            description=description,
            og_image_rel="og/default.png",
            og_image_alt=f"Salish Tides river profile card for {name}",
            breadcrumbs=[("Home", "../../"), ("Book: Rivers", "../../book.html#ch-rivers"), (name, None)],
            json_ld_nodes=[dataset_ld],
            body_html=body,
            nav_current="book",
            modified_date=as_of,
        )
        writer.write_text(SITE_DIR / "rivers" / rid / "index.html", page_html)
        sitemap_entries.append((f"rivers/{rid}/", as_of))

    return sitemap_entries


def camping_guide(lake_files: list[str], retired: dict[str, str | None]) -> dict[str, dict[str, str]]:
    """The public lake profiles and interactive cards use the same validated links."""
    from urllib.parse import urlsplit

    data = json.loads((DATA_DIR / "lake_camping.json").read_text(encoding="utf-8"))
    by_id = data["lakes"]
    if set(by_id) != {Path(lf).stem for lf in lake_files}:
        raise ValueError("Check camping coverage when adding or removing lake profiles")
    updated = esc(data["checked_on"])
    result = {}
    for lf in lake_files:
        key = Path(lf).stem
        lake = load_json(Path(lf), {})
        seen = set()
        rows = []
        for site in by_id[key]:
            name = site["name"].strip()
            description = site["description"].strip()
            if not name or not description or name.casefold() in seen:
                raise ValueError(f"Empty or duplicated campground at {key}")
            seen.add(name.casefold())
            for url in [site["url"]] + ([site["booking"]] if site.get("booking") else []):
                parsed = urlsplit(url)
                if parsed.scheme != "https" or not parsed.hostname or parsed.username or safe_url(url, retired) != url:
                    raise ValueError(f"Invalid or retired campground link for {key} / {name}")
            more = ext_link(site["booking"], "WA reservations" if site["booking"].startswith("https://washington.goingtocamp.com/") else "Reservations", retired) if site.get("booking") else ""
            rows.append('<li><strong>' + ext_link(site["url"], name, retired) +
                        '</strong><p>' + esc(description) + '</p>' + more + '</li>')
        listing = '<ul class="camp-sites">' + "".join(rows) + '</ul>' if rows else (
            '<p>We haven’t verified a nearby campground. Check with the land manager before staying overnight.</p>')
        result[key] = {"name": lake.get("name") or key.replace("-", " ").title(),
                       "html": listing + f'<small>Checked {updated}. Confirm dates, fees and availability with the operator.</small>'}
    return result


def build_lakes(
    writer: IncrementalWriter,
    base_url: str,
    waters: list[dict[str, Any]],
    retired: dict[str, str | None],
) -> list[tuple[str, str | None]]:
    water_ids = {w["id"] for w in waters}
    lake_files = sorted(glob.glob(str(DATA_DIR / "lake_recon" / "*.json")))
    camping = camping_guide(lake_files, retired)
    js = "// Generated by scripts/build_discovery.py from data/lake_camping.json\n"
    js += "window.SalishCampData = " + json.dumps(camping, ensure_ascii=True, separators=(",", ":")) + ";\n"
    writer.write_text(SITE_DIR / "lake-camping.js", js)
    sitemap_entries: list[tuple[str, str | None]] = []

    for lf in lake_files:
        d = load_json(Path(lf), {}) or {}
        lid = d.get("lake") or Path(lf).stem
        name = d.get("name") or lid.replace("-", " ").title()
        county = d.get("county") or ""
        acres = d.get("acres")
        species = d.get("species_present") or []
        spots = d.get("spots") or []
        gaps = d.get("gaps") or []
        notes = d.get("notes") or ""
        if isinstance(notes, list):
            notes_text = " ".join(str(x) for x in notes)
        else:
            notes_text = str(notes)

        checked_dates = [parse_iso_date(s.get("checked_on")) for s in spots if isinstance(s, dict)]
        as_of = max([x for x in checked_dates if x], default=None)

        description = (
            f"{name}{' (' + county + ' County)' if county else ''} fishing profile: "
            f"{len(spots)} mapped access spot{'s' if len(spots) != 1 else ''}, "
            f"species present ({', '.join(str(x) for x in species[:4]) or 'check WDFW'}), and source records."
        )

        # Facts grid
        facts = [
            f'<div class="disc-fact"><dt>Water type</dt><dd>Freshwater lake / reservoir</dd></div>',
            f'<div class="disc-fact"><dt>County</dt><dd>{esc(county or "Washington")}</dd></div>',
        ]
        if acres:
            facts.append(f'<div class="disc-fact"><dt>Surface area</dt><dd>{float(acres):,.1f} acres</dd></div>')
        facts.append(f'<div class="disc-fact"><dt>Access spots</dt><dd>{len(spots)}</dd></div>')

        # Key facts dict if present
        kf_html = ""
        if isinstance(d.get("facts"), dict) and d["facts"]:
            rows = "".join(
                f"<tr><th>{esc(k.replace('_', ' ').title())}</th><td>{esc(v if not isinstance(v, (dict, list)) else json.dumps(v, ensure_ascii=False))}</td></tr>"
                for k, v in d["facts"].items()
            )
            kf_html = f'<section class="disc-sec"><h2>Lake Facts</h2><div class="disc-table-wrap"><table class="disc-table"><tbody>{rows}</tbody></table></div></section>'

        # Species badges
        sp_html = ""
        if species:
            badges = "".join(f'<span class="disc-badge">{esc(sp)}</span>' for sp in species)
            sp_note = f'<p>{esc(d["species_note"])}</p>' if d.get("species_note") else ""
            sp_html = f'<section class="disc-sec"><h2>Species Reported</h2><div class="disc-badges">{badges}</div>{sp_note}</section>'

        # Access spots table
        spot_rows = []
        for s in spots:
            if not isinstance(s, dict):
                continue
            spot_rows.append(
                f'<tr><td><strong>{esc(s.get("name", "Access"))}</strong></td>'
                f'<td>{esc(str(s.get("type", "")).replace("-", " ").title())}</td>'
                f'<td>{esc(s.get("access") or "Verify access on site.")}</td>'
                f'<td>{ext_link(s.get("source_url"), "Record", retired)}</td>'
                f'<td>{esc(parse_iso_date(s.get("checked_on")) or "")}</td></tr>'
            )
        spots_html = (
            '<section class="disc-sec"><h2>Access Spots &amp; Launches</h2>'
            '<div class="disc-table-wrap"><table class="disc-table"><thead><tr><th>Spot</th><th>Type</th><th>Access notes</th><th>Source</th><th>Checked</th></tr></thead>'
            f'<tbody>{"".join(spot_rows)}</tbody></table></div></section>'
            if spot_rows
            else ""
        )

        # Notes / intel / tribal / gaps
        notes_blocks = []
        if d.get("tribal"):
            notes_blocks.append(f'<div class="disc-callout warn"><strong>Tribal / jurisdiction note:</strong> {esc(d["tribal"])}</div>')
        if notes_text.strip():
            notes_blocks.append(f"<p>{esc(notes_text)}</p>")
        if d.get("dam_count_note"):
            notes_blocks.append(f'<p><strong>Fish count / dam note:</strong> {esc(d["dam_count_note"])}</p>')
        if gaps:
            g_li = "".join(f"<li>{esc(g)}</li>" for g in gaps)
            notes_blocks.append(f"<h3>Known Data Gaps</h3><ul>{g_li}</ul>")
        notes_html = f'<section class="disc-sec"><h2>Field Notes &amp; Gaps</h2>{"".join(notes_blocks)}</section>' if notes_blocks else ""

        sources = list(d.get("sources") or [])
        sources.append({"title": "WDFW Sport Fishing Regulations", "url": WDFW_RULES_URL})
        sources.append({"title": "WDFW Emergency Rules", "url": WDFW_EMERGENCY_URL})

        map_href = f"../../map.html?activity=rivers&spot=water:{lid}" if lid in water_ids else "../../map.html?activity=rivers"
        if lid in {"potholes-reservoir"}:
            map_href = f"../../map.html?activity=rivers&water=fresh&area={lid}"
        body = (
            f'<section class="disc-hero">'
            f'<p class="disc-eyebrow">Lake Profile{" &middot; " + esc(county) + " County" if county else ""}</p>'
            f"<h1>{esc(name)}</h1>"
            f'<p class="disc-lead">{esc(description)}</p>'
            f'<div class="disc-actions">'
            f'<a class="disc-btn primary" href="{esc(map_href)}">Open on Chart</a>'
            f'<a class="disc-btn" href="#camping">Nearby camping</a>'
            f'<a class="disc-btn" href="../../book.html#ch-lakes">Field Book: Lakes Recon</a>'
            f"</div></section>"
            f'<dl class="disc-grid">{"".join(facts)}</dl>'
            f"{sp_html}{kf_html}"
            f'<section class="disc-sec" id="camping"><h2>Nearby camping</h2>{camping[lid]["html"]}</section>'
            f"{spots_html}{notes_html}"
            f'<section class="disc-sec"><h2>Sources &amp; Official Rules</h2>{render_sources_list(sources, retired)}</section>'
        )

        dataset_ld: dict[str, Any] = {
            "@type": "Dataset",
            "name": f"{name} freshwater lake fishing profile",
            "description": description,
            "url": f"{base_url}/lakes/{lid}/",
            "isAccessibleForFree": True,
        }
        if as_of:
            dataset_ld["dateModified"] = as_of

        page_html = render_page(
            base_url=base_url,
            rel_url_path=f"lakes/{lid}",
            title=f"{name} Fishing, Launches & Species",
            description=description,
            og_image_rel="og/default.png",
            og_image_alt=f"Salish Tides lake profile card for {name}",
            breadcrumbs=[("Home", "../../"), ("Book: Lakes", "../../book.html#ch-lakes"), (name, None)],
            json_ld_nodes=[dataset_ld],
            body_html=body,
            nav_current="book",
            modified_date=as_of,
        )
        writer.write_text(SITE_DIR / "lakes" / lid / "index.html", page_html)
        sitemap_entries.append((f"lakes/{lid}/", as_of))

    return sitemap_entries


def build_derbies(
    writer: IncrementalWriter,
    base_url: str,
    derbies: list[dict[str, Any]],
    retired: dict[str, str | None],
) -> list[tuple[str, str | None]]:
    sitemap_entries: list[tuple[str, str | None]] = []

    for d in sorted(derbies, key=lambda x: x["id"]):
        did = d["id"]
        name = d["name"]
        status = str(d.get("status") or "unknown")
        status_cls = "is-go" if "confirmed" in status.lower() else ("is-warn" if status.lower() == "past" else "is-tide")
        town = d.get("location_town") or "Washington"
        water = d.get("water_body") or ""
        dates_txt = d.get("dates") or "Dates not announced"
        checked = parse_iso_date(d.get("date_checked"))
        mas = parse_ma_list(d.get("wdfw_marine_area"))

        description = f"{name} ({town}): {status} — {dates_txt}. Target: {d.get('target_species') or 'Check organizer'}. Sourced derby details and official links."

        facts = [
            f'<div class="disc-fact"><dt>Status</dt><dd>{esc(status)}</dd></div>',
            f'<div class="disc-fact"><dt>Dates</dt><dd>{esc(dates_txt)}</dd></div>',
            f'<div class="disc-fact"><dt>Location</dt><dd>{esc(town)}{" — " + esc(water) if water else ""}</dd></div>',
            f'<div class="disc-fact"><dt>Organizer</dt><dd>{esc(d.get("organizer") or "See official site")}</dd></div>',
            f'<div class="disc-fact"><dt>Target species</dt><dd>{esc(d.get("target_species") or "See rules")}</dd></div>',
            f'<div class="disc-fact"><dt>Entry fee</dt><dd>{esc(d.get("entry_fee") or "Unconfirmed")}</dd></div>',
        ]
        if d.get("youth_or_family_division"):
            facts.append(f'<div class="disc-fact"><dt>Youth / family division</dt><dd>{esc(d["youth_or_family_division"])}</dd></div>')
        if d.get("weigh_in_location"):
            facts.append(f'<div class="disc-fact"><dt>Weigh-in</dt><dd>{esc(d["weigh_in_location"])}</dd></div>')

        extra_blocks = []
        if d.get("prizes"):
            extra_blocks.append(f'<section class="disc-sec"><h2>Prizes &amp; Divisions</h2><p>{esc(d["prizes"])}</p></section>')
        if d.get("status_note"):
            extra_blocks.append(f'<p class="disc-callout">{esc(d["status_note"])}</p>')
        if d.get("unconfirmed_fields"):
            uf = d["unconfirmed_fields"]
            uf_txt = ", ".join(str(x) for x in uf) if isinstance(uf, list) else str(uf)
            extra_blocks.append(f'<p class="disc-callout warn"><strong>Unconfirmed fields (verify with organizer):</strong> {esc(uf_txt)}</p>')
        if mas:
            ml = "".join(f'<li><a href="../../areas/ma-{esc(m)}/">Marine Area {esc(m)}</a></li>' for m in mas)
            extra_blocks.append(f'<section class="disc-sec"><h2>Marine Areas</h2><ul class="disc-links">{ml}</ul></section>')

        off_links = []
        if d.get("official_website"):
            off_links.append(f'<li>{ext_link(d["official_website"], "Official website", retired)}</li>')
        if d.get("ticket_registration_url"):
            off_links.append(f'<li>{ext_link(d["ticket_registration_url"], "Registration / tickets", retired)}</li>')
        off_links.append(f'<li>{ext_link(WDFW_EMERGENCY_URL, "WDFW emergency rules", retired)}</li>')

        map_href = f"../../map.html?area=ma-{mas[0]}" if mas else "../../map.html"
        body = (
            f'<section class="disc-hero">'
            f'<p class="disc-eyebrow">Fishing Derby &middot; {esc(d.get("category") or "Event")}</p>'
            f"<h1>{esc(name)}</h1>"
            f'<p class="disc-lead">{esc(dates_txt)} &middot; {esc(town)}</p>'
            f'<div class="disc-badges"><span class="disc-badge {status_cls}">{esc(status)}</span>'
            + (f'<span class="disc-badge">Checked {esc(checked)}</span>' if checked else "")
            + f"</div>"
            f'<div class="disc-actions">'
            f'<a class="disc-btn primary" href="{esc(map_href)}">Open on Chart</a>'
            f'<a class="disc-btn" href="../../book.html#ch-events">Field Book: Events</a>'
            f'<a class="disc-btn" href="../../derbies.html">All Derbies</a>'
            f"</div></section>"
            f'<dl class="disc-grid">{"".join(facts)}</dl>'
            f'{"".join(extra_blocks)}'
            f'<section class="disc-sec"><h2>Official Links &amp; Sources</h2>'
            f'<ul class="disc-links">{"".join(off_links)}</ul>'
            f'{render_sources_list(d.get("sources") or [], retired)}</section>'
        )

        # Event JSON-LD (only attach ISO startDate/endDate when confirmed & unambiguous)
        start_iso, end_iso = parse_derby_iso_dates(d.get("dates"), status)
        event_ld: dict[str, Any] = {
            "@type": "Event",
            "name": name,
            "description": description,
            "url": f"{base_url}/events/{did}/",
            "location": {
                "@type": "Place",
                "name": f"{water}, {town}" if water else town,
                "address": {"@type": "PostalAddress", "addressLocality": town, "addressRegion": "WA", "addressCountry": "US"},
            },
        }
        if d.get("organizer"):
            event_ld["organizer"] = {"@type": "Organization", "name": d["organizer"]}
        if start_iso:
            event_ld["startDate"] = start_iso
            event_ld["eventStatus"] = "https://schema.org/EventScheduled"
            if end_iso:
                event_ld["endDate"] = end_iso
        elif status.lower() == "past":
            event_ld["eventStatus"] = "https://schema.org/EventCompleted"

        page_html = render_page(
            base_url=base_url,
            rel_url_path=f"events/{did}",
            title=f"{name} — Washington Fishing Derby",
            description=description,
            og_image_rel=f"og/area-{mas[0]}.png" if mas and mas[0] in {"1", "2", "2-1", "2-2", "3", "4", "5", "6", "7", "8-1", "8-2", "9", "10", "11", "12", "13"} else "og/default.png",
            og_image_alt=f"Salish Tides event card for {name}",
            breadcrumbs=[("Home", "../../"), ("Derbies", "../../derbies.html"), (name, None)],
            json_ld_nodes=[event_ld],
            body_html=body,
            nav_current="book",
            modified_date=checked,
        )
        writer.write_text(SITE_DIR / "events" / did / "index.html", page_html)
        sitemap_entries.append((f"events/{did}/", checked))

    return sitemap_entries


def build_topics(
    writer: IncrementalWriter,
    base_url: str,
    retired: dict[str, str | None],
) -> tuple[list[tuple[str, str | None]], int]:
    """Read site/data/book_topics.json when present; gracefully skip if missing."""
    path = SITE_DATA_DIR / "book_topics.json"
    if not path.exists():
        return [], 0
    raw = load_json(path, [])
    if isinstance(raw, dict):
        topics = raw.get("topics") or raw.get("items") or []
    elif isinstance(raw, list):
        topics = raw
    else:
        topics = []

    sitemap_entries: list[tuple[str, str | None]] = []
    for t in sorted(topics, key=lambda x: str(x.get("id", ""))):
        if not isinstance(t, dict) or not t.get("id") or not t.get("title"):
            continue
        tid = slugify(str(t["id"]))
        title = str(t["title"])
        chapter = str(t.get("chapter") or "Guide")
        chapter_label = str(t.get("chapter_label") or chapter)
        lead = str(t.get("lead") or "")
        edition = parse_iso_date(t.get("edition_date"))
        keywords = [str(k) for k in (t.get("keywords") or [])]
        quick_facts = [qf for qf in (t.get("quick_facts") or []) if isinstance(qf, dict) and qf.get("label")]
        description = lead or f"{title} — plain-English Washington fishing reference from the Salish Tides Field Book."

        qf_html = ""
        if quick_facts:
            qf_cards = "".join(
                f'<div class="disc-fact"><dt>{esc(qf["label"])}</dt><dd>{esc(qf.get("value", ""))}</dd></div>'
                for qf in quick_facts
            )
            qf_html = f'<dl class="disc-grid">{qf_cards}</dl>'

        sections_html = []
        for sec in t.get("sections") or []:
            if isinstance(sec, dict):
                sh = sec.get("heading") or sec.get("title") or ""
                sb = sec.get("body") or sec.get("text") or ""
                bullets = sec.get("bullets") or sec.get("items") or []
                part = f"<h2>{esc(sh)}</h2>" if sh else ""
                if isinstance(sb, list):
                    part += "".join(f"<p>{esc(p)}</p>" for p in sb)
                elif sb:
                    part += f"<p>{esc(sb)}</p>"
                if bullets:
                    part += "<ul>" + "".join(f"<li>{esc(b)}</li>" for b in bullets) + "</ul>"
                sections_html.append(f'<section class="disc-sec">{part}</section>')
            elif isinstance(sec, str):
                sections_html.append(f'<section class="disc-sec"><p>{esc(sec)}</p></section>')

        on_water = t.get("on_water_note")
        on_water_html = f'<div class="disc-callout"><strong>On the water:</strong> {esc(on_water)}</div>' if on_water else ""

        rules_links = t.get("rules_links") or []
        rl_items = []
        for rl in rules_links:
            if isinstance(rl, dict) and rl.get("url"):
                rl_items.append(f'<li>{ext_link(rl["url"], rl.get("label") or rl["url"], retired)}</li>')
            elif isinstance(rl, str):
                rl_items.append(f'<li>{ext_link(rl, rl, retired)}</li>')
        rl_items.append(f'<li>{ext_link(WDFW_EMERGENCY_URL, "WDFW emergency rules", retired)}</li>')

        if chapter.startswith("ch-"):
            chapter_anchor = f"#{chapter}"
        else:
            chapter_anchor = {
                "01": "#ch-salt", "salt": "#ch-salt", "puget sound": "#ch-salt",
                "02": "#ch-coast", "coast": "#ch-coast",
                "03": "#ch-rivers", "rivers": "#ch-rivers",
                "04": "#ch-lakes", "lakes": "#ch-lakes",
                "05": "#ch-species", "species": "#ch-species",
                "06": "#ch-rigs", "rigs": "#ch-rigs",
            }.get(chapter.lower().strip(), "")

        body = (
            f'<section class="disc-hero">'
            f'<p class="disc-eyebrow">Field Book &middot; {esc(chapter_label)}</p>'
            f"<h1>{esc(title)}</h1>"
            f'<p class="disc-lead">{esc(lead)}</p>'
            + (f'<div class="disc-badges"><span class="disc-badge is-tide">Guide edition {esc(edition)}</span></div>' if edition else "")
            + f'<div class="disc-actions">'
            f'<a class="disc-btn primary" href="../../book.html#topic-{esc(tid)}">Read in Field Book</a>'
            f'<a class="disc-btn" href="../../map.html">Open Live Chart</a>'
            f"</div></section>"
            f'{qf_html}{"".join(sections_html)}{on_water_html}'
            f'<section class="disc-sec"><h2>Official Rules &amp; Sources</h2>'
            f'<ul class="disc-links">{"".join(rl_items)}</ul>'
            f'{render_sources_list(t.get("sources") or [], retired)}</section>'
        )

        article_ld: dict[str, Any] = {
            "@type": "Article",
            "headline": title,
            "description": description,
            "mainEntityOfPage": f"{base_url}/topics/{tid}/",
            "url": f"{base_url}/topics/{tid}/",
            "image": f"{base_url}/og/book.png",
            "author": {"@type": "Organization", "name": "Salish Tides"},
            "publisher": {"@type": "Organization", "name": "Salish Tides", "url": f"{base_url}/"},
        }
        if edition:
            article_ld["dateModified"] = edition
        if keywords:
            article_ld["keywords"] = ", ".join(keywords)

        page_html = render_page(
            base_url=base_url,
            rel_url_path=f"topics/{tid}",
            title=title,
            description=description,
            og_image_rel="og/book.png",
            og_image_alt=f"Salish Tides Field Book topic card for {title}",
            og_type="article",
            breadcrumbs=[("Home", "../../"), ("Field Book", "../../book.html"), (title, None)],
            json_ld_nodes=[article_ld],
            body_html=body,
            nav_current="book",
            modified_date=edition,
        )
        writer.write_text(SITE_DIR / "topics" / tid / "index.html", page_html)
        sitemap_entries.append((f"topics/{tid}/", edition))

    return sitemap_entries, len(sitemap_entries)


def build_robots_and_sitemap(
    writer: IncrementalWriter,
    base_url: str,
    entries: list[tuple[str, str | None]],
) -> int:
    robots = f"User-agent: *\nAllow: /\n\nSitemap: {base_url}/sitemap.xml\n"
    writer.write_text(SITE_DIR / "robots.txt", robots)

    core_urls: list[tuple[str, str | None]] = [
        ("", None),
        ("map.html", None),
        ("book.html", None),
        ("community.html", None),
        ("my-water.html", None),
        ("derbies.html", None),
        ("charters.html", None),
        ("sponsors.html", None),
    ]
    all_entries = core_urls + sorted(entries, key=lambda x: x[0])
    seen: set[str] = set()
    lines = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">']
    count = 0
    for rel, lastmod in all_entries:
        loc = f"{base_url}/{rel}" if rel else f"{base_url}/"
        if loc in seen:
            continue
        seen.add(loc)
        if lastmod:
            lines.append(f"  <url><loc>{esc(loc)}</loc><lastmod>{esc(lastmod)}</lastmod></url>")
        else:
            lines.append(f"  <url><loc>{esc(loc)}</loc></url>")
        count += 1
    lines.append("</urlset>\n")
    writer.write_text(SITE_DIR / "sitemap.xml", "\n".join(lines))
    return count


def main() -> int:
    ap = argparse.ArgumentParser(description="Build Salish Tides discovery pages, OG cards, robots.txt, and sitemap.xml.")
    ap.add_argument("--base-url", default=os.environ.get("SALISH_BASE_URL", DEFAULT_BASE_URL), help="Public site base URL (no trailing slash)")
    ap.add_argument("--force", action="store_true", help="Rebuild all outputs ignoring the incremental manifest")
    args = ap.parse_args()

    base_url = args.base_url.rstrip("/")
    writer = IncrementalWriter(force=args.force)
    retired = load_retired_urls()

    hotspots = (load_json(SITE_DATA_DIR / "hotspots.json", {}) or {}).get("spots", [])
    ma_geo = load_json(SITE_DATA_DIR / "marine_areas.geojson", {}) or {}
    ma_names = {str(f["properties"]["area"]): f["properties"]["name"] for f in ma_geo.get("features", [])}
    ma_csv: dict[str, dict[str, str]] = {}
    with (DATA_DIR / "marine_areas.csv").open(encoding="utf-8") as fh:
        for row in csv.DictReader(fh):
            ma_csv[row["area_id"].strip()] = row

    places = (load_json(SITE_DATA_DIR / "places.geojson", {}) or {}).get("features", [])
    launch_details = (load_json(SITE_DATA_DIR / "launch_details.json", {}) or {}).get("launches", {})
    towns = (load_json(SITE_DATA_DIR / "wa_places_index.json", {}) or {}).get("t", [])
    waters = (load_json(SITE_DATA_DIR / "waters.json", {}) or {}).get("waters", [])
    derbies = load_json(SITE_DATA_DIR / "derbies" / "derbies.json", []) or []

    gauges_by_water: dict[str, list[dict[str, str]]] = {}
    with (DATA_DIR / "river_gauges.csv").open(encoding="utf-8") as fh:
        for row in csv.DictReader(fh):
            gauges_by_water.setdefault(row["water_id"].strip(), []).append(row)

    core_pngs = build_core_og(writer)
    spot_entries, spot_pngs = build_spots(writer, base_url, hotspots, retired, ma_names)
    area_entries, area_pngs = build_marine_areas(writer, base_url, ma_geo, ma_csv, hotspots, places, derbies, retired)
    access_entries = build_access_pages(writer, base_url, places, launch_details, towns, hotspots, retired)
    river_entries = build_rivers(writer, base_url, waters, gauges_by_water, retired)
    lake_entries = build_lakes(writer, base_url, waters, retired)
    derby_entries = build_derbies(writer, base_url, derbies, retired)
    topic_entries, topic_count = build_topics(writer, base_url, retired)

    all_page_entries = spot_entries + area_entries + access_entries + river_entries + lake_entries + derby_entries + topic_entries
    sitemap_count = build_robots_and_sitemap(writer, base_url, all_page_entries)
    writer.save_manifest()

    backend = "Pillow (Fraunces/Inter)" if HAS_PIL else "pure-Python zlib PNG fallback"
    print(
        f"build_discovery: backend={backend} base_url={base_url}\n"
        f"  pages: spots={len(spot_entries)} areas={len(area_entries)} access={len(access_entries)} "
        f"rivers={len(river_entries)} lakes={len(lake_entries)} events={len(derby_entries)} topics={topic_count} "
        f"(total={len(all_page_entries)})\n"
        f"  og_pngs: core={core_pngs} spots={spot_pngs} areas={area_pngs} (total={core_pngs + spot_pngs + area_pngs})\n"
        f"  sitemap_urls: {sitemap_count}\n"
        f"  incremental: written={writer.written} skipped={writer.skipped}"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
