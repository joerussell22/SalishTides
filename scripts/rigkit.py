"""Drawing kit for SalishTides RIG diagrams (river + lake). House style: data/rigs/SCHEMA.md.

All art is original, hand-placed SVG geometry. Terminal-tackle components are drawn
"hanging" along a vertical line from a local origin (0,0) = where the line enters the part,
and each returns (svg, length). `stack()` chains them along a line and can rotate the
whole chain (rotate -90 = runs to the right, 90 = runs to the left).
"""
import math

LINE = "#E8EDF2"
WATER = "#5FB3A3"
ACC = "#F2B35B"
LAB = "#AEB9C5"
BG = "#0F141A"
HOOK = "#8D9AA9"      # steel (matches knot kit)
BAIT = "#E8826F"      # roe / float tip / red beads
PINK = "#F2A7BC"      # yarn, maggots
CORN = "#F3D98B"
DOUGH = "#C9E36B"
LEAD = "#7F8C99"
ROCK_F = "rgba(174,185,197,0.10)"
ROCK_S = "rgba(174,185,197,0.45)"
FONT = "Inter, system-ui, -apple-system, 'Segoe UI', sans-serif"
W = 360


def f(v):
    return f"{v:.1f}".rstrip("0").rstrip(".")


# ---------------------------------------------------------------- primitives
def P(d, c=LINE, w=2, fill="none", op=1, dash=None, extra=""):
    da = f' stroke-dasharray="{dash}"' if dash else ""
    o = f' opacity="{op}"' if op != 1 else ""
    return (f'<path d="{d}" fill="{fill}" stroke="{c}" stroke-width="{w}" stroke-linecap="round" '
            f'stroke-linejoin="round"{da}{o}{extra}/>')


def halo(d, w=6):
    return f'<path d="{d}" fill="none" stroke="{BG}" stroke-width="{w}" stroke-linecap="round" stroke-linejoin="round"/>'


def C(cx, cy, r, c=LINE, w=2, fill="none", op=1):
    o = f' opacity="{op}"' if op != 1 else ""
    return f'<circle cx="{f(cx)}" cy="{f(cy)}" r="{f(r)}" fill="{fill}" stroke="{c}" stroke-width="{w}"{o}/>'


def T(x, y, s, size=12, c=LAB, anchor="start", weight=400, op=1, italic=False):
    o = f' opacity="{op}"' if op != 1 else ""
    it = ' font-style="italic"' if italic else ""
    s = s.replace("&", "&amp;").replace("<", "&lt;")
    return (f'<text x="{f(x)}" y="{f(y)}" font-family="{FONT}" font-size="{size}" fill="{c}" '
            f'text-anchor="{anchor}" font-weight="{weight}"{o}{it}>{s}</text>')


def arrow(x1, y1, x2, y2, c=ACC, w=2, head=6, dash=None):
    a = math.atan2(y2 - y1, x2 - x1)
    hx1 = x2 - head * math.cos(a - 0.45); hy1 = y2 - head * math.sin(a - 0.45)
    hx2 = x2 - head * math.cos(a + 0.45); hy2 = y2 - head * math.sin(a + 0.45)
    return (P(f"M{f(x1)} {f(y1)} L{f(x2)} {f(y2)}", c, w, dash=dash) +
            P(f"M{f(hx1)} {f(hy1)} L{f(x2)} {f(y2)} L{f(hx2)} {f(hy2)}", c, w))


def curve_arrow(d, end, prev, c=ACC, w=2, dash="5 4", head=6):
    """Dashed path d with a solid head at `end`, pointing from `prev`."""
    (x2, y2), (x1, y1) = end, prev
    a = math.atan2(y2 - y1, x2 - x1)
    hx1 = x2 - head * math.cos(a - 0.45); hy1 = y2 - head * math.sin(a - 0.45)
    hx2 = x2 - head * math.cos(a + 0.45); hy2 = y2 - head * math.sin(a + 0.45)
    return P(d, c, w, dash=dash) + P(f"M{f(hx1)} {f(hy1)} L{f(x2)} {f(y2)} L{f(hx2)} {f(hy2)}", c, w)


