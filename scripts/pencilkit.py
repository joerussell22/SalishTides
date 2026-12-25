#!/usr/bin/env python3
"""Colored-pencil-on-blackboard SVG drawing kit for SalishTides (DESIGN.md §25.10).

Reference style: Joe's Blackboard Blueprint colored-pencil art
(07_Colored_Pencil_Flasher_Hoochie_Rig_Reference.jpg,
 08_Real_Chart_Troll_Tracks_and_Recon_Callout_V3.jpg,
 01_Puget_Sound_11in_Flasher_Hoochie_Rig.jpg,
 02_Downrigger_Flasher_Spread_Depth_Profile.jpg).

Constraints honored:
- Uses ONLY SVG elements/attributes preserved by site/rigs.js sanitizer
  (svg, g, path, line, circle, rect, ellipse, polyline, polygon, text, tspan,
   defs, marker, linearGradient, stop, clipPath, use, title).
  No <filter>, no <radialGradient>, no <pattern>.
- Every <text> / <tspan> is >= 12 px (phone readability floor).
- Fixed §25.10 object colors:
    slate board   #0F1622
    chalk line    #F1F5F9
    flasher/dodg  holographic silver + prism facets
    hoochie/squid coral pink #FB7185
    hooks/swivel/beads/clips  gold #FBBF24
    water/current cyan #22D3EE
    fish/herring  pencil grey-green #7C9082
    motion/warn   amber #F59E0B
"""
import math
import random

# ---- Palette (DESIGN.md §25.10) ----
BG = "#0F1622"
BG_HI = "#162030"
BG_LO = "#0B111B"
CHALK = "#F1F5F9"
CHALK_SOFT = "#CBD5E1"
CHALK_MUTED = "#94A3B8"
GOLD = "#FBBF24"
GOLD_HI = "#FEF3C7"
GOLD_LO = "#B45309"
CORAL = "#FB7185"
CORAL_HI = "#FDA4AF"
CORAL_LO = "#BE123C"
MINT = "#A7F3D0"
CYAN = "#22D3EE"
CYAN_LO = "#0E7490"
AMBER = "#F59E0B"
RED = "#EF4444"
FISH_TOP = "#5B7366"
FISH_MID = "#7C9082"
FISH_BELLY = "#D1D9D4"
LEAD_HI = "#94A3B8"
LEAD_MID = "#64748B"
LEAD_LO = "#334155"
SILVER_HI = "#F8FAFC"
SILVER_MID = "#CBD5E1"
SILVER_LO = "#64748B"

FONT = "Inter, system-ui, -apple-system, 'Segoe UI', sans-serif"
W = 360


def f(v):
    s = f"{v:.1f}"
    return s[:-2] if s.endswith(".0") else s


def esc(s):
    return str(s).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def defs_block(pfx):
    """Shared gradients & markers for one SVG, namespaced by `pfx`."""
    return f"""<defs>
<linearGradient id="{pfx}-bg" x1="0" y1="0" x2="0" y2="1">
  <stop offset="0%" stop-color="{BG_HI}"/>
  <stop offset="50%" stop-color="{BG}"/>
  <stop offset="100%" stop-color="{BG_LO}"/>
</linearGradient>
<linearGradient id="{pfx}-water" x1="0" y1="0" x2="0" y2="1">
  <stop offset="0%" stop-color="{CYAN}" stop-opacity="0.16"/>
  <stop offset="55%" stop-color="{CYAN}" stop-opacity="0.06"/>
  <stop offset="100%" stop-color="{CYAN_LO}" stop-opacity="0.12"/>
</linearGradient>
<linearGradient id="{pfx}-silver" x1="0" y1="0" x2="0.2" y2="1">
  <stop offset="0%" stop-color="{SILVER_HI}"/>
  <stop offset="35%" stop-color="{SILVER_MID}"/>
  <stop offset="75%" stop-color="{SILVER_LO}"/>
  <stop offset="100%" stop-color="{SILVER_MID}"/>
</linearGradient>
<linearGradient id="{pfx}-gold" x1="0" y1="0" x2="0" y2="1">
  <stop offset="0%" stop-color="{GOLD_HI}"/>
  <stop offset="40%" stop-color="{GOLD}"/>
  <stop offset="100%" stop-color="{GOLD_LO}"/>
</linearGradient>
<linearGradient id="{pfx}-coral" x1="0" y1="0" x2="0" y2="1">
  <stop offset="0%" stop-color="{CORAL_HI}"/>
  <stop offset="45%" stop-color="{CORAL}"/>
  <stop offset="85%" stop-color="{MINT}" stop-opacity="0.75"/>
  <stop offset="100%" stop-color="{CORAL_LO}"/>
</linearGradient>
<linearGradient id="{pfx}-fish" x1="0" y1="0" x2="0" y2="1">
  <stop offset="0%" stop-color="{FISH_TOP}"/>
  <stop offset="42%" stop-color="{FISH_MID}"/>
  <stop offset="78%" stop-color="{FISH_BELLY}"/>
  <stop offset="100%" stop-color="#94A3B8"/>
</linearGradient>
<linearGradient id="{pfx}-lead" x1="0" y1="0" x2="0.3" y2="1">
  <stop offset="0%" stop-color="{LEAD_HI}"/>
  <stop offset="45%" stop-color="{LEAD_MID}"/>
  <stop offset="100%" stop-color="{LEAD_LO}"/>
</linearGradient>
<linearGradient id="{pfx}-boat" x1="0" y1="0" x2="0" y2="1">
  <stop offset="0%" stop-color="#CBD5E1" stop-opacity="0.28"/>
  <stop offset="100%" stop-color="#475569" stop-opacity="0.18"/>
</linearGradient>
<marker id="{pfx}-ar-amber" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
  <path d="M1 1.5 L8.5 5 L1 8.5" fill="none" stroke="{AMBER}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
</marker>
<marker id="{pfx}-ar-cyan" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
  <path d="M1 1.5 L8.5 5 L1 8.5" fill="none" stroke="{CYAN}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
</marker>
<marker id="{pfx}-ar-chalk" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
  <path d="M1 1.5 L8.5 5 L1 8.5" fill="none" stroke="{CHALK_SOFT}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
</marker>
</defs>"""


