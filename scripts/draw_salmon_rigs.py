#!/usr/bin/env python3
"""Generate colored-pencil-on-blackboard SVGs for Batch 1 (6 core salmon rigs).

Rigs covered (30 SVGs total):
  1. flasher-hoochie-leader (hero + 3 steps)
  2. cut-plug-herring       (hero + 6 steps)
  3. mooching-rig           (hero + 3 steps)
  4. downrigger-trolling    (hero + 4 steps)
  5. diver-rig              (hero + 3 steps)
  6. kokanee-dodger         (hero + 5 steps)

Usage: python scripts/draw_salmon_rigs.py
"""
import math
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
    pfx, H = "fhl", 510
    b = [pk.blackboard(pfx, H, frame=True, seed=101)]
    b.append(pk.header("Flasher + Hoochie Setup", "Puget Sound · Leader Chart (WDFW)", y=28))

    # Mainline -> Gold Swivel -> Holographic Flasher -> Leader (with break) -> Coral Hoochie
    y0 = 114
    b.append(f'<line x1="14" y1="{y0}" x2="26" y2="{y0}" stroke="{pk.CHALK}" stroke-width="1.8" stroke-linecap="round"/>')
    b.append(pk.draw_swivel(pfx, 25, y0, scale=0.95))
    b.append(pk.draw_flasher(pfx, 46, y0, length=104, height=34, angle=0, cid_suffix="hfl"))
    # Curved amber rotation arrows around flasher (like 07_ref.png)
    b.append(f'<path d="M90 88 A28 24 0 0 1 116 94" fill="none" stroke="{pk.AMBER}" stroke-width="1.8" stroke-linecap="round" marker-end="url(#{pfx}-ar-amber)"/>')
    b.append(f'<path d="M114 140 A28 24 0 0 1 88 134" fill="none" stroke="{pk.AMBER}" stroke-width="1.8" stroke-linecap="round" marker-end="url(#{pfx}-ar-amber)"/>')
    # Leader + break ticks
    b.append(f'<line x1="154" y1="{y0}" x2="226" y2="{y0}" stroke="{pk.CHALK_SOFT}" stroke-width="1.5"/>')
    b.append(pk.line_break_marks(190, y0))
    # Coral-pink hoochie with gold beads + tandem hooks
    b.append(pk.draw_hoochie(pfx, 226, y0, scale=1.22, show_beads=True, show_hooks=True))

    # Callouts (all >= 12px, clean spacing)
    b.append(pk.callout(102, 84, 152, 74, "Rolls ~1 turn/sec", None, anchor="start", color=pk.AMBER))
    b.append(pk.callout(34, 120, 18, 166, "Swivel", "to release / diver", anchor="start"))
    b.append(pk.callout(98, 134, 134, 198, "Flasher", "8 or 11 in", anchor="middle"))
    b.append(pk.callout(190, 118, 196, 166, "Leader", "40–60 lb", anchor="middle"))
    b.append(pk.callout(268, 126, 338, 170, "Hoochie", ["tandem hooks", "at skirt tips"], anchor="end", elbow=(298, 152)))

    # Divider line above WDFW leader-length chart
    b.append(f'<line x1="18" y1="226" x2="{pk.W-18}" y2="226" stroke="{pk.CHALK}" stroke-width="0.8" opacity="0.25"/>')
    b.append(pk.txt(20, 246, "LEADER LENGTH BEHIND FLASHER (IN)", size=12, color=pk.GOLD, weight=700, spacing=0.04))
    b.append(pk.txt(20, 262, "WDFW guide for hoochies", size=12, color=pk.CHALK_SOFT, weight=400, spacing=0.01))

    # Grid 0..60 in -> x from 106 to 342 (236px -> 3.933 px/in)
    gx0, gw = 106.0, 236.0
    def gx(inches):
        return gx0 + (inches / 60.0) * gw

    for tick in (0, 12, 24, 36, 48, 60):
        tx = gx(tick)
        b.append(f'<line x1="{pk.f(tx)}" y1="274" x2="{pk.f(tx)}" y2="442" stroke="{pk.CHALK_MUTED}" stroke-width="0.8" stroke-dasharray="3 3" opacity="0.35"/>')
        b.append(pk.txt(tx, 458, str(tick), size=12, color=pk.CHALK_SOFT, anchor="middle", weight=500, spacing=0))

    rows = [
        ("Chinook",    (26, 36, "26–36"), (36, 50, "36–50")),
        ("Blackmouth", (20, 24, "20–24"), (20, 34, "20–34")),
        ("Coho",       (22, 30, "22–30"), (26, 40, "26–40")),
        ("Pink",       (18, 24, "18–24"), (27, 27, "27")),
    ]
    for idx, (sp, r8, r11) in enumerate(rows):
        ry = 282 + idx * 40
        b.append(pk.txt(98, ry + 18, sp, size=12, color=pk.CHALK, anchor="end", weight=600, spacing=0.02))
        # 8 in bar (holographic silver)
        x1, x2 = gx(r8[0]), gx(r8[1])
        b.append(f'<rect x="{pk.f(x1)}" y="{ry}" width="{pk.f(max(6, x2-x1))}" height="12" rx="3" fill="url(#{pfx}-silver)" fill-opacity="0.82" stroke="{pk.CHALK}" stroke-width="0.8"/>')
        b.append(pk.txt(x2 + 5, ry + 10, r8[2], size=12, color=pk.CHALK_SOFT, anchor="start", weight=500, spacing=0))
        # 11 in bar (gold/amber)
        y2 = ry + 16
        x1b, x2b = gx(r11[0]), gx(r11[1])
        bw = max(6.0, x2b - x1b)
        b.append(f'<rect x="{pk.f(x1b)}" y="{y2}" width="{pk.f(bw)}" height="12" rx="3" fill="url(#{pfx}-gold)" stroke="{pk.GOLD_HI}" stroke-width="0.8"/>')
        b.append(pk.txt(x1b + bw + 5, y2 + 10, r11[2], size=12, color=pk.GOLD, anchor="start", weight=600, spacing=0))

    # Legend
    b.append(f'<rect x="74" y="474" width="18" height="10" rx="2.5" fill="url(#{pfx}-silver)" stroke="{pk.CHALK}" stroke-width="0.8"/>')
    b.append(pk.txt(98, 483, "8 in flasher", size=12, color=pk.CHALK_SOFT, weight=500, spacing=0.01))
    b.append(f'<rect x="202" y="474" width="18" height="10" rx="2.5" fill="url(#{pfx}-gold)" stroke="{pk.GOLD_HI}" stroke-width="0.8"/>')
    b.append(pk.txt(226, 483, "11 in flasher", size=12, color=pk.GOLD, weight=600, spacing=0.01))

    out.append(write_svg("flasher-hoochie-leader", pk.svg_wrap(
        pfx, H, "Flasher and hoochie leader setup, with WDFW leader-length chart", "".join(b))))

    # ---- Step 1: Thread hoochie & snell tandem hooks ----
    pfx, H = "fhl1", 210
    b = [pk.blackboard(pfx, H, frame=True, seed=102), pk.step_header(1, "Thread hoochie & snell hooks")]
    b.append(f'<line x1="22" y1="110" x2="112" y2="110" stroke="{pk.CHALK}" stroke-width="1.8" stroke-linecap="round"/>')
    b.append(f'<path d="M58 96 L96 96" fill="none" stroke="{pk.AMBER}" stroke-width="1.8" marker-end="url(#{pfx}-ar-amber)"/>')
    b.append(pk.txt(22, 86, "THREAD LEADER", size=12, color=pk.AMBER, weight=700))
    b.append(pk.draw_hoochie(pfx, 112, 110, scale=1.55, show_beads=True, show_hooks=True))
    b.append(pk.callout(156, 130, 120, 174, "Hoochie skirt", None, anchor="middle"))
    b.append(pk.callout(236, 122, 266, 174, "Tandem hooks", "points at skirt tips", anchor="middle"))
    out.append(write_svg("flasher-hoochie-leader-1", pk.svg_wrap(
        pfx, H, "Step 1: thread leader through hoochie and snell tandem hooks", "".join(b))))

    # ---- Step 2: Cut leader to chart length & tie to flasher ----
    pfx, H = "fhl2", 210
    b = [pk.blackboard(pfx, H, frame=True, seed=103), pk.step_header(2, "Cut leader & tie to flasher")]
    b.append(f'<line x1="16" y1="112" x2="28" y2="112" stroke="{pk.CHALK}" stroke-width="1.8"/>')
    b.append(pk.draw_swivel(pfx, 27, 112, scale=0.95))
    b.append(pk.draw_flasher(pfx, 48, 112, length=104, height=34, cid_suffix="s2"))
    b.append(f'<line x1="156" y1="112" x2="246" y2="112" stroke="{pk.AMBER}" stroke-width="1.8"/>')
    b.append(pk.line_break_marks(201, 112))
    b.append(pk.draw_hoochie(pfx, 246, 112, scale=1.0, show_beads=True, show_hooks=True))
    b.append(pk.dim_line(pfx, 156, 80, 244, 80, "CHART LENGTH", ty=72, color=pk.AMBER))
    b.append(pk.callout(35, 118, 20, 166, "Front swivel", None, anchor="start", color=pk.GOLD))
    b.append(pk.callout(152, 116, 168, 166, "Rear ring", "tie leader here", anchor="middle"))
    out.append(write_svg("flasher-hoochie-leader-2", pk.svg_wrap(
        pfx, H, "Step 2: cut leader to chart length, tie to rear ring, swivel on front", "".join(b))))

    # ---- Step 3: Check roll beside boat ----
    pfx, H = "fhl3", 210
    b = [pk.blackboard(pfx, H, frame=True, seed=104), pk.step_header(3, "Check roll beside the boat")]
    b.append(pk.water_zone(pfx, 82, H - 10, label_surface=True))
    b.append(pk.draw_boat(pfx, 72, 82, scale=0.72, facing=-1))
    b.append(f'<path d="M108 70 Q138 112 162 128" fill="none" stroke="{pk.CHALK}" stroke-width="1.6"/>')
    b.append(pk.draw_flasher(pfx, 162, 130, length=80, height=26, angle=6, cid_suffix="s3"))
    b.append(f'<path d="M196 108 A22 18 0 0 1 218 114" fill="none" stroke="{pk.AMBER}" stroke-width="1.8" marker-end="url(#{pfx}-ar-amber)"/>')
    b.append(f'<path d="M216 154 A22 18 0 0 1 194 148" fill="none" stroke="{pk.AMBER}" stroke-width="1.8" marker-end="url(#{pfx}-ar-amber)"/>')
    b.append(f'<line x1="245" y1="138" x2="274" y2="141" stroke="{pk.CHALK_SOFT}" stroke-width="1.4"/>')
    b.append(pk.draw_hoochie(pfx, 274, 141, angle=6, scale=0.75, show_beads=True, show_hooks=True))
    b.append(pk.txt(230, 102, "~1 ROLL / SEC", size=12, color=pk.AMBER, anchor="start", weight=700))
    b.append(pk.txt(18, 184, "Watch beside boat at trolling speed", size=12, color=pk.CHALK_SOFT, weight=400))
    out.append(write_svg("flasher-hoochie-leader-3", pk.svg_wrap(
        pfx, H, "Step 3: check flasher beside the boat, rolling about once per second", "".join(b))))
    return out