def label(px, py, tx, ty, text, sub=None, anchor="start", c=LAB):
    """Label at (tx,ty) with a thin leader to the point (px,py), leaving from the nearest text edge."""
    wdt = max(6.4 * len(text), 5.6 * len(sub or ""))
    x0 = tx if anchor == "start" else (tx - wdt if anchor == "end" else tx - wdt / 2)
    x1 = x0 + wdt
    top, bot = ty - 12, ty + (16 if sub else 4)
    s = ""
    if px is not None:
        if px > x1:
            lx, ly = x1 + 4, ty - 4
        elif px < x0:
            lx, ly = x0 - 4, ty - 4
        else:
            lx = px
            ly = top - 1 if py < top else bot + 1
        s += (f'<path d="M{f(lx)} {f(ly)} L{f(px)} {f(py)}" stroke="{LAB}" stroke-width="0.8" fill="none" opacity="0.8"/>'
              f'<circle cx="{f(px)}" cy="{f(py)}" r="1.8" fill="{LAB}"/>')
    s += T(tx, ty, text, 12, c, anchor)
    if sub:
        s += T(tx, ty + 13, sub, 10.5, LAB, anchor, op=0.75)
    return s


def dim_v(x, y1, y2, text, sub=None, side="left", c=ACC):
    """Vertical dimension bracket with label."""
    s = P(f"M{f(x)} {f(y1)} L{f(x)} {f(y2)}", c, 1.4, dash="3 3")
    s += P(f"M{f(x-5)} {f(y1)} L{f(x+5)} {f(y1)} M{f(x-5)} {f(y2)} L{f(x+5)} {f(y2)}", c, 1.6)
    my = (y1 + y2) / 2
    if side == "left":
        s += T(x - 8, my, text, 11.5, c, "end", 600)
        if sub:
            for i, ln in enumerate(sub.split("\n")):
                s += T(x - 8, my + 13 + 12 * i, ln, 10.5, LAB, "end", op=0.85)
    else:
        s += T(x + 8, my, text, 11.5, c, "start", 600)
        if sub:
            for i, ln in enumerate(sub.split("\n")):
                s += T(x + 8, my + 13 + 12 * i, ln, 10.5, LAB, "start", op=0.85)
    return s


def dim_h(x1, x2, y, text, c=ACC, above=True):
    s = P(f"M{f(x1)} {f(y)} L{f(x2)} {f(y)}", c, 1.4, dash="3 3")
    s += P(f"M{f(x1)} {f(y-5)} L{f(x1)} {f(y+5)} M{f(x2)} {f(y-5)} L{f(x2)} {f(y+5)}", c, 1.6)
    s += T((x1 + x2) / 2, y - 7 if above else y + 15, text, 11.5, c, "middle", 600)
    return s