def blackboard(pfx, h, frame=True, seed=7):
    """Matte blackboard slate background with subtle chalk dust & hairline blueprint frame."""
    out = [f'<rect x="0" y="0" width="{W}" height="{h}" rx="6" fill="url(#{pfx}-bg)"/>']
    # Subtle chalk-dust grain (deterministic, lightweight)
    rnd = random.Random(seed)
    dust = []
    for _ in range(28):
        x = rnd.uniform(10, W - 10)
        y = rnd.uniform(10, h - 10)
        r = rnd.uniform(0.5, 1.1)
        op = rnd.uniform(0.05, 0.14)
        dust.append(f'<circle cx="{f(x)}" cy="{f(y)}" r="{f(r)}" fill="{CHALK}" opacity="{op:.2f}"/>')
    # Faint diagonal chalk smudge streaks
    for _ in range(4):
        x1 = rnd.uniform(12, W * 0.5)
        y1 = rnd.uniform(20, h - 20)
        dx = rnd.uniform(50, 140)
        dy = rnd.uniform(-16, 16)
        dust.append(f'<path d="M{f(x1)} {f(y1)} L{f(x1+dx)} {f(y1+dy)}" stroke="{CHALK}" stroke-width="6" stroke-linecap="round" opacity="0.025"/>')
    out.append(f'<g>{"".join(dust)}</g>')
    if frame:
        # Outer chalk hairline + inner warm-gold technical hairline + corner ticks (like 07_ref.png)
        out.append(f'<rect x="5" y="5" width="{W-10}" height="{h-10}" rx="3" fill="none" stroke="{CHALK}" stroke-width="0.7" opacity="0.22"/>')
        out.append(f'<rect x="8.5" y="8.5" width="{W-17}" height="{h-17}" rx="2" fill="none" stroke="{GOLD}" stroke-width="0.6" opacity="0.28"/>')
        # Corner registration ticks
        ticks = (
            f"M2 5 L8 5 M5 2 L5 8 "
            f"M{W-8} 5 L{W-2} 5 M{W-5} 2 L{W-5} 8 "
            f"M2 {h-5} L8 {h-5} M5 {h-8} L5 {h-2} "
            f"M{W-8} {h-5} L{W-2} {h-5} M{W-5} {h-8} L{W-5} {h-2}"
        )
        out.append(f'<path d="{ticks}" stroke="{CHALK}" stroke-width="0.8" opacity="0.35"/>')
    return "".join(out)


def header(title, subtitle=None, y=26):
    """Gold small-caps title header with subtle chalk underline (like 07_ref.png)."""
    s = (f'<text x="{W/2:.0f}" y="{y}" font-family="{FONT}" font-size="13" font-weight="700" '
         f'fill="{GOLD}" text-anchor="middle" letter-spacing="0.06em">{esc(title.upper())}</text>')
    s += f'<line x1="22" y1="{y+6}" x2="{W-22}" y2="{y+6}" stroke="{GOLD}" stroke-width="0.7" opacity="0.45"/>'
    if subtitle:
        s += (f'<text x="{W/2:.0f}" y="{y+20}" font-family="{FONT}" font-size="12" font-weight="500" '
              f'fill="{CHALK_SOFT}" text-anchor="middle" letter-spacing="0.04em">{esc(subtitle.upper())}</text>')
    return s


def step_header(n, title):
    """Step badge + uppercase chalk title."""
    return (
        f'<circle cx="24" cy="24" r="11" fill="{GOLD}" fill-opacity="0.16" stroke="{GOLD}" stroke-width="1.5"/>'
        f'<text x="24" y="28.5" font-family="{FONT}" font-size="12" font-weight="700" fill="{GOLD}" text-anchor="middle">{n}</text>'
        f'<text x="42" y="28.5" font-family="{FONT}" font-size="12.5" font-weight="700" fill="{CHALK}" letter-spacing="0.04em">{esc(title.upper())}</text>'
        f'<line x1="16" y1="40" x2="{W-16}" y2="40" stroke="{CHALK}" stroke-width="0.7" opacity="0.2"/>'
    )


def txt(x, y, s, size=12, color=CHALK, anchor="start", weight=600, spacing=0.04, upper=False):
    """Text primitive enforcing the >=12px phone floor."""
    size = max(12, size)
    if upper:
        s = s.upper()
    sp = f' letter-spacing="{spacing}em"' if spacing else ""
    return (f'<text x="{f(x)}" y="{f(y)}" font-family="{FONT}" font-size="{size}" '
            f'font-weight="{weight}" fill="{color}" text-anchor="{anchor}"{sp}>{esc(s)}</text>')


