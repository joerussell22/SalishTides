(function(root) {
"use strict";
const planner = root.SalishMapIntent || (typeof require === "function" && require("./map-intent.js"));
const ACT_KEY = "st_activity";
const ACTIVITIES = [
  {id:"all",label:"All"},{id:"shore",label:"Shore"},{id:"boat",label:"Boat"},
  {id:"rivers",label:"Rivers & Lakes"},{id:"crab",label:"Crab"},{id:"clam",label:"Clam"}
];
const WATERS = [{id:"any",label:"Any water"},{id:"fresh",label:"Fresh"},{id:"salt",label:"Salt"}];
const VIEWS = [{id:"live",label:"Live Now",glyph:"●",short:"Live"},{id:"seasons",label:"Species & Seasons",glyph:"◈",short:"Seasons"}];
const base = {placeNames:true,shoreAccess:true,pier:true,beach:true,launch:true,depth:true,maLayer:true,currents:true,stLayer:false,wLayer:false,hsLayer:false,shLayer:false};
const LAYERS = {
  all:{...base,hsLayer:true,wLayer:true,stLayer:true,wind:true},shore:{...base,launch:false},boat:{...base,hsLayer:true,pier:false,beach:false},
  rivers:{...base,wLayer:true,stLayer:true,maLayer:false,currents:false,depth:false,launch:false,pier:false,beach:false,shoreAccess:false},
  crab:{...base,beach:false},clam:{...base,shLayer:true,launch:false,pier:false,maLayer:false,currents:false,depth:false}
};
const aliases = {pier:"shore","clam-beach":"clam",clams:"clam",shellfish:"clam",oyster:"clam",
  "rivers-lakes":"rivers",river:"rivers",lakes:"rivers",lake:"rivers",freshwater:"rivers",crabbing:"crab"};
const norm = v => String(v).trim().toLowerCase(), item = (l,id) => l.find(x => x.id === id);
const normActivity = v => item(ACTIVITIES,aliases[norm(v)] || norm(v))?.id || null;
const normView = v => /^(season|species)$/.test(norm(v)) ? "seasons" : item(VIEWS,norm(v))?.id || null;
const choice = planner?.filters || ((a,w) => ({activity:w === "fresh" ? "rivers" : normActivity(a) || "all"}));
const choose = s => choice(s.activity,s.water,s.access), keys = ["activity","water","access"];
const differs = (a,b) => keys.some(k => a[k] !== b[k]), query = q => String(q) ? "?" + q : "";
function readState(search, stored, prefs) {
  const q = new URLSearchParams(search), get = k => q.getAll(k).length === 1 && q.get(k);
  const a = normActivity(get("activity")) || normActivity(get("mode")), p = choice(a,get("water"),get("access"));
  const fromUrl = !!(a || p.water || p.access);
  return {...(fromUrl ? p : choice(stored,prefs?.water,prefs?.access)),view:normView(get("view")) || "live",fromUrl};
}
function writeSearch(search,s) {
  const q = new URLSearchParams(search), v = normView(s?.view), p = choice(s?.activity,s?.water,s?.access);
  if (!normActivity(s?.activity) && !p.water && !p.access) delete p.activity;
  keys.forEach(k => p[k] ? q.set(k,p[k]) : q.delete(k));
  if (v === "seasons") q.set("view",v); else q.delete("view");
  return query(q);
}
function layersFor(a,w,acc) {
  const l = {...LAYERS[w === "fresh" ? "rivers" : normActivity(a) || "all"]};
  if (!w && (a === "shore" || a === "boat")) l.wLayer = true;
  if (w === "salt") l.wLayer = l.stLayer = false;
  if (w === "fresh" && acc) l.stLayer = false;
  return l;
}
const api = {ACTIVITIES,VIEWS,LAYERS,DEFAULT_ACTIVITY:"all",DEFAULT_VIEW:"live",ACT_KEY,
  normActivity,normView,readState,writeSearch,layersFor,boot};
if (typeof module === "object" && module.exports) module.exports = api; else { root.SalishModes = api; boot(); }

function boot() {
  const id = k => document.getElementById(k);
  if (typeof document === "undefined" || id("stModes")) return;
  const intent = window.SalishIntent, clock = window.SalishTime, scrub = window.SalishTimeScrubber;
  const emit = (n,d) => { try { window.dispatchEvent(new CustomEvent(n,{detail:d})); } catch {} };
  let state = {activity:"all",view:"live"}, pending = {}, queued = false, restoring = false;
  const read = k => { try { return localStorage.getItem(k); } catch {} };
  const fromURL = () => readState(location.search,read(ACT_KEY),{water:read("st_water"),access:read("st_access")});
  function save() {
    try { for (const k of keys) state[k] ? localStorage.setItem("st_"+k,state[k]) : localStorage.removeItem?.("st_"+k); } catch {}
  }
  function flush() {
    const st = window.SalishStocking;
    if ("stLayer" in pending && st?.setDesired) {
      const w = pending.stLayer; delete pending.stLayer; st.setDesired(w); st.syncControl?.(id("stLayer"));
    }
    id("layers")?.querySelectorAll('input[type="checkbox"]').forEach(c => {
      const k = c.id || c.getAttribute("data-layer") || c.getAttribute("data-place");
      if (!Object.hasOwn(pending,k)) return;
      const w = pending[k]; delete pending[k];
      if (!c.disabled && c.checked !== w) { c.checked = w; c.dispatchEvent(new Event("change",{bubbles:true})); }
    });
  }
  const layers = () => layersFor(state.activity,state.water,state.access);
  function apply() { pending = layers(); if (!pending.depth) pending.bands = false; flush(); }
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
    if (v !== state.view) setView(v,"sync"); else if (v === "seasons") remember();
  }
  function snapshot() {
    const at = planned() ? clock.now() : null;
    return {...state,at,forecast:!!at && at === scrub?.getState?.().targetMs,closed:!runsOpen() && !queued};
  }
  const entry = () => { try { return history.state; } catch {} };
  function remember() {
    const stModes = snapshot(), cur = entry(), old = cur?.stModes;
    if (old && [...keys,"view","at","forecast","closed"].every(k => old[k] === stModes[k])) return;
    try { history.replaceState({...cur,stModes},""); } catch {}
  }
  function push(reset) {
    const {search,hash="",pathname} = location, q = new URLSearchParams(search);
    if (reset) [...keys,"mode"].forEach(k => q.delete(k));
    const next = reset ? query(q) : writeSearch(intent?.query() ?? search,state);
    if (next === search) return;
    const url = pathname + next + (reset || /^#(search|fish|water|rigs)$/.test(hash) ? hash : ""), stModes = snapshot();
    try { reset ? history.replaceState({...entry(),stModes},"",url) : history.pushState({stModes},"",url); } catch {}
  }
  function setView(view,how,saved) {
    const v = normView(view);
    if (!v) return;
    state.view = v;
    if (how !== "sync") {
      restoring = true;
      const at = v !== "live" && Number.isFinite(saved?.at) ? saved.at : null;
      try {
        if (at && scrub) scrub.history(at,saved.forecast);
        else if (v === "live" || saved) clock?.set(at);
      } finally { restoring = false; }
      syncRuns(saved);
    }
    paint(); if (how !== "pop") push(); emit("salish:view",{view:v});
  }
  const water = () => state.water || (state.activity === "rivers" ? "fresh" : "any");
  const method = () => state.access || (state.activity === "rivers" ? "all" : state.activity);
  const shellfish = a => a === "crab" || a === "clam";
  function change(pick,how) {
    const changed = differs(state,pick);
    if (how === "pop" && !changed) return;
    if (how !== "pop" && (how !== "reset" || changed)) intent?.activity(pick.activity,pick);
    state = {...pick,view:state.view}; save(); paint();
    if (how !== "pop") push(how === "reset");
    apply(); emit("salish:activity",{...state,layers:layers()});
  }
  function syncPlace(ctx) {
    if (!ctx || typeof ctx !== "object") return;
    const a0 = new URLSearchParams(location.search).get("area") || intent?.read?.().plan?.area;
    const rec = planner?.reconcileContext ? planner.reconcileContext({...state,area:a0},ctx) : choose(state);
    const pick = choose(rec), chg = differs(state,pick), hasA = Object.hasOwn(rec,"area"), nxt = {...pick,view:state.view};
    const ns = planner?.reconcileSearch ? planner.reconcileSearch(location.search,nxt,rec,ctx) : writeSearch(location.search,nxt);
    if (!chg && !hasA && ns === location.search) return;
    intent?.syncPlace?.(ctx); state = nxt; save(); paint();
    const np = location.pathname + ns, cur = entry() || {}, nh = {...cur,stModes:snapshot()};
    if (cur.stMapCamera) nh.stMapCamera = {...cur.stMapCamera,path:np};
    try { history.replaceState(nh,"",np + (location.hash || "")); } catch {}
    if (chg) apply();
    emit("salish:activity",{...state,...(hasA ? {area:rec.area} : {}),layers:layers(),place:ctx});
  }
  const pickWater = w => item(WATERS,w) && change(choice(w === "fresh" && shellfish(method()) ? "all" : method(),w));
  const pickAccess = a => a === "rivers" ? pickWater("fresh") : normActivity(a) && change(choice(a,shellfish(a) ? "salt" : water()));
  const el = (t, c) => Object.assign(document.createElement(t), {className:c || ""});
  const setA = (n,m) => { for (const k in m) n.setAttribute(k,m[k]); return n; };
  const bar = el("div","stm-bar"), sel = el("select","stm-sel"), summary = el("option"), groups = [];
  function group(label,cls,items,attr,onPick) {
    const g = setA(el("div","stm-grp " + cls),{role:"radiogroup","aria-label":label});
    const bs = items.map(it => {
      const b = setA(el("button","stm-pill"),{role:"radio",[attr]:it.id}); b.type = "button";
      if (it.id === "fresh") b.setAttribute("data-activity","rivers");
      b.innerHTML = (it.glyph ? '<span class="stm-glyph" aria-hidden="true">' + it.glyph + '</span>' : "") + '<span class="stm-l"></span>' + (it.short ? '<span class="stm-s" aria-hidden="true"></span>' : "");
      b.querySelector(".stm-l").textContent = it.label;
      if (it.short) { b.querySelector(".stm-s").textContent = it.short; b.setAttribute("aria-label",it.label); }
      b.addEventListener("click",() => onPick(it.id)); g.appendChild(b); return b;
    });
    g.addEventListener("keydown",e => {
      const i = bs.indexOf(document.activeElement), n = bs.length, nx = {ArrowRight:i+1,ArrowDown:i+1,ArrowLeft:i-1,ArrowUp:i-1,Home:0,End:n-1}[e.key];
      if (i < 0 || !Number.isInteger(nx)) return;
      e.preventDefault(); const t = bs[(nx+n)%n]; t.focus(); t.click();
    });
    groups.push(v => bs.forEach(b => { const on = b.getAttribute(attr) === v; b.setAttribute("aria-checked",String(on)); b.tabIndex = on ? 0 : -1; }));
    bar.appendChild(g);
  }
  function paint() {
    const w = water(), a = method(), r = document.documentElement;
    groups.forEach((u,i) => u([w,a,state.view][i]));
    const label = summary.textContent = item(WATERS,w).label + " · " + item(ACTIVITIES,a).label;
    summary.hidden = w === "any" || a === "all";
    sel.value = !summary.hidden ? "summary" : w === "any" ? a : w === "fresh" ? "rivers" : "salt";
    sel.setAttribute("aria-label","Water and access. " + label);
    r.setAttribute("data-st-activity", state.activity); r.setAttribute("data-st-water",w);
    r.setAttribute("data-st-access",a); r.setAttribute("data-st-view", state.view);
  }
  function build() {
    bar.id = "stModes"; setA(bar,{role:"toolbar","aria-label":"Map filters and view"});
    summary.value = "summary"; summary.disabled = true; sel.appendChild(summary);
    const waters = el("optgroup"), access = el("optgroup");
    waters.label = "Water"; access.label = "Access and shellfish";
    for (const it of WATERS) { const o = el("option"); o.value = it.id === "fresh" ? "rivers" : it.id; o.textContent = it.label; waters.appendChild(o); }
    ACTIVITIES.forEach(function (it) { var o = document.createElement("option"); if (it.id === "rivers") return; o.value = it.id; o.textContent = it.label; access.appendChild(o); });
    sel.appendChild(waters); sel.appendChild(access);
    sel.addEventListener("change",() => item(WATERS,sel.value) ? pickWater(sel.value) : pickAccess(sel.value));
    id("layersClear")?.addEventListener("click",() => change(choice("all"),"reset"));
    bar.appendChild(sel);
    group("Water","stm-waters",WATERS,"data-water",pickWater);
    group(access.label,"stm-acts",ACTIVITIES.filter(x => x.id !== "rivers"),"data-activity",pickAccess);
    bar.appendChild(setA(el("span","stm-sep"),{"aria-hidden":"true"}));
    group("Map view","stm-views",VIEWS,"data-view",setView);
    const help = el("button","stm-help"); help.type = "button";
    help.setAttribute("aria-label", "Help: New here? 6 things"); help.title = "New here? 6 things";
    help.innerHTML = '<span class="stm-help-q" aria-hidden="true">?</span><b class="stm-help-dot" hidden></b>';
    help.addEventListener("click",() => { if (window.SalishWelcome) window.SalishWelcome.open(); });
    bar.appendChild(help);
    let ws = id("wxStrip");
    if (!ws) {
      ws = setA(el("button","wxstrip"),{"aria-expanded":"false","aria-controls":"wxPanel","aria-label":"Loading forecast"});
      ws.id = "wxStrip"; ws.type = "button"; ws.innerHTML = '<span class="st-skel st-skel-wx" aria-hidden="true"></span>';
    }
    const slot = el("div"); slot.className = "stm-wx"; slot.appendChild(ws); bar.appendChild(slot);
    const head = document.querySelector("header.stnav");
    if (head?.nextSibling) head.parentNode.insertBefore(bar,head.nextSibling); else document.body.appendChild(bar);
    window.addEventListener("salish:time",reflect);
    if (window.MutationObserver) {
      const W = (n,fn,o={childList:true,subtree:true}) => n && new MutationObserver(fn).observe(n,o);
      W(id("runsBtn"),reflect,{attributes:true,attributeFilter:["aria-expanded"]});
      W(bar,() => { const p = bar.querySelector("#wxPanel"); if (p) document.body.appendChild(p); });
      W(document.body,() => { const d = bar.querySelector(".stm-help-dot"); if (d) d.hidden = !id("welcomePill"); },{childList:true});
      W(id("layers"),() => Object.keys(pending).length && flush());
    }
  }
  function start() {
    const s = fromURL(), rev = entry()?.stModes;
    state = choose(!s.fromUrl && rev || s); build(); setView(s.view,"pop",rev);
    if (rev || s.fromUrl) save(); remember();
    if (!rev && (s.fromUrl || (normActivity(read(ACT_KEY)) && !read("st-layers-v1")))) {
      save(); apply(); let f = pending;
      id("layers")?.addEventListener("change",e => { if (e.isTrusted) f = null; });
      if (document.readyState !== "complete") window.addEventListener("load",() => pending === f && apply());
    }
    if (window.__stPendingPlaceCtx) { const p = window.__stPendingPlaceCtx; delete window.__stPendingPlaceCtx; syncPlace(p); }
  }
  window.addEventListener("popstate",e => { const s = e.state?.stModes || fromURL(); change(choose(s),"pop"); setView(s.view,"pop",s); });
  Object.assign(api,{get:()=>({...state}),setWater:pickWater,setAccess:pickAccess,setActivity:a=>a==="all"?change(choice(a)):pickAccess(normActivity(a)),setView,syncPlace});
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded",start); else start();
}
})(typeof self !== "undefined" ? self : this);
