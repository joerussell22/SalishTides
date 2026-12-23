"""Build book/river-lake-rigs.md (beginner chapter) from data/rigs/<id>.json + short intros below."""
import json, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "book" / "river-lake-rigs.md"

RIVER = ["slip-bobber-river", "fixed-float-river", "drift-corky-yarn", "plunking-winged-bobber",
         "spinner-spoon-river", "back-trolling-plugs", "side-drifting"]
LAKE = ["worm-and-bobber", "slip-sinker-floating-bait", "lake-troll-wedding-ring", "kokanee-dodger",
        "sockeye-dodger-red-hook"]

WHEN = {
    "slip-bobber-river": "Use it in slow-to-medium runs and deep holes where salmon or steelhead rest. It is the most forgiving river rig: the float shows you exactly where your bait is, and it rarely snags once the depth is right.",
    "fixed-float-river": "Use it in shallow runs and small streams where the water is not much deeper than your rod is long. Fewer parts than a slip float, but changing depth means sliding the float.",
    "drift-corky-yarn": "Use it in steady, walking-speed runs with a cobble bottom. You feel the lead tick along; the corky keeps the hook riding just above the rocks.",
    "plunking-winged-bobber": "Use it from the bank when the river is high and colored and fish may pass close to the bank. You sit, the rig works, you watch the rod tip.",
    "spinner-spoon-river": "Use it for coho and pinks that are moving or resting in soft water. Nothing to bait, easy to carry, and you are always casting.",
    "back-trolling-plugs": "Use it from a drift boat in runs and tail-outs. The boat holds the plugs in front of the fish, and the wobble draws strikes.",
    "side-drifting": "Use it from a boat on bigger rivers. It lets you drift a bait naturally along a long stretch of bank. Learn it after you are comfortable drift fishing from shore.",
    "worm-and-bobber": "The first rig for any kid, at any stocked lake or pond. Simple, cheap and very visual.",
    "slip-sinker-floating-bait": "The go-to bank rig for freshly stocked lake trout. Cast, set the rod down and wait.",
    "lake-troll-wedding-ring": "Use it from a small boat when trout are spread out. You cover water while the flashing blades draw fish to the little spinner.",
    "kokanee-dodger": "Use it for kokanee in summer lakes. Go slow, find the depth, bait lightly.",
    "sockeye-dodger-red-hook": "Use it for sockeye in the few lakes and rivers that open for them. It looks too plain to work, and that is the trick: the dodger does the work.",
}

KNOT_NAMES = {"improved-clinch": "improved clinch", "egg-loop": "egg loop", "palomar": "Palomar", "uni": "uni",
              "snell-tandem": "tandem snell", "snell": "snell"}


def rig_section(d, level=3):
    h = "#" * level
    lines = [f"{h} {d['name']}", "", f"*{d['one_line']}*", "", f"**When to use it.** {WHEN[d['id']]}", "",
             f"![{d['name']}: labeled diagram](../site/{d['diagram']})", "",
             "**What you need**", ""]
    for p in d["parts"]:
        lines.append(f"- **{p['name']}**: {p['note']}")
    lines += ["", "**How to rig and fish it**", ""]
    for st in d["steps"]:
        lines.append(f"{st['n']}. {st['text']}")
        lines.append("")
        lines.append(f"   ![Step {st['n']}](../site/{st['svg']})")
        lines.append("")
    if d["knots"]:
        kn = ", ".join(KNOT_NAMES.get(k, k) for k in d["knots"])
        lines += [f"**Knots:** {kn} (see the Knots chapter).", ""]
    lines += ["**Tips**", ""]
    for t in d["tips"]:
        lines.append(f"- {t['text']} [{t['source']}]")
    lines += ["", "<details><summary>Sources</summary>", ""]
    for s in d["sources"]:
        lines.append(f"{s['n']}. [{s['title']}]({s['url']}) ({s['kind']}, checked {s['as_of']})")
    lines += ["", "</details>", "", "---", ""]
    return lines


def main():
    rigs = {i: json.loads((ROOT / "data" / "rigs" / f"{i}.json").read_text()) for i in RIVER + LAKE}
    L = ["# River and lake rigs", "",
         "This chapter shows you how to build and fish twelve freshwater rigs, from a kid's worm and bobber to back-trolling plugs from a drift boat. "
         "Every rig has one big labeled drawing, then small step drawings in the order you tie it.", "",
         "## How to read the drawings", "",
         "- **White** is your line and tackle. **Orange** marks the part you just added, the part that moves, or the thing to watch.",
         "- The **green dashed line** is the water surface. Green arrows show the **current**: in rivers it runs left to right (downstream).",
         "- The gray bumpy line is the **bottom**. In rivers that means rocks, so most rigs are set to ride just above it.",
         "- Drawings are not to scale. A 5 ft leader and a 1 in bead can't both be drawn true size.", "",
         "**Printing on white paper.** The drawings in this chapter are drawn for the app's dark screen. Print-ready versions, dark lines on white, live in `site/rigs/print/` under the same file names (for example `site/rigs/print/uni-2.svg`). Use those for the printed book. `python3 scripts/make_print_svgs.py` rebuilds them after any drawing changes.", "",
         "## Which rig should I use?", "",
         "| Where you are | What you're after | Start with |", "|---|---|---|",
         "| River bank, slow or deep water | Coho, pinks, chum, steelhead | Slip bobber, or fixed float in shallow water |",
         "| River bank, steady run | Steelhead, salmon | Drift fishing with corky and yarn |",
         "| River bank, high muddy water | Steelhead, Chinook | Plunking with a winged bobber |",
         "| River bank, any water | Coho, pinks | Spinner or spoon |",
         "| Drift boat or sled | Steelhead, salmon | Back-trolling plugs, side-drifting |",
         "| Lake bank or dock, with kids | Stocked trout | Worm and bobber |",
         "| Lake bank | Stocked trout | Slip-sinker floating bait |",
         "| Lake, small boat | Trout | Lake troll and wedding ring |",
         "| Lake, small boat, summer | Kokanee | Kokanee dodger rig |",
         "| Lake or big river, boat | Sockeye | Dodger and bare red hook |", "",
         "> **Rules first.** Seasons, limits, hook rules (barbless, single-point) and bait rules change by water and by year, and many salmon and sockeye fisheries open by emergency rule. "
         "Check the [WDFW sport fishing rules](https://wdfw.wa.gov/fishing/regulations) before every trip. Nothing in this chapter replaces them.", "",
         "## Part 1: Rivers", "",
         "River fish face upstream into the current and wait for food to come to them. Almost every river method does the same thing: "
         "it puts a bait or lure in front of a fish at the right depth, moving at (or a little slower than) the speed of the water near the bottom. "
         "The current near the top is faster than the current near the rocks, which is why floats, drift rigs and plugs all fight to keep the bait low and slow.", ""]
    for i in RIVER:
        L += rig_section(rigs[i])
    L += ["## Part 2: Lakes", "",
          "Lake fish don't have current to bring them food, so they cruise. Find the right **depth** and you find the fish. "
          "In lowland lakes spring and fall are best; in summer trout go deeper, where the water is cooler, and kokanee drop deeper on bright days. "
          "From the bank you let the fish come to you; from a boat you troll to cover water.", ""]
    for i in LAKE:
        L += rig_section(rigs[i])
    L += ["*All drawings are original SalishTides art. Generic shapes stand in for brand-name lures (a \"winged bobber\", a \"plug\", a \"dodger\", a \"lake troll\").*", ""]
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text("\n".join(L))
    print("wrote", OUT)


if __name__ == "__main__":
    main()
