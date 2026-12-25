#!/usr/bin/env python3
"""Generate colored-pencil-on-blackboard SVGs for Batch 1 (6 core salmon rigs).

Every drawn part on every hero and step SVG carries its sourced size callout
(from data/rigs/*.json) with real units (in, ft, lb, oz, mm, #, mph) at >= 12 px.

Rigs covered (30 SVGs total):
  1. flasher-hoochie-leader (hero + 3 steps)
  2. cut-plug-herring       (hero + 6 steps)
  3. mooching-rig           (hero + 3 steps)
  4. downrigger-trolling    (hero + 4 steps)
  5. diver-rig              (hero + 3 steps)
  6. kokanee-dodger         (hero + 5 steps)

Usage: python scripts/draw_salmon_rigs.py
"""
import os
import sys

SCRIPTS_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(SCRIPTS_DIR)
OUT_DIR = os.path.join(ROOT, "site", "rigs")
sys.path.insert(0, SCRIPTS_DIR)

import pencilkit as pk


def write_svg(name, content):
    path = os.path.join(OUT_DIR, f"{name}.svg")
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(content)
    return path, os.path.getsize(path)


# ============================================================================
# 1. FLASHER + HOOCHIE LEADER
# ============================================================================
def build_flasher_hoochie():
    out = []
    # ---- Hero ----
    pfx, H = "fhl", 588
    b = [pk.blackboard(pfx, H, frame=True, seed=101)]
    b.append(pk.header("Flasher + Hoochie Setup", "Puget Sound · Spec & WDFW Leader Chart", y=28))

    # Mainline -> Gold Swivel -> Holographic Flasher -> Leader (with break) -> Coral Hoochie
    y0 = 114
    b.append(f'<line x1="14" y1="{y0}" x2="26" y2="{y0}" stroke="{pk.CHALK}" stroke-width="1.8" stroke-linecap="round"/>')
    b.append(pk.draw_swivel(pfx, 25, y0, scale=0.95))
    b.append(pk.draw_flasher(pfx, 46, y0, length=104, height=34, angle=0, cid_suffix="hfl"))
    # Curved amber rotation arrows around flasher
    b.append(f'<path d="M90 88 A28 24 0 0 1 116 94" fill="none" stroke="{pk.AMBER}" stroke-width="1.8" stroke-linecap="round" marker-end="url(#{pfx}-ar-amber)"/>')
    b.append(f'<path d="M114 140 A28 24 0 0 1 88 134" fill="none" stroke="{pk.AMBER}" stroke-width="1.8" stroke-linecap="round" marker-end="url(#{pfx}-ar-amber)"/>')
    # Leader + break ticks
    b.append(f'<line x1="154" y1="{y0}" x2="226" y2="{y0}" stroke="{pk.CHALK_SOFT}" stroke-width="1.5"/>')
    b.append(pk.line_break_marks(190, y0))
    # Coral-pink hoochie with 5-6 mm gold beads + 3/0-5/0 tandem barbless hooks
    b.append(pk.draw_hoochie(pfx, 226, y0, scale=1.22, show_beads=True, show_hooks=True))

    # Callouts (every drawn part speced, >= 12px, staggered cleanly)
    b.append(pk.callout(102, 84, 152, 74, "Rolls ~1 turn/sec", None, anchor="start", color=pk.AMBER))
    b.append(pk.callout(34, 120, 18, 164, "Swivel #3–#4", ["100–150 lb BB"], anchor="start", color=pk.GOLD))
    b.append(pk.callout(98, 134, 94, 206, "Flasher", ["8 in (<60 ft)", "11 in (>60 ft)"], anchor="middle"))
    b.append(pk.callout(190, 118, 190, 164, "Leader", ["40–60 lb · 18–50 in"], anchor="middle"))
    b.append(pk.callout(268, 126, 342, 206, "Hoochie + Hooks", ["4.25 in (2.5 in pink)", "3/0–5/0 barbless"], anchor="end", elbow=(298, 188)))

    # Divider line above WDFW leader-length chart
    b.append(f'<line x1="18" y1="244" x2="{pk.W-18}" y2="244" stroke="{pk.CHALK}" stroke-width="0.8" opacity="0.25"/>')
    b.append(pk.txt(20, 264, "LEADER LENGTH BEHIND FLASHER (IN)", size=12, color=pk.GOLD, weight=700, spacing=0.04))
    b.append(pk.txt(20, 280, "WDFW guide for hoochies", size=12, color=pk.CHALK_SOFT, weight=400, spacing=0.01))

    # Grid 0..60 in -> x from 106 to 342 (236px -> 3.933 px/in)
    gx0, gw = 106.0, 236.0
    def gx(inches):
        return gx0 + (inches / 60.0) * gw

    for tick in (0, 12, 24, 36, 48, 60):
        tx = gx(tick)
        b.append(f'<line x1="{pk.f(tx)}" y1="292" x2="{pk.f(tx)}" y2="454" stroke="{pk.CHALK_MUTED}" stroke-width="0.8" stroke-dasharray="3 3" opacity="0.35"/>')
        b.append(pk.txt(tx, 470, str(tick), size=12, color=pk.CHALK_SOFT, anchor="middle", weight=500, spacing=0))

    rows = [
        ("Chinook",    (26, 36, "26–36"), (36, 50, "36–50")),
        ("Blackmouth", (20, 24, "20–24"), (20, 34, "20–34")),
        ("Coho",       (22, 30, "22–30"), (26, 40, "26–40")),
        ("Pink",       (18, 24, "18–24"), (27, 27, "27")),
    ]
    for idx, (sp, r8, r11) in enumerate(rows):
        ry = 300 + idx * 39
        b.append(pk.txt(98, ry + 18, sp, size=12, color=pk.CHALK, anchor="end", weight=600, spacing=0.02))
        x1, x2 = gx(r8[0]), gx(r8[1])
        b.append(f'<rect x="{pk.f(x1)}" y="{ry}" width="{pk.f(max(6, x2-x1))}" height="12" rx="3" fill="url(#{pfx}-silver)" fill-opacity="0.82" stroke="{pk.CHALK}" stroke-width="0.8"/>')
        b.append(pk.txt(x2 + 5, ry + 10, r8[2], size=12, color=pk.CHALK_SOFT, anchor="start", weight=500, spacing=0))
        y2 = ry + 16
        x1b, x2b = gx(r11[0]), gx(r11[1])
        bw = max(6.0, x2b - x1b)
        b.append(f'<rect x="{pk.f(x1b)}" y="{y2}" width="{pk.f(bw)}" height="12" rx="3" fill="url(#{pfx}-gold)" stroke="{pk.GOLD_HI}" stroke-width="0.8"/>')
        b.append(pk.txt(x1b + bw + 5, y2 + 10, r11[2], size=12, color=pk.GOLD, anchor="start", weight=600, spacing=0))

    # Legend
    b.append(f'<rect x="74" y="484" width="18" height="10" rx="2.5" fill="url(#{pfx}-silver)" stroke="{pk.CHALK}" stroke-width="0.8"/>')
    b.append(pk.txt(98, 493, "8 in flasher", size=12, color=pk.CHALK_SOFT, weight=500, spacing=0.01))
    b.append(f'<rect x="202" y="484" width="18" height="10" rx="2.5" fill="url(#{pfx}-gold)" stroke="{pk.GOLD_HI}" stroke-width="0.8"/>')
    b.append(pk.txt(226, 493, "11 in flasher", size=12, color=pk.GOLD, weight=600, spacing=0.01))

    # Species-specific hoochie & hook spec box
    b.append(f'<rect x="16" y="508" width="328" height="66" rx="5" fill="{pk.BG_LO}" fill-opacity="0.6" stroke="{pk.CHALK}" stroke-width="0.8" stroke-dasharray="4 3" opacity="0.8"/>')
    b.append(pk.txt(26, 526, "HOOCHIE & BARBLESS HOOK SPECS", size=12, color=pk.GOLD, weight=700, spacing=0.04))
    b.append(pk.txt(26, 544, "Chinook / Coho: 4.25 in squid · 3/0–5/0", size=12, color=pk.CHALK, weight=500, spacing=0.01))
    b.append(pk.txt(26, 562, "Pink: 2.5 in small squid · 30–60 lb leader", size=12, color=pk.CHALK_SOFT, weight=400, spacing=0.01))

    out.append(write_svg("flasher-hoochie-leader", pk.svg_wrap(
        pfx, H, "Flasher and hoochie leader setup, with WDFW leader-length chart and species hoochie and hook sizes", "".join(b))))

    # ---- Step 1: Thread hoochie & snell tandem hooks ----
    pfx, H = "fhl1", 224
    b = [pk.blackboard(pfx, H, frame=True, seed=102), pk.step_header(1, "Thread hoochie & snell hooks")]
    b.append(f'<line x1="20" y1="112" x2="112" y2="112" stroke="{pk.CHALK}" stroke-width="1.8" stroke-linecap="round"/>')
    b.append(f'<path d="M54 96 L96 96" fill="none" stroke="{pk.AMBER}" stroke-width="1.8" marker-end="url(#{pfx}-ar-amber)"/>')
    b.append(pk.txt(20, 84, "40–60 LB LEADER", size=12, color=pk.AMBER, weight=700))
    b.append(pk.draw_hoochie(pfx, 112, 112, scale=1.55, show_beads=True, show_hooks=True))
    b.append(pk.callout(156, 132, 102, 174, "Hoochie 4.25 in", "2.5 in small for pink", anchor="middle"))
    b.append(pk.callout(236, 124, 276, 174, "3/0–5/0 Barbless", "octopus at skirt tips", anchor="middle", color=pk.GOLD))
    out.append(write_svg("flasher-hoochie-leader-1", pk.svg_wrap(
        pfx, H, "Step 1: thread 40 to 60 lb leader through 4.25 in hoochie (2.5 in for pink) and snell 3/0 to 5/0 barbless octopus hooks", "".join(b))))

    # ---- Step 2: Cut leader to chart length & tie to flasher ----
    pfx, H = "fhl2", 224
    b = [pk.blackboard(pfx, H, frame=True, seed=103), pk.step_header(2, "Cut leader & tie to flasher")]
    b.append(f'<line x1="16" y1="114" x2="28" y2="114" stroke="{pk.CHALK}" stroke-width="1.8"/>')
    b.append(pk.draw_swivel(pfx, 27, 114, scale=0.95))
    b.append(pk.draw_flasher(pfx, 48, 114, length=104, height=34, cid_suffix="s2"))
    b.append(f'<line x1="156" y1="114" x2="246" y2="114" stroke="{pk.AMBER}" stroke-width="1.8"/>')
    b.append(pk.line_break_marks(201, 114))
    b.append(pk.draw_hoochie(pfx, 246, 114, scale=1.0, show_beads=True, show_hooks=True))
    b.append(pk.dim_line(pfx, 156, 80, 244, 80, "18–50 IN (40–60 LB)", ty=70, color=pk.AMBER))
    b.append(pk.callout(35, 120, 18, 172, "#3–#4 Swivel", "100–150 lb BB", anchor="start", color=pk.GOLD))
    b.append(pk.callout(102, 132, 178, 172, "8 or 11 in Flasher", "tie to rear ring", anchor="middle"))
    b.append(pk.callout(278, 126, 342, 172, "4.25 in Hoochie", "2.5 in pink", anchor="end"))
    out.append(write_svg("flasher-hoochie-leader-2", pk.svg_wrap(
        pfx, H, "Step 2: cut 40 to 60 lb leader 18 to 50 in to chart length, tie to rear ring of 8 or 11 in flasher, #3 to #4 (100 to 150 lb) swivel on front", "".join(b))))

    # ---- Step 3: Check roll beside boat ----
    pfx, H = "fhl3", 224
    b = [pk.blackboard(pfx, H, frame=True, seed=104), pk.step_header(3, "Check roll beside the boat")]
    b.append(pk.water_zone(pfx, 84, H - 10, label_surface=True))
    b.append(pk.draw_boat(pfx, 72, 84, scale=0.72, facing=-1))
    b.append(f'<path d="M108 72 Q138 114 162 130" fill="none" stroke="{pk.CHALK}" stroke-width="1.6"/>')
    b.append(pk.draw_flasher(pfx, 162, 132, length=80, height=26, angle=6, cid_suffix="s3"))
    b.append(f'<path d="M196 110 A22 18 0 0 1 218 116" fill="none" stroke="{pk.AMBER}" stroke-width="1.8" marker-end="url(#{pfx}-ar-amber)"/>')
    b.append(f'<path d="M216 156 A22 18 0 0 1 194 150" fill="none" stroke="{pk.AMBER}" stroke-width="1.8" marker-end="url(#{pfx}-ar-amber)"/>')
    b.append(f'<line x1="245" y1="140" x2="274" y2="143" stroke="{pk.CHALK_SOFT}" stroke-width="1.4"/>')
    b.append(pk.draw_hoochie(pfx, 274, 143, angle=6, scale=0.75, show_beads=True, show_hooks=True))
    b.append(pk.txt(228, 102, "~1 ROLL / SEC", size=12, color=pk.AMBER, anchor="start", weight=700))
    b.append(pk.txt(18, 186, "8 or 11 in flasher · 4.25 in hoochie · 60 rpm", size=12, color=pk.CHALK_SOFT, weight=400))
    out.append(write_svg("flasher-hoochie-leader-3", pk.svg_wrap(
        pfx, H, "Step 3: check 8 or 11 in flasher and 4.25 in hoochie beside boat rolling about once per second", "".join(b))))
    return out


