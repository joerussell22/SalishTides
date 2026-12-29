// One strip. Keep water and access independent, even on a legacy activity URL.
(function(root) {
"use strict";
const planner = root.SalishMapIntent || (typeof require === "function" && require("./map-intent.js"));
const ACT_KEY = "st_activity", DEFAULT_ACTIVITY = "all", DEFAULT_VIEW = "live";
const ACTIVITIES = [
  {id:"all",label:"All"},{id:"shore",label:"Shore"},{id:"boat",label:"Boat"},
  {id:"rivers",label:"Rivers & Lakes"},{id:"crab",label:"Crab"},{id:"clam",label:"Clam"}
];
const WATERS = [{id:"any",label:"Any water"},{id:"fresh",label:"Fresh"},{id:"salt",label:"Salt"}];
const VIEWS = [{id:"live",label:"Live Now",glyph:"●",short:"Live"},{id:"seasons",label:"Species & Seasons",glyph:"◈",short:"Seasons"}];
const base = {placeNames:true,shoreAccess:true,pier:true,beach:true,launch:true,depth:true,maLayer:true,
  currents:true,stLayer:false,wLayer:false,hsLayer:false,shLayer:false};
const LAYERS = {
  all:{...base,hsLayer:true,wLayer:true,stLayer:true,wind:true},
  shore:{...base,launch:false},
  boat:{...base,hsLayer:true,pier:false,beach:false},
  rivers:{...base,wLayer:true,stLayer:true,maLayer:false,currents:false,depth:false,launch:false,pier:false,beach:false,shoreAccess:false},
  crab:{...base,beach:false},
  clam:{...base,shLayer:true,launch:false,pier:false,maLayer:false,currents:false,depth:false}
};
const aliases = {pier:"shore","clam-beach":"clam",clams:"clam",shellfish:"clam",oyster:"clam",
  "rivers-lakes":"rivers",river:"rivers",lakes:"rivers",lake:"rivers",freshwater:"rivers",crabbing:"crab"};
const norm = v => String(v).trim().toLowerCase();
const item = (list,id) => list.find(x => x.id === id);
const normActivity = v => item(ACTIVITIES,aliases[norm(v)] || norm(v))?.id || null;
const normView = v => /^(season|species)$/.test(norm(v)) ? "seasons" : item(VIEWS,norm(v))?.id || null;
const choice = planner?.filters || ((a,w) => ({activity:w === "fresh" ? "rivers" : normActivity(a) || "all"}));
const keys = ["activity","water","access"];
const differs = (a,b) => keys.some(k => a[k] !== b[k]);
const query = q => String(q) ? "?" + q : "";

function readState(search, stored, prefs) {
  const q = new URLSearchParams(search);
  const get = k => q.getAll(k).length === 1 && q.get(k);
  const a = normActivity(get("activity")) || normActivity(get("mode"));
  const p = choice(a,get("water"),get("access"));
  const fromUrl = !!(a || p.water || p.access);
  const pick = fromUrl ? p : choice(stored,prefs?.water,prefs?.access);
  return {...pick,view:normView(get("view")) || "live",fromUrl};
}
function writeSearch(search,s) {
  const q = new URLSearchParams(search), v = normView(s?.view);
  const p = choice(s?.activity,s?.water,s?.access);
  if (!normActivity(s?.activity) && !p.water && !p.access) delete p.activity;
  keys.forEach(k => p[k] ? q.set(k,p[k]) : q.delete(k));
  if (v === "seasons") q.set("view",v); else q.delete("view");
  return query(q);
}
function layersFor(activity,water,access) {
  const layers = {...LAYERS[water === "fresh" ? "rivers" : normActivity(activity) || "all"]};
  if (!water && (activity === "shore" || activity === "boat")) layers.wLayer = true;
  if (water === "salt") layers.wLayer = layers.stLayer = false;
  if (water === "fresh" && access) layers.stLayer = false;
  return layers;
}
const api = {ACTIVITIES,VIEWS,LAYERS,DEFAULT_ACTIVITY,DEFAULT_VIEW,ACT_KEY,
  normActivity,normView,readState,writeSearch,layersFor,boot};
if (typeof module === "object" && module.exports) module.exports = api;
else { root.SalishModes = api; boot(); }

function boot() {
  const id = key => document.getElementById(key);
  if (typeof document === "undefined" || id("stModes")) return;
  const intent = window.SalishIntent, clock = window.SalishTime;
  const emit = (name,detail) => { try { window.dispatchEvent(new CustomEvent(name,{detail})); } catch {} };
  let state = {activity:"all",view:"live"}, pending = {}, queued = false, restoring = false;
  const read = key => { try { return localStorage.getItem(key); } catch {} };
  const fromURL = () => readState(location.search,read(ACT_KEY),{water:read("st_water"),access:read("st_access")});
  function save() {
    try {
      for (const key of keys) {
        if (state[key]) localStorage.setItem("st_"+key,state[key]);
        else localStorage.removeItem?.("st_"+key);
      }
    } catch {}
  }

  // Late providers consume their own switch once it mounts.
  function flush() {
    const stocking = window.SalishStocking;
    if ("stLayer" in pending && stocking?.setDesired) {
      const want = pending.stLayer;
      delete pending.stLayer;
      stocking.setDesired(want);
      stocking.syncControl?.(id("stLayer"));
    }
    id("layers")?.querySelectorAll('input[type="checkbox"]').forEach(c => {
      const k = c.id || c.getAttribute("data-layer") || c.getAttribute("data-place");
      if (!Object.hasOwn(pending,k)) return;
      const want = pending[k];
      delete pending[k];
      if (!c.disabled && c.checked !== want) {
        c.checked = want;
        c.dispatchEvent(new Event("change",{bubbles:true}));
      }
    });
  }
  function apply() {
    pending = layersFor(state.activity,state.water,state.access);
    if (!pending.depth) pending.bands = false;
    flush();
  }

  const runsOpen = () => id("runsBtn")?.getAttribute("aria-expanded") === "true";
  const planned = () => clock && !clock.live();
  function syncRuns(saved) {
    const want = state.view === "seasons" && !(saved?.closed && planned()), r = window.SalishRuns;
    if (r && want !== runsOpen()) want ? r.open() : r.close();
    queued = want && !runsOpen();
  }
  document.addEventListener("salishruns:ready",() => { if (queued) syncRuns(); });
  function reflect(e) {
    if (restoring) return;
    const v = runsOpen() || planned() ? "seasons" : "live";
    if (e?.detail?.restored) { state.view=v; paint(); remember(); return; }
    if (v !== state.view) setView(v,"sync");
    else if (v === "seasons") remember();
  }
  const snapshot = () => ({...state,at:planned() ? clock.now() : null,closed:!runsOpen() && !queued});
  const entry = () => { try { return history.state; } catch {} };
  function remember() {
    const stModes = snapshot(), cur = entry(), old = cur?.stModes;
    if (old && !differs(old,stModes) && old.view === state.view && old.at === stModes.at && old.closed === stModes.closed) return;
    try { history.replaceState({...cur,stModes},""); } catch {}
  }
  function push(reset) {
    const q = new URLSearchParams(location.search);
    if (reset) [...keys,"mode"].forEach(k => q.delete(k));
    const search = reset ? query(q) : writeSearch(intent ? intent.query() : location.search,state);
    if (search === location.search) return;
    const hash = reset || /^#(search|fish|water|rigs)$/.test(location.hash) ? location.hash || "" : "";
    const url = location.pathname + search + hash, stModes = snapshot();
    try {
      if (reset) history.replaceState({...entry(),stModes},"",url);
      else history.pushState({stModes},"",url);
    } catch {}
  }
  function setView(view,how,saved) {
    const v = normView(view);
    if (!v) return;
    state.view = v;
    if (how !== "sync") {
      restoring = true;
      if (v === "live" || saved) clock?.set(v !== "live" && Number.isFinite(saved?.at) ? saved.at : null);
      restoring = false;
      syncRuns(saved);
    }
    paint();
    if (how !== "pop") push();
    emit("salish:view",{view:v});
  }
  const water = () => state.water || (state.activity === "rivers" ? "fresh" : "any");
  const method = () => state.access || (state.activity === "rivers" ? "all" : state.activity);
  const shellfish = a => a === "crab" || a === "clam";
  function change(pick,how) {
    const changed = differs(state,pick);
    if (how === "pop" && !changed) return;
    if (how !== "pop" && (how !== "reset" || changed)) intent?.activity(pick.activity,pick);
    state = {...pick,view:state.view};
    save();
    paint();
    if (how !== "pop") push(how === "reset");
    apply();
    emit("salish:activity",{...state,layers:layersFor(state.activity,state.water,state.access)});
  }
  function pickWater(w) {
    if (item(WATERS,w)) change(choice(w === "fresh" && shellfish(method()) ? "all" : method(),w));
  }
  function pickAccess(a) {
    if (a === "rivers") pickWater("fresh");
    else if (normActivity(a)) change(choice(a,shellfish(a) ? "salt" : water()));
  }

  const el = (tag, cls) => Object.assign(document.createElement(tag), {className:cls || ""});
  const bar = el("div","stm-bar"), sel = el("select","stm-sel"), summary = el("option");
  const groups = [];
  function group(label,cls,items,attr,onPick) {
    const g = el("div","stm-grp " + cls);
    g.setAttribute("role","radiogroup");
    g.setAttribute("aria-label",label);
    const buttons = items.map(it => {
      const b = el("button","stm-pill");
      b.type = "button";
      b.setAttribute("role","radio");
      b.setAttribute(attr,it.id);
      if (it.id === "fresh") b.setAttribute("data-activity","rivers");
      b.innerHTML = (it.glyph ? '<span class="stm-glyph" aria-hidden="true">' + it.glyph + '</span>' : "") +
        '<span class="stm-l"></span>' + (it.short ? '<span class="stm-s" aria-hidden="true"></span>' : "");
      b.querySelector(".stm-l").textContent = it.label;
      if (it.short) {
        b.querySelector(".stm-s").textContent = it.short;
        b.setAttribute("aria-label",it.label);
      }
      b.addEventListener("click",() => onPick(it.id));
      g.appendChild(b);
      return b;
    });
    g.addEventListener("keydown",e => {
      const i = buttons.indexOf(document.activeElement), n = buttons.length;
      const next = {ArrowRight:i+1,ArrowDown:i+1,ArrowLeft:i-1,ArrowUp:i-1,Home:0,End:n-1}[e.key];
      if (i < 0 || !Number.isInteger(next)) return;
      e.preventDefault();
      const target = buttons[(next+n)%n];
      target.focus();
      target.click();
    });
    groups.push(value => buttons.forEach(b => {
      const on = b.getAttribute(attr) === value;
      b.setAttribute("aria-checked",String(on));
      b.tabIndex = on ? 0 : -1;
    }));
    bar.appendChild(g);
  }
  function paint() {
    const w = water(), a = method(), root = document.documentElement;
    groups.forEach((update,i) => update([w,a,state.view][i]));
    const label = item(WATERS,w).label + " · " + item(ACTIVITIES,a).label;
    summary.textContent = label;
    summary.hidden = w === "any" || a === "all";
    sel.value = !summary.hidden ? "summary" : w === "any" ? a : w === "fresh" ? "rivers" : "salt";
    sel.setAttribute("aria-label","Water and access. " + label);
    root.setAttribute("data-st-activity", state.activity);
    root.setAttribute("data-st-water",w);
    root.setAttribute("data-st-access",a);
    root.setAttribute("data-st-view", state.view);
  }
  function build() {
    bar.id = "stModes";
    bar.setAttribute("role","toolbar");
    bar.setAttribute("aria-label","Map filters and view");
    summary.value = "summary";
    summary.disabled = true;
    sel.appendChild(summary);
    const waters = el("optgroup"), access = el("optgroup");
    waters.label = "Water";
    access.label = "Access and shellfish";
    for (const it of WATERS) {
      const o = el("option");
      o.value = it.id === "fresh" ? "rivers" : it.id;
      o.textContent = it.label;
      waters.appendChild(o);
    }
    ACTIVITIES.forEach(function (it) { var o = document.createElement("option");
      if (it.id === "rivers") return;
      o.value = it.id;
      o.textContent = it.label;
      access.appendChild(o);
    });
    sel.appendChild(waters);
    sel.appendChild(access);
    sel.addEventListener("change",() => item(WATERS,sel.value) ? pickWater(sel.value) : pickAccess(sel.value));
    id("layersClear")?.addEventListener("click",() => change(choice("all"),"reset"));
    bar.appendChild(sel);
    group("Water","stm-waters",WATERS,"data-water",pickWater);
    group(access.label,"stm-acts",ACTIVITIES.filter(x => x.id !== "rivers"),"data-activity",pickAccess);
    const sep = el("span","stm-sep");
    sep.setAttribute("aria-hidden","true");
    bar.appendChild(sep);
    group("Map view","stm-views",VIEWS,"data-view",setView);
    const help = el("button","stm-help");
    help.type = "button";
    help.setAttribute("aria-label", "Help: New here? 6 things");
    help.title = "New here? 6 things";
    help.innerHTML = '<span class="stm-help-q" aria-hidden="true">?</span><b class="stm-help-dot" hidden></b>';
    help.addEventListener("click",() => { if (window.SalishWelcome) window.SalishWelcome.open(); });
    bar.appendChild(help);
    let ws = id("wxStrip");
    if (!ws) {
      ws = el("button","wxstrip");
      ws.id = "wxStrip"; ws.type = "button";
      ws.setAttribute("aria-expanded","false");
      ws.setAttribute("aria-controls","wxPanel");
      ws.setAttribute("aria-label","Loading forecast");
      ws.innerHTML = '<span class="st-skel st-skel-wx" aria-hidden="true"></span>';
    }
    const slot = el("div"); slot.className = "stm-wx"; slot.appendChild(ws); bar.appendChild(slot);
    const head = document.querySelector("header.stnav");
    if (head?.nextSibling) head.parentNode.insertBefore(bar,head.nextSibling);
    else document.body.appendChild(bar);
    window.addEventListener("salish:time",reflect);
    if (window.MutationObserver) {
      const watch = (node,fn,options={childList:true,subtree:true}) => {
        if (node) new MutationObserver(fn).observe(node,options);
      };
      watch(id("runsBtn"),reflect,{attributes:true,attributeFilter:["aria-expanded"]});
      watch(bar,() => {
        const p = bar.querySelector("#wxPanel");
        if (p) document.body.appendChild(p);
      });
      watch(document.body,() => {
        const dot = bar.querySelector(".stm-help-dot");
        if (dot) dot.hidden = !id("welcomePill");
      },{childList:true});
      watch(id("layers"),() => { if (Object.keys(pending).length) flush(); });
    }
  }
  function start() {
    const s = fromURL(), revisit = entry()?.stModes;
    const saved = !s.fromUrl && revisit || s;
    state = choice(saved.activity,saved.water,saved.access);
    build();
    setView(s.view,"pop",revisit);
    remember();
    if (!revisit && (s.fromUrl || (normActivity(read(ACT_KEY)) && !read("st-layers-v1")))) {
      save();
      apply();
      let first = pending;
      id("layers")?.addEventListener("change",e => { if (e.isTrusted) first = null; });
      if (document.readyState !== "complete") window.addEventListener("load",() => { if (pending === first) apply(); });
    }
  }
  window.addEventListener("popstate",e => {
    const s = e.state?.stModes || fromURL();
    change(choice(s.activity,s.water,s.access),"pop");
    setView(s.view,"pop",s);
  });
  api.get = () => ({...state});
  api.setWater = pickWater;
  api.setAccess = pickAccess;
  api.setActivity = a => a === "all" ? change(choice(a)) : pickAccess(normActivity(a));
  api.setView = v => setView(v);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded",start);
  else start();
}
})(typeof self !== "undefined" ? self : this);
