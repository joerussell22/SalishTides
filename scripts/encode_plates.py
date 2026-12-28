#!/usr/bin/env python3
"""Encode SalishTides Master Plates (P01-P12) into responsive Dark + Light AVIF & WebP sets.

Follows MASTER DESIGN Section 6:
  - Dark editions:  site/assets/plates/dark/<slug>-<w>.{avif,webp}
  - Light editions: site/assets/plates/light/<slug>-<w>.{avif,webp}
  - Responsive widths: 640, 960, 1280, 1920 (clamped to source width if smaller)
  - sRGB locked, mobile hero (640w AVIF) <= 120 KB, exact locked aspect ratio (16:10 or 16:9)
  - Writes site/assets/plates/manifest.json for Home (Z1b) and Field Book (FB/Z3) <picture> slots.
"""
import argparse
import json
import os
import pathlib
from PIL import Image, ImageOps, ImageFilter

ROOT = pathlib.Path(__file__).resolve().parent.parent
PLATES_DIR = ROOT / "site" / "assets" / "plates"
WIDTHS = [640, 960, 1280, 1920]

DROP_A_META = {
    "p01": {
        "id": "P01",
        "slug": "p01-intertidal-shellfish",
        "title": "Puget Sound Intertidal Shore, Tideline & Shellfish Cross-Section",
        "aspect": "16:10",
        "ratio": 16 / 10,
        "slots": ["/book/shellfish", "Beach Recon", "/ preview"],
        "alt": "Cross-section of a Puget Sound beach slope from high-tide driftwood and cobble down to subtidal eelgrass, with oysters, steamer clams, cockles, butter and varnish clams, horse clam and geoduck drawn at their dig levels, and Dungeness and red rock crab.",
    },
    "p02": {
        "id": "P02",
        "slug": "p02-flasher-hoochie-rig",
        "title": "Puget Sound 11 in Flasher & Squid Hoochie Rig + Knot & Barbless Insets",
        "aspect": "16:9",
        "ratio": 16 / 9,
        "slots": ["/book/saltwater-rigs", "Boat Recon", "/ Card 03"],
        "alt": "Flasher and squid hoochie trolling rig: braided mainline, ball-bearing swivel, flasher, leader and tandem barbless octopus hooks, with snell knot, Palomar knot and barbless point check insets.",
    },
    "p05": {
        "id": "P05",
        "slug": "p05-shore-pier-jigging",
        "title": "Shore & Pier Salmon Jigging (Sliding Jig + Single Barbless Swap)",
        "aspect": "16:9",
        "ratio": 16 / 9,
        "slots": ["/book/shore-pier", "Pier Recon", "/ Card 01"],
        "alt": "Puget Sound gravel beach and pier pilings cross-section showing cast-sink-jerk-flutter retrieve trajectory for a sliding casting jig with bumper bead and single barbless siwash hook swap inset.",
    },
    "p07": {
        "id": "P07",
        "slug": "p07-river-seam-float-rig",
        "title": "River Seam Hydraulics & Steelhead Float Rig",
        "aspect": "16:9",
        "ratio": 16 / 9,
        "slots": ["/book/rivers", "River Recon", "/ Card 02"],
        "alt": "Pacific Northwest river seam hydraulics showing fast main current, soft seam cushion pocket behind submerged boulders where steelhead hold, paired with a vertical slip-float rig (bobber stop, bead, slip float, inline weight, swivel, fluorocarbon leader, barbless jig/bead).",
    },
}


