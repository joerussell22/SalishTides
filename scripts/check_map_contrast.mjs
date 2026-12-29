#!/usr/bin/env node
// AO-038.12 offline diagnostic. Never executes site code or changes files.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const { values: opts } = parseArgs({ options: {
  root: { type: "string", default: fileURLToPath(new URL("../", import.meta.url)) },
  strict: { type: "boolean" }, json: { type: "boolean" }, help: { type: "boolean" }
}});
if (opts.help) {
  console.log("node scripts/check_map_contrast.mjs [--root REPO] [--strict] [--json]\n" +
    "Exit 0 = report generated, 1 = strict contrast risks, 2 = missing or changed model inputs.");
  process.exit(0);
}

// Match the active palette with separate line and casing samples. In Light,
// the dark target stroke is never meant to meet the dark water directly.
const palette = [
  { water:"#35636E", land:"#CECBB8", river:"#285964", bank:"#ECE8DA", contour:"#E2ECEA",
    highlight:"#1A2B2A", casing:"#67E8F9", shore:"#223F44" },
  { water:"#070D14", land:"#121A24", river:"#38BDF8", bank:"#070D14", contour:"#6B8BA4",
    highlight:"#67E8F9", casing:"#070D14", shore:"#26384D" }
];
const hatchAlpha = 0.18;
const themes = [
  { name:"Light", closedInk:"#881337", closedCase:"#FFFBEB", other:"#1E3548", otherCase:"#F3EFE4", ma:"#67E8F9", maAlpha:1, case:"#1A2B2A",
    caseAlpha:.92, ink:"#1A2B2A", pill:"#FEF3C7", text:"#78350F", border:"#B45309" },
  { name:"Dark", closedInk:"#FDA4AF", closedCase:"#070D14", other:"#E8EDF2", otherCase:"#020617", ma:"#22D3EE", maAlpha:.92, case:"#020617",
    caseAlpha:.85, ink:"#F1F5F9", pill:"#451A03", text:"#FDE68A", border:"#F59E0B" }
];

// Require both initial and theme-change declarations. Drift invalidates the
// analysis even in report mode. Update this contract when a paint owner changes.
const errors = [], files = new Map();
function check(file, name, pattern, count = 1) {
  if (!files.has(file)) {
    try {
      const src = readFileSync(resolve(opts.root, "site", file), "utf8");
      files.set(file, src.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "").replace(/\s+/g, ""));
    } catch (e) { errors.push(file + " missing or unreadable (" + e.code + ")"); files.set(file, null); }
  }
  const src = files.get(file);
  if (src === null) return;
  const hits = typeof pattern === "string" ? src.split(pattern).length - 1 : Number(pattern.test(src));
  if (hits !== count) errors.push(file + " changed or missing " + name + " (" + hits + "/" + count + ")");
}
const [light] = themes;
const pair = (arr, key, variable = "isLight()") =>
  variable + "?" + JSON.stringify(arr[0][key]) + ":" + JSON.stringify(arr[1][key]);
