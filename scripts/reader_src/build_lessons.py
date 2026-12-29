"""Produce the reading edition of the rig and knot chapters from the local guide."""
import json
import re
from html import escape
from pathlib import Path
from urllib.parse import urlsplit
from xml.etree import ElementTree

ROOT = Path(__file__).resolve().parents[2]
SITE = ROOT / "site"
PRINT = SITE / "rigs" / "print"
CHAPTERS = (("saltwater-rigs", "Saltwater rigs"), ("river-lake-rigs", "Freshwater rigs"), ("knots", "Knots"))
RULES = "https://wdfw.wa.gov/fishing/regulations"

# Short entry titles and a specific purpose for each lesson. The order comes
# from the chapter anchors, so a change in the catalogue sort has no effect.
ENTRIES = {
    "casting-jig-beach": ("Casting a jig from shore", "Lift the rod about six inches and watch the line as the jig flutters back down."),
    "pink-beach-rig": ("A beach jig for pink salmon", "Cast past the school or let waves work a pink marabou jig under a float."),
    "mooching-rig": ("Mooching with herring", "Pair a banana sinker with a spinning herring and work it through the water as you drift."),
    "cut-plug-herring": ("Cut-plug herring", "Make one cut on two angles, place the hooks and check the roll alongside the boat."),
    "whole-herring-spin": ("Rigging a whole herring", "Put a slight bend in a whole bait so it rolls as you pull it through the water."),
    "downrigger-trolling": ("Trolling with a downrigger", "Separate the weight cable from the fishing line and check the ball’s depth on sonar."),
    "flasher-hoochie-leader": ("A flasher and hoochie", "Match the leader to the flasher so the plastic squid darts behind it."),
    "diver-rig": ("A directional diver", "Set the dive angle, adjust the trip and send the lure out to one side of the boat."),
    "sardine-wrapped-plug": ("Wrapping a plug with sardine", "Center a thin fillet on the plug’s belly and tune the plug to dive straight."),
    "halibut-spreader-bar": ("A spreader bar for halibut", "Put the sinker on the short arm and the bait on the long arm to keep them apart."),
    "lingcod-jig-swimbait": ("Jigging a swimbait for lingcod", "Thread a soft bait onto a jighead and lift it clear of the rocks between drops."),
    "slip-bobber-river": ("The sliding river float", "Use a bobber stop to set the depth of a drifting jig or bait above the riverbed."),
    "fixed-float-river": ("The fixed river float", "Pin the float in place with rubber stops and adjust it for shallow runs."),
    "drift-corky-yarn": ("Drifting a corky and yarn", "Balance a light bouncing weight with a floating corky that lifts the hook off the rocks."),
    "plunking-winged-bobber": ("Plunking from the bank", "Anchor the sinker in a softer current and let the water turn a winged bobber."),
    "spinner-spoon-river": ("River spinners and spoons", "Cast upstream and follow the swing as the lure passes through the current."),
    "back-trolling-plugs": ("Back-trolling plugs", "Keep the plugs working downstream while the drift boat moves more slowly than the current."),
    "side-drifting": ("Side-drifting from a boat", "Cast toward the bank and let the bait travel downstream beside the boat."),
    "worm-and-bobber": ("A worm and bobber", "Set up a first fishing rod and learn when to reel in slack and lift."),
    "slip-sinker-floating-bait": ("Floating bait above the weeds", "Let a sliding sinker rest on the lake bed while the bait lifts the leader."),
    "lake-troll-wedding-ring": ("Trolling a wedding-ring spinner", "Run a small spinner behind flashing blades and use gentle turns to vary its speed."),
    "kokanee-dodger": ("A small dodger for kokanee", "A short leader carries the side-to-side motion of the dodger to the lure."),
    "sockeye-dodger-red-hook": ("A bare red hook for sockeye", "Use a short, stout leader to carry a large dodger’s swing to a bare hook."),
    "improved-clinch": ("Improved clinch knot", "Tie a hook, lure or swivel to monofilament with five turns and a final tuck."),
    "palomar": ("Palomar knot", "Double the line and pass a loop over the whole hook. This knot works well with braid."),
    "uni": ("Uni knot", "Make a sliding barrel of wraps and draw it down to a hook or swivel."),
    "double-uni": ("Double uni knot", "Join the main line to a leader with two opposing knots that slide together."),
    "albright": ("Albright knot", "Wrap thin braid around a doubled leader to make a slim connection."),
    "snell": ("Snell knot", "Tie the leader along the hook shank so the line pulls straight."),
    "snell-tandem": ("Tandem snell for herring", "Set the gap between two snelled hooks to match the length of the bait."),
    "egg-loop": ("Egg loop", "Build a sliding loop into a snell to hold roe, shrimp or yarn against the hook."),
    "dropper-loop": ("Dropper loop", "Form a side loop in the middle of the line to carry a sinker."),
    "surgeons-loop": ("Surgeon’s loop", "Double the line and make a second pass to form an end loop for a leader or snap."),
}

