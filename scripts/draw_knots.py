"""Draw every knot diagram for SalishTides (site/rigs/<id>-<n>.svg and site/rigs/<id>.svg).

All art is original and hand-placed. Run: python3 scripts/draw_knots.py
"""
import pathlib, sys
sys.path.insert(0, str(pathlib.Path(__file__).parent))
import math
from knotkit import Fig, LINE, TAG, LABEL, rope, trefoil, hook_h

OUT = pathlib.Path(__file__).resolve().parent.parent / "site/rigs"
OUT.mkdir(parents=True, exist_ok=True)
KNOTS = {}


def knot(fn):
    KNOTS[fn.__name__.replace("_", "-")] = fn
    return fn


def save(kid, figs, name):
    for i, f in enumerate(figs[:-1], 1):
        (OUT / f"{kid}-{i}.svg").write_text(f.svg(f"{name}, step {i}: {f.caption}"))
    (OUT / f"{kid}.svg").write_text(figs[-1].svg(f"{name}, finished"))


# ---------------------------------------------------------------------------
@knot
def improved_clinch():
    E = (90, 110)
    figs = []

    def base(f, eye_front=30):
        f.hook(*E, eye_front=eye_front)
        f.strand(f"M94 110 L352 110", LINE, z=20)   # standing line, enters eye from the right

    # 1 thread
    f = Fig(step=1, caption="Pass 6 in (15 cm) of line through the eye")
    base(f)
    f.tag("M86 110 C64 110 50 104 40 92", z=25)
    f.end_dot(40, 92)
    f.arrow("M34 80 C40 46 96 40 150 70")
    f.label("standing line", 300, 136, 300, 111, anchor="middle")
    f.label("tag end", 22, 128, 42, 96, anchor="start")
    f.label("eye", 120, 160, 92, 118, anchor="start")
    figs.append(f)

    # 2 wrap
    f = Fig(step=2, caption="Wrap the tag around the line 5 times")
    base(f)
    f.tag("M86 110 C62 110 58 82 84 80 C110 78 132 92 150 100", z=25)
    xe, ye = f.coil(150, 110, 5, 18, 10, z_back=15, z_front=30)
    f.tag(f"M{xe} {ye} C{xe + 14} {ye - 4} {xe + 24} {ye - 14} {xe + 28} {ye - 26}", z=30)
    f.end_dot(xe + 28, ye - 26)
    f.arrow("M262 90 C282 92 284 128 262 130", z=90)
    f.label("5 turns", 195, 145, 195, 121, anchor="middle")
    f.label("small loop by the eye", 30, 62, 112, 96, anchor="start")
    figs.append(f)

    # 3 through small loop
    f = Fig(step=3, caption="Bring the tag back through the small loop")
    base(f)
    f.tag("M86 110 C62 110 58 82 84 80 C110 78 132 92 150 100", z=25)
    xe, ye = f.coil(150, 110, 5, 18, 10, z_back=15, z_front=30)
    # tag returns over the top, down through the small loop (over the curl, under the line)
    f.tag(f"M{xe} {ye} C{xe + 34} {ye - 14} {xe + 20} 46 190 46 C150 46 124 64 118 84", z=35)
    f.tag("M118 84 C116 92 115 98 114 104", z=36)
    f.tag("M114 104 C113 112 112 120 110 130", z=12)   # passes under the standing line
    f.end_dot(110, 130, z=13)
    f.arrow("M118 142 C140 158 200 150 200 82")
    f.label("big loop", 290, 58, 222, 64, anchor="start")
    figs.append(f)

    # 4 back through big loop
    f = Fig(step=4, caption="…then back up through the big loop")
    base(f)
    f.tag("M86 110 C62 110 58 82 84 80 C110 78 132 92 150 100", z=25)
    xe, ye = f.coil(150, 110, 5, 18, 10, z_back=15, z_front=30)
    f.tag(f"M{xe} {ye} C{xe + 34} {ye - 14} {xe + 20} 46 190 46 C150 46 124 64 118 84", z=35)
    f.tag("M118 84 C116 92 115 98 114 104", z=36)
    f.tag("M114 104 C112 122 124 132 150 132 C176 132 186 118 190 98", z=8)  # behind line + coils
    f.tag("M190 98 C192 84 194 72 196 64", z=37)
    f.tag("M196 64 C198 52 200 42 204 30", z=34)  # under the return arc? no: over
    f.end_dot(204, 30, z=60)
    f.label("tag goes behind, up through the big loop", 352, 172, anchor="end")
    figs.append(f)

    # 5 wet and pull
    f = Fig(step=5, caption="Wet it, pull the line, slide it down. Trim.")
    f.hook(*E, eye_front=30)
    f.strand("M94 110 L352 110", LINE, z=20)
    f.tag("M86 110 C78 110 78 101 92 101 C96 101 98 102 100 103", z=25)
    f.coil(100, 110, 5, 9, 7, z_back=15, z_front=30, lean=0.12)
    f.tag("M145 103 C150 99 152 92 152 86", z=31)
    f.end_dot(152, 86)
    f.pull(240, 96, 0, 50)
    f.label("pull the standing line", 350, 86, anchor="end")
    f.scissors(160, 76)
    f.label("trim, leave 1/8 in", 172, 60, anchor="start")
    figs.append(f)

    # finished
    f = Fig(h=200)
    f.hook(90, 80, eye_front=30)
    f.strand("M94 80 L352 80", LINE, z=20)
    f.tag("M86 80 C79 80 79 72 92 72 C96 72 98 72 100 73", z=25)
    f.coil(100, 80, 5, 9, 7, z_back=15, z_front=30, lean=0.12)
    f.tag("M145 73 C148 71 150 68 151 65", z=31)
    f.end_dot(151, 65)
    f.label("improved clinch knot", 12, 22, anchor="start")
    f.label("5 turns, snugged neatly", 200, 128, 122, 87, anchor="start")
    f.label("tag end, trimmed", 200, 48, 151, 65, anchor="start")
    f.label("eye", 40, 60, 86, 74, anchor="start")
    f.label("standing line", 300, 104, 300, 81, anchor="middle")
    figs.append(f)
    save("improved-clinch", figs, "Improved clinch knot")


