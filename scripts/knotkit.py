"""Tiny drawing kit for SalishTides knot diagrams (house style, see data/rigs/SCHEMA.md).

Every diagram is original art built from hand-placed Bezier paths. Draw order = z order:
each strand is laid down as a dark "gap" halo then the line itself, so a strand drawn
later visibly passes OVER one drawn earlier.
"""
import math

LINE = "#E8EDF2"     # standing line
TAG = "#F2B35B"      # tag end / moving part / arrows
WATER = "#5FB3A3"
LABEL = "#AEB9C5"
BG = "#0F141A"
HOOK = "#8D9AA9"     # steel
W = 360


class Fig:
    def __init__(self, h=230, step=None, caption=None):
        self.h = h
        self.items = []  # (z, svg)
        self.step = step
        self.caption = caption

    def add(self, svg, z=0):
        self.items.append((z, svg))

    # strands ---------------------------------------------------------------
    def strand(self, d, color=LINE, z=0, w=2, halo=6, dash=None, opacity=1):
        da = f' stroke-dasharray="{dash}"' if dash else ""
        if opacity != 1:
            da += f' stroke-opacity="{opacity}"'
        s = ""
        if halo:
            s += f'<path d="{d}" fill="none" stroke="{BG}" stroke-width="{halo}" stroke-linecap="round" stroke-linejoin="round"/>'
        s += f'<path d="{d}" fill="none" stroke="{color}" stroke-width="{w}" stroke-linecap="round" stroke-linejoin="round"{da}/>'
        self.add(s, z)

    def tag(self, d, z=0, **k):
        self.strand(d, TAG, z, **k)

    def double(self, d, color=LINE, z=0):
        """A doubled line (two parallel 2px strands) along one path."""
        self.add(
            f'<path d="{d}" fill="none" stroke="{BG}" stroke-width="13" stroke-linecap="round" stroke-linejoin="round"/>'
            f'<path d="{d}" fill="none" stroke="{color}" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>'
            f'<path d="{d}" fill="none" stroke="{BG}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>',
            z,
        )

    def end_dot(self, x, y, color=TAG, z=50):
        """Small round 'cut end' so tag ends read as ends."""
        self.add(f'<circle cx="{x}" cy="{y}" r="2.6" fill="{color}"/>', z)

    # arrows ----------------------------------------------------------------
    def arrow(self, d, z=90, color=TAG):
        self.add(
            f'<path d="{d}" fill="none" stroke="{BG}" stroke-width="5" stroke-linecap="round"/>'
            f'<path d="{d}" fill="none" stroke="{color}" stroke-width="1.6" stroke-linecap="round" '
            f'stroke-dasharray="5 4" marker-end="url(#ah)"/>',
            z,
        )

    def pull(self, x, y, ang, length=30, z=90, color=TAG):
        """Straight 'pull this way' arrow starting at x,y heading ang degrees (0 = right, 90 = down)."""
        a = math.radians(ang)
        x2, y2 = x + length * math.cos(a), y + length * math.sin(a)
        self.add(
            f'<path d="M{x:.1f} {y:.1f} L{x2:.1f} {y2:.1f}" fill="none" stroke="{color}" stroke-width="2.2" '
            f'stroke-linecap="round" marker-end="url(#ahb)"/>',
            z,
        )

    # labels ----------------------------------------------------------------
    def label(self, text, tx, ty, px=None, py=None, anchor="start", z=120):
        """Text label; with px,py a thin leader runs from the nearest edge of the text box to the point."""
        s = ""
        wdt = 6.2 * len(text)
        x0 = tx if anchor == "start" else (tx - wdt if anchor == "end" else tx - wdt / 2)
        x1, y0, y1 = x0 + wdt, ty - 11, ty + 3
        if px is not None:
            lx = min(max(px, x0), x1); ly = min(max(py, y0), y1)
            if x0 <= px <= x1:   # point is above/below: leave from top/bottom edge
                ly = y0 - 1 if py < y0 else y1 + 1
            else:
                lx = x0 - 3 if px < x0 else x1 + 3
                ly = ty - 4
            s += (f'<path d="M{lx:.1f} {ly:.1f} L{px:.1f} {py:.1f}" stroke="{LABEL}" stroke-width="0.8" fill="none"/>'
                  f'<circle cx="{px}" cy="{py}" r="1.6" fill="{LABEL}"/>')
        s += f'<text x="{tx}" y="{ty}" text-anchor="{anchor}" class="lb">{text}</text>'
        self.add(s, z)

    # hardware --------------------------------------------------------------
    def hook(self, x, y, rot=0, s=1.0, z=10, eye_front=30, show_eye_back=True):
        """Barbless J hook. (x,y) = eye centre. rot=0: eye on top, shank hangs down,
        point rises on the right. Eye is drawn edge-on so a line can pass through it:
        back arc at z, front arc at eye_front."""
        t = f'translate({x} {y}) rotate({rot}) scale({s})'
        body = ("M0 9 L0 78 C0 112 46 114 46 80 L46 66")
        point = "M46 66 L43 72 M46 66 L49 72"
        g = (f'<g transform="{t}">'
             f'<path d="{body}" fill="none" stroke="{BG}" stroke-width="7" stroke-linecap="round"/>'
             f'<path d="{body}" fill="none" stroke="{HOOK}" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>'
             f'<path d="M46 66 L46 60" stroke="{HOOK}" stroke-width="2.2" stroke-linecap="round"/>'
             f'</g>')
        self.add(g, z)
        back = f'<g transform="{t}"><path d="M0 -9 A5 9 0 0 0 0 9" fill="none" stroke="{HOOK}" stroke-width="3"/></g>'
        front = (f'<g transform="{t}"><path d="M0 -9 A5 9 0 0 1 0 9" fill="none" stroke="{BG}" stroke-width="6"/>'
                 f'<path d="M0 -9 A5 9 0 0 1 0 9" fill="none" stroke="{HOOK}" stroke-width="3"/></g>')
        if show_eye_back:
            self.add(back, z)
        self.add(front, eye_front)

    def swivel(self, x, y, z=10):
        g = (f'<g transform="translate({x} {y})" fill="none" stroke="{HOOK}" stroke-width="2.6">'
             f'<ellipse cx="0" cy="0" rx="9" ry="6"/><path d="M9 0 L16 0"/><ellipse cx="24" cy="0" rx="8" ry="6"/>'
             f'</g>')
        self.add(g, z)

    def scissors(self, x, y, z=110):
        g = (f'<g transform="translate({x} {y})" fill="none" stroke="{LABEL}" stroke-width="1.4">'
             f'<circle cx="-6" cy="8" r="3.2"/><circle cx="6" cy="8" r="3.2"/>'
             f'<path d="M-4 5 L4 -8 M4 5 L-4 -8"/></g>')
        self.add(g, z)

    # coils -----------------------------------------------------------------
    def coil(self, x0, yc, n, p, r, color=TAG, z_back=5, z_front=40, start_top=True, lean=0.34):
        """Wrap a strand n times around a horizontal core at yc (radius r), moving right.
        Returns end point. Front half-turns at z_front, back half-turns at z_back."""
        x = x0
        top, bot = yc - r, yc + r
        y1, y2 = (top, bot) if start_top else (bot, top)
        for i in range(n):
            xa, xb, xc = x, x + p / 2, x + p
            back = f"M{xa:.1f} {y1:.1f} C{xa + p * lean:.1f} {y1:.1f} {xb - p * lean:.1f} {y2:.1f} {xb:.1f} {y2:.1f}"
            front = f"M{xb:.1f} {y2:.1f} C{xb + p * lean:.1f} {y2:.1f} {xc - p * lean:.1f} {y1:.1f} {xc:.1f} {y1:.1f}"
            self.strand(back, color, z_back, halo=0, w=1.8, opacity=0.55)
            self.strand(front, color, z_front)
            x = xc
        return x, y1

    def coil_v(self, xc, y0, n, p, r, color=TAG, z_back=5, z_front=40, lean=0.34):
        """Wrap around a vertical core at xc, moving down from y0, starting on the left."""
        y = y0
        for i in range(n):
            ya, yb, yc_ = y, y + p / 2, y + p
            back = f"M{xc - r:.1f} {ya:.1f} C{xc - r:.1f} {ya + p * lean:.1f} {xc + r:.1f} {yb - p * lean:.1f} {xc + r:.1f} {yb:.1f}"
            front = f"M{xc + r:.1f} {yb:.1f} C{xc + r:.1f} {yb + p * lean:.1f} {xc - r:.1f} {yc_ - p * lean:.1f} {xc - r:.1f} {yc_:.1f}"
            self.strand(back, color, z_back, halo=0, w=1.8, opacity=0.55)
            self.strand(front, color, z_front)
            y = yc_
        return xc - r, y

    # output ----------------------------------------------------------------
    def svg(self, title):
        out = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {self.h}" width="{W}" height="{self.h}" role="img" aria-label="{title}">',
               f'<title>{title}</title>',
               '<defs>'
               f'<marker id="ah" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">'
               f'<path d="M1 1 L9 5 L1 9 Z" fill="{TAG}"/></marker>'
               f'<marker id="ahb" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">'
               f'<path d="M0 0 L10 5 L0 10 Z" fill="{TAG}"/></marker>'
               '<style>.lb{font:12px Inter,system-ui,-apple-system,Segoe UI,sans-serif;fill:#AEB9C5}'
               '.cap{font:600 13px Inter,system-ui,-apple-system,Segoe UI,sans-serif;fill:#E8EDF2}'
               '.num{font:700 13px Inter,system-ui,-apple-system,Segoe UI,sans-serif;fill:#0F141A}</style>'
               '</defs>']
        for z, s in sorted(self.items, key=lambda t: t[0]):
            out.append(s)
        if self.step is not None:
            out.append(f'<circle cx="20" cy="20" r="12" fill="{TAG}"/>'
                       f'<text x="20" y="24.5" text-anchor="middle" class="num">{self.step}</text>')
        if self.caption:
            x = 40 if self.step is not None else 12
            out.append(f'<text x="{x}" y="25" class="cap">{self.caption}</text>')
        out.append("</svg>")
        return "\n".join(out)


