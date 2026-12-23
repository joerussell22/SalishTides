# Recon batch D: Columbia & Snake pools (salmon, white sturgeon)

Checked 2026-12-23. Spots come only from official records: WDFW Water Access Sites (WAS) and Shore Fishing Sites GIS, the WDFW 2014 access layer, WA State Parks GIS (park *entrance* points), and the USACE Corps Lakes Gateway park lists (no coordinates). Recreation.gov campground points appear only as `nearby_ref`. Intel comes from WDFW emergency rules (WSR filings), WDFW bulletins/pages, and OR/WA Columbia River joint staff reports. Seasons, limits and sturgeon rules (slot, sanctuaries, dam closures, barbless, oversize handling) appear only as links in `facts.reg_links`. Angler leads are paraphrased (12 words or fewer) from northwestfishingreports.com; mention counts are the number of NWFR reports matching each lead's pattern. Each water has `dam_count_station` (DART codes) and `facts.crc_code` (WDFW catch record card area).

| Water | Spots (by type) | With coords | Intel | Angler leads (corroborated) |
|---|---|---|---|---|
| Brewster Pool (Lake Pateros, Columbia River Wells Dam to Chief Joseph Dam) | boat-area 1, boat-launch 1, shore 5 | 6/7 | 6 | 8 (1) |
| Osoyoos Lake (US portion) | boat-launch 1, shore 2 | 2/3 | 5 | 2 (1) |
| Lake Wallula (McNary Pool) | boat-launch 12, pier/dock 14, shore 4 | 19/30 | 5 | 4 (0) |
| Hanford Reach (Columbia River, Richland to Priest Rapids Dam) | boat-launch 2, shore 6 | 8/8 | 5 | 8 (1) |
| John Day Pool (Lake Umatilla) | boat-launch 11 | 0/11 | 6 | 4 (1) |
| The Dalles Pool (Lake Celilo) | boat-launch 7 | 2/7 | 6 | 3 (1) |
| Bonneville Pool (Lake Bonneville) | boat-area 2, shore 3 | 2/5 | 6 | 4 (0) |
| Wanapum Lake (Wanapum Dam to Rock Island Dam) | boat-launch 4 | 4/4 | 2 | 3 (0) |
| Priest Rapids Lake (Priest Rapids Dam to Wanapum Dam) | boat-area 1, boat-launch 2 | 1/3 | 3 | 4 (0) |
| Lake Sacajawea (Snake River, Ice Harbor Dam to Lower Monumental Dam) | boat-launch 7 | 0/7 | 6 | 2 (0) |
| Lake Herbert G. West (Snake River, Lower Monumental to Little Goose Dam) | boat-launch 5 | 1/5 | 6 | 4 (0) |
| Lake Bryan (Snake River, Little Goose Dam to Lower Granite Dam) | boat-launch 5 | 0/5 | 5 | 5 (0) |
| Lower Granite Lake (Snake River, Lower Granite Dam to Clarkston/Lewiston) | boat-launch 10 | 0/10 | 6 | 5 (0) |
| Lake Roosevelt (Franklin D. Roosevelt Lake) (sturgeon update) | boat-launch 22 | 0/22 | 13 | 12 (5) |
| **Total (14 files)** | 127 | 45/127 | 80 | 68 (10) |

## Brewster Pool (Lake Pateros, Columbia River Wells Dam to Chief Joseph Dam)
**File:** outD/brewster-pool.json · **Dam counts:** WEL (Wells Dam), ZOS (Zosel Dam (Okanogan R.)) · **CRC:** 545 (Wells Dam to Chief Joseph Dam)
**Species:** sockeye salmon, summer Chinook salmon, fall Chinook salmon, steelhead, kokanee, walleye, smallmouth bass, rainbow trout
**Top leads:** Kings run deeper than sockeye: Super Baits/Pro-Trolls behind 360 flashers; Size-0 dodger, short 14-17 in leader, shrimp-tipped spinner or pink hoochie; Expect 60-350 boats and 4 am launch lines at Brewster
**Gaps:** WDFW Water Access Sites has only Bridgeport Bar on the pool; Brewster and Pateros town launches are not in WDFW GIS and Douglas PUD recreation pages were not reachable (coords not added). WDFW 2014 layer points 'Pateros', 'Poirier' and 'Indian Dan Canyon' were not used: Methow/upland locations, no launch flagged. Washburn Island Pond and Lake Entiat shore points in the bbox are other waters, so they were left out. No WDFW Brewster creel results were found for 2024-2026.

