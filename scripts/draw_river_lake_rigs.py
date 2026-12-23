"""Draw every RIVER + LAKE rig diagram for SalishTides -> site/rigs/<id>.svg and site/rigs/<id>-<n>.svg.

usage: python3 scripts/draw_river_lake_rigs.py [id ...]
All art is original geometry from scripts/rigkit.py (no tracing).
"""
import pathlib, sys
from rigkit import *

OUT = pathlib.Path(__file__).resolve().parent.parent / "site" / "rigs"
OUT.mkdir(parents=True, exist_ok=True)
DRAW = {}


def rig(fn):
    DRAW[fn.__name__.replace("_", "-")] = fn
    return fn


def save(rid, main, steps, name):
    h, body = main
    (OUT / f"{rid}.svg").write_text(svg_doc(h, body, f"{name}: labeled rig diagram"))
    for i, (title, sbody, sh) in enumerate(steps, 1):
        (OUT / f"{rid}-{i}.svg").write_text(svg_doc(sh, step_frame(i, title, sbody, sh), f"{name}, step {i}: {title}"))


def card(items, shown, hl, tag, x0=22, y0=96, scale=1.3, angle=-90, rod_stub=True):
    """One 'add the next part' card body. Returns (svg, anchors, end)."""
    sub = []
    for i, it in enumerate(items):
        if it[0] is None:
            nxt = next((j for j in items[i + 1:] if j[0] is not None), None)
            if nxt and nxt[0] in shown:
                sub.append(it)
        elif it[0] in shown:
            sub.append(it)
    svg, an, end = stack(x0, y0, sub, angle, hl=set(hl), dim_others=True, scale=scale)
    body = ""
    if rod_stub:
        body += P(f"M6 {y0} L{x0} {y0}", LINE, 2, dash="2 4") + T(6, y0 + 22, "to rod", 10, LAB)
    body += svg
    if tag:
        k = [k for k in hl if k in an][-1]
        px, py = an[k]
        body += new_tag(px, py - 10, tag)
    return body, an, end


def build_steps(items, groups, h=150, **kw):
    """groups: list of (title, [keys added], tag_text). Card i shows every part added so far."""
    out, shown = [], []
    for title, keys, tag in groups:
        shown = shown + keys
        body, an, end = card(items, shown, keys, tag, **kw)
        out.append((title, body, h))
    return out


# ====================================================================== shared bits
def jig_svg(x, y, c=LINE):
    """Marabou jig on a 90-degree hook, hanging level from its eye at (x,y)."""
    return (f'<g transform="translate({f(x)} {f(y)})">' +
            f'<path d="M6 7 C20 1 38 4 54 10 C40 16 22 18 6 14 Z" fill="rgba(232,130,111,0.45)" stroke="{BAIT}" stroke-width="1.2"/>' +
            P("M10 9 C24 7 38 8 50 10 M10 12 C24 13 38 13 48 12", "#F4B3A6", 1, op=0.8) +
            C(0, 10, 7, c, 1.6, BAIT) + C(0, 2, 2.4, HOOK, 1.8) +
            P("M5 10 L30 10 Q38 10 38 3 L38 -1", HOOK, 2.2) + "</g>")


def pencil_lead(x, y, L=46, c=LINE):
    """Snap hanging from a ring on the main line at (x,y); rubber tubing + pencil lead below."""
    return (C(x, y, 3.4, HOOK, 1.8) + P(f"M{x} {y+3} L{x} {y+8} L{x-3} {y+11} L{x-3} {y+20} Q{x} {y+24} {x+3} {y+20} L{x+3} {y+12}", HOOK, 1.6) +
            f'<rect x="{x-4.5}" y="{y+18}" width="9" height="11" rx="2" fill="rgba(60,70,80,0.9)" stroke="{c}" stroke-width="1.2"/>' +
            f'<rect x="{x-3}" y="{y+22}" width="6" height="{L}" rx="3" fill="{LEAD}" stroke="{c}" stroke-width="1.2"/>')


def slinky(x, y, c=LINE):
    g = f'<rect x="{x-4}" y="{y}" width="8" height="40" rx="4" fill="rgba(141,154,169,0.35)" stroke="{c}" stroke-width="1.4"/>'
    for i in range(1, 8):
        g += P(f"M{x-4} {y+i*5} L{x+4} {y+i*5}", c, 0.8, op=0.5)
    g += P(f"M{x-3} {y+1} L{x+3} {y+1} M{x-3} {y+39} L{x+3} {y+39}", c, 2)
    return g


def pyramid(x, y, c=LINE):
    """Pyramid sinker; (x,y) = its eye. Sits base-down."""
    return C(x, y, 2.6, c, 1.4) + f'<path d="M{x} {y+3} L{x+10} {y+20} L{x-10} {y+20} Z" fill="{LEAD}" stroke="{c}" stroke-width="1.4"/>' + \
        P(f"M{x} {y+3} L{x+3} {y+20}", c, 1, op=0.5)


def taps(x, y, n=3):
    s = ""
    for i in range(n):
        r = 5 + i * 4
        s += P(f"M{x-r} {y-1} Q{x} {y+3} {x+r} {y-1}", ACC, 1.2, op=1 - i * 0.28)
    return s


def scene_note(y, text):
    return T(14, y, text, 10.5, LAB, op=0.7)


def angler(x, y, label_txt="you", side="right"):
    s = C(x, y, 5.5, LINE, 1.6, "rgba(232,237,242,0.3)")
    s += T(x + 10 if side == "right" else x - 10, y + 4, label_txt, 10.5, LAB, "start" if side == "right" else "end")
    return s


def boat_top(x, y, L=70, wdt=26, kicker=True):
    """Boat seen from above, bow pointing right."""
    s = (f'<path d="M{x-L/2} {y-wdt/2} L{x+L/2-16} {y-wdt/2} Q{x+L/2} {y} {x+L/2-16} {y+wdt/2} L{x-L/2} {y+wdt/2} Z" '
         f'fill="rgba(232,237,242,0.10)" stroke="{LINE}" stroke-width="2"/>')
    s += P(f"M{x-L/2+8} {y-wdt/2+4} L{x-L/2+8} {y+wdt/2-4} M{x} {y-wdt/2+4} L{x} {y+wdt/2-4}", LINE, 1, op=0.4)
    if kicker:
        s += f'<rect x="{x-L/2-11}" y="{y-5}" width="11" height="10" rx="2" fill="rgba(232,237,242,0.18)" stroke="{LINE}" stroke-width="1.6"/>'
    return s