# ---------------------------------------------------------------- components (origin = line entry, hang down)
def k_hook(c=HOOK, s=1.0, bait=None):
    """Barbless J hook, eye on top. Length 34*s."""
    body = "M0 6 L0 24 Q0 34 -7.5 34 Q-15 34 -15 24 L-15 18"
    g = f'<g transform="scale({s})">'
    if bait == "eggs":
        g += P(body, c, 2.4)
        for (x, y) in [(3, 11), (-3, 13), (3.5, 17.5), (-3.5, 19.5), (2.5, 23.5), (-2.5, 9), (-1, 25.5)]:
            g += C(x, y, 3.9, "#C65C4A", 1, BAIT)
        g += C(-2, 12, 1.2, "none", 0, "#FFE3DA", 0.9) + C(2, 18, 1.2, "none", 0, "#FFE3DA", 0.9)
    else:
        g += halo(body, 5) + P(body, c, 2.4)
    g += C(0, 3, 3, c, 2)
    if bait == "yarn":
        for a in range(-80, 260, 30):
            r = math.radians(a)
            g += P(f"M0 9 Q{f(4*math.cos(r+0.6))} {f(9+4*math.sin(r+0.6))} {f(8*math.cos(r))} {f(9+6*math.sin(r))}", PINK, 2.2)
    if bait == "worm":
        g += P("M0 8 C6 11 -6 15 0 19 C6 23 -8 26 -6 31 C-4 36 -14 36 -15 28 C-17 24 -24 30 -20 38 C-17 46 -26 48 -28 44",
               "#D98A8A", 4.2)
    if bait == "shrimp":
        g += P("M-1 9 C6 12 6 20 1 25 C-2 28 -8 30 -12 28", "#F0A08C", 5)
        g += P("M1 12 L4 13 M2 17 L5 17.5 M1 22 L4 22", "#C6705C", 1)
    if bait == "corn":
        g += f'<ellipse cx="0" cy="16" rx="4.2" ry="5" fill="{CORN}" stroke="#C9A85A" stroke-width="1"/>'
    if bait == "maggot":
        g += f'<ellipse cx="2" cy="13" rx="2.4" ry="5" fill="{PINK}" transform="rotate(20 2 13)"/>'
        g += f'<ellipse cx="-2" cy="19" rx="2.4" ry="5" fill="{PINK}" transform="rotate(-25 -2 19)"/>'
    g += "</g>"
    return g, 34 * s


def k_stop(c=ACC):
    g = (P("M-5 1 L5 3 M-5 4.5 L5 6.5 M-5 8 L5 10", c, 2.2) +
         P("M5 3 L10 -2 M-5 8 L-10 13", c, 1.6))
    return g, 11


def k_bead(c=LINE, fill="rgba(232,237,242,0.30)"):
    return C(0, 4.5, 4.5, c, 1.6, fill), 9


def k_redbead(c=LINE):
    return C(0, 4.5, 4.5, c, 1.4, BAIT), 9


def k_slipfloat(c=LINE):
    body = "M0 2 C5 6 10 26 9 38 C8 50 4 56 0 62 C-4 56 -8 50 -9 38 C-10 26 -5 6 0 2 Z"
    cap = "M0 2 C3 4 6.5 11 7.6 19 L-7.6 19 C-6.5 11 -3 4 0 2 Z"
    g = (P(body, "none", 0, "rgba(232,237,242,0.10)") + P(cap, "none", 0, BAIT) +
         P("M0 2 L0 62", LINE, 1.2, op=0.7) + P(body, c, 2) +
         P("M-3.5 64 L3.5 64", c, 2))  # bottom eye tube
    return g, 64


def k_fixedfloat(c=LINE):
    body = "M0 4 C4 8 9 30 8 44 C7 54 3 60 0 64 C-3 60 -7 54 -8 44 C-9 30 -4 8 0 4 Z"
    cap = "M0 4 C2.5 6 5.5 13 6.5 21 L-6.5 21 C-5.5 13 -2.5 6 0 4 Z"
    g = (P(body, "none", 0, "rgba(232,237,242,0.10)") + P(cap, "none", 0, BAIT) + P(body, c, 2) +
         P("M0 -6 L0 4 M0 64 L0 74", c, 2.4) +                     # stem / line pinned to float
         f'<rect x="-3.5" y="-7" width="7" height="6" rx="1.5" fill="{LEAD}" stroke="{c}" stroke-width="1"/>'
         f'<rect x="-3.5" y="67" width="7" height="6" rx="1.5" fill="{LEAD}" stroke="{c}" stroke-width="1"/>')
    return g, 74


def k_roundbobber(c=LINE):
    g = (f'<path d="M-12 13 A12 12 0 0 1 12 13 Z" fill="{BAIT}"/>'
         f'<path d="M-12 13 A12 12 0 0 0 12 13 Z" fill="rgba(232,237,242,0.85)"/>' +
         C(0, 13, 12, c, 2) + P("M-12 13 L12 13", BG, 1.2) +
         P("M0 -1 L0 2 M-2 1 L0 -1 L2 1", c, 1.6) + P("M0 25 L0 27", c, 2))
    return g, 27