# ============================================================================
# 2. CUT-PLUG HERRING
# ============================================================================
def build_cut_plug_herring():
    out = []
    # ---- Hero ----
    pfx, H = "cph", 442
    b = [pk.blackboard(pfx, H, frame=True, seed=201)]
    b.append(pk.header("Cut-Plug Herring", "5–6 in Green-Label · 4/0 & 3/0 Barbless", y=28))

    hx, hy = 52, 174
    b.append(pk.draw_herring(pfx, hx, hy, length=210, height=58, cut=True))
    b.append(f'<path d="M16 124 Q48 140 90 174" fill="none" stroke="{pk.CHALK}" stroke-width="1.6" stroke-linecap="round"/>')
    b.append(f'<path d="M90 174 L124 156" fill="none" stroke="{pk.GOLD}" stroke-width="1.6" stroke-dasharray="3 3"/>')
    b.append(pk.draw_hook(pfx, 122, 156, angle=-10, scale=0.95, snell=True))
    b.append(f'<path d="M138 152 Q166 142 196 166" fill="none" stroke="{pk.CHALK_SOFT}" stroke-width="1.5"/>')
    b.append(pk.draw_hook(pfx, 194, 166, angle=10, scale=0.92, snell=True))
    b.append(f'<ellipse cx="268" cy="174" rx="12" ry="34" fill="none" stroke="{pk.AMBER}" stroke-width="1.6" stroke-dasharray="4 4"/>')
    b.append(f'<path d="M278 200 L282 192" fill="none" stroke="{pk.AMBER}" stroke-width="1.8" marker-end="url(#{pfx}-ar-amber)"/>')

    # Callouts (every drawn part speced, >=12px)
    b.append(pk.callout(32, 130, 18, 76, "Leader 4–8 ft", "20–30 lb mono", anchor="start"))
    b.append(pk.callout(134, 152, 152, 76, "Front 4/0 Barbless", ["octopus · out", "near backbone"], anchor="start", color=pk.GOLD))
    b.append(pk.callout(206, 172, 224, 240, "Trailing 3/0", ["barbless · ~3 in back"], anchor="start", color=pk.GOLD))
    b.append(pk.callout(94, 190, 18, 240, "Angled cut", "45° coho · 60° King", anchor="start", color=pk.AMBER))
    b.append(pk.callout(136, 194, 110, 286, "5–6 in Herring", "cleaned · belly whole", anchor="start"))
    b.append(pk.txt(342, 290, "TIGHT ROLL", size=12, color=pk.AMBER, anchor="end", weight=700))

    # Top-view panel
    b.append(f'<rect x="16" y="320" width="328" height="104" rx="6" fill="{pk.BG_LO}" fill-opacity="0.55" stroke="{pk.CHALK}" stroke-width="0.9" stroke-dasharray="4 3" opacity="0.75"/>')
    b.append(pk.txt(26, 340, "TOP VIEW: SIDE-TO-SIDE CUT ANGLE", size=12, color=pk.GOLD, weight=700, spacing=0.04))
    b.append(f'<path d="M168 380 C202 364 266 368 304 376 L330 366 L322 380 L330 394 L304 384 C266 392 202 396 168 380 Z" '
             f'fill="url(#{pfx}-fish)" stroke="{pk.CHALK}" stroke-width="1.5" stroke-linejoin="round"/>')
    b.append(f'<circle cx="180" cy="373" r="2" fill="{pk.CHALK}"/><circle cx="180" cy="387" r="2" fill="{pk.CHALK}"/>')
    b.append(f'<line x1="176" y1="358" x2="202" y2="402" stroke="{pk.AMBER}" stroke-width="2" stroke-linecap="round"/>')
    b.append(pk.txt(154, 372, "45° COHO", size=12, color=pk.AMBER, anchor="end", weight=700))
    b.append(pk.txt(154, 390, "60° CHINOOK", size=12, color=pk.CHALK, anchor="end", weight=600))
    b.append(pk.txt(26, 412, "5–6 in green-label herring", size=12, color=pk.CHALK_SOFT, weight=400))

    out.append(write_svg("cut-plug-herring", pk.svg_wrap(
        pfx, H, "Cut-plug herring: 5 to 6 in green-label herring, 45 or 60 degree angled cut, cleaned cavity, 4/0 front and 3/0 trailing barbless octopus hooks on 20 to 30 lb leader", "".join(b))))

    # ---- Step 1 ----
    pfx, H = "cph1", 220
    b = [pk.blackboard(pfx, H, frame=True, seed=202), pk.step_header(1, "Cut head behind gills")]
    b.append(pk.draw_herring(pfx, 72, 120, length=216, height=58, cut=False, whole_head=True))
    b.append(f'<line x1="112" y1="76" x2="142" y2="164" stroke="{pk.AMBER}" stroke-width="2.2" stroke-dasharray="5 3"/>')
    b.append(pk.callout(126, 96, 168, 72, "Slant back", "toward belly", anchor="start", color=pk.AMBER))
    b.append(pk.txt(18, 192, "5–6 in green-label herring · cut behind gills", size=12, color=pk.CHALK_SOFT, weight=400))
    out.append(write_svg("cut-plug-herring-1", pk.svg_wrap(
        pfx, H, "Step 1: cut head off 5 to 6 in green-label herring behind gill plate slanting toward belly", "".join(b))))

    # ---- Step 2 ----
    pfx, H = "cph2", 220
    b = [pk.blackboard(pfx, H, frame=True, seed=203), pk.step_header(2, "Angle cut side to side")]
    b.append(f'<path d="M120 116 C162 96 238 100 284 111 L318 98 L308 116 L318 134 L284 121 C238 132 162 136 120 116 Z" '
             f'fill="url(#{pfx}-fish)" stroke="{pk.CHALK}" stroke-width="1.6" stroke-linejoin="round"/>')
    b.append(f'<circle cx="136" cy="108" r="2.2" fill="{pk.CHALK}"/><circle cx="136" cy="124" r="2.2" fill="{pk.CHALK}"/>')
    b.append(f'<line x1="138" y1="80" x2="174" y2="152" stroke="{pk.AMBER}" stroke-width="2.2"/>')
    b.append(f'<line x1="148" y1="82" x2="166" y2="150" stroke="{pk.CYAN}" stroke-width="1.8" stroke-dasharray="4 3"/>')
    b.append(pk.txt(20, 96, "45° COHO", size=12, color=pk.AMBER, weight=700))
    b.append(pk.txt(20, 112, "faster spin", size=12, color=pk.CHALK_SOFT, weight=400))
    b.append(pk.txt(20, 144, "60° CHINOOK", size=12, color=pk.CYAN, weight=700))
    b.append(pk.txt(20, 160, "slower roll", size=12, color=pk.CHALK_SOFT, weight=400))
    b.append(pk.txt(20, 192, "5–6 in green-label herring (top view)", size=12, color=pk.CHALK_SOFT, weight=400))
    out.append(write_svg("cut-plug-herring-2", pk.svg_wrap(
        pfx, H, "Step 2: angle cut 45 degrees for coho or 60 degrees for Chinook on 5 to 6 in herring", "".join(b))))

    # ---- Step 3 ----
    pfx, H = "cph3", 220
    b = [pk.blackboard(pfx, H, frame=True, seed=204), pk.step_header(3, "Clean cavity, save belly skin")]
    b.append(pk.draw_herring(pfx, 78, 116, length=210, height=58, cut=True))
    b.append(f'<path d="M116 122 Q80 130 50 118" fill="none" stroke="{pk.AMBER}" stroke-width="2" marker-end="url(#{pfx}-ar-amber)"/>')
    b.append(pk.txt(20, 102, "PULL GUTS", size=12, color=pk.AMBER, weight=700))
    b.append(pk.callout(156, 140, 174, 180, "5–6 in Herring", "keep belly skin whole", anchor="start"))
    out.append(write_svg("cut-plug-herring-3", pk.svg_wrap(
        pfx, H, "Step 3: pull guts from 5 to 6 in herring without tearing thin belly skin", "".join(b))))

    # ---- Step 4 ----
    pfx, H = "cph4", 220
    b = [pk.blackboard(pfx, H, frame=True, seed=205), pk.step_header(4, "Set 4/0 front hook near backbone")]
    b.append(pk.draw_herring(pfx, 64, 122, length=216, height=60, cut=True))
    b.append(f'<path d="M22 100 Q66 108 102 122" fill="none" stroke="{pk.CHALK}" stroke-width="1.6"/>')
    b.append(f'<path d="M102 122 L138 104" fill="none" stroke="{pk.GOLD}" stroke-width="1.8" stroke-dasharray="3 3"/>')
    b.append(pk.draw_hook(pfx, 136, 104, angle=-10, scale=1.05, snell=True))
    b.append(pk.callout(148, 100, 168, 72, "4/0 Barbless", "octopus · controls roll", anchor="start", color=pk.GOLD))
    b.append(pk.txt(18, 192, "20–30 lb leader in cut face · 5–6 in herring", size=12, color=pk.CHALK_SOFT, weight=400))
    out.append(write_svg("cut-plug-herring-4", pk.svg_wrap(
        pfx, H, "Step 4: push 4/0 barbless octopus front hook on 20 to 30 lb leader through cut face out near backbone", "".join(b))))

    # ---- Step 5 ----
    pfx, H = "cph5", 220
    b = [pk.blackboard(pfx, H, frame=True, seed=206), pk.step_header(5, "Bury 3/0 trailing hook ~3 in back")]
    b.append(pk.draw_herring(pfx, 64, 122, length=216, height=60, cut=True))
    b.append(f'<path d="M22 100 Q66 108 102 122" fill="none" stroke="{pk.CHALK_SOFT}" stroke-width="1.4"/>')
    b.append(pk.draw_hook(pfx, 136, 104, angle=-10, scale=0.95, snell=True))
    b.append(f'<path d="M150 100 Q178 92 208 114" fill="none" stroke="{pk.CHALK}" stroke-width="1.5"/>')
    b.append(pk.draw_hook(pfx, 206, 114, angle=10, scale=1.05, snell=True))
    b.append(pk.callout(146, 98, 146, 72, "4/0 Front", None, anchor="middle", color=pk.GOLD))
    b.append(pk.callout(218, 118, 196, 178, "3/0 Barbless (~3 in back)", "usually hooks the fish", anchor="middle", color=pk.GOLD))
    out.append(write_svg("cut-plug-herring-5", pk.svg_wrap(
        pfx, H, "Step 5: bury 3/0 barbless trailing hook in the side about 3 in behind the 4/0 front hook", "".join(b))))

    # ---- Step 6 ----
    pfx, H = "cph6", 220
    b = [pk.blackboard(pfx, H, frame=True, seed=207), pk.step_header(6, "Test roll beside the boat")]
    b.append(pk.water_zone(pfx, 84, H - 10, label_surface=True))
    b.append(f'<path d="M26 120 L96 134" fill="none" stroke="{pk.CHALK}" stroke-width="1.5"/>')
    b.append(pk.draw_herring(pfx, 92, 136, length=154, height=42, cut=True, angle=4))
    b.append(f'<ellipse cx="250" cy="146" rx="10" ry="26" fill="none" stroke="{pk.AMBER}" stroke-width="1.8" stroke-dasharray="4 3"/>')
    b.append(f'<path d="M259 166 L263 158" fill="none" stroke="{pk.AMBER}" stroke-width="1.8" marker-end="url(#{pfx}-ar-amber)"/>')
    b.append(pk.txt(272, 138, "TIGHT", size=12, color=pk.AMBER, weight=700))
    b.append(pk.txt(272, 154, "SPIRAL", size=12, color=pk.AMBER, weight=700))
    b.append(pk.txt(18, 194, "5–6 in herring · re-hook if it tumbles", size=12, color=pk.CHALK_SOFT, weight=400))
    out.append(write_svg("cut-plug-herring-6", pk.svg_wrap(
        pfx, H, "Step 6: pull 5 to 6 in cut-plug herring beside boat to verify a tight even spiral roll", "".join(b))))
    return out


