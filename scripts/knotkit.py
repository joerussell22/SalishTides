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
    def strand(self, d, color=LINE, z=0, w=2, halo=6, dash=None):
        da = f' stroke-dasharray="{dash}"' if dash else ""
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
            f'<path d="{d}" fill="none" stroke="{BG}" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/>'
            f'<path d="{d}" fill="none" stroke="{color}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>'
            f'<path d="{d}" fill="none" stroke="{BG}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>',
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
        s = ""
        if px is not None:
            # leader from just beside the text to the point
            lx = tx - 3 if anchor == "end" else (tx + 3 if anchor == "start" else tx)
            ly = ty - 4
            if anchor == "middle":
                ly = ty + 4 if py > ty else ty - 14
            elif anchor == "start" and px > tx:
                lx = tx + 4 + 6.4 * len(text)
            elif anchor == "end" and px < tx:
                lx = tx - 4 - 6.4 * len(text)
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
    def coil(self, x0, yc, n, p, r, color=TAG, z_back=5, z_front=40, start_top=True, lean=0.18):
        """Wrap a strand n times around a horizontal core at yc (radius r), moving right.
        Returns end point. Front half-turns at z_front, back half-turns at z_back."""
        x = x0
        top, bot = yc - r, yc + r
        y1, y2 = (top, bot) if start_top else (bot, top)
        for i in range(n):
            xa, xb, xc = x, x + p / 2, x + p
            back = f"M{xa:.1f} {y1:.1f} C{xa + p * lean:.1f} {y1:.1f} {xb - p * lean:.1f} {y2:.1f} {xb:.1f} {y2:.1f}"
            front = f"M{xb:.1f} {y2:.1f} C{xb + p * lean:.1f} {y2:.1f} {xc - p * lean:.1f} {y1:.1f} {xc:.1f} {y1:.1f}"
            self.strand(back, color, z_back)
            self.strand(front, color, z_front)
            x = xc
        return x, y1

    def coil_v(self, xc, y0, n, p, r, color=TAG, z_back=5, z_front=40, lean=0.18):
        """Wrap around a vertical core at xc, moving down from y0, starting on the left."""
        y = y0
        for i in range(n):
            ya, yb, yc_ = y, y + p / 2, y + p
            back = f"M{xc - r:.1f} {ya:.1f} C{xc - r:.1f} {ya + p * lean:.1f} {xc + r:.1f} {yb - p * lean:.1f} {xc + r:.1f} {yb:.1f}"
            front = f"M{xc + r:.1f} {yb:.1f} C{xc + r:.1f} {yb + p * lean:.1f} {xc - r:.1f} {yc_ - p * lean:.1f} {xc - r:.1f} {yc_:.1f}"
            self.strand(back, color, z_back)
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