def callout(px, py, tx, ty, title, sub=None, anchor="start", color=CHALK, elbow=None):
    """Chalk-white technical callout with dot anchor, crisp 1px leader, and >=12px small-caps text."""
    parts = []
    if px is not None and py is not None:
        lx = tx - 4 if anchor == "start" else (tx + 4 if anchor == "end" else tx)
        ly = ty - 4
        if elbow:
            d = f"M{f(px)} {f(py)} L{f(elbow[0])} {f(elbow[1])} L{f(lx)} {f(ly)}"
        else:
            d = f"M{f(px)} {f(py)} L{f(lx)} {f(ly)}"
        parts.append(f'<path d="{d}" fill="none" stroke="{CHALK_SOFT}" stroke-width="0.9" stroke-linecap="round" stroke-linejoin="round" opacity="0.85"/>')
        parts.append(f'<circle cx="{f(px)}" cy="{f(py)}" r="2" fill="{CHALK}"/>')
    parts.append(txt(tx, ty, title, size=12, color=color, anchor=anchor, weight=700, spacing=0.04, upper=True))
    if sub:
        lines = sub if isinstance(sub, (list, tuple)) else [sub]
        for i, ln in enumerate(lines):
            parts.append(txt(tx, ty + 14 * (i + 1), ln, size=12, color=CHALK_SOFT, anchor=anchor, weight=400, spacing=0.01, upper=False))
    return "".join(parts)


def dim_line(pfx, x1, y1, x2, y2, label_text, tx=None, ty=None, anchor="middle", color=CHALK_SOFT):
    """Technical dimension line with end ticks and centered label (>=12px)."""
    dx, dy = x2 - x1, y2 - y1
    L = math.hypot(dx, dy) or 1
    nx, ny = -dy / L * 5, dx / L * 5
    s = (f'<path d="M{f(x1)} {f(y1)} L{f(x2)} {f(y2)}" fill="none" stroke="{color}" stroke-width="1" '
         f'stroke-dasharray="3 3" marker-start="url(#{pfx}-ar-chalk)" marker-end="url(#{pfx}-ar-chalk)"/>'
         f'<path d="M{f(x1-nx)} {f(y1-ny)} L{f(x1+nx)} {f(y1+ny)} M{f(x2-nx)} {f(y2-ny)} L{f(x2+nx)} {f(y2+ny)}" '
         f'fill="none" stroke="{color}" stroke-width="1" opacity="0.85"/>')
    if tx is None:
        tx = (x1 + x2) / 2
    if ty is None:
        ty = (y1 + y2) / 2 - 7
    s += txt(tx, ty, label_text, size=12, color=CHALK, anchor=anchor, weight=600, spacing=0.03)
    return s


# ---- Water, seabed, target zone ----
def water_zone(pfx, y_surf, y_bot, x1=10, x2=W - 10, label_surface=True):
    """Cyan water wash + hand-sketched rippled surface line."""
    s = [f'<rect x="{x1}" y="{y_surf}" width="{x2-x1}" height="{y_bot-y_surf}" fill="url(#{pfx}-water)"/>']
    # Rippled chalk-cyan wave line
    pts = []
    x = x1
    step = 18
    i = 0
    while x < x2:
        nx = min(x2, x + step)
        mx = (x + nx) / 2
        amp = 2.2 if i % 2 == 0 else -1.8
        pts.append(f"Q{f(mx)} {f(y_surf+amp)} {f(nx)} {f(y_surf)}")
        x = nx
        i += 1
    s.append(f'<path d="M{x1} {f(y_surf)} {" ".join(pts)}" fill="none" stroke="{CYAN}" stroke-width="1.6" stroke-linecap="round"/>')
    # Secondary soft shimmer ripple just below surface
    s.append(f'<path d="M{x1+14} {f(y_surf+5)} Q{x1+60} {f(y_surf+3)} {x1+110} {f(y_surf+5)} M{x1+170} {f(y_surf+5)} Q{x1+230} {f(y_surf+7)} {x2-20} {f(y_surf+4)}" '
             f'fill="none" stroke="{CYAN}" stroke-width="0.9" opacity="0.4" stroke-linecap="round"/>')
    if label_surface:
        s.append(txt(x2 - 6, y_surf - 6, "SURFACE", size=12, color=CYAN, anchor="end", weight=600, spacing=0.06))
    return "".join(s)


def target_band(pfx, y1, y2, x1=12, x2=W - 12):
    """Cyan diagonally-hatched depth target zone (like 02_ref.png)."""
    cid = f"{pfx}-tz-{int(y1)}"
    lines = []
    for x in range(int(x1 - (y2 - y1)), int(x2 + 20), 9):
        lines.append(f"M{x} {f(y2)} L{x + (y2-y1):.1f} {f(y1)}")
    return (
        f'<defs><clipPath id="{cid}"><rect x="{x1}" y="{f(y1)}" width="{x2-x1}" height="{f(y2-y1)}"/></clipPath></defs>'
        f'<rect x="{x1}" y="{f(y1)}" width="{x2-x1}" height="{f(y2-y1)}" fill="{CYAN}" fill-opacity="0.08"/>'
        f'<path d="{" ".join(lines)}" clip-path="url(#{cid})" stroke="{CYAN}" stroke-width="0.8" opacity="0.22"/>'
        f'<line x1="{x1}" y1="{f(y1)}" x2="{x2}" y2="{f(y1)}" stroke="{CYAN}" stroke-width="1" stroke-dasharray="5 4" opacity="0.65"/>'
        f'<line x1="{x1}" y1="{f(y2)}" x2="{x2}" y2="{f(y2)}" stroke="{CYAN}" stroke-width="1" stroke-dasharray="5 4" opacity="0.65"/>'
    )


def seabed(y_top, y_bot, x1=10, x2=W - 10, seed=11):
    """Chalk-sketched seabed contour with colored-pencil hatch strokes & gravel specks."""
    rnd = random.Random(seed)
    pts = [(x1, y_top)]
    x = x1
    while x < x2:
        x = min(x2, x + 36)
        pts.append((x, y_top + rnd.uniform(-7, 7)))
    line_d = f"M{f(pts[0][0])} {f(pts[0][1])} " + " ".join(f"L{f(px)} {f(py)}" for px, py in pts[1:])
    fill_d = line_d + f" L{x2} {y_bot} L{x1} {y_bot} Z"
    s = [f'<path d="{fill_d}" fill="#64748B" fill-opacity="0.12"/>']
    s.append(f'<path d="{line_d}" fill="none" stroke="{CHALK_SOFT}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>')
    # Pencil hatch ticks along contour
    hatch = []
    for i in range(len(pts) - 1):
        px, py = pts[i]
        for k in range(3):
            hx = px + k * 11 + 4
            if hx < x2 - 4:
                hatch.append(f"M{f(hx)} {f(py+3)} L{f(hx-5)} {f(py+12)}")
    s.append(f'<path d="{" ".join(hatch)}" stroke="{CHALK_MUTED}" stroke-width="0.8" opacity="0.45"/>')
    return "".join(s)