# ---------------------------------------------------------------------------
@knot
def palomar():
    figs = []
    def split(f, x, y):
        f.strand(f"M{x} {y - 2.5} C{x + 20} {y - 2.5} {x + 36} {y - 6} 352 {y - 6}", LINE, z=21)
        f.tag(f"M{x} {y + 2.5} C{x + 14} {y + 4} {x + 20} {y + 12} {x + 22} {y + 22}", z=21)
        f.end_dot(x + 22, y + 22)

    # 1
    f = Fig(h=230, step=1, caption="Double 6 in of line; push the loop through")
    f.hook(150, 110, s=0.85, eye_front=40)
    rope(f, [(300, 110), (220, 110), (150, 110)], z=20, style="double")
    rope(f, [(150, 110), (110, 110), (70, 110), (52, 110)], z=21, style="double", colors=(TAG, TAG))
    split(f, 300, 110)
    f.arrow("M46 124 C40 170 110 196 170 186")
    f.label("loop", 52, 88, 56, 106, anchor="middle")
    f.label("tag end", 330, 150, 322, 134, anchor="middle")
    f.label("standing line", 340, 92, 340, 104, anchor="end")
    figs.append(f)

    TP = trefoil(165, 90, 24, math.pi / 3 + 0.35, math.pi / 3 - 0.35 + 2 * math.pi, n=36)
    TAIL = [(236, 66), (252, 62), (264, 80), (266, 120), (258, 160), (248, 180)]

    def teardrop(f, x, y, d, z=22, color=TAG):
        f.strand(d.format(l=x - 3.5, r=x + 3.5, y=y), color, z)

    # 2 loose overhand
    f = Fig(h=250, step=2, caption="Tie a loose overhand knot")
    f.hook(165, 90 + 3 * 24, s=0.7, eye_front=40)
    rope(f, [(300, 40)] + TP + TAIL, z=20, style="double", split=len(TP) + 1)
    f.strand("M244.5 180 C238 204 236 236 252 236 C268 236 262 204 251.5 180", TAG, 19)
    split(f, 300, 40)
    f.arrow("M240 244 C200 256 120 246 124 200")
    f.label("loop end", 350, 222, 262, 222, anchor="end")
    f.label("hook hangs in the knot", 12, 236, 160, 200, anchor="start")
    figs.append(f)

    # 3 loop over hook
    f = Fig(h=250, step=3, caption="Pass the loop over the hook")
    f.hook(165, 162, s=0.7, eye_front=40)
    rope(f, [(300, 40)] + TP + TAIL[:-1] + [(254, 168)], z=20, style="double", split=len(TP) + 1)
    # the open loop now rings the hook shank: front arc over the hook, back arc behind it
    f.strand("M250.5 168 C246 196 196 222 140 210", TAG, 45)
    f.strand("M140 210 C120 206 130 186 160 182 C200 176 240 172 257.5 168", TAG, 5, opacity=0.6, halo=0)
    split(f, 300, 40)
    f.arrow("M120 196 C100 170 110 140 140 128")
    f.label("slide it up past the eye", 348, 240, anchor="end")
    figs.append(f)

    def finished(f, y=120):
        x = 150
        f.hook(x, y, s=0.85, eye_front=26)
        # doubled line through the eye
        rope(f, [(x + 34, y), (x + 10, y), (x - 6, y)], z=20, style="double")
        # the loop, now wrapped down around the hook's neck in front of the shank
        rope(f, [(x - 6, y), (x - 20, y + 4), (x - 16, y + 20), (x, y + 22), (x + 18, y + 18), (x + 30, y + 6)], z=28, style="double", colors=(TAG, TAG))
        # the overhand, snugged on top
        f.add(f'<path d="M{x + 22} {y - 10} C{x + 34} {y - 12} {x + 40} {y + 8} {x + 28} {y + 12}" fill="none" stroke="#0F141A" stroke-width="7" stroke-linecap="round"/>'
              f'<path d="M{x + 22} {y - 10} C{x + 34} {y - 12} {x + 40} {y + 8} {x + 28} {y + 12}" fill="none" stroke="#E8EDF2" stroke-width="2.4" stroke-linecap="round"/>'
              f'<path d="M{x + 30} {y - 12} C{x + 42} {y - 12} {x + 48} {y + 8} {x + 36} {y + 12}" fill="none" stroke="#0F141A" stroke-width="7" stroke-linecap="round"/>'
              f'<path d="M{x + 30} {y - 12} C{x + 42} {y - 12} {x + 48} {y + 8} {x + 36} {y + 12}" fill="none" stroke="#E8EDF2" stroke-width="2.4" stroke-linecap="round"/>', 32)
        f.strand(f"M{x + 40} {y - 3} C{x + 70} {y - 3} {x + 120} {y - 4} 352 {y - 4}", LINE, z=29)
        f.tag(f"M{x + 42} {y + 4} C{x + 50} {y + 8} {x + 52} {y + 14} {x + 52} {y + 20}", z=29)
        f.end_dot(x + 52, y + 20)

    # 4 tighten
    f = Fig(h=230, step=4, caption="Wet it, pull both ends tight, trim")
    finished(f)
    f.pull(260, 104, 0, 50)
    f.pull(206, 148, 80, 22)
    f.scissors(222, 150)
    f.label("pull line and tag together", 348, 206, anchor="end")
    figs.append(f)

    f = Fig(h=200)
    f.label("palomar knot", 12, 22)
    finished(f, 90)
    f.label("loop, around the hook", 12, 160, 136, 112, anchor="start")
    f.label("overhand knot", 200, 50, 186, 78, anchor="start")
    f.label("tag end", 230, 132, 202, 110, anchor="start")
    f.label("standing line", 300, 70, 300, 85, anchor="middle")
    figs.append(f)
    save("palomar", figs, "Palomar knot")


