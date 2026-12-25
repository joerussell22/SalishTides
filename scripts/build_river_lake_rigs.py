"""Write data/rigs/<id>.json for the river + lake rigs (drawings: scripts/draw_river_lake_rigs.py).

Facts come only from the listed sources (checked 2026-12-23). Forum advice is labeled "angler consensus".
Seasons, limits and gear rules change: tips point to WDFW rules rather than stating them.
"""
import json, pathlib, sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from claimcheck import keep_claims  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "rigs"
AS_OF = "2026-12-23"

SRC = {
    "wdfw_fw": ("WDFW: Freshwater salmon fishing (drift, float, plunking, trolling basics)",
                "https://wdfw.wa.gov/fishing/basics/salmon/freshwater", "agency"),
    "wdfw_how": ("WDFW: How to catch salmon in freshwater (older page; plunking lures, drifting spinners)",
                 "https://wdfw.wa.gov/fishing/salmon/howtocatch/freshwater.html", "agency"),
    "wdfw_regs": ("WDFW: Sport fishing rules (seasons, limits, hook and bait rules)",
                  "https://wdfw.wa.gov/fishing/regulations", "agency"),
    "wdfw_trout": ("WDFW: Trout (where trout hold in lakes and rivers)", "https://wdfw.wa.gov/node/22108", "agency"),
    "leeroy_float": ("Leeroy's Ramblings: Bobber / float fishing for salmon and steelhead",
                     "https://www.leeroysramblings.com/bobber_float_fishing.html", "guide"),
    "nwfr_stocker": ("Northwest Fishing Reports: Stocker trout fishing 101",
                     "https://www.northwestfishingreports.com/Articles/Details/1002", "magazine"),
    "odfw_trout": ("MyODFW (Oregon Dept. of Fish & Wildlife): How to fish for trout",
                   "https://myodfw.com/articles/how-fish-trout", "agency"),
    "nwfr_plug": ("Northwest Fishing Reports: Basic plug fishing for steelhead",
                  "https://northwestfishingreports.com/Articles/Details/568", "magazine"),
    "nwfr_side": ("Northwest Fishing Reports: Steelhead side drifting 101",
                  "https://northwestfishingreports.com/Articles/Details/725", "magazine"),
    "nwfr_pink": ("Northwest Fishing Reports: Pink salmon river techniques",
                  "https://www.northwestfishingreports.com/Articles/Details/1078", "magazine"),
    "nwfr_coho": ("Northwest Fishing Reports: Coho river fishing primer",
                  "https://northwestfishingreports.com/Articles/Details/691", "magazine"),
    "nwfr_troll": ("Northwest Fishing Reports: Trolling tactics for trout and kokanee",
                   "https://northwestfishingreports.com/Articles/Details/813", "magazine"),
    "nwfr_laketroll": ("Northwest Fishing Reports: Lake trolling trout techniques",
                       "https://northwestfishingreports.com/Articles/Details/92", "magazine"),
    "mack_kok": ("Mack's Lure: Kokanee fishing 101, learn the basics",
                 "https://mackslure.com/blogs/mack-attack/kokanee-fishing-101-learn-the-basics", "maker"),
    "mack_wr": ("Mack's Lure: Wedding Ring spinner series product guide",
                "https://mackslure.com/blogs/fishing-tips-by-product/wedding-ring-spinner-series-product-guide", "maker"),
    "mack_baker": ("Mack's Lure: Baker Lake sockeye", "https://mackslure.com/blogs/mack-attack/baker-lake-sockeye", "maker"),
    "nwfr_sock": ("Northwest Fishing Reports: Sockeye Washington 101",
                  "https://northwestfishingreports.com/Articles/Details/540", "magazine"),
    "nwfr_colsock": ("Northwest Fishing Reports: Columbia River sockeye techniques",
                     "https://northwestfishingreports.com/Articles/Details/808", "magazine"),
    "jd_plunk": ("Fish With JD: How to plunk for steelhead", "https://fishwithjd.com/2017/01/06/how-to-plunk-for-steelhead", "guide"),
    "off_plunk": ("Oregon Fishing Forum: Bank plunking for salmon and steelhead (thread)",
                  "https://www.oregonfishingforum.com/threads/bank-plunking-for-salmon-and-steelhead.7814/", "forum"),
}