def k_shot(c=LINE):
    return C(0, 3.5, 3.6, c, 1, LEAD) + P("M-3.6 3.5 L3.6 3.5", BG, 1), 7


def k_eggsinker(c=LINE):
    return f'<ellipse cx="0" cy="10" rx="5.5" ry="10" fill="{LEAD}" stroke="{c}" stroke-width="1.4"/>', 20


def k_keel(c=LINE):
    g = (C(0, 3, 3, c, 1.6) + P("M0 6 L0 8", c, 2) +
         f'<path d="M0 8 C5 12 6 26 4 34 C2 38 -2 38 -4 34 C-6 26 -5 12 0 8 Z" fill="{LEAD}" stroke="{c}" stroke-width="1.4"/>' +
         P("M3 18 C9 22 9 28 4 31", c, 1.2, op=0.6) + P("M0 38 L0 41", c, 2) + C(0, 44, 3, c, 1.6))
    return g, 47


def k_swivel(c=HOOK):
    g = (C(0, 3, 3, c, 2) + f'<rect x="-3.6" y="6" width="7.2" height="12" rx="3" fill="rgba(141,154,169,0.25)" '
         f'stroke="{c}" stroke-width="2"/>' + C(0, 21, 3, c, 2))
    return g, 24


def k_snapswivel(c=HOOK):
    g, _ = k_swivel(c)
    g += P("M0 24 L-3.5 28 L-3.5 38 Q0 42 3.5 38 L3.5 29 L0 26", c, 1.8)
    return g, 40


def k_beadchain(c=HOOK):
    g = C(0, 2.5, 2.5, c, 1.6)
    for i in range(4):
        g += C(0, 8 + i * 5.4, 2.5, c, 1.4, "rgba(141,154,169,0.35)")
    g += C(0, 31, 2.5, c, 1.6)
    return g, 34


def k_duolock(c=HOOK):
    return P("M0 0 L0 3 L-3 7 L-3 15 Q0 19 3 15 L3 7 L0 3", c, 1.8), 18


def k_corky(c=LINE):
    g = C(0, 8, 8, c, 1.6, BAIT) + P("M-4 4 A5 5 0 0 1 2 2", "#FFE3DA", 1.6, op=0.8)
    return g, 16


def k_winged(c=LINE):
    g = (f'<ellipse cx="-14" cy="8" rx="11" ry="3.4" transform="rotate(-18 -14 8)" fill="rgba(242,179,91,0.25)" stroke="{ACC}" stroke-width="1.6"/>'
         f'<ellipse cx="14" cy="8" rx="11" ry="3.4" transform="rotate(-18 14 8)" fill="rgba(242,179,91,0.25)" stroke="{ACC}" stroke-width="1.6"/>' +
         C(0, 9, 8, c, 1.6, BAIT) + P("M-4 5 A5 5 0 0 1 2 3", "#FFE3DA", 1.6, op=0.8))
    return g, 17


def k_spinner(c=LINE):
    g = (C(0, 3, 3, c, 1.8) + P("M0 6 L0 48", c, 1.8) +
         P("M0 10 C-4 10 -4 14 0 14", c, 1.4) +  # clevis
         f'<ellipse cx="9" cy="17" rx="6" ry="12" transform="rotate(-14 9 17)" fill="rgba(242,179,91,0.28)" stroke="{ACC}" stroke-width="1.8"/>' +
         C(0, 28, 3.2, c, 1.2, BAIT) + C(0, 34, 3.2, c, 1.2, "rgba(232,237,242,0.4)") +
         f'<path d="M-4 38 L4 38 L2.5 47 L-2.5 47 Z" fill="rgba(232,237,242,0.35)" stroke="{c}" stroke-width="1.2"/>' +
         C(0, 50, 2.5, c, 1.6))
    h, L = k_hook(HOOK, 0.9)
    return g + f'<g transform="translate(0 50)">{h}</g>', 50 + L