## Osoyoos Lake (US portion)
**File:** outD/osoyoos-lake.json · **Dam counts:** ZOS (Zosel Dam (lake outlet, Oroville)), WEL (Wells Dam) · **CRC:** -
**Species:** sockeye salmon, kokanee, rainbow trout, smallmouth bass, yellow perch, Chinook salmon, steelhead
**Top leads:** Sockeye hold over 100+ ft depths; no structure, troll through schools; Launch by 6 am, done by 8, before heat and boat traffic
**Gaps:** The Osoyoos Lake Veterans Memorial Park launch is not in WA State Parks GIS (now a city park?) or WDFW WAS; it needs coordinates. Silver Nail Lake (WDFW site in the bbox) is another water, so it was left out. Only 1 public angler source on sockeye (Canadian side). The US-side lead pool is thin. Zosel Dam (ZOS) count availability in DART was not confirmed.

## Lake Wallula (McNary Pool)
**File:** outD/lake-wallula.json · **Dam counts:** MCN (McNary Dam), IHR (Ice Harbor Dam) · **CRC:** 533 (McNary Dam to Hwy 395 Bridge, Pasco); Snake below Ice Harbor 640
**Species:** fall Chinook salmon, coho salmon, steelhead, sockeye salmon, white sturgeon, walleye, smallmouth bass, channel catfish
**Top leads:** Steelhead above McNary Dam: slow-troll plugs or bobber and shrimp/bait; Fall kings stage off Bateman Island/Yakima mouth; troll Super Baits downstream; Steelhead pods along the WA-side buoy line and the wall
**Gaps:** WDFW shore points have no names. Corps Lakes park list has no coordinates; city park ramps are still coords_needed. WDFW WAS hits Duportail and Hyde Road are on the Yakima River, so they were left out. Few NWFR salmon reports (17 for 08-Lake Wallula). Walleye/bass dominate there. Oregon-side ramps (Hat Rock, Warehouse Beach, Sand Station) are marked OR and have no coordinates.

## Hanford Reach (Columbia River, Richland to Priest Rapids Dam)
**File:** outD/hanford-reach.json · **Dam counts:** PRD (Priest Rapids Dam), MCN (McNary Dam) · **CRC:** 534/535/536 (Hwy 395 Bridge to Priest Rapids)
**Species:** fall Chinook salmon (upriver bright), summer Chinook salmon, sockeye salmon, coho salmon, steelhead, white sturgeon, mountain whitefish, smallmouth bass, walleye
**Top leads:** Tuna-stuffed Super Baits/cut plugs behind 360 or Pro-Troll flashers; Early-season kings in the Vernita Bridge stretch; troll downstream below the bridge; Back-trolled plugs (Kwikfish/Flatfish, tuna wrap) or divers with eggs
**Gaps:** WDFW WAS points Snively Road, Hyde Road and Horn Rapids are on the Yakima River, so they were left out. No official coordinates for 'King Hole', 'Hatchery Hole' or 'Powerline hole'. They are angler names only. The WDFW shore layer mislabels Reach sites as 'Lake Wallula'. Location was used instead.

## John Day Pool (Lake Umatilla)
**File:** outD/john-day-pool.json · **Dam counts:** JDA (John Day Dam), MCN (McNary Dam) · **CRC:** 531 (John Day Dam to McNary Dam)
**Species:** white sturgeon, fall Chinook salmon, spring Chinook salmon, steelhead, American shad, walleye, smallmouth bass
**Top leads:** Oversize sturgeon bite turns on with the shad run; fresh shad chunks; Umatilla/Plymouth launches for fall Chinook and shad near McNary; Winter keeper sturgeon trips start Jan 1 when the pool is open
**Gaps:** WDFW WAS and Shore layers have no sites on John Day Pool. USACE park list has no coordinates. Giles French Park is in the Corps John Day project list but sits below John Day Dam, so it was placed in the-dalles-pool.

## The Dalles Pool (Lake Celilo)
**File:** outD/the-dalles-pool.json · **Dam counts:** TDA (The Dalles Dam), JDA (John Day Dam) · **CRC:** 529 (The Dalles Dam to John Day Dam)
**Species:** white sturgeon, fall Chinook salmon, spring Chinook salmon, steelhead, coho salmon, American shad, walleye, smallmouth bass
**Top leads:** Anchor off Maryhill with Flatfish, or hover-fish eggs at river mouths; Spring Chinook below John Day Dam; K-14 Kwikfish (wrapped) best; Fall kings off the Deschutes mouth; Super Baits behind 11-in flashers
**Gaps:** WDFW WAS/Shore layers: only Horsethief Lake (separate water) in bbox; excluded. Spearfish Park and Rufus Landing listed by Corps but have no fishing amenities; omitted.