def make(rid, name, kind, for_, water, level, one_line, parts, steps_text, tips, knots, src_keys):
    srcs = [{"n": i + 1, "title": SRC[k][0], "url": SRC[k][1], "kind": SRC[k][2], "as_of": AS_OF}
            for i, k in enumerate(src_keys)]
    num = {k: i + 1 for i, k in enumerate(src_keys)}
    steps = [{"n": i + 1, "text": t, "svg": f"rigs/{rid}-{i+1}.svg"} for i, t in enumerate(steps_text)]
    for i, (t, k) in enumerate(tips):
        if SRC[k][2] == "forum":
            assert "angler consensus" in t.lower(), (rid, t)
    d = {
        "id": rid, "kind": kind, "name": name, "for": for_, "water": water, "level": level, "one_line": one_line,
        "parts": [{"name": n, "note": note} for n, note in parts],
        "diagram": f"rigs/{rid}.svg", "steps": steps,
        "tips": [{"text": t, "source": num[k]} for t, k in tips],
        "knots": knots, "sources": srcs,
    }
    keep_claims(d, OUT / f"{rid}.json")
    (OUT / f"{rid}.json").write_text(json.dumps(d, indent=2, ensure_ascii=False) + "\n")
    return d


RIGS = []

RIGS.append(make(
    "slip-bobber-river", "Slip bobber (float) rig for rivers", "rig", ["coho", "chinook", "pink", "chum", "steelhead"],
    ["river"], "beginner",
    "A float that slides on your line holds a jig or bait at a depth you choose, just above the river bottom.",
    [("Bobber stop", "Small knot or rubber stop on the main line. Slide it to set how deep the bait rides."),
     ("Bead", "Sits between the stop and the float so the stop can't pull into the float."),
     ("Slip float", "The line runs through it, so you can fish deeper than your rod is long."),
     ("Sliding weight", "A small sliding weight or a few split shot to stand the float up and sink the bait."),
     ("Swivel", "Joins main line to leader and stops line twist."),
     ("Leader 12–24 in", "Lighter than the main line, so a snag costs you only the leader."),
     ("Jig", "Marabou jig, or bait such as an egg cluster or sand shrimp on a hook."),
     ("River bottom", "Keep the bait 1–2 ft above it once the sun is on the water.")],
    ["Tie a bobber stop onto the main line and slide on a bead.",
     "Thread the slip float onto the line under the bead.",
     "Slide on the weight (or pinch on split shot), then a second bead to protect the knot.",
     "Tie the main line to a swivel with an improved clinch knot.",
     "Tie on 12–24 in of lighter leader, then a jig, or a hook with an egg cluster.",
     "Set depth: find the bottom, then slide the stop down until the bait rides 1–2 ft above it. Shorten 6 in at a time if you snag.",
     "Cast upstream of the fish. Let the float drift with the current, mend slack line upstream, and set the hook when the float dips."],
    [("Use a sliding float, a swivel and a 12–24 in leader on a 10–12 ft rod. Set the bobber stop for depth.", "wdfw_fw"),
     ("Early in the morning fish may hold higher; once the sun hits the water, set the bait within a foot of the bottom.", "wdfw_fw"),
     ("Salmon eggs are the top bait; sand shrimp work for Chinook. Marabou jigs work for pinks or in low, clear water.", "wdfw_fw"),
     ("Mend line in current so a hookset reaches the fish.", "wdfw_fw"),
     ("To find depth: touch bottom, reel up, then shorten in 6 in steps. Keep jigs 12–18 in off the bottom.", "leeroy_float"),
     ("Make the leader lighter than the main line so a snag only costs the leader.", "leeroy_float"),
     ("Chinook often just nibble the float down. Let it go all the way under before you set; coho usually bite hard.", "leeroy_float"),
     ("Seasons, limits and bait rules differ by river and change often. Check WDFW rules before you go.", "wdfw_regs")],
    ["improved-clinch", "egg-loop"],
    ["wdfw_fw", "leeroy_float", "wdfw_regs"]))

