// Home answers from existing, sourced calendars only. It never changes the live clock.
(function () {
  "use strict";
  var months = "January February March April May June July August September October November December".split(" ");
  // Regional context only. A place can have untagged sites. The test checks all nonempty place tags.
  var marine = { edmonds: 9, kingston: 10, poulsbo: 10, "golden-gardens": 10, ballard: 10,
    silverdale: 10, alki: 10, bremerton: 10, "des-moines": 11, vashon: 11, "dash-point": 11, "point-defiance": 11 };
  function season(run, m) {
    return run.months.find(function (item) { return item.m === m && item.s > 0; });
  }
  function timing(run, m) {
    var s = season(run, m).s;
    var parity = run.odd_years_only ? "odd" : run.year_parity;
    return run.name + (s === 3 ? " (typical peak)" : s === 1 ? " (a few)" : "") +
      (parity === "odd" || parity === "even" ? " · " + parity + " years only" : "");
  }
  function marineTiming(data, area, target, m) {
    var number = marine[area];
    if (!number) return "This location has no marine area in the planner.";
    var local = data.runs.filter(function (r) {
      return (target === "salmon" || r.species === target) && r.units.includes("ma:" + number);
    });
    var names = local.filter(function (r) { return season(r, m); }).map(function (r) { return timing(r, m); });
    var lead = "Marine Area " + number + " · ";
    if (names.length) return lead + "Typical runs include " + names.join(", ") + ".";
    for (var i = 1; i < 12; i++) {
      var next = (m - 1 + i) % 12 + 1;
      if (local.some(function (r) { return season(r, next); })) {
        return lead + "No run listed this month. Try " + months[next - 1] + " for the next listed pattern.";
      }
    }
    return lead + "No matching run in this calendar.";
  }
  function inlandTiming(data, target, m) {
    var matches = [];
    data.waters.forEach(function (water) {
      var run = water.runs.find(function (r) { return r.species === target && season(r, m); });
      if (run) matches.push(water.name + " · " + timing(run, m));
    });
    return "Choose a specific lake or river on the chart. " + (matches.length
      ? "Typical freshwater patterns in Washington include " + matches.slice(0, 2).join(" and ") + "."
      : "No matching freshwater runs listed this month.");
  }
  var byId = function (id) { return document.getElementById(id); };
  var btn = byId("showPlan"), result = byId("tripResult");
  if (!btn || !result) return;
  var book = byId("planBook"), rules = byId("tripRules"), health = byId("tripHealth");
  var cache = {}, generation = 0;
  function load(kind) {
    if (!cache[kind]) cache[kind] = fetch("./data/" + kind + ".json").then(function (response) {
      if (!response.ok) throw new Error("Calendar unavailable");
      return response.json();
    }).then(function (data) {
      if (!data || !Array.isArray(data[kind]) || !data[kind].length) throw new Error("Empty calendar");
      return data;
    }).catch(function (err) { delete cache[kind]; throw err; });
    return cache[kind];
  }
  function label(id) { return byId(id).selectedOptions[0].textContent; }
  function paint(open) {
    var seq = ++generation, target = byId("planTarget").value, mode = byId("planMode").value;
    var m = byId("planMonth").selectedIndex + 1, area = byId("planArea").value;
    var halibut = target === "halibut";
    var fresh = ["steelhead", "lake-trout", "walleye"].includes(target);
    var shell = target === "shellfish" || target === "crab";
    var water = byId("planWater") && byId("planWater").value;
    if (water === "fresh" && !shell) fresh = true;
    var chapter = halibut ? "coast" : fresh ? (target === "steelhead" ? "rivers" : "lakes") : !shell && mode === "boat" ? "rigs" : "salt";
    var names = { coast: "Pacific coast", rivers: "Rivers", lakes: "Lakes", rigs: "Trolling rigs", salt: "Puget Sound" };
    book.href = window.SalishPlan && window.SalishPlan.url ? window.SalishPlan.url("./read.html#ch-" + chapter) :
      "./read.html" + (open ? "?area=" + encodeURIComponent(area) : "") + "#ch-" + chapter;
    book.textContent = "Field Book · " + names[chapter];
    result.hidden = !open;
    btn.setAttribute("aria-expanded", String(open));
    btn.textContent = open ? "Hide trip plan" : "Show my trip plan";
    if (!open) return;
    var output = byId("tripTiming"), note = byId("tripNote");
    byId("tripTitle").textContent = label("planTarget") + " in " + months[m - 1] + " · " + label("planArea");
    health.hidden = target !== "shellfish";
    if (halibut) {
      var west = area === "westport", day = byId("planDate") && byId("planDate").value;
      var when = day && Number(day.slice(5,7)) === m ? day : months[m - 1];
      byId("tripTitle").textContent = "Pacific halibut · " + (west ? "Westport" : "Neah Bay") + " · " + when;
      output.textContent = west ? "Marine Area 2 · Westport–Ocean Shores" : "Access point for Marine Area 4 · North Coast. Check your exact fishing ground, subarea and current WDFW rules.";
      note.textContent = "Check the season and emergency rules for your fishing date. A port alone doesn’t identify the fishing grounds.";
      rules.href = "https://wdfw.wa.gov/fishing/regulations/halibut/" + (west ? "south-coast" : "north-coast");
      rules.textContent = "Check " + (west ? "South" : "North") + " Coast dates at WDFW ↗";
      return;
    }
    rules.textContent = "Check WDFW rules ↗";
    rules.href = "https://wdfw.wa.gov/fishing/" + (shell
      ? "shellfishing-regulations" + (target === "crab" ? "/crab" : "") : "regulations");
    if ((water === "fresh" && shell) || (water === "salt" && ["walleye","lake-trout"].includes(target))) {
      output.textContent = "That target and water type do not match the available calendar.";
      note.textContent = "Change the water type or target to see matching timing.";
      return;
    }
    if (shell) {
      output.textContent = target === "crab" ? "Check the crab area and exact date on the WDFW calendar."
        : "Check your specific beach and date with WDFW and the state health department.";
      note.textContent = "The salmon calendar cannot tell you whether harvest is open.";
      return;
    }
    var skill = document.querySelector(".plan-skill [aria-pressed=true]");
    var detail = skill && ["seasoned", "pro"].includes(skill.dataset.skill);
    var hint = mode === "clam-beach" ? "Clam beach access may not suit this fish. Choose Shore, Pier or Boat."
      : fresh ? "Choose a freshwater location before checking local rules."
      : mode === "boat" ? "See the trolling rigs in the Field Book."
      : mode === "pier" ? "See pier jigging in the Field Book." : "See shore casting in the Field Book.";
    note.textContent = (detail ? "Regional timing only. Verify openings and emergency rules. " :
      "A typical run does not mean fishing is open. ") + hint;
    output.textContent = "Checking typical timing…";
    load(fresh ? "waters" : "runs").then(function (data) {
      if (seq !== generation) return;
      output.textContent = fresh ? inlandTiming(data, target, m) : marineTiming(data, area, target, m);
    }).catch(function () {
      if (seq === generation) output.textContent = "Calendar unavailable. Reopen the plan to retry.";
    });
  }
  // Put the preview before optional details on small screens, in actual tab order.
  var skill = document.querySelector(".plan-skill"), preview = document.querySelector(".hero .peek");
  if (skill && preview && window.matchMedia) {
    var narrow = window.matchMedia("(max-width: 640px)");
    var group = skill.parentNode, hero = preview.parentNode;
    var disclosure = document.createElement("details"), title = document.createElement("summary");
    disclosure.className = "plan-adjust";
    title.textContent = "Adjust my plan";
    disclosure.appendChild(title);
    function adapt() {
      if (narrow.matches && !disclosure.isConnected) {
        group.insertBefore(disclosure, skill);
        disclosure.appendChild(skill);
        group.insertBefore(preview, disclosure);
      } else if (!narrow.matches && disclosure.isConnected) {
        group.insertBefore(skill, disclosure);
        disclosure.remove();
        hero.appendChild(preview);
      }
    }
    narrow.addEventListener("change", adapt);
    adapt();
  }
  btn.hidden = false;
  btn.addEventListener("click", function () { paint(result.hidden); });
  window.addEventListener("salish:plan", function () { paint(true); });
  paint(!!(window.SalishPlan && (/[?&](target|month)=/.test(location.search) || (history.state && history.state.salishHome))));
})();