# The chapter outlines have older variants. The current Field Book controls
# hook preparation and the downrigger connection. Omit conflicting diagrams.
OMIT = {
    "downrigger-trolling": {0, 2, 3, 4},
    "slip-sinker-floating-bait": {0, 3, 4},
    "casting-jig-beach": {1},
    "pink-beach-rig": {1},
}
TANDEM = {"mooching-rig", "cut-plug-herring", "whole-herring-spin", "flasher-hoochie-leader",
          "kokanee-dodger", "snell-tandem"}
PARTS = {
    ("downrigger-trolling", "Downrigger + wire cable"): ("Cable and snubber", "The cable runs through a snubber to the ball’s top eye."),
    ("downrigger-trolling", "Release clip"): ("Release clip", "A short tether joins the clip to the rear fin eye. The clip holds the rod line."),
    ("slip-sinker-floating-bait", "Small treble"): ("Single factory-barbless hook", "The floating bait covers the hook."),
    ("casting-jig-beach", "Single barbless hook"): ("Single factory-barbless hook", "Use a 1/0 or 2/0 hook."),
    ("spinner-spoon-river", "Single siwash hook"): ("Single factory-barbless Siwash hook", "Use a 1/0 or 2/0 hook."),
    ("sardine-wrapped-plug", "Hooks"): ("Hooks", "Fit single factory-barbless hooks and check the permitted number."),
}
STEPS = {
    ("casting-jig-beach", 1): "Fit the jig with a single factory-barbless hook in size 1/0 or 2/0.",
    ("pink-beach-rig", 1): "Rig a small pink jig with a single factory-barbless hook. Cast past the school and retrieve the jig through the fish.",
    ("downrigger-trolling", 2): "Place the fishing line in the release clip on the short tether from the ball’s rear fin eye.",
    ("downrigger-trolling", 3): "Lower the ball and check its depth on sonar. The counter measures cable paid out. Put the rod in the holder and reel up slack until the line is tight to the clip.",
    ("slip-sinker-floating-bait", 3): "Tie a 2–3 ft light leader to the swivel and a single factory-barbless hook to the other end.",
    ("slip-sinker-floating-bait", 4): "Mold a small ball of floating dough bait around the hook.",
    ("spinner-spoon-river", 1): "Fit the lure with a single factory-barbless Siwash hook in size 1/0 or 2/0.",
    ("lingcod-jig-swimbait", 2): "Where the hook count permits it, you can loop a single factory-barbless assist hook through the jig’s eye so it rides above the bait.",
}

# Retain the catalogue's source numbering and concentrate on the checks that
# help a reader catch a mistake or change their presentation on the water.
PRACTICE = {
    "casting-jig-beach": (1, 3), "pink-beach-rig": (1, 5), "mooching-rig": (3, 6),
    "cut-plug-herring": (4, 6), "downrigger-trolling": (2, 4), "fixed-float-river": (2, 4),
    "flasher-hoochie-leader": (2, 3), "halibut-spreader-bar": (1, 3), "kokanee-dodger": (2, 4),
    "lingcod-jig-swimbait": (5, 6), "plunking-winged-bobber": (2, 4),
    "slip-sinker-floating-bait": (1, 2), "sockeye-dodger-red-hook": (1, 4),
    "improved-clinch": (1, 2), "palomar": (2, 3), "albright": (1, 2), "dropper-loop": (1, 3),
    "snell-tandem": (1, 3), "uni": (2, 3), "double-uni": (1, 3),
}


def prose(value):
    value = " ".join(value.split()).replace(";", ".")
    value = re.sub(r"\. ([a-z])", lambda m: ". " + m[1].upper(), value)
    value = value.replace("Angler consensus: ", "").replace(" (generic)", "").replace("a generic ", "a ")
    value = value.replace("generic ", "").replace("single barbless", "single factory-barbless")
    value = value.replace(" (see the cut-plug herring guide)", "")
    value = value.replace("barbless octopus", "factory-barbless octopus")
    value = re.sub(r" *\(see the flasher \+ hoochie chart\)", "", value)
    return escape(value, quote=False)


def illustration(key, number, label, caption):
    if number in OMIT.get(key, set()):
        return ""
    stem = key + ("-" + str(number) if number else "")
    image = PRINT / (stem + ".svg")
    root = ElementTree.parse(image).getroot()
    _, _, w, h = root.attrib["viewBox"].split()
    if any(node.tag.rsplit("}", 1)[-1] in {"script", "foreignObject"} for node in root.iter()):
        raise ValueError(f"Unexpected markup in {image.name}")
    alt = label + (f", step {number}" if number else ", labeled diagram")
    return (f'<figure class="lesson-figure"><img src="./rigs/print/{image.name}" '
            f'width="{int(float(w))}" height="{int(float(h))}" alt="{escape(alt)}" '
            f'loading="lazy" decoding="async"><figcaption>{caption}</figcaption></figure>')


def link(url, title):
    if urlsplit(url).scheme != "https" or not urlsplit(url).hostname:
        raise ValueError(f"Expected an https source for {title}")
    return f'<a href="{escape(url)}" target="_blank" rel="noopener noreferrer">{escape(title, quote=False)}</a>'