RIGS.append(make(
    "fixed-float-river", "Fixed float rig for rivers", "rig", ["coho", "pink", "chum", "steelhead"], ["river"], "beginner",
    "A float pinned to the line with rubbers: simple and quick in shallow runs.",
    [("Rubber float stops", "Short rubber sleeves pin the float in place on the line."),
     ("Fixed float", "Stays where you put it; slide it along the line to change depth."),
     ("Split shot", "Spread a few shot down the line to sink the bait."),
     ("Swivel", "Joins main line to leader."),
     ("Leader 18–24 in", "Lighter than the main line."),
     ("Hook + bait", "Egg cluster, sand shrimp or a small jig.")],
    ["Thread the line through the float and pin it with the rubber stops.",
     "Pinch on a few split shot, spread down the line below the float.",
     "Tie on a swivel, an 18–24 in leader and your hook and bait.",
     "Slide the float up the line to fish deeper, down to fish shallower, until the bait rides just off the bottom."],
    [("A fixed float is attached at a set spot on the line, so changing depth means moving or re-rigging it. In deep holes a slip float is easier.", "leeroy_float"),
     ("For jigs, place a couple of size 3 split shot near the swivel. For worms, spread split shot along the leader.", "leeroy_float"),
     ("Jig and worm leaders run 18–24 in below the swivel.", "leeroy_float"),
     ("The float should stand straight up with little slack belly in the line. When it pulls under, reel up slack and set the hook.", "leeroy_float"),
     ("Salmon eggs are the top float bait; marabou jigs work for pinks or in low, clear water.", "wdfw_fw"),
     ("Check WDFW rules for the river you fish.", "wdfw_regs")],
    ["improved-clinch"],
    ["leeroy_float", "wdfw_fw", "wdfw_regs"]))

RIGS.append(make(
    "drift-corky-yarn", "Drift fishing with corky and yarn", "rig", ["steelhead", "coho", "chinook", "pink"], ["river"], "intermediate",
    "A light lead bounces along the bottom while a corky and yarn float the hook just above it.",
    [("Mainline", "8½–9 ft rod rated for 15–30 lb line."),
     ("Sliding snap", "A snap swivel that slides on the main line and carries the weight."),
     ("Rubber tubing", "Short piece on the snap that grips the pencil lead."),
     ("Pencil lead", "Or a slinky. Just enough to tick bottom now and then."),
     ("Bead", "Keeps the snap off the knot."),
     ("Barrel swivel", "Joins main line to leader."),
     ("Leader 12–48 in", "Runs downstream from the swivel to the hook."),
     ("Corky", "A floating drift bobber that lifts the hook off the rocks."),
     ("Hook + yarn", "Single hook with an egg loop; a tuft of yarn pinched in the loop (bait optional where legal).")],
    ["Slide a snap swivel and a bead onto the main line, then tie on a barrel swivel.",
     "Tie a 12–48 in leader to the swivel and snell a single hook to the other end with an egg-loop knot.",
     "Slide a corky down the leader to the hook, then pinch a tuft of yarn in the egg loop.",
     "Push a pencil lead into rubber tubing on the snap (or clip on a slinky).",
     "Cast upstream at 30–45°, let the rig bounce along the bottom, and fish it until it is 30–45° downstream."],
    [("Drift rig: a 12–48 in leader to a single hook with an egg loop, a corky above the hook and yarn on the hook.", "wdfw_fw"),
     ("For weight, push the snap swivel through ¾ in rubber tubing with a pencil lead, or use a slinky.", "wdfw_fw"),
     ("Cast upstream at a 30–45° angle and let the bait bounce until it is 30–45° downstream.", "wdfw_fw"),
     ("Use 20–25 lb line for Chinook and 10–15 lb for pinks. Roe and sand shrimp are the most popular baits.", "wdfw_fw"),
     ("Use just enough weight to feel the gear tap bottom every 3 to 5 seconds.", "nwfr_side"),
     ("Check WDFW rules: some waters limit bait or hook types.", "wdfw_regs")],
    ["improved-clinch", "egg-loop"],
    ["wdfw_fw", "nwfr_side", "wdfw_regs"]))