# --- free-form ropes ---------------------------------------------------------
def _cr(p0, p1, p2, p3, t):
    t2, t3 = t * t, t * t * t
    return tuple(0.5 * ((2 * p1[k]) + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2
                        + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3) for k in (0, 1))


def dense(pts, per=24):
    """Sample a Catmull-Rom spline through pts."""
    P = [pts[0]] + list(pts) + [pts[-1]]
    out = []
    for i in range(1, len(P) - 2):
        for j in range(per):
            out.append(_cr(P[i - 1], P[i], P[i + 1], P[i + 2], j / per))
    out.append(pts[-1])
    return out


def smooth_d(pts):
    """Catmull-Rom through pts as a cubic Bezier path string."""
    P = [pts[0]] + list(pts) + [pts[-1]]
    d = f"M{pts[0][0]:.1f} {pts[0][1]:.1f}"
    for i in range(1, len(P) - 2):
        p0, p1, p2, p3 = P[i - 1], P[i], P[i + 1], P[i + 2]
        c1 = (p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6)
        c2 = (p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6)
        d += f" C{c1[0]:.1f} {c1[1]:.1f} {c2[0]:.1f} {c2[1]:.1f} {p2[0]:.1f} {p2[1]:.1f}"
    return d


def poly_d(s):
    return "M" + " L".join(f"{x:.1f} {y:.1f}" for x, y in s)


