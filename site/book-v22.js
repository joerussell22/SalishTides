/* Washington Waters Field Book V2.2 — Cover, Spreads 01-07, Salmon ID Field Key, and 6 Core Rigs.
   Mounts cleanly on /book (book.html), /read (read.html), and exports window.SalishCoreRigs for Recon cards.
   Label-free inline vector diagrams + separate HTML callouts + direct official agency links; zero held art; zero external commerce. */
(function () {
  "use strict";
  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  // Physically separate two-setup downrigger diagram (ZERO forked lure lines after one clip).
  // Top lane: Setup A (bowed wire -> green snubber -> ball TOP eye; 8-12 in REAR FIN EYE tether -> clip; ONE rod line -> shallow spoon).
  // Bottom lane: Setup B (separate wire -> green snubber -> ball TOP eye; 8-12 in REAR FIN EYE tether -> clip; ONE rod line -> flasher -> leader -> hoochie).
  var DOWNRIGGER_SEPARATE_SVG =
    '<svg class="bv22-plate-svg" viewBox="0 0 640 280" role="img" aria-label="Label-free downrigger diagram showing two physically separate non-forking setups: Setup A shallow spoon on one wire, ball top eye snubber, rear fin eye tether, and single clip; Setup B deeper flasher, leader, and hoochie on a separate wire, ball top eye snubber, rear fin eye tether, and single clip">' +
      '<rect width="640" height="280" fill="#142822"/>' +
      '<path d="M0 24 Q160 18 320 24 T640 24 L640 280 L0 280 Z" fill="#1E4641"/>' +
      '<line x1="16" y1="142" x2="624" y2="142" stroke="#D9B44A" stroke-width="1.2" stroke-dasharray="6 5" opacity="0.7"/>' +
      '<path d="M0 254 Q180 244 360 258 T640 248 L640 280 L0 280 Z" fill="#2A3C35"/>' +
      // Setup A (Top lane: shallow spoon — single rod line through single release clip)
      '<path d="M76 24 Q108 66 132 82" fill="none" stroke="#D9B44A" stroke-width="2.8"/>' +
      '<line x1="132" y1="82" x2="136" y2="96" stroke="#58B37A" stroke-width="5" stroke-linecap="round"/>' +
      '<circle cx="136" cy="108" r="11" fill="#0E1F1B" stroke="#F3EFE4" stroke-width="2"/>' +
      '<polygon points="146,104 164,100 164,116 146,112" fill="#0E1F1B" stroke="#F3EFE4" stroke-width="1.5"/>' +
      '<line x1="164" y1="108" x2="206" y2="108" stroke="#F3EFE4" stroke-width="2" stroke-dasharray="4 3"/>' +
      '<rect x="206" y="102" width="20" height="12" rx="3" fill="#C9A441" stroke="#142822" stroke-width="1.5"/>' +
      '<path d="M50 24 Q102 74 216 106" fill="none" stroke="#F3EFE4" stroke-width="1.8" stroke-dasharray="5 3"/>' +
      '<path d="M226 108 L412 108" fill="none" stroke="#E8C772" stroke-width="2"/>' +
      '<ellipse cx="446" cy="108" rx="32" ry="9" fill="#E8C772" stroke="#142822" stroke-width="1.5"/>' +
      '<path d="M478 108 L494 108 C502 108 504 118 494 120" fill="none" stroke="#F3EFE4" stroke-width="2" stroke-linecap="round"/>' +
      // Setup B (Bottom lane: deeper flasher + leader + hoochie — separate wire, separate clip, single rod line)
      '<path d="M76 148 Q108 186 132 200" fill="none" stroke="#D9B44A" stroke-width="2.8"/>' +
      '<line x1="132" y1="200" x2="136" y2="214" stroke="#58B37A" stroke-width="5" stroke-linecap="round"/>' +
      '<circle cx="136" cy="226" r="11" fill="#0E1F1B" stroke="#F3EFE4" stroke-width="2"/>' +
      '<polygon points="146,222 164,218 164,234 146,230" fill="#0E1F1B" stroke="#F3EFE4" stroke-width="1.5"/>' +
      '<line x1="164" y1="226" x2="206" y2="226" stroke="#F3EFE4" stroke-width="2" stroke-dasharray="4 3"/>' +
      '<rect x="206" y="220" width="20" height="12" rx="3" fill="#C9A441" stroke="#142822" stroke-width="1.5"/>' +
      '<path d="M50 148 Q102 192 216 224" fill="none" stroke="#F3EFE4" stroke-width="1.8" stroke-dasharray="5 3"/>' +
      '<path d="M226 226 L342 226" fill="none" stroke="#F3EFE4" stroke-width="1.8"/>' +
      '<polygon points="342,220 402,212 406,234 344,232" fill="#C9A441" stroke="#142822" stroke-width="1.5"/>' +
      '<line x1="406" y1="224" x2="494" y2="224" stroke="#F3EFE4" stroke-width="1.6"/>' +
      '<path d="M494 224 C506 212 528 214 542 224 C528 234 506 236 494 224 Z" fill="#F08A6C" stroke="#F3EFE4" stroke-width="1.3"/>' +
      '<path d="M542 224 L560 219 M542 224 L562 226 M542 224 L559 231" stroke="#F3EFE4" stroke-width="1.3"/>' +
    '</svg>';

  var CORE_RIGS = [
    {
      id: "downrigger-trolling",
      water: "salt",
      badge: "Saltwater · Two Separate Setups",
      title: "Downrigger Trolling (Shallow Spoon or Deeper Flasher)",
      summary: "Two physically separate boat setups (one rod line per release clip — never fork two lures from one clip): Setup A runs a shallow fluttering spoon; Setup B runs a deeper 11 in flasher, leader, and hoochie. On each setup, bowed downrigger wire clips via a green snubber to the ball TOP eye, and a separate 8–12 in tether connects the REAR FIN EYE to the release clip.",
      wac: "WA law: WAC 220-311-030(4) requires single-point barbless hooks for Puget Sound salmon; WAC 220-300-160(4) also accepts filed or pinched barbs. House choice: single factory-barbless hooks for clean release.",
      wacLinks: [
        { label: "WAC 220-311-030(4) Puget Sound salmon gear", href: "https://app.leg.wa.gov/WAC/default.aspx?cite=220-311-030" },
        { label: "WAC 220-300-160(4) barbless hook definition", href: "https://app.leg.wa.gov/WAC/default.aspx?cite=220-300-160" },
        { label: "WDFW Emergency Rules", href: "https://wdfw.wa.gov/fishing/regulations/emergency-rules" }
      ],
      svg: DOWNRIGGER_SEPARATE_SVG,
      callouts: [
        { k: "1 · Top eye (wire + snubber)", v: "Bowed downrigger wire -> green shock snubber -> cannonball TOP eye." },
        { k: "2 · Rear fin eye (tether)", v: "Separate 8–12 in tether from REAR FIN EYE to release clip (prevents line twist)." },
        { k: "3 · Setup A (Shallow spoon)", v: "One rod line through clip -> clean fluttering spoon (no flasher drag)." },
        { k: "4 · Setup B (Deeper hoochie)", v: "Separate rod/clip setup -> 11 in flasher -> 36–44 in leader -> UV hoochie." }
      ],
      checklist: [
        "10–15 lb finned cannonball + green snubber",
        "8–12 in rear-fin tether & adjustable release clip",
        "Trolling spoons (3.5–4 in) with single-point barbless hooks (house choice: factory-barbless)",
        "11 in flasher + 36–44 in 30–40 lb leader + hoochie",
        "Line-counter reel (remember surface depth vs MLLW chart)"
      ],
      mapHref: "./map?activity=boat&kind=hole&spot=possession-point"
    },
    {
      id: "shore-pier-buzz-bomb",
      water: "salt",
      badge: "Saltwater · Shore & Pier",
      title: "Shore / Pier Buzz Bomb",
      summary: "High-density sonic jig for Puget Sound beaches and public piers. Always slide a rubber bumper bead between the sliding jig body and your knot, rigged to a single-point barbless hook.",
      wac: "WA law: WAC 220-311-030(4) requires single-point barbless hooks for Puget Sound salmon; WAC 220-300-160(4) also accepts filed or pinched barbs. House choice: single factory-barbless siwash hook. Verify pier-specific WDFW rules.",
      wacLinks: [
        { label: "WAC 220-311-030(4) salmon hook rule", href: "https://app.leg.wa.gov/WAC/default.aspx?cite=220-311-030" },
        { label: "WAC 220-300-160(4) barbless definition", href: "https://app.leg.wa.gov/WAC/default.aspx?cite=220-300-160" },
        { label: "WDFW Fishing Regulations", href: "https://wdfw.wa.gov/fishing/regulations" }
      ],
      svg: '<svg class="bv22-plate-svg" viewBox="0 0 640 220" role="img" aria-label="Label-free Buzz Bomb rig showing main line through inline jig body, rubber bumper bead, and single-point barbless hook"><rect width="640" height="220" fill="#142822"/><path d="M0 32 Q160 24 320 32 T640 32 L640 220 L0 220 Z" fill="#1E4641"/><line x1="60" y1="110" x2="270" y2="110" stroke="#F3EFE4" stroke-width="2"/><polygon points="270,110 320,88 386,104 386,116 320,132" fill="#D9B44A" stroke="#142822" stroke-width="1.8"/><circle cx="398" cy="110" r="8" fill="#C9573B" stroke="#F3EFE4" stroke-width="1.6"/><path d="M406 110 L458 110 C474 110 480 128 464 134 C452 138 446 128 450 120" fill="none" stroke="#F3EFE4" stroke-width="3" stroke-linecap="round"/><path d="M120 156 Q220 190 320 156 T520 156" fill="none" stroke="#E8C772" stroke-width="1.8" stroke-dasharray="5 4"/></svg>',
      callouts: [
        { k: "1 · Main line / leader", v: "15–20 lb braid to 12–15 lb fluoro leader threaded through jig." },
        { k: "2 · Sliding sonic body", v: "2–3 in Buzz Bomb slides up line on strike so fish cannot use weight as leverage." },
        { k: "3 · Rubber bumper bead", v: "Mandatory soft bead between jig base and knot to prevent cut-offs." },
        { k: "4 · Single-point barbless hook", v: "Legal: single-point barbless (filed/pinched accepted under WAC 220-300-160(4)). House choice: factory-barbless siwash." }
      ],
      checklist: [
        "8'6\"–9'6\" medium spinning rod + 3000/4000 reel",
        "2–3 in Buzz Bombs (pink, pearl, green/silver)",
        "Soft rubber bumper beads (spares)",
        "Single-point barbless siwash hooks (#1/0–#2/0; house choice: factory-barbless)",
        "Long-handled pier net or knotless landing net"
      ],
      mapHref: "./map?activity=shore&kind=place&spot=pier%3AEdmonds%20Pier"
    },
    {
      id: "pier-squid",
      water: "salt",
      badge: "Saltwater · Pier (WAC 220-330-120(9))",
      title: "Pier Squid — 1 Line, 4 Lures Max",
      summary: "Vertical nighttime pier rig under dock lights. Space glow squid jigs cleanly on short dropper loops with a light bottom weight — strictly one line and maximum 4 squid lures/jigs under WAC 220-330-120(9).",
      wac: "WA law: WAC 220-330-120(9) allows one line, maximum 4 squid lures/jigs, and conventional hooks limited to 9 points total. Separate from salmon/bottomfish gear; verify current WDFW squid regulations.",
      wacLinks: [
        { label: "WAC 220-330-120(9) squid gear rules", href: "https://app.leg.wa.gov/WAC/default.aspx?cite=220-330-120" },
        { label: "WDFW Shellfishing Regulations", href: "https://wdfw.wa.gov/fishing/shellfishing-regulations" }
      ],
      svg: '<svg class="bv22-plate-svg" viewBox="0 0 640 240" role="img" aria-label="Label-free pier squid rig showing one vertical line with up to four spaced glow squid jigs and bottom sinker"><rect width="640" height="240" fill="#0E1F1B"/><rect x="0" y="20" width="640" height="220" fill="#173835"/><line x1="320" y1="20" x2="320" y2="212" stroke="#F3EFE4" stroke-width="2"/><g fill="#E8C772" stroke="#142822" stroke-width="1.3"><ellipse cx="268" cy="64" rx="26" ry="8"/><ellipse cx="372" cy="102" rx="26" ry="8"/><ellipse cx="268" cy="140" rx="26" ry="8"/><ellipse cx="372" cy="178" rx="26" ry="8"/></g><path d="M320 64 L294 64 M320 102 L346 102 M320 140 L294 140 M320 178 L346 178" stroke="#F3EFE4" stroke-width="1.6"/><ellipse cx="320" cy="216" rx="10" ry="12" fill="#8A6A12" stroke="#F3EFE4" stroke-width="1.4"/></svg>',
      callouts: [
        { k: "1 · WAC 220-330-120(9) cap", v: "One line, max 4 squid lures/jigs, and conventional hooks max 9 points total (1–2 jigs is plenty to start)." },
        { k: "2 · Dropper spacing", v: "Space 12–18 in apart on 10–12 lb mono/fluoro so jigs stay clear." },
        { k: "3 · Bottom weight", v: "1/2–1 oz bell sinker below the lowest jig keeps line vertical in pier current." },
        { k: "4 · Lift-pause cadence", v: "Short gentle lift and 3-second pause; steady retrieve on dead-weight feel." }
      ],
      checklist: [
        "Light/medium spinning rod + 10–15 lb line (one line only)",
        "1–4 glow squid jigs (pink, green, orange; max 4 lures)",
        "1/2–1 oz snap sinkers + small swivels",
        "UV flashlight to charge glow bodies",
        "5-gallon bucket + headlamp (red mode)"
      ],
      mapHref: "./map?activity=shore&kind=place&spot=pier%3AEdmonds%20Pier"
    },
    {
      id: "river-slip-float-soft-bead",
      water: "fresh",
      badge: "Freshwater · River Drift",
      title: "River Slip-Float & Soft Bead",
      summary: "Controlled drag-free drift through river current seams. Adjust depth cleanly by sliding the bobber stop so the soft bead drifts naturally just above bottom cobble without snagging.",
      wac: "Check WDFW river-specific selective gear rules (single-point barbless hooks where required — WAC 220-300-160(4) accepts filed or pinched barbs — wild release, and seasonal closures).",
      wacLinks: [
        { label: "WDFW Fishing Regulations", href: "https://wdfw.wa.gov/fishing/regulations" },
        { label: "WDFW Emergency Rules", href: "https://wdfw.wa.gov/fishing/regulations/emergency-rules" },
        { label: "USGS WA River Gauges", href: "https://waterdata.usgs.gov/wa/nwis/rt" }
      ],
      svg: '<svg class="bv22-plate-svg" viewBox="0 0 640 240" role="img" aria-label="Label-free river slip-float and soft bead diagram showing bobber stop, sliding float, inline weight, swivel, pegged soft bead, and single barbless hook"><rect width="640" height="240" fill="#142822"/><path d="M0 54 Q160 48 320 54 T640 54 L640 240 L0 240 Z" fill="#1E4A45"/><path d="M0 212 Q160 198 320 214 T640 202 L640 240 L0 240 Z" fill="#3B4539"/><line x1="90" y1="54" x2="210" y2="54" stroke="#F3EFE4" stroke-width="2"/><circle cx="210" cy="40" r="4" fill="#C9573B"/><ellipse cx="210" cy="58" rx="11" ry="20" fill="#D9B44A" stroke="#142822" stroke-width="1.6"/><line x1="210" y1="78" x2="242" y2="140" stroke="#F3EFE4" stroke-width="1.8"/><rect x="237" y="132" width="10" height="22" rx="4" fill="#9FB2A9" stroke="#142822"/><circle cx="242" cy="162" r="4" fill="#D9B44A"/><path d="M242 166 Q300 184 378 182" fill="none" stroke="#F3EFE4" stroke-width="1.5"/><circle cx="348" cy="183" r="8" fill="#F08A6C" stroke="#142822" stroke-width="1.2"/><path d="M378 182 L398 182 C408 182 410 196 398 198 C390 199 387 192 390 188" fill="none" stroke="#F3EFE4" stroke-width="2.5" stroke-linecap="round"/></svg>',
      callouts: [
        { k: "1 · Bobber stop & bead", v: "Slide stop up/down main line to match slot depth in seconds." },
        { k: "2 · Sliding float", v: "1/2–1 oz EVA/balsa float rides upright when balanced by inline weight." },
        { k: "3 · Inline weight & swivel", v: "Matches float rating; swivel prevents leader twist." },
        { k: "4 · Pegged soft bead", v: "8–12 mm soft bead pegged 1.5–2 in above a single-point barbless #2–#4 octopus hook." }
      ],
      checklist: [
        "9'6\"–10'6\" drift/float rod + 20–30 lb braid main line",
        "Bobber stops + small stop beads + 1/2–3/4 oz slip floats",
        "Matched inline sinkers + #7 barrel swivels",
        "8–12 lb fluorocarbon leader + soft beads + T-stops",
        "Single-point barbless octopus hooks (#2–#4; house choice: factory-barbless)"
      ],
      mapHref: "./map?activity=rivers"
    },
    {
      id: "bank-plunking-3way",
      water: "fresh",
      badge: "Freshwater · Bank Plunking",
      title: "Bank Plunking 3-Way",
      summary: "Stationary river-bank rig for high or murky flows where fish hug nearshore travel lanes. A lighter sinker dropper breaks cleanly if wedged in rock while keeping your buoyant Spin-N-Glo spinning off bottom.",
      wac: "Verify WDFW river bait/selective-gear rules, barbless requirements (WAC 220-300-160(4) accepts filed or pinched barbs), and public bank access boundaries.",
      wacLinks: [
        { label: "WDFW Fishing Regulations", href: "https://wdfw.wa.gov/fishing/regulations" },
        { label: "WDFW Emergency Rules", href: "https://wdfw.wa.gov/fishing/regulations/emergency-rules" },
        { label: "USGS WA River Gauges", href: "https://waterdata.usgs.gov/wa/nwis/rt" }
      ],
      svg: '<svg class="bv22-plate-svg" viewBox="0 0 640 240" role="img" aria-label="Label-free bank plunking 3-way swivel rig showing main line, lighter sinker dropper to pyramid weight, and floating Spin-N-Glo leader"><rect width="640" height="240" fill="#142822"/><path d="M0 44 L640 44 L640 240 L0 240 Z" fill="#1E4641"/><path d="M0 206 L640 212 L640 240 L0 240 Z" fill="#3B4539"/><line x1="70" y1="68" x2="250" y2="148" stroke="#F3EFE4" stroke-width="2"/><circle cx="250" cy="148" r="8" fill="#D9B44A" stroke="#142822" stroke-width="1.6"/><line x1="250" y1="156" x2="250" y2="202" stroke="#9FB2A9" stroke-width="1.4" stroke-dasharray="4 3"/><polygon points="250,194 236,214 264,214" fill="#6E7F78" stroke="#F3EFE4" stroke-width="1.3"/><path d="M258 148 Q356 128 452 134" fill="none" stroke="#F3EFE4" stroke-width="1.7"/><circle cx="436" cy="134" r="10" fill="#E8C772" stroke="#142822" stroke-width="1.5"/><polygon points="436,124 446,112 426,116" fill="#F08A6C"/><polygon points="436,144 446,156 426,152" fill="#F08A6C"/><path d="M452 134 L472 134 C482 134 484 148 472 150" fill="none" stroke="#F3EFE4" stroke-width="2.5" stroke-linecap="round"/></svg>',
      callouts: [
        { k: "1 · Heavy main line", v: "30–50 lb braid/mono holds steady in heavy river current." },
        { k: "2 · 3-way swivel", v: "Separates sinker dropper from presentation leader cleanly." },
        { k: "3 · Lighter sinker dropper", v: "12–18 in of 10–12 lb mono to 3–6 oz pyramid sinker (breaks free on snags)." },
        { k: "4 · Buoyant leader", v: "24–36 in leader to winged Spin-N-Glo + single-point barbless hook (bait only where legal)." }
      ],
      checklist: [
        "10'–11' heavy plunking rod + sturdy sand spike / rod holder",
        "Heavy 3-way swivels + 10–12 lb breakaway dropper mono",
        "3–6 oz pyramid or flat bank sinkers",
        "Size #2–#0 Spin-N-Glos + beads + single-point barbless hooks",
        "Clip-on rod bell + spare leaders"
      ],
      mapHref: "./map?activity=rivers"
    },
    {
      id: "lake-dodger-spoon-leech",
      water: "fresh",
      badge: "Freshwater · Lake Dual-Path",
      title: "Lake Dodger/Spoon + Balanced Leech",
      summary: "Two separate Washington lake setups covering both boat and shore/tube anglers: Setup A slow-troll dodger + micro spoon for trout/kokanee; Setup B slip-indicator + horizontal balanced leech suspended along drop-offs.",
      wac: "Check WDFW lake rules (two-pole endorsement, selective gear lakes, and bass/kokanee/trout limits).",
      wacLinks: [
        { label: "WDFW Catchable Trout Plants", href: "https://wdfw.wa.gov/fishing/reports/stocking/trout-plants" },
        { label: "WDFW Fishing Regulations", href: "https://wdfw.wa.gov/fishing/regulations" }
      ],
      svg: '<svg class="bv22-plate-svg" viewBox="0 0 640 240" role="img" aria-label="Label-free lake dual-setup diagram showing slow-troll dodger and micro spoon separated from slip-indicator balanced leech"><rect width="640" height="240" fill="#142822"/><path d="M0 36 L640 36 L640 240 L0 240 Z" fill="#1B4440"/><path d="M70 86 L200 86" stroke="#F3EFE4" stroke-width="1.8"/><polygon points="200,80 272,72 276,94 202,92" fill="#D9B44A" stroke="#142822" stroke-width="1.5"/><line x1="276" y1="84" x2="360" y2="84" stroke="#F3EFE4" stroke-width="1.5"/><ellipse cx="382" cy="84" rx="20" ry="7" fill="#F08A6C" stroke="#F3EFE4" stroke-width="1.3"/><line x1="120" y1="138" x2="490" y2="138" stroke="#E8C772" stroke-width="1" stroke-dasharray="4 4"/><circle cx="240" cy="146" r="10" fill="#C9573B" stroke="#F3EFE4" stroke-width="1.5"/><line x1="240" y1="156" x2="240" y2="196" stroke="#F3EFE4" stroke-width="1.5"/><path d="M226 196 L256 196" stroke="#D9B44A" stroke-width="5" stroke-linecap="round"/><circle cx="228" cy="196" r="4" fill="#F3EFE4"/><path d="M256 196 C272 192 284 196 292 200" stroke="#7BD0A2" stroke-width="3" fill="none" stroke-linecap="round"/></svg>',
      callouts: [
        { k: "1 · Setup A: Dodger", v: "4–5 in low-drag dodger trolled at 1.0–1.5 mph imparts wide action." },
        { k: "2 · Setup A: Short leader", v: "10–14 in 6–10 lb fluoro leader to micro spoon, Wedding Ring, or kokanee hoochie." },
        { k: "3 · Setup B: Indicator", v: "Slip indicator set 2–4 ft above submerged weed edge or drop-off." },
        { k: "4 · Setup B: Balanced leech", v: "90° jig hook + forward bead hangs horizontally in the slight wind chop." }
      ],
      checklist: [
        "Ultralight/light rod (6'6\"–7'6\") + 6–8 lb fluorocarbon",
        "4–5 in dodgers + micro spoons / kokanee hoochies",
        "Slip strike indicators + split shot",
        "Balanced leeches (#10–#12, black, olive, maroon)",
        "Thermometer / depth note for summer thermocline"
      ],
      mapHref: "./map?activity=rivers&water=fresh"
    }
  ];

  var SPREADS = [
    {
      num: "01",
      id: "spread-01-current",
      title: "When does the current turn?",
      svg: '<svg class="bv22-plate-svg" viewBox="0 0 640 250" role="img" aria-label="Label-free submerged ledge diagram showing high tide water level separate from channel current slack"><rect width="640" height="250" fill="#142822"/><path d="M0 44 Q160 36 320 44 T640 44 L640 250 L0 250 Z" fill="#1C4642"/><line x1="0" y1="68" x2="640" y2="68" stroke="#E8C772" stroke-width="1.5" stroke-dasharray="6 4"/><path d="M0 142 L200 142 L280 218 L640 218 L640 250 L0 250 Z" fill="#2A3B34" stroke="#8A6A12" stroke-width="1.5"/><path d="M120 104 L260 104" stroke="#F3EFE4" stroke-width="3" stroke-linecap="round"/><polygon points="260,98 276,104 260,110" fill="#F3EFE4"/><path d="M360 112 Q420 112 480 112" stroke="#D9B44A" stroke-width="3" stroke-dasharray="8 6"/><circle cx="420" cy="112" r="14" fill="none" stroke="#D9B44A" stroke-width="2.5"/></svg>',
      callouts: [
        { k: "A · Submerged ledge", v: "Current pushes bait across shelf breaks; salmon stage on the down-current edge." },
        { k: "B · High tide height", v: "Vertical water level (NOAA Tide station) — NOT when horizontal flow stops." },
        { k: "C · Channel slack", v: "Horizontal flow reversal (separate NOAA Current station) can lag high/low tide by 30–90+ min." }
      ],
      body: "Never infer slack water from a high or low tide time. Vertical tide height and horizontal tidal current come from two separate NOAA CO-OPS station networks. Check your nearest current station for actual slack and flood/ebb direction, and treat any ±30 min fishing window as a planning convention rather than measured weak-current duration.",
      mapHref: "./map?activity=boat&kind=hole&spot=jefferson-head",
      mapLabel: "Plot Jefferson Head on Chart",
      specs: [
        { text: "Tides: vertical height in ft MLLW — ", label: "NOAA CO-OPS Tide Predictions", href: "https://tidesandcurrents.noaa.gov/tide_predictions.html" },
        { text: "Currents: horizontal velocity (kt, flood/ebb/slack) — ", label: "NOAA CO-OPS Current Predictions", href: "https://tidesandcurrents.noaa.gov/noaacurrents/Predictions" },
        { text: "Datum reference: ", label: "NOAA Seattle MLLW Datums (9447130)", href: "https://tidesandcurrents.noaa.gov/datums.html?id=9447130" },
        { text: "Safety fence: Planning only, not navigation. Local wind and bathymetry shift actual flow." }
      ]
    },
    {
      num: "02",
      id: "spread-02-beach",
      title: "What lies under the beach?",
      svg: '<svg class="bv22-plate-svg" viewBox="0 0 640 250" role="img" aria-label="Label-free intertidal beach cross-section comparing horse clam tip flap with smooth geoduck neck"><rect width="640" height="250" fill="#142822"/><rect x="0" y="56" width="640" height="194" fill="#3D4438"/><path d="M0 56 Q180 48 360 58 T640 52" fill="none" stroke="#D9B44A" stroke-width="2"/><ellipse cx="195" cy="184" rx="46" ry="30" fill="#C9B79C" stroke="#142822" stroke-width="2"/><rect x="180" y="72" width="30" height="90" rx="10" fill="#A99679" stroke="#142822" stroke-width="1.6"/><path d="M174 72 L195 62 L216 72" fill="#2A261E" stroke="#F3EFE4" stroke-width="1.6"/><ellipse cx="445" cy="196" rx="40" ry="26" fill="#EFE6D0" stroke="#142822" stroke-width="2"/><rect x="427" y="64" width="36" height="114" rx="14" fill="#E3D2B6" stroke="#142822" stroke-width="1.6"/><ellipse cx="445" cy="64" rx="16" ry="5" fill="#C9A441" stroke="#142822" stroke-width="1.4"/></svg>',
      callouts: [
        { k: "A · Horse clam (leathery flap)", v: "Dark leathery tip flaps (pads) fold over the siphon tip; shell gapes slightly." },
        { k: "B · Geoduck (smooth neck)", v: "Smooth, pale-tan siphon with NO leathery tip pads; cannot retract fully into shell." },
        { k: "C · Biotoxin & beach check", v: "ALWAYS check WA DOH Shellfish Safety Map AND WDFW beach season before digging." }
      ],
      body: "Intertidal Puget Sound flats hold littlenecks, butter clams, horse clams, and geoducks side by side. Separate horse clams from geoducks by checking the siphon tip before digging—and remember marine biotoxins (PSP, domoic acid) cannot be cooked out or seen by eye.",
      mapHref: "./map?activity=clam",
      mapLabel: "Plot Clam Beaches & DOH Status",
      specs: [
        { text: "Biotoxin & pollution status: ", label: "WA DOH Shellfish Safety Map", href: "https://doh.wa.gov/shellfishsafety" },
        { text: "Clam & bivalve identification: ", label: "WA DOH Shellfish Identification Guide", href: "https://doh.wa.gov/community-and-environment/shellfish/recreational-shellfish/illness-prevention/identification" },
        { text: "Public beach seasons & bag limits: ", label: "WDFW Public Shellfish Beaches", href: "https://wdfw.wa.gov/places-to-go/shellfish-beaches" },
        { text: "Planning only, not navigation. Never harvest when status is unknown or unverified." }
      ]
    },
    {
      num: "03",
      id: "spread-03-downrigger",
      title: "Two lines, two jobs",
      svg: DOWNRIGGER_SEPARATE_SVG,
      callouts: [
        { k: "A · Downrigger wire -> TOP eye", v: "Bowed wire meets the green snubber clipped to the cannonball TOP eye." },
        { k: "B · 8–12 in tether -> REAR FIN EYE", v: "Separate 8–12 in tether connects REAR FIN EYE to the release clip." },
        { k: "C · Separate setups (no fork)", v: "One rod line runs through one clip to ONE terminal setup: Setup A shallow spoon OR separate Setup B deeper flasher/leader/hoochie." },
        { k: "D · Surface vs MLLW depth", v: "Line counter reads depth below SURFACE; NOAA chart contours read depth below MLLW (add tide height!)." }
      ],
      body: "Downrigger rigging separates weight control from fish fighting. Keep the heavy cannonball load on the TOP eye with a green shock snubber, trail the release clip 8–12 inches off the REAR FIN EYE so lines never twist on descent, keep each rod/clip physically separate (one rod line to one terminal setup), and adjust line-counter depth for blowback plus current tide height above MLLW.",
      mapHref: "./map?activity=boat&kind=hole&spot=possession-point",
      mapLabel: "Plot Possession Bar & Depth Contours",
      specs: [
        { text: "Bottom contours (ft below MLLW — add tide height for surface depth): ", label: "NOAA Office of Coast Survey Nautical Charts", href: "https://nauticalcharts.noaa.gov/" },
        { text: "WA law — single-point barbless hooks for Puget Sound salmon: ", label: "WAC 220-311-030(4)", href: "https://app.leg.wa.gov/WAC/default.aspx?cite=220-311-030" },
        { text: "Barbless hook definition (filed or pinched barbs also accepted; house choice: single factory-barbless): ", label: "WAC 220-300-160(4)", href: "https://app.leg.wa.gov/WAC/default.aspx?cite=220-300-160" },
        { text: "Always verify current closures: ", label: "WDFW Emergency Rules", href: "https://wdfw.wa.gov/fishing/regulations/emergency-rules" }
      ]
    },
    {
      num: "04",
      id: "spread-04-squid-crab",
      title: "Squid, spoons and crab pots",
      svg: '<svg class="bv22-plate-svg" viewBox="0 0 640 250" role="img" aria-label="Label-free diagram separating inline green diving planer with spoon, pier squid one-line 4-lure max rig, and weighted crab pot"><rect width="640" height="250" fill="#142822"/><rect x="0" y="34" width="640" height="216" fill="#1C4642"/><line x1="20" y1="68" x2="148" y2="118" stroke="#F3EFE4" stroke-width="2"/><polygon points="148,112 206,104 202,126 146,124" fill="#58B37A" stroke="#F3EFE4" stroke-width="1.5"/><line x1="204" y1="116" x2="278" y2="116" stroke="#F3EFE4" stroke-width="1.6"/><ellipse cx="302" cy="116" rx="22" ry="7" fill="#E8C772" stroke="#142822" stroke-width="1.4"/><line x1="398" y1="34" x2="398" y2="212" stroke="#F3EFE4" stroke-width="1.8"/><g fill="#E8C772"><ellipse cx="372" cy="76" rx="16" ry="5"/><ellipse cx="424" cy="110" rx="16" ry="5"/><ellipse cx="372" cy="144" rx="16" ry="5"/><ellipse cx="424" cy="178" rx="16" ry="5"/></g><line x1="546" y1="34" x2="546" y2="196" stroke="#D9B44A" stroke-width="2.2"/><ellipse cx="546" cy="36" rx="16" ry="9" fill="#C9573B" stroke="#F3EFE4" stroke-width="1.5"/><rect x="506" y="196" width="80" height="34" rx="6" fill="none" stroke="#F3EFE4" stroke-width="2.2"/></svg>',
      callouts: [
        { k: "A · Inline green diving planer", v: "Separate boat setup with NO downrigger ball: green inline planer aft -> leader -> spoon." },
        { k: "B · Pier squid (WAC 220-330-120(9))", v: "Separate pier setup under lights: one line, max 4 squid lures/jigs, conventional hooks max 9 points total." },
        { k: "C · Crab pots & weighted line", v: "Weighted sinking line, red/white buoy with contact ID, rot-cord escape panel, and WDFW CRC." }
      ],
      body: "Keep three distinct fisheries cleanly separated: inline diving planers let small boats run spoons without a downrigger ball; pier squid rigs are strictly capped at one line, four lures max, and 9 total conventional hook points; and Puget Sound crab pots require weighted line, rot cord, escape rings, and open-day verification.",
      mapHref: "./map?activity=crab",
      mapLabel: "Plot Crab & Pier Areas",
      specs: [
        { text: "Squid gear limit (1 line, max 4 lures, 9 points total on conventional hooks): ", label: "WAC 220-330-120(9)", href: "https://app.leg.wa.gov/WAC/default.aspx?cite=220-330-120" },
        { text: "Crab gear & open days: ", label: "WDFW Recreational Crabbing Rules", href: "https://wdfw.wa.gov/fishing/shellfishing-regulations/crab" },
        { text: "In-season changes: ", label: "WDFW Emergency Rules", href: "https://wdfw.wa.gov/fishing/regulations/emergency-rules" }
      ]
    },
    {
      num: "05",
      id: "spread-05-seam",
      title: "Read the seam from the bank",
      svg: '<svg class="bv22-plate-svg" viewBox="0 0 640 250" role="img" aria-label="Label-free top-down river seam diagram showing closer equal-time float steps in slow inner water and wider steps in fast outer water"><rect width="640" height="250" fill="#142822"/><path d="M0 0 L640 0 L640 62 Q320 74 0 58 Z" fill="#3A473B"/><rect x="0" y="60" width="640" height="190" fill="#1C4642"/><path d="M0 132 Q220 144 440 128 T640 136" fill="none" stroke="#E8C772" stroke-width="2.5" stroke-dasharray="7 5"/><g fill="#D9B44A" stroke="#142822" stroke-width="1.4"><circle cx="90" cy="100" r="7"/><circle cx="145" cy="103" r="7"/><circle cx="204" cy="106" r="7"/><circle cx="268" cy="106" r="7"/><circle cx="334" cy="104" r="7"/></g><g fill="#F08A6C" stroke="#142822" stroke-width="1.4"><circle cx="90" cy="186" r="7"/><circle cx="218" cy="188" r="7"/><circle cx="358" cy="184" r="7"/><circle cx="512" cy="188" r="7"/></g></svg>',
      callouts: [
        { k: "A · Equal time steps (slow inside)", v: "Float markers stay closely spaced in walking-speed inner seam water where fish conserve energy." },
        { k: "B · Current seam", v: "Shear line between fast main flow and softer bank water funnels food directly past resting fish." },
        { k: "C · Equal time steps (fast outside)", v: "Wide gaps show rapid main-channel flow; mend line upstream to keep the float upright and drag-free." }
      ],
      body: "Before casting, watch a leaf or bubble drift down both sides of the seam. Equal time intervals land closer together in walking-speed water and stretch far apart in the heavy main tongue. Fish travel and hold along that boundary—keep your float drifting upright at seam speed.",
      mapHref: "./map?activity=rivers",
      mapLabel: "Plot WA Rivers & USGS Flows",
      specs: [
        { text: "Real-time river cfs & gauge height: ", label: "USGS Water Data — Washington", href: "https://waterdata.usgs.gov/wa/nwis/rt" },
        { text: "River reach rules & closures: ", label: "WDFW Fishing Regulations", href: "https://wdfw.wa.gov/fishing/regulations" },
        { text: "In-season emergency rules: ", label: "WDFW Emergency Rules", href: "https://wdfw.wa.gov/fishing/regulations/emergency-rules" }
      ]
    },
    {
      num: "06",
      id: "spread-06-lake",
      title: "Timber, basalt and a changing shoreline",
      svg: '<svg class="bv22-plate-svg" viewBox="0 0 640 250" role="img" aria-label="Label-free lake vs fluctuating reservoir cross-section showing same-depth temperature and oxygen thermocline band"><rect width="640" height="250" fill="#142822"/><path d="M0 44 L310 44 L310 250 L0 250 Z" fill="#1E4641"/><path d="M330 78 L640 78 L640 250 L330 250 Z" fill="#1A3D3B"/><line x1="330" y1="44" x2="640" y2="44" stroke="#E8C772" stroke-width="1.5" stroke-dasharray="5 4"/><rect x="0" y="128" width="310" height="36" fill="rgba(217,180,74,0.28)"/><rect x="330" y="128" width="310" height="36" fill="rgba(217,180,74,0.28)"/><path d="M0 198 Q120 218 310 192 L310 250 L0 250 Z" fill="#2F3D34"/><path d="M330 176 L410 176 L450 222 L640 216 L640 250 L330 250 Z" fill="#3B3A33"/></svg>',
      callouts: [
        { k: "A · Natural lake (timber shore)", v: "Relatively stable waterline; submerged wood, weed edges, and inlet points hold fish." },
        { k: "B · Drawdown reservoir (basalt)", v: "Fluctuating pool level exposes ramps and shifts nearshore structure—verify usable launch depth." },
        { k: "C · Temp / O₂ band", v: "Summer thermal stratification concentrates trout & kokanee where cool temperature and dissolved oxygen overlap." },
        { k: "D · Stocking plan vs actual", v: "WDFW annual stocking plans are projections—always verify actual WDFW Hatchery Trout Plants before driving." }
      ],
      body: "Westside timber lakes and eastside basalt reservoirs behave like two different worlds. Track pool elevation on drawdown reservoirs before launching, look for the cool oxygenated band in warm months, and never confuse an annual WDFW stocking plan with actual planted fish.",
      mapHref: "./map?activity=rivers&water=fresh",
      mapLabel: "Plot Lakes, Ramps & Stocking",
      specs: [
        { text: "Actual planted fish (vs annual plan): ", label: "WDFW Catchable Trout Plant Reports", href: "https://wdfw.wa.gov/fishing/reports/stocking/trout-plants" },
        { text: "Reservoir & lake gauge data: ", label: "USGS Water Data — Washington", href: "https://waterdata.usgs.gov/wa/nwis/rt" },
        { text: "Lake regulations & access: ", label: "WDFW Fishing Regulations", href: "https://wdfw.wa.gov/fishing/regulations" }
      ]
    },
    {
      num: "07",
      id: "spread-07-salmon-id",
      title: "Start at the tail, then check the mouth",
      svg: '<svg class="bv22-plate-svg" viewBox="0 0 640 230" role="img" aria-label="Label-free Pacific salmon silhouette highlighting tail spotting lobes, caudal peduncle, gums, and adipose fin"><rect width="640" height="230" fill="#142822"/><path d="M96 115 C165 62 340 58 468 96 L544 64 L520 115 L544 166 L468 134 C340 172 165 168 96 115 Z" fill="#6F8E82" stroke="#F3EFE4" stroke-width="2"/><path d="M406 80 Q418 68 430 84" fill="#D9B44A" stroke="#142822" stroke-width="1.5"/><circle cx="136" cy="105" r="5" fill="#0E1F1B"/><path d="M96 115 L146 122" stroke="#0E1F1B" stroke-width="3"/><circle cx="516" cy="84" r="2.8" fill="#142822"/><circle cx="526" cy="96" r="2.8" fill="#142822"/><circle cx="516" cy="144" r="2.8" fill="#142822"/><circle cx="526" cy="132" r="2.8" fill="#142822"/><circle cx="496" cy="115" r="24" fill="none" stroke="#D9B44A" stroke-width="2" stroke-dasharray="4 3"/><circle cx="122" cy="118" r="22" fill="none" stroke="#E8C772" stroke-width="2" stroke-dasharray="4 3"/></svg>',
      callouts: [
        { k: "1 · Start at the tail", v: "Check BOTH lobes vs UPPER lobe only vs oval spots vs spotless narrow wrist." },
        { k: "2 · Confirm at the mouth", v: "Always check a SECOND feature: gum color along lower tooth line (black vs white)." },
        { k: "3 · Adipose clip rule", v: "A clipped adipose fin ALONE NEVER establishes retention—confirm species, size, area, and emergency rules." }
      ],
      body: "In bright ocean chrome, five Pacific salmon species look deceptively alike. Work the field key below one tail at a time, always verify a second feature against the official WDFW Salmon ID photo key, and release any fish you cannot identify with 100% certainty.",
      mapHref: "./map?activity=boat",
      mapLabel: "Open Marine Areas & Rules",
      specs: [
        { text: "Official photo key: ", label: "WDFW Pacific Salmon Identification Card (PDF)", href: "https://wdfw.wa.gov/sites/default/files/2024-08/pacific-salmon-id-card-2024-4.pdf" },
        { text: "Marine Area rules & selective gear: ", label: "WDFW Sport Fishing Regulations", href: "https://wdfw.wa.gov/fishing/regulations" },
        { text: "Current closures & openings: ", label: "WDFW Emergency Rules", href: "https://wdfw.wa.gov/fishing/regulations/emergency-rules" },
        { text: "Legal fence: Clip status alone never establishes retention. Planning only, not navigation." }
      ],
      salmonKey: [
        { name: "Chinook (King)", tail: "Small round black spots on BOTH upper and lower tail lobes.", mouth: "Black gums along base of lower teeth; black mouth interior.", second: "Verify both tail lobes + black lower gumline." },
        { name: "Pink (Humpy)", tail: "LARGE oval black spots on BOTH tail lobes.", mouth: "White mouth, black gums; very fine scales.", second: "Oval spots (larger than Chinook's pin-dots) + tiny scales." },
        { name: "Coho (Silver)", tail: "Spots on UPPER tail lobe ONLY (or very few); wide tail wrist.", mouth: "WHITE gums along lower tooth line; dark tongue.", second: "Upper-lobe spots + white gums at tooth bases." },
        { name: "Chum (Dog)", tail: "NO black spots on tail; faint silver streaks; NARROW caudal peduncle (tail wrist).", mouth: "White tip on anal fin; subtle calico bars near shore.", second: "Spotless tail + narrow tail wrist + white-tipped anal fin." },
        { name: "Sockeye (Red)", tail: "NO black spots on tail; bright blue-green back in salt.", mouth: "White gums; long, fine, closely-spaced gill rakers (28+).", second: "Spotless tail + fine closely-spaced gill rakers; verify WDFW photo key." }
      ]
    }
  ];

  window.SalishCoreRigs = {
    list: CORE_RIGS,
    spreads: SPREADS,
    byId: function (id) { return CORE_RIGS.find(function (r) { return r.id === id; }) || null; },
    forWaterType: function (isMarine) {
      return CORE_RIGS.filter(function (r) { return r.water === (isMarine ? "salt" : "fresh"); });
    }
  };

  function renderSpecLi(s) {
    if (typeof s === "string") return "<li>" + esc(s) + "</li>";
    var link = s.href ? '<a href="' + esc(s.href) + '" target="_blank" rel="noopener noreferrer">' + esc(s.label || s.href) + "</a>" : "";
    return "<li>" + esc(s.text || "") + link + "</li>";
  }

  var PLOT_HANDOFF_KEY = "st_plot_rig_v1";
  var PLOT_HANDOFF_TTL_MS = 5 * 60 * 1000;
  function validRigId(id) {
    return typeof id === "string" && CORE_RIGS.some(function (r) { return r.id === id; }) ? id : null;
  }
  function packKey(rigId, idx) { return "st_pack_v22_" + rigId + "_" + idx; }
  function checkedPackIndices(rig) {
    var out = [];
    if (!rig || !Array.isArray(rig.checklist)) return out;
    for (var i = 0; i < rig.checklist.length; i++) {
      try { if (localStorage.getItem(packKey(rig.id, i)) === "1") out.push(i); } catch (e) {}
    }
    return out;
  }
  function canonicalSpotFromHref(href) {
    try {
      var q = new URLSearchParams(String(href || "").split("?")[1] || "");
      return (q.get("spot") || "").trim().toLowerCase();
    } catch (e) { return ""; }
  }
  function savePlotRigHandoff(rigId) {
    var id = validRigId(rigId);
    if (!id) return false;
    var rig = CORE_RIGS.find(function (r) { return r.id === id; });
    if (!rig) return false;
    try {
      sessionStorage.setItem(PLOT_HANDOFF_KEY, JSON.stringify({
        rig: id,
        spot: canonicalSpotFromHref(rig.mapHref),
        checked: checkedPackIndices(rig),
        ts: Date.now()
      }));
      return true;
    } catch (e) { return false; }
  }
  function peekPlotRigHandoff(activeGroup, cardSpot, heading) {
    var raw = null;
    try { raw = sessionStorage.getItem(PLOT_HANDOFF_KEY); } catch (e) { return null; }
    if (!raw) return null;
    var parsed = null;
    try { parsed = JSON.parse(raw); } catch (e) {
      try { sessionStorage.removeItem(PLOT_HANDOFF_KEY); } catch (e2) {}
      return null;
    }
    var id = parsed && validRigId(parsed.rig);
    if (!id || (parsed.ts && Math.abs(Date.now() - Number(parsed.ts)) > PLOT_HANDOFF_TTL_MS)) {
      try { sessionStorage.removeItem(PLOT_HANDOFF_KEY); } catch (e) {}
      return null;
    }
    var rig = CORE_RIGS.find(function (r) { return r.id === id; });
    if (!rig || rig.water !== activeGroup) return null;
    var handoffSpot = String(parsed.spot || "").trim().toLowerCase();
    var normCardSpot = String(cardSpot || "").trim().toLowerCase();
    var matchesSpot = !handoffSpot || (normCardSpot && normCardSpot === handoffSpot) ||
      (handoffSpot === "pier:edmonds pier" && /\bedmonds\b/.test(heading) && /\bpier\b/.test(heading));
    if (!matchesSpot) return null;
    return { id: id, rig: rig, checked: parsed.checked };
  }
  function consumePlotRigHandoff(activeGroup, cardSpot, heading) {
    var hit = peekPlotRigHandoff(activeGroup, cardSpot, heading);
    if (!hit) return null;
    try { sessionStorage.removeItem(PLOT_HANDOFF_KEY); } catch (e) {}
    if (Array.isArray(hit.checked)) {
      hit.checked.forEach(function (idx) {
        if (Number.isInteger(idx) && idx >= 0 && idx < hit.rig.checklist.length) {
          try { if (localStorage.getItem(packKey(hit.id, idx)) == null) localStorage.setItem(packKey(hit.id, idx), "1"); } catch (e) {}
        }
      });
    }
    return hit.id;
  }
  function rigReadingHref(page, rigId, forceFromMap) {
    var id = validRigId(rigId);
    if (!id) return "./" + page;
    var hasFromMap = forceFromMap || /[?&]from_map=1(?:&|$)/.test(location.search || "");
    var raw = "./" + page + (hasFromMap ? "?from_map=1" : "") + "#rig-" + id;
    if (window.SalishPlan && typeof window.SalishPlan.url === "function") {
      var planned = window.SalishPlan.url(raw);
      if (planned) return planned;
    }
    return raw;
  }
  function renderRigCard(rig, opts) {
    opts = opts || {};
    var checkedCount = 0;
    var itemsHtml = rig.checklist.map(function (it, i) {
      var chk = false;
      try { chk = localStorage.getItem(packKey(rig.id, i)) === "1"; } catch (e) {}
      if (chk) checkedCount += 1;
      return '<li><label><input type="checkbox" data-pack-rig="' + esc(rig.id) + '" data-pack-idx="' + i + '"' + (chk ? " checked" : "") + "><span>" + esc(it) + "</span></label></li>";
    }).join("");
    var linksHtml = Array.isArray(rig.wacLinks) && rig.wacLinks.length
      ? '<details class="bv22-specs"><summary>Official WAC &amp; Agency Links</summary><ul>' +
          rig.wacLinks.map(function (l) {
            return '<li><a href="' + esc(l.href) + '" target="_blank" rel="noopener noreferrer">' + esc(l.label) + "</a></li>";
          }).join("") +
        "</ul></details>"
      : "";
    var bookHref = rigReadingHref("book.html", rig.id, true);
    var readHref = rigReadingHref("read.html", rig.id, !!opts.inRecon);
    return (
      '<article class="bv22-rig-card" id="rig-' + esc(rig.id) + '" data-core-rig="' + esc(rig.id) + '">' +
        '<div><span class="bv22-rig-badge">' + esc(rig.badge) + "</span></div>" +
        "<h4>" + esc(rig.title) + "</h4>" +
        '<div class="bv22-plate-wrap">' + rig.svg +
          '<div class="bv22-callouts">' + rig.callouts.map(function (c) {
            return '<div class="bv22-co"><b>' + esc(c.k) + "</b>" + esc(c.v) + "</div>";
          }).join("") + "</div>" +
        "</div>" +
        "<p>" + esc(rig.summary) + "</p>" +
        '<p class="bv22-fence-inline">Planning only, not navigation · ' + esc(rig.wac) + "</p>" +
        linksHtml +
        '<details class="bv22-specs" open><summary>Free Packing Checklist ($0 · bring what you own · <span data-pack-count="' + esc(rig.id) + '">' + checkedCount + "/" + rig.checklist.length + " checked</span>)</summary>" +
          '<ul class="bv22-pack">' + itemsHtml + "</ul>" +
        "</details>" +
        '<div class="bv22-actions">' +
          '<a class="bv22-btn" data-plot-rig="' + esc(rig.id) + '" aria-label="Plot ' + esc(rig.title) + ' on Chart" href="' + esc(rig.mapHref) + '">Plot on Chart</a>' +
          (opts.inRecon
            ? '<a class="bv22-btn bv22-btn-sec" data-rig-reading="book" data-rig-id="' + esc(rig.id) + '" href="' + esc(bookHref) + '">Open in Field Book</a>' +
              '<a class="bv22-btn bv22-btn-sec" data-rig-reading="read" data-rig-id="' + esc(rig.id) + '" href="' + esc(readHref) + '">Open in Reader</a>'
            : '<a class="bv22-btn bv22-btn-sec" data-rig-reading="read" data-rig-id="' + esc(rig.id) + '" href="' + esc(readHref) + '">Reader anchor</a>') +
        "</div>" +
        '<aside class="bv22-gear-strip" data-commerce="inactive"><strong>Contextual Field Supply (Phase 0 Hold #1 · Checkout Off):</strong> ' +
          'Curated &amp; Field-Tested reference kit notes live on <a href="./gear.html">Gear &amp; Field Supply</a> — zero checkout or external commerce active.</aside>' +
      "</article>"
    );
  }

  function renderBookV22Html() {
    var toc = SPREADS.map(function (sp) {
      return '<a href="#' + esc(sp.id) + '">' + esc(sp.num) + " · " + esc(sp.title) + "</a>";
    }).join("") + '<a href="#ch-core-rigs">Six Core Rigs</a>';

    var spreadsHtml = SPREADS.map(function (sp) {
      var keyHtml = sp.salmonKey ? (
        '<div class="bv22-specs" style="margin-top:14px">' +
          '<h4 style="font-family:var(--serif,Fraunces,serif);font-size:20px;margin:4px 0 8px">Salmon ID Field Key — “Five fish, one tail at a time”</h4>' +
          '<p style="margin:0 0 8px;font-size:16px">Ocean traits first; always verify a second feature and the official WDFW photo key. <strong>An adipose fin clip alone never establishes retention.</strong></p>' +
          '<p style="margin:0 0 10px"><a class="bv22-key-link" href="https://wdfw.wa.gov/sites/default/files/2024-08/pacific-salmon-id-card-2024-4.pdf" target="_blank" rel="noopener noreferrer">Open official WDFW Pacific Salmon ID Photo Key (PDF) ↗</a></p>' +
          '<div class="bv22-salmon-key">' + sp.salmonKey.map(function (f) {
            return '<article class="bv22-fish-card"><h4>' + esc(f.name) + "</h4>" +
              "<p><strong>Tail:</strong> " + esc(f.tail) + "</p>" +
              "<p><strong>Mouth / Body:</strong> " + esc(f.mouth) + "</p>" +
              "<p><strong>Second check:</strong> " + esc(f.second) + "</p></article>";
          }).join("") + "</div></div>"
      ) : "";
      return (
        '<article class="bv22-spread" id="' + esc(sp.id) + '">' +
          '<header class="bv22-spread-head">' +
            '<h3><span class="bv22-num">' + esc(sp.num) + "</span>" + esc(sp.title) + "</h3>" +
            '<span class="bv22-fence-inline">Planning only, not navigation</span>' +
          "</header>" +
          '<div class="bv22-grid">' +
            '<div class="bv22-plate-wrap">' + sp.svg +
              '<div class="bv22-callouts">' + sp.callouts.map(function (c) {
                return '<div class="bv22-co"><b>' + esc(c.k) + "</b>" + esc(c.v) + "</div>";
              }).join("") + "</div>" +
            "</div>" +
            '<div class="bv22-copy">' +
              "<p>" + esc(sp.body) + "</p>" +
              '<div class="bv22-actions">' +
                '<a class="bv22-btn" href="' + esc(sp.mapHref) + '">' + esc(sp.mapLabel) + "</a>" +
              "</div>" +
              '<details class="bv22-specs"><summary>Specs &amp; Official Data</summary><ul>' +
                sp.specs.map(renderSpecLi).join("") +
              "</ul></details>" +
            "</div>" +
          "</div>" +
          keyHtml +
        "</article>"
      );
    }).join("");

    var rigsHtml =
      '<section class="bv22-rigs-sec" id="ch-core-rigs" aria-labelledby="h-core-rigs">' +
        '<header class="bv22-spread-head">' +
          '<h3 id="h-core-rigs"><span class="bv22-num">RIGS</span>Six Core Washington Rigs (3 Salt · 3 Fresh)</h3>' +
          '<span class="bv22-fence-inline">Planning only, not navigation</span>' +
        "</header>" +
        '<div class="bv22-rig-grid">' + CORE_RIGS.map(function (r) { return renderRigCard(r, { inRecon: false }); }).join("") + "</div>" +
      "</section>";

    return (
      '<section class="bv22-wrap" id="stBookV22" aria-label="Washington Waters Field Book V2.2">' +
        '<header class="bv22-cover">' +
          '<p class="bv22-eyebrow">Washington Waters Field Book · Edition V2.2 · Est. 2027</p>' +
          "<h2>Read the water, rig clean, and verify the rules before you cast.</h2>" +
          "<p>Seven visual-first spreads, the five-species Salmon ID Field Key, and six core saltwater and freshwater rigs with free packing checklists and direct WDFW, NOAA, WA DOH, and USGS agency links.</p>" +
          '<span class="bv22-fence">Planning only, not navigation</span>' +
          '<nav class="bv22-toc" aria-label="Field Book V2.2 spreads">' + toc + "</nav>" +
        "</header>" +
        spreadsHtml +
        rigsHtml +
      "</section>"
    );
  }

  function wireChecklistPersistence(root) {
    if (!root) return;
    root.addEventListener("change", function (e) {
      var cb = e.target;
      if (!cb || cb.tagName !== "INPUT" || !cb.hasAttribute("data-pack-rig")) return;
      var rigId = cb.getAttribute("data-pack-rig");
      try { localStorage.setItem(packKey(rigId, cb.getAttribute("data-pack-idx")), cb.checked ? "1" : "0"); } catch (err) {}
      var rig = CORE_RIGS.find(function (r) { return r.id === rigId; });
      var badge = root.querySelector && root.querySelector('[data-pack-count="' + rigId + '"]');
      if (rig && badge) badge.textContent = checkedPackIndices(rig).length + "/" + rig.checklist.length + " checked";
    });
    root.addEventListener("click", function (e) {
      var a = e.target && e.target.closest ? e.target.closest("a[data-plot-rig]") : null;
      if (a) savePlotRigHandoff(a.getAttribute("data-plot-rig"));
    });
  }

  function mountOnBookOrRead() {
    var host = document.getElementById("stBookV22Host");
    if (!host) {
      var main = document.querySelector("main");
      if (!main) return;
      var p = (location.pathname || "").toLowerCase();
      if (p.indexOf("book") < 0 && p.indexOf("read") < 0) return;
      host = document.createElement("div");
      host.id = "stBookV22Host";
      // On /read.html, mount AFTER legacy <article> chapters so #casting-jig-beach and legacy Next/Back stay at top of viewport!
      if (p.indexOf("read") >= 0) {
        main.appendChild(host);
      } else {
        var firstChild = main.firstElementChild;
        if (firstChild && firstChild.nextSibling) main.insertBefore(host, firstChild.nextSibling);
        else main.appendChild(host);
      }
    }
    if (host.dataset.mounted === "1") return;
    host.dataset.mounted = "1";
    host.innerHTML = renderBookV22Html();
    wireChecklistPersistence(host);
    var savedLegacyTitle = document.title;
    var appliedV22Title = false;
    function syncV22Title(hashStr) {
      if (hashStr && /^#(?:rig-|spread-|ch-core-rigs)/.test(hashStr)) {
        var tgt = document.getElementById(hashStr.slice(1));
        var hd = tgt ? tgt.querySelector("h3, h4") : null;
        if (hd) {
          if (!appliedV22Title) savedLegacyTitle = document.title;
          var lbl = (hd.textContent || "").replace(/^(?:\d{2}|RIGS)\s*/, "").trim();
          if (lbl) {
            document.title = lbl + " · Salish Tides Field Book";
            appliedV22Title = true;
          }
        }
      } else if (appliedV22Title) {
        // Only restore when legacy reader hasn't already updated title on its own hashchange
        var cur = document.title;
        if (savedLegacyTitle && cur.indexOf("Salish Tides Field Book") >= 0 && !hashStr) {
          document.title = savedLegacyTitle;
        }
        appliedV22Title = false;
      }
    }
    function scrollToV22Hash(hashStr) {
      if (!hashStr || !/^#(?:rig-|spread-|ch-core-rigs)/.test(hashStr)) {
        syncV22Title(hashStr);
        return;
      }
      var tgt = document.getElementById(hashStr.slice(1));
      if (!tgt || !tgt.scrollIntoView) return;
      requestAnimationFrame(function () {
        setTimeout(function () {
          tgt.scrollIntoView({ behavior: "auto", block: "start" });
          syncV22Title(hashStr);
        }, 20);
      });
    }
    host.addEventListener("click", function (e) {
      var a = e.target && e.target.closest ? e.target.closest('.bv22-toc a[href^="#"]') : null;
      if (!a) return;
      scrollToV22Hash(a.getAttribute("href"));
    });
    window.addEventListener("hashchange", function () { scrollToV22Hash(location.hash); });
    if (location.hash && /^#(?:rig-|spread-|ch-core-rigs)/.test(location.hash)) {
      scrollToV22Hash(location.hash);
    }
  }

  // Mount "How to Rig" tab inside open Recon cards on /map using canonical data-rb-water (NEVER whole-card Puget Sound text on a river!).
  function mountReconRigTab(cardEl) {
    if (!cardEl || !cardEl.classList.contains("open")) return;
    var rbWater = (cardEl.getAttribute("data-rb-water") ||
      (cardEl.querySelector("[data-rb-water]") && cardEl.querySelector("[data-rb-water]").getAttribute("data-rb-water")) ||
      "").trim().toLowerCase();
    var hdEl = cardEl.querySelector(".rb-htitle, h1, h2, h3");
    var heading = hdEl ? (hdEl.textContent || "").trim().toLowerCase() : "";
    var qsKind = "", qsSpot = "";
    try {
      var qp = new URLSearchParams(location.search || "");
      qsKind = (qp.get("kind") || "").toLowerCase();
      qsSpot = (qp.get("spot") || "").trim().toLowerCase();
    } catch (e) {}
    var isFresh;
    if (rbWater === "fresh") {
      isFresh = true;
    } else if (rbWater === "salt" || rbWater === "marine") {
      isFresh = false;
    } else if (qsKind === "water") {
      isFresh = true;
    } else {
      isFresh = /\b(river|lake|reservoir|creek|pond|stream)\b/.test(heading) && !/\b(pier|ma\s*\d|marine area)\b/.test(heading);
    }
    var activeGroup = isFresh ? "fresh" : "salt";
    var sig = activeGroup + "|" + heading.slice(0, 40);
    var pendingHandoff = peekPlotRigHandoff(activeGroup, qsSpot, heading);
    var existing = cardEl.querySelector(".rb-rig-tab-wrap");
    if (existing && existing.getAttribute("data-rig-sig") === sig && !pendingHandoff) return;
    if (existing) existing.remove();

    var defaultRigId = pendingHandoff ? consumePlotRigHandoff(activeGroup, qsSpot, heading) : null;
    if (!defaultRigId) {
      if (activeGroup === "salt") {
        if (/\b(pier|dock|beach|shore)\b/.test(heading)) defaultRigId = "shore-pier-buzz-bomb";
        else defaultRigId = "downrigger-trolling";
      } else {
        if (/\b(lake|reservoir|pond|potholes)\b/.test(heading)) defaultRigId = "lake-dodger-spoon-leech";
        else defaultRigId = "river-slip-float-soft-bead";
      }
    }

    var wrap = document.createElement("section");
    wrap.className = "rb-rig-tab-wrap";
    wrap.setAttribute("data-rig-sig", sig);
    wrap.setAttribute("data-default-water", activeGroup);
    wrap.setAttribute("aria-label", "How to Rig");

    function renderGroup(groupKey, selectedRigId) {
      var groupRigs = window.SalishCoreRigs.forWaterType(groupKey === "salt");
      var picked = (selectedRigId && groupRigs.find(function (r) { return r.id === selectedRigId; })) || groupRigs[0];
      var tabs = groupRigs.map(function (r) {
        return '<button type="button" role="tab" data-rig-tab="' + esc(r.id) + '" aria-selected="' + (r.id === picked.id ? "true" : "false") + '">' + esc(r.title) + "</button>";
      }).join("");
      wrap.innerHTML =
        '<div class="rb-rig-head">' +
          '<h4 style="font-family:var(--serif,Fraunces,serif);font-size:18px;margin:0">How to Rig · Core Setups</h4>' +
          '<span class="bv22-fence-inline">Planning only, not navigation</span>' +
        "</div>" +
        '<div class="rb-rig-groups" role="group" aria-label="Water type rigs">' +
          '<button type="button" data-rig-group="salt" aria-pressed="' + (groupKey === "salt" ? "true" : "false") + '">Saltwater (3)</button>' +
          '<button type="button" data-rig-group="fresh" aria-pressed="' + (groupKey === "fresh" ? "true" : "false") + '">Freshwater (3)</button>' +
        "</div>" +
        '<div class="rb-rig-tabs" role="tablist" aria-label="Core rig setups">' + tabs + "</div>" +
        '<div class="rb-rig-panel">' + renderRigCard(picked, { inRecon: true }) + "</div>";
    }

    renderGroup(activeGroup, defaultRigId);
    wrap.addEventListener("click", function (e) {
      var gbtn = e.target.closest("button[data-rig-group]");
      if (gbtn) {
        var nextGroup = gbtn.getAttribute("data-rig-group");
        if (nextGroup === "salt" || nextGroup === "fresh") {
          activeGroup = nextGroup;
          renderGroup(activeGroup, null);
        }
        return;
      }
      var btn = e.target.closest("button[data-rig-tab]");
      if (!btn) return;
      var rid = btn.getAttribute("data-rig-tab");
      var picked = window.SalishCoreRigs.byId(rid);
      if (!picked) return;
      wrap.querySelectorAll("button[data-rig-tab]").forEach(function (b) { b.setAttribute("aria-selected", String(b === btn)); });
      var pan = wrap.querySelector(".rb-rig-panel");
      if (pan) { pan.innerHTML = renderRigCard(picked, { inRecon: true }); }
    });
    wireChecklistPersistence(wrap);
    var target = cardEl.querySelector(".rb-body, .card-scroll, .rb-card") || cardEl;
    target.appendChild(wrap);
  }

  function boot() {
    mountOnBookOrRead();
    var card = document.getElementById("card");
    if (card && window.MutationObserver) {
      new MutationObserver(function () {
        if (card.classList.contains("open")) setTimeout(function () { mountReconRigTab(card); }, 120);
      }).observe(card, { attributes: true, attributeFilter: ["class", "data-rb-water"], childList: true });
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