RIGS.append(make(
    "plunking-winged-bobber", "Plunking rig with a winged bobber", "rig", ["steelhead", "chinook", "coho", "sockeye"], ["river"], "beginner",
    "Cast from the bank, let a heavy sinker hold bottom, and let a spinning winged bobber work in the current while you wait.",
    [("Rod in a sand-spike holder", "Set the rod in a holder and watch the tip for a bite."),
     ("Mainline 15–25 lb", "Heavy enough to hold a big sinker in fast water."),
     ("Sinker slider", "A sleeve with a clip that slides on the main line."),
     ("Pyramid sinker", "4–8 oz, enough to hold bottom in the current."),
     ("Bead", "Cushions the knot."),
     ("Swivel", "Stops the line from sliding off and joins the leader."),
     ("Leader 1–3 ft", "The current lifts it downstream off the bottom."),
     ("Winged bobber", "A generic spinning, floating 'wing' bobber that adds color and lift."),
     ("Hook + yarn", "Single hook with yarn, eggs or sand shrimp.")],
    ["Thread a sinker slider and a bead onto the main line, then tie on a swivel.",
     "Tie a 1–3 ft leader: a bead, the winged bobber, then a hook with yarn or bait.",
     "Clip a 4–8 oz pyramid sinker to the slider.",
     "Cast a short way into soft water on an inside bend, set the rod in a holder and watch the tip."],
    [("Active lures such as winged bobbers, spoons, spinners or Kwikfish are often used when plunking in current, from shore or an anchored boat.", "wdfw_how"),
     ("Plunk lower river sections, inside bends and the soft edge on the shallow side. Short casts are enough; fish may pass right at your feet.", "jd_plunk"),
     ("Plunking is best in the days after high water peaks, as the river drops.", "jd_plunk"),
     ("Use roe or sand shrimp, set the rod in a sand-spike holder, and keep watching the rod tip.", "jd_plunk"),
     ("Angler consensus: a sliding sinker of about 4–8 oz, a 1–3 ft leader of 15–25 lb, and a bead or two above the winged bobber.", "off_plunk"),
     ("Check WDFW rules for the river and season before you plunk.", "wdfw_regs")],
    ["improved-clinch", "egg-loop"],
    ["wdfw_how", "jd_plunk", "off_plunk", "wdfw_regs"]))