# ---- Colored-pencil tackle components ----
def draw_swivel(pfx, x, y, angle=0, scale=1.0):
    """Gold ball-bearing swivel (like 07_ref.png)."""
    g = (
        f'<circle cx="3" cy="0" r="2.8" fill="none" stroke="{GOLD}" stroke-width="1.6"/>'
        f'<rect x="5.5" y="-3.4" width="9" height="6.8" rx="3" fill="url(#{pfx}-gold)" stroke="{CHALK}" stroke-width="1.1"/>'
        f'<line x1="7.5" y1="-1.5" x2="12.5" y2="-1.5" stroke="{GOLD_HI}" stroke-width="1" opacity="0.85"/>'
        f'<circle cx="17.2" cy="0" r="2.8" fill="none" stroke="{GOLD}" stroke-width="1.6"/>'
    )
    return f'<g transform="translate({f(x)} {f(y)}) rotate({f(angle)}) scale({f(scale)})">{g}</g>'


def draw_bead_chain(pfx, x, y, n=5, angle=0, scale=1.0):
    """Gold bead-chain swivel."""
    out = [f'<circle cx="2.5" cy="0" r="2.3" fill="none" stroke="{GOLD}" stroke-width="1.4"/>']
    out.append(f'<line x1="5" y1="0" x2="{5 + n*5.6:.1f}" y2="0" stroke="{GOLD_LO}" stroke-width="1.3"/>')
    for i in range(n):
        cx = 7.5 + i * 5.4
        out.append(f'<circle cx="{f(cx)}" cy="0" r="2.5" fill="url(#{pfx}-gold)" stroke="{CHALK}" stroke-width="0.8"/>')
        out.append(f'<circle cx="{f(cx-0.7)}" cy="-0.8" r="0.8" fill="{GOLD_HI}" opacity="0.9"/>')
    end_x = 7.5 + n * 5.4
    out.append(f'<circle cx="{f(end_x)}" cy="0" r="2.3" fill="none" stroke="{GOLD}" stroke-width="1.4"/>')
    return f'<g transform="translate({f(x)} {f(y)}) rotate({f(angle)}) scale({f(scale)})">{"".join(out)}</g>'


def draw_flasher(pfx, x, y, length=108, height=34, angle=0, cid_suffix="fl"):
    """Holographic silver Puget Sound salmon flasher with diamond prism tape (like 07_ref.png)."""
    L = length
    H = height / 2
    cid = f"{pfx}-{cid_suffix}"
    # Outer beveled blade shape with bent tail kick
    blade = (f"M6 {-H*0.72:.1f} L{L-10:.1f} {-H:.1f} Q{L:.1f} {-H:.1f} {L:.1f} {-H*0.55:.1f} "
             f"L{L:.1f} {H*0.55:.1f} Q{L:.1f} {H:.1f} {L-10:.1f} {H:.1f} "
             f"L6 {H*0.72:.1f} Q1 0 6 {-H*0.72:.1f} Z")
    # Inner holographic tape inset
    tx0, tx1 = 15, L - 14
    th0, th1 = H * 0.54, H * 0.72
    tape = f"M{tx0} {-th0:.1f} L{tx1:.1f} {-th1:.1f} L{tx1:.1f} {th1:.1f} L{tx0} {th0:.1f} Z"
    # Diamond prism facets clipped to tape
    palette = ["#F8FAFC", "#67E8F9", "#FDE047", "#FDA4AF", "#C4B5FD", "#CBD5E1", "#99F6E4"]
    facets = []
    dw, dh = 10.0, 9.0
    row = 0
    yy = -th1 - dh
    while yy < th1 + dh:
        xx = tx0 - dw + (dw / 2 if row % 2 else 0)
        col_i = row * 3
        while xx < tx1 + dw:
            c = palette[col_i % len(palette)]
            op = 0.35 + (col_i % 3) * 0.14
            pts = f"{xx:.1f},{yy-dh/2:.1f} {xx+dw/2:.1f},{yy:.1f} {xx:.1f},{yy+dh/2:.1f} {xx-dw/2:.1f},{yy:.1f}"
            facets.append(f'<polygon points="{pts}" fill="{c}" fill-opacity="{op:.2f}" stroke="{CHALK}" stroke-width="0.45" stroke-opacity="0.45"/>')
            xx += dw
            col_i += 1
        yy += dh * 0.72
        row += 1
    g = (
        f'<defs><clipPath id="{cid}"><path d="{tape}"/></clipPath></defs>'
        # Front & rear gold rings
        f'<circle cx="2" cy="0" r="2.8" fill="none" stroke="{GOLD}" stroke-width="1.6"/>'
        f'<circle cx="{L+3:.1f}" cy="0" r="2.8" fill="none" stroke="{GOLD}" stroke-width="1.6"/>'
        # Silver blade body
        f'<path d="{blade}" fill="url(#{pfx}-silver)" fill-opacity="0.88" stroke="{CHALK}" stroke-width="1.6" stroke-linejoin="round"/>'
        # Bent corner fin accent
        f'<path d="M{L-15:.1f} {-H:.1f} L{L-4:.1f} {-H-5:.1f} L{L:.1f} {-H*0.55:.1f}" fill="{SILVER_MID}" fill-opacity="0.45" stroke="{CHALK}" stroke-width="1.2" stroke-linejoin="round"/>'
        # Holographic diamond prism tape
        f'<g clip-path="url(#{cid})"><path d="{tape}" fill="#1E293B" fill-opacity="0.45"/>{"".join(facets)}</g>'
        f'<path d="{tape}" fill="none" stroke="{CHALK}" stroke-width="0.9" opacity="0.75"/>'
        # Chalk specular highlight along top bevel
        f'<path d="M10 {-H*0.56:.1f} L{L-14:.1f} {-H*0.82:.1f}" fill="none" stroke="{SILVER_HI}" stroke-width="1.3" stroke-linecap="round" opacity="0.8"/>'
    )
    return f'<g transform="translate({f(x)} {f(y)}) rotate({f(angle)})">{g}</g>'