# ============================================================================
# 3. MOOCHING RIG
# ============================================================================
def build_mooching_rig():
    out = []
    # ---- Hero (screen-reader title restored verbatim!) ----
    pfx, H = "moo", 520
    b = [pk.blackboard(pfx, H, frame=True, seed=301)]
    b.append(pk.header("Mooching Rig", "Banana Sinker · 5–6 in Cut-Plug Herring", y=28))
    b.append(pk.water_zone(pfx, 138, H - 10, label_surface=False))
    b.append(pk.txt(20, 154, "SURFACE", size=12, color=pk.CYAN, anchor="start", weight=600, spacing=0.06))
    b.append(pk.seabed(468, H - 10, seed=31))

    b.append(pk.draw_boat(pfx, 62, 138, scale=0.78, facing=-1))
    b.append(f'<path d="M88 120 Q112 100 134 82" fill="none" stroke="{pk.CHALK}" stroke-width="2.6" stroke-linecap="round"/>')
    b.append(f'<circle cx="94" cy="120" r="4" fill="url(#{pfx}-gold)" stroke="{pk.CHALK}" stroke-width="1"/>')

    b.append(f'<line x1="134" y1="82" x2="176" y2="124" stroke="{pk.CHALK}" stroke-width="1.6"/>')
    b.append(pk.draw_banana_sinker(pfx, 176, 124, angle=45))
    b.append(pk.draw_bead_chain(pfx, 213, 161, n=5, angle=45, scale=0.95))
    b.append(f'<line x1="238" y1="186" x2="262" y2="210" stroke="{pk.CHALK_SOFT}" stroke-width="1.5"/>')
    b.append(pk.line_break_marks(250, 198, angle=45))
    b.append(pk.draw_herring(pfx, 254, 204, length=88, height=26, cut=True, angle=45))
    b.append(pk.draw_hook(pfx, 274, 224, angle=38, scale=0.62, snell=True))
    b.append(pk.draw_hook(pfx, 292, 242, angle=52, scale=0.60, snell=True))
    b.append(f'<ellipse cx="290" cy="240" rx="34" ry="14" transform="rotate(45 290 240)" fill="none" stroke="{pk.AMBER}" stroke-width="1.5" stroke-dasharray="4 4"/>')

    # 45 deg angle guide
    b.append(f'<line x1="164" y1="112" x2="164" y2="186" stroke="{pk.CHALK_MUTED}" stroke-width="1" stroke-dasharray="3 3"/>')
    b.append(f'<path d="M164 162 A48 48 0 0 0 198 148" fill="none" stroke="{pk.AMBER}" stroke-width="1.6"/>')
    b.append(pk.txt(156, 170, "≈45°", size=12, color=pk.AMBER, anchor="end", weight=700))
    b.append(pk.txt(156, 185, "line angle", size=12, color=pk.CHALK_SOFT, anchor="end", weight=400))

    # Callouts (every drawn part speced, >= 12px)
    b.append(pk.callout(134, 82, 162, 74, "Rod + mainline", "8½–10½ ft · 15–20 lb", anchor="start"))
    b.append(pk.callout(194, 142, 224, 124, "Banana sinker", "2–6 oz (3–4 oz typ)", anchor="start"))
    b.append(pk.callout(226, 174, 244, 168, "4–6 Ball chain", "75 lb · stops twist", anchor="start", color=pk.GOLD))
    b.append(pk.callout(248, 196, 166, 238, "Leader 4–8 ft", "20–30 lb mono", anchor="end"))
    b.append(pk.callout(274, 228, 190, 290, "2/0–4/0 Barbless", "4/0 front · 3/0 rear", anchor="end", color=pk.GOLD))
    b.append(pk.callout(292, 246, 214, 346, "5–6 in Herring", "cut-plug · tight roll", anchor="end"))
    b.append(pk.txt(342, 452, "Chinook 70–150 ft · coho 50–100 ft", size=12, color=pk.CHALK_SOFT, anchor="end", weight=400))

    out.append(write_svg("mooching-rig", pk.svg_wrap(
        pfx, H, "Mooching rig: rod, banana sinker, bead chain swivel, leader and tandem-hook cut-plug herring at a 45 degree line angle", "".join(b))))

    # ---- Step 1 ----
    pfx, H = "moo1", 220
    b = [pk.blackboard(pfx, H, frame=True, seed=302), pk.step_header(1, "Snell tandem hooks ~3 in apart")]
    b.append(f'<line x1="20" y1="114" x2="262" y2="114" stroke="{pk.CHALK}" stroke-width="1.6"/>')
    b.append(pk.line_break_marks(64, 114))
    b.append(pk.draw_hook(pfx, 128, 114, angle=0, scale=1.2, snell=True))
    b.append(pk.draw_hook(pfx, 236, 114, angle=0, scale=1.05, snell=True))
    b.append(pk.dim_line(pfx, 134, 80, 242, 80, "≈3 IN APART", ty=72, color=pk.AMBER))
    b.append(pk.callout(50, 114, 20, 168, "4–8 ft Leader", "20–30 lb mono", anchor="start"))
    b.append(pk.callout(146, 128, 162, 168, "Front 4/0", "barbless", anchor="middle", color=pk.GOLD))
    b.append(pk.callout(252, 126, 276, 168, "Rear 3/0", "5–6 in bait", anchor="middle", color=pk.GOLD))
    out.append(write_svg("mooching-rig-1", pk.svg_wrap(
        pfx, H, "Step 1: snell 4/0 front and 3/0 rear barbless octopus hooks about 3 in apart on 4 to 8 ft of 20 to 30 lb mono leader", "".join(b))))

    # ---- Step 2 ----
    pfx, H = "moo2", 220
    b = [pk.blackboard(pfx, H, frame=True, seed=303), pk.step_header(2, "Tie banana sinker & bead chain")]
    b.append(f'<line x1="20" y1="114" x2="104" y2="114" stroke="{pk.CHALK}" stroke-width="1.8"/>')
    b.append(pk.draw_banana_sinker(pfx, 104, 114, angle=0))
    b.append(pk.draw_bead_chain(pfx, 158, 114, n=6, angle=0, scale=1.1))
    b.append(f'<line x1="204" y1="114" x2="338" y2="114" stroke="{pk.AMBER}" stroke-width="1.8"/>')
    b.append(pk.callout(56, 114, 20, 74, "15–20 lb Mainline", "to front eye", anchor="start"))
    b.append(pk.callout(130, 104, 116, 172, "2–6 oz Sinker", "3–4 oz typical", anchor="middle"))
    b.append(pk.callout(182, 120, 256, 172, "4–6 Ball (75 lb)", "to 20–30 lb leader", anchor="middle", color=pk.GOLD))
    out.append(write_svg("mooching-rig-2", pk.svg_wrap(
        pfx, H, "Step 2: tie 15 to 20 lb mainline to 2 to 6 oz banana sinker and 20 to 30 lb leader to 4 to 6 bead 75 lb chain swivel", "".join(b))))

    # ---- Step 3 ----
    pfx, H = "moo3", 220
    b = [pk.blackboard(pfx, H, frame=True, seed=304), pk.step_header(3, "Drop & reel slowly at ~45°")]
    b.append(pk.water_zone(pfx, 84, H - 10, label_surface=True))
    b.append(pk.draw_boat(pfx, 64, 84, scale=0.65, facing=-1))
    b.append(f'<path d="M90 70 L176 156" fill="none" stroke="{pk.CHALK}" stroke-width="1.7"/>')
    b.append(f'<line x1="110" y1="90" x2="110" y2="162" stroke="{pk.CHALK_MUTED}" stroke-width="1" stroke-dasharray="3 3"/>')
    b.append(f'<path d="M110 138 A42 42 0 0 0 140 124" fill="none" stroke="{pk.AMBER}" stroke-width="1.6"/>')
    b.append(pk.txt(102, 146, "45°", size=12, color=pk.AMBER, anchor="end", weight=700))
    b.append(pk.draw_banana_sinker(pfx, 174, 154, angle=45))
    b.append(pk.draw_herring(pfx, 224, 168, length=74, height=22, cut=True, angle=14))
    b.append(f'<path d="M196 142 L176 122" fill="none" stroke="{pk.CYAN}" stroke-width="1.8" marker-end="url(#{pfx}-ar-cyan)"/>')
    b.append(pk.txt(206, 132, "SLOW REEL (<2 MPH)", size=12, color=pk.CYAN, weight=700))
    b.append(pk.txt(18, 198, "3–4 oz sinker · 5–6 in herring · avoid vertical", size=12, color=pk.CHALK_SOFT, weight=400))
    out.append(write_svg("mooching-rig-3", pk.svg_wrap(
        pfx, H, "Step 3: drop 3 to 4 oz sinker and 5 to 6 in herring to depth, reel slowly under 2 mph near 45 degrees", "".join(b))))
    return out