RIGS.append(make(
    "back-trolling-plugs", "Back-trolling plugs from a drift boat", "rig", ["steelhead", "chinook", "coho"], ["river"], "intermediate",
    "Hold the boat against the current while diving plugs wobble downstream in front of the fish.",
    [("Rod in holder", "7½–8½ ft rod in a holder at the downstream end of the boat."),
     ("Distance marker", "A bobber stop on the main line so every rod lets out the same length."),
     ("Mainline", "30 lb braid lets plugs dive deeper than mono."),
     ("Bead-chain swivel", "Stops line twist."),
     ("Leader ~5 ft", "25 lb fluorocarbon."),
     ("Duo-lock snap", "Lets the plug swing freely and changes fast."),
     ("Plug", "A generic wobbling diving plug (banana or deep-lip style)."),
     ("Diving lip", "The bill at the nose that drives the plug down.")],
    ["Tie a bead-chain swivel to the braid main line.",
     "Add about 5 ft of fluorocarbon leader with a duo-lock snap on the end.",
     "Clip on the plug.",
     "Let out 40–50 ft of line until the bobber-stop marker reaches the rod tip, so every plug runs the same distance back.",
     "Row against the current so the boat slips down the run slower than the water, walking a 'wall' of plugs toward the fish."],
    [("Run plugs about 40–50 ft back, equal on every rod, to form a 'wall'. A bobber stop on the main line marks the distance.", "nwfr_plug"),
     ("Deep-lip plugs dive deep even when small; banana-style plugs run shallower. Use smaller plugs in low, clear water and bigger ones in high, colored water.", "nwfr_plug"),
     ("Braid (about 30 lb) lets plugs dive deeper than mono. A 5 ft 25 lb fluorocarbon leader to a duo-lock snap with a bead-chain swivel works well.", "nwfr_plug"),
     ("The bite: the rod dips, pops back up, then buries. That's a fish. Reel slowly and lower the rod tip as the plug breaks the surface.", "nwfr_plug"),
     ("For Chinook, WDFW describes fishing Kwikfish-style plugs wrapped with sardine: K13–K16 sizes on 40–60 lb main line and a 4–6 ft leader.", "wdfw_fw"),
     ("Check WDFW rules on hooks for the river you fish.", "wdfw_regs")],
    ["improved-clinch", "palomar"],
    ["nwfr_plug", "wdfw_fw", "wdfw_regs"]))

RIGS.append(make(
    "spinner-spoon-river", "Spinners and spoons for river coho and pinks", "rig", ["coho", "pink"], ["river"], "beginner",
    "Cast a spinner or spoon upstream, let it sink, and reel slowly as the current swings it past the fish.",
    [("Mainline", "About 15 lb on a light to medium rod."),
     ("Swivel", "Stops a spinning lure from twisting your line."),
     ("Blade", "Spins and sends a thump you can feel."),
     ("Body", "Beads or a weighted body that keeps the lure down."),
     ("Single siwash hook", "1/0–2/0 single hook in place of a treble."),
     ("Spoon", "A curved metal blade that wobbles side to side."),
     ("Split ring", "Joins hook and line to the spoon.")],
    ["Swap any treble hook for a single siwash hook (1/0 or 2/0).",
     "Tie on a small swivel and short leader ahead of the lure.",
     "Cast about 45° upstream and count it down as it sinks.",
     "Reel slowly as the current swings it downstream. Reel just fast enough to feel the blade thump."],
    [("3/8–5/8 oz spinners and spoons work well in local rivers. Replace trebles with siwash hooks, 1/0 or 2/0.", "nwfr_pink"),
     ("Cast upstream 45°, let the spoon sink to depth, and reel slowly; the right speed is when you feel it thumping.", "nwfr_pink"),
     ("For coho, a small spoon in pinks and reds is a good start. If the current is fast, reel slow; if it is slow, reel faster.", "nwfr_coho"),
     ("Coho hold in 'frog water' with little current: behind points, back eddies, inside bends and around wood and boulders.", "nwfr_coho"),
     ("WDFW suggests thin spoons on about 15 lb line: ½–1½ in for pinks and 2–3 in for coho.", "wdfw_fw"),
     ("Hook and treble rules vary by water. Check WDFW rules before you fish.", "wdfw_regs")],
    ["improved-clinch", "palomar"],
    ["nwfr_pink", "nwfr_coho", "wdfw_fw", "wdfw_regs"]))