# ====================================================================== 1 slip bobber river
@rig
def slip_bobber_river():
    H = 560
    s = water_fill(84, 500)
    s += riverbed(492, H, seed=4)
    s += surface(84)
    s += current_arrows([(214, 196, 78), (222, 228, 62), (300, 474, 34), (130, 474, 28)])
    s += T(214, 186, "current (fast near the top)", 10.5, WATER, "start", 600)
    items = [
        ("stop", "stop", None), (None, "gap", 5), ("bead1", "bead", None), ("float", "slipfloat", None),
        ("deep", "gap", 156), ("weight", "eggsinker", None), ("bead2", "bead", None), ("swivel", "swivel", None),
        ("leader", "gap", 92),
    ]
    svg, an, end = stack(130, 38, items)
    s += rod(0, 16, 44, 26) + P("M44 26 Q90 30 130 38", LINE, 1.6)
    s += svg
    jx, jy = end
    s += jig_svg(jx, jy)
    s += dim_v(104, 84, jy + 10, "Depth", "you set it:\nwater depth\nminus 1–2 ft", "left")
    s += dim_v(196, jy + 18, 490, "1–2 ft", "off bottom", "right")
    s += label(an["stop"][0] + 6, an["stop"][1], 200, 34, "Bobber stop", "slide it to set depth")
    s += label(an["bead1"][0] + 5, an["bead1"][1], 200, 64, "Bead", "keeps stop out of float")
    s += label(an["float"][0] + 9, an["float"][1] - 2, 222, 118, "Slip float", "line slides through it")
    s += label(an["weight"][0] + 6, an["weight"][1], 200, 290, "Sliding weight", "or a few split shot")
    s += label(an["bead2"][0] + 5, an["bead2"][1], 200, 318, "Bead")
    s += label(an["swivel"][0] + 4, an["swivel"][1], 200, 340, "Swivel", "stops line twist")
    s += label(an["leader"][0] + 1, an["leader"][1], 200, 392, "Leader 12–24 in", "lighter than main line")
    s += label(jx + 46, jy + 10, 236, jy - 6, "Jig", "or bait (below left)")
    ex, ey = 40, 392
    s += (f'<rect x="{ex-26}" y="{ey-16}" width="52" height="66" rx="8" fill="rgba(15,20,26,0.6)" stroke="{LAB}" '
          f'stroke-width="0.8" stroke-dasharray="3 3" opacity="0.8"/>')
    h, _ = k_hook(HOOK, 0.95, "eggs")
    s += f'<g transform="translate({ex+6} {ey-10})">{h}</g>' + T(ex, ey + 46, "egg cluster", 10, LAB, "middle")
    s += T(18, 526, "River bottom", 12, LAB)
    s += scene_note(548, "Not to scale. Keep the bait just above the rocks.")
    main = (H, s)

    v = [("stop", "stop", None), (None, "gap", 8), ("bead1", "bead", None), (None, "gap", 4), ("float", "slipfloat", None),
         (None, "gap", 10), ("weight", "eggsinker", None), (None, "gap", 4), ("bead2", "bead", None), (None, "gap", 4),
         ("swivel", "swivel", None), ("leader", "gap", 40), ("hook", "hook", {"bait": "eggs"})]
    steps = build_steps(v, [
        ("Tie a bobber stop, add a bead", ["stop", "bead1"], "stop + bead"),
        ("Thread the slip float on", ["float"], "float"),
        ("Add the weight and a second bead", ["weight", "bead2"], "weight + bead"),
        ("Tie on a swivel (improved clinch)", ["swivel"], "swivel"),
        ("Tie on a leader and your jig or bait", ["leader", "hook"], "leader + bait"),
    ], scale=1.25)
    # step 6: set depth
    b = water_fill(80, 242) + surface(80) + riverbed(236, 260, seed=7)
    sv, an, end = stack(80, 52, [("stop", "stop", None), (None, "gap", 3), ("b", "bead", None), ("f", "slipfloat", {}),
                                 (None, "gap", 74), ("w", "eggsinker", None), (None, "gap", 4), ("s", "swivel", None),
                                 (None, "gap", 18)], scale=0.8)
    b += sv
    hx, hy = end
    h, _ = k_hook(HOOK, 0.7, "eggs")
    b += f'<g transform="translate({f(hx)} {f(hy)}) rotate(-70)">{h}</g>'
    b += T(98, 166, "too deep:", 11, ACC, "start", 600) + T(98, 179, "bait drags", 11, ACC, "start") + T(98, 192, "and snags", 11, ACC, "start")
    sv2, an2, end2 = stack(270, 52, [("stop", "stop", None), (None, "gap", 3), ("b", "bead", None), ("f", "slipfloat", {}),
                                     ("w", "eggsinker", None), (None, "gap", 4), ("s", "swivel", None),
                                     (None, "gap", 10)], scale=0.8)
    b += sv2
    hx2, hy2 = end2
    b += f'<g transform="translate({f(hx2)} {f(hy2)})">{h}</g>'
    b += dim_v(300, hy2 + 26, 232, "1–2 ft", None, "right")
    b += T(292, 140, "just right", 11, ACC, "start", 600)
    b += arrow(150, 108, 200, 108, ACC, 2) + T(175, 98, "slide the stop", 10.5, ACC, "middle") + T(175, 124, "to shorten", 10.5, ACC, "middle")
    steps.append(("Set depth: bait 1–2 ft off bottom", b, 260))
    # step 7: cast, drift, mend (top view)
    b = topview_river(48, 200)
    b += current_arrows([(22, 182, 36), (300, 182, 36)])
    b += angler(250, 212)
    b += curve_arrow("M250 206 Q170 140 112 96", (112, 96), (120, 101), ACC)
    b += C(106, 92, 4.5, LINE, 1.4, BAIT)
    b += curve_arrow("M112 88 Q200 70 296 88", (296, 88), (288, 86), WATER, 1.6, "2 5")
    b += C(302, 90, 4.5, LINE, 1.4, BAIT)
    b += T(24, 128, "1  cast upstream", 11, ACC, "start", 600)
    b += T(206, 66, "2  float drifts with the current", 11, WATER, "middle", 600)
    b += T(262, 124, "3  mend slack", 11, LAB, "start") + T(276, 138, "line upstream", 11, LAB, "start")
    b += T(262, 158, "4  float dips?", 11, ACC, "start", 600) + T(276, 172, "set the hook", 11, ACC, "start", 600)
    steps.append(("Cast upstream, drift, mend", b, 222))
    save("slip-bobber-river", main, steps, "Slip bobber (float) rig for rivers")


# ====================================================================== 2 fixed float
@rig
def fixed_float_river():
    H = 500
    s = water_fill(76, 470) + riverbed(466, H, seed=9) + surface(76)
    s += current_arrows([(220, 150, 70), (230, 178, 56), (40, 446, 34)])
    s += T(220, 140, "current", 10.5, WATER, "start", 600)
    items = [("main", "gap", 14), ("float", "fixedfloat", None), ("l1", "gap", 112), ("shot1", "shot", None),
             (None, "gap", 12), ("shot2", "shot", None), (None, "gap", 12), ("shot3", "shot", None), (None, "gap", 26),
             ("swivel", "swivel", None), ("leader", "gap", 66), ("hook", "hook", {"bait": "eggs"})]
    svg, an, end = stack(140, 40, items)
    s += rod(0, 18, 50, 28) + P("M50 28 Q100 32 140 40", LINE, 1.6) + svg
    fy_top = an["float:top"][1]
    s += dim_v(110, 76, end[1], "Depth", "= float to bait.\nSlide the float\nto change it.", "left")
    s += dim_v(176, end[1] + 4, 460, "just off bottom", None, "right")
    s += label(144, fy_top + 3, 200, 40, "Rubber float stops", "pin the float to the line")
    s += label(an["float"][0] + 8, an["float"][1], 222, 104, "Fixed float", "does not slide")
    s += label(an["shot2"][0] + 4, an["shot2"][1], 200, 268, "Split shot", "spread out down the line")
    s += label(an["swivel"][0] + 4, an["swivel"][1], 200, 318, "Swivel")
    s += label(an["leader"][0] + 1, an["leader"][1], 200, 366, "Leader 18–24 in")
    s += label(an["hook"][0] + 5, an["hook"][1] - 4, 200, 410, "Hook + bait", "eggs, shrimp or a jig")
    s += T(18, 488, "Best for shallow runs. For deep holes, use a slip float.", 10.5, LAB, op=0.7)
    main = (H, s)
    v = [("float", "fixedfloat", None), ("l1", "gap", 20), ("shot1", "shot", None), (None, "gap", 8), ("shot2", "shot", None),
         (None, "gap", 8), ("shot3", "shot", None), (None, "gap", 14), ("swivel", "swivel", None), ("leader", "gap", 30),
         ("hook", "hook", {"bait": "eggs"})]
    steps = build_steps(v, [
        ("Slide the float on, pin it with rubbers", ["float"], "float + rubbers"),
        ("Pinch on split shot, spread out", ["l1", "shot1", "shot2", "shot3"], "split shot"),
        ("Tie on a swivel, leader and bait", ["swivel", "leader", "hook"], "swivel + leader + bait"),
    ], scale=1.1, x0=34)
    b = water_fill(70, 216) + surface(70) + riverbed(210, 236, seed=10)
    sv, an, end = stack(150, 38, [("float", "fixedfloat", None), ("l", "gap", 30), ("s1", "shot", None), (None, "gap", 6),
                                  ("s2", "shot", None), (None, "gap", 12), ("sw", "swivel", None), (None, "gap", 26),
                                  ("h", "hook", {"bait": "eggs", "s": 0.8})], scale=0.8)
    b += sv
    b += arrow(176, 70, 176, 44, ACC, 2) + arrow(176, 82, 176, 108, ACC, 2)
    b += T(188, 62, "slide float up = deeper", 11, ACC, "start", 600) + T(188, 100, "slide down = shallower", 11, ACC, "start", 600)
    b += dim_v(176, end[1] + 2, 206, "", None) + T(186, 192, "bait just off bottom", 10.5, LAB, "start")
    steps.append(("Set depth by sliding the float", b, 236))
    save("fixed-float-river", main, steps, "Fixed float rig for rivers")