# ============================================================================
# 4. DOWNRIGGER TROLLING
# ============================================================================
def build_downrigger_trolling():
    out = []
    # ---- Hero ----
    pfx, H = "drg", 604
    b = [pk.blackboard(pfx, H, frame=True, seed=401)]
    b.append(pk.header("Downrigger Trolling Rig", "10–15 lb Ball · Release Clip · Flasher Spread", y=28))
    b.append(pk.water_zone(pfx, 138, 412, label_surface=False))
    b.append(pk.txt(20, 154, "SURFACE", size=12, color=pk.CYAN, anchor="start", weight=600, spacing=0.06))
    b.append(pk.target_band(pfx, 274, 374))

    b.append(pk.draw_boat(pfx, 74, 138, scale=0.88, facing=-1, downrigger=True))
    b.append(f'<path d="M22 76 L74 76" fill="none" stroke="{pk.CYAN}" stroke-width="1.8" marker-start="url(#{pfx}-ar-cyan)"/>')
    b.append(pk.txt(20, 68, "CHINOOK ≈2–2.5 MPH", size=12, color=pk.CYAN, weight=700))

    b.append(f'<line x1="130" y1="113" x2="276" y2="332" stroke="{pk.CHALK_SOFT}" stroke-width="1.5"/>')
    b.append(f'<line x1="130" y1="113" x2="130" y2="232" stroke="{pk.CHALK_MUTED}" stroke-width="1" stroke-dasharray="3 3"/>')
    b.append(f'<path d="M130 188 A75 75 0 0 0 170 176" fill="none" stroke="{pk.AMBER}" stroke-width="1.8"/>')
    b.append(pk.txt(122, 190, "BLOWBACK", size=12, color=pk.AMBER, anchor="end", weight=700))
    b.append(pk.txt(122, 205, "25–40°", size=12, color=pk.CHALK, anchor="end", weight=600))
    b.append(pk.txt(122, 220, "(30–35° best)", size=12, color=pk.CHALK_SOFT, anchor="end", weight=400))

    b.append(f'<path d="M98 118 Q138 90 180 74" fill="none" stroke="{pk.CHALK}" stroke-width="2.6" stroke-linecap="round"/>')
    b.append(f'<path d="M180 74 Q226 156 266 300" fill="none" stroke="{pk.CHALK}" stroke-width="1.5"/>')
    b.append(f'<path d="M278 302 Q314 310 344 316" fill="none" stroke="{pk.CHALK}" stroke-width="1.5"/>')

    b.append(pk.draw_release_clip(pfx, 263, 298, angle=10))
    b.append(pk.draw_cannonball(pfx, 278, 346, r=13))

    b.append(pk.draw_salmon_silhouette(pfx, 68, 322, scale=0.85, facing=1))
    b.append(pk.draw_salmon_silhouette(pfx, 114, 348, scale=0.72, facing=1))

    b.append(f'<circle cx="276" cy="326" r="36" fill="none" stroke="{pk.GOLD}" stroke-width="1" stroke-dasharray="4 3" opacity="0.75"/>')
    b.append(f'<line x1="256" y1="358" x2="218" y2="420" stroke="{pk.GOLD}" stroke-width="1" stroke-dasharray="4 3" opacity="0.75"/>')

    # Callouts (all parts speced, >= 12px)
    b.append(pk.callout(126, 112, 188, 70, "Downrigger", "150 lb wire · counter", anchor="start"))
    b.append(pk.callout(180, 74, 214, 112, "Rod + mainline", "8–10 ft · 20–30 lb", anchor="start"))
    b.append(pk.callout(262, 300, 198, 264, "Release clip", "8–20 ft setback", anchor="end", color=pk.GOLD))
    b.append(pk.callout(264, 348, 198, 318, "Cannonball", "10–15 lb lead", anchor="end"))
    b.append(pk.txt(20, 396, "Lure runs slightly above counter depth", size=12, color=pk.CHALK_SOFT, weight=400))

    # Close-up setback panel at bottom
    b.append(f'<rect x="14" y="420" width="332" height="170" rx="6" fill="{pk.BG_LO}" fill-opacity="0.6" stroke="{pk.GOLD}" stroke-width="0.9" stroke-dasharray="4 3" opacity="0.8"/>')
    b.append(pk.txt(24, 440, "BEHIND THE RELEASE (NOT TO SCALE)", size=12, color=pk.GOLD, weight=700, spacing=0.04))
    py = 492
    b.append(pk.draw_release_clip(pfx, 22, py - 2, angle=0))
    b.append(f'<line x1="36" y1="{py}" x2="118" y2="{py}" stroke="{pk.CHALK}" stroke-width="1.6"/>')
    b.append(pk.line_break_marks(76, py))
    b.append(pk.draw_flasher(pfx, 118, py, length=74, height=26, cid_suffix="subfl"))
    b.append(f'<line x1="196" y1="{py}" x2="240" y2="{py}" stroke="{pk.CHALK_SOFT}" stroke-width="1.5"/>')
    b.append(pk.draw_hoochie(pfx, 240, py, scale=0.92, show_beads=True, show_hooks=True))
    b.append(pk.dim_line(pfx, 36, 464, 116, 464, "8–20 FT", ty=458, color=pk.CHALK_SOFT))
    b.append(pk.dim_line(pfx, 196, 464, 240, 464, "18–50 IN", ty=458, color=pk.CHALK_SOFT))
    b.append(pk.callout(156, 506, 126, 538, "Flasher", ["8 in (<60 ft)", "11 in (>60 ft)"], anchor="middle"))
    b.append(pk.callout(266, 504, 268, 538, "4.25 in Hoochie", ["2.5 in pink · 3/0–5/0", "barbless · or 3 in spoon"], anchor="middle"))
    b.append(pk.txt(24, 582, "40–60 lb leader · see species chart", size=12, color=pk.CHALK_SOFT, weight=400))

    out.append(write_svg("downrigger-trolling", pk.svg_wrap(
        pfx, H, "Downrigger trolling rig: boat, 150 lb wire and 10 to 15 lb cannonball, release clip, 8 to 20 ft setback, 8 or 11 in flasher, 40 to 60 lb leader, and 4.25 in hoochie or 3 in spoon", "".join(b))))

    # ---- Step 1 ----
    pfx, H = "drg1", 222
    b = [pk.blackboard(pfx, H, frame=True, seed=402), pk.step_header(1, "Let lure out 8–20 ft behind clip")]
    b.append(pk.water_zone(pfx, 84, H - 10, label_surface=True))
    b.append(pk.draw_boat(pfx, 56, 84, scale=0.65, facing=-1))
    b.append(f'<path d="M84 72 L166 136" fill="none" stroke="{pk.CHALK}" stroke-width="1.6"/>')
    b.append(pk.draw_flasher(pfx, 166, 136, length=74, height=24, angle=8, cid_suffix="d1"))
    b.append(f'<line x1="242" y1="147" x2="268" y2="150" stroke="{pk.CHALK_SOFT}" stroke-width="1.4"/>')
    b.append(pk.draw_hoochie(pfx, 268, 150, angle=8, scale=0.72, show_beads=True, show_hooks=True))
    b.append(pk.dim_line(pfx, 92, 110, 162, 156, "8–20 FT", tx=118, ty=154, color=pk.AMBER))
    b.append(pk.txt(18, 198, "8/11 in flasher · 4.25 in hoochie · 20–30 lb line", size=12, color=pk.CHALK_SOFT, weight=400))
    out.append(write_svg("downrigger-trolling-1", pk.svg_wrap(
        pfx, H, "Step 1: free-spool 8 or 11 in flasher and 4.25 in hoochie 8 to 20 ft behind clip on 20 to 30 lb mainline", "".join(b))))

    # ---- Step 2 ----
    pfx, H = "drg2", 222
    b = [pk.blackboard(pfx, H, frame=True, seed=403), pk.step_header(2, "Pinch line into release clip")]
    b.append(f'<line x1="126" y1="52" x2="126" y2="156" stroke="{pk.CHALK_SOFT}" stroke-width="1.8"/>')
    b.append(pk.draw_cannonball(pfx, 126, 174, r=14))
    b.append(pk.draw_release_clip(pfx, 126, 108, angle=0))
    b.append(f'<path d="M36 96 Q90 106 138 110 L328 114" fill="none" stroke="{pk.AMBER}" stroke-width="2"/>')
    b.append(pk.callout(126, 72, 20, 74, "150 lb Wire", None, anchor="start"))
    b.append(pk.callout(138, 108, 184, 78, "Release clip", "20–30 lb mainline", anchor="start", color=pk.GOLD))
    b.append(pk.callout(126, 174, 184, 176, "10–15 lb Ball", "just below clip", anchor="start"))
    out.append(write_svg("downrigger-trolling-2", pk.svg_wrap(
        pfx, H, "Step 2: pinch 20 to 30 lb mainline into release clip on 150 lb wire just above 10 to 15 lb cannonball", "".join(b))))

    # ---- Step 3 ----
    pfx, H = "drg3", 222
    b = [pk.blackboard(pfx, H, frame=True, seed=404), pk.step_header(3, "Lower ball & reel slack tight")]
    b.append(pk.water_zone(pfx, 84, H - 10, label_surface=True))
    b.append(pk.draw_boat(pfx, 64, 84, scale=0.68, facing=-1, downrigger=True))
    b.append(f'<line x1="108" y1="66" x2="210" y2="170" stroke="{pk.CHALK_SOFT}" stroke-width="1.5"/>')
    b.append(pk.draw_cannonball(pfx, 214, 176, r=11))
    b.append(f'<path d="M84 70 Q128 50 162 48" fill="none" stroke="{pk.CHALK}" stroke-width="2.4"/>')
    b.append(f'<path d="M162 48 Q192 100 206 158" fill="none" stroke="{pk.AMBER}" stroke-width="1.7"/>')
    b.append(f'<path d="M226 114 L226 154" fill="none" stroke="{pk.CYAN}" stroke-width="1.8" marker-end="url(#{pfx}-ar-cyan)"/>')
    b.append(pk.txt(236, 134, "LOWER 10–15 LB", size=12, color=pk.CYAN, weight=700))
    b.append(pk.txt(18, 200, "8–10 ft rod in holder · 25–40° wire blowback", size=12, color=pk.CHALK_SOFT, weight=400))
    out.append(write_svg("downrigger-trolling-3", pk.svg_wrap(
        pfx, H, "Step 3: lower 10 to 15 lb cannonball to depth at 25 to 40 degrees blowback and reel 8 to 10 ft rod tight", "".join(b))))

    # ---- Step 4 ----
    pfx, H = "drg4", 222
    b = [pk.blackboard(pfx, H, frame=True, seed=405), pk.step_header(4, "Bite pops clip · grab rod & reel")]
    b.append(pk.water_zone(pfx, 88, H - 10, label_surface=True))
    b.append(pk.draw_boat(pfx, 64, 88, scale=0.68, facing=-1, downrigger=True))
    b.append(f'<path d="M84 74 Q112 54 132 50" fill="none" stroke="{pk.AMBER}" stroke-width="2.6" stroke-linecap="round"/>')
    b.append(f'<path d="M124 74 L134 56" fill="none" stroke="{pk.AMBER}" stroke-width="1.6" marker-end="url(#{pfx}-ar-amber)"/>')
    b.append(pk.txt(144, 62, "8–10 FT ROD POPS UP", size=12, color=pk.AMBER, weight=700))
    b.append(f'<path d="M132 50 Q204 116 272 152" fill="none" stroke="{pk.CHALK}" stroke-width="1.7"/>')
    b.append(pk.draw_salmon_silhouette(pfx, 294, 154, scale=1.1, facing=1))
    b.append(f'<line x1="108" y1="70" x2="146" y2="152" stroke="{pk.CHALK_SOFT}" stroke-width="1.4" stroke-dasharray="3 3"/>')
    b.append(pk.draw_cannonball(pfx, 148, 158, r=10))
    b.append(f'<path d="M166 156 L166 124" fill="none" stroke="{pk.CYAN}" stroke-width="1.8" marker-end="url(#{pfx}-ar-cyan)"/>')
    b.append(pk.txt(174, 144, "RAISE 10–15 LB BALL", size=12, color=pk.CYAN, weight=700))
    out.append(write_svg("downrigger-trolling-4", pk.svg_wrap(
        pfx, H, "Step 4: strike pops clip, 8 to 10 ft rod springs up, reel fish and raise 10 to 15 lb ball", "".join(b))))
    return out


