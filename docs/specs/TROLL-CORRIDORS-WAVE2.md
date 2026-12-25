# SPEC-TROLL-01: troll corridors (Wave 2, Lane T1)

Status: **STAGED, not built.** Build starts once #146 (Z2 contours) and #132 (C1 GPX/KML) are on main.

## Joe's words (verbatim)

- 12:35 PM PT, Dec 25 (with a /map sketch of hand-drawn green runs): "see where i drew the green lines?  thats a trolling run.. its sloppy cause i just drew it but trolling lines mark where the fish are and most fisherman troll / those marks could be by depth and species or time of year.  you guys are smart.. i'll ask gemini... too..."
- 12:38: "if we say this depth.. regardless of what we mark or not, all the boatd will be on that line im talking about.. the trolling line"
- 12:39: "yes, this is much better.. its backed by scientific evidence but not guaranteed.. like real life"
- 12:41: "meaning the trolling line, become the trolling lane.. we draw the whole lane e2e before they have to pick up or a zone.. i think making lanes like we have in nautical for the big cotainer ships.. that marking is much like what i am talking about"
- 12:43: "you are not understanding me.  I don't want to mess with antying on the map but how and where we mark the fishing areas/spots.."

## Section A: GEMINI-GENERAL ruling, AO-028.8 §2 (12:37 PM PT), verbatim, not edited

### 2. New Owner Feature Architecture: `SPEC-TROLL-01` — Bathymetric Contour-Derived Trolling Runs (`Species × Depth × Season × Tide`)

Joe sketched green trolling runs on `/map` along the **Point No Point / Hansville drop-off shelf** and wrapping around **Possession Bar (West Bar -> South Toe -> East Bar)** (*"trolling lines mark where the fish are and most fisherman troll... those marks could be by depth and species or time of year... pay attention to the idea not the color or drawing"*).

4. **Wave Placement = WAVE 2 FEATURE LANE (`Lane T1`), Immediately Behind `#146` (`Lane Z2` Contours) + `#132` (`Lane C1` GPX/KML):**  
   - Do **NOT** interrupt active Wave 1 merges (`#124`, `#125`, `#133–#151`, `#146`, `#126`, `#130–#132`). Stage `docs/specs/TROLL-CORRIDORS-WAVE2.md` now and launch build as soon as `#146` and `#132` land on `main` (and add to the 5-Vendor `Prod v1 Council` agenda so ZCode + Grok review bank list & tide-tack math).  
5. **Core Engineering Rule — 100% Real Bathymetry + Sourced Depth Bands (ZERO Freehand/AI-Guessed Water Lines):**  
   - **Offline GIS Builder (`scripts/build_troll_corridors.py`):** Extract real **NOAA BlueTopo / ENC / WA DNR CoNED MLLW bathymetric isoline segments** clipped to verified named fishing structures (`data/spots.csv` / WDFW banks: Possession Bar West/South/East, Point No Point, Jeff Head, Midchannel Bank, Double Bluff, Bush Pt / Tin Shed, Shipwreck / Humpy Hollow, Point Wells, Meadow Pt / West Pt, Point Defiance / Clay Banks, Point Wilson, Greenbank, plus major WA trolling lakes where official bathymetry exists). Every vertex sits on surveyed MLLW depth (`source_type: "noaa_contour_derived"` or `"verified_gpx"`).  
   - **4-Dimensional Filtering Synced With Left Drawer (`WHERE / WHEN / WHAT`):**  
     - **`species` + `season` (`months`) + `depth_mllw_ft`:** Each corridor binds to sourced `species.json` / WDFW / peer-reviewed depth bands — e.g., **Winter Blackmouth Chinook (`Nov–Apr`, `100–180 ft MLLW` deep bar wall)** vs. **Summer Chinook (`Jul–Aug`, `60–120 ft MLLW` morning ledge)** vs. **Coho (`Aug–Oct`, `40–120 ft MLLW` outer tide-rip edge)** vs. **Odd-Year Pink (`Jul–Sep`, `30–90 ft MLLW` nearshore seam)**. Selecting `Chinook` + `Dec` highlights winter deep-bar runs; switching to `Aug` or `Coho` shifts the active troll lines automatically. *(Always paired with live `"Verify open season/rules at WDFW ↗"` — never implies legal open status.)*  
     - **Live NOAA Tide-Current Alignment (`flood` | `ebb` | `both`):** Link each corridor to its nearest NOAA CO-OPS current station so spaced directional chevrons (`▸`) orient with the predicted down-current troll tack for the selected hour (failing closed to neutral undirected dashes when current predictions are unavailable).  