def k_spoon(c=LINE):
    g = (C(0, 3, 3, c, 1.8) +
         f'<path d="M0 7 C9 12 10 32 5 46 C3 50 -3 50 -5 46 C-10 32 -9 12 0 7 Z" fill="rgba(232,237,242,0.16)" stroke="{c}" stroke-width="2"/>' +
         P("M-2 14 C2 20 3 32 0 42", ACC, 1.6, op=0.9) + C(0, 52, 2.6, c, 1.6))
    h, L = k_hook(HOOK, 0.9)
    return g + f'<g transform="translate(0 54)">{h}</g>', 54 + L


def k_dodger(c=LINE, length=70):
    s = length / 70
    g = (f'<g transform="scale({f(s)})">' + C(0, 2.5, 2.5, c, 1.6) +
         f'<path d="M0 5 C9 9 11 22 9 36 C7 50 8 60 0 68 C-8 60 -7 50 -9 36 C-11 22 -9 9 0 5 Z" fill="rgba(232,237,242,0.18)" stroke="{c}" stroke-width="2"/>' +
         P("M-3 14 C1 26 1 46 -2 60", LINE, 1.1, op=0.5) + C(0, 70.5, 2.5, c, 1.6) + "</g>")
    return g, 73 * s


def k_laketroll(c=LINE, n=3):
    g = (C(0, 3, 3, c, 1.8) + P("M0 6 L0 " + f(22 + n * 24), c, 1.6) +
         f'<path d="M0 8 L9 10 L9 20 L0 22 Z" fill="rgba(232,237,242,0.18)" stroke="{c}" stroke-width="1.6"/>')  # rudder
    for i in range(n):
        y = 30 + i * 24
        sx = 8 if i % 2 == 0 else -8
        g += P(f"M0 {y-8} C{sx*0.5} {y-9} {sx*0.5} {y-7} 0 {y-6}", c, 1.2)
        g += (f'<ellipse cx="{sx}" cy="{y}" rx="6" ry="11" transform="rotate({ -12 if sx>0 else 12} {sx} {y})" '
              f'fill="rgba(242,179,91,0.22)" stroke="{ACC}" stroke-width="1.8"/>')
    L = 22 + n * 24
    g += C(0, L + 3, 3, c, 1.8)
    return g, L + 6


def k_weddingring(c=LINE):
    g = (C(0, 3, 3, c, 1.8) + P("M0 6 L0 28", c, 1.6) +
         f'<ellipse cx="7" cy="12" rx="5" ry="8" transform="rotate(-14 7 12)" fill="rgba(242,179,91,0.3)" stroke="{ACC}" stroke-width="1.6"/>'
         f'<ellipse cx="7" cy="12" rx="2" ry="3.4" transform="rotate(-14 7 12)" fill="{BG}" stroke="{ACC}" stroke-width="1"/>' +
         C(0, 21, 2.8, c, 1, BAIT) + C(0, 26.5, 2.8, c, 1, "#F3D98B"))
    h, L = k_hook(HOOK, 0.9, "worm")
    return g + f'<g transform="translate(0 30)">{h}</g>', 30 + L


def k_tandem(c=BAIT, bait=None, s=0.8):
    h1, L1 = k_hook(c, s, bait)
    h2, L2 = k_hook(c, s, bait)
    g = f'<g transform="translate(0 0)">{h1}</g>' + P(f"M-1 {f(L1*0.55)} C 6 {f(L1*0.8)} 3 {f(L1+4)} 0 {f(L1+6)}", LINE, 1.4) + \
        f'<g transform="translate(0 {f(L1+6)})">{h2}</g>'
    return g, L1 + 6 + L2


def k_hoochie_tandem(c=LINE, bait="corn"):
    g = (C(0, 3, 3, c, 1.6) + f'<ellipse cx="0" cy="12" rx="5" ry="7" fill="{PINK}" stroke="{c}" stroke-width="1.2"/>')
    for x in (-5, -2.5, 0, 2.5, 5):
        g += P(f"M{x*0.8} 17 C{x} 24 {x*1.4} 28 {x*1.2} 34", PINK, 1.8)
    h, L = k_tandem(BAIT, bait, 0.75)
    return g + f'<g transform="translate(0 22)">{h}</g>', 22 + L