# ============================================================================
# 5. DIVER RIG
# ============================================================================
def build_diver_rig():
    out = []
    # ---- Hero ----
    pfx, H = "dvr", 576
    b = [pk.blackboard(pfx, H, frame=True, seed=501)]
    b.append(pk.header("Diver Rig", "Small (0) / Large (1) / Jumbo (3) · 8–11 in Flasher", y=28))
    b.append(pk.water_zone(pfx, 134, 442, label_surface=True))

    b.append(pk.draw_boat(pfx, 62, 134, scale=0.78, facing=-1))
    b.append(f'<path d="M88 118 Q116 96 144 78" fill="none" stroke="{pk.CHALK}" stroke-width="2.6" stroke-linecap="round"/>')
    b.append(f'<path d="M144 78 Q166 154 142 216" fill="none" stroke="{pk.CHALK}" stroke-width="1.6"/>')

    b.append(pk.draw_diver(pfx, 142, 216, angle=30, scale=0.92))
    b.append(f'<line x1="186" y1="241" x2="201" y2="250" stroke="{pk.AMBER}" stroke-width="2.2" stroke-dasharray="3 2"/>')
    b.append(f'<line x1="201" y1="250" x2="230" y2="267" stroke="{pk.CHALK}" stroke-width="1.6"/>')
    b.append(pk.line_break_marks(216, 258, angle=30))
    b.append(pk.draw_flasher(pfx, 230, 267, length=52, height=20, angle=30, cid_suffix="dvf"))
    b.append(f'<line x1="277" y1="294" x2="294" y2="304" stroke="{pk.CHALK_SOFT}" stroke-width="1.6"/>')
    b.append(pk.draw_hoochie(pfx, 294, 304, angle=30, scale=0.60, show_beads=True, show_hooks=True))

    # Callouts (every drawn part speced, >= 12px, including flasher-to-lure leader + barbless!)
    b.append(pk.callout(144, 78, 174, 72, "Rod + braid", "30–50 lb rod · 30–40 lb", anchor="start"))
    b.append(pk.callout(142, 216, 126, 174, "Snap + trip", "pops on strike", anchor="end", color=pk.GOLD))
    b.append(pk.callout(164, 232, 124, 224, "Diver 3¼–4⅞ in", ["#0 30 ft · #1 50 ft", "Jumbo #3 100 ft"], anchor="end"))
    b.append(pk.callout(194, 245, 224, 208, "Snubber 6–12 in", "6/8/12 in · 115 lb", anchor="start", color=pk.AMBER))
    b.append(pk.callout(216, 258, 152, 296, "Leader 4–6 ft", "diver to flasher", anchor="end"))
    b.append(pk.callout(256, 282, 246, 254, "8/11 in Flasher", None, anchor="start"))
    b.append(pk.callout(286, 299, 178, 342, "Lure leader 18–50 in", "40–60 lb (WDFW chart)", anchor="end"))
    b.append(pk.callout(308, 314, 218, 392, "4.25 in Hoochie", ["2.5 in pink · 3/0–5/0 barbless", "or 3 in spoon"], anchor="end"))

    # Top view panel
    b.append(f'<rect x="14" y="452" width="332" height="108" rx="6" fill="{pk.BG_LO}" fill-opacity="0.6" stroke="{pk.CHALK}" stroke-width="0.9" stroke-dasharray="4 3" opacity="0.8"/>')
    b.append(pk.txt(24, 472, "TOP VIEW: DIAL SPREAD", size=12, color=pk.GOLD, weight=700, spacing=0.04))
    b.append(pk.txt(24, 490, "0 = straight down", size=12, color=pk.CHALK_SOFT, weight=400))
    b.append(pk.txt(24, 506, "1–3 = out to side", size=12, color=pk.CHALK_SOFT, weight=400))
    b.append(f'<path d="M236 466 Q246 476 246 494 L226 494 Q226 476 236 466 Z" fill="url(#{pfx}-boat)" stroke="{pk.CHALK}" stroke-width="1.5"/>')
    b.append(f'<line x1="232" y1="494" x2="180" y2="534" stroke="{pk.CYAN}" stroke-width="1.5" stroke-dasharray="4 3"/>')
    b.append(f'<line x1="236" y1="494" x2="236" y2="542" stroke="{pk.CHALK_SOFT}" stroke-width="1.5" stroke-dasharray="4 3"/>')
    b.append(f'<line x1="240" y1="494" x2="292" y2="534" stroke="{pk.CYAN}" stroke-width="1.5" stroke-dasharray="4 3"/>')
    b.append(f'<circle cx="180" cy="534" r="4.5" fill="url(#{pfx}-gold)" stroke="{pk.CHALK}" stroke-width="1"/>')
    b.append(f'<circle cx="236" cy="542" r="4.5" fill="url(#{pfx}-gold)" stroke="{pk.CHALK}" stroke-width="1"/>')
    b.append(f'<circle cx="292" cy="534" r="4.5" fill="url(#{pfx}-gold)" stroke="{pk.CHALK}" stroke-width="1"/>')
    b.append(pk.txt(170, 538, "1–3", size=12, color=pk.AMBER, anchor="end", weight=700))
    b.append(pk.txt(246, 548, "0", size=12, color=pk.CHALK, anchor="start", weight=700))
    b.append(pk.txt(302, 538, "1–3", size=12, color=pk.AMBER, anchor="start", weight=700))

    out.append(write_svg("diver-rig", pk.svg_wrap(
        pfx, H, "Diver rig: 30 to 50 lb rod, 30 to 40 lb braid, Small 0 / Large 1 / Jumbo 3 directional diver, 6 to 12 in snubber, 4 to 6 ft leader to 8 or 11 in flasher, 18 to 50 in (40 to 60 lb) lure leader, 4.25 in hoochie with 3/0 to 5/0 barbless hooks or 3 in spoon, and top view of dial spread", "".join(b))))

    # ---- Step 1 ----
    pfx, H = "dvr1", 220
    b = [pk.blackboard(pfx, H, frame=True, seed=502), pk.step_header(1, "Set direction dial & trip")]
    b.append(pk.draw_diver(pfx, 126, 120, angle=0, scale=1.65))
    b.append(pk.callout(174, 118, 224, 80, "Dial (0 or 1–3)", ["#0 3¼ in · #1 4⅛ in", "Jumbo (#3) 4⅞ in"], anchor="start", color=pk.GOLD))
    b.append(pk.callout(130, 118, 18, 80, "Trip arm", ["holds troll,", "pops on bite"], anchor="start", color=pk.AMBER))
    b.append(pk.txt(18, 194, "6/8/12 in snubber (115 lb) · 4–6 ft to flasher", size=12, color=pk.CHALK_SOFT, weight=400))
    out.append(write_svg("diver-rig-1", pk.svg_wrap(
        pfx, H, "Step 1: set direction dial 0 to 3 and trip on Small 0, Large 1, or Jumbo 3 diver with 6 to 12 in snubber", "".join(b))))

    # ---- Step 2 ----
    pfx, H = "dvr2", 220
    b = [pk.blackboard(pfx, H, frame=True, seed=503), pk.step_header(2, "Let line out slowly for depth")]
    b.append(pk.water_zone(pfx, 84, H - 10, label_surface=True))
    b.append(pk.draw_boat(pfx, 64, 84, scale=0.68, facing=-1))
    b.append(f'<path d="M92 70 Q136 124 184 150" fill="none" stroke="{pk.CHALK}" stroke-width="1.7"/>')
    b.append(pk.draw_diver(pfx, 184, 150, angle=26, scale=0.85))
    b.append(f'<path d="M234 142 L264 168" fill="none" stroke="{pk.CYAN}" stroke-width="1.8" marker-end="url(#{pfx}-ar-cyan)"/>')
    b.append(pk.txt(242, 128, "30–40 LB BRAID", size=12, color=pk.CYAN, weight=700))
    b.append(pk.txt(242, 144, "TO 100 FT", size=12, color=pk.CYAN, weight=700))
    b.append(pk.txt(18, 198, "#0 (30 ft) · #1 (50 ft) · Jumbo #3 (100 ft)", size=12, color=pk.CHALK_SOFT, weight=400))
    out.append(write_svg("diver-rig-2", pk.svg_wrap(
        pfx, H, "Step 2: let 30 to 40 lb braid out slowly while trolling: Size 0 to 30 ft, Size 1 to 50 ft, Jumbo 3 to 100 ft", "".join(b))))

    # ---- Step 3 ----
    pfx, H = "dvr3", 220
    b = [pk.blackboard(pfx, H, frame=True, seed=504), pk.step_header(3, "Bite trips diver flat")]
    b.append(pk.water_zone(pfx, 84, H - 10, label_surface=True))
    b.append(f'<line x1="22" y1="120" x2="132" y2="126" stroke="{pk.CHALK}" stroke-width="1.7"/>')
    b.append(pk.draw_diver(pfx, 132, 126, angle=-6, scale=0.95))
    b.append(f'<path d="M164 108 L164 90" fill="none" stroke="{pk.AMBER}" stroke-width="1.8" marker-end="url(#{pfx}-ar-amber)"/>')
    b.append(pk.txt(176, 100, "RIDES UP FLAT", size=12, color=pk.AMBER, weight=700))
    b.append(f'<line x1="186" y1="122" x2="262" y2="138" stroke="{pk.CHALK}" stroke-width="1.6"/>')
    b.append(pk.draw_salmon_silhouette(pfx, 290, 142, scale=1.1, facing=1))
    b.append(pk.txt(18, 198, "4–6 ft to flasher · 18–50 in (40–60 lb) to lure", size=12, color=pk.CHALK_SOFT, weight=400))
    out.append(write_svg("diver-rig-3", pk.svg_wrap(
        pfx, H, "Step 3: strike trips diver flat while 6 to 12 in snubber, 4 to 6 ft flasher leader, and 18 to 50 in lure leader cushion the fight", "".join(b))))
    return out