RIGS.append(make(
    "side-drifting", "Side-drifting (concept)", "rig", ["steelhead", "coho"], ["river"], "intermediate",
    "From a boat drifting downstream, cast toward the bank and let your baits drift right along with the boat.",
    [("Boat", "Drifts sideways down the run with the current."),
     ("Kicker motor", "In gear at low throttle, just enough to slow the boat."),
     ("Cast ~45° upstream", "Toward the bank, seams and structure."),
     ("10 lb hi-vis mainline", "On a long, light spinning rod, so you can see the drift."),
     ("Pencil lead", "Just enough to tap bottom every 3–5 seconds."),
     ("Leader", "Pre-tie plenty; you will lose some."),
     ("Yarnie or roe", "Yarn ball, or a dime-size bit of roe.")],
    ["Pre-tie lots of leaders with yarnies or roe rigs before the trip.",
     "Cast about 45° upstream, close to the bank, and take up slack right away.",
     "Use just enough pencil lead to feel it tap bottom every 3–5 seconds.",
     "Hold the rod at 10 o'clock and watch the tip. If it loads up, set the hook."],
    [("The boat holds upstream on the kicker at minimal throttle, just enough to slow it so the gear drifts with it.", "nwfr_side"),
     ("Cast at roughly a 45° angle upstream, very close to the shoreline or along seams and structure.", "nwfr_side"),
     ("Use 3/16 in pencil lead cut to length: just enough to feel it tap bottom every 3 to 5 seconds.", "nwfr_side"),
     ("Take up slack as soon as the gear lands; slack lets the weight settle and snag. Recast if the line drifts too far up or down.", "nwfr_side"),
     ("The bite is often seen more than felt: the rod tip loads up as the lure stops while the boat keeps drifting. Treat everything as a fish.", "nwfr_side"),
     ("Boat and motor rules vary by river. Check WDFW rules.", "wdfw_regs")],
    ["improved-clinch", "egg-loop"],
    ["nwfr_side", "wdfw_regs"]))

RIGS.append(make(
    "slip-sinker-floating-bait", "Slip-sinker floating bait rig for lake trout", "rig", ["trout"], ["lake"], "beginner",
    "A sliding sinker sits on the bottom while floating dough bait rises on a leader just above the weeds.",
    [("Mainline 4–6 lb", "Monofilament."),
     ("Sliding egg sinker", "¼–½ oz egg or bullet sinker that slides on the line."),
     ("Bead", "Protects the knot."),
     ("Swivel", "Small swivel stops the sinker and joins the leader."),
     ("Leader 2–4 lb", "Clear mono or fluorocarbon. Start at 2–3 ft; go longer in spring."),
     ("Small treble", "Size 16–18 holds dough bait best."),
     ("Floating dough bait", "Molded over the whole hook so it floats.")],
    ["Slide an egg sinker, then a bead, onto the main line.",
     "Tie on a small swivel.",
     "Tie a 2–3 ft light leader to the swivel and a size 16–18 treble to the end.",
     "Mold a small ball of floating dough bait over the whole treble.",
     "Cast out, let it sink, reel up the slack and wait. A twitching rod tip means a bite."],
    [("Rig order: main line, sliding sinker, bead, small snap swivel, leader. A ¼–½ oz weight is usually enough.", "nwfr_stocker"),
     ("Use 4–6 lb main line and a 2–4 lb leader. Start with 2–3 ft leaders in winter; in spring you may need 6–10 ft.", "nwfr_stocker"),
     ("Dough bait stays on a size 16 or 18 treble better than on a single hook. Choose a leader long enough to keep the bait above the weeds.", "nwfr_stocker"),
     ("In lowland lakes, spring and fall are best; in summer trout go deeper or to cooler high lakes.", "wdfw_trout"),
     ("When you fish with bait or scent, every trout you catch counts toward your daily limit, kept or released.", "nwfr_stocker"),
     ("Limits and bait rules vary by lake. Check WDFW rules.", "wdfw_regs")],
    ["improved-clinch"],
    ["nwfr_stocker", "wdfw_trout", "wdfw_regs"]))