# ====================================================================== 3 drift fishing corky & yarn
@rig
def drift_corky_yarn():
    H = 450
    s = water_fill(60, 384) + riverbed(380, H, seed=12) + surface(60)
    s += current_arrows([(150, 100, 80), (176, 130, 60), (190, 254, 40)])
    s += T(150, 90, "current", 10.5, WATER, "start", 600)
    main_items = [("main", "gap", 288), ("bead", "bead", None), ("swivel", "swivel", None)]
    sv, an, end = stack(40, 30, main_items, angle=-20)
    s += P("M0 18 Q22 22 40 30", LINE, 2)
    # sliding snap + lead hangs from a ring just above the bead
    rx, ry = an["main:end"]
    rx, ry = rx - 6.5, ry - 18
    s += sv + pencil_lead(rx, ry, 380 - ry - 24)
    s += taps(rx, 380)
    lv = [("leader", "gap", 112), ("corky", "corky", None), (None, "gap", 3), ("hook", "hook", {"bait": "yarn"})]
    sv2, an2, end2 = stack(end[0], end[1], lv, angle=-100)
    s += sv2
    s += label(40 + 150 * 0.342 + 2, 30 + 150 * 0.94, 110, 172, "Mainline")
    s += label(rx - 4, ry, 112, 250, "Sliding snap", "rides on the line", "end")
    s += label(rx - 5, ry + 23, 112, 296, "Rubber tubing", "holds the lead", "end")
    s += label(rx - 3, ry + 50, 112, 340, "Pencil lead", "or a slinky", "end")
    s += label(an["bead"][0] + 3, an["bead"][1] + 2, 172, 350, "Bead")
    s += label(an["swivel"][0] + 3, an["swivel"][1] + 4, 172, 368, "Barrel swivel")
    s += label(an2["leader"][0], an2["leader"][1] - 2, 196, 262, "Leader 12–48 in")
    s += label(an2["corky"][0], an2["corky"][1] - 8, 250, 214, "Corky", "floats the hook up")
    hx, hy = an2["hook"]
    s += label(hx + 2, hy + 8, 268, 344, "Hook + yarn", "in the egg loop")
    s += T(rx - 30, 378 - 6, "tick, tick", 10.5, ACC, "end", 600)
    # slinky inset
    s += (f'<rect x="300" y="132" width="46" height="70" rx="8" fill="rgba(15,20,26,0.6)" stroke="{LAB}" '
          f'stroke-width="0.8" stroke-dasharray="3 3" opacity="0.8"/>') + slinky(323, 140) + T(323, 196, "slinky", 10, LAB, "middle")
    s += scene_note(440, "Use just enough lead to tick bottom now and then.")
    main = (H, s)
    v = [("snap", "snapswivel", None), (None, "gap", 4), ("bead", "bead", None), (None, "gap", 4), ("swivel", "swivel", None),
         ("leader", "gap", 56), ("corky", "corky", None), (None, "gap", 3), ("hook", "hook", {"bait": None})]
    steps = []
    b, an, e = card(v, ["snap", "bead", "swivel"], ["snap", "bead", "swivel"], "snap + bead + swivel", scale=1.3, x0=34)
    b += T(40, 140, "slide the snap and bead on, then tie the swivel", 10.5, LAB)
    steps.append(("Slide on a snap and bead, tie a swivel", b, 150))
    b, an, e = card(v, ["snap", "bead", "swivel", "leader", "hook"], ["leader", "hook"], "leader + hook", scale=1.3, x0=34)
    b += T(40, 140, "snell the hook with an egg-loop knot", 10.5, LAB)
    steps.append(("Tie a leader with an egg-loop hook", b, 150))
    v2 = [x if x[0] != "hook" else ("hook", "hook", {"bait": "yarn"}) for x in v]
    b, an, e = card(v2, ["snap", "bead", "swivel", "leader", "corky", "hook"], ["corky", "hook"], "corky + yarn", scale=1.3, x0=34)
    b += T(40, 140, "slide the corky down; pinch yarn in the egg loop", 10.5, LAB)
    steps.append(("Add a corky and a tuft of yarn", b, 150))
    # step 4: hang the lead
    b, an, e = card(v2, ["snap", "bead", "swivel", "leader", "corky", "hook"], [], None, scale=1.3, x0=34, y0=70)
    sx, sy = an["snap:end"]
    b += pencil_lead(sx + 2, sy + 4, 40, ACC).replace(HOOK, ACC)
    b += T(sx + 14, sy + 52, "push pencil lead into the tubing on the snap", 11, ACC, "start", 600)
    steps.append(("Hang the lead on the snap", b, 150))
    # step 5: top view drift
    b = topview_river(48, 200)
    b += current_arrows([(22, 66, 36), (300, 66, 36)])
    b += angler(180, 212)
    b += curve_arrow("M180 206 Q130 130 82 96", (82, 96), (89, 101), ACC)
    b += C(76, 92, 4.5, LINE, 1.4, BAIT)
    b += curve_arrow("M82 92 Q180 64 272 104", (272, 104), (265, 99), WATER, 1.6, "2 5")
    b += C(278, 108, 4.5, LINE, 1.4, BAIT)
    b += P("M180 206 L76 92", LAB, 0.8, dash="2 3") + P("M180 206 L278 108", LAB, 0.8, dash="2 3")
    b += T(70, 140, "cast up", 11, ACC, "end", 600) + T(70, 153, "30–45°", 11, ACC, "end", 600)
    b += T(288, 140, "drift until", 11, LAB, "start") + T(288, 153, "30–45°", 11, LAB, "start") + T(288, 166, "downstream", 11, LAB, "start")
    b += T(180, 80, "bait bounces along the bottom", 11, WATER, "middle", 600)
    steps.append(("Cast up and across, let it bounce down", b, 222))
    save("drift-corky-yarn", main, steps, "Drift fishing with corky and yarn")