def k_treble_dough(c=HOOK):
    g = (C(0, 3, 3, c, 1.8) + P("M0 6 L0 18", c, 1.8) +
         P("M0 18 Q0 23 -4.5 23 Q-8 23 -8 19 M0 18 Q0 23 4.5 23 Q8 23 8 19 M0 18 Q1.5 22 0 24", c, 1.6))
    g += C(0, 17, 8.5, "#A9C24D", 1.2, DOUGH, 0.95) + P("M-4 13 A5 5 0 0 1 1 10.5", "#F4FFD0", 1.4, op=0.8)
    return g, 26


def k_plug(c=LINE, s=1.0):
    """Generic wobbling plug, drawn nose-UP (line ties at nose). Rotate the stack to point it."""
    g = (f'<g transform="scale({s})">' + C(0, 3, 3, c, 1.6) +
         f'<path d="M-3 7 L-14 2 L-14 7 L-4 13 Z" fill="rgba(232,237,242,0.35)" stroke="{c}" stroke-width="1.4"/>' +  # lip
         f'<path d="M0 8 C10 12 11 30 7 46 C5 54 3 58 0 62 C-2 56 -7 46 -7 30 C-7 18 -6 10 0 8 Z" fill="rgba(242,179,91,0.20)" stroke="{c}" stroke-width="2"/>' +
         C(-1, 17, 2.4, c, 1.2, BG) + C(-1, 17, 0.9, "none", 0, c) +
         P("M-4 30 L5 30 M-4 38 L5 38", ACC, 1.2, op=0.6))
    h1, _ = k_hook(HOOK, 0.6)
    h2, _ = k_hook(HOOK, 0.6)
    g += f'<g transform="translate(-6 34) rotate(60)">{h1}</g><g transform="translate(0 62)">{h2}</g></g>'
    return g, 62 * s


def k_line(L, c=LINE):
    return P(f"M0 0 L0 {f(L)}", c, 2), L


COMP = {
    "hook": k_hook, "stop": k_stop, "bead": k_bead, "redbead": k_redbead, "slipfloat": k_slipfloat,
    "fixedfloat": k_fixedfloat, "roundbobber": k_roundbobber, "shot": k_shot, "eggsinker": k_eggsinker,
    "keel": k_keel, "swivel": k_swivel, "snapswivel": k_snapswivel, "beadchain": k_beadchain,
    "duolock": k_duolock, "corky": k_corky, "winged": k_winged, "spinner": k_spinner, "spoon": k_spoon,
    "dodger": k_dodger, "laketroll": k_laketroll, "weddingring": k_weddingring, "tandem": k_tandem,
    "hoochie": k_hoochie_tandem, "treble": k_treble_dough, "plug": k_plug,
}


def stack(x0, y0, items, angle=0, hl=(), dim_others=False, scale=1.0):
    """items: list of (key, comp_name|'gap', kwargs|length). Returns svg, anchors{key:(x,y,ang)}, end(x,y).
    hl: keys drawn in accent. Line is drawn first, parts on top."""
    y = 0
    placed = []
    for key, name, arg in items:
        if name == "gap":
            placed.append((key, "gap", arg, y, arg))
            y += arg
        else:
            kw = dict(arg or {})
            fn = COMP[name]
            if key in hl:
                if "c" in fn.__code__.co_varnames:
                    kw["c"] = ACC
            svg, L = fn(**kw)
            placed.append((key, name, svg, y, L))
            y += L
    total = y
    out = []
    # base line: through everything except stop at top
    for key, name, svg, yy, L in placed:
        if name == "gap":
            col = ACC if key in hl else LINE
            out.append(halo(f"M0 {f(yy)} L0 {f(yy+L)}", 5) + P(f"M0 {f(yy)} L0 {f(yy+L)}", col, 2))
    for key, name, svg, yy, L in placed:
        if name == "gap":
            continue
        op = ' opacity="0.55"' if (dim_others and hl and key not in hl) else ""
        out.append(f'<g transform="translate(0 {f(yy)})"{op}>{svg}</g>')
    body = "".join(out)
    tr = f'translate({f(x0)} {f(y0)})' + (f' rotate({angle})' if angle else "") + (f' scale({scale})' if scale != 1 else "")
    svg = f'<g transform="{tr}">{body}</g>'
    a = math.radians(angle)

    def tp(dx, dy):
        dx, dy = dx * scale, dy * scale
        return (x0 + dx * math.cos(a) - dy * math.sin(a), y0 + dx * math.sin(a) + dy * math.cos(a))
    anchors = {}
    for key, name, svg_, yy, L in placed:
        if key:
            anchors[key] = tp(0, yy + L / 2)
            anchors[key + ":top"] = tp(0, yy)
            anchors[key + ":end"] = tp(0, yy + L)
    return svg, anchors, tp(0, total)