# ---------------------------------------------------------------------------
@knot
def uni():
    figs = []
    E = (70, 116)
    def base(f):
        f.hook(*E, s=0.85, eye_front=40)
        f.strand("M74 116 L352 116", LINE, z=20)

    f = Fig(step=1, caption="Thread the eye; lay the tag back")
    base(f)
    f.tag("M66 116 C52 116 50 102 64 102 L250 102", z=22)
    f.end_dot(250, 102)
    f.arrow("M258 96 C300 70 270 40 230 46")
    f.label("tag end", 200, 80, 246, 101, anchor="end")
    f.label("standing line", 348, 146, 330, 117, anchor="end")
    figs.append(f)

    def loop(f, n=6):
        f.tag("M66 116 C52 116 50 102 64 102 L262 102 C300 102 300 50 250 50 C190 50 140 60 132 96", z=22)
        xe, ye = f.coil(132, 109, n, 17, 14, z_back=15, z_front=30)
        return xe, ye

    f = Fig(step=2, caption="Make a loop, wrap 6 times through it")
    base(f)
    xe, ye = loop(f)
    f.tag(f"M{xe} {ye} C{xe + 8} {ye - 6} {xe + 10} {ye - 12} {xe + 8} {ye - 22}", z=31)
    f.end_dot(xe + 8, ye - 22)
    f.label("wrap around both lines", 132, 160, 170, 124, anchor="start")
    f.label("loop", 290, 40, 268, 56, anchor="start")
    figs.append(f)

    f = Fig(step=3, caption="Pull the tag to snug the wraps")
    base(f)
    f.tag("M66 116 C52 116 50 102 64 102 L150 102", z=22)
    f.coil(150, 109, 6, 9, 9, z_back=15, z_front=30, lean=0.12)
    f.tag("M204 100 C214 94 226 82 236 70", z=31)
    f.end_dot(236, 70)
    f.pull(238, 66, -50, 30)
    f.label("knot still loose on the line", 150, 160, 176, 120, anchor="start")
    figs.append(f)

    f = Fig(step=4, caption="Pull the line to slide it to the eye. Trim.")
    base(f)
    f.tag("M66 116 C56 116 56 104 76 104", z=22)
    f.coil(76, 110, 6, 8, 8, z_back=15, z_front=30, lean=0.12)
    f.tag("M124 102 C130 98 132 92 132 86", z=31)
    f.end_dot(132, 86)
    f.pull(250, 104, 0, 50)
    f.scissors(144, 80)
    f.label("leave 1/8 in of tag", 156, 64, anchor="start")
    figs.append(f)

    f = Fig(h=200)
    f.label("uni knot", 12, 22)
    f.hook(70, 80, s=0.85, eye_front=40)
    f.strand("M74 80 L352 80", LINE, z=20)
    f.tag("M66 80 C56 80 56 68 76 68", z=22)
    f.coil(76, 74, 6, 8, 8, z_back=15, z_front=30, lean=0.12)
    f.tag("M124 66 C128 64 130 61 131 58", z=31)
    f.end_dot(131, 58)
    f.label("6 wraps", 150, 130, 100, 84, anchor="start")
    f.label("tag end, trimmed", 150, 42, 131, 58, anchor="start")
    f.label("eye", 30, 60, 66, 74, anchor="start")
    f.label("standing line", 300, 104, 300, 81, anchor="middle")
    figs.append(f)
    save("uni", figs, "Uni knot")


