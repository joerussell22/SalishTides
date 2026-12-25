#!/usr/bin/env python3
"""Encode SalishTides Master Plates (P01–P12) into responsive Dark + Light AVIF & WebP sets.

Follows MASTER DESIGN Section 6:
  - Dark editions:  site/assets/plates/dark/<slug>-<w>.{avif,webp}
  - Light editions: site/assets/plates/light/<slug>-<w>.{avif,webp}
  - Responsive widths: 640, 960, 1280, 1920 (clamped to source width if smaller)
  - sRGB locked, mobile hero (640w AVIF) <= 120 KB, exact locked aspect ratio (16:10 or 16:9)
  - Merges into site/assets/plates/manifest.json preserving existing plates.
"""
import argparse
import json
import pathlib
from PIL import Image, ImageOps

ROOT = pathlib.Path(__file__).resolve().parent.parent
PLATES_DIR = ROOT / "site" / "assets" / "plates"
WIDTHS = [640, 960, 1280, 1920]

PLATES_META = {
    "p01": {
        "id": "P01", "slug": "p01-intertidal-shellfish",
        "title": "Puget Sound Intertidal Shore, Tideline & Shellfish Cross-Section",
        "aspect": "16:10", "ratio": 16 / 10,
        "slots": ["/book/shellfish", "Beach Recon", "/ preview"],
        "alt": "Cross-section of a Puget Sound beach slope from +7 ft MLLW driftwood cobble to subtidal Zostera marina eelgrass, showing dig depths for Pacific oyster, Manila clam (2–4 in), native littleneck (4–10 in), Nuttall's cockle (1–2 in), biotoxin-retaining varnish (1–2 in) and butter clams (12–18 in), horse clam (12–24 in), Pacific geoduck (24–36 in), and Dungeness vs. red rock crab.",
    },
    "p02": {
        "id": "P02", "slug": "p02-flasher-hoochie-rig",
        "title": "Puget Sound 11 in Flasher & Squid Hoochie Rig + Knot & Barbless Insets",
        "aspect": "16:9", "ratio": 16 / 9,
        "slots": ["/book/saltwater-rigs", "Boat Recon", "/ Card 03"],
        "alt": "Puget Sound 11 in holographic flasher and 4.25 in coral-pink squid hoochie rig with #3–#4 ball-bearing swivel, 40–60 lb leader (36–50 in Chinook / 26–40 in Coho), tandem 3/0–5/0 barbless octopus hooks, and Palomar knot, Snell knot, and barbless point check insets.",
    },
    "p03": {
        "id": "P03", "slug": "p03-downrigger-blowback",
        "title": "Downrigger Spread & Blowback Depth Cutaway",
        "aspect": "16:9", "ratio": 16 / 9,
        "slots": ["/book/saltwater-rigs", "Trolling Recon"],
        "alt": "Puget Sound downrigger trolling depth cutaway showing 150 lb wire blowback geometry (100 ft wire = 86.6 ft at 30 degrees and 70.7 ft at 45 degrees), 10–15 lb cannonball, release clip, 8–20 ft setback, 11 in holographic flasher, 40–60 lb leader, and 4.25 in coral squid hoochie in target salmon depth.",
    },
    "p04": {
        "id": "P04", "slug": "p04-spoon-diver-spread",
        "title": "Thin-Blade Trolling Spoon & Diver Spread",
        "aspect": "16:9", "ratio": 16 / 9,
        "slots": ["/book/saltwater-rigs", "non-downrigger Recon"],
        "alt": "Non-downrigger diver trolling spread showing 30–40 lb braid mainline, directional diving plate (Small 0 to 30 ft, Large 1 to 50 ft, Jumbo 3 to 100 ft), 6–12 in snubber, 4–6 ft leader, 8–11 in flasher, 18–50 in (40–60 lb) lure leader, 3 in thin-blade spoon with single barbless Siwash hook, and top-view dial spread inset.",
    },
    "p05": {
        "id": "P05", "slug": "p05-shore-pier-jigging",
        "title": "Shore & Pier Salmon Jigging (Sliding Jig + Single Barbless Swap)",
        "aspect": "16:9", "ratio": 16 / 9,
        "slots": ["/book/shore-pier", "Pier Recon", "/ Card 01"],
        "alt": "Puget Sound gravel beach and pier pilings cross-section showing cast-sink-jerk-flutter retrieve trajectory for a sliding casting jig with bumper bead and single barbless siwash hook swap inset.",
    },
    "p06": {
        "id": "P06", "slug": "p06-salmon-5species-id",
        "title": "Pacific Salmon 5-Species Marine ID & Adipose Check",
        "aspect": "16:9", "ratio": 16 / 9,
        "slots": ["/book/species-id", "Salmon Recon Briefs"],
        "alt": "Five ocean-bright Pacific salmon species marine ID profiles (Chinook, coho, pink, chum, sockeye) showing mouth, gum, scale, and tail spotting diagnostics alongside an adipose fin check inset comparing intact wild vs. clipped hatchery fins.",
    },
    "p07": {
        "id": "P07", "slug": "p07-river-seam-float-rig",
        "title": "River Seam Hydraulics & Steelhead Float Rig",
        "aspect": "16:9", "ratio": 16 / 9,
        "slots": ["/book/rivers", "River Recon", "/ Card 02"],
        "alt": "Pacific Northwest river seam hydraulics showing fast main current, soft seam cushion pocket behind submerged boulders where steelhead hold, paired with a vertical slip-float rig (bobber stop, bead, slip float, inline weight, swivel, fluorocarbon leader, barbless jig/bead).",
    },
    "p08": {
        "id": "P08", "slug": "p08-lake-wa-thermal",
        "title": "Lake Washington Summer Thermal Stratification Cutaway",
        "aspect": "16:9", "ratio": 16 / 9,
        "slots": ["/book/lakes", "Lake WA Recon"],
        "alt": "Lake Washington summer thermal stratification cutaway showing epilimnion (0–33 ft), thermocline (33–66 ft) with suspended kokanee and cutthroat trout, and hypolimnion (>66 ft), paired with a King County monitoring buoy temperature profile curve.",
    },
    "p09": {
        "id": "P09", "slug": "p09-pnw-knots-wall",
        "title": "Essential PNW Knots & Line-Match Wall (FG, Palomar, Snell)",
        "aspect": "16:9", "ratio": 16 / 9,
        "slots": ["/book/knots-and-gear", "Rig Why"],
        "alt": "Three framed technical fishing knot diagrams: FG knot joining braid mainline to fluorocarbon leader, Palomar knot tying line to swivel, and Snell knot tying leader to barbless octopus hook.",
    },
    "p10": {
        "id": "P10", "slug": "p10-wet-hands-release",
        "title": "Wet-Hands Catch & Release Survival Sequence",
        "aspect": "16:9", "ratio": 16 / 9,
        "slots": ["/book/stewardship", "Salmon/River Recon"],
        "alt": "Four-panel ethical catch and release sequence for wild Pacific salmon and steelhead: keep fish in water in rubber-mesh net, wet hands and slip barbless hook free, cradle belly and support tail without touching gills, and face into current until fish swims away strongly.",
    },
    "p11": {
        "id": "P11", "slug": "p11-tackle-foraging-kit",
        "title": "PNW Tackle & Foraging Kit Anatomy",
        "aspect": "16:9", "ratio": 16 / 9,
        "slots": ["/gear"],
        "alt": "Organized flat-lay anatomy of Pacific Northwest fishing and intertidal foraging gear: 11 in flasher, 4.25 in squid hoochie, 3 in trolling spoon, barbless hooks and pliers, clam shovel, shellfish gauge, mesh clam bag, field book, marine VHF radio, PFD, and rubber-mesh net.",
    },
    "p12": {
        "id": "P12", "slug": "p12-offshore-hull-charter",
        "title": "Puget Sound Offshore Hull & Charter Vetting Plate",
        "aspect": "16:9", "ratio": 16 / 9,
        "slots": ["/charters"],
        "alt": "Technical side profile of a Pacific Northwest welded-aluminum offshore pilothouse charter vessel calling out USCG licensed captain, radar and VHF DSC, Type I offshore PFDs, twin/kicker auxiliary power, downriggers, and WDFW charter license verification.",
    },
}


