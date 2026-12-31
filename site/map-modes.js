(function(root) {
"use strict";
const pl = root.SalishMapIntent || (typeof require === "function" && require("./map-intent.js"));
const ACT_KEY = "st_activity";
const ACTIVITIES = [
  {id:"all",label:"All"},{id:"shore",label:"Shore"},{id:"boat",label:"Boat"},
  {id:"rivers",label:"Rivers & Lakes"},{id:"crab",label:"Crab"},{id:"clam",label:"Clam"}
];
const WATERS = [{id:"any",label:"Any water"},{id:"fresh",label:"Fresh"},{id:"salt",label:"Salt"}];
const VIEWS = [{id:"live",label:"Live Now",glyph:"●",short:"Live"},{id:"seasons",label:"Species & Seasons",glyph:"◈",short:"Seasons"}];
const T = true, F = false, B = {placeNames:true,shoreAccess:true,pier:T,beach:T,launch:T,depth:T,maLayer:T,currents:T,stLayer:F,wLayer:F,hsLayer:F,shLayer:F};
const LAYERS = {
  all:{...B,hsLayer:T,wLayer:T,stLayer:T,wind:T},shore:{...B,launch:F},boat:{...B,hsLayer:T,pier:F,beach:F},
  rivers:{...B,wLayer:T,stLayer:T,maLayer:F,currents:F,depth:F,launch:F,pier:F,beach:F,shoreAccess:F},
  crab:{...B,beach:F},clam:{...B,shLayer:T,launch:F,pier:F,maLayer:F,currents:F,depth:F}
};
const al = {pier:"shore","clam-beach":"clam",clams:"clam",shellfish:"clam",oyster:"clam",
  "rivers-lakes":"rivers",river:"rivers",lakes:"rivers",lake:"rivers",freshwater:"rivers",crabbing:"crab"};
const norm = v => String(v).trim().toLowerCase(), item = (l,id) => l.find(x => x.id === id);
const normActivity = v => item(ACTIVITIES,al[norm(v)] || norm(v))?.id || null;
const normView = v => /^(season|species)$/.test(norm(v)) ? "seasons" : item(VIEWS,norm(v))?.id || null;
const ch = pl?.filters || ((a,w) => ({activity:w === "fresh" ? "rivers" : normActivity(a) || "all"}));
const chs = s => ch(s.activity,s.water,s.access), keys = ["activity","water","access"];
const dif = (a,b) => keys.some(k => a[k] !== b[k]), qy = q => String(q) ? "?" + q : "", qs = s => new URLSearchParams(s);
function readState(search,stored,prefs) {
  const q = qs(search), get = k => q.getAll(k).length === 1 && q.get(k);
  const a = normActivity(get("activity")) || normActivity(get("mode")), p = ch(a,get("water"),get("access"));
  const fromUrl = !!(a || p.water || p.access);
  return {...(fromUrl ? p : ch(stored,prefs?.water,prefs?.access)),view:normView(get("view")) || "live",fromUrl};
}
function writeSearch(search,s) {
  const q = qs(pl?.needsBootSanitize?.(search) && pl.sanitizeSearch ? pl.sanitizeSearch(search) : search), v = normView(s?.view), p = ch(s?.activity,s?.water,s?.access);
  if (!normActivity(s?.activity) && !p.water && !p.access) delete p.activity;
  keys.forEach(k => p[k] ? q.set(k,p[k]) : q.delete(k));
  if (v === "seasons") q.set("view",v); else q.delete("view");
  return qy(q);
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
  if (typeof document === "undefined") return;
  const W = window, D = document, L = location, H = history, id = k => D.getElementById(k), on = (n,e,f) => n?.addEventListener(e,f);
  if (id("stModes")) return;
  const intent = W.SalishIntent, clock = W.SalishTime, scrub = W.SalishTimeScrubber;
  const emit = (n,d) => { try { W.dispatchEvent(new CustomEvent(n,{detail:d})); } catch {} };
  let state = {activity:"all",view:"live"}, pnd = {}, qd = false, rst = false;
  const rd = k => { try { return localStorage.getItem(k); } catch {} };
  const fUrl = () => readState(L.search,rd(ACT_KEY),{water:rd("st_water"),access:rd("st_access")});
  function save() {
    try { for (const k of keys) state[k] ? localStorage.setItem("st_"+k,state[k]) : localStorage.removeItem?.("st_"+k); } catch {}
  }
  function flush() {
    const st = W.SalishStocking;
    if ("stLayer" in pnd && st?.setDesired) {
      const w = pnd.stLayer; delete pnd.stLayer; st.setDesired(w); st.syncControl?.(id("stLayer"));
    }
    id("layers")?.querySelectorAll('input[type="checkbox"]').forEach(c => {
      const k = c.id || c.getAttribute("data-layer") || c.getAttribute("data-place");
      if (!Object.hasOwn(pnd,k)) return;
      const w = pnd[k]; delete pnd[k];
      if (!c.disabled && c.checked !== w) { c.checked = w; c.dispatchEvent(new Event("change",{bubbles:true})); }
    });
  }
  const lyr = () => layersFor(state.activity,state.water,state.access), apply = () => { pnd = lyr(); if (!pnd.depth) pnd.bands = false; flush(); };
  const rOpen = () => id("runsBtn")?.getAttribute("aria-expanded") === "true", pln = () => clock && !clock.live();
  function sRuns(saved) {
    const want = state.view === "seasons" && !(saved?.closed && pln()), r = W.SalishRuns;
    if (r && want !== rOpen()) want ? r.open() : r.close();
    qd = want && !rOpen();
  }
  on(D,"salishruns:ready",() => { if (qd) sRuns(); });
  function rfl(e) {
    if (rst) return;
    const v = rOpen() || pln() ? "seasons" : "live";
    if (e?.detail?.restored) { state.view=v; paint(); rem(); return; }
    if (v !== state.view) setView(v,"sync"); else if (v === "seasons") rem();
  }
  function snap() {
    const at = pln() ? clock.now() : null;
    return {...state,at,forecast:!!at && at === scrub?.getState?.().targetMs,closed:!rOpen() && !qd};
  }
  const entry = () => { try { return H.state; } catch {} };
  function rep(ns,extra) {
    const np = L.pathname + ns, cur = entry() || {}, nh = {...cur,...extra};
    if (cur.stMapCamera) nh.stMapCamera = {...cur.stMapCamera,path:np};
    try { H.replaceState(nh,"",np + (/^#wp=/i.test(L.hash) ? "" : L.hash || "")); } catch {}
  }
  function rem() {
    const stModes = snap(), cur = entry(), old = cur?.stModes;
    if (old && [...keys,"view","at","forecast","closed"].every(k => old[k] === stModes[k])) return;
    try { H.replaceState({...cur,stModes},""); } catch {}
  }
  function push(reset) {
    const {search,hash="",pathname} = L, q = qs(search), dk = [...keys,"mode"];
    const next = reset ? (pl?.sanitizeSearch ? pl.sanitizeSearch(search,{dropKeys:dk}) : (dk.forEach(k => q.delete(k)), qy(q))) : writeSearch(intent?.query() ?? search,state);
    if (next === search) return;
    const url = pathname + next + (!/^#wp=/i.test(hash) && (reset || /^#(search|fish|water|rigs)$/.test(hash)) ? hash : ""), stModes = snap();
    const cur = entry() || {}, ip = intent?.read?.(), hs = {stModes};
    if (!reset) {
      if (ip?.request && cur.stMapCard) hs.stMapCard = cur.stMapCard;
      if (cur.stLakeTrip && ip?.plan?.area === cur.stLakeTrip) hs.stLakeTrip = cur.stLakeTrip;
    }
    try { reset ? H.replaceState({...cur,stModes},"",url) : H.pushState(hs,"",url); } catch {}
  }
  function setView(view,how,saved) {
    const v = normView(view);
    if (!v) return;
    state.view = v;
    if (how !== "sync") {
      rst = true;
      const at = v !== "live" && Number.isFinite(saved?.at) ? saved.at : null;
      try {
        if (at && scrub) scrub.history(at,saved.forecast);
        else if (v === "live" || saved) clock?.set(at);
      } finally { rst = false; }
      sRuns(saved);
    }
    paint(); if (how !== "pop") push(); emit("salish:view",{view:v});
  }
  const water = () => state.water || (state.activity === "rivers" ? "fresh" : "any");
  const mth = () => state.access || (state.activity === "rivers" ? "all" : state.activity);
  const shf = a => a === "crab" || a === "clam";
  function change(pick,how) {
    const c = dif(state,pick);
    if (how === "pop" && !c) return;
    if (how !== "pop" && (how !== "reset" || c)) intent?.activity(pick.activity,pick);
    state = {...pick,view:state.view}; save(); paint();
    if (how !== "pop") push(how === "reset");
    apply(); emit("salish:activity",{...state,layers:lyr()});
  }
  function syncPlace(ctx) {
    if (!ctx || typeof ctx !== "object") return;
    const q0 = qs(L.search).getAll("area"), a0 = q0.length === 1 ? q0[0] : intent?.read?.().plan?.area;
    const rec = pl?.reconcileContext?.({...state,area:a0},ctx) || chs(state);
    const pick = chs(rec), c = dif(state,pick), hasA = Object.hasOwn(rec,"area"), nxt = {...pick,view:state.view};
    const ns = pl?.reconcileSearch?.(L.search,nxt,rec,ctx) ?? writeSearch(L.search,nxt);
    intent?.syncPlace?.(ctx);
    if (!c && !hasA && ns === L.search) return;
    state = nxt; save(); paint(); rep(ns,{stModes:snap()});
    if (c) apply();
    emit("salish:activity",{...state,...(hasA ? {area:rec.area} : {}),layers:lyr(),place:ctx});
  }
  const cW = w => ch(w === "fresh" && shf(mth()) ? "all" : mth(),w), cA = a => ch(a,shf(a) ? "salt" : water());
  const pW = w => item(WATERS,w) && change(cW(w)), pA = a => a === "rivers" ? pW("fresh") : normActivity(a) && change(cA(a));
  const el = (t,c) => Object.assign(D.createElement(t),{className:c || ""}), setA = (n,m) => { for (const k in m) n.setAttribute(k,m[k]); return n; };
  const bar = el("div","stm-bar"), sel = el("select","stm-sel"), sum = el("option"), grps = [];
  function grp(label,cls,items,attr,onPick,cand) {
    const g = setA(el("div","stm-grp " + cls),{role:"radiogroup","aria-label":label});
    const bs = items.map(it => {
      const b = setA(el("button","stm-pill"),{role:"radio",[attr]:it.id}); b.type = "button";
      if (it.id === "fresh") b.setAttribute("data-activity","rivers");
      b.innerHTML = (it.glyph ? '<span class="stm-glyph" aria-hidden="true">' + it.glyph + '</span>' : "") + '<span class="stm-l"></span>' + (it.short ? '<span class="stm-s" aria-hidden="true"></span>' : "");
      b.querySelector(".stm-l").textContent = it.label;
      if (it.short) { b.querySelector(".stm-s").textContent = it.short; b.setAttribute("aria-label",it.label); }
      on(b,"click",() => onPick(it.id)); g.appendChild(b); return b;
    });
    on(g,"keydown",e => {
      const i = bs.indexOf(D.activeElement), n = bs.length, k = e.key, nx = {ArrowRight:i+1,ArrowDown:i+1,ArrowLeft:i-1,ArrowUp:i-1,Home:0,End:n-1}[k];
      if (i < 0) return;
      if (k === "Enter" || k === " ") return e.preventDefault?.(), bs[i].click();
      if (!Number.isInteger(nx)) return;
      e.preventDefault?.(); const t = bs[(nx+n)%n], ap = cand && pl?.pinEligibility && intent?.activePlace?.();
      bs.forEach(b => b.tabIndex = b === t ? 0 : -1); t.focus();
      if (!ap || pl.pinEligibility(ap,cand(t.getAttribute(attr))).visible) t.click();
    });
    on(g,"focusout",e => { if (!bs.includes(e.relatedTarget)) paint(); });
    grps.push(v => bs.forEach(b => { const on = b.getAttribute(attr) === v; b.setAttribute("aria-checked",String(on)); b.tabIndex = on ? 0 : -1; }));
    bar.appendChild(g);
  }
  function paint() {
    const w = water(), a = mth(), r = D.documentElement;
    grps.forEach((u,i) => u([w,a,state.view][i]));
    const label = sum.textContent = item(WATERS,w).label + " · " + item(ACTIVITIES,a).label;
    sum.hidden = w === "any"; sel.value = w === "any" ? a : "summary";
    sel.setAttribute("aria-label","Water and access. " + label);
    r.setAttribute("data-st-activity", state.activity); setA(r,{"data-st-water":w,"data-st-access":a}); r.setAttribute("data-st-view", state.view);
  }
  function build() {
    bar.id = "stModes"; setA(bar,{role:"toolbar","aria-label":"Map filters and view"});
    sum.value = "summary"; sum.disabled = true; sel.appendChild(sum);
    const wsG = el("optgroup"), acG = el("optgroup"); wsG.label = "Water"; acG.label = "Access and shellfish";
    for (const it of WATERS) { const o = el("option"); o.value = it.id === "fresh" ? "rivers" : it.id; o.textContent = it.label; wsG.appendChild(o); }
    ACTIVITIES.forEach(function (it) { var o = document.createElement("option"); if (it.id === "rivers") return; o.value = it.id; o.textContent = it.label; acG.appendChild(o); });
    sel.appendChild(wsG); sel.appendChild(acG);
    on(sel,"change",() => item(WATERS,sel.value) ? pW(sel.value) : pA(sel.value));
    on(id("layersClear"),"click",() => change(ch("all"),"reset"));
    bar.appendChild(sel);
    grp("Water","stm-waters",WATERS,"data-water",pW,cW);
    grp(acG.label,"stm-acts",ACTIVITIES.filter(x => x.id !== "rivers"),"data-activity",pA,cA);
    bar.appendChild(setA(el("span","stm-sep"),{"aria-hidden":"true"}));
    grp("Map view","stm-views",VIEWS,"data-view",setView);
    const help = el("button","stm-help"); help.type = "button";
    help.setAttribute("aria-label", "Help: New here? 6 things"); help.title = "New here? 6 things";
    help.innerHTML = '<span class="stm-help-q" aria-hidden="true">?</span><b class="stm-help-dot" hidden></b>';
    on(help,"click",() => { if (window.SalishWelcome) window.SalishWelcome.open(); });
    bar.appendChild(help);
    let ws = id("wxStrip");
    if (!ws) {
      ws = setA(el("button","wxstrip"),{"aria-expanded":"false","aria-controls":"wxPanel","aria-label":"Loading forecast"});
      ws.id = "wxStrip"; ws.type = "button"; ws.innerHTML = '<span class="st-skel st-skel-wx" aria-hidden="true"></span>';
    }
    const slot = el("div"); slot.className = "stm-wx"; slot.appendChild(ws); bar.appendChild(slot);
    const head = D.querySelector("header.stnav");
    if (head?.nextSibling) head.parentNode.insertBefore(bar,head.nextSibling); else D.body.appendChild(bar);
    on(W,"salish:time",rfl);
    if (W.MutationObserver) {
      const O = (n,fn,o={childList:true,subtree:true}) => n && new MutationObserver(fn).observe(n,o);
      O(id("runsBtn"),rfl,{attributes:true,attributeFilter:["aria-expanded"]});
      O(bar,() => { const p = bar.querySelector("#wxPanel"); if (p) D.body.appendChild(p); });
      O(D.body,() => { const d = bar.querySelector(".stm-help-dot"); if (d) d.hidden = !id("welcomePill"); },{childList:true});
      O(id("layers"),() => Object.keys(pnd).length && flush());
    }
  }
  function start() {
    if (pl?.needsBootSanitize?.(L.search) && pl.sanitizeSearch) { const cs = pl.sanitizeSearch(L.search); if (cs !== L.search) rep(cs,{}); }
    const s = fUrl(), rev = entry()?.stModes;
    state = chs(!s.fromUrl && rev || s); build(); setView(s.view,"pop",rev);
    if (rev || s.fromUrl) save(); rem();
    if (!rev && (s.fromUrl || (normActivity(rd(ACT_KEY)) && !rd("st-layers-v1")))) {
      save(); apply(); let f = pnd;
      on(id("layers"),"change",e => { if (e.isTrusted) f = null; });
      if (D.readyState !== "complete") on(W,"load",() => pnd === f && apply());
    }
    if (W.__stPendingPlaceCtx) { const p = W.__stPendingPlaceCtx; delete W.__stPendingPlaceCtx; syncPlace(p); }
  }
  on(W,"popstate",e => { const s = e.state?.stModes || fUrl(); change(chs(s),"pop"); setView(s.view,"pop",s); });
  Object.assign(api,{get:()=>({...state}),setWater:pW,setAccess:pA,setActivity:a=>a==="all"?change(ch(a)):pA(normActivity(a)),setView,syncPlace});
  if (D.readyState === "loading") on(D,"DOMContentLoaded",start); else start();
}
})(typeof self !== "undefined" ? self : this);