# ============================================================================
# 2. CUT-PLUG HERRING
# ============================================================================
def build_cut_plug_herring():
    out = []
    # ---- Hero ----
    pfx, H = "cph", 420
    b = [pk.blackboard(pfx, H, frame=True, seed=201)]
    b.append(pk.header("Cut-Plug Herring", "Angled Cut · Tandem Barbless Hooks", y=28))

    # Herring centered at y=166
    hx, hy = 52, 166
    b.append(pk.draw_herring(pfx, hx, hy, length=210, height=58, cut=True))
    # Leader entering cut face -> dashed internal path -> front hook near backbone -> trailing hook
    b.append(f'<path d="M16 118 Q48 134 90 166" fill="none" stroke="{pk.CHALK}" stroke-width="1.6" stroke-linecap="round"/>')
    b.append(f'<path d="M90 166 L124 148" fill="none" stroke="{pk.GOLD}" stroke-width="1.6" stroke-dasharray="3 3"/>')
    b.append(pk.draw_hook(pfx, 122, 148, angle=-10, scale=0.95, snell=True))
    b.append(f'<path d="M138 144 Q166 134 196 158" fill="none" stroke="{pk.CHALK_SOFT}" stroke-width="1.5"/>')
    b.append(pk.draw_hook(pfx, 194, 158, angle=10, scale=0.92, snell=True))
    # Tight spiral roll ellipse at tail
    b.append(f'<ellipse cx="268" cy="166" rx="12" ry="34" fill="none" stroke="{pk.AMBER}" stroke-width="1.6" stroke-dasharray="4 4"/>')
    b.append(f'<path d="M278 192 L282 184" fill="none" stroke="{pk.AMBER}" stroke-width="1.8" marker-end="url(#{pfx}-ar-amber)"/>')

    # Callouts (all >=12px, clean spacing)
    b.append(pk.callout(32, 124, 18, 76, "Leader", "into cut face", anchor="start"))
    b.append(pk.callout(134, 144, 148, 76, "Front hook", ["in cut face, out", "near backbone"], anchor="start"))
    b.append(pk.callout(206, 164, 232, 232, "Trailing hook", "farther back", anchor="start"))
    b.append(pk.callout(94, 182, 18, 232, "Angled cut", "slants two ways", anchor="start", color=pk.AMBER))
    b.append(pk.callout(136, 186, 120, 272, "Cleaned cavity", "belly skin whole", anchor="start"))
    b.append(pk.txt(342, 274, "TIGHT ROLL", size=12, color=pk.AMBER, anchor="end", weight=700))

    # Top-view panel
    b.append(f'<rect x="16" y="302" width="328" height="98" rx="6" fill="{pk.BG_LO}" fill-opacity="0.55" stroke="{pk.CHALK}" stroke-width="0.9" stroke-dasharray="4 3" opacity="0.75"/>')
    b.append(pk.txt(26, 322, "TOP VIEW: SIDE-TO-SIDE CUT ANGLE", size=12, color=pk.GOLD, weight=700, spacing=0.04))
    # Top-view herring outline
    b.append(f'<path d="M168 362 C202 346 266 350 304 358 L330 348 L322 362 L330 376 L304 366 C266 374 202 378 168 362 Z" '
             f'fill="url(#{pfx}-fish)" stroke="{pk.CHALK}" stroke-width="1.5" stroke-linejoin="round"/>')
    b.append(f'<circle cx="180" cy="355" r="2" fill="{pk.CHALK}"/><circle cx="180" cy="369" r="2" fill="{pk.CHALK}"/>')
    b.append(f'<line x1="176" y1="340" x2="202" y2="384" stroke="{pk.AMBER}" stroke-width="2" stroke-linecap="round"/>')
    b.append(pk.txt(154, 356, "45° COHO", size=12, color=pk.AMBER, anchor="end", weight=700))
    b.append(pk.txt(154, 374, "60° CHINOOK", size=12, color=pk.CHALK, anchor="end", weight=600))

    out.append(write_svg("cut-plug-herring", pk.svg_wrap(
        pfx, H, "Cut-plug herring: angled cut, cleaned cavity, front and trailing hooks, and top view of cut angle", "".join(b))))

    # ---- Step 1: Side-profile diagonal cut behind gills ----
    pfx, H = "cph1", 210
    b = [pk.blackboard(pfx, H, frame=True, seed=202), pk.step_header(1, "Cut head behind gills")]
    b.append(pk.draw_herring(pfx, 72, 118, length=216, height=58, cut=False, whole_head=True))
    b.append(f'<line x1="112" y1="74" x2="142" y2="162" stroke="{pk.AMBER}" stroke-width="2.2" stroke-dasharray="5 3"/>')
    b.append(pk.callout(126, 94, 168, 72, "Slant back", "toward belly", anchor="start", color=pk.AMBER))
    b.append(pk.txt(18, 186, "Hold flat · cut just behind gill plate", size=12, color=pk.CHALK_SOFT, weight=400))
    out.append(write_svg("cut-plug-herring-1", pk.svg_wrap(
        pfx, H, "Step 1: cut off herring head behind gill plate slanting back toward belly", "".join(b))))

    # ---- Step 2: Side-to-side angle (top view) ----
    pfx, H = "cph2", 210
    b = [pk.blackboard(pfx, H, frame=True, seed=203), pk.step_header(2, "Angle cut side to side")]
    b.append(f'<path d="M120 116 C162 96 238 100 284 111 L318 98 L308 116 L318 134 L284 121 C238 132 162 136 120 116 Z" '
             f'fill="url(#{pfx}-fish)" stroke="{pk.CHALK}" stroke-width="1.6" stroke-linejoin="round"/>')
    b.append(f'<circle cx="136" cy="108" r="2.2" fill="{pk.CHALK}"/><circle cx="136" cy="124" r="2.2" fill="{pk.CHALK}"/>')
    b.append(f'<line x1="138" y1="80" x2="174" y2="152" stroke="{pk.AMBER}" stroke-width="2.2"/>')
    b.append(f'<line x1="148" y1="82" x2="166" y2="150" stroke="{pk.CYAN}" stroke-width="1.8" stroke-dasharray="4 3"/>')
    b.append(pk.txt(20, 96, "45° COHO", size=12, color=pk.AMBER, weight=700))
    b.append(pk.txt(20, 112, "faster spin", size=12, color=pk.CHALK_SOFT, weight=400))
    b.append(pk.txt(20, 146, "60° CHINOOK", size=12, color=pk.CYAN, weight=700))
    b.append(pk.txt(20, 162, "slower roll", size=12, color=pk.CHALK_SOFT, weight=400))
    out.append(write_svg("cut-plug-herring-2", pk.svg_wrap(
        pfx, H, "Step 2: angle cut 45 degrees for coho or 60 degrees for Chinook", "".join(b))))

    # ---- Step 3: Clean cavity, keep belly skin whole ----
    pfx, H = "cph3", 210
    b = [pk.blackboard(pfx, H, frame=True, seed=204), pk.step_header(3, "Clean cavity, save belly skin")]
    b.append(pk.draw_herring(pfx, 78, 114, length=210, height=58, cut=True))
    b.append(f'<path d="M116 120 Q80 128 50 116" fill="none" stroke="{pk.AMBER}" stroke-width="2" marker-end="url(#{pfx}-ar-amber)"/>')
    b.append(pk.txt(22, 102, "PULL GUTS", size=12, color=pk.AMBER, weight=700))
    b.append(pk.callout(156, 138, 180, 178, "Belly skin whole", "do not tear", anchor="start"))
    out.append(write_svg("cut-plug-herring-3", pk.svg_wrap(
        pfx, H, "Step 3: pull out guts without tearing thin belly skin", "".join(b))))

    # ---- Step 4: Front hook in cut face, out near backbone ----
    pfx, H = "cph4", 210
    b = [pk.blackboard(pfx, H, frame=True, seed=205), pk.step_header(4, "Set front hook near backbone")]
    b.append(pk.draw_herring(pfx, 64, 120, length=216, height=60, cut=True))
    b.append(f'<path d="M22 98 Q66 106 102 120" fill="none" stroke="{pk.CHALK}" stroke-width="1.6"/>')
    b.append(f'<path d="M102 120 L138 102" fill="none" stroke="{pk.GOLD}" stroke-width="1.8" stroke-dasharray="3 3"/>')
    b.append(pk.draw_hook(pfx, 136, 102, angle=-10, scale=1.05, snell=True))
    b.append(pk.callout(148, 98, 170, 72, "Front hook", "controls the roll", anchor="start", color=pk.GOLD))
    b.append(pk.txt(18, 186, "In through cut face, out near backbone", size=12, color=pk.CHALK_SOFT, weight=400))
    out.append(write_svg("cut-plug-herring-4", pk.svg_wrap(
        pfx, H, "Step 4: push front hook in through cut face and out near backbone", "".join(b))))

    # ---- Step 5: Trailing hook farther back ----
    pfx, H = "cph5", 210
    b = [pk.blackboard(pfx, H, frame=True, seed=206), pk.step_header(5, "Bury trailing hook farther back")]
    b.append(pk.draw_herring(pfx, 64, 120, length=216, height=60, cut=True))
    b.append(f'<path d="M22 98 Q66 106 102 120" fill="none" stroke="{pk.CHALK_SOFT}" stroke-width="1.4"/>')
    b.append(pk.draw_hook(pfx, 136, 102, angle=-10, scale=0.95, snell=True))
    b.append(f'<path d="M150 98 Q178 90 208 112" fill="none" stroke="{pk.CHALK}" stroke-width="1.5"/>')
    b.append(pk.draw_hook(pfx, 206, 112, angle=10, scale=1.05, snell=True))
    b.append(pk.callout(218, 116, 188, 174, "Trailing hook", "usually hooks the fish", anchor="middle", color=pk.GOLD))
    out.append(write_svg("cut-plug-herring-5", pk.svg_wrap(
        pfx, H, "Step 5: bury trailing hook in the side farther back toward the tail", "".join(b))))

    # ---- Step 6: Test roll beside boat ----
    pfx, H = "cph6", 210
    b = [pk.blackboard(pfx, H, frame=True, seed=207), pk.step_header(6, "Test roll beside the boat")]
    b.append(pk.water_zone(pfx, 82, H - 10, label_surface=True))
    b.append(f'<path d="M26 118 L96 132" fill="none" stroke="{pk.CHALK}" stroke-width="1.5"/>')
    b.append(pk.draw_herring(pfx, 92, 134, length=154, height=42, cut=True, angle=4))
    b.append(f'<ellipse cx="250" cy="144" rx="10" ry="26" fill="none" stroke="{pk.AMBER}" stroke-width="1.8" stroke-dasharray="4 3"/>')
    b.append(f'<path d="M259 164 L263 156" fill="none" stroke="{pk.AMBER}" stroke-width="1.8" marker-end="url(#{pfx}-ar-amber)"/>')
    b.append(pk.txt(272, 136, "TIGHT", size=12, color=pk.AMBER, weight=700))
    b.append(pk.txt(272, 152, "SPIRAL", size=12, color=pk.AMBER, weight=700))
    b.append(pk.txt(18, 188, "If it tumbles, re-hook or cut a new one", size=12, color=pk.CHALK_SOFT, weight=400))
    out.append(write_svg("cut-plug-herring-6", pk.svg_wrap(
        pfx, H, "Step 6: pull herring beside boat to verify a tight even spiral roll", "".join(b))))
    return out


