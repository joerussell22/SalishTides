"""Fish and seasonal field observations for the SalishTides reader."""


def _reading(key, title, deck, body):
    return {
        "id": key,
        "part": "Fish & seasons",
        "title": title,
        "deck": deck,
        "body": body.strip(),
    }


def naturalist():
    return [
        _reading(
            "ch-species",
            "A flash of silver",
            "Learn to tell five Pacific salmon apart while they still wear their sea colors.",
            """
<p>Ask a Puget Sound angler what a silver is and you’ll hear “coho.” Ask what color a salmon is in salt water and “silver” could describe any of the five Pacific salmon. Even a sockeye, so famously red in pictures of spawning fish, comes in bright as a dime.</p>
<p>Try a little exercise at the kitchen table. Bring up Washington’s salmon identification card, cover the names and start at the tails. Imagine folding each tail in half along the line of the backbone. Which fish would have spots on both halves?</p>
<h3>Look twice at a spotted tail</h3>
<p>A Chinook, also called a king, usually carries small dark spots across both lobes. A coho generally has spots on the upper lobe. Glare can wash out half a tail in a photograph, so check your first impression against the close views of the mouths.</p>
<p>Look right where the lower teeth meet the gums. The edge of a coho’s mouth can look quite dark. At the foot of the teeth, though, there’s a narrow band of white. A Chinook usually shows black all the way to the teeth.</p>
<p>Now try the pink salmon. Here’s another fish with dark gums and spots on both halves of the tail. Those spots are great oval blotches compared with a king’s finer sprinkling. Look for a paler mouth interior and very small scales, too. The extravagant hump that gives the male his nickname, humpy, develops as spawning approaches.</p>
<h3>Where the spots run out</h3>
<p>Chum and sockeye can both have beautifully plain backs and tails. Look for silver streaks in a chum’s tail and a white tip on the anal fin, the last fin underneath the fish before the tail. Compare the chum’s conspicuous teeth with the small teeth and large, golden eye of the sockeye.</p>
<p>Once you can name each picture, go back and find the tiny fleshy fin between the tall dorsal fin and the tail. That’s the adipose fin. A healed clip there is a separate observation. It can matter under local fishing rules, and the fin alone can’t settle a fish’s origin. Check the current rules for the water, species and date before a trip.</p>
<p class="sources"><a href="https://wdfw.wa.gov/sites/default/files/2024-08/pacific-salmon-id-card-2024-4.pdf">Washington’s Pacific salmon identification card</a> · <a href="https://wdfw.wa.gov/fishing/regulations">WDFW fishing regulations</a></p>
""",
        ),
        _reading(
            "coho-chinook",
            "The moving edge",
            "Follow herring, coho and Chinook across the shoulders of Possession Bar.",
            """
<p>Whidbey Island goes on for quite a way after the beach runs out. Look at a depth chart off its southern tip. Three long fingers of sand, gravel and shell reach south under the Sound, with troughs between them. Together they make up Possession Bar.</p>
<p>On much of the broad top you’ll see depths of 30 to 70 feet. Along its flanks the contour lines draw close together and the bottom falls away into hundreds of feet of water. Trace the bend of the 100-foot line with a finger. Now picture the tide pushing a school of herring across it.</p>
<h3>One edge stays put</h3>
<p>The bank will be there tomorrow. The line of floating weed and little bits of wood that gathered over it this morning may be halfway across the bar by lunch. Where currents meet, a long crease can form on the surface. Watch for birds diving along one short stretch of that crease. There’s a good place to look for baitfish.</p>
<p>In late summer, ocean coho work their way in past Sekiu and Port Angeles toward central Puget Sound. Schools can travel high in the water, often in the upper 50 feet. A coho chasing herring may run just under the surface in water hundreds of feet deep.</p>
<h3>Two depths in the same place</h3>
<p>Imagine a friend says the fish took a spoon 25 feet down over 120 feet of water. The first number tells you how far below the surface the lure was running. The second describes the water under the boat. Write down both. They’ll help you find the same part of the bank and put the spoon back where the fish saw it.</p>
<p>Summer Chinook also come up to feed, especially around first light. By winter, anglers looking for resident Chinook, locally called blackmouth, often follow the bottom much more closely. Those crowded contour lines take on fresh importance when the bottom drops away beneath a school of bait.</p>
<p>On a return visit, compare the direction of the drift with your notes. The local current can turn well before or after the time printed for high water. Look up the current prediction and see where today’s birds have gathered.</p>
<p class="sources"><a href="https://wdfw.wa.gov/fishing/basics/salmon/marine-areas">WDFW marine salmon fishing</a> · <a href="https://tidesandcurrents.noaa.gov/">NOAA tides and currents</a></p>
""",
        ),
        _reading(
            "green-river",
            "Autumn on the Green",
            "Read the fall salmon run in the drift of a few leaves.",
            """
<p>A salmon bound for the Green River comes through Elliott Bay and into the tidal Duwamish. Run a finger upstream on a map and the name changes to the Green. Follow a school of salmon inland and you get to know both names.</p>
<p>In July, Chinook can already be gathering in the bay. By August some are moving up the Green, with more coming in September. In odd years pink salmon often share the lower river in August and early September. Then the first bigleaf maple leaves start coming down, just in time for a lesson in finding coho water.</p>
<h3>Pick out a pair of leaves</h3>
<p>From a public stretch of bank, choose one leaf close to shore and another a few yards farther out. Follow both past a fixed point, perhaps the end of a fallen branch. One leaf may shoot downstream while its neighbor dawdles or even circles back.</p>
<p>Anglers call the boundary between those two speeds a seam. The slower side gives a traveling salmon a place to pause. Watch how the seam bends around the branch and widens below it. You may find a whole pocket of quiet water tucked into a very fast reach.</p>
<p>September brings coho to the Green, and October is often a fine month to watch for them. Where the rules allow fishing with a spinner, try casting a little upstream into that slower pocket. Let the lure sink for a short count, then reel just fast enough to feel the steady pulse of the blade. Notice where the pulse quickens as the spinner swings into faster current.</p>
<h3>Come back after rain</h3>
<p>Before the next visit, look at the river’s flow graph. The graph shows how many cubic feet of water pass the gauge each second. Compare the last few days at the same gauge. If the flow has climbed, look for your branch again and see how far the quiet pocket has moved.</p>
<p>Coho can keep arriving into November and even December. Counts from Soos Creek Hatchery offer another glimpse of the run upstream. Each count records fish that reached the hatchery. The leaves will tell you more about where to look along your own bank this afternoon.</p>
<p class="sources"><a href="https://waterdata.usgs.gov/wa/nwis/rt">USGS Washington stream gauges</a> · <a href="https://wdfw.wa.gov/fishing/regulations">WDFW fishing regulations and updates</a></p>
""",
        ),
        _reading(
            "lake-fish",
            "Finding kokanee",
            "Watch a spring trout lake become a summer home for kokanee.",
            """
<p>At Lake Stevens, a stocking report can make a better story if you read the smallest print first. Look for the size of the fish that went into the lake. A rainbow trout listed as a fingerling has some growing to do. Kokanee have gone into Stevens as fry, smaller still. A big number in the stocking column may tell you something about fishing a few years from now.</p>
<h3>A trout within reach</h3>
<p>April through June is a good time to get acquainted with rainbow trout from shore. In the cool of spring, a beginner with a float can explore a surprising amount of water from a single spot.</p>
<p>Where bait is allowed, start with a small piece of worm on a single hook, a little split shot just above it for weight and a bobber about two feet up the line. Cast to the edge of the shallows. Once the bobber settles, take up enough slack that you can lift the rod when it dips.</p>
<p>To try a foot deeper, slide the bobber a foot farther from the hook. Cast back to the same place. If you get a bite, you’ve learned something quite specific about where a trout was feeding. By fall, as the shallows cool again, it’s worth revisiting that spot.</p>
<h3>Summer in the middle</h3>
<p>Kokanee are sockeye salmon that spend their lives in fresh water. They feed out in the lake, suspended between the surface and the bottom. As the days lengthen, the distance down to those fish can change considerably.</p>
<p>Think of swimming through warm water and dipping your toes into a sudden chill. In summer a lake can develop a band where the temperature falls quickly over a few feet. That band is the thermocline. Its depth varies from lake to lake, and so does the supply of oxygen in the cooler water below.</p>
<p>On Stevens or American Lake, watch for groups of marks appearing at a similar depth on successive passes with a fish finder. The screen can suggest a depth to try, though the identity of the fish remains an open question. Draw a little line in your notebook for the surface, another for the bottom and a few dots for the marks. If you find kokanee, you’ll have a picture of where to start looking next time.</p>
<p class="sources"><a href="https://wdfw.wa.gov/fishing/locations/lowland-lakes/lake-stevens">WDFW Lake Stevens</a> · <a href="https://wdfw.wa.gov/fishing/locations/lowland-lakes/american-lake">American Lake</a> · <a href="https://wdfw.wa.gov/fishing/reports/stocking/trout-plants">Trout stocking reports</a></p>
""",
        ),
        _reading(
            "banks-lake",
            "East of the Cascades",
            "At Banks Lake, walleye and bass keep different spring calendars.",
            """
<p>Suppose you could spend a morning at Banks Lake every month from April to October. Pick one stretch of shore with a good view into the shallows. Take a picture from the same spot each time. Somewhere between the first picture and the last you’ll have seen several quite different fishing seasons come and go.</p>
<h3>Two springs on one lake</h3>
<p>In April, walleye are already well into their spring routine. Fishing often picks up before they spawn, goes quiet during spawning and improves again afterward. Two people visiting a week apart can come home with very different accounts of April at Banks.</p>
<p>Over those same weeks, smallmouth bass are warming up. A useful range to remember is 55 to 60 degrees Fahrenheit. As the water approaches those temperatures, smallmouth often become more active. On a sunny afternoon, compare the temperature in a sheltered stretch of shallows with the reading you took there early in the morning.</p>
<p>By late May or June, both smallmouth and largemouth bass may be spawning at Banks. A hollow swept clean in the shallows, with a bass hovering close by, is worth watching from a little distance. Use the bright bottom of that hollow to see how the fish holds its position, making tiny adjustments with its fins.</p>
<h3>The long days</h3>
<p>Come July, move one of those visits to the very beginning of the day. Summer bass fishing often favors dawn and dusk. Walleye fishing can carry well into summer too, with a lull in the hottest weather. If your only free hours are in the middle of the day, spend some of them getting to know yellow perch. Their spring spawning period is over and summer is a particularly good time to find them at Banks.</p>
<p>In fall, walleye and bass fishing can pick up again. Cooling shallows also draw rainbow trout back within reach of shore. Pull out that first April picture. Did a trout rise along the same stretch of shore in both seasons? Beside each picture, jot down the date, hour, water temperature and a few words about what you saw. Somewhere in that little album is the morning you’ll want to repeat next year.</p>
<p class="sources"><a href="https://wdfw.wa.gov/fishing/locations/lowland-lakes/banks-lake">WDFW Banks Lake</a> · <a href="https://wdfw.wa.gov/species-habitats/species/micropterus-dolomieu">Smallmouth bass</a> · <a href="https://wdfw.wa.gov/species-habitats/species/micropterus-salmoides">Largemouth bass</a></p>
""",
        ),
    ]
