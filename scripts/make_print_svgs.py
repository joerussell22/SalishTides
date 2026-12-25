#!/usr/bin/env python3
"""Write light-paper (print) versions of every rig and knot drawing.

The app drawings in site/rigs/*.svg are light-on-dark for the #0F141A theme.
This writes site/rigs/print/<same name>.svg with dark-on-white colors so the
book can print on white paper:

    line / tackle   #E8EDF2 -> #1A2230
    accent (moves)  #F2B35B -> #C07A12
    labels          #AEB9C5 -> #4A5868
    water line      #5FB3A3 -> #2E8A79
    dark halo/badge #0F141A -> #FFFFFF  (the gap drawn where lines cross)

Semi-transparent tints (rgba of the same colors) are remapped the same way.
Shapes, text and layout are untouched. Re-run after editing any drawing.

Usage: python3 scripts/make_print_svgs.py [--src DIR] [--out DIR]
"""
import argparse
import glob
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

HEX = {
    "E8EDF2": "1A2230",  # legacy line
    "F2B35B": "C07A12",  # legacy accent
    "AEB9C5": "4A5868",  # legacy labels
    "5FB3A3": "2E8A79",  # legacy water line
    "0F141A": "FFFFFF",  # legacy halo behind crossings, text on badges
    "8D9AA9": "5A6676",  # legacy hook metal
    "8794A2": "5A6676",  # legacy secondary labels
    "7F8C99": "66727F",
    "F2A7BC": "D46F91",  # legacy pink hoochie
    "F3D98B": "C9A43A",
    "FFE3DA": "F4C3B4",
    "F4FFD0": "DDE8A8",
    # §25.10 colored-pencil-on-blackboard -> white-paper print palette
    "0F1622": "FFFFFF",  # slate board -> white paper
    "162030": "F8FAFC",  # board top highlight -> soft paper
    "0B111B": "F1F5F9",  # inset panel -> light card
    "F1F5F9": "1E293B",  # chalk-white linework -> deep ink
    "CBD5E1": "475569",  # soft chalk / leaders -> slate ink
    "94A3B8": "64748B",  # muted chalk -> mid slate
    "FBBF24": "B45309",  # gold hardware -> rich ochre/bronze
    "FEF3C7": "FDE68A",  # gold specular -> warm highlight
    "F59E0B": "B45309",  # amber motion arrows -> readable amber-brown
    "22D3EE": "0E7490",  # cyan water -> deep teal-cyan
    "FB7185": "E11D48",  # coral hoochie -> crisp coral-rose
    "FDA4AF": "FB7185",  # coral highlight
    "A7F3D0": "6EE7B7",  # mint belly tint
    "F8FAFC": "E2E8F0",  # silver highlight -> light silver on white
    "67E8F9": "0891B2",  # prism cyan facet
    "FDE047": "CA8A04",  # prism gold facet
    "C4B5FD": "7C3AED",  # prism lavender facet
    "99F6E4": "0D9488",  # prism teal facet
    "D1D9D4": "94A3B8",  # herring silver belly
    "FEF08A": "EAB308",  # corn kernel on white
}
# rgba(r,g,b,a) tints keyed by their rgb
RGB = {
    (232, 237, 242): (26, 34, 48),
    (242, 179, 91): (192, 122, 18),
    (174, 185, 197): (74, 88, 104),
    (95, 179, 163): (46, 138, 121),
    (141, 154, 169): (90, 102, 118),
    (15, 20, 26): (255, 255, 255),
    (60, 70, 80): (200, 206, 214),
}


def recolor(svg):
    def hx(m):
        v = m.group(1).upper()
        return "#" + HEX.get(v, v)
    svg = re.sub(r"#([0-9A-Fa-f]{6})\b", hx, svg)

    def rg(m):
        r, g, b = (int(x) for x in m.group(1, 2, 3))
        nr, ng, nb = RGB.get((r, g, b), (r, g, b))
        return f"rgba({nr},{ng},{nb},{m.group(4)})"
    return re.sub(r"rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*([0-9.]+)\s*\)", rg, svg)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--src", default=os.path.join(ROOT, "site", "rigs"))
    ap.add_argument("--out", default=os.path.join(ROOT, "site", "rigs", "print"))
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    n = 0
    for f in sorted(glob.glob(os.path.join(a.src, "*.svg"))):
        with open(f, encoding="utf-8") as fh:
            svg = fh.read()
        with open(os.path.join(a.out, os.path.basename(f)), "w", encoding="utf-8") as fh:
            fh.write(recolor(svg))
        n += 1
    print(f"make_print_svgs: wrote {n} print drawings to {os.path.relpath(a.out, ROOT)}")
    return 0 if n else 1


if __name__ == "__main__":
    sys.exit(main())