# ============================================================================
# 3. MOOCHING RIG
# ============================================================================
def build_mooching_rig():
    out = []
    # ---- Hero ----
    pfx, H = "moo", 516
    b = [pk.blackboard(pfx, H, frame=True, seed=301)]
    b.append(pk.header("Mooching Rig", "Banana Sinker · Cut-Plug Herring", y=28))
    b.append(pk.water_zone(pfx, 138, H - 10, label_surface=False))
    b.append(pk.txt(20, 154, "SURFACE", size=12, color=pk.CYAN, anchor="start", weight=600, spacing=0.06))
    b.append(pk.seabed(464, H - 10, seed=31))

    # Boat drifting at top-left
    b.append(pk.draw_boat(pfx, 62, 138, scale=0.78, facing=-1))
    # Rod extending up-right from boat
    b.append(f'<path d="M88 120 Q112 100 134 82" fill="none" stroke="{pk.CHALK}" stroke-width="2.6" stroke-linecap="round"/>')
    b.append(f'<circle cx="94" cy="120" r="4" fill="url(#{pfx}-gold)" stroke="{pk.CHALK}" stroke-width="1"/>')

    # Mainline down at 45 degrees -> banana sinker -> bead chain -> leader -> cut-plug herring
    b.append(f'<line x1="134" y1="82" x2="176" y2="124" stroke="{pk.CHALK}" stroke-width="1.6"/>')
    b.append(pk.draw_banana_sinker(pfx, 176, 124, angle=45))
    b.append(pk.draw_bead_chain(pfx, 213, 161, n=5, angle=45, scale=0.95))
    b.append(f'<line x1="238" y1="186" x2="262" y2="210" stroke="{pk.CHALK_SOFT}" stroke-width="1.5"/>')
    b.append(pk.line_break_marks(250, 198, angle=45))
    # Cut-plug herring at 45 deg
    b.append(pk.draw_herring(pfx, 254, 204, length=88, height=26, cut=True, angle=45))
    # Tandem hooks visible on herring
    b.append(pk.draw_hook(pfx, 274, 224, angle=38, scale=0.62, snell=True))
    b.append(pk.draw_hook(pfx, 292, 242, angle=52, scale=0.60, snell=True))
    # Spiral roll arc around herring
    b.append(f'<ellipse cx="290" cy="240" rx="34" ry="14" transform="rotate(45 290 240)" fill="none" stroke="{pk.AMBER}" stroke-width="1.5" stroke-dasharray="4 4"/>')

    # 45° angle guide
    b.append(f'<line x1="164" y1="112" x2="164" y2="186" stroke="{pk.CHALK_MUTED}" stroke-width="1" stroke-dasharray="3 3"/>')
    b.append(f'<path d="M164 162 A48 48 0 0 0 198 148" fill="none" stroke="{pk.AMBER}" stroke-width="1.6"/>')
    b.append(pk.txt(156, 170, "≈45°", size=12, color=pk.AMBER, anchor="end", weight=700))
    b.append(pk.txt(156, 185, "line angle", size=12, color=pk.CHALK_SOFT, anchor="end", weight=400))

    # Callouts (all >= 12px, matched to mooching-rig.json parts)
    b.append(pk.callout(134, 82, 162, 74, "Rod + mainline", "8½–10½ ft · 15–20 lb", anchor="start"))
    b.append(pk.callout(194, 142, 224, 126, "Banana sinker", "2–6 oz (3–4 oz typ)", anchor="start"))
    b.append(pk.callout(226, 174, 246, 170, "Bead chain", "stops twist", anchor="start", color=pk.GOLD))
    b.append(pk.callout(248, 196, 160, 238, "Leader 4–8 ft", "20–30 lb mono", anchor="end"))
    b.append(pk.callout(274, 228, 178, 290, "Tandem hooks", "2/0–4/0 barbless", anchor="end", color=pk.GOLD))
    b.append(pk.callout(292, 246, 206, 344, "Cut-plug herring", "rolls in tight spiral", anchor="end"))
    b.append(pk.txt(342, 448, "Chinook often near bottom", size=12, color=pk.CHALK_SOFT, anchor="end", weight=400))

    out.append(write_svg("mooching-rig", pk.svg_wrap(
        pfx, H, "Mooching rig: rod, banana sinker, bead chain swivel, leader and tandem-hook cut-plug herring", "".join(b))))

    # ---- Step 1: Snell two hooks ~3 in apart ----
    pfx, H = "moo1", 210
    b = [pk.blackboard(pfx, H, frame=True, seed=302), pk.step_header(1, "Snell tandem hooks ~3 in apart")]
    b.append(f'<line x1="20" y1="112" x2="262" y2="112" stroke="{pk.CHALK}" stroke-width="1.6"/>')
    b.append(pk.line_break_marks(64, 112))
    b.append(pk.draw_hook(pfx, 128, 112, angle=0, scale=1.2, snell=True))
    b.append(pk.draw_hook(pfx, 236, 112, angle=0, scale=1.05, snell=True))
    b.append(pk.dim_line(pfx, 134, 80, 242, 80, "≈3 IN APART", ty=72, color=pk.AMBER))
    b.append(pk.callout(146, 126, 126, 166, "Front 4/0", "bigger hook", anchor="middle", color=pk.GOLD))
    b.append(pk.callout(252, 124, 266, 166, "Rear 3/0", "for herring", anchor="middle", color=pk.GOLD))
    out.append(write_svg("mooching-rig-1", pk.svg_wrap(
        pfx, H, "Step 1: snell two barbless octopus hooks about 3 in apart on 4 to 8 ft leader", "".join(b))))

    # ---- Step 2: Connect banana sinker & bead chain ----
    pfx, H = "moo2", 210
    b = [pk.blackboard(pfx, H, frame=True, seed=303), pk.step_header(2, "Tie banana sinker & bead chain")]
    b.append(f'<line x1="20" y1="112" x2="104" y2="112" stroke="{pk.CHALK}" stroke-width="1.8"/>')
    b.append(pk.draw_banana_sinker(pfx, 104, 112, angle=0))
    b.append(pk.draw_bead_chain(pfx, 158, 112, n=6, angle=0, scale=1.1))
    b.append(f'<line x1="204" y1="112" x2="338" y2="112" stroke="{pk.AMBER}" stroke-width="1.8"/>')
    b.append(pk.callout(56, 112, 20, 74, "Mainline", "to front eye", anchor="start"))
    b.append(pk.callout(130, 102, 130, 166, "Banana sinker", "3–4 oz typical", anchor="middle"))
    b.append(pk.callout(182, 118, 256, 166, "Bead chain", "clip/tie leader", anchor="middle", color=pk.GOLD))
    out.append(write_svg("mooching-rig-2", pk.svg_wrap(
        pfx, H, "Step 2: tie mainline to front eye of banana sinker and leader to bead chain on back eye", "".join(b))))

    # ---- Step 3: Drop to depth & hold 45 deg ----
    pfx, H = "moo3", 210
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
    b.append(pk.txt(206, 134, "SLOW REEL UP", size=12, color=pk.CYAN, weight=700))
    b.append(pk.txt(18, 192, "Straight-down line tangles", size=12, color=pk.CHALK_SOFT, weight=400))
    out.append(write_svg("mooching-rig-3", pk.svg_wrap(
        pfx, H, "Step 3: drop bait to depth, reel up slowly, keep line near 45 degrees", "".join(b))))
    return out