const overlay = (...args) => check("overlays.js", ...args);
overlay("closed-state filter", 'varclosed=["==",["get","_state"],"closed"],other=["!",closed]');
overlay("DOH closed-only hatch", 'id:"sh-fill",type:"fill",source:"shellfish",filter:closed,layout:{visibility:"none"},paint:fill');
overlay("DOH 45-degree hatch", "if((x+y)%8<2)data.set([ink>>16,(ink>>8)&255,ink&255,255],(y*8+x)*4)");
overlay("DOH hatch opacity", 'varfill={"fill-color":shellEdge(),"fill-opacity":'+hatchAlpha+'}');
overlay("DOH edge paint", "functionshellEdge(){return" + pair(themes,"closedInk") + ";}");
overlay("DOH casing paint", "functionshellCasing(){return" + pair(themes,"closedCase") + ";}");
overlay("DOH casing below hazard dash", /id:"sh-casing",[^;]*?filter:closed,[^;]*?"line-color":shellCasing\(\),"line-opacity":1,"line-width":4\.5[^;]*;map.addLayer\(\{id:"sh-edge",[^;]*?filter:closed,[^;]*?"line-color":shellEdge\(\),"line-opacity":1,"line-width":2\.25,"line-dasharray":\[6,3,1\.5,3\]/);
overlay("DOH edge update", 'setPaintProperty("sh-edge","line-color",shellEdge())');
overlay("DOH casing update", 'setPaintProperty("sh-casing","line-color",shellCasing())');
overlay("DOH CLOSED pill", 'id:"sh-label",type:"symbol",source:"shellfish",filter:closed,minzoom:10.5');
overlay("DOH visibility includes casing", 'SH_LAYERS=["sh-fill","sh-neutral-case","sh-neutral","sh-casing","sh-edge","sh-label","sh-hit"]');
for (const [layer, prop, expr] of [
  ["sh-neutral-case", "line-color", pair(themes,"otherCase")],
  ["sh-neutral", "line-color", pair(themes,"other")],
  ["ma-line-casing", "line-color", pair(themes,"case")],
  ["ma-line-casing", "line-opacity", pair(themes,"caseAlpha")],
  ["ma-line", "line-color", pair(themes,"ma")],
  ["ma-line", "line-opacity", pair(themes,"maAlpha")]
]) {
  const key = '"' + layer + '"', property = '"' + prop + '"';
  check("overlays.js", layer + " initial " + prop,
    new RegExp(("id:" + key + ",").replace(/[.*+?^$()|[\]\\]/g,"\\$&") +
      "[^;]*?" + (property + ":" + expr).replace(/[.*+?^$()|[\]\\]/g,"\\$&") + "(?=[,}])"));
  overlay(layer + " update " + prop, "setPaintProperty(" + key + "," + property + "," + expr + ")");
}
overlay("marine dashes", '"line-dasharray":[6,4]');
overlay("continuous casing", /id:"ma-line-casing",(?:(?!"line-dasharray")[^;])*;/);
for (const [key, layer, prop] of [["water","water","fill-color"],["land","background","background-color"],["river","waterway","line-color"],["bank","waterway-casing","line-color"],["shore","st-shoreline","line-color"]]) {
  const value = pair(palette, key, "L");
  check("app.js", key + " initial", new RegExp('id:"' + layer + '",[^;]*?paint:\\{"' + prop + '":' + value.replace("?", "\\?") + "[,}]"));
  check("app.js", key + " update", 'set("' + layer + '","' + prop + '",' + value + ")");
}
for (const [name,key] of [["lineColor","contour"],["target","highlight"],["casing","casing"]]) {
  check("depth.js", name, "var" + name + "=" + pair(palette,key,"light") + ";");
}
check("depth.js", "opaque survey strokes", '"line-color":' + pair(palette,"contour") + ',"line-width":1,"line-opacity":1');
check("depth.js", "target color", 'setPaintProperty(id,"line-color",state.visible?["case",hit,target,lineColor]:lineColor)');
check("depth.js", "target casing", 'setPaintProperty(id+"-case","line-color",casing)');
check("depth.js", "target casing opacity", 'setPaintProperty(id+"-case","line-opacity",state.visible?["case",hit,1,0]:0)');
check("depth.js", "no shaded bands", 'type:"fill"', 0);
check("app.js", "current glyph", `fill="currentColor"/></svg>':arrow(dir)`);
check("app.css", "light flood", '.mk.flood{background:#98E4E6;color:var(--st-ink-on-parchment,#1A2B2A)');
check("app.css", "light ebb", '.mk.ebb{background:#E9B96E;color:var(--st-ink-on-parchment,#1A2B2A)');
check("app.css", "light slack", '.mk.slack{background:var(--st-board-elevated,#F3EFE4);color:var(--st-ink-on-parchment,#1A2B2A)');
check("app.css", "dark markers", '.mk.flood{background:var(--flood);color:var(--st-accent-cyan,#22D3EE)}.mk.ebb{background:var(--ebb);color:var(--st-status-biotoxin,#F59E0B)}.mk.slack{background:#334155;color:var(--st-marker-ink)}');
check("discover.css", "glass", ".mk.flood,.mk.ebb,.mk.slack,.mk.none{background:var(--glass)}");
check("polish.css", "dark glass", "--glass:rgba(15,22,34,.97);");
check("app.css", "missing prediction", 'html[data-theme]body.mk.none{background:var(--st-board-elevated);color:var(--st-marker-ink);border-color:var(--st-marker-ink);border-style:dashed;opacity:1}');
check("tokens.css","dark marker backing","--st-board-elevated:#0F1622;");
check("map.html", "marker CSS order", /href="\.\/app\.css".*href="\.\/discover\.css".*href="\.\/polish\.css"/);
for (const literal of ["--st-ink-on-parchment:#1A2B2A;", "--st-board-elevated:#F3EFE4;", "--st-status-biotoxin:#F59E0B;",
  "--st-accent-cyan:#22D3EE;", "--st-ink-chalk:#F1F5F9;"]) check("tokens.css", literal, literal);
for (const t of themes) {
  check("tokens.css", t.name + " closure", "--st-closure-edge:" + t.closedInk + ";--st-closure-case:" + t.closedCase + ";");
  check("tokens.css", t.name + " warning", "--st-warn-pill-bg:" + t.pill + ";--st-warn-pill-ink:" + t.text +
    ";--st-warn-pill-border:" + (t === light ? "1.5" : "1") + "pxsolid" + t.border + ";");
}
if (errors.length) {
  if (opts.json) console.log(JSON.stringify({ status:"INPUT_DRIFT", errors }));
  else console.error("INPUT_DRIFT\n" + errors.join("\n"));
  process.exitCode = 2;
} else report();

function rgb(hex) { return [1,3,5].map(i => parseInt(hex.slice(i,i+2),16)); }
function over(fg,bg,a) {
  const back = rgb(bg);
  return "#" + rgb(fg).map((v,i) => Math.round(v*a + back[i]*(1-a)).toString(16).padStart(2,"0")).join("").toUpperCase();
}
function luminance(hex) {
  const [r,g,b] = rgb(hex).map(v => v/255).map(v => v <= .04045 ? v/12.92 : ((v+.055)/1.055)**2.4);
  return .2126*r + .7152*g + .0722*b;
}
function report() {
  const rows = [], findings = [], designExceptions = [];
  function sample(scope, label, fg, bg, minimum = 3) {
    const a = luminance(fg), b = luminance(bg);
    const ratio = (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
    const status = !minimum ? "INFO" : ratio < minimum ? "RISK" : "OK";
    rows.push({ scope, label, fg, bg, ratio, minimum, status });
  }
  for (const [index,t] of themes.entries()) {
    const { water,land,river,bank,contour,highlight,casing,shore } = palette[index];
    const scope = "candidate/" + t.name;
    sample(scope,"index and minor contour",contour,water,index ? 5.4 : 5.5);
    sample(scope,"river / bank",river,bank);
    sample(scope,"shoreline / water",shore,water,null);
    sample(scope,"shoreline / land",shore,land,null);
    sample(scope,"target / casing",highlight,casing);
    sample(scope,"target / water without casing",highlight,water,null);
    sample(scope,"target assembly / water",index ? highlight : casing,water);
    sample(scope,"DOH closed edge / opaque casing",t.closedInk,t.closedCase,7);
    const edge = rows.at(-1);
    sample(scope,"CLOSED pill",t.closedInk,t.closedCase,7);
    if (edge.ratio <= 6.5) designExceptions.push(scope + " DOH stroke / casing " + edge.ratio.toFixed(3) + ":1 falls short of AO-038.12 >6.5:1.");
    sample(scope,"DOH closed edge / casing under 1% black tap layer",over(t.closedInk,"#000000",1-.01),over(t.closedCase,"#000000",1-.01));
    sample(scope,"DOH no-listed / unknown edge / casing",t.other,t.otherCase);
    for (const [name,bg] of Object.entries({water,land,river,bank,contour,highlight,casing})) {
      const casingPaint = over(t.case,bg,t.caseAlpha);
      sample(scope,name+" DOH hatch stripe only",over(t.closedInk,bg,hatchAlpha),bg,null);
      sample(scope,name+" DOH uncased edge (hypothetical)",t.closedInk,bg,null);
      sample(scope,name+" WDFW line / continuous casing",over(t.ma,casingPaint,t.maAlpha),casingPaint);
    }
    const glass = over("#0F1622",water,.97);
    sample(scope,"flood glyph",index ? "#22D3EE" : t.ink,index ? glass : "#98E4E6");
    sample(scope,"ebb glyph",index ? "#F59E0B" : t.ink,index ? glass : "#E9B96E");
    sample(scope,"slack glyph",t.ink,index ? glass : "#F3EFE4");
    sample(scope,"missing prediction glyph",t.ink,index ? "#0F1622" : "#F3EFE4");
    sample(scope,"warning text",t.text,t.pill,7);
    sample(scope,"warning border",t.border,t.pill);
  }
  findings.push("Unknown and no closure listed share an edge style. Missing readings use a dashed border around the dot.",
    "Inspect shoreline contrast, target/MA intersections and DOH fill in rendered screenshots. An uncased Light target is below 3:1 on water.");
  const model = "Nominal WCAG luminance after 8-bit sRGB source-over per layer. Excludes antialiasing, other hit tints, terrain, overlaps and actual screen rendering. Wash, hatch, hypothetical uncased lines and background shoreline are informational. Strict mode checks 3:1 edges, project contour and AAA warning thresholds. Vault 038-01 closure stroke and pill pairs must meet 7:1.";
  const risks = rows.filter(r => r.status === "RISK").length;
  const counts = Object.fromEntries([...new Set(rows.map(r => r.scope))].map(scope => {
    const set = rows.filter(r => r.scope === scope);
    return [scope, { risks: set.filter(r => r.status === "RISK").length, total: set.length }];
  }));
  if (opts.json) console.log(JSON.stringify({ model, risks, counts, findings, designExceptions, rows },null,2));
  else {
    console.log(model);
    for (const r of rows) console.log(r.scope, r.label, r.fg, "/", r.bg, r.ratio.toFixed(3), r.minimum ?? "-", r.status);
    console.log(findings.join("\n"));
    for (const issue of designExceptions) console.log("DESIGN_MISMATCH",issue);
    for (const [scope, count] of Object.entries(counts)) console.log(scope, count.risks + "/" + count.total + " modeled cases at risk.");
    console.log(risks + " risks in " + rows.length + " modeled cases.");
  }
  if (opts.strict && risks) process.exitCode = 1;
}