# Drop B (P03, P04, P06, P08-P12). Source takes are the ones named in Gemini's
# plates_drop_b_showcase.md. Alt text describes the drawing only and repeats no
# painted number: painted text is gated by site/assets/plates/facts.json.
DROP_B_META = {
    "p03": {"id": "P03", "slug": "p03-downrigger-blowback", "title": "Downrigger Spread & Blowback Depth Cutaway", "aspect": "16:9", "ratio": 16 / 9,
            "slots": ["/book/saltwater-rigs"], "alt": "Cutaway of a trolling boat running a downrigger: wire angled back from the boom to a cannonball weight, release clip, flasher and squid hoochie, with salmon near the weight."},
    "p04": {"id": "P04", "slug": "p04-spoon-diver-spread", "title": "Thin-Blade Trolling Spoon & Diver Spread", "aspect": "16:9", "ratio": 16 / 9,
            "slots": ["/book/saltwater-rigs"], "alt": "Diving plate rig behind a boat: mainline, diver, snubber, leader, flasher and a thin-blade spoon on a single barbless hook, with a top-view inset of diver dial directions."},
    "p06": {"id": "P06", "slug": "p06-salmon-5-species-id", "title": "Pacific Salmon 5-Species Marine ID & Adipose Check", "aspect": "16:9", "ratio": 16 / 9,
            "slots": ["/book/species"], "alt": "Side-by-side drawings of Chinook, coho, pink, chum and sockeye salmon with gum and tail-spot ID marks, and an inset comparing an intact and a clipped adipose fin."},
    "p08": {"id": "P08", "slug": "p08-lake-wa-stratification", "title": "Lake Washington Summer Thermal Stratification", "aspect": "16:9", "ratio": 16 / 9,
            "slots": ["/book/lakes"], "alt": "Cutaway of a lake in summer showing a warm surface layer, a thermocline where trout hold, and cold deep water, beside a monitoring buoy."},
    "p09": {"id": "P09", "slug": "p09-knots-line-match", "title": "Essential PNW Knots & Line-Match Wall (FG, Palomar, Snell)", "aspect": "16:9", "ratio": 16 / 9,
            "slots": ["/book/rigs-knots"], "alt": "Three knot diagrams: FG knot joining braid to fluorocarbon leader, Palomar knot to a barrel swivel, and snell knot to a barbless octopus hook."},
    "p10": {"id": "P10", "slug": "p10-catch-release", "title": "Wet-Hands Catch & Release Survival Sequence", "aspect": "16:9", "ratio": 16 / 9,
            "slots": ["/book/stewardship"], "alt": "Four steps to release a salmon: keep it in the water in the net, slip the barbless hook with wet hands, cradle the belly and support the tail, and face it into the current."},
    "p11": {"id": "P11", "slug": "p11-tackle-foraging-kit", "title": "PNW Tackle & Foraging Kit Anatomy", "aspect": "16:9", "ratio": 16 / 9,
            "slots": ["/book/gear"], "alt": "Kit layout in three columns: salmon trolling gear, intertidal foraging tools including a clam shovel, shellfish gauge and mesh bag, and safety gear including a VHF radio, life vest and landing net."},
    "p12": {"id": "P12", "slug": "p12-charter-vetting", "title": "Puget Sound Offshore Hull & Charter Vetting", "aspect": "16:9", "ratio": 16 / 9,
            "slots": ["/book/charters"], "alt": "Aluminum charter boat with labels for a licensed captain, radar and VHF, offshore life jackets, downriggers and kicker motor, and a reminder to verify the captain's credential, charter license and safety brief."},
}

DROPS = {"A": DROP_A_META, "B": DROP_B_META}


def fit_aspect(img: Image.Image, target_ratio: float, pad_color) -> Image.Image:
    """Pad gently with edge background color to lock exact 16:10 or 16:9 aspect ratio (zero label clipping, zero CLS)."""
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