def draw_dodger(pfx, x, y, length=68, height=22, angle=0, cid_suffix="dg"):
    """Holographic silver teardrop kokanee dodger (4-6 in) with prism facets."""
    L = length
    H = height / 2
    cid = f"{pfx}-{cid_suffix}"
    blade = (f"M4 0 C{L*0.18:.1f} {-H*1.05:.1f} {L*0.62:.1f} {-H*1.1:.1f} {L-4:.1f} 0 "
             f"C{L*0.62:.1f} {H*1.1:.1f} {L*0.18:.1f} {H*1.05:.1f} 4 0 Z")
    palette = ["#F8FAFC", "#67E8F9", "#FDE047", "#FDA4AF", "#C4B5FD"]
    facets = []
    for i in range(6):
        fx = 12 + i * (L - 24) / 5.5
        c = palette[i % len(palette)]
        pts = f"{fx:.1f},{-H*0.65:.1f} {fx+6:.1f},0 {fx:.1f},{H*0.65:.1f} {fx-6:.1f},0"
        facets.append(f'<polygon points="{pts}" fill="{c}" fill-opacity="0.45" stroke="{CHALK}" stroke-width="0.4" stroke-opacity="0.45"/>')
    g = (
        f'<defs><clipPath id="{cid}"><path d="{blade}"/></clipPath></defs>'
        f'<circle cx="1.5" cy="0" r="2.4" fill="none" stroke="{GOLD}" stroke-width="1.5"/>'
        f'<circle cx="{L-1:.1f}" cy="0" r="2.4" fill="none" stroke="{GOLD}" stroke-width="1.5"/>'
        f'<path d="{blade}" fill="url(#{pfx}-silver)" fill-opacity="0.86" stroke="{CHALK}" stroke-width="1.6"/>'
        f'<g clip-path="url(#{cid})">{"".join(facets)}</g>'
        f'<path d="M12 {-H*0.48:.1f} Q{L*0.5:.1f} {-H*0.72:.1f} {L-12:.1f} {-H*0.3:.1f}" fill="none" stroke="{SILVER_HI}" stroke-width="1.2" opacity="0.8"/>'
    )
    return f'<g transform="translate({f(x)} {f(y)}) rotate({f(angle)})">{g}</g>'


def draw_hook(pfx, x, y, angle=0, scale=1.0, snell=True, barbless=True):
    """Gold barbless octopus/J hook with warm snell wraps and specular gleam."""
    s = []
    if snell:
        # Golden snell wraps on shank
        for i in range(4):
            wx = 4 + i * 2.4
            s.append(f'<line x1="{wx:.1f}" y1="-2.2" x2="{wx+1.2:.1f}" y2="2.2" stroke="{AMBER}" stroke-width="1.6" stroke-linecap="round"/>')
    # Hook eye + shank + curve + barbless point
    s.append(f'<circle cx="1.5" cy="0" r="2.2" fill="none" stroke="{GOLD}" stroke-width="1.5"/>')
    s.append(f'<path d="M3.5 0 L15 0 Q23 0 23 6.5 Q23 13 15.5 13 L11.5 9.5" fill="none" stroke="{GOLD}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>')
    # Specular highlight
    s.append(f'<path d="M4.5 -0.6 L14.5 -0.6 Q21.5 -0.6 21.8 5.5" fill="none" stroke="{GOLD_HI}" stroke-width="0.9" stroke-linecap="round" opacity="0.85"/>')
    if not barbless:
        s.append(f'<path d="M13 10.8 L15.5 10.2" stroke="{GOLD}" stroke-width="1.2"/>')
    return f'<g transform="translate({f(x)} {f(y)}) rotate({f(angle)}) scale({f(scale)})">{"".join(s)}</g>'