# ---------------------------------------------------------------- scenery
def water_fill(y1, y2, x1=0, x2=W):
    return (f'<defs><linearGradient id="wg" x1="0" y1="0" x2="0" y2="1">'
            f'<stop offset="0" stop-color="{WATER}" stop-opacity="0.10"/><stop offset="1" stop-color="{WATER}" stop-opacity="0.03"/>'
            f'</linearGradient></defs><rect x="{x1}" y="{y1}" width="{x2-x1}" height="{y2-y1}" fill="url(#wg)"/>')


def surface(y, x1=0, x2=W):
    return P(f"M{x1} {y} L{x2} {y}", WATER, 2, dash="7 5")


def riverbed(y, H, seed=1, x1=0, x2=W, rocks=True):
    import random
    rnd = random.Random(seed)
    pts = []
    x = x1
    while x <= x2:
        pts.append((x, y + rnd.uniform(-4, 4)))
        x += 24
    d = f"M{x1} {f(pts[0][1])} " + " ".join(f"L{f(px)} {f(py)}" for px, py in pts[1:]) + f" L{x2} {H} L{x1} {H} Z"
    s = f'<path d="{d}" fill="rgba(174,185,197,0.07)" stroke="none"/>'
    s += P(f"M{x1} {f(pts[0][1])} " + " ".join(f"L{f(px)} {f(py)}" for px, py in pts[1:]), ROCK_S, 1.6)
    if rocks:
        x = x1 + rnd.uniform(4, 16)
        while x < x2 - 8:
            r = rnd.uniform(5, 12)
            yy = y - r * 0.35 + rnd.uniform(-1, 3)
            s += (f'<ellipse cx="{f(x)}" cy="{f(yy)}" rx="{f(r*1.3)}" ry="{f(r*0.75)}" fill="{ROCK_F}" '
                  f'stroke="{ROCK_S}" stroke-width="1.2"/>')
            x += r * 2.6 + rnd.uniform(6, 22)
    return s


def lakebed(y, H, seed=2, x1=0, x2=W, weeds=True):
    import random
    rnd = random.Random(seed)
    s = f'<path d="M{x1} {y} Q{(x1+x2)/2} {y-8} {x2} {y+4} L{x2} {H} L{x1} {H} Z" fill="rgba(174,185,197,0.07)"/>'
    s += P(f"M{x1} {y} Q{(x1+x2)/2} {y-8} {x2} {y+4}", ROCK_S, 1.6)
    if weeds:
        x = x1 + 10
        while x < x2 - 6:
            h = rnd.uniform(16, 34)
            by = y - 2 * (1 - abs((x - (x1+x2)/2) / ((x2-x1)/2)) ** 2) * 2 + (x - x1) / (x2 - x1) * 4 - 2
            s += P(f"M{f(x)} {f(by)} C{f(x-5)} {f(by-h*0.4)} {f(x+6)} {f(by-h*0.7)} {f(x+1)} {f(by-h)}", WATER, 1.6, op=0.55)
            x += rnd.uniform(14, 30)
    return s


def current_arrows(rows, label_at=None):
    """rows: list of (x, y, length). Water-colored flow arrows pointing right (downstream)."""
    s = ""
    for x, y, L in rows:
        s += arrow(x, y, x + L, y, WATER, 1.6, 5)
    if label_at:
        s += T(label_at[0], label_at[1], "current", 11, WATER, label_at[2] if len(label_at) > 2 else "start", 600)
    return s