def fit_aspect(img: Image.Image, target_ratio: float, pad_color) -> Image.Image:
    w, h = img.size
    cur = w / h
    if abs(cur - target_ratio) < 0.005:
        return img
    if cur > target_ratio:
        new_h = int(round(w / target_ratio))
        canvas = Image.new("RGB", (w, new_h), pad_color)
        canvas.paste(img, (0, (new_h - h) // 2))
        return canvas
    else:
        new_w = int(round(h * target_ratio))
        canvas = Image.new("RGB", (new_w, h), pad_color)
        canvas.paste(img, ((new_w - w) // 2, 0))
        return canvas


def encode_one(src_path: pathlib.Path, out_dir: pathlib.Path, slug: str, ratio: float):
    out_dir.mkdir(parents=True, exist_ok=True)
    im = Image.open(src_path)
    im = ImageOps.exif_transpose(im).convert("RGB")
    pad_color = im.getpixel((4, 4))
    im = fit_aspect(im, ratio, pad_color)
    src_w, src_h = im.size
    outputs = {}
    for w in WIDTHS:
        tw = min(w, src_w)
        th = int(round(tw / ratio))
        resized = im.resize((tw, th), Image.Resampling.LANCZOS)
        q_avif = 58 if w <= 960 else 62
        avif_path = out_dir / f"{slug}-{w}.avif"
        resized.save(avif_path, format="AVIF", quality=q_avif, speed=4)
        while w == 640 and avif_path.stat().st_size > 115 * 1024 and q_avif > 35:
            q_avif -= 6
            resized.save(avif_path, format="AVIF", quality=q_avif, speed=4)
        q_webp = 78 if w <= 960 else 82
        webp_path = out_dir / f"{slug}-{w}.webp"
        resized.save(webp_path, format="WEBP", quality=q_webp, method=6)
        outputs[str(w)] = {
            "w": tw, "h": th,
            "avif": f"assets/plates/{out_dir.name}/{avif_path.name}",
            "avif_kb": round(avif_path.stat().st_size / 1024, 1),
            "webp": f"assets/plates/{out_dir.name}/{webp_path.name}",
            "webp_kb": round(webp_path.stat().st_size / 1024, 1),
        }
    return outputs


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--src-map", required=True)
    ap.add_argument("--drop", default="A+B")
    args = ap.parse_args()
    src_map = json.loads(pathlib.Path(args.src_map).read_text(encoding="utf-8"))

    mpath = PLATES_DIR / "manifest.json"
    if mpath.exists():
        manifest = json.loads(mpath.read_text(encoding="utf-8"))
    else:
        manifest = {"drop": args.drop, "plates": {}}
    manifest["drop"] = args.drop

    for key, meta in PLATES_META.items():
        if f"{key}_dark" not in src_map and f"{key}_light" not in src_map:
            continue
        entry = dict(meta)
        entry.pop("ratio", None)
        entry["editions"] = manifest["plates"].get(meta["id"], {}).get("editions", {})
        for theme in ("dark", "light"):
            k = f"{key}_{theme}"
            if k not in src_map:
                continue
            src = pathlib.Path(src_map[k])
            out_dir = PLATES_DIR / theme
            res = encode_one(src, out_dir, meta["slug"], meta["ratio"])
            entry["editions"][theme] = res
            print(f"{meta['id']} {theme:5s}: 640w AVIF={res['640']['avif_kb']}KB WebP={res['640']['webp_kb']}KB | "
                  f"1280w AVIF={res['1280']['avif_kb']}KB | 1920w AVIF={res['1920']['avif_kb']}KB")
        manifest["plates"][meta["id"]] = entry

    # Sort plates P01..P12
    manifest["plates"] = dict(sorted(manifest["plates"].items()))
    mpath.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {mpath} ({len(manifest['plates'])} plates)")


if __name__ == "__main__":
    main()