# ============================================================================
# 4. DOWNRIGGER TROLLING
# ============================================================================
def build_downrigger_trolling():
    out = []
    # ---- Hero (inspired by 02_ref.png + 07_ref.png!) ----
    pfx, H = "drg", 590
    b = [pk.blackboard(pfx, H, frame=True, seed=401)]
    b.append(pk.header("Downrigger Trolling Rig", "Cannonball · Release Clip · Flasher Spread", y=28))
    b.append(pk.water_zone(pfx, 138, 412, label_surface=False))
    b.append(pk.txt(20, 154, "SURFACE", size=12, color=pk.CYAN, anchor="start", weight=600, spacing=0.06))
    b.append(pk.target_band(pfx, 274, 374))

    # Boat trolling right-to-left (facing=-1 so bow is left, stern with downrigger is right)
    b.append(pk.draw_boat(pfx, 74, 138, scale=0.88, facing=-1, downrigger=True))
    # Troll speed arrow
    b.append(f'<path d="M22 76 L74 76" fill="none" stroke="{pk.CYAN}" stroke-width="1.8" marker-start="url(#{pfx}-ar-cyan)"/>')
    b.append(pk.txt(20, 68, "CHINOOK ≈2–2.5 MPH", size=12, color=pk.CYAN, weight=700))

    # Downrigger wire from boom tip (130, 113) down-right at ~32 deg blowback to cannonball (278, 338)
    b.append(f'<line x1="130" y1="113" x2="276" y2="332" stroke="{pk.CHALK_SOFT}" stroke-width="1.5"/>')
    # Blowback vertical reference & amber arc
    b.append(f'<line x1="130" y1="113" x2="130" y2="232" stroke="{pk.CHALK_MUTED}" stroke-width="1" stroke-dasharray="3 3"/>')
    b.append(f'<path d="M130 188 A75 75 0 0 0 170 176" fill="none" stroke="{pk.AMBER}" stroke-width="1.8"/>')
    b.append(pk.txt(122, 190, "BLOWBACK", size=12, color=pk.AMBER, anchor="end", weight=700))
    b.append(pk.txt(122, 205, "25–40°", size=12, color=pk.CHALK, anchor="end", weight=600))
    b.append(pk.txt(122, 220, "(30–35° best)", size=12, color=pk.CHALK_SOFT, anchor="end", weight=400))

    # Rod + mainline bowing from boat to release clip
    b.append(f'<path d="M98 118 Q138 90 180 74" fill="none" stroke="{pk.CHALK}" stroke-width="2.6" stroke-linecap="round"/>')
    b.append(f'<path d="M180 74 Q226 156 266 300" fill="none" stroke="{pk.CHALK}" stroke-width="1.5"/>')
    b.append(f'<path d="M278 302 Q314 310 344 316" fill="none" stroke="{pk.CHALK}" stroke-width="1.5"/>')

    # Release clip + cannonball
    b.append(pk.draw_release_clip(pfx, 263, 298, angle=10))
    b.append(pk.draw_cannonball(pfx, 278, 346, r=13))

    # Subtle salmon silhouettes in target zone (like 02_ref.png)
    b.append(pk.draw_salmon_silhouette(pfx, 68, 322, scale=0.85, facing=1))
    b.append(pk.draw_salmon_silhouette(pfx, 114, 348, scale=0.72, facing=1))

    # Zoom ring around release clip + cannonball
    b.append(f'<circle cx="276" cy="326" r="36" fill="none" stroke="{pk.GOLD}" stroke-width="1" stroke-dasharray="4 3" opacity="0.75"/>')
    b.append(f'<line x1="256" y1="358" x2="218" y2="420" stroke="{pk.GOLD}" stroke-width="1" stroke-dasharray="4 3" opacity="0.75"/>')

    # Callouts (all >= 12px)
    b.append(pk.callout(126, 112, 188, 70, "Downrigger", "wire + counter", anchor="start"))
    b.append(pk.callout(180, 74, 218, 112, "Rod + mainline", "8–10 ft · 20–30 lb", anchor="start"))
    b.append(pk.callout(262, 300, 198, 264, "Release clip", "pops on bite", anchor="end", color=pk.GOLD))
    b.append(pk.callout(264, 348, 198, 318, "Cannonball", "10–15 lb", anchor="end"))
    b.append(pk.txt(20, 396, "Lure runs slightly above counter depth", size=12, color=pk.CHALK_SOFT, weight=400))

    # Close-up setback panel at bottom
    b.append(f'<rect x="14" y="420" width="332" height="156" rx="6" fill="{pk.BG_LO}" fill-opacity="0.6" stroke="{pk.GOLD}" stroke-width="0.9" stroke-dasharray="4 3" opacity="0.8"/>')
    b.append(pk.txt(24, 440, "BEHIND THE RELEASE (NOT TO SCALE)", size=12, color=pk.GOLD, weight=700, spacing=0.04))
    py = 494
    b.append(pk.draw_release_clip(pfx, 22, py - 2, angle=0))
    b.append(f'<line x1="36" y1="{py}" x2="118" y2="{py}" stroke="{pk.CHALK}" stroke-width="1.6"/>')
    b.append(pk.line_break_marks(76, py))
    b.append(pk.draw_flasher(pfx, 118, py, length=74, height=26, cid_suffix="subfl"))
    b.append(f'<line x1="196" y1="{py}" x2="240" y2="{py}" stroke="{pk.CHALK_SOFT}" stroke-width="1.5"/>')
    b.append(pk.draw_hoochie(pfx, 240, py, scale=0.92, show_beads=True, show_hooks=True))
    b.append(pk.dim_line(pfx, 36, 464, 116, 464, "8–20 FT", ty=458, color=pk.CHALK_SOFT))
    b.append(pk.dim_line(pfx, 196, 464, 240, 464, "LEADER*", ty=458, color=pk.CHALK_SOFT))
    b.append(pk.callout(156, 508, 142, 542, "Flasher", "8 or 11 in", anchor="middle"))
    b.append(pk.callout(266, 506, 274, 542, "Hoochie / spoon", None, anchor="middle"))
    b.append(pk.txt(24, 566, "*Leader length: see flasher + hoochie chart", size=12, color=pk.CHALK_SOFT, weight=400))

    out.append(write_svg("downrigger-trolling", pk.svg_wrap(
        pfx, H, "Downrigger trolling rig: boat, downrigger wire and cannonball, release clip, flasher, leader and hoochie", "".join(b))))

    # ---- Step 1: Free-spool 8-20 ft behind clip ----
    pfx, H = "drg1", 210
    b = [pk.blackboard(pfx, H, frame=True, seed=402), pk.step_header(1, "Let lure out 8–20 ft behind clip")]
    b.append(pk.water_zone(pfx, 82, H - 10, label_surface=True))
    b.append(pk.draw_boat(pfx, 56, 82, scale=0.65, facing=-1))
    b.append(f'<path d="M84 70 L166 134" fill="none" stroke="{pk.CHALK}" stroke-width="1.6"/>')
    b.append(pk.draw_flasher(pfx, 166, 134, length=74, height=24, angle=8, cid_suffix="d1"))
    b.append(f'<line x1="242" y1="145" x2="268" y2="148" stroke="{pk.CHALK_SOFT}" stroke-width="1.4"/>')
    b.append(pk.draw_hoochie(pfx, 268, 148, angle=8, scale=0.72, show_beads=True, show_hooks=True))
    b.append(pk.dim_line(pfx, 92, 108, 162, 154, "8–20 FT", tx=118, ty=152, color=pk.AMBER))
    b.append(pk.txt(18, 188, "Keep boat moving · check flasher roll", size=12, color=pk.CHALK_SOFT, weight=400))
    out.append(write_svg("downrigger-trolling-1", pk.svg_wrap(
        pfx, H, "Step 1: free-spool lure and flasher 8 to 20 ft behind the release clip", "".join(b))))

    # ---- Step 2: Pinch line into release clip ----
    pfx, H = "drg2", 210
    b = [pk.blackboard(pfx, H, frame=True, seed=403), pk.step_header(2, "Pinch line into release clip")]
    b.append(f'<line x1="126" y1="52" x2="126" y2="156" stroke="{pk.CHALK_SOFT}" stroke-width="1.8"/>')
    b.append(pk.draw_cannonball(pfx, 126, 172, r=14))
    b.append(pk.draw_release_clip(pfx, 126, 108, angle=0))
    b.append(f'<path d="M36 96 Q90 106 138 110 L328 114" fill="none" stroke="{pk.AMBER}" stroke-width="2"/>')
    b.append(pk.callout(138, 108, 184, 78, "Release clip", "just above ball", anchor="start", color=pk.GOLD))
    b.append(pk.callout(126, 172, 184, 174, "Cannonball", "10–15 lb", anchor="start"))
    out.append(write_svg("downrigger-trolling-2", pk.svg_wrap(
        pfx, H, "Step 2: pinch fishing line into the release clip just above the cannonball", "".join(b))))

    # ---- Step 3: Lower ball & reel slack tight ----
    pfx, H = "drg3", 210
    b = [pk.blackboard(pfx, H, frame=True, seed=404), pk.step_header(3, "Lower ball & reel slack tight")]
    b.append(pk.water_zone(pfx, 82, H - 10, label_surface=True))
    b.append(pk.draw_boat(pfx, 64, 82, scale=0.68, facing=-1, downrigger=True))
    b.append(f'<line x1="108" y1="64" x2="210" y2="168" stroke="{pk.CHALK_SOFT}" stroke-width="1.5"/>')
    b.append(pk.draw_cannonball(pfx, 214, 174, r=11))
    b.append(f'<path d="M84 68 Q128 48 162 46" fill="none" stroke="{pk.CHALK}" stroke-width="2.4"/>')
    b.append(f'<path d="M162 46 Q192 98 206 156" fill="none" stroke="{pk.AMBER}" stroke-width="1.7"/>')
    b.append(f'<path d="M226 112 L226 152" fill="none" stroke="{pk.CYAN}" stroke-width="1.8" marker-end="url(#{pfx}-ar-cyan)"/>')
    b.append(pk.txt(236, 134, "LOWER TO DEPTH", size=12, color=pk.CYAN, weight=700))
    b.append(pk.txt(18, 192, "Put rod in holder · reel tight to clip", size=12, color=pk.CHALK_SOFT, weight=400))
    out.append(write_svg("downrigger-trolling-3", pk.svg_wrap(
        pfx, H, "Step 3: lower cannonball to depth on counter and reel up slack", "".join(b))))

    # ---- Step 4: Strike pops clip & rod springs up ----
    pfx, H = "drg4", 210
    b = [pk.blackboard(pfx, H, frame=True, seed=405), pk.step_header(4, "Bite pops clip · grab rod & reel")]
    b.append(pk.water_zone(pfx, 86, H - 10, label_surface=True))
    b.append(pk.draw_boat(pfx, 64, 86, scale=0.68, facing=-1, downrigger=True))
    # Rod springing up
    b.append(f'<path d="M84 72 Q112 52 132 48" fill="none" stroke="{pk.AMBER}" stroke-width="2.6" stroke-linecap="round"/>')
    b.append(f'<path d="M124 72 L134 54" fill="none" stroke="{pk.AMBER}" stroke-width="1.6" marker-end="url(#{pfx}-ar-amber)"/>')
    b.append(pk.txt(144, 62, "ROD POPS UP", size=12, color=pk.AMBER, weight=700))
    # Freed line to salmon
    b.append(f'<path d="M132 48 Q204 114 272 150" fill="none" stroke="{pk.CHALK}" stroke-width="1.7"/>')
    b.append(pk.draw_salmon_silhouette(pfx, 294, 152, scale=1.1, facing=1))
    # Raising ball out of way
    b.append(f'<line x1="108" y1="68" x2="146" y2="150" stroke="{pk.CHALK_SOFT}" stroke-width="1.4" stroke-dasharray="3 3"/>')
    b.append(pk.draw_cannonball(pfx, 148, 156, r=10))
    b.append(f'<path d="M166 154 L166 122" fill="none" stroke="{pk.CYAN}" stroke-width="1.8" marker-end="url(#{pfx}-ar-cyan)"/>')
    b.append(pk.txt(174, 142, "RAISE BALL", size=12, color=pk.CYAN, weight=700))
    out.append(write_svg("downrigger-trolling-4", pk.svg_wrap(
        pfx, H, "Step 4: fish pops release clip, rod tip pops up, reel fish and raise ball", "".join(b))))
    return out