# ---------------------------------------------------------------------------
@knot
def double_uni():
    figs = []
    A, B = 100, 112   # y of line A (from left) and line B (from right)
    def overlap(f, a_end=300, b_end=60):
        f.strand(f"M8 {A} L150 {A}", LINE, z=20)
        f.strand(f"M352 {B} L210 {B}", LINE, z=20)

    f = Fig(step=1, caption="Overlap the two line ends by about 6 in")
    overlap(f)
    f.tag(f"M150 {A} L300 {A}", z=20, halo=0); f.end_dot(300, A)
    f.tag(f"M210 {B} L60 {B}", z=21, halo=0); f.end_dot(60, B)
    f.label("main line", 12, 84, 30, A - 1, anchor="start")
    f.label("leader", 348, 136, 330, B + 1, anchor="end")
    f.label("tag", 300, 84, 300, A - 2, anchor="middle")
    f.label("tag", 60, 136, 60, B + 2, anchor="middle")
    figs.append(f)

    f = Fig(step=2, caption="With the main-line tag, tie a uni around both")
    overlap(f)
    f.tag(f"M210 {B} L60 {B}", z=21, halo=0); f.end_dot(60, B)
    f.tag(f"M150 {A} L310 {A} C344 {A} 344 52 300 52 C262 52 226 60 218 96", z=22)
    xe, ye = f.coil(218, 106, 5, 15, 14, z_back=15, z_front=30)
    f.tag(f"M{xe} {ye} C{xe + 6} {ye - 6} {xe + 8} {ye - 12} {xe + 6} {ye - 20}", z=31); f.end_dot(xe + 6, ye - 20)
    f.label("5 turns (8–10 on braid)", 210, 160, 250, 121, anchor="start")
    figs.append(f)

    f = Fig(step=3, caption="Repeat with the leader tag, other way")
    overlap(f)
    f.tag(f"M150 {A} L240 {A}", z=22)
    f.coil(240, 106, 5, 8, 9, z_back=15, z_front=30, lean=0.12)
    f.tag(f"M280 97 C288 92 290 84 290 76", z=31); f.end_dot(290, 76)
    f.tag(f"M210 {B} L50 {B} C16 {B} 16 160 60 160 C98 160 134 152 142 116", z=22)
    xe, ye = f.coil(142, 106, 5, -15, 14, z_back=15, z_front=30, start_top=False)
    f.tag(f"M{xe} {ye} C{xe - 6} {ye + 6} {xe - 8} {ye + 12} {xe - 6} {ye + 20}", z=31); f.end_dot(xe - 6, ye + 20)
    f.label("first knot, snugged", 226, 60, 262, 96, anchor="start")
    figs.append(f)

    def two_knots(f, ax, bx, y=106):
        f.strand(f"M8 {y - 6} L{ax} {y - 6}", LINE, z=20)
        f.strand(f"M352 {y + 6} L{bx} {y + 6}", LINE, z=20)
        f.tag(f"M{ax} {y - 6} L{bx + 46} {y - 6}", z=21)
        f.tag(f"M{bx} {y + 6} L{ax - 46} {y + 6}", z=21)
        f.coil(bx, y, 5, 8, 9, z_back=15, z_front=30, lean=0.12)
        f.coil(ax, y, 5, -8, 9, z_back=15, z_front=30, lean=0.12, start_top=False)
        f.tag(f"M{bx + 40} {y - 9} C{bx + 46} {y - 13} {bx + 48} {y - 18} {bx + 48} {y - 24}", z=31); f.end_dot(bx + 48, y - 24)
        f.tag(f"M{ax - 40} {y + 9} C{ax - 46} {y + 13} {ax - 48} {y + 18} {ax - 48} {y + 24}", z=31); f.end_dot(ax - 48, y + 24)

    f = Fig(step=4, caption="Pull the main lines apart; knots meet. Trim.")
    two_knots(f, 172, 188)
    f.pull(70, 86, 180, 46)
    f.pull(290, 126, 0, 46)
    f.scissors(244, 70); f.scissors(116, 146)
    f.label("wet first, pull hard", 180, 196, anchor="middle")
    figs.append(f)

    f = Fig(h=200)
    f.label("double uni knot", 12, 22)
    two_knots(f, 178, 182, 96)
    f.label("main line", 12, 80, 30, 90, anchor="start")
    f.label("leader", 348, 130, 330, 102, anchor="end")
    f.label("two uni knots, locked together", 180, 160, 180, 104, anchor="middle")
    figs.append(f)
    save("double-uni", figs, "Double uni knot")


# ---------------------------------------------------------------------------
@knot
def snell():
    figs = []
    Y = 110
    def hk(f):
        hook_h(f, 300, Y, L=180, eye_front=40, point_up=False)

    f = Fig(step=1, caption="Push 8 in of line through the eye")
    hk(f)
    f.strand(f"M352 {Y + 5} L304 {Y + 5}", LINE, z=20)
    f.tag(f"M296 {Y + 5} L130 {Y + 5}", z=20); f.end_dot(130, Y + 5)
    f.label("lay the tag along the shank", 140, 70, 200, Y + 4, anchor="start")
    f.label("standing line", 348, 140, 334, Y + 6, anchor="end")
    f.arrow(f"M124 {Y + 14} C104 {Y + 50} 150 {Y + 64} 200 {Y + 56}")
    figs.append(f)

    def looped(f):
        f.strand(f"M352 {Y + 5} L304 {Y + 5}", LINE, z=20)
        f.tag(f"M296 {Y + 5} L128 {Y + 5} C104 {Y + 5} 100 {Y + 50} 140 {Y + 52} C190 {Y + 54} 236 {Y + 40} 248 {Y + 14}", z=22)

    f = Fig(step=2, caption="Bring the tag back to make a loop")
    hk(f); looped(f)
    f.end_dot(248, Y + 14)
    f.arrow(f"M256 {Y + 6} C268 {Y - 26} 230 {Y - 34} 222 {Y - 8}")
    f.label("loop", 160, Y + 82, 150, Y + 52, anchor="middle")
    figs.append(f)

    f = Fig(step=3, caption="Wrap shank and lines 7 times, toward the eye")
    hk(f)
    f.strand(f"M352 {Y + 5} L304 {Y + 5}", LINE, z=20)
    f.tag(f"M296 {Y + 5} L128 {Y + 5} C104 {Y + 5} 100 {Y + 50} 140 {Y + 52} C170 {Y + 53} 160 {Y + 30} 150 {Y + 14}", z=22)
    xe, ye = f.coil(150, Y + 4, 7, 17, 11, z_back=15, z_front=30, start_top=False)
    f.tag(f"M{xe} {ye} C{xe + 8} {ye + 8} {xe + 6} {ye + 20} {xe - 2} {ye + 30}", z=31); f.end_dot(xe - 2, ye + 30)
    f.label("7 wraps through the loop", 140, 66, 200, Y - 7, anchor="start")
    figs.append(f)

    def done(f, y=Y):
        hook_h(f, 300, y, L=180, eye_front=40, point_up=False)
        f.strand(f"M352 {y + 5} L304 {y + 5}", LINE, z=20)
        f.tag(f"M296 {y + 5} L226 {y + 5}", z=20)
        f.coil(226, y + 2, 7, 9, 8, z_back=15, z_front=30, lean=0.12, start_top=False)
        f.tag(f"M289 {y + 10} C292 {y + 14} 292 {y + 18} 290 {y + 22}", z=31); f.end_dot(290, y + 22)

    f = Fig(step=4, caption="Pull tight; line exits on the point side")
    done(f)
    f.pull(320, Y + 22, 0, 30)
    f.scissors(302, Y + 30)
    f.label("line leaves the eye on the point side", 348, 182, anchor="end")
    figs.append(f)

    f = Fig(h=200)
    f.label("snell knot", 12, 22)
    done(f, 90)
    f.label("wraps", 200, 150, 240, 102, anchor="middle")
    f.label("shank", 150, 60, 170, 88, anchor="middle")
    f.label("point side", 318, 150, 296, 97, anchor="middle")
    f.label("standing line", 348, 70, 340, 94, anchor="end")
    f.label("line pulls in line with the shank", 12, 190, anchor="start")
    figs.append(f)
    save("snell", figs, "Snell knot")