def lesson(item, part):
    key = item["id"]
    title, deck = ENTRIES[key]
    knot = part == "Knots"
    body = []
    if not knot:
        species = ", ".join("Chinook" if name.lower() == "chinook" else name for name in item["for"])
        body.append(f'<p class="lesson-meta">{escape(species[0].upper() + species[1:])} · {escape(item["level"].capitalize())}</p>')
    if key in TANDEM:
        body.append("<p><strong>Check the hook count first.</strong> This method uses two single factory-barbless hooks. Use it only where the rules for your water and species permit both hooks.</p>")
    elif not knot or key in {"snell", "egg-loop"}:
        body.append("<p>Use single factory-barbless hooks. Check the rules for your water and species before choosing hooks or bait.</p>")
    if key == "downrigger-trolling":
        body.append("<p><strong>Trace both lines before setting out.</strong> Run the downrigger cable through a snubber to the ball’s top eye. Attach the release clip on a separate short tether to the rear fin eye.</p>")
    if knot:
        body.append("<p>The <strong>tag end</strong> is the short end you tie with. The <strong>standing line</strong> runs back toward the reel.</p>")
    overview = illustration(key, 0, title, "The finished knot" if knot else "The complete setup · Diagram not to scale")
    if overview:
        body.append(overview)
    body.append("<h3>" + ("Parts of the knot" if knot else "Tackle and setup") + '</h3><ul class="lesson-parts">')
    for row in item["parts"]:
        name, note = PARTS.get((key, row["name"]), (row["name"], row["note"]))
        body.append(f"<li><strong>{prose(name)}</strong> — {prose(note)}</li>")
    body.append("</ul>")
    body.append("<h3>" + ("Tie the knot" if knot else "Step by step") + '</h3><ol class="lesson-steps">')
    for number, row in enumerate(item["steps"], 1):
        if row["n"] != number:
            raise ValueError(f"Out-of-order step in {key}")
        text = prose(STEPS.get((key, number), row["text"]))
        figure = illustration(key, number, title, text)
        body.append("<li>" + (figure or f"<p>{text}</p>") + "</li>")
    body.append("</ol>")
    notes = []
    for index in PRACTICE.get(key, (1, 2)):
        if index > len(item["tips"]):
            continue
        tip = item["tips"][index - 1]
        if re.search(r"treble|pinch.*barb|illegal|mandatory|daily limit|check WDFW|rules vary|emergency rule", tip["text"], re.I):
            continue
        notes.append(f'<li>{prose(tip["text"])} <sup>[{int(tip["source"])}]</sup></li>')
    if notes:
        body.append("<h3>" + ("Tying tips" if knot else "On the water") + "</h3><ul>" + "".join(notes) + "</ul>")
    if key == "halibut-spreader-bar":
        body.append("<p><strong>Picking a time to drift.</strong> For halibut, look for a long, flat stretch near zero on the local current graph and a small swing between high and low tide. With less current pulling on the line, it’s easier to keep your weight on the bottom. Tide height alone can’t tell you current speed, and weak flow never guarantees a bite. "
                    + link("https://www.adfg.alaska.gov/static/fishing/pdfs/sport/byarea/southeast/sitka_guide.pdf#page=17",
                           "Alaska Fish and Game on halibut technique (PDF)") + "</p>")
    if knot:
        body.append("<p>Wet the wraps, draw them tight and test the knot with a firm pull before fishing.</p>")
    body.append('<h3>Sources</h3><ol class="lesson-sources">')
    for source in item["sources"]:
        body.append(f'<li value="{int(source["n"])}">{link(source["url"], source["title"])}</li>')
    body.append("</ol>")
    if not knot or key in TANDEM:
        body.append("<p>Before heading out, check the " + link(RULES, "Washington sport fishing rules") + " for your water and date.</p>")
    return dict(id=key, part=part, title=title, deck=deck, body="\n".join(body))


def lessons():
    """Return the book's rig and knot lessons without writing files."""
    items = json.loads((SITE / "data/rigs.json").read_text(encoding="utf-8"))["items"]
    by_id = {row["id"]: row for row in items}
    entries = []
    for filename, part in CHAPTERS:
        text = (ROOT / "book" / (filename + ".md")).read_text(encoding="utf-8")
        ids = re.findall(r'<a id="([a-z0-9-]+)"></a>', text)
        headings = [row.strip() for row in re.findall(r"^### (.+)$", text, re.M)]
        if len([key for key in ids if key in by_id]) != len(headings):
            named = {i["name"]: i["id"] for i in items}
            ids = [named[heading] for heading in headings]
        entries.extend(lesson(by_id[key], part) for key in ids if key in by_id)
    if len(entries) != len(items) or {row["id"] for row in entries} != set(by_id):
        raise ValueError("The rig catalogue and chapter order disagree")
    return entries


if __name__ == "__main__":
    collection = lessons()
    print(len(collection), "lessons,", sum(row["body"].count("<img ") for row in collection), "illustrations")