# ====================================================================== 4 plunking
@rig
def plunking_winged_bobber():
    H = 470
    s = water_fill(120, 400) + surface(120)
    s += riverbed(392, H, seed=14)
    s += f'<path d="M0 112 L40 116 C70 124 92 250 120 394 L120 {H} L0 {H} Z" fill="{BG}"/>'
    s += f'<path d="M0 112 L40 116 C70 124 92 250 120 394 L120 {H} L0 {H} Z" fill="rgba(174,185,197,0.08)" stroke="{ROCK_S}" stroke-width="1.6"/>'
    s += current_arrows([(220, 206, 70), (230, 234, 56)])
    s += T(220, 196, "current", 10.5, WATER, "start", 600)
    # rod in sand spike
    s += P("M34 116 L34 98", LAB, 2.4) + P("M28 101 Q34 108 40 101", LAB, 2) + rod(16, 121, 120, 40, 3.5)
    mi = [("main", "gap", 336), ("bead", "bead", None), ("swivel", "swivel", None)]
    sv, an, end = stack(120, 40, mi, angle=-11.5)
    s += sv
    sx, sy = an["main:end"]
    sx -= 1; sy -= 8
    # sinker slider: sleeve on the line + short dropper to pyramid
    s += f'<rect x="{f(sx-3.5)}" y="{f(sy-7)}" width="7" height="12" rx="2" transform="rotate(-13.7 {f(sx)} {f(sy)})" fill="rgba(141,154,169,0.4)" stroke="{HOOK}" stroke-width="1.6"/>'
    s += P(f"M{f(sx)} {f(sy+4)} L{f(sx-6)} {f(sy+16)}", LINE, 1.6) + pyramid(sx - 6, sy + 18)
    lv = [("leader", "gap", 96), ("bead2", "redbead", None), ("wing", "winged", None), (None, "gap", 2), ("hook", "hook", {"bait": "yarn"})]
    sv2, an2, end2 = stack(end[0], end[1], lv, angle=-102)
    s += sv2
    for dx in (0, 6):
        wx, wy = an2["wing"]
        s += P(f"M{f(wx-4+dx)} {f(wy-22)} A16 16 0 0 1 {f(wx+14+dx)} {f(wy-12)}", ACC, 1.2, op=0.7 - dx * 0.06)
    s += label(70, 82, 140, 40, "Rod in a sand-spike holder", "watch the rod tip")
    s += label(120 + 110 * 0.2 + 1, 40 + 110 * 0.98, 166, 150, "Mainline 15–25 lb")
    s += label(sx - 3, sy - 4, 100, 300, "Sinker slider", "slides on the line", "end")
    s += label(sx - 12, sy + 32, 100, 344, "Pyramid sinker", "4–8 oz to hold", "end")
    s += label(an["bead"][0] + 2, an["bead"][1] + 2, 140, 424, "Bead")
    s += label(an["swivel"][0] + 2, an["swivel"][1] + 3, 186, 424, "Swivel")
    s += label(an2["leader"][0], an2["leader"][1] - 3, 206, 316, "Leader 1–3 ft")
    s += label(an2["wing"][0] + 2, an2["wing"][1] - 24, 236, 262, "Winged bobber", "spins, lifts the hook")
    s += label(an2["hook"][0] + 4, an2["hook"][1] + 10, 262, 424, "Hook + yarn", "or eggs / shrimp")
    s += scene_note(462, "Plunk soft water on an inside bend as the river drops.")
    main = (H, s)
    v = [("slider", "eggsinker", None), (None, "gap", 4), ("bead", "bead", None), (None, "gap", 4), ("swivel", "swivel", None),
         ("leader", "gap", 50), ("bead2", "redbead", None), ("wing", "winged", None), (None, "gap", 2), ("hook", "hook", {"bait": "yarn"})]
    steps = []
    b, an, e = card(v, ["bead", "swivel"], ["bead", "swivel"], None, scale=1.3, x0=40)
    px, py = an["slider"] if "slider" in an else (40, 96)
    b += (f'<rect x="20" y="91.5" width="14" height="9" rx="2" fill="rgba(141,154,169,0.4)" stroke="{ACC}" stroke-width="1.6"/>')
    b += new_tag(70, 86, "slider + bead + swivel")
    steps.append(("Thread a sinker slider and bead, tie a swivel", b, 150))
    v2 = [x for x in v if x[0] != "slider"]
    b, an, e = card(v2, ["bead", "swivel", "leader", "bead2", "wing", "hook"], ["leader", "bead2", "wing", "hook"], "leader + bead + winged bobber + hook", scale=1.3, x0=40)
    b += f'<rect x="20" y="91.5" width="14" height="9" rx="2" fill="rgba(141,154,169,0.4)" stroke="{LINE}" stroke-width="1.6" opacity="0.6"/>'
    steps.append(("Build the leader: bead, winged bobber, hook", b, 150))
    b, an, e = card(v2, ["bead", "swivel", "leader", "bead2", "wing", "hook"], [], None, scale=1.3, x0=40, y0=70)
    b += f'<rect x="20" y="65.5" width="14" height="9" rx="2" fill="rgba(141,154,169,0.4)" stroke="{LINE}" stroke-width="1.6"/>'
    b += P("M27 75 L27 88", ACC, 1.8) + pyramid(27, 90, ACC)
    b += T(46, 140, "clip a 4–8 oz pyramid sinker to the slider", 11, ACC, "start", 600)
    steps.append(("Clip on the sinker", b, 150))
    b = topview_river(40, 196)
    b += current_arrows([(150, 66, 50), (230, 66, 50)])
    b += f'<path d="M150 196 Q190 150 260 196 Z" fill="{WATER}" fill-opacity="0.18"/>'
    b += T(206, 186, "soft inside edge", 10.5, WATER, "middle", 600)
    b += angler(110, 208)
    b += curve_arrow("M112 202 Q150 160 190 172", (190, 172), (183, 170), ACC)
    b += C(194, 172, 4, LINE, 1.4, BAIT)
    b += T(24, 132, "cast a short way (about", 11, LAB) + T(24, 146, "20 ft), set the rod in a", 11, LAB) + T(24, 160, "holder, watch the tip", 11, LAB)
    b += T(246, 130, "fish may pass", 11, ACC, "start", 600) + T(246, 144, "right at your feet", 11, ACC, "start", 600)
    steps.append(("Cast to soft water, rod in the holder", b, 222))
    save("plunking-winged-bobber", main, steps, "Plunking rig with a winged bobber")