# ---------------------------------------------------------------------------
@knot
def snell_tandem():
    figs = []
    Y = 112
    def trailing(f, x=118, y=Y, s=0.62):
        hook_h(f, x, y, L=110, s=s, eye_front=40, point_up=False)
        f.coil(x - 46, y + 2, 5, 7, 6, z_back=15, z_front=30, lean=0.12, start_top=False)
        f.strand(f"M{x - 48} {y + 4} L{x - 4} {y + 4}", LINE, z=20)

    f = Fig(step=1, caption="Snell the trailing (smaller) hook first")
    trailing(f)
    f.strand(f"M122 {Y + 4} L352 {Y + 4}", LINE, z=20)
    f.label("3/0 trailing hook", 40, 186, 70, 140, anchor="start")
    f.label("long end of leader", 348, 96, 330, Y + 3, anchor="end")
    figs.append(f)

    FX = 318
    def front(f):
        hook_h(f, FX, Y, L=96, s=0.8, eye_front=40, point_up=False)

    f = Fig(step=2, caption="Pass the long end through the front eye twice")
    trailing(f); front(f)
    f.strand(f"M122 {Y + 4} L314 {Y + 4}", LINE, z=20)
    # first pass comes out of the eye, hangs as a loop under the shank, then goes through again
    f.tag(f"M322 {Y + 4} C338 {Y + 6} 340 {Y + 30} 320 {Y + 50} C296 {Y + 72} 236 {Y + 70} 232 {Y + 46} "
          f"C228 {Y + 24} 270 {Y - 6} 314 {Y - 3}", z=22)
    f.tag(f"M322 {Y - 3} L352 {Y - 3}", z=22)
    f.label("loop", 214, Y + 86, 236, Y + 60, anchor="middle")
    f.label("4/0 front hook", 150, 62, 250, Y - 3, anchor="start")
    f.label("to the rod", 348, 86, 346, Y - 4, anchor="end")
    figs.append(f)

    f = Fig(step=3, caption="Wrap the loop around the shank 7 times")
    trailing(f); front(f)
    f.strand(f"M122 {Y + 4} L314 {Y + 4}", LINE, z=20)
    f.tag(f"M322 {Y - 3} L352 {Y - 3}", z=22)
    f.tag(f"M322 {Y + 4} C330 {Y + 6} 330 {Y - 6} 304 {Y - 8}", z=31)
    xe, ye = f.coil(304, Y + 1, 7, -7, 9, z_back=15, z_front=30, lean=0.2)
    f.tag(f"M{xe} {ye} C{xe - 10} {ye + 10} {xe - 6} {Y + 62} {xe + 22} {Y + 62} C{xe + 46} {Y + 62} {xe + 46} {Y + 30} {xe + 36} {Y + 12}", z=12)
    f.arrow(f"M{xe - 14} {Y + 52} C{xe - 30} {Y + 20} {xe - 24} {Y - 24} {xe + 2} {Y - 22}")
    f.label("rest of the loop", 120, Y + 70, xe + 4, Y + 54, anchor="start")
    f.pull(330, Y - 16, -10, 22)
    f.label("work from the eye toward the bend", 12, 218, anchor="start")
    f.label("then pull the rod end", 348, 62, anchor="end")
    figs.append(f)

    f = Fig(step=4, caption="Set the gap to fit your bait; pull tight")
    trailing(f); front(f)
    f.strand(f"M122 {Y + 4} L314 {Y + 4}", LINE, z=20)
    f.coil(272, Y + 2, 6, 7, 7, z_back=15, z_front=30, lean=0.12, start_top=False)
    f.strand(f"M322 {Y - 2} L352 {Y - 2}", LINE, z=22)
    f.pull(330, Y - 16, 0, 22)
    f.add(f'<path d="M118 {Y + 70} L240 {Y + 70} M118 {Y + 64} L118 {Y + 76} M240 {Y + 64} L240 {Y + 76}" stroke="#AEB9C5" stroke-width="1"/>', 100)
    f.label("about 3–4 in for a 5–6 in herring", 179, Y + 90, anchor="middle")
    figs.append(f)

    f = Fig(h=210)
    f.label("two-hook (tandem) mooching leader", 12, 22)
    trailing(f, 110, 100)
    f.strand("M114 104 L294 104", LINE, z=20)
    hook_h(f, 318, 100, L=96, s=0.8, eye_front=40, point_up=False)
    f.coil(272, 102, 6, 7, 7, z_back=15, z_front=30, lean=0.12, start_top=False)
    f.strand("M322 98 L352 98", LINE, z=22)
    f.label("trailing hook (3/0)", 20, 176, 62, 128, anchor="start")
    f.label("front hook (4/0)", 200, 176, 250, 132, anchor="start")
    f.label("both snelled, barbless", 200, 60, 280, 96, anchor="start")
    f.label("leader", 348, 82, 344, 97, anchor="end")
    f.add('<path d="M110 150 L230 150 M110 145 L110 155 M230 145 L230 155" stroke="#AEB9C5" stroke-width="1"/>', 100)
    f.label("gap fits the herring", 170, 144, anchor="middle")
    figs.append(f)
    save("snell-tandem", figs, "Two-hook snell (mooching leader)")