def encode_one(src_path: pathlib.Path, out_dir: pathlib.Path, slug: str, ratio: float, theme: str):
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
        # AVIF (tune quality so 640w is well under 120 KB)
        q_avif = 58 if w <= 960 else 62
        avif_path = out_dir / f"{slug}-{w}.avif"
        resized.save(avif_path, format="AVIF", quality=q_avif, speed=4)
        # If 640w > 115 KB, step down quality slightly to guarantee <=120 KB mobile budget
        while w == 640 and avif_path.stat().st_size > 115 * 1024 and q_avif > 35:
            q_avif -= 6
            resized.save(avif_path, format="AVIF", quality=q_avif, speed=4)
        # WebP
        q_webp = 78 if w <= 960 else 82
        webp_path = out_dir / f"{slug}-{w}.webp"
        resized.save(webp_path, format="WEBP", quality=q_webp, method=6)
        outputs[str(w)] = {
            "w": tw,
            "h": th,
            "avif": f"assets/plates/{out_dir.name}/{avif_path.name}",
            "avif_kb": round(avif_path.stat().st_size / 1024, 1),
            "webp": f"assets/plates/{out_dir.name}/{webp_path.name}",
            "webp_kb": round(webp_path.stat().st_size / 1024, 1),
        }
    return outputs