# ====================================================================== 5 back-trolling plugs
@rig
def back_trolling_plugs():
    H = 380
    s = water_fill(110, 330) + riverbed(326, H, seed=21) + surface(110)
    s += current_arrows([(14, 272, 38), (58, 272, 38)])
    s += T(14, 262, "current", 10.5, WATER, "start", 600)
    s += driftboat(78, 110, 1.0)
    # rods in holders at the bow (downstream end)
    s += rod(112, 100, 146, 68, 3) + P("M108 104 L116 96", LAB, 2.4)
    # distance marker (bobber stop) right at the rod tip
    s += f'<g transform="translate(150 70) rotate(-60)">{k_stop()[0]}</g>'
    s += P("M146 68 Q190 80 204 192", LINE, 1.8)
    sv, an, end = stack(204, 192, [("swivel", "beadchain", None), ("leader", "gap", 54), ("snap", "duolock", None)], angle=-38)
    s += sv
    pv, pan, pend = stack(end[0], end[1], [("plug", "plug", None)], angle=-104)
    s += pv
    px, py = pan["plug"]
    for i in range(3):
        s += P(f"M{f(px-6+i*8)} {f(py-22)} q4 -5 8 0", ACC, 1.3, op=0.8 - i * 0.2)
    # oars pull upstream; boat slips down slower than the current
    s += arrow(40, 70, 6, 70, ACC, 2) + T(42, 60, "row upstream", 10.5, ACC, "start", 600)
    s += arrow(40, 150, 76, 150, ACC, 2, dash="4 3") + T(14, 172, "boat slips down slower", 10.5, ACC, "start") + T(14, 185, "than the current", 10.5, ACC, "start")
    s += dim_h(150, 262, 30, "plug 40–50 ft back")
    s += label(128, 84, 200, 54, "Rod in holder", None)
    s += label(150, 72, 200, 92, "Distance marker", "bobber stop at the rod tip")
    s += label(194, 120, 230, 128, "Mainline", "30 lb braid")
    s += label(an["swivel"][0] + 3, an["swivel"][1], 156, 232, "Bead-chain swivel", None, "end")
    s += label(an["leader"][0], an["leader"][1], 186, 270, "Leader ~5 ft", "fluorocarbon", "end")
    s += label(an["snap"][0] - 1, an["snap"][1] + 3, 202, 308, "Duo-lock snap", None, "end")
    s += label(px + 8, py - 8, 268, 214, "Plug", "wobbles hard")
    lx, ly = pan["plug:top"]
    s += label(lx + 2, ly + 13, 276, 312, "Diving lip", "pulls it down")
    s += scene_note(370, "Not to scale. Plugs work the tail-out of a run, near bottom.")
    main = (H, s)
    v = [("swivel", "beadchain", None), ("leader", "gap", 70), ("snap", "duolock", None), ("plug", "plug", None)]
    steps = build_steps(v, [
        ("Tie a swivel to the braid mainline", ["swivel"], "bead-chain swivel"),
        ("Add ~5 ft of fluorocarbon and a snap", ["leader", "snap"], "leader + snap"),
        ("Clip on the plug", ["plug"], "plug"),
    ], scale=1.3, x0=30)
    # step 4: let out 40-50 ft (marker at rod tip)
    b = rod(30, 120, 120, 70, 3.5) + P("M120 70 Q210 80 290 112", LINE, 1.8)
    b += f'<g transform="translate(124 72) rotate(-60)">{k_stop(ACC)[0]}</g>'
    b += f'<g transform="translate(290 112) rotate(-104) scale(0.8)">{k_plug()[0]}</g>'
    b += T(60, 146, "stop knot reaches the rod tip", 11, ACC, "start", 600) + T(60, 160, "= same 40–50 ft on every rod", 11, LAB)
    b += dim_h(124, 290, 54, "40–50 ft")
    steps.append(("Let line out to the marker", b, 172))
    # step 5: top view, wall of plugs, rows against current
    b = topview_river(46, 200)
    b += current_arrows([(20, 64, 40), (20, 186, 40)])
    b += boat_top(110, 123, 74, 30, kicker=False)
    b += P("M98 108 L84 96 M98 138 L84 150", LAB, 2.4)
    b += arrow(78, 123, 40, 123, ACC, 2) + T(30, 112, "row up", 10.5, ACC, "middle", 600)
    for yy in (108, 123, 138):
        b += P(f"M147 {yy} L276 {yy}", LINE, 1.2, op=0.7) + f'<ellipse cx="284" cy="{yy}" rx="9" ry="4" fill="rgba(242,179,91,0.3)" stroke="{ACC}" stroke-width="1.6"/>'
    b += T(282, 164, "a 'wall' of plugs", 11, ACC, "middle", 600) + T(282, 178, "side by side", 11, LAB, "middle")
    b += T(212, 92, "ease the boat down the run", 11, LAB, "middle")
    b += T(212, 228 - 10, "rod dips, pops up, then buries = fish on", 11, ACC, "middle", 600)
    steps.append(("Hold against the current, slip down", b, 236))
    save("back-trolling-plugs", main, steps, "Back-trolling plugs from a drift boat")


# ====================================================================== 6 spinner / spoon casting
@rig
def spinner_spoon_river():
    H = 520
    s = T(14, 22, "SPINNER", 11, LAB, "start", 700, 0.8)
    sv, an, end = stack(24, 74, [("main", "gap", 40), ("swivel", "swivel", None), ("leader", "gap", 30), ("spinner", "spinner", None)],
                        angle=-90, scale=1.5)
    s += sv
    bx, by = an["spinner"]
    s += label(an["swivel"][0], an["swivel"][1] + 6, 40, 124, "Swivel", "stops line twist")
    s += label(bx - 26, by - 30, 104, 34, "Blade", "spins and thumps")
    s += label(bx + 4, by - 2, 250, 40, "Body")
    hx, hy = an["spinner:end"]
    s += label(hx - 10, hy + 16, 190, 128, "Single siwash hook", "1/0–2/0, no trebles")
    s += T(14, 156, "SPOON", 11, LAB, "start", 700, 0.8)
    sv, an2, end2 = stack(24, 190, [("main", "gap", 40), ("swivel", "swivel", None), ("leader", "gap", 30), ("spoon", "spoon", None)],
                          angle=-90, scale=1.5)
    s += sv
    sx, sy = an2["spoon"]
    s += label(sx - 18, sy - 8, 170, 160, "Spoon", "wobbles side to side")
    rx, ry = an2["spoon:top"]
    s += label(rx + 6, ry, 110, 236, "Split ring")
    s += label(an2["main"][0], an2["main"][1], 24, 236, "Mainline", None)
    # top view
    y1, y2 = 268, 486
    s += topview_river(y1, y2)
    s += current_arrows([(16, 284, 40), (300, 284, 40)])
    s += T(16, 300, "current", 10.5, WATER, "start", 600)
    s += f'<ellipse cx="300" cy="340" rx="44" ry="18" fill="{WATER}" fill-opacity="0.2"/>'
    s += T(300, 344, "frog water", 10.5, WATER, "middle", 600)
    s += angler(230, 498)
    s += curve_arrow("M230 492 Q170 400 112 330", (112, 330), (118, 338), ACC)
    s += C(108, 326, 4.5, LINE, 1.4, ACC)
    s += curve_arrow("M114 332 C200 330 262 400 238 474", (238, 474), (242, 466), WATER, 1.6, "2 5")
    s += T(118, 318, "1  cast ~45° upstream", 11, ACC, "start", 600)
    s += T(20, 370, "2  let it sink", 11, LAB, "start") + T(34, 384, "(count down)", 10.5, LAB, "start", op=0.75)
    s += T(20, 412, "3  reel slowly as it", 11, LAB, "start") + T(34, 426, "swings downstream", 11, LAB, "start")
    s += T(20, 452, "feel it thump?", 11, ACC, "start", 600) + T(34, 466, "that's the right speed", 11, ACC, "start", 600)
    s += T(14, 512, "Coho rest in slow, deep 'frog water'. Pinks like steady runs.", 10.5, LAB, op=0.7)
    main = (H, s)
    v = [("swivel", "swivel", None), ("leader", "gap", 40), ("spinner", "spinner", None)]
    steps = []
    b, an, e = card(v, ["swivel", "leader", "spinner"], ["spinner"], "single siwash hook", scale=1.4, x0=40)
    hx, hy = an["spinner:end"]
    b += T(40, 140, "swap any treble for a single hook before you fish", 10.5, LAB)
    steps.append(("Put a single hook on the lure", b, 150))
    b, an, e = card(v, ["swivel", "leader", "spinner"], ["swivel"], "swivel", scale=1.4, x0=40)
    b += T(40, 140, "a swivel ahead of the lure keeps line from twisting", 10.5, LAB)
    steps.append(("Tie on a swivel and short leader", b, 150))
    b = topview_river(46, 186)
    b += current_arrows([(20, 64, 40), (300, 64, 40)])
    b += angler(220, 198)
    b += curve_arrow("M220 192 Q160 130 100 92", (100, 92), (107, 97), ACC)
    b += C(96, 88, 4.5, LINE, 1.4, ACC)
    b += P("M96 88 L96 120", ACC, 1.4, dash="2 3") + T(88, 128, "count 3, 4, 5…", 11, ACC, "end", 600)
    b += T(270, 118, "deeper water =", 11, LAB, "start") + T(270, 132, "count longer", 11, LAB, "start")
    steps.append(("Cast ~45° upstream, let it sink", b, 210))
    b = topview_river(46, 186)
    b += current_arrows([(20, 64, 40), (300, 64, 40)])
    b += angler(220, 198)
    b += C(96, 88, 4.5, LINE, 1.4, ACC)
    b += curve_arrow("M98 94 Q140 150 212 180", (212, 180), (204, 176), WATER, 1.6, "2 5")
    b += T(196, 104, "reel just fast enough", 11, ACC, "start", 600) + T(196, 118, "to feel it thump", 11, ACC, "start", 600)
    b += T(196, 140, "fast current: reel slower", 11, LAB, "start") + T(196, 154, "slow water: reel faster", 11, LAB, "start")
    steps.append(("Slow retrieve as it swings", b, 210))
    save("spinner-spoon-river", main, steps, "Spinners and spoons for river coho and pinks")