# ---------------------------------------------------------------------------
@knot
def egg_loop():
    figs = []
    Y = 112
    def hk(f, y=Y):
        hook_h(f, 300, y, L=180, eye_front=40, point_up=False)

    f = Fig(step=1, caption="Thread the eye; lay short end on the shank")
    hk(f)
    f.strand(f"M352 {Y + 5} L304 {Y + 5}", LINE, z=20)
    f.tag(f"M296 {Y + 5} L150 {Y + 5}", z=20); f.end_dot(150, Y + 5)
    f.label("short end", 170, 80, 190, Y + 4, anchor="start")
    f.label("long end", 348, 140, 336, Y + 6, anchor="end")
    figs.append(f)

    f = Fig(step=2, caption="Wrap the long end around shank + tag 10 times")
    hk(f)
    f.tag(f"M296 {Y + 5} L150 {Y + 5}", z=20); f.end_dot(150, Y + 5)
    f.strand(f"M352 {Y + 5} C330 {Y + 5} 316 {Y - 6} 286 {Y - 8}", LINE, z=31)
    xe, ye = f.coil(286, Y + 2, 10, -10, 10, color=LINE, z_back=15, z_front=30)
    f.strand(f"M{xe} {ye} C{xe - 12} {ye - 4} {xe - 16} {ye - 18} {xe - 10} {ye - 28}", LINE, z=31)
    f.arrow(f"M{xe - 4} {ye - 36} C{xe + 30} {ye - 70} 280 {ye - 60} 296 {ye - 18}")
    f.label("10–12 tight wraps", 200, 160, 220, Y + 13, anchor="middle")
    figs.append(f)

    def wrapped(f, y=Y):
        f.tag(f"M296 {y + 5} L150 {y + 5}", z=20); f.end_dot(150, y + 5)
        f.strand(f"M352 {y + 5} C330 {y + 5} 316 {y - 6} 286 {y - 8}", LINE, z=31)
        return f.coil(286, y + 2, 10, -10, 10, color=LINE, z_back=15, z_front=30)

    f = Fig(h=240, step=3, caption="Push the long end back through the eye")
    hk(f)
    xe, ye = wrapped(f)
    f.strand(f"M{xe} {ye} C{xe - 20} {ye + 30} {xe + 10} {Y + 70} 220 {Y + 72} C270 {Y + 74} 300 {Y + 50} 304 {Y + 26} "
             f"C306 {Y + 14} 300 {Y + 2} 296 {Y - 2}", LINE, z=29)
    f.strand(f"M304 {Y - 2} L352 {Y - 2}", LINE, z=29)
    f.label("this hanging loop does the rest", 30, Y + 104, 190, Y + 72, anchor="start")
    figs.append(f)

    f = Fig(h=240, step=4, caption="Wrap with the loop 5 more times; pull tight")
    hk(f)
    xe, ye = wrapped(f)
    xe2, ye2 = f.coil(xe, Y + 2, 5, -10, 10, color=LINE, z_back=15, z_front=30, start_top=False)
    f.strand(f"M{xe2} {ye2} C{xe2 - 20} {Y + 50} 230 {Y + 64} 270 {Y + 54} C300 {Y + 44} 304 {Y + 20} 296 {Y - 2}", LINE, z=29)
    f.strand(f"M304 {Y - 2} L352 {Y - 2}", LINE, z=29)
    f.pull(322, Y - 14, 0, 26)
    f.label("pull the long end", 350, Y - 26, anchor="end")
    figs.append(f)

    def finished(f, y=Y):
        hk(f, y)
        f.tag(f"M296 {y + 5} L168 {y + 5}", z=20); f.end_dot(168, y + 5)
        f.coil(276, y + 2, 14, -7.5, 8, color=LINE, z_back=15, z_front=30, lean=0.12)
        f.strand(f"M352 {y - 2} L304 {y - 2}", LINE, z=29)
        # the egg loop: a bulge of line between eye and wraps
        f.strand(f"M296 {y - 2} C292 {y - 32} 262 {y - 38} 266 {y - 6}", LINE, z=32)

    f = Fig(h=220, step=5, caption="Push line back in the eye to open the loop")
    finished(f)
    f.arrow(f"M330 {Y - 40} C310 {Y - 54} 290 {Y - 50} 282 {Y - 40}")
    f.label("roe or yarn goes in here", 12, 66, 276, Y - 24, anchor="start")
    figs.append(f)

    f = Fig(h=200)
    f.label("egg loop", 12, 22)
    finished(f, 100)
    for cx, cy in [(276, 84), (286, 80), (281, 92)]:
        f.add(f'<circle cx="{cx}" cy="{cy}" r="5.5" fill="#F2B35B" fill-opacity="0.85" stroke="#0F141A" stroke-width="1.5"/>', 35)
    f.label("egg loop: bait pinched here", 60, 50, 274, 78, anchor="start")
    f.label("wraps", 262, 160, 236, 110, anchor="start")
    f.label("short end", 110, 170, 168, 106, anchor="start")
    f.label("long end", 348, 128, 340, 99, anchor="end")
    figs.append(f)
    save("egg-loop", figs, "Egg loop")