# ============================================================================
# 5. DIVER RIG
# ============================================================================
def build_diver_rig():
    out = []
    # ---- Hero ----
    pfx, H = "dvr", 530
    b = [pk.blackboard(pfx, H, frame=True, seed=501)]
    b.append(pk.header("Diver Rig", "Directional Diver · Flasher Spread", y=28))
    b.append(pk.water_zone(pfx, 134, 396, label_surface=True))

    # Boat + rod + braid mainline
    b.append(pk.draw_boat(pfx, 62, 134, scale=0.78, facing=-1))
    b.append(f'<path d="M88 118 Q116 96 144 78" fill="none" stroke="{pk.CHALK}" stroke-width="2.6" stroke-linecap="round"/>')
    b.append(f'<path d="M144 78 Q166 154 142 216" fill="none" stroke="{pk.CHALK}" stroke-width="1.6"/>')

    # Directional diver angled at 30 deg -> snubber -> leader 4-6 ft -> flasher -> hoochie
    b.append(pk.draw_diver(pfx, 142, 216, angle=30, scale=0.92))
    # Snubber (amber coiled shock cord)
    b.append(f'<line x1="186" y1="241" x2="201" y2="250" stroke="{pk.AMBER}" stroke-width="2.2" stroke-dasharray="3 2"/>')
    # Leader 4-6 ft
    b.append(f'<line x1="201" y1="250" x2="230" y2="267" stroke="{pk.CHALK}" stroke-width="1.6"/>')
    b.append(pk.line_break_marks(216, 258, angle=30))
    # Flasher + hoochie (kept cleanly inside right frame)
    b.append(pk.draw_flasher(pfx, 230, 267, length=54, height=20, angle=30, cid_suffix="dvf"))
    b.append(f'<line x1="279" y1="295" x2="290" y2="302" stroke="{pk.CHALK_SOFT}" stroke-width="1.4"/>')
    b.append(pk.draw_hoochie(pfx, 290, 302, angle=30, scale=0.62, show_beads=True, show_hooks=True))

    # Callouts (all >= 12px, matched to diver-rig.json parts)
    b.append(pk.callout(144, 78, 174, 74, "Rod + braid", "30–50 lb rod · 30–40 lb", anchor="start"))
    b.append(pk.callout(142, 216, 114, 176, "Snap + trip", "lets go on bite", anchor="end", color=pk.GOLD))
    b.append(pk.callout(164, 232, 114, 234, "Diver", "dives to ~100 ft", anchor="end"))
    b.append(pk.callout(194, 245, 226, 214, "Snubber", "optional cord", anchor="start", color=pk.AMBER))
    b.append(pk.callout(216, 258, 150, 302, "Leader 4–6 ft", "diver to flasher", anchor="end"))
    b.append(pk.callout(256, 282, 276, 262, "Flasher", None, anchor="start"))
    b.append(pk.callout(304, 312, 214, 358, "Hoochie / spoon", None, anchor="end"))

    # Top view panel: dial steers diver out to side
    b.append(f'<rect x="14" y="406" width="332" height="108" rx="6" fill="{pk.BG_LO}" fill-opacity="0.6" stroke="{pk.CHALK}" stroke-width="0.9" stroke-dasharray="4 3" opacity="0.8"/>')
    b.append(pk.txt(24, 426, "TOP VIEW: DIAL SPREAD", size=12, color=pk.GOLD, weight=700, spacing=0.04))
    b.append(pk.txt(24, 444, "0 = straight down", size=12, color=pk.CHALK_SOFT, weight=400))
    b.append(pk.txt(24, 460, "1–3 = out to side", size=12, color=pk.CHALK_SOFT, weight=400))
    # Top-down boat + 3 spread lines
    b.append(f'<path d="M236 420 Q246 430 246 448 L226 448 Q226 430 236 420 Z" fill="url(#{pfx}-boat)" stroke="{pk.CHALK}" stroke-width="1.5"/>')
    b.append(f'<line x1="232" y1="448" x2="180" y2="488" stroke="{pk.CYAN}" stroke-width="1.5" stroke-dasharray="4 3"/>')
    b.append(f'<line x1="236" y1="448" x2="236" y2="496" stroke="{pk.CHALK_SOFT}" stroke-width="1.5" stroke-dasharray="4 3"/>')
    b.append(f'<line x1="240" y1="448" x2="292" y2="488" stroke="{pk.CYAN}" stroke-width="1.5" stroke-dasharray="4 3"/>')
    b.append(f'<circle cx="180" cy="488" r="4.5" fill="url(#{pfx}-gold)" stroke="{pk.CHALK}" stroke-width="1"/>')
    b.append(f'<circle cx="236" cy="496" r="4.5" fill="url(#{pfx}-gold)" stroke="{pk.CHALK}" stroke-width="1"/>')
    b.append(f'<circle cx="292" cy="488" r="4.5" fill="url(#{pfx}-gold)" stroke="{pk.CHALK}" stroke-width="1"/>')
    b.append(pk.txt(170, 492, "1–3", size=12, color=pk.AMBER, anchor="end", weight=700))
    b.append(pk.txt(246, 502, "0", size=12, color=pk.CHALK, anchor="start", weight=700))
    b.append(pk.txt(302, 492, "1–3", size=12, color=pk.AMBER, anchor="start", weight=700))

    out.append(write_svg("diver-rig", pk.svg_wrap(
        pfx, H, "Diver rig: rod, braid, directional diver, snubber, leader, flasher, hoochie, and top view of dial spread", "".join(b))))

    # ---- Step 1: Set dial & trip ----
    pfx, H = "dvr1", 210
    b = [pk.blackboard(pfx, H, frame=True, seed=502), pk.step_header(1, "Set direction dial & trip")]
    b.append(pk.draw_diver(pfx, 130, 114, angle=0, scale=1.65))
    b.append(pk.callout(178, 112, 232, 82, "Direction dial", "0 down · 1–3 side", anchor="start", color=pk.GOLD))
    b.append(pk.callout(134, 112, 20, 82, "Trip arm", "holds troll,", anchor="start", color=pk.AMBER))
    b.append(pk.txt(20, 110, "pops on bite", size=12, color=pk.CHALK_SOFT, weight=400))
    out.append(write_svg("diver-rig-1", pk.svg_wrap(
        pfx, H, "Step 1: set the direction dial and trip tension on the diver", "".join(b))))

    # ---- Step 2: Let line out slowly for depth ----
    pfx, H = "dvr2", 210
    b = [pk.blackboard(pfx, H, frame=True, seed=503), pk.step_header(2, "Let line out slowly for depth")]
    b.append(pk.water_zone(pfx, 82, H - 10, label_surface=True))
    b.append(pk.draw_boat(pfx, 64, 82, scale=0.68, facing=-1))
    b.append(f'<path d="M92 68 Q136 122 184 148" fill="none" stroke="{pk.CHALK}" stroke-width="1.7"/>')
    b.append(pk.draw_diver(pfx, 184, 148, angle=26, scale=0.85))
    b.append(f'<path d="M234 140 L264 166" fill="none" stroke="{pk.CYAN}" stroke-width="1.8" marker-end="url(#{pfx}-ar-cyan)"/>')
    b.append(pk.txt(244, 128, "MORE LINE =", size=12, color=pk.CYAN, weight=700))
    b.append(pk.txt(244, 143, "DEEPER", size=12, color=pk.CYAN, weight=700))
    b.append(pk.txt(18, 190, "Use diver package depth chart", size=12, color=pk.CHALK_SOFT, weight=400))
    out.append(write_svg("diver-rig-2", pk.svg_wrap(
        pfx, H, "Step 2: let line out slowly while trolling; more line reaches deeper water", "".join(b))))

    # ---- Step 3: Bite trips diver flat ----
    pfx, H = "dvr3", 210
    b = [pk.blackboard(pfx, H, frame=True, seed=504), pk.step_header(3, "Bite trips diver flat")]
    b.append(pk.water_zone(pfx, 82, H - 10, label_surface=True))
    b.append(f'<line x1="22" y1="118" x2="132" y2="124" stroke="{pk.CHALK}" stroke-width="1.7"/>')
    b.append(pk.draw_diver(pfx, 132, 124, angle=-6, scale=0.95))
    b.append(f'<path d="M164 106 L164 88" fill="none" stroke="{pk.AMBER}" stroke-width="1.8" marker-end="url(#{pfx}-ar-amber)"/>')
    b.append(pk.txt(176, 98, "RIDES UP FLAT", size=12, color=pk.AMBER, weight=700))
    b.append(f'<line x1="186" y1="120" x2="262" y2="136" stroke="{pk.CHALK}" stroke-width="1.6"/>')
    b.append(pk.draw_salmon_silhouette(pfx, 290, 140, scale=1.1, facing=1))
    b.append(pk.txt(18, 190, "Stops diving so you just fight the fish", size=12, color=pk.CHALK_SOFT, weight=400))
    out.append(write_svg("diver-rig-3", pk.svg_wrap(
        pfx, H, "Step 3: strike trips the diver so it rides up flat while you fight the fish", "".join(b))))
    return out