# ====================================================================== 7 side-drifting
@rig
def side_drifting():
    H = 470
    s = topview_river(40, 270, seed=8)
    s += T(14, 30, "TOP VIEW", 11, LAB, "start", 700, 0.8) + T(346, 30, "bank", 10.5, LAB, "end", op=0.7)
    s += current_arrows([(250, 256, 40), (300, 256, 40)])
    s += T(340, 246, "current", 10.5, WATER, "end", 600)
    s += boat_top(170, 196, 90, 34)
    s += T(170, 236, "boat drifts down", 10.5, LAB, "middle") + arrow(140, 244, 200, 244, LAB, 1.4, 5)
    for (bx, by, tx, ty) in [(152, 184, 90, 70), (190, 184, 160, 70)]:
        s += P(f"M{bx} {by} L{tx} {ty}", LINE, 1.4)
        s += C(tx, ty, 4.5, LINE, 1.4, PINK)
        s += arrow(tx + 8, ty, tx + 44, ty, ACC, 1.6, 5, dash="3 3")
    s += arrow(222, 196, 258, 196, ACC, 1.6, 5, dash="3 3")
    s += T(226, 82, "baits drift at", 11, ACC, "start", 600) + T(226, 96, "the same speed", 11, ACC, "start", 600) + T(226, 110, "as the boat", 11, ACC, "start", 600)
    s += T(14, 100, "Cast ~45°", 12, LAB) + T(14, 114, "upstream,", 12, LAB) + T(14, 128, "near the bank", 10.5, LAB, op=0.75)
    s += P("M84 108 L112 112", LAB, 0.8, op=0.8) + C(112, 112, 1.8, "none", 0, LAB)
    s += label(117, 196, 14, 220, "Kicker motor", "slows the boat")
    s += label(186, 204, 260, 150, "Boat")
    # side view inset
    sy = 314
    s += T(14, 300, "SIDE VIEW", 11, LAB, "start", 700, 0.8)
    s += water_fill(sy, 440) + surface(sy) + riverbed(436, H - 12, seed=5)
    s += f'<path d="M40 {sy-12} L104 {sy-12} L96 {sy+2} L46 {sy+2} Z" fill="rgba(232,237,242,0.10)" stroke="{LINE}" stroke-width="2"/>'
    s += P(f"M92 {sy-12} L112 {sy-34}", LINE, 2.6) + P(f"M112 {sy-34} Q144 {sy-14} 150 428", LINE, 1.6)
    s += f'<rect x="147" y="426" width="6" height="12" rx="3" fill="{LEAD}" stroke="{LINE}" stroke-width="1.2" transform="rotate(-60 150 432)"/>'
    lv = [("leader", "gap", 110), ("hook", "hook", {"bait": "yarn"})]
    sv, an, end = stack(154, 430, lv, angle=-96)
    s += sv + taps(150, 438)
    s += label(148, 430, 20, 392, "Pencil lead", "taps every 3–5 s")
    s += label(an["leader"][0], an["leader"][1] - 2, 206, 396, "Leader")
    hx, hy = an["hook"]
    s += label(hx, hy - 6, 256, 372, "Yarnie or roe")
    s += label(140, sy + 30, 190, sy + 26, "10 lb hi-vis mainline")
    s += scene_note(H - 4, "Concept view, not to scale.")
    main = (H, s)
    steps = []
    v = [("swivel", "swivel", None), ("leader", "gap", 70), ("hook", "hook", {"bait": "yarn"})]
    b, an, e = card(v, ["swivel", "leader", "hook"], ["leader", "hook"], "pre-tied leader + yarnie", scale=1.4, x0=30)
    b += T(30, 142, "tie lots of leaders at home; you will lose some", 10.5, LAB)
    steps.append(("Pre-tie leaders with yarnies", b, 152))
    b = topview_river(46, 190) + current_arrows([(20, 176, 36), (300, 176, 36)])
    b += boat_top(180, 150, 80, 30)
    b += P("M170 138 L100 72", LINE, 1.6) + C(98, 70, 4.5, LINE, 1.4, PINK)
    b += T(110, 108, "cast ~45° up,", 11, ACC, "end", 600) + T(110, 122, "near the bank", 11, ACC, "end", 600)
    b += T(250, 100, "take up slack", 11, LAB, "start") + T(250, 114, "right away", 11, LAB, "start")
    steps.append(("Cast up and in toward the bank", b, 204))
    b = water_fill(66, 176) + surface(66) + riverbed(172, 200, seed=13)
    b += P("M40 40 Q90 60 120 160", LINE, 1.6) + f'<rect x="117" y="160" width="6" height="12" rx="3" fill="{LEAD}" stroke="{LINE}" stroke-width="1.2" transform="rotate(-60 120 166)"/>'
    b += P("M124 164 Q190 150 250 156", LINE, 1.6) + C(254, 156, 4.5, LINE, 1.4, PINK)
    b += taps(120, 174) + T(140, 110, "tap … tap … tap", 12, ACC, "start", 600) + T(140, 126, "every 3–5 seconds", 11, LAB)
    b += T(140, 142, "too many taps? lighter lead", 11, LAB)
    steps.append(("Use just enough lead to tap bottom", b, 200))
    b = P("M40 170 L196 52", LAB, 2, op=0.5, dash="4 4") + T(200, 48, "still", 10.5, LAB, "start", op=0.7)
    b += P("M40 170 C110 112 160 76 192 78", LINE, 3.5) + P("M192 78 C204 79 212 86 216 96", ACC, 3)
    b += P("M216 96 Q236 120 250 176", LINE, 1.2)
    b += T(232, 92, "tip bends down", 11, ACC, "start", 600) + T(232, 106, "and loads up?", 11, ACC, "start", 600) + T(232, 124, "set the hook", 11, ACC, "start", 600)
    b += T(40, 194, "Hold the rod at 10 o'clock and watch the tip.", 10.5, LAB)
    steps.append(("Watch the tip, set on anything odd", b, 206))
    save("side-drifting", main, steps, "Side-drifting (concept)")