RIGS.append(make(
    "worm-and-bobber", "Worm and bobber for kids", "rig", ["trout"], ["lake"], "beginner",
    "The classic first rig: a worm hangs under a bobber, and when the bobber goes under, you have a fish.",
    [("Round bobber", "Clips onto the line 1½–3 ft above the hook."),
     ("Fishing line", "Light line on a simple spinning or spincast rod."),
     ("Split shot", "A small weight just above the hook."),
     ("Hook, size 8", "Small bait hook."),
     ("Worm", "A piece of worm is plenty.")],
    ["Tie a size 8 hook to the end of the line.",
     "Pinch a small split shot onto the line just above the hook.",
     "Clip the bobber onto the line 1½–3 ft above the hook.",
     "Thread a piece of worm onto the hook.",
     "Cast out and watch the bobber. When it goes under, reel up slack and lift."],
    [("Add a bobber 1½ to 3 ft above the hook, with a small weight just above the hook.", "odfw_trout"),
     ("A basic kit: size 8 bait hooks, split shot, bobbers and worms.", "odfw_trout"),
     ("Bring worms to a stocked lake; they also catch the bigger 'holdover' trout.", "nwfr_stocker"),
     ("Check WDFW rules for license needs and limits before you go.", "wdfw_regs")],
    ["improved-clinch"],
    ["odfw_trout", "nwfr_stocker", "wdfw_regs"]))

RIGS.append(make(
    "lake-troll-wedding-ring", "Trolling a wedding ring behind a lake troll", "rig", ["trout", "kokanee"], ["lake"], "beginner",
    "Pull a small spinner with a bit of worm behind a string of flashing blades, slowly, from a boat.",
    [("Mainline", "From the rod to the front of the troll."),
     ("Trolling sinker", "Optional, to run deeper."),
     ("Lake troll", "A string of flashing blades (a generic 'gang troll') that draws fish in."),
     ("Rudder", "Keeps the troll from twisting the line."),
     ("Swivel ring", "Where the leader ties on."),
     ("Leader 12–18 in", "Mono or fluorocarbon."),
     ("Wedding ring", "A small spinner with beads (generic)."),
     ("Piece of worm", "Or a kernel of corn on the hook.")],
    ["Tie the front of the lake troll to your main line (add a trolling sinker ahead of it if you need depth).",
     "Tie a 12–18 in leader to the troll's back ring.",
     "Snap on a small wedding-ring spinner and add a piece of worm.",
     "Troll at 1.2–2.0 mph and make gentle S-turns to vary speed."],
    [("Wedding-ring style spinners troll well at 1.2–2.0 mph on a 12–18 in leader (10–12 lb mono or 8 lb fluoro); shorter for wary fish.", "mack_wr"),
     ("For trout, 1.5–2.5 mph is usually preferred, with 8–20 in of leader behind the attractor. Nightcrawlers or maggots are good baits.", "nwfr_troll"),
     ("Keep the leader at least 12 in back to the lure. Troll slowly and vary your speed every few minutes.", "nwfr_laketroll"),
     ("In summer, troll near the thermocline, usually 15–50 ft down in most lakes. In clear or shallow water use fewer, smaller blades.", "nwfr_laketroll"),
     ("Check WDFW rules for the lake, including bait rules.", "wdfw_regs")],
    ["improved-clinch", "palomar"],
    ["mack_wr", "nwfr_troll", "nwfr_laketroll", "wdfw_regs"]))