# ---------------------------------------------------------------------------
@knot
def dropper_loop():
    figs = []
    Y = 150
    f = Fig(h=230, step=1, caption="Make a loop where you want the dropper")
    rope(f, [(8, Y), (120, Y), (168, Y - 10), (196, Y - 50), (192, Y - 92), (168, Y - 104), (144, Y - 90), (142, Y - 50),
             (170, Y - 10), (222, Y), (352, Y)], z=20, end_dot=False)
    f.label("loop", 214, 60, 194, 70, anchor="start")
    figs.append(f)

    def twisted(f, top=True):
        f.strand(f"M8 {Y} L176 {Y}", LINE, z=20)
        f.strand(f"M352 {Y} L184 {Y}", LINE, z=20)
        f.coil(110, Y, 4, 15, 8, z_back=15, z_front=30)
        f.coil(250, Y, 4, -15, 8, z_back=15, z_front=30)
        if top:
            f.tag(f"M170 {Y - 8} C170 {Y - 60} 130 {Y - 104} 180 {Y - 104} C230 {Y - 104} 190 {Y - 60} 190 {Y - 8}", z=31)

    f = Fig(h=230, step=2, caption="Twist the sides around each other 5+ times")
    twisted(f)
    f.add(f'<circle cx="180" cy="{Y}" r="9" fill="none" stroke="#5FB3A3" stroke-width="1.4" stroke-dasharray="3 3"/>', 100)
    f.label("keep this middle gap open", 180, 210, 180, Y + 10, anchor="middle")
    f.label("twists", 60, 112, 126, Y - 9, anchor="start")
    figs.append(f)

    f = Fig(h=230, step=3, caption="Push the top of the loop down through the gap")
    twisted(f, top=False)
    f.tag(f"M172 {Y - 6} C164 {Y - 40} 148 {Y - 70} 180 {Y - 72} C212 {Y - 70} 196 {Y - 40} 188 {Y - 6}", z=31)
    f.tag(f"M174 {Y + 6} C164 {Y + 30} 164 {Y + 56} 180 {Y + 56} C196 {Y + 56} 196 {Y + 30} 186 {Y + 6}", z=10)
    f.arrow(f"M180 {Y - 82} C180 {Y - 60} 180 {Y - 20} 180 {Y + 40}")
    f.label("hold it with a finger", 218, 90, 194, Y - 60, anchor="start")
    figs.append(f)

    def tight(f, y=Y, loop=56):
        f.strand(f"M8 {y} L176 {y}", LINE, z=20)
        f.strand(f"M352 {y} L184 {y}", LINE, z=20)
        f.coil(146, y, 4, 8, 6, z_back=15, z_front=30, lean=0.12)
        f.coil(214, y, 4, -8, 6, z_back=15, z_front=30, lean=0.12)
        f.tag(f"M176 {y + 5} C168 {y + 20} 166 {y + loop} 180 {y + loop} C194 {y + loop} 192 {y + 20} 184 {y + 5}", z=31)

    f = Fig(h=230, step=4, caption="Wet it, pull both ends: the loop pops out")
    tight(f, Y - 20)
    f.pull(80, Y - 34, 180, 50)
    f.pull(280, Y - 34, 0, 50)
    figs.append(f)

    f = Fig(h=200)
    f.label("dropper loop", 12, 22)
    tight(f, 80, 70)
    f.label("dropper loop", 190, 160, 186, 128, anchor="start")
    f.label("hang a hook or sinker here", 190, 178, anchor="start")
    f.label("twists", 60, 56, 152, 76, anchor="start")
    f.label("main line", 340, 66, 330, 79, anchor="end")
    figs.append(f)
    save("dropper-loop", figs, "Dropper loop")


# ---------------------------------------------------------------------------
@knot
def surgeons_loop():
    figs = []
    def split(f, x, y):
        f.strand(f"M{x} {y - 2.5} C{x + 20} {y - 2.5} {x + 36} {y - 6} 352 {y - 6}", LINE, z=21)
        f.tag(f"M{x} {y + 2.5} C{x + 14} {y + 4} {x + 20} {y + 12} {x + 22} {y + 22}", z=21)
        f.end_dot(x + 22, y + 22)

    f = Fig(step=1, caption="Double the end of the line")
    rope(f, [(290, 110), (200, 110), (120, 110), (80, 110)], z=20, style="double", split=2)
    split(f, 290, 110)
    f.label("doubled line", 160, 90, 170, 106, anchor="middle")
    f.label("tag end", 312, 150, 312, 134, anchor="middle")
    f.label("standing line", 348, 92, 340, 104, anchor="end")
    f.arrow("M72 122 C60 160 130 180 170 150")
    figs.append(f)

    tp = trefoil(180, 88, 24, math.pi + 0.3, 3 * math.pi - 0.3, n=36)
    def ov(f):
        pts = [(296, 168), (240, 168), (212, 160)] + tp + [(148, 160), (110, 168), (64, 168)]
        rope(f, pts, z=20, style="double", split=len(tp) + 2)
        split(f, 296, 168)

    f = Fig(step=2, caption="Tie an overhand knot with the doubled line")
    ov(f)
    f.label("loop end", 30, 200, 60, 172, anchor="start")
    figs.append(f)

    f = Fig(step=3, caption="Pass the loop through once more")
    ov(f)
    f.arrow("M52 160 C30 120 70 92 120 96 C150 98 170 104 178 110")
    f.label("2nd pass = surgeon's loop", 348, 210, anchor="end")
    figs.append(f)

    def tight(f, y=110):
        rope(f, [(296, y), (200, y), (176, y)], z=20, style="double")
        rope(f, [(190, y), (150, y), (110, y - 26), (70, y - 30), (52, y), (70, y + 30), (110, y + 26), (150, y), (180, y)],
             z=21, style="double", colors=(TAG, TAG))
        for dx in (0, 11):
            rope(f, [(176 + dx, y - 12), (183 + dx, y - 4), (187 + dx, y + 4), (192 + dx, y + 12)], z=30, style="double", end_dot=False)
        split(f, 296, y)

    f = Fig(step=4, caption="Wet it, pull the loop tight. Trim.")
    tight(f)
    f.pull(40, 110, 180, 26)
    f.pull(330, 92, 0, 18)
    f.scissors(330, 150)
    figs.append(f)

    f = Fig(h=200)
    f.label("surgeon's loop", 12, 22)
    tight(f, 100)
    f.label("loop, for loop-to-loop or a snap", 12, 170, 70, 128, anchor="start")
    f.label("double overhand", 190, 60, 190, 88, anchor="middle")
    f.label("tag end", 330, 150, 318, 122, anchor="middle")
    f.label("standing line", 348, 76, 340, 93, anchor="end")
    figs.append(f)
    save("surgeons-loop", figs, "Surgeon's loop")