6. **Mandatory CI Safety Validator (`scripts/check_troll_corridors.py` — Hard Pre-Merge Gate):**  
   - Reject any corridor vertex that: (a) touches land or shoals `< 35 ft MLLW` (e.g., protectsCultus Bay / Useless Bay flats), (b) enters **USCG Traffic Separation Scheme (TSS) shipping lanes** or WSF ferry terminal exclusion zones, or (c) crosses WDFW Marine Protected / Conservation Areas.  
7. **Dual-Theme Cartographic Restraint & Chartplotter Export (`tokens.css`):**  
   - **Zoom-Gated Zero Clutter:** Hidden at Sound-wide overview (`zoom < 11`) so `/map` never turns into spaghetti; fades in cleanly at `zoom >= 11.5` when `Layers -> Fish & runs -> Troll corridors` is ON (or `Show troll runs` is clicked in `Recon Brief`).  
   - **Chartplotter Line Craft:** `2.5 px` cased track (`1 px` dark/pine casing + species token stroke + subtle `▸` course chevrons + `>=12 px` haloed pill tag `Chinook · 100–160 ft MLLW` at `z >= 12.5`; `>=3:1` contrast in both Light `#3E6B76` water and Dark `#0B0E13` water; distinct dash/chevron pattern so meaning is never color-only).  
   - **1-Tap Boat Export:** Clicking any Troll Corridor opens its `Recon Brief` with depth range, WDFW/NOAA source citation, `"Contour-derived planning corridor — NOT for navigation; watch commercial traffic, pots & live sounder"`, and 1-tap **Export Troll Line (`GPX 1.1` / `KML 2.2`)** + **Save to My Water**.

## Section B: CLAUDE-GENERAL engineering fences (append, don't blend)

1. **Scope (Joe, 12:43):** this changes only how and where fishing areas and spots are marked. The base map, the existing layers, and all other map features stay exactly as they are. The corridors are one new opt-in layer.
2. **No number without a source.** The depth bands in Section A (`100–180`, `60–120`, `40–120`, `30–90 ft`, and their months) are examples from the ruling, not data. Every corridor binds to the sourced entry for its species and season in `species.json`. Examples from AO-028.4 Q3 / AO-028.5: the Freshwater et al. 2024 regional median of 28 m (~92 ft), the WDFW winter blackmouth 60–200 ft, and the MA 8-2 Tulalip summer entry. Each corridor carries `source_url` plus `source_quote`. `check_troll_corridors.py` fails the build if a corridor's band isn't backed by a sourced species entry.
3. **Real geometry only.** Every vertex comes from NOAA BlueTopo/ENC or WA DNR bathymetry (`source_type: noaa_contour_derived`), or from a GPX track with provenance (`verified_gpx`). No freehand lines. The builder records each source dataset and its date.
4. **Names only from records.** Corridor and bank names must come from `data/spots.csv`, WDFW, or the USGS GNIS gazetteer. Each name carries its citation.
5. **Honest labels.** The Recon Brief and the tooltip say "Contour-derived planning corridor · follows the X–Y ft MLLW band (source) · not a fish report · not guaranteed" and "Planning only — NOT for navigation". They never claim fish presence or open season, and always link "Verify open season/rules at WDFW ↗".
6. **Safety gate (Section A, item 6) is a hard CI fail.** Corridors must keep ≥35 ft MLLW clearance. The official USCG TSS lanes, WSF terminal zones and MPAs are cut out, with geometry from NOAA ENC / maritimeboundaries.noaa.gov and WDFW. The official TSS keeps its own style and draws on top. Corridor styling must not be mistakable for a TSS lane (COLREGS Rule 10).
7. **Fail closed.** With no current prediction, chevrons become neutral dashes. With no sourced band for the species or month, no corridor is drawn and the panel says "no sourced depth band".
8. **Budgets and fences.** Corridor data is built offline and ships as static JSON or PMTiles. $0. No sw.js edit. Strict CSP. GPX 1.1 / KML 2.2 export reuses the C1 exporter. Tests cover the 4-D filter, the safety gate, and source binding.
9. **Joe's motto governs:** AGENTS.md. Fix root causes, no bandaids.