def driftboat(x, y, s=1.0, rower=True):
    """Side view drift boat, sitting on waterline y; x = center. Bow (pointy, high) on right."""
    g = (f'<g transform="translate({f(x)} {f(y)}) scale({s})">'
         f'<path d="M-52 -14 C-30 -6 30 -6 54 -18 L46 4 C20 10 -24 10 -44 4 Z" fill="rgba(232,237,242,0.10)" stroke="{LINE}" stroke-width="2"/>'
         + P("M-48 -8 C-20 -2 20 -2 50 -12", LINE, 1, op=0.5))
    if rower:
        g += (C(-4, -26, 5, LINE, 1.6) + P("M-4 -21 L-4 -9 M-4 -16 L10 -12", LINE, 1.8) +
              P("M10 -12 L30 6", LAB, 2) + P("M28 4 L34 9", LAB, 3.5))
    g += "</g>"
    return g


def motorboat(x, y, s=1.0, facing=1):
    """Side view small trolling boat on waterline y; x = center; facing 1 = moving right."""
    g = (f'<g transform="translate({f(x)} {f(y)}) scale({f(s*facing)} {f(s)})">'
         f'<path d="M-40 -14 L44 -14 C40 -2 30 6 14 6 L-38 6 Z" fill="rgba(232,237,242,0.10)" stroke="{LINE}" stroke-width="2"/>'
         f'<rect x="-50" y="-22" width="9" height="14" rx="2" fill="rgba(232,237,242,0.15)" stroke="{LINE}" stroke-width="1.6"/>'
         + P("M-45.5 -8 L-45.5 12 M-49 12 L-42 12", LINE, 1.6) +
         P("M8 -14 L8 -26 L24 -26 L30 -14", LINE, 1.6) + "</g>")
    return g


def rod(x1, y1, x2, y2, butt=3.5):
    return P(f"M{f(x1)} {f(y1)} L{f(x2)} {f(y2)}", LINE, butt) + C(x2, y2, 1.8, LINE, 1.2)


def svg_doc(h, body, title):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {h}" width="{W}" height="{h}" role="img" '
            f'aria-label="{title}"><title>{title}</title>{body}</svg>\n')


def step_frame(n, title, body, h=200):
    head = (C(20, 20, 12, ACC, 1.8, "rgba(242,179,91,0.12)") + T(20, 24.5, str(n), 12.5, ACC, "middle", 700) +
            T(40, 25, title, 13, LINE, "start", 600))
    return head + body


def new_tag(x, y, text, up=True):
    """Accent arrow + text pointing at a freshly added part at (x,y)."""
    if up:
        return arrow(x, y - 34, x, y - 12, ACC, 1.8, 5) + T(x, y - 39, text, 11.5, ACC, "middle", 600)
    return arrow(x, y + 34, x, y + 12, ACC, 1.8, 5) + T(x, y + 49, text, 11.5, ACC, "middle", 600)


# ---------------------------------------------------------------- top views
def topview_river(y1, y2, x1=0, x2=W, bank="bottom", seed=3):
    """River seen from above: band from y1 to y2, flowing left->right. Banks drawn as grassy edges."""
    import random
    rnd = random.Random(seed)
    s = f'<rect x="{x1}" y="{y1}" width="{x2-x1}" height="{y2-y1}" fill="{WATER}" fill-opacity="0.08"/>'
    for yy in (y1, y2):
        s += P(f"M{x1} {yy} C{x1+90} {yy-3} {x2-120} {yy+3} {x2} {yy}", ROCK_S, 1.6)
        x = x1 + 6
        while x < x2:
            d = -1 if yy == y1 else 1
            s += P(f"M{f(x)} {f(yy+d*2)} L{f(x+rnd.uniform(-2,2))} {f(yy+d*8)}", WATER, 1.2, op=0.5)
            x += rnd.uniform(8, 16)
    return s