def _seg_x(a, b, c, d):
    def cr(o, p, q):
        return (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0])
    d1, d2, d3, d4 = cr(c, d, a), cr(c, d, b), cr(a, b, c), cr(a, b, d)
    return (d1 * d2 < 0) and (d3 * d4 < 0)


def self_crossings(s, gap=6):
    xs = []
    for i in range(len(s) - 1):
        for j in range(i + gap, len(s) - 1):
            if _seg_x(s[i], s[i + 1], s[j], s[j + 1]):
                xs.append((i, j))
    return xs


def rope(fig, pts, z=20, split=None, colors=(LINE, TAG), style="single", first_over=True, flip=(), patch=7,
         end_dot=True):
    """Draw a free-form line through pts with automatic alternating over/under at its own crossings.
    split: index into pts where colour changes from colors[0] to colors[1] (None = all colors[0]).
    flip: crossing numbers (in order along the rope) whose over/under should be swapped."""
    s = dense(pts)
    per = 24
    cut = None if split is None else split * per
    def col(i):
        return colors[0] if cut is None or i < cut else colors[1]
    def draw(seg_idx, zz, part="all"):
        a, b = seg_idx
        runs, start = [], a
        for i in range(a, b):
            if col(i) != col(start):
                runs.append((start, i)); start = i
        runs.append((start, b))
        cap = "round" if part == "all" else "butt"
        for ra, rb in runs:
            d = poly_d(s[ra:rb + 1])
            c = col(ra)
            hw, cw, iw = (13, 9, 5) if style == "double" else (6, 2, 0)
            out = ""
            if part in ("all", "halo"):
                out += f'<path d="{d}" fill="none" stroke="#0F141A" stroke-width="{hw}" stroke-linecap="{cap}" stroke-linejoin="round"/>'
            if part in ("all", "ink"):
                out += f'<path d="{d}" fill="none" stroke="{c}" stroke-width="{cw}" stroke-linecap="{cap}" stroke-linejoin="round"/>'
                if iw:
                    out += f'<path d="{d}" fill="none" stroke="#0F141A" stroke-width="{iw}" stroke-linecap="{cap}" stroke-linejoin="round"/>'
            fig.add(out, zz)
    draw((0, len(s) - 1), z)
    xs = self_crossings(s)
    events = sorted([(i, k, 0) for k, (i, j) in enumerate(xs)] + [(j, k, 1) for k, (i, j) in enumerate(xs)])
    over_at = {}
    flag = first_over
    for idx, k, side in events:
        if k not in over_at:
            over_at[k] = idx if flag else (xs[k][1] if side == 0 else xs[k][0])
        flag = not flag
    for n, (k, idx) in enumerate(sorted(over_at.items())):
        if k in flip:
            i, j = xs[k]; idx = j if idx == i else i
        w = patch if style == "single" else patch + 5
        draw((max(0, idx - w), min(len(s) - 1, idx + w)), z + 0.5, "halo")
        draw((max(0, idx - w - 4), min(len(s) - 1, idx + w + 4)), z + 0.6, "ink")
    if end_dot and style == "single":
        fig.end_dot(*pts[-1], color=col(len(s) - 1), z=z + 1)
    return s, xs