RIGS.append(make(
    "kokanee-dodger", "Kokanee dodger rig with corn, maggots and shrimp scent", "rig", ["kokanee"], ["lake"], "beginner",
    "A small dodger swings a two-hook lure tipped with corn or maggots, trolled very slowly at the fish's depth.",
    [("Mainline", "From the rod to the weight or downrigger."),
     ("Inline weight", "Or a downrigger, to reach the fish's depth."),
     ("Bead-chain swivel", "Stops line twist."),
     ("Dodger 4–6 in", "Swings side to side to attract and give the lure action."),
     ("Leader", "Short: about 2–2½ times the dodger length for lures with no action of their own."),
     ("Hoochie", "A small generic squid skirt or spinner on two hooks."),
     ("White corn or maggots", "One kernel or two small maggots per hook."),
     ("Shrimp scent", "A dab of shrimp scent gel or a bit of cured shrimp.")],
    ["Tie a bead-chain swivel to the main line (behind an inline weight or downrigger release).",
     "Clip on a 4–6 in dodger.",
     "Add a short leader and a small two-hook lure.",
     "Bait each hook lightly with one kernel of corn or two small maggots, and add a little shrimp scent.",
     "Troll slowly, about 0.8–1.4 mph, at the depth where fish show. S-turns and speed changes can trigger strikes."],
    [("Carry 4–6 in dodgers: bigger in cloudy water, a small 4 in dodger in clear water.", "mack_kok"),
     ("Leader length: 2–2½ times the dodger length for lures with no side-to-side action; 3–4 times for lures that have their own action.", "mack_kok"),
     ("Troll 0.8–1.8 mph for kokanee, slower than for trout. Use one kernel of corn or two small maggots per hook.", "mack_kok"),
     ("Pink maggots, dyed cured shrimp and dyed white shoepeg corn are favorite baits; shrimp or krill scents help.", "mack_kok"),
     ("0.8–1.4 mph is best for kokanee; cured shoepeg corn is the go-to. Change lures every 30–45 minutes if nothing hits.", "nwfr_troll"),
     ("Kokanee usually hold mid-depth and go deeper on bright days.", "mack_kok"),
     ("Bait and scent rules differ by lake. Check WDFW rules.", "wdfw_regs")],
    ["improved-clinch", "snell-tandem"],
    ["mack_kok", "nwfr_troll", "wdfw_regs"]))

RIGS.append(make(
    "sockeye-dodger-red-hook", "Sockeye: bare red hook behind a dodger", "rig", ["sockeye"], ["lake", "river"], "intermediate",
    "A big dodger and a short, stout leader to a plain red hook, trolled as slowly as the boat will go.",
    [("Mainline", "From the rod to the weight or downrigger."),
     ("Weight or downrigger", "To put the rig at the fish's depth."),
     ("Bead-chain swivel", "Stops line twist."),
     ("Big dodger", "About 8 in or larger; it gives the hook its action."),
     ("Leader 12–16 in", "Stout 20–25 lb mono; heavy line helps the action."),
     ("Bare red hook(s)", "Size 1 to 4/0, one hook or two in tandem.")],
    ["Tie a bead-chain swivel to the main line behind your weight or downrigger.",
     "Clip on a big dodger.",
     "Add a short, stout 12–16 in leader to one or two bare red hooks.",
     "Troll very slowly, about 0.8–1.2 mph. Stagger rod depths until one gets bit, then match it."],
    [("A bare red hook behind a dodger changed sockeye fishing. Hooks run size 1 to 4/0 on a 12–16 in leader; 20–25 lb is fine.", "nwfr_sock"),
     ("Sockeye want a slow troll, about 0.8–1.2 mph. In lakes most fish are 20–50 ft down.", "nwfr_sock"),
     ("On the Columbia, guides run an 8 in or larger dodger with 8–24 in of 40 lb leader, trolling 0.8–1.4 mph and staggering depths.", "nwfr_colsock"),
     ("At Baker Lake a leader of about 10–12 in, a slow 0.8 mph troll and 35–45 ft depths are common starting points.", "mack_baker"),
     ("Rules differ by water: Lake Wenatchee rules have allowed up to three barbless hooks and no bait or scent.", "nwfr_sock"),
     ("Sockeye seasons open by emergency rule. Check WDFW rules before every trip.", "wdfw_regs")],
    ["snell-tandem", "improved-clinch"],
    ["nwfr_sock", "nwfr_colsock", "mack_baker", "wdfw_regs"]))

if __name__ == "__main__":
    for r in RIGS:
        print("wrote", r["id"])