# ============================================================================
# 6. KOKANEE DODGER
# ============================================================================
def build_kokanee_dodger():
    out = []
    # ---- Hero ----
    pfx, H = "kok", 482
    b = [pk.blackboard(pfx, H, frame=True, seed=601)]
    b.append(pk.header("Kokanee Dodger Rig", "4–6 in Dodger · Corn / Maggots · Scent", y=28))
    b.append(pk.water_zone(pfx, 126, 432, label_surface=False))
    b.append(pk.txt(20, 120, "SURFACE", size=12, color=pk.CYAN, anchor="start", weight=600, spacing=0.06))
    b.append(pk.seabed(432, H - 10, seed=61))

    # Boat trolling left-to-right (facing=1 so bow is right, rod off stern left)
    b.append(pk.draw_boat(pfx, 286, 126, scale=0.78, facing=1))
    b.append(f'<path d="M22 76 L112 76" fill="none" stroke="{pk.CYAN}" stroke-width="1.8" marker-end="url(#{pfx}-ar-cyan)"/>')
    b.append(pk.txt(20, 68, "TROLL 0.8–1.4 MPH", size=12, color=pk.CYAN, weight=700))

    # Rod + mainline slanting down-left behind boat
    b.append(f'<path d="M254 110 L216 86" fill="none" stroke="{pk.CHALK}" stroke-width="2.6" stroke-linecap="round"/>')
    b.append(f'<path d="M216 86 Q208 118 204 146" fill="none" stroke="{pk.CHALK}" stroke-width="1.6"/>')

    # Inline keel weight -> bead chain -> 4-6 in holographic dodger -> short leader -> coral hoochie with corn
    b.append(f'<g transform="translate(202 146) rotate(132)">'
             f'<circle cx="2" cy="0" r="2.2" fill="none" stroke="{pk.GOLD}" stroke-width="1.4"/>'
             f'<path d="M5 0 C10 -6 22 -6 28 0 C22 6 10 6 5 0 Z" fill="url(#{pfx}-lead)" stroke="{pk.CHALK}" stroke-width="1.4"/>'
             f'<circle cx="30" cy="0" r="2.2" fill="none" stroke="{pk.GOLD}" stroke-width="1.4"/>'
             f'</g>')
    b.append(f'<line x1="181" y1="170" x2="167" y2="186" stroke="{pk.CHALK}" stroke-width="1.5"/>')
    b.append(pk.draw_bead_chain(pfx, 167, 186, n=4, angle=132, scale=0.9))
    b.append(pk.draw_dodger(pfx, 146, 210, length=66, height=22, angle=132, cid_suffix="kdg"))
    b.append(f'<line x1="102" y1="259" x2="80" y2="283" stroke="{pk.CHALK_SOFT}" stroke-width="1.5"/>')
    b.append(pk.draw_hoochie(pfx, 80, 283, angle=132, scale=0.82, show_beads=True, show_hooks=True, bait="corn"))

    # Shrimp scent trail dots near hoochie
    b.append(f'<g fill="{pk.CORAL}" opacity="0.75">'
             f'<circle cx="62" cy="308" r="2.4"/><circle cx="54" cy="318" r="2"/><circle cx="66" cy="320" r="1.8"/>'
             f'</g>')

    # Callouts (all >= 12px, matched verbatim to kokanee-dodger.json parts)
    b.append(pk.callout(212, 102, 180, 104, "Mainline", None, anchor="end"))
    b.append(pk.callout(192, 158, 160, 146, "Inline weight", "or downrigger", anchor="end"))
    b.append(pk.callout(160, 196, 194, 196, "Bead-chain swivel", "stops twist", anchor="start", color=pk.GOLD))
    b.append(pk.callout(124, 236, 158, 244, "Dodger 4–6 in", "swings side to side", anchor="start"))
    b.append(pk.callout(92, 270, 136, 294, "Leader", "2–2½× dodger", anchor="start"))
    b.append(pk.callout(64, 298, 136, 338, "Hoochie", "two hooks", anchor="start"))
    b.append(pk.callout(32, 340, 136, 378, "White corn / maggots", "1–2 per hook", anchor="start", color=pk.GOLD))
    b.append(pk.callout(58, 318, 20, 408, "Shrimp scent", "gel or cured", anchor="start", color=pk.CORAL))
    b.append(pk.txt(342, 458, "Mid-depth · deeper on bright days", size=12, color=pk.CHALK_SOFT, anchor="end", weight=400))

    out.append(write_svg("kokanee-dodger", pk.svg_wrap(
        pfx, H, "Kokanee dodger rig with corn, maggots and shrimp scent", "".join(b))))

    # ---- Step 1: Bead-chain swivel behind weight ----
    pfx, H = "kok1", 210
    b = [pk.blackboard(pfx, H, frame=True, seed=602), pk.step_header(1, "Tie bead-chain swivel")]
    b.append(f'<line x1="22" y1="112" x2="112" y2="112" stroke="{pk.CHALK}" stroke-width="1.8"/>')
    b.append(f'<g transform="translate(112 112)">'
             f'<circle cx="2" cy="0" r="2.5" fill="none" stroke="{pk.GOLD}" stroke-width="1.5"/>'
             f'<path d="M5 0 C12 -7 26 -7 34 0 C26 7 12 7 5 0 Z" fill="url(#{pfx}-lead)" stroke="{pk.CHALK}" stroke-width="1.5"/>'
             f'<circle cx="37" cy="0" r="2.5" fill="none" stroke="{pk.GOLD}" stroke-width="1.5"/></g>')
    b.append(f'<line x1="152" y1="112" x2="188" y2="112" stroke="{pk.CHALK}" stroke-width="1.6"/>')
    b.append(pk.draw_bead_chain(pfx, 188, 112, n=5, angle=0, scale=1.2))
    b.append(pk.callout(130, 104, 114, 74, "Inline weight", "or release", anchor="middle"))
    b.append(pk.callout(212, 120, 224, 166, "Bead-chain swivel", "stops line twist", anchor="middle", color=pk.GOLD))
    out.append(write_svg("kokanee-dodger-1", pk.svg_wrap(
        pfx, H, "Step 1: tie a bead-chain swivel behind the inline weight or downrigger release", "".join(b))))

    # ---- Step 2: Clip on 4-6 in dodger ----
    pfx, H = "kok2", 210
    b = [pk.blackboard(pfx, H, frame=True, seed=603), pk.step_header(2, "Clip on a 4–6 in dodger")]
    b.append(pk.draw_bead_chain(pfx, 46, 114, n=4, angle=0, scale=1.1))
    b.append(pk.draw_dodger(pfx, 92, 114, length=120, height=34, angle=0, cid_suffix="k2"))
    b.append(pk.dim_line(pfx, 94, 78, 210, 78, "4–6 IN", ty=70, color=pk.AMBER))
    b.append(f'<path d="M234 94 Q248 114 234 134" fill="none" stroke="{pk.AMBER}" stroke-width="1.8" marker-start="url(#{pfx}-ar-amber)" marker-end="url(#{pfx}-ar-amber)"/>')
    b.append(pk.txt(254, 110, "SWINGS", size=12, color=pk.AMBER, weight=700))
    b.append(pk.txt(254, 126, "SIDE TO SIDE", size=12, color=pk.CHALK_SOFT, weight=500))
    out.append(write_svg("kokanee-dodger-2", pk.svg_wrap(
        pfx, H, "Step 2: clip on a 4 to 6 inch holographic dodger", "".join(b))))

    # ---- Step 3: Add short leader & two-hook hoochie ----
    pfx, H = "kok3", 210
    b = [pk.blackboard(pfx, H, frame=True, seed=604), pk.step_header(3, "Add short leader & hoochie")]
    b.append(pk.draw_dodger(pfx, 26, 114, length=88, height=28, angle=0, cid_suffix="k3"))
    b.append(f'<line x1="116" y1="114" x2="202" y2="114" stroke="{pk.AMBER}" stroke-width="1.8"/>')
    b.append(pk.draw_hoochie(pfx, 202, 114, scale=1.18, show_beads=True, show_hooks=True))
    b.append(pk.dim_line(pfx, 116, 80, 200, 80, "2–2½× DODGER", ty=72, color=pk.AMBER))
    b.append(pk.callout(260, 126, 240, 174, "Small hoochie", "two hooks", anchor="middle"))
    out.append(write_svg("kokanee-dodger-3", pk.svg_wrap(
        pfx, H, "Step 3: add a short leader and small two-hook hoochie", "".join(b))))

    # ---- Step 4: Bait lightly with corn/maggots + scent ----
    pfx, H = "kok4", 210
    b = [pk.blackboard(pfx, H, frame=True, seed=605), pk.step_header(4, "Bait lightly + shrimp scent")]
    b.append(pk.draw_hoochie(pfx, 72, 108, scale=1.55, show_beads=True, show_hooks=True, bait="corn"))
    b.append(f'<g fill="{pk.CORAL}" opacity="0.8"><circle cx="236" cy="90" r="3"/><circle cx="248" cy="84" r="2.2"/><circle cx="256" cy="94" r="2"/></g>')
    b.append(pk.callout(182, 120, 152, 172, "1 corn or 2 maggots", "per hook", anchor="middle", color=pk.GOLD))
    b.append(pk.callout(248, 86, 260, 74, "Shrimp scent", "dab of gel", anchor="start", color=pk.CORAL))
    out.append(write_svg("kokanee-dodger-4", pk.svg_wrap(
        pfx, H, "Step 4: bait each hook with one corn kernel or two maggots and add shrimp scent", "".join(b))))

    # ---- Step 5: Troll slow with S-turns ----
    pfx, H = "kok5", 210
    b = [pk.blackboard(pfx, H, frame=True, seed=606), pk.step_header(5, "Troll 0.8–1.4 mph in S-turns")]
    b.append(pk.water_zone(pfx, 62, H - 10, label_surface=False))
    # Top-view S-turn troll track
    b.append(f'<path d="M28 148 C82 94 128 176 186 122 C236 74 276 154 328 106" fill="none" stroke="{pk.CYAN}" stroke-width="2.2" stroke-dasharray="6 4" marker-end="url(#{pfx}-ar-cyan)"/>')
    b.append(pk.txt(24, 84, "0.8–1.4 MPH", size=12, color=pk.AMBER, weight=700))
    b.append(pk.txt(186, 178, "S-turns change lure speed & trigger strikes", size=12, color=pk.CHALK_SOFT, anchor="middle", weight=400))
    out.append(write_svg("kokanee-dodger-5", pk.svg_wrap(
        pfx, H, "Step 5: troll slowly at 0.8 to 1.4 mph at fish depth using S-turns", "".join(b))))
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