def hook_h(fig, x, y, L=170, s=1.0, z=10, eye_front=30, point_up=True):
    """Barbless hook lying sideways: eye at (x,y) on the right, shank running left,
    bend at the left end and the point turning back to the right (above if point_up)."""
    k = -1 if point_up else 1
    t = f'translate({x} {y}) scale({s})'
    body = (f"M-6 0 L{-L} 0 C{-L - 30} 0 {-L - 32} {k * 44} {-L - 2} {k * 44} "
            f"C{-L + 16} {k * 44} {-L + 26} {k * 38} {-L + 32} {k * 28}")
    fig.add(f'<g transform="{t}"><path d="{body}" fill="none" stroke="#0F141A" stroke-width="7" stroke-linecap="round"/>'
            f'<path d="{body}" fill="none" stroke="{HOOK}" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/></g>', z)
    fig.add(f'<g transform="{t}"><path d="M0 -8 A4.5 8 0 0 0 0 8" fill="none" stroke="{HOOK}" stroke-width="3"/></g>', z)
    fig.add(f'<g transform="{t}"><path d="M0 -8 A4.5 8 0 0 1 0 8" fill="none" stroke="#0F141A" stroke-width="6"/>'
            f'<path d="M0 -8 A4.5 8 0 0 1 0 8" fill="none" stroke="{HOOK}" stroke-width="3"/></g>', eye_front)


def trefoil(cx, cy, sc, t0, t1, n=40, flipy=True, rot=0):
    import math as m
    pts = []
    for i in range(n + 1):
        t = t0 + (t1 - t0) * i / n
        x, y = m.sin(t) + 2 * m.sin(2 * t), m.cos(t) - 2 * m.cos(2 * t)
        if flipy:
            y = -y
        if rot:
            a = m.radians(rot); x, y = x * m.cos(a) - y * m.sin(a), x * m.sin(a) + y * m.cos(a)
        pts.append((cx + sc * x, cy + sc * y))
    return pts