# ====================================================================== 8 slip-sinker floating bait
@rig
def slip_sinker_floating_bait():
    H = 400
    s = water_fill(60, 340) + lakebed(334, H, seed=4) + surface(60)
    s += rod(0, 30, 34, 22) + P("M34 22 Q50 26 58 40", LINE, 1.6)
    sv, an, end = stack(58, 40, [("main", "gap", 278), ("sinker", "eggsinker", None), ("bead", "bead", None), ("swivel", "swivel", None)],
                        angle=-24)
    s += sv
    lv = [("leader", "gap", 150), ("hook", "treble", None)]
    sv2, an2, end2 = stack(end[0], end[1], lv, angle=196)
    s += sv2
    dx, dy = an2["hook"]
    s += dim_v(332, dy + 18, 330, "above", "the weeds", "left")
    s += label(58 + 120 * 0.407 + 2, 40 + 120 * 0.914, 110, 140, "Mainline 4–6 lb")
    s += label(an["sinker"][0] - 6, an["sinker"][1], 120, 282, "Sliding egg sinker", "1/4–1/2 oz", "end")
    s += label(an["bead"][0] - 4, an["bead"][1] + 2, 120, 316, "Bead", None, "end")
    s += label(an["swivel"][0] - 3, an["swivel"][1] + 4, 128, 372, "Swivel", None, "end")
    s += label(an2["leader"][0] + 1, an2["leader"][1], 220, 236, "Leader 2–4 lb", "2–3 ft to start")
    s += label(dx + 8, dy - 6, 224, 140, "Floating dough bait", "molded over the hook")
    hx, hy = an2["hook:top"]
    s += label(hx + 3, hy - 1, 252, 198, "Small treble", "size 16–18")
    s += scene_note(392, "The bait floats up off the bottom; the line slides through the sinker.")
    main = (H, s)
    v = [("sinker", "eggsinker", None), (None, "gap", 4), ("bead", "bead", None), (None, "gap", 4), ("swivel", "swivel", None),
         ("leader", "gap", 80), ("hook", "treble", None)]
    steps = build_steps(v, [
        ("Slide a sinker, then a bead, onto the line", ["sinker", "bead"], "sinker + bead"),
        ("Tie on a small swivel", ["swivel"], "swivel"),
        ("Add a light leader and a tiny treble", ["leader", "hook"], "leader + treble"),
    ], scale=1.35, x0=30)
    b = f'<g transform="translate(120 64) scale(2.4)">{k_treble_dough()[0]}</g>'
    b += T(180, 96, "pinch a pea-size ball", 11, ACC, "start", 600) + T(180, 110, "and cover the whole hook", 11, LAB)
    b += T(180, 124, "so it floats", 11, LAB)
    steps.append(("Mold dough bait over the treble", b, 150))
    b = water_fill(60, 186) + lakebed(182, 210, seed=9) + surface(60)
    b += P("M20 40 Q60 50 120 170", LINE, 1.6) + f'<ellipse cx="122" cy="172" rx="5" ry="8" transform="rotate(-24 122 172)" fill="{LEAD}"/>'
    b += P("M126 178 Q150 130 156 100", LINE, 1.6) + C(157, 96, 6, "#A9C24D", 1, DOUGH)
    b += T(176, 100, "let it sink, reel up the slack,", 11, LAB) + T(176, 114, "set the rod down and wait", 11, LAB)
    b += T(176, 140, "rod tip twitches = a bite", 11, ACC, "start", 600)
    steps.append(("Cast, tighten up, wait", b, 210))
    save("slip-sinker-floating-bait", main, steps, "Slip-sinker floating bait rig for lake trout")


# ====================================================================== 9 worm and bobber
@rig
def worm_and_bobber():
    H = 400
    s = water_fill(100, 350) + lakebed(344, H, seed=6) + surface(100)
    s += rod(0, 40, 60, 54) + P("M60 54 Q110 66 150 77", LINE, 1.6)
    sv, an, end = stack(150, 77, [("bobber", "roundbobber", None), ("line", "gap", 150), ("shot", "shot", None), (None, "gap", 12),
                                  ("hook", "hook", {"bait": "worm", "s": 1.2})])
    s += sv
    s += dim_v(116, an["bobber:end"][1] + 2, an["hook:top"][1], "1½–3 ft", "bobber to hook", "left")
    s += label(an["bobber"][0] + 13, an["bobber"][1] - 4, 196, 66, "Round bobber", "clips on the line")
    s += label(an["line"][0] + 1, an["line"][1], 196, 180, "Fishing line")
    s += label(an["shot"][0] + 4, an["shot"][1], 196, 254, "Split shot", "just above the hook")
    hx, hy = an["hook"]
    s += label(hx + 2, hy - 10, 196, 296, "Hook, size 8")
    s += label(hx - 20, hy + 22, 196, 330, "Worm", "a piece is plenty")
    s += f'<g transform="translate(300 112)">' + P("M-16 0 Q-8 -6 0 0 Q8 6 16 0", WATER, 1.4) + "</g>"
    s += T(292, 140, "bobber dunks?", 11, ACC, "middle", 600) + T(292, 154, "reel and lift!", 11, ACC, "middle", 600)
    s += scene_note(392, "Great first rig for kids at a stocked lake.")
    main = (H, s)
    v = [("bobber", "roundbobber", None), ("line", "gap", 90), ("shot", "shot", None), (None, "gap", 10), ("hook", "hook", {"bait": None})]
    v2 = [x if x[0] != "hook" else ("hook", "hook", {"bait": "worm"}) for x in v]
    steps = []
    for title, shown, hl, tag, items in [
        ("Tie a size 8 hook to the line", ["hook"], ["hook"], "hook", v),
        ("Pinch a split shot just above the hook", ["shot", "hook"], ["shot"], "split shot", v),
        ("Clip a bobber 1½–3 ft up the line", ["bobber", "line", "shot", "hook"], ["bobber"], "bobber", v),
        ("Thread on a piece of worm", ["bobber", "line", "shot", "hook"], ["hook"], "worm", v2),
    ]:
        b, an, e = card(items, shown, hl, tag, scale=1.35, x0=30)
        steps.append((title, b, 150))
    b = water_fill(110, 176) + surface(110)
    b += rod(10, 104, 130, 46) + P("M130 46 Q190 60 232 92", LINE, 1.4)
    b += f'<g transform="translate(232 92)">{k_roundbobber()[0]}</g>'
    b += P("M212 124 Q232 118 252 124 M204 134 Q232 126 260 134", WATER, 1.4)
    b += T(268, 100, "it bobs,", 11, LAB) + T(268, 114, "then dunks:", 11, ACC, "start", 600) + T(268, 128, "reel + lift!", 11, ACC, "start", 600)
    b += T(20, 170, "Wait for the bobber to go under, then reel in slack and lift.", 10.5, LAB)
    steps.append(("Watch the bobber", b, 190))
    save("worm-and-bobber", main, steps, "Worm and bobber for kids")


# ====================================================================== trolling scenes (10-12)
ANG = 44.0   # the trolled line slants down and back behind the boat


def troll_scene(items, scale, H=400, speed="", boat_x=300, note=""):
    s = water_fill(60, H - 40) + lakebed(H - 44, H, seed=3, weeds=False) + surface(60)
    s += motorboat(boat_x, 60, 1.0)
    s += rod(boat_x - 38, 48, boat_x - 78, 20, 3)
    sx0, sy0 = boat_x - 86, 100
    s += P(f"M{boat_x-78} 20 Q{boat_x-90} 60 {sx0} {sy0}", LINE, 1.8)
    sv, an, end = stack(sx0, sy0, items, angle=ANG, scale=scale)
    s += sv
    s += T(14, 26, f"Troll {speed}", 12, ACC, "start", 600) + arrow(22 + 6.7 * (len(speed) + 6), 22, 54 + 6.7 * (len(speed) + 6), 22, ACC, 2)
    s += label(boat_x - 81, 52, boat_x - 104, 70, "Mainline", None, "end")
    s += T(14, H - 22, note, 10.5, LAB, op=0.75)
    return s, an, end


def ul(an, key, text, sub=None, dx=-26, dy=-30, at=None):
    """Label up-left of a diagonal part."""
    x, y = an[key] if at is None else at
    return label(x - 4, y - 4, x + dx, y + dy, text, sub, "end")


def dr(an, key, text, sub=None, dx=24, dy=34, at=None):
    """Label down-right of a diagonal part."""
    x, y = an[key] if at is None else at
    return label(x + 4, y + 4, x + dx, y + dy, text, sub, "start")