def encode_v2(folder, print_dir):
    """Encode one shared photographic source for both themes. Never clip the frame."""
    import hashlib
    import subprocess
    import shutil
    from concurrent.futures import ThreadPoolExecutor
    if not shutil.which("ffmpeg"):
        raise SystemExit("ffmpeg with libaom-av1 is required for V2")
    shots = [
        ("P03A", "Trolling from the stern", "Two anglers trolling from a welded aluminum boat."),
        ("P03", "Downrigger depth example", "A boat above a salmon, flasher and weight, with an illustrative depth scale."),
        ("P01", "Reading a shellfish beach", "A cutaway shows shells at different positions in the gravel and sand."),
        ("P05", "Jigging at a pier", "An angler over a suspended jig beside pier pilings."),
        ("P07", "Reading a river seam", "A float and jig drift through moving water near a steelhead."),
        ("P08", "Trolling a lake", "A trolling boat, submerged cover and a school of fish."),
        ("P06", "Pacific salmon", "Five salmon in profile for comparison."),
        ("P02", "Flasher and squid skirt", "A reflective flasher, green squid skirt and single hook underwater."),
        ("P10", "Releasing a salmon", "An angler supports a salmon at the waterline and uses forceps by its mouth."),
        ("P11", "Tackle and tools", "Hooks, swivels, line, spoons, a trowel and mesh bag arranged on planks."),
        ("P12", "Charter boat", "Pilothouse fishing boat with outboards, downriggers and a life ring."),
        ("P04", "Diver and spoon", "A diving device and metal spoon trailing underwater near a salmon."),
        ("P09", "Knots and connections", "Close views of a line join, snap swivel and hook connection."),
    ]
    out = PLATES_DIR / "v2"
    out.mkdir(parents=True, exist_ok=True)
    print_dir.mkdir(parents=True, exist_ok=True)

    def convert(item):
        i, (pid, title, alt) = item
        names = list(folder.glob(f"V2_{i:02d}_{'P03B' if pid == 'P03' else pid}_*.jpg"))
        if len(names) != 1:
            raise ValueError(f"Need one source for {pid}")
        src = names[0]
        slug = pid.lower() + "-v2"
        with Image.open(src) as source:
            im = ImageOps.exif_transpose(source).convert("RGB")
        if im.width * 9 != im.height * 16:
            raise ValueError(f"{pid}: expected uncropped 16:9 source")
        files = {}
        if im.size != (1344, 756):
            raise ValueError("Unexpected V2 native pixel dimensions")
        for w in (640, 960, 1344):
            h = w * 9 // 16
            frame = im.resize((w, h), Image.Resampling.LANCZOS)
            entry = {"w": w, "h": h, "resampled_up": im.width < w}
            for kind in ("webp", "avif"):
                dst = out / f"{slug}-{w}.{kind}"
                for q in range(0, 30, 4):
                    if kind == "webp":
                        frame.save(dst, "WEBP", quality=(79 if w <= 960 else 84) - q, method=5)
                    else:
                        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "rawvideo",
                            "-pix_fmt", "rgb24", "-s", f"{w}x{h}", "-i", "pipe:0", "-frames:v", "1",
                            "-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p10le",
                            "-color_primaries", "bt709", "-color_trc", "iec61966-2-1", "-colorspace", "bt709",
                            "-c:v", "libaom-av1", "-still-picture", "1", "-cpu-used", "7", "-threads", "2",
                            "-crf", str(29 + q), str(dst)], input=frame.tobytes(), check=True)
                    if w > 640 or dst.stat().st_size <= 120000:
                        break
                else:
                    raise ValueError(f"{dst.name} over budget")
                entry[kind] = f"assets/plates/v2/{dst.name}"
                entry[kind + "_kb"] = round(dst.stat().st_size / 1024, 1)
            files[str(w)] = entry
        print_frame = im.resize((2688, 1512), Image.Resampling.LANCZOS)
        print_frame = print_frame.filter(ImageFilter.UnsharpMask(radius=0.8, percent=60, threshold=3))
        print_name = slug + "-300ppi.jpg"
        print_frame.save(print_dir / print_name, "JPEG", dpi=(300, 300), quality=94, subsampling=0, optimize=True)
        print(pid, im.size, files["640"]["avif_kb"], flush=True)
        return pid, {"id": pid, "slug": slug, "title": title, "alt": alt, "aspect": "16:9",
            "drop": "V2", "native_px": list(im.size), "web_widths": [640, 960, 1344],
            "print_px": [2688, 1512], "print_provenance": "resampled_2x_lanczos_from_1344x756_native",
            "print_src": "assets/plates/print/" + print_name, "source_sha256": hashlib.sha256(src.read_bytes()).hexdigest(),
            "editions": {"light": files, "dark": files}}

    with ThreadPoolExecutor(max_workers=3) as executor:
        entries = dict(executor.map(convert, enumerate(shots)))
    (PLATES_DIR / "manifest.json").write_text(
        json.dumps({"plates": dict(sorted(entries.items()))}, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--v2", type=pathlib.Path, help="Folder with V2_00 through V2_12 originals")
    ap.add_argument("--print-dir", type=pathlib.Path, help="Output directory for print derivatives, site/assets/plates/print by default")
    ap.add_argument("--src-map", help="JSON file mapping p01_dark etc. to source image paths")
    ap.add_argument("--drop", choices=sorted(DROPS), default="A", help="which drop to encode")
    args = ap.parse_args()
    if args.v2:
        return encode_v2(args.v2, args.print_dir or PLATES_DIR / "print")
    if not args.src_map:
        ap.error("--src-map is required for the original drops")
    src_map = json.loads(pathlib.Path(args.src_map).read_text(encoding="utf-8"))

    # Merge into the existing manifest. Encoding one drop must never drop
    # another drop's plates from the manifest (root cause of Drop B never
    # landing: the old script rewrote the whole file with Drop A only).
    mpath = PLATES_DIR / "manifest.json"
    manifest = json.loads(mpath.read_text(encoding="utf-8")) if mpath.exists() else {"plates": {}}
    manifest.pop("drop", None)
    manifest.setdefault("plates", {})
    for key, meta in DROPS[args.drop].items():
        entry = dict(meta)
        entry.pop("ratio", None)
        entry["drop"] = args.drop
        entry["editions"] = {}
        for theme in ("dark", "light"):
            src = pathlib.Path(src_map[f"{key}_{theme}"])
            out_dir = PLATES_DIR / theme
            res = encode_one(src, out_dir, meta["slug"], meta["ratio"], theme)
            entry["editions"][theme] = res
            print(f"{meta['id']} {theme:5s}: 640w AVIF={res['640']['avif_kb']}KB WebP={res['640']['webp_kb']}KB | "
                  f"1280w AVIF={res['1280']['avif_kb']}KB | 1920w AVIF={res['1920']['avif_kb']}KB")
        manifest["plates"][meta["id"]] = entry
    for pid, entry in manifest["plates"].items():
        entry.setdefault("drop", "A")
    manifest["plates"] = dict(sorted(manifest["plates"].items()))
    mpath.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Wrote {mpath}")


if __name__ == "__main__":
    main()