# ---------------------------------------------------------------------------
@knot
def albright():
    figs = []
    Y = 110
    def leader_loop(f):
        f.strand(f"M352 {Y + 8} L150 {Y + 8} C110 {Y + 8} 110 {Y - 8} 150 {Y - 8} L240 {Y - 8}", LINE, z=20)
        f.end_dot(240, Y - 8, color=LINE)

    f = Fig(step=1, caption="Loop the leader; push the braid through it")
    leader_loop(f)
    f.tag(f"M8 {Y + 30} C60 {Y + 30} 120 {Y + 2} 200 {Y}", z=22, w=1.6)
    f.arrow(f"M210 {Y - 4} C240 {Y - 30} 230 {Y - 52} 196 {Y - 40}")
    f.label("leader (fluoro or mono)", 348, 150, 330, Y + 9, anchor="end")
    f.label("braid main line", 12, 160, 40, Y + 30, anchor="start")
    figs.append(f)

    def wraps(f, n=10):
        leader_loop(f)
        f.tag(f"M8 {Y + 30} C60 {Y + 30} 110 {Y + 2} 150 {Y}  L224 {Y}", z=17, w=1.6)
        f.tag(f"M224 {Y} C240 {Y} 240 {Y - 14} 228 {Y - 14}", z=18, w=1.6)
        xe, ye = f.coil(228, Y, n, -8, 14, z_back=15, z_front=30)
        return xe, ye

    f = Fig(step=2, caption="Wrap braid back over 3 strands, 10–12 times")
    xe, ye = wraps(f)
    f.tag(f"M{xe} {ye} C{xe - 10} {ye} {xe - 14} {ye - 6} {xe - 16} {ye - 14}", z=31, w=1.6); f.end_dot(xe - 16, ye - 14)
    f.label("work toward the loop", 150, 170, 180, Y + 15, anchor="middle")
    figs.append(f)

    f = Fig(step=3, caption="Tuck the braid out the loop, same side")
    xe, ye = wraps(f)
    f.tag(f"M{xe} {ye} C{xe - 18} {ye} {xe - 22} {Y - 2} {xe - 26} {Y} ", z=31, w=1.6)
    f.tag(f"M{xe - 26} {Y} C{xe - 32} {Y + 2} {xe - 40} {Y + 30} {xe - 60} {Y + 42}", z=12, w=1.6); f.end_dot(xe - 60, Y + 42, z=13)
    f.label("braid exits the loop where it went in", 12, 190, xe - 50, Y + 36, anchor="start")
    figs.append(f)

    def done(f, y=Y):
        f.strand(f"M352 {y + 4} L170 {y + 4} C160 {y + 4} 160 {y - 4} 170 {y - 4} L250 {y - 4}", LINE, z=20)
        f.tag(f"M8 {y + 24} C60 {y + 24} 120 {y + 2} 166 {y}", z=17, w=1.6)
        f.coil(242, y, 10, -7, 8, z_back=15, z_front=30, lean=0.12)
        f.tag(f"M172 {y - 8} C168 {y - 12} 168 {y - 16} 170 {y - 20}", z=31, w=1.6); f.end_dot(170, y - 20)

    f = Fig(step=4, caption="Wet it, pull all 4 ends, trim both tags")
    done(f)
    f.pull(60, Y + 40, 180, 40)
    f.pull(300, Y + 20, 0, 40)
    f.scissors(260, Y - 24); f.scissors(170, Y - 36)
    f.label("slide wraps to the loop end first", 180, 190, anchor="middle")
    figs.append(f)

    f = Fig(h=200)
    f.label("Albright knot (braid to leader)", 12, 22)
    done(f, 96)
    f.label("braid", 12, 140, 40, 120, anchor="start")
    f.label("leader", 348, 130, 320, 101, anchor="end")
    f.label("10–12 wraps", 220, 60, 214, 86, anchor="middle")
    f.label("leader loop", 120, 60, 162, 92, anchor="middle")
    f.label("tags trimmed", 170, 150, 170, 106, anchor="middle")
    figs.append(f)
    save("albright", figs, "Albright knot")


if __name__ == "__main__":
    for k, fn in KNOTS.items():
        if len(sys.argv) == 1 or k in sys.argv[1:]:
            fn()
            print("drew", k)