def draw_hoochie(pfx, x, y, angle=0, scale=1.0, show_beads=True, show_hooks=True, bait=None):
    """Coral-pink translucent squid hoochie with flowing tentacles, gold glow beads, and tandem gold hooks (like 07_ref.png)."""
    s = []
    # Soft coral-pink bulbous squid head
    head = "M0 0 C2 -9 13 -11 26 -9.5 L31 -9.5 L31 9.5 L26 9.5 C13 11 2 9 0 0 Z"
    s.append(f'<path d="{head}" fill="url(#{pfx}-coral)" stroke="{CHALK}" stroke-width="1.4" stroke-linejoin="round"/>')
    # Soft chalk specular highlight on head
    s.append(f'<path d="M6 -5 C13 -7.5 21 -7 28 -6.5" fill="none" stroke="{SILVER_HI}" stroke-width="1.2" stroke-linecap="round" opacity="0.7"/>')
    # Subtle squid eye (coral-black-white)
    s.append(f'<circle cx="15" cy="-3.5" r="2.6" fill="{CHALK}" stroke="{BG}" stroke-width="0.8"/>')
    s.append(f'<circle cx="15.4" cy="-3.5" r="1.3" fill="{BG}"/>')
    s.append(f'<circle cx="14.6" cy="-4.1" r="0.5" fill="{CHALK}"/>')

    # Flowing coral & pearl-mint tentacles (back layer first)
    tentacles_back = [
        ("M31 -7 C42 -12 52 -15 64 -13", CORAL_HI, 2.0, 0.75),
        ("M31 7 C42 12 52 15 64 13", MINT, 2.0, 0.75),
        ("M31 -3 C44 -6 55 -10 68 -7", CORAL, 2.1, 0.85),
        ("M31 3 C44 6 55 10 68 7", CORAL_HI, 2.1, 0.85),
    ]
    for d, col, w, op in tentacles_back:
        s.append(f'<path d="{d}" fill="none" stroke="{col}" stroke-width="{w}" stroke-linecap="round" opacity="{op}"/>')

    # Gold spacer beads inside skirt (like 07_ref.png!)
    if show_beads:
        s.append(f'<line x1="28" y1="0" x2="58" y2="0" stroke="{CHALK_SOFT}" stroke-width="1.2"/>')
        for i in range(4):
            bx = 34 + i * 5.6
            s.append(f'<circle cx="{f(bx)}" cy="0" r="2.7" fill="url(#{pfx}-gold)" stroke="{GOLD_LO}" stroke-width="0.7"/>')
            s.append(f'<circle cx="{f(bx-0.8)}" cy="-0.8" r="0.8" fill="{GOLD_HI}"/>')

    # Foreground tentacles
    tentacles_front = [
        ("M31 -5.5 C43 -9 53 -6 66 -10", CORAL, 1.8, 0.9),
        ("M31 5.5 C43 9 53 6 66 10", CORAL, 1.8, 0.9),
        ("M31 -1 C41 -2 51 2 62 -2", CORAL_HI, 1.4, 0.75),
        ("M31 1.5 C41 3 51 -1 62 3", MINT, 1.4, 0.75),
    ]
    for d, col, w, op in tentacles_front:
        s.append(f'<path d="{d}" fill="none" stroke="{col}" stroke-width="{w}" stroke-linecap="round" opacity="{op}"/>')

    # Tandem gold barbless hooks
    if show_hooks:
        s.append(draw_hook(pfx, 56, 0, angle=6, scale=0.82, snell=True))
        s.append(f'<line x1="65" y1="0" x2="78" y2="0" stroke="{CHALK_SOFT}" stroke-width="1.2"/>')
        s.append(draw_hook(pfx, 76, 0, angle=-8, scale=0.82, snell=True))
        if bait == "corn":
            s.append(f'<ellipse cx="70" cy="6" rx="3.4" ry="4.2" fill="#FEF08A" stroke="{GOLD_LO}" stroke-width="0.8"/>')
            s.append(f'<ellipse cx="90" cy="4" rx="3.4" ry="4.2" fill="#FEF08A" stroke="{GOLD_LO}" stroke-width="0.8"/>')

    return f'<g transform="translate({f(x)} {f(y)}) rotate({f(angle)}) scale({f(scale)})">{"".join(s)}</g>'