@rig
def lake_troll_wedding_ring():
    H = 400
    items = [("keel", "keel", None), (None, "gap", 16), ("troll", "laketroll", {"n": 3}), ("leader", "gap", 44),
             ("ring", "weddingring", None)]
    s, an, end = troll_scene(items, 1.0, H, "1.2–2.0 mph", note="Summer: troll near the thermocline, often 15–50 ft down.")
    s += ul(an, "keel", "Trolling sinker", "optional, adds depth", -16, -22)
    s += ul(an, "troll", "Lake troll", "flashing blades", -30, -22)
    rx, ry = an["troll:top"]
    s += dr(an, "troll", "Rudder", "stops line twist", 24, 4, at=(rx - 8, ry + 12))
    s += dr(an, "troll:end", "Swivel ring", None, 24, 22)
    s += dr(an, "leader", "Leader 12–18 in", None, 22, 26)
    s += label(an["ring"][0] + 2, an["ring"][1] - 12, 14, an["ring"][1] - 60, "Wedding ring", "spinner + beads")
    s += dr(an, "ring", "Piece of worm", "or a kernel of corn", 26, 18, at=(an["ring:end"][0] + 6, an["ring:end"][1] - 6))
    s += scene_note(H - 8, "Not to scale. The line slants down behind the boat.")
    v = [("troll", "laketroll", {"n": 4}), ("leader", "gap", 50), ("ring", "weddingring", None)]
    steps = build_steps(v, [
        ("Tie the lake troll to your mainline", ["troll"], "lake troll"),
        ("Add a 12–18 in leader", ["leader"], "leader"),
        ("Snap on a wedding ring, add worm", ["ring"], "wedding ring + worm"),
    ], scale=1.15, x0=30, y0=100)
    b = water_fill(60, 186) + surface(60) + motorboat(290, 60)
    b += P("M262 46 Q250 110 220 130 L40 130", LINE, 1.4)
    b += f'<g transform="translate(150 130) rotate(90) scale(0.7)">{k_laketroll(n=3)[0]}</g>'
    b += P("M120 150 C150 164 180 136 210 150", ACC, 1.6, dash="4 4")
    b += T(40, 176, "Go slow, and make gentle S-turns to change the speed.", 10.5, LAB)
    b += arrow(250, 30, 320, 30, ACC, 2) + T(286, 22, "1.2–2.0 mph", 11, ACC, "middle", 600)
    steps.append(("Troll slowly, with S-turns", b, 190))
    save("lake-troll-wedding-ring", (H, s), steps, "Trolling a wedding ring behind a lake troll")


@rig
def kokanee_dodger():
    H = 400
    items = [("weight", "keel", None), (None, "gap", 24), ("chain", "beadchain", None), ("dodger", "dodger", None),
             ("leader", "gap", 36), ("lure", "hoochie", {"bait": "corn"})]
    s, an, end = troll_scene(items, 0.98, H, "0.8–1.4 mph", note="Kokanee hold mid-depth; deeper on bright days.")
    s += ul(an, "weight", "Inline weight", "or a downrigger", -16, -22)
    s += dr(an, "chain", "Bead-chain swivel", None, 22, 22)
    s += ul(an, "dodger", "Dodger 4–6 in", "swings side to side", -22, -24)
    s += dr(an, "leader", "Leader", "short: 2–2½× dodger", 22, 24)
    lx, ly = an["lure"]
    s += label(lx - 2, ly - 10, 14, ly - 40, "Hoochie", "two hooks")
    s += dr(an, "lure", "White corn or maggots", "one or two per hook", 26, 10, at=(an["lure:end"][0] + 4, an["lure:end"][1] - 8))
    s += f'<g fill="{PINK}" opacity="0.7"><circle cx="{f(lx+16)}" cy="{f(ly-14)}" r="2"/><circle cx="{f(lx+24)}" cy="{f(ly-8)}" r="1.6"/><circle cx="{f(lx+12)}" cy="{f(ly-22)}" r="1.4"/></g>'
    s += label(lx + 22, ly - 12, lx + 60, ly - 46, "Shrimp scent", "gel or cured shrimp")
    s += scene_note(H - 8, "Not to scale. The line slants down behind the boat.")
    v = [("chain", "beadchain", None), ("dodger", "dodger", None), ("leader", "gap", 40), ("lure", "hoochie", {"bait": "corn"})]
    steps = build_steps(v, [
        ("Tie a bead-chain swivel to the mainline", ["chain"], "swivel"),
        ("Clip on a 4–6 in dodger", ["dodger"], "dodger"),
        ("Add a short leader and two-hook lure", ["leader", "lure"], "leader + lure"),
    ], scale=1.25, x0=30)
    b = P("M20 84 L60 84", LINE, 2, dash="2 4") + f'<g transform="translate(60 84) rotate(-90) scale(2)">{k_hoochie_tandem(bait="corn")[0]}</g>'
    b += f'<g fill="{PINK}" opacity="0.7"><circle cx="246" cy="70" r="2.6"/><circle cx="256" cy="80" r="2"/><circle cx="240" cy="96" r="1.8"/></g>'
    b += T(262, 84, "scent", 11, PINK, "start", 600)
    b += T(40, 146, "One kernel of corn or two small maggots per hook,", 11, ACC, "start", 600)
    b += T(40, 162, "plus a dab of shrimp scent. Don't overload the hooks.", 11, LAB)
    steps.append(("Bait lightly, add scent", b, 176))
    b = water_fill(60, 186) + surface(60) + motorboat(290, 60)
    b += P("M262 46 Q250 110 220 130 L40 130", LINE, 1.4)
    b += f'<g transform="translate(110 130) rotate(90) scale(0.8)">{k_dodger()[0]}</g>'
    b += arrow(250, 30, 320, 30, ACC, 2) + T(286, 22, "0.8–1.4 mph", 11, ACC, "middle", 600)
    b += T(40, 166, "Go slow. S-turns and stop-and-go speed changes", 10.5, LAB) + T(40, 180, "can trigger a strike. Repeat what works.", 10.5, LAB)
    steps.append(("Troll slowly at the fish's depth", b, 190))
    save("kokanee-dodger", (H, s), steps, "Kokanee dodger rig with corn, maggots and shrimp scent")


@rig
def sockeye_dodger_red_hook():
    H = 400
    items = [("weight", "keel", None), (None, "gap", 20), ("chain", "beadchain", None), ("dodger", "dodger", {"length": 92}),
             ("leader", "gap", 48), ("hooks", "tandem", {"c": BAIT, "s": 0.9})]
    s, an, end = troll_scene(items, 0.9, H, "0.8–1.2 mph", note="Lake sockeye: most bites come 20–50 ft down.")
    s += ul(an, "weight", "Weight or downrigger", "to reach the fish", -16, -22)
    s += dr(an, "chain", "Bead-chain swivel", None, 22, 22)
    s += ul(an, "dodger", "Big dodger", "8 in or more", -22, -24)
    s += dr(an, "leader", "Leader 12–16 in", "stout, 20–25 lb", 22, 24)
    s += dr(an, "hooks", "Bare red hook(s)", "size 1 to 4/0, one or two", 26, 20)
    s += scene_note(H - 8, "Not to scale. Check bait and hook rules for each lake.")
    v = [("chain", "beadchain", None), ("dodger", "dodger", {"length": 80}), ("leader", "gap", 50), ("hooks", "tandem", {"c": BAIT, "s": 0.9})]
    steps = build_steps(v, [
        ("Tie a bead-chain swivel to the mainline", ["chain"], "swivel"),
        ("Clip on a big dodger", ["dodger"], "dodger"),
        ("Short heavy leader to a bare red hook", ["leader", "hooks"], "leader + red hooks"),
    ], scale=1.2, x0=30)
    b = water_fill(60, 186) + surface(60) + motorboat(290, 60)
    b += P("M262 46 Q250 110 220 130 L40 130", LINE, 1.4)
    b += f'<g transform="translate(110 130) rotate(90) scale(0.9)">{k_dodger(length=80)[0]}</g>'
    b += arrow(250, 30, 320, 30, ACC, 2) + T(286, 22, "0.8–1.2 mph", 11, ACC, "middle", 600)
    b += T(40, 166, "As slow as the boat will go. Stagger rod depths", 10.5, LAB) + T(40, 180, "until one gets bit, then match it.", 10.5, LAB)
    steps.append(("Troll very slowly, find the depth", b, 190))
    save("sockeye-dodger-red-hook", (H, s), steps, "Sockeye: bare red hook behind a dodger")



if __name__ == "__main__":
    ids = sys.argv[1:] or list(DRAW)
    for i in ids:
        DRAW[i]()
        print("drew", i)