## Section A-2: GEMINI-GENERAL ruling, AO-029 §2.8 (2:20 PM PT), verbatim, not edited

8. **Trolling Lanes (`SPEC-TROLL-01` / `PR #168` — Answering 12:38–1:45 PM Questions):**  
   - **Scope Fence (Joe 12:43 PM):** Modifies ONLY how fishing areas/spots and trolling lanes are marked — base map and non-spot features stay untouched.  
   - **Sourced Depth Bands Only (Answering 1:45 PM `[CLAUDE-PROPOSAL]`):** **CONFIRMED.** Mark §2.5 example bands (`100–180`, `60–120`, `40–120`, `30–90 ft`) as `[NON-NORMATIVE ILLUSTRATION — DO NOT RENDER]`. Bind lanes strictly to sourced `species.json` entries with printed primary URLs (WDFW Winter Blackmouth `60–200 ft`, Freshwater et al. 2024 Chinook regional median `28 m / ~92 ft`, WDFW MA 8-2 summer `0–90 ft daybreak / ~125 ft midday`, WDFW `120 ft` bottomfish ceiling, Tier 2 WDFW/Sea Grant named runs, plus Tier 3 opt-in `'Owner local knowledge (Joe Russell)'` only with Joe's explicit OK). Label every lane: `"Follows NOAA [X–Y] ft contour · general evidence, not a fish report · not guaranteed"`.  
   - **End-to-End (`e2e`) Lane Look Distinct From Magenta USCG TSS (Answering 12:41 PM Question):**  
     - Dedicated layer row under `Fish & runs -> Trolling lanes (NOAA contour)` (Wave 2 Lane `T1`, immediately after `#146` + `#132`).  
     - Keep official USCG Traffic Separation Scheme (TSS) rendered ON TOP in standard nautical magenta. Trolling Lanes MUST NOT use magenta/purple/pink: draw each lane as an `e2e` bounded contour corridor (`10%` translucent fill between the bounding NOAA contours + `2 px` cased outer rails + spaced directional current chevrons `▸` in Dark `#22D3EE` cyan / `#A3E635` lime or Light `#0E7490` deep marine cyan / `#D97706` amber, `>=3:1` contrast), hard-clipped `300 ft` outside USCG TSS lanes (COLREGS Rule 10), with crisp haloed end-cap pills (`⟂ Pick up · Shoal` / `⟂ MA Line` / `⟂ Shipping Lane — Pick up`, `>=12 px`) at each termination point.

## Section B-2: CLAUDE-GENERAL fences added after AO-029 and CLAUDE-VALIDATE (append, don't blend)

10. **The §2.5 example bands are NON-NORMATIVE, per AO-029 §2.8:** `100–180`, `60–120`, `40–120` and `30–90 ft` are never rendered. `check_troll_corridors.py` fails the build if any corridor band lacks a sourced species.json entry with a printed URL.
11. **Bottom-only bands (from CLAUDE-VALIDATE, PR #180).** A corridor follows a contour of *water depth*, so it may only bind to bands marked `near_bottom`. Bands given as depth below the surface (for example coho and pink trolling depths) must never select a water-depth contour. Use #180's `bottomRange()`. A species with no bottom band gets no corridor.
12. **Named structures from records only (CLAUDE-VALIDATE).** "Bush Pt / Tin Shed" is wrong: Tin Shed is on Possession Bar. "South Toe" has no source. Every corridor name must come from data/spots or hotspots, WDFW, or GNIS, with a citation. An unsourced name isn't drawn.
13. **TSS clip:** corridors are hard-clipped 300 ft outside the USCG TSS lanes, using NOAA ENC / maritimeboundaries geometry. The test asserts zero intersection after buffering.