def draw_herring(pfx, x, y, length=180, height=54, cut=True, angle=0, whole_head=False):
    """Colored-pencil grey-green Pacific herring (cut-plug or whole)."""
    L = length
    H = height / 2
    s = []
    if whole_head or not cut:
        body = (f"M0 0 C{L*0.10:.1f} {-H*0.82:.1f} {L*0.35:.1f} {-H:.1f} {L*0.78:.1f} {-H*0.28:.1f} "
                f"L{L:.1f} {-H*0.88:.1f} L{L*0.92:.1f} 0 L{L:.1f} {H*0.88:.1f} L{L*0.78:.1f} {H*0.28:.1f} "
                f"C{L*0.35:.1f} {H*0.95:.1f} {L*0.10:.1f} {H*0.80:.1f} 0 0 Z")
        s.append(f'<path d="{body}" fill="url(#{pfx}-fish)" stroke="{CHALK}" stroke-width="1.6" stroke-linejoin="round"/>')
        # Eye & gill plate
        s.append(f'<circle cx="{L*0.09:.1f}" cy="{-H*0.12:.1f}" r="{max(2.6, H*0.14):.1f}" fill="{CHALK}" stroke="{BG}" stroke-width="0.9"/>')
        s.append(f'<circle cx="{L*0.09:.1f}" cy="{-H*0.12:.1f}" r="{max(1.3, H*0.07):.1f}" fill="{BG}"/>')
        s.append(f'<path d="M{L*0.18:.1f} {-H*0.58:.1f} Q{L*0.23:.1f} 0 {L*0.17:.1f} {H*0.56:.1f}" fill="none" stroke="{CHALK}" stroke-width="1.3" opacity="0.85"/>')
    else:
        # Cut-plug body: angled bevel cut from dorsal (x=0.14L) back-and-down to belly (x=0.25L)
        x_top, x_bot = L * 0.14, L * 0.25
        body = (f"M{x_top:.1f} {-H*0.84:.1f} C{L*0.38:.1f} {-H*1.02:.1f} {L*0.60:.1f} {-H*0.92:.1f} {L*0.79:.1f} {-H*0.28:.1f} "
                f"L{L:.1f} {-H*0.90:.1f} L{L*0.92:.1f} 0 L{L:.1f} {H*0.90:.1f} L{L*0.79:.1f} {H*0.28:.1f} "
                f"C{L*0.60:.1f} {H*0.92:.1f} {L*0.40:.1f} {H*0.96:.1f} {x_bot:.1f} {H*0.84:.1f} Z")
        s.append(f'<path d="{body}" fill="url(#{pfx}-fish)" stroke="{CHALK}" stroke-width="1.6" stroke-linejoin="round"/>')
        # Beveled cut face (soft coral-pink flesh tint + amber bevel edge)
        cut_face = f"M{x_top:.1f} {-H*0.84:.1f} Q{(x_top+x_bot)/2 - 6:.1f} 0 {x_bot:.1f} {H*0.84:.1f} Q{(x_top+x_bot)/2 + 5:.1f} 0 {x_top:.1f} {-H*0.84:.1f} Z"
        s.append(f'<path d="{cut_face}" fill="{CORAL}" fill-opacity="0.38" stroke="{AMBER}" stroke-width="1.6"/>')

    # Dorsal fin & anal fin with pencil rays
    s.append(f'<path d="M{L*0.44:.1f} {-H*0.88:.1f} L{L*0.54:.1f} {-H*1.32:.1f} L{L*0.61:.1f} {-H*0.72:.1f}" fill="{FISH_MID}" fill-opacity="0.45" stroke="{CHALK}" stroke-width="1.2" stroke-linejoin="round"/>')
    s.append(f'<path d="M{L*0.63:.1f} {H*0.72:.1f} L{L*0.70:.1f} {H*1.02:.1f} L{L*0.75:.1f} {H*0.54:.1f}" fill="{FISH_MID}" fill-opacity="0.35" stroke="{CHALK}" stroke-width="1.1" stroke-linejoin="round"/>')
    # Lateral line & colored-pencil scale/fin hatching
    s.append(f'<path d="M{L*0.26:.1f} {-H*0.08:.1f} C{L*0.48:.1f} {-H*0.18:.1f} {L*0.68:.1f} {-H*0.10:.1f} {L*0.85:.1f} 0" fill="none" stroke="{CHALK}" stroke-width="0.9" stroke-dasharray="4 3" opacity="0.55"/>')
    # Silver belly specular highlight
    s.append(f'<path d="M{L*0.32:.1f} {H*0.52:.1f} Q{L*0.56:.1f} {H*0.66:.1f} {L*0.74:.1f} {H*0.28:.1f}" fill="none" stroke="{SILVER_HI}" stroke-width="1.2" opacity="0.55" stroke-linecap="round"/>')
    # Tail fin rays
    s.append(f'<path d="M{L*0.84:.1f} {-H*0.18:.1f} L{L*0.97:.1f} {-H*0.62:.1f} M{L*0.84:.1f} {H*0.18:.1f} L{L*0.97:.1f} {H*0.62:.1f}" stroke="{CHALK}" stroke-width="0.8" opacity="0.5"/>')

    return f'<g transform="translate({f(x)} {f(y)}) rotate({f(angle)})">{"".join(s)}</g>'


def draw_boat(pfx, x, y, scale=1.0, facing=1, downrigger=False):
    """Puget Sound pilothouse fishing boat (inspired by 02_ref.png & 07_ref.png).
    Origin (x, y) is the waterline under mid-hull. facing=1 points bow right; facing=-1 points bow left.
    """
    g = [
        # Hull
        f'<path d="M-46 -18 L48 -18 C44 -4 34 4 18 5 L-42 5 Q-47 2 -46 -18 Z" fill="url(#{pfx}-boat)" stroke="{CHALK}" stroke-width="1.6" stroke-linejoin="round"/>',
        # Hull sheer stripe
        f'<path d="M-44 -12 L44 -12" stroke="{CYAN}" stroke-width="1" opacity="0.55"/>',
        # Pilothouse cabin
        f'<path d="M-12 -18 L-6 -38 L22 -38 L30 -18 Z" fill="url(#{pfx}-boat)" stroke="{CHALK}" stroke-width="1.5" stroke-linejoin="round"/>',
        # Cabin roof overhang
        f'<path d="M-10 -38 L24 -38" stroke="{CHALK}" stroke-width="2" stroke-linecap="round"/>',
        # Windshield & side window
        f'<path d="M-2 -34 L18 -34 L24 -22 L-4 -22 Z" fill="{CYAN}" fill-opacity="0.16" stroke="{CHALK_SOFT}" stroke-width="1"/>',
        # Outboard motor on stern (left)
        f'<rect x="-56" y="-27" width="10" height="14" rx="2" fill="url(#{pfx}-lead)" stroke="{CHALK}" stroke-width="1.3"/>',
        f'<path d="M-51 -13 L-51 8 M-55 8 L-47 8" stroke="{CHALK}" stroke-width="1.5" stroke-linecap="round"/>',
    ]
    if downrigger:
        # Stern downrigger reel + boom extending aft (left)
        g.append(f'<circle cx="-38" cy="-21" r="4.5" fill="url(#{pfx}-gold)" stroke="{CHALK}" stroke-width="1.1"/>')
        g.append(f'<path d="M-38 -21 L-64 -28" stroke="{CHALK}" stroke-width="1.8" stroke-linecap="round"/>')
        g.append(f'<circle cx="-64" cy="-28" r="2" fill="{GOLD}"/>')
    return f'<g transform="translate({f(x)} {f(y)}) scale({f(scale*facing)} {f(scale)})">{"".join(g)}</g>'