# ============================================================================
# 6. KOKANEE DODGER (KOKANEE-SPECIFIC SMALL SIZES — ALL SOURCED!)
# ============================================================================
def build_kokanee_dodger():
    out = []
    # ---- Hero ----
    pfx, H = "kok", 516
    b = [pk.blackboard(pfx, H, frame=True, seed=601)]
    b.append(pk.header("Kokanee Dodger Rig", "4–6 in Dodger · 1.5 in Micro Hoochie", y=28))
    b.append(pk.water_zone(pfx, 126, 464, label_surface=False))
    b.append(pk.txt(20, 120, "SURFACE", size=12, color=pk.CYAN, anchor="start", weight=600, spacing=0.06))
    b.append(pk.seabed(464, H - 10, seed=61))

    b.append(pk.draw_boat(pfx, 286, 126, scale=0.78, facing=1))
    b.append(f'<path d="M22 76 L112 76" fill="none" stroke="{pk.CYAN}" stroke-width="1.8" marker-end="url(#{pfx}-ar-cyan)"/>')
    b.append(pk.txt(20, 68, "TROLL 0.8–1.4 MPH", size=12, color=pk.CYAN, weight=700))

    b.append(f'<path d="M254 110 L216 86" fill="none" stroke="{pk.CHALK}" stroke-width="2.6" stroke-linecap="round"/>')
    b.append(f'<path d="M216 86 Q208 118 204 146" fill="none" stroke="{pk.CHALK}" stroke-width="1.6"/>')

    b.append(f'<g transform="translate(202 146) rotate(132)">'
             f'<circle cx="2" cy="0" r="2.2" fill="none" stroke="{pk.GOLD}" stroke-width="1.4"/>'
             f'<path d="M5 0 C10 -6 22 -6 28 0 C22 6 10 6 5 0 Z" fill="url(#{pfx}-lead)" stroke="{pk.CHALK}" stroke-width="1.4"/>'
             f'<circle cx="30" cy="0" r="2.2" fill="none" stroke="{pk.GOLD}" stroke-width="1.4"/>'
             f'</g>')
    b.append(f'<line x1="181" y1="170" x2="167" y2="186" stroke="{pk.CHALK}" stroke-width="1.5"/>')
    b.append(pk.draw_bead_chain(pfx, 167, 186, n=4, angle=132, scale=0.85))
    b.append(pk.draw_dodger(pfx, 146, 210, length=66, height=22, angle=132, cid_suffix="kdg"))
    b.append(f'<line x1="102" y1="259" x2="80" y2="283" stroke="{pk.CHALK_SOFT}" stroke-width="1.5"/>')
    b.append(pk.draw_hoochie(pfx, 80, 283, angle=132, scale=0.68, show_beads=True, show_hooks=True, bait="corn"))

    b.append(f'<g fill="{pk.CORAL}" opacity="0.75">'
             f'<circle cx="62" cy="306" r="2.4"/><circle cx="54" cy="316" r="2"/><circle cx="66" cy="318" r="1.8"/>'
             f'</g>')

    # Callouts (ALL strictly sourced kokanee specs, >= 12px, exact bait wording!)
    b.append(pk.callout(212, 102, 178, 100, "Mainline", "8–12 lb mono", anchor="end"))
    b.append(pk.callout(192, 158, 158, 150, "Inline weight", "or downrigger", anchor="end"))
    b.append(pk.callout(160, 196, 194, 194, "4-Ball swivel", "35 lb · stops twist", anchor="start", color=pk.GOLD))
    b.append(pk.callout(124, 236, 158, 240, "Dodger 4–6 in", "swings side to side", anchor="start"))
    b.append(pk.callout(92, 270, 134, 286, "Leader 2–2½×", "8–15 in (short)", anchor="start"))
    b.append(pk.callout(64, 296, 134, 334, "1.5 in Micro Hoochie", "#2–#4 tandem hooks", anchor="start"))
    b.append(pk.callout(38, 334, 134, 392, "White corn / maggots", "1 corn or 2 maggots per hook", anchor="start", color=pk.GOLD))
    b.append(pk.callout(58, 316, 20, 434, "Shrimp scent", "gel or cured", anchor="start", color=pk.CORAL))
    b.append(pk.txt(342, 492, "Mid-depth · deeper on bright days", size=12, color=pk.CHALK_SOFT, anchor="end", weight=400))

    out.append(write_svg("kokanee-dodger", pk.svg_wrap(
        pfx, H, "Kokanee dodger rig: 8 to 12 lb mono mainline, inline weight or downrigger, 4-ball 35 lb swivel, 4 to 6 in dodger, 2 to 2.5x dodger (8 to 15 in) leader, 1.5 in micro hoochie on #2 to #4 tandem hooks with 1 corn or 2 maggots per hook and shrimp scent", "".join(b))))

    # ---- Step 1 ----
    pfx, H = "kok1", 220
    b = [pk.blackboard(pfx, H, frame=True, seed=602), pk.step_header(1, "Tie 4-ball 35 lb bead-chain swivel")]
    b.append(f'<line x1="20" y1="114" x2="112" y2="114" stroke="{pk.CHALK}" stroke-width="1.8"/>')
    b.append(f'<g transform="translate(112 114)">'
             f'<circle cx="2" cy="0" r="2.5" fill="none" stroke="{pk.GOLD}" stroke-width="1.5"/>'
             f'<path d="M5 0 C12 -7 26 -7 34 0 C26 7 12 7 5 0 Z" fill="url(#{pfx}-lead)" stroke="{pk.CHALK}" stroke-width="1.5"/>'
             f'<circle cx="37" cy="0" r="2.5" fill="none" stroke="{pk.GOLD}" stroke-width="1.5"/></g>')
    b.append(f'<line x1="152" y1="114" x2="188" y2="114" stroke="{pk.CHALK}" stroke-width="1.6"/>')
    b.append(pk.draw_bead_chain(pfx, 188, 114, n=4, angle=0, scale=1.15))
    b.append(pk.callout(56, 114, 20, 74, "8–12 lb Mainline", None, anchor="start"))
    b.append(pk.callout(130, 106, 174, 74, "Inline weight", "or downrigger", anchor="start"))
    b.append(pk.callout(210, 122, 224, 172, "4-Ball (35 lb) Swivel", "stops line twist", anchor="middle", color=pk.GOLD))
    out.append(write_svg("kokanee-dodger-1", pk.svg_wrap(
        pfx, H, "Step 1: tie 4-ball 35 lb bead-chain swivel on 8 to 12 lb mono mainline behind inline weight or downrigger", "".join(b))))

    # ---- Step 2 ----
    pfx, H = "kok2", 220
    b = [pk.blackboard(pfx, H, frame=True, seed=603), pk.step_header(2, "Clip on a 4–6 in dodger")]
    b.append(pk.draw_bead_chain(pfx, 46, 116, n=4, angle=0, scale=1.05))
    b.append(pk.draw_dodger(pfx, 90, 116, length=120, height=34, angle=0, cid_suffix="k2"))
    b.append(pk.dim_line(pfx, 92, 78, 208, 78, "4–6 IN DODGER", ty=70, color=pk.AMBER))
    b.append(f'<path d="M234 96 Q248 116 234 136" fill="none" stroke="{pk.AMBER}" stroke-width="1.8" marker-start="url(#{pfx}-ar-amber)" marker-end="url(#{pfx}-ar-amber)"/>')
    b.append(pk.txt(254, 112, "SWINGS", size=12, color=pk.AMBER, weight=700))
    b.append(pk.txt(254, 128, "SIDE TO SIDE", size=12, color=pk.CHALK_SOFT, weight=500))
    b.append(pk.txt(18, 194, "4 in clear water · 6 in cloudy · 4-ball 35 lb swivel", size=12, color=pk.CHALK_SOFT, weight=400))
    out.append(write_svg("kokanee-dodger-2", pk.svg_wrap(
        pfx, H, "Step 2: clip a 4 to 6 in kokanee dodger onto the 4-ball 35 lb bead-chain swivel", "".join(b))))

    # ---- Step 3 ----
    pfx, H = "kok3", 220
    b = [pk.blackboard(pfx, H, frame=True, seed=604), pk.step_header(3, "Add short leader & 1.5 in hoochie")]
    b.append(pk.draw_dodger(pfx, 22, 114, length=88, height=28, angle=0, cid_suffix="k3"))
    b.append(f'<line x1="112" y1="114" x2="206" y2="114" stroke="{pk.AMBER}" stroke-width="1.8"/>')
    b.append(pk.draw_hoochie(pfx, 206, 114, scale=0.98, show_beads=True, show_hooks=True))
    b.append(pk.dim_line(pfx, 112, 80, 204, 80, "2–2½× (8–15 IN)", ty=70, color=pk.AMBER))
    b.append(pk.callout(252, 126, 228, 174, "1.5 in Micro Hoochie", "#2–#4 tandem hooks", anchor="middle"))
    out.append(write_svg("kokanee-dodger-3", pk.svg_wrap(
        pfx, H, "Step 3: tie short 2 to 2.5x dodger (8 to 15 in) leader to 1.5 in micro hoochie on #2 to #4 tandem hooks", "".join(b))))

    # ---- Step 4 ----
    pfx, H = "kok4", 220
    b = [pk.blackboard(pfx, H, frame=True, seed=605), pk.step_header(4, "Bait lightly + shrimp scent")]
    b.append(pk.draw_hoochie(pfx, 68, 108, scale=1.42, show_beads=True, show_hooks=True, bait="corn"))
    b.append(f'<g fill="{pk.CORAL}" opacity="0.8"><circle cx="220" cy="90" r="3"/><circle cx="232" cy="84" r="2.2"/><circle cx="240" cy="94" r="2"/></g>')
    b.append(pk.callout(106, 120, 62, 174, "1.5 in Micro", "#2–#4 hooks", anchor="middle"))
    b.append(pk.callout(176, 120, 236, 174, "1 corn or 2 maggots", "per hook", anchor="middle", color=pk.GOLD))
    b.append(pk.callout(232, 86, 248, 74, "Shrimp scent", "gel or cured", anchor="start", color=pk.CORAL))
    out.append(write_svg("kokanee-dodger-4", pk.svg_wrap(
        pfx, H, "Step 4: bait each #2 to #4 hook on the 1.5 in micro hoochie with 1 corn or 2 maggots per hook and add shrimp scent", "".join(b))))

    # ---- Step 5 ----
    pfx, H = "kok5", 220
    b = [pk.blackboard(pfx, H, frame=True, seed=606), pk.step_header(5, "Troll 0.8–1.4 mph in S-turns")]
    b.append(pk.water_zone(pfx, 62, H - 10, label_surface=False))
    b.append(f'<path d="M28 148 C82 94 128 176 186 122 C236 74 276 154 328 106" fill="none" stroke="{pk.CYAN}" stroke-width="2.2" stroke-dasharray="6 4" marker-end="url(#{pfx}-ar-cyan)"/>')
    b.append(pk.txt(24, 84, "0.8–1.4 MPH", size=12, color=pk.AMBER, weight=700))
    b.append(pk.txt(180, 176, "4–6 in dodger · 1.5 in micro hoochie", size=12, color=pk.CHALK, anchor="middle", weight=600))
    b.append(pk.txt(180, 194, "S-turns change speed & trigger strikes", size=12, color=pk.CHALK_SOFT, anchor="middle", weight=400))
    out.append(write_svg("kokanee-dodger-5", pk.svg_wrap(
        pfx, H, "Step 5: troll 4 to 6 in dodger and 1.5 in micro hoochie slowly at 0.8 to 1.4 mph in S-turns", "".join(b))))
    return out


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    results = []
    for fn in (
        build_flasher_hoochie,
        build_cut_plug_herring,
        build_mooching_rig,
        build_downrigger_trolling,
        build_diver_rig,
        build_kokanee_dodger,
    ):
        results.extend(fn())
    total_kb = sum(sz for _, sz in results) / 1024.0
    print(f"draw_salmon_rigs: wrote {len(results)} SVGs ({total_kb:.1f} KB total)")
    for path, sz in results:
        print(f"  {os.path.basename(path):34s} {sz/1024:5.1f} KB")


if __name__ == "__main__":
    main()