## Bonneville Pool (Lake Bonneville)
**File:** outD/bonneville-pool.json · **Dam counts:** BON (Bonneville Dam), TDA (The Dalles Dam) · **CRC:** 527 (Bonneville Dam to The Dalles Dam)
**Species:** white sturgeon, spring Chinook salmon, fall Chinook salmon (tule and bright), coho salmon, steelhead, American shad, walleye, smallmouth bass
**Top leads:** Springers off the Wind River mouth: herring/prawn behind flashers, Mag Lips; Fall kings off the Klickitat mouth: troll mornings, hover eggs afternoons; Kings in front of the White Salmon mouth; slow-troll sardine-wrapped Kwikfish
**Gaps:** WDFW WAS hits Rowland Lake, Drano Lake and Turkey Hole (Klickitat R.) are other waters, so they were left out. Port marinas (Bingen, Hood River, Cascade Locks) were not in an official dataset that was reached. No coordinates.

## Wanapum Lake (Wanapum Dam to Rock Island Dam)
**File:** outD/wanapum-lake.json · **Dam counts:** WAN (Wanapum Dam), RIS (Rock Island Dam) · **CRC:** 539 (Wanapum Dam to Rock Island Dam)
**Species:** summer Chinook salmon, fall Chinook salmon, sockeye salmon, white sturgeon, smallmouth bass, walleye
**Top leads:** Getty's Cove area near Vantage for kings and fall shore fishing; Fall bank anglers: tuna-ball Super Baits, roe or glow spoons, 3-6 am; Guided trips target oversize sturgeon here in spring
**Gaps:** Grant PUD recreation page (Getty's Cove, Vantage launches) not reached; no PUD coordinates. The WDFW WAS bbox also covered the Quincy Lakes (Evergreen, Burke, Quincy, Stan Coffin, Caliche), which are other waters and were left out. Thin NWFR record (16 relevant reports).

## Priest Rapids Lake (Priest Rapids Dam to Wanapum Dam)
**File:** outD/priest-rapids-lake.json · **Dam counts:** PRD (Priest Rapids Dam), WAN (Wanapum Dam) · **CRC:** 537 (Priest Rapids Dam to Wanapum Dam)
**Species:** summer Chinook salmon, fall Chinook salmon, sockeye salmon, white sturgeon, smallmouth bass, walleye, mountain whitefish
**Top leads:** Wanapum tailrace 'merry-go-round': boats loop through white water for sockeye/kings; Summer kings: 360 flashers, spinners/Super Baits, 8-16 oz for suspended fish; Sturgeon/kings from Desert Aire to powerlines below Crab Creek
**Gaps:** WDFW 2014 points 'Pool' (46.752,-119.946) and 'Nunnally Lake' were not used (unclear/other water). Grant PUD recreation page not reached.

## Lake Sacajawea (Snake River, Ice Harbor Dam to Lower Monumental Dam)
**File:** outD/lake-sacajawea.json · **Dam counts:** IHR (Ice Harbor Dam), LMN (Lower Monumental Dam) · **CRC:** 642 (Ice Harbor to Lower Monumental)
**Species:** fall Chinook salmon, spring Chinook salmon, steelhead, white sturgeon, smallmouth bass, channel catfish, walleye
**Top leads:** Bank steelhead just above Ice Harbor Dam: bobber, eggs or shrimp; Big B-run steelhead show in early fall; several keepers per trip
**Gaps:** Thin NWFR record (15 reports, 4 on salmon/steelhead). Corps park list has no coordinates; 2 parks have Recreation.gov nearby refs only. No WDFW WAS/Shore sites on the pool. Emma Lake, Dalton Lake and Fishhook Pond points are separate waters.

## Lake Herbert G. West (Snake River, Lower Monumental to Little Goose Dam)
**File:** outD/lake-west.json · **Dam counts:** LMN (Lower Monumental Dam), LGS (Little Goose Dam) · **CRC:** 644 (Lower Monumental to Little Goose)
**Species:** fall Chinook salmon, spring Chinook salmon, steelhead, white sturgeon, smallmouth bass, channel catfish, walleye
**Top leads:** Fall kings around Lyons Ferry Hatchery: jigging or trolling divers + herring; Tucannon mouth steelhead: eggs or shrimp under a bobber; Bank springer crowd 'beach' below Little Goose Dam in May
**Gaps:** Lyons Ferry Marina and USACE parks have no official coordinates. WDFW shore points in the bbox (Marmes, Orchard, Riparia, Dam Ponds) are ponds, so they were left out.

## Lake Bryan (Snake River, Little Goose Dam to Lower Granite Dam)
**File:** outD/lake-bryan.json · **Dam counts:** LGS (Little Goose Dam), LWG (Lower Granite Dam) · **CRC:** 646 (Little Goose to Lower Granite)
**Species:** fall Chinook salmon, spring Chinook salmon, steelhead, white sturgeon, smallmouth bass, channel catfish, walleye
**Top leads:** Sturgeon bank anglers below Lower Granite Dam; spots fill early; Boyer Park launch for steelhead and sturgeon below Lower Granite; Central Ferry: whole smelt just downstream of bridge abutments
**Gaps:** USACE parks (Boyer, Central Ferry, Willow, Little Goose Landing) have no official coordinates. Lake Bryan reports are mostly sturgeon (catch-and-release).

## Lower Granite Lake (Snake River, Lower Granite Dam to Clarkston/Lewiston)
**File:** outD/lower-granite-lake.json · **Dam counts:** LWG (Lower Granite Dam), LWG (Lower Granite Dam) · **CRC:** 648 (Lower Granite to WA/ID line); 650 upstream
**Species:** fall Chinook salmon, spring Chinook salmon, steelhead, white sturgeon, smallmouth bass, channel catfish, walleye
**Top leads:** Spring Chinook near Clarkston/Clearwater confluence: herring or Super Baits behind flashers; Bobber + jig (often shrimp-tipped) for steelhead; Steelhead around Wawawai Landing; bank and boat
**Gaps:** Hells Gate SP, Clearwater Ramp and Chief Looking Glass are in Idaho (state ID, ID rules). No WDFW WAS/Shore sites on the pool. Golf Course Pond and West Evans Pond are separate waters.

## Lake Roosevelt (Franklin D. Roosevelt Lake)
**File:** outD/lake-roosevelt.json · **Dam counts:** none (Grand Coulee blocks passage) · **CRC:** 549 (Roosevelt Lake)
**Species:** walleye, rainbow trout, kokanee, smallmouth bass, largemouth bass, yellow perch, black crappie, bluegill, pumpkinseed, brown bullhead, burbot, lake whitefish, mountain whitefish, white sturgeon, Chinook salmon, brown trout, brook trout, tiger trout, signal crayfish
**Top leads:** Pickled herring or smelt on bottom, 120-250 ft in main channel; Kettle Falls launch hub: fish north, south and at the bridge; Mid-afternoon to dusk flurries after slow mornings
**Gaps:** No 2025 or 2026 Lake Roosevelt sturgeon harvest/creel numbers were found online. The 2025 concise explanatory statement PDF on wdfw.wa.gov returned 403 to scripted access and was not read. Sturgeon spot coordinates (Colville mouth, Marcus Island, Rickey Point) are angler names only, with no official record.

## Cross-cutting gaps
- The WDFW GIS layers have almost nothing on the mainstem pools: no WAS or Shore sites on John Day, The Dalles or any lower Snake pool. Most USACE/port/city ramps are `coords_needed`. The Corps Lakes Gateway lists parks and amenities (courtesy dock, fishing docks/piers, cleaning stations) but no coordinates. USACE district sites (nww/nwp.usace.army.mil) return 403 to scripts.
- WDFW web pages also block scripted access (403). WDFW pages were read through a fetch tool, and rules through the WA Code Reviser copies (lawfilesext.leg.wa.gov).
- The WDFW Shore Fishing Sites layer has no site names, so spots are labelled "WDFW shore site <AccessSiteID>". It also tags Hanford Reach points as "Lake Wallula"; those were reassigned by location.
- Rejected as other waters: Yakima River (Duportail, Hyde Rd, Snively Rd, Horn Rapids), Klickitat River (Turkey Hole), Methow (Poirier), Quincy Lakes, Horsethief, Rowland, Drano, Washburn Island Pond, Silver Nail, and the Snake-side ponds.
- OR- and ID-side spots carry `state: "OR"` or `"ID"`. Giles French Park (listed by USACE under John Day) sits below John Day Dam and was placed in The Dalles Pool.
- Grant, Chelan and Douglas PUD recreation pages were not reached, so there are no PUD launch coordinates (Brewster/Pateros town ramps, Getty's Cove, Desert Aire).
- NWFR mixes pools within some lists (07 = The Dalles + John Day; 13 'Wanapum' includes below-Wanapum reports). Leads were assigned by place names in the text. Many reports are guide posts, and most detailed reports are 2010-2022.
- Osoyoos: NWFR has no sockeye reports, and the only usable angler source is a Canadian-side forum (BC rules apply). Zosel Dam (ZOS) availability in DART was not confirmed.
- Lake Roosevelt: CRC 549 is confirmed via the WDFW pamphlet code list. The sturgeon leads predate the 2025 rule change, so they show where fish hold, not when retention is open. No 2025/2026 LR sturgeon harvest numbers were found.