def draw_cannonball(pfx, x, y, r=12):
    """Sculpted lead downrigger cannonball with stabilizing fin and gold eye."""
    return (
        f'<g transform="translate({f(x)} {f(y)})">'
        f'<circle cx="0" cy="{-r-2.5:.1f}" r="2.4" fill="none" stroke="{GOLD}" stroke-width="1.5"/>'
        f'<path d="M{r*0.75:.1f} {-r*0.3:.1f} L{r*1.9:.1f} {-r*0.75:.1f} L{r*1.9:.1f} {r*0.75:.1f} L{r*0.75:.1f} {r*0.3:.1f} Z" '
        f'fill="url(#{pfx}-lead)" stroke="{CHALK}" stroke-width="1.3" stroke-linejoin="round"/>'
        f'<circle cx="0" cy="0" r="{f(r)}" fill="url(#{pfx}-lead)" stroke="{CHALK}" stroke-width="1.6"/>'
        f'<path d="M{-r*0.5:.1f} {-r*0.55:.1f} A{r*0.7:.1f} {r*0.7:.1f} 0 0 1 {r*0.4:.1f} {-r*0.6:.1f}" '
        f'fill="none" stroke="{SILVER_HI}" stroke-width="1.4" stroke-linecap="round" opacity="0.75"/>'
        f'</g>'
    )


def draw_release_clip(pfx, x, y, angle=0):
    """Gold downrigger release clip pinching the line."""
    return (
        f'<g transform="translate({f(x)} {f(y)}) rotate({f(angle)})">'
        f'<path d="M0 -3 L13 -5 L15 4 L2 6 Z" fill="url(#{pfx}-gold)" stroke="{CHALK}" stroke-width="1.2" stroke-linejoin="round"/>'
        f'<line x1="-6" y1="2" x2="1" y2="1" stroke="{GOLD}" stroke-width="1.6"/>'
        f'<circle cx="11" cy="-0.5" r="1.4" fill="{BG}"/>'
        f'</g>'
    )


def draw_banana_sinker(pfx, x, y, angle=0):
    """Curved mooching banana sinker in sculpted lead with gold eyes."""
    return (
        f'<g transform="translate({f(x)} {f(y)}) rotate({f(angle)})">'
        f'<circle cx="2" cy="0" r="2.3" fill="none" stroke="{GOLD}" stroke-width="1.5"/>'
        f'<path d="M4.5 0 C15 -14 37 -14 48 0 C37 -4.5 15 -4.5 4.5 0 Z" fill="url(#{pfx}-lead)" stroke="{CHALK}" stroke-width="1.5" stroke-linejoin="round"/>'
        f'<path d="M12 -4.5 C20 -9.5 32 -9.5 40 -4.5" fill="none" stroke="{SILVER_HI}" stroke-width="1" opacity="0.7" stroke-linecap="round"/>'
        f'<circle cx="50.5" cy="0" r="2.3" fill="none" stroke="{GOLD}" stroke-width="1.5"/>'
        f'</g>'
    )


def draw_diver(pfx, x, y, angle=0, scale=1.0):
    """Directional diving plate with weighted keel, gold snap+trip arm, and direction dial."""
    g = (
        f'<circle cx="0" cy="0" r="2.5" fill="none" stroke="{GOLD}" stroke-width="1.6"/>'
        f'<path d="M2.5 0 L9 -3" stroke="{GOLD}" stroke-width="1.8" stroke-linecap="round"/>'
        # Main diving plate
        f'<path d="M8 -11 Q8 -16 18 -16 L40 -16 Q50 -16 50 -7 L50 6 Q50 13 40 13 L18 13 Q8 13 8 7 Z" '
        f'fill="url(#{pfx}-lead)" stroke="{CHALK}" stroke-width="1.6"/>'
        # Weighted keel underneath
        f'<path d="M15 13 Q28 24 41 13 Z" fill="{LEAD_LO}" stroke="{CHALK}" stroke-width="1.3"/>'
        # Direction dial (0-3)
        f'<circle cx="29" cy="-1.5" r="7" fill="{BG}" fill-opacity="0.55" stroke="{GOLD}" stroke-width="1.3"/>'
        f'<line x1="29" y1="-1.5" x2="29" y2="-7" stroke="{GOLD_HI}" stroke-width="1.5" stroke-linecap="round"/>'
        # Specular rim highlight
        f'<path d="M14 -13 L42 -13" stroke="{SILVER_HI}" stroke-width="1.1" opacity="0.7" stroke-linecap="round"/>'
        f'<circle cx="53" cy="0" r="2.5" fill="none" stroke="{GOLD}" stroke-width="1.6"/>'
    )
    return f'<g transform="translate({f(x)} {f(y)}) rotate({f(angle)}) scale({f(scale)})">{g}</g>'


def draw_salmon_silhouette(pfx, x, y, scale=1.0, facing=1):
    """Small colored-pencil grey-green salmon in the water column (like 02_ref.png)."""
    g = (
        f'<path d="M-24 0 C-16 -7 2 -8 16 -2 L26 -8 L22 0 L26 8 L16 2 C2 8 -16 7 -24 0 Z" '
        f'fill="url(#{pfx}-fish)" fill-opacity="0.75" stroke="{CHALK_SOFT}" stroke-width="1.1" stroke-linejoin="round"/>'
        f'<circle cx="-16" cy="-1.5" r="1.3" fill="{CHALK}"/>'
    )
    return f'<g transform="translate({f(x)} {f(y)}) scale({f(scale*facing)} {f(scale)})">{g}</g>'


def line_break_marks(x, y, angle=0):
    """Double diagonal break ticks indicating a shortened/not-to-scale leader."""
    return (
        f'<g transform="translate({f(x)} {f(y)}) rotate({f(angle)})">'
        f'<rect x="-3" y="-3" width="6" height="6" fill="{BG}"/>'
        f'<path d="M-4 6 L0 -6 M2 6 L6 -6" stroke="{CHALK_SOFT}" stroke-width="1.2" stroke-linecap="round"/>'
        f'</g>'
    )


def svg_wrap(pfx, h, title, body):
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {h}" width="{W}" height="{h}" '
        f'role="img" aria-labelledby="{pfx}-t"><title id="{pfx}-t">{esc(title)}</title>'
        f'{defs_block(pfx)}{body}</svg>\n'
    )
