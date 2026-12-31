#!/usr/bin/env node
// Offline AO-037 browser audit. No writes except the requested report. Fail closed.
// node scripts/audit_invariants.mjs --root . --report audit.json
// --fallback <repo> can be repeated in precedence order for a sparse root.
// --no-fixtures replays only the checkout and its unmodified feed inventory.
// --project-checks runs the checkout's two Python gates. Use only on a trusted full checkout.
// The two map modes give 80 states. Another 40 exercise Layers and a real spot card.
// There are also 48 route checks. Field and release gates are tracked separately.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {execFileSync,spawnSync} from 'node:child_process';
import {parseArgs} from 'node:util';
const {values:o}=parseArgs({options:{root:{type:'string',default:'.'},fallback:{type:'string',multiple:true,default:[]},report:{type:'string'},width:{type:'string'},theme:{type:'string'},jobs:{type:'string',default:'2'},'project-checks':{type:'boolean'},'no-fixtures':{type:'boolean'},'static-only':{type:'boolean'}}});
if(!o.report&&!o['static-only'])throw Error('Supply --report FILE.json (or pass --static-only)');
const require=createRequire(import.meta.url);
const roots=[o.root,...o.fallback].map(d=>path.resolve(d,'site'));
const baseWidths=o.width==='320'?[[320,568]]:[[345,780],[390,844],[1440,900],[5120,1440]];
const envs=baseWidths.flatMap(([width,height])=>['light','dark'].map(theme=>({width,height,theme}))).filter(x=>(!o.width||+o.width===x.width)&&(!o.theme||o.theme===x.theme));
if(!envs.length || !Number.isInteger(+o.jobs) || +o.jobs<1)throw Error('Invalid width, theme or jobs');
const activities=['boat','rivers','clam','shore','crab'];
const routes=['','book','coming-soon.html','charters','my-water','map'];
const base='https://salish.test/SalishTides/', headers={'access-control-allow-origin':'*'};
const types={html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',css:'text/css; charset=utf-8',json:'application/json',geojson:'application/geo+json',svg:'image/svg+xml',png:'image/png',jpg:'image/jpeg',webp:'image/webp',woff2:'font/woff2',webmanifest:'application/manifest+json'};
const files=new Map(), served={}, digest=b=>createHash('sha256').update(b).digest('hex');
function fetchLocal(rel){
 if(!rel||rel.split(/[\\/]/).some(x=>x==='..'||!x)||path.isAbsolute(rel))return;
 if(!files.has(rel)){
  for(const [tier,dir] of roots.entries()){
   const f=path.resolve(dir,rel);
   if(!f.startsWith(dir+path.sep)||!fs.statSync(f,{throwIfNoEntry:false})?.isFile())continue;
   const body=fs.readFileSync(f);files.set(rel,body);
   served[rel]={tier,sha256:digest(body)};break;
  }
 }
 return files.get(rel);
}
for(const dir of roots)for(const name of fs.readdirSync(dir))if(/\.(css|js|html)$/.test(name))fetchLocal(name);
const book=fetchLocal('book.html').toString();
const boot=JSON.parse(fetchLocal('data/boot.json'));
const inventory=Array.isArray(boot.available_feeds)?boot.available_feeds:[];
const validInventory=Array.isArray(boot.available_feeds)&&inventory.every(name=>typeof name==='string'&&/^[\w.-]+\.(?:geo)?json$/.test(name));
// This allowlist matches the generated optional feeds in site/fetch.js. No observations,
// predictions or harvest permissions are invented. Shellfish freshness stays unknown.
const offlineFeeds={
 'predictions.json':{currents:{},tides:{}},
 'stocking.json':{status:'ok',waters:[]},
 'creel.json':{status:'ok',rows:[],sites:{}},
 'live_obs.json':{status:'unavailable',stations:{}},
 'rivers.json':{status:'unavailable',gauges:{},waters:{}},
 'counts.json':{status:'unavailable'},
 'water_temp.json':{status:'unavailable',stations:{}},
 'lake_profiles.json':{status:'unavailable',lakes:{}},
 'shellfish.json':{status:'unavailable',zones:[]},
 'shellfish_zones.geojson':{type:'FeatureCollection',status:'unavailable',features:[]}
};
// Never replace an advertised but missing file, even if the route is not visited.
// Read real files through fetchLocal so their original hashes stay in the audit.
const missingPublishedFeeds=validInventory?inventory.filter(name=>!fetchLocal('data/'+name)):[];
const fixtureFeeds=!o['no-fixtures']&&validInventory?Object.keys(offlineFeeds).filter(name=>
 !inventory.includes(name)&&!fetchLocal('data/'+name)).sort():[];
const fixtureHeaders={'x-salish-audit':'OFFLINE fixture'};
const offlineBoot=fixtureFeeds.length?{...boot,available_feeds:[...inventory,...fixtureFeeds].sort()}:null;
// Static clues and independently executable checks. The presence of a source line
// is not a behavioral pass. Registry paths are taken from the AO-034 gate.
function sourceGates(){
 const repo=path.resolve(o.root), read=rel=>fs.existsSync(path.join(repo,rel))?fs.readFileSync(path.join(repo,rel),'utf8'):'';
 const app=fetchLocal('app.js').toString(), actions=read('.github/workflows/checks.yml');
 const pyGates={};
 for(const name of ['check_data','check_plates']){
  const file='scripts/'+name+'.py';
  if(!o['project-checks']||o.fallback.length||!fs.existsSync(path.join(repo,file))){
   pyGates[name]={status:'unverified',reason:o.fallback.length?'Sparse checkout':'Requires --project-checks and project scripts'};continue;
  }
  const r=spawnSync(process.platform==='win32'?'python':'python3',['-B',file],{cwd:repo,timeout:90000,encoding:'utf8',env:{...process.env,PYTHONUTF8:'1'}});
  pyGates[name]={status:r.status===0?'pass':r.status==null?'unverified':'fail',exit:r.status,output:[r.stdout,r.stderr,r.error?.message].filter(Boolean).join('\n').slice(-2600)};
 }
 const rigs=new Set();
 for(const dir of roots.filter(d=>fs.existsSync(path.join(d,'rigs'))))for(const file of fs.readdirSync(path.join(dir,'rigs'),{withFileTypes:true,recursive:true})){
  if(file.isFile()&&/\.svg$/.test(file.name))rigs.add(path.relative(dir,path.join(file.parentPath,file.name)).replaceAll('\\','/'));
 }
 const rigLiterals=[...rigs].filter(k=>/\b10\s*[-–—]\s*15\s*lb\b/i.test(fetchLocal(k).toString()));
 const registry=['data/species.json','data/rigs.json','data/shellfish_doh.json','data/units/units.json'];
 const txt=name=>(fetchLocal(name)||Buffer.alloc(0)).toString();
 const emergency=txt('emergency.js'), stocking=txt('stocking.js'), home=txt('home.js'), weather=txt('weather.js'), conditions=txt('conditions.js'), verdict=txt('verdict.js'), sw=txt('sw.js');
 const appCss=txt('app.css'), polishCss=txt('polish.css'), mapModesCss=txt('map-modes.css'), depthJs=txt('depth.js');
 const onEmergencyOnlineBlock=(emergency.match(/function\s+onEmergencyOnline\b[\s\S]*?\n  \}/)||[''])[0];
 const stockingShowBlock=(stocking.match(/show:\s*function\s*\([^)]*\)\s*\{[\s\S]*?\}\s*\};/)||[''])[0];
 const restoreTogglesBlock=(app.match(/function\s+restoreLayerToggles\s*\(\)\s*\{[\s\S]*?\n  \}/)||[''])[0];
 const layersClearBlock=(app.match(/if\s*\(layersClear\)\s*layersClear\.addEventListener\([\s\S]*?\n  \}\);/)||[''])[0];
 const homeBadgeBlock=(home.match(/function\s+badge\s*\([^)]*\)\s*\{[\s\S]*?\n  \}/)||[''])[0];
 const Step2D={
  emergencyReconnect:{
   noCachedFeedAtZeroOnOnline:!!onEmergencyOnlineBlock&&(/feedNeedsRefresh/.test(emergency)&&/!\(cachedFeedAt\s*>\s*0\)/.test(emergency)||!/\bcachedFeedAt\s*=\s*0\b/.test(onEmergencyOnlineBlock)),
   wiresOnlineAndVisibility:/addEventListener\(\s*["']online["']/.test(emergency)&&/addEventListener\(\s*["']salish:online["']/.test(emergency)&&/addEventListener\(\s*["']visibilitychange["']/.test(emergency),
   failClosedUnverified:/Emergency status unavailable/.test(emergency)&&/suppressOpen:\s*true/.test(emergency)
  },
  stockingFailClosed:{
   stockingShowGuardsDisabled:!!stockingShowBlock&&/\b(?:disabled|unavailable)\b/i.test(stockingShowBlock)&&!/if\s*\(\s*c\s*\)\s*c\.checked\s*=\s*want\s*;/.test(stockingShowBlock),
   restoreLayerTogglesGuardsDisabled:!!restoreTogglesBlock&&/\.disabled\b/.test(restoreTogglesBlock),
   layersClearGuardsDisabled:!!layersClearBlock&&/\.disabled\b/.test(layersClearBlock)
  },
  zeroLiveWhenOffline:{
   homeBadgeGatesOffline:!!homeBadgeBlock&&!/return\s+ok\s*&&\s*obsShown\s*\?\s*["']LIVE["']/.test(homeBadgeBlock)&&/(?:!offline[\s\S]*?["']LIVE["']|offline[\s\S]*?\?[\s\S]*?["']OFFLINE["'][\s\S]*?["']LIVE["'])/.test(homeBadgeBlock),
   homeChecksFromCache:/__fromCache/.test(home),
   weatherGatesOffline:/navigator\.onLine\s*===\s*false/.test(weather)&&/degraded/.test(weather)&&/showingSaved/.test(weather),
   conditionsAndVerdictNoUnguardedLive:/isTrulyLive/.test(conditions)&&/isTrulyLive/.test(verdict)&&/["']offline["']/.test(verdict)&&/["']salish:online["']/.test(verdict)
  },
  mobileAndContrast:{
   safeZone2160:/@media\s*\(min-width:\s*2161px\)/.test(polishCss)&&/--safe-l:\s*calc\(\(100vw - 2160px\) \/ 2\)/.test(polishCss)&&/@media\s*\(min-width:\s*2161px\)/.test(mapModesCss),
   contourContrastTokens:/#97BFCA/i.test(polishCss)&&/#102F31/i.test(polishCss)&&/#97BFCA/i.test(depthJs)&&/#102F31/i.test(depthJs)&&/#FEFCF0/i.test(depthJs),
   touchTargetsAndReflow:/min-height:\s*44px/.test(appCss)&&/overflow-x:\s*(?:hidden|clip)/.test(mapModesCss+'\n'+polishCss)
  },
  swHardening:{
   bypassesEmergencyRules:/noCacheFeed/.test(sw)&&/emergency/.test(sw),
   stockingNoStoreNetworkFirst:/stocking\\\.json/i.test(sw)&&/"no-store"/.test(sw),
   marksCachedOffline:/x-st-from-cache/.test(sw)&&/X-Salish-Cached/i.test(sw),
   bypassesRangeAndCrossOrigin:/req\.headers\.has\("Range"\)/.test(sw)&&/url\.origin !== location\.origin/.test(sw)&&/r\.status === 200/.test(sw)
  }
 };
 return {
  I5:{pyGates,rigFiles:rigs.size,rigLiterals,stationCapSource:/PAIR_KM\s*=\s*25\b/.test(app)&&/<=\s*PAIR_KM/.test(app),pointInPolygon:'unverified'},
  I7:{availableFeeds:validInventory,missingPublishedFeeds,fixtureFeeds,fixtureMode:o['no-fixtures']?'none':'OFFLINE',publishedFeeds:inventory},
  I9:{provenance:'unverified',registryAtDocumentedPath:o.fallback.length?null:Object.fromEntries(registry.map(f=>[f,fs.existsSync(path.join(repo,f))]))},
  I10:{scriptPresent:fs.existsSync(path.join(repo,'scripts/check_org_invariants.mjs')),referencedInChecks:actions.includes('check_org_invariants.mjs'),branchProtection:'unverified',singleWriter:'unverified'},
  Step2D
 };
}
const diagnostics=sourceGates();
const step2dFailures=Object.entries(diagnostics.Step2D).flatMap(([group,checks])=>Object.entries(checks).filter(([,ok])=>!ok).map(([k])=>group+'.'+k));
if(o['static-only']){
 const out={mode:'static-only',roots,step2dFailures,diagnostics};
 if(o.report)fs.writeFileSync(o.report,JSON.stringify(out,null,2)+'\n');
 console.log(JSON.stringify(out,null,2));
 if(step2dFailures.length||Object.values(diagnostics.I5.pyGates).some(g=>g.status==='fail')||diagnostics.I5.rigLiterals.length||!diagnostics.I7.availableFeeds||missingPublishedFeeds.length||!diagnostics.I10.scriptPresent||!diagnostics.I10.referencedInChecks)process.exitCode=1;
 process.exit(process.exitCode||0);
}
let chromium;
try{({chromium}=require('playwright'))}catch{
 const pkg=process.env.PLAYWRIGHT_CORE||execFileSync(process.platform==='win32'?'python':'python3',['-c',"import pathlib,playwright;print(pathlib.Path(playwright.__file__).parent/'driver'/'package')"],{encoding:'utf8'}).trim();
 ({chromium}=require(pkg));
}
const fixtureUse=new Set(), blocked=new Set();
async function serve(r,errors){
 const url=r.request().url();
 if(url==='https://tiles.openfreemap.org/planet')return r.fulfill({headers,json:{tilejson:'3.0.0',tiles:['https://tiles.openfreemap.org/fake/{z}/{x}/{y}.pbf'],minzoom:0,maxzoom:14}});
 if(url.startsWith('https://tiles.openfreemap.org/sprites/')&&url.endsWith('.json'))return r.fulfill({headers,json:{}});
 if(url.startsWith('https://tiles.openfreemap.org/sprites/')&&url.endsWith('.png'))return r.fulfill({headers,contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')});
 if(!url.startsWith(base)||r.request().method()!=='GET'){
  blocked.add(new URL(url).origin);return r.fulfill({status:204,headers,body:''});
 }
 let rel=decodeURIComponent(new URL(url).pathname.slice('/SalishTides/'.length))||'index.html';
 if(!path.extname(rel))rel+='.html';
 const body=fetchLocal(rel);
 if(offlineBoot&&rel==='data/boot.json')return r.fulfill({headers:fixtureHeaders,json:offlineBoot});
 const range=r.request().headers().range?.match(/^bytes=(\d+)-(\d*)$/);
 if(body&&range){
  const first=+range[1], last=Math.min(body.length-1,range[2]?+range[2]:body.length-1);
  if(first>last)return r.fulfill({status:416,headers:{'content-range':'bytes */'+body.length}});
  return r.fulfill({status:206,headers:{'content-range':'bytes '+first+'-'+last+'/'+body.length,'accept-ranges':'bytes'},body:body.subarray(first,last+1)});
 }
 if(body)return r.fulfill({body,contentType:types[path.extname(rel).slice(1)]||'application/octet-stream'});
 if(rel.startsWith('data/')&&fixtureFeeds.includes(rel.slice(5))){
  fixtureUse.add(rel);
  return r.fulfill({headers:fixtureHeaders,json:offlineFeeds[rel.slice(5)]});
 }
 errors.push('404 '+rel);
 return r.fulfill({status:404,body:''});
}
// Sample actual painted controls. Ignore offscreen content, clipped drawers and inert fallback text.
function observe({theme,activity,view,inspect}){
 const q=s=>document.querySelector(s), all=s=>[...document.querySelectorAll(s)], rect=e=>e.getBoundingClientRect();
 const visible=e=>{
  if(!e||!e.checkVisibility({opacityProperty:true,visibilityProperty:true}))return false;
  const b=rect(e);
  if(!b.width||!b.height||b.top>=innerHeight||b.left>=innerWidth||b.right<=0||b.bottom<=0)return false;
  for(let p=e.parentElement;p&&p!==document.body;p=p.parentElement){
   const c=getComputedStyle(p),r=rect(p);
   if((c.overflowX!=='visible'&&(b.left>=r.right||b.right<=r.left))||(c.overflowY!=='visible'&&(b.top>=r.bottom||b.bottom<=r.top)))return false;
  }
  return true;
 };
 const shown=s=>all(s).filter(visible);
 const name=e=>(e.id||e.getAttribute('aria-label')||e.innerText||e.className||e.tagName).toString().trim().slice(0,70);
 const controls=shown('button,a[href],select,summary,input:not([type=hidden]),[role=button]').filter(e=>!e.closest('.maplibregl-marker,svg')&&!e.closest('label')&&rect(e).width>2);
 // A painted button can have a larger, real hit area via ::after. Verify both edges.
 const hitSize=e=>{
  const {x,y,width,height}=rect(e), cx=x+width/2,cy=y+height/2;
  const hits=(x,y)=>e.contains(document.elementFromPoint(x,y));
  return (width>=43.95||hits(cx-21.9,cy)&&hits(cx+21.9,cy))&&(height>=43.95||hits(cx,cy-21.9)&&hits(cx,cy+21.9));
 };
 const tiny=controls.filter(e=>!hitSize(e)).map(e=>[name(e),Math.round(rect(e).width),Math.round(rect(e).height)]);
 const small=shown('.stnav *,#stModes *,#card *,main h1,main p,main a,main button').filter(e=>e.childNodes.length&&[...e.childNodes].some(n=>n.nodeType===3&&n.textContent.trim())&&parseFloat(getComputedStyle(e).fontSize)<12).map(e=>[name(e),getComputedStyle(e).fontSize]);
 const clipped=controls.filter(e=>e.closest('.stnav,#stModes,#card')&&(rect(e).right>innerWidth+1||rect(e).left< -1||(e.scrollWidth>e.clientWidth+1&&/hidden|clip/.test(getComputedStyle(e).overflowX)))).map(name);
 const issues=[], check=(id,v)=>{if(!v)issues.push(id)};
 const data={title:document.title,url:location.pathname,theme:document.documentElement.dataset.theme,overflow:document.documentElement.scrollWidth-innerWidth,tiny:tiny.slice(0,16),small:small.slice(0,8),clipped,csp:window.auditCsp,issues};
 check('page-content',!!data.title&&document.body.innerText.trim().length>40);
 check('I6-theme',data.theme===theme);
 check('I6-horizontal',data.overflow<=1);
 check('I6-target',tiny.length===0);
 check('I6-font',!small.length);
 check('I6-clip',!clipped.length);
 check('I7-CSP',!!q('meta[http-equiv="Content-Security-Policy"]')&&!data.csp.length);
 if(!activity)return data;
 const mode=window.SalishModes?.get();
 data.mode=mode;check('I3-mode',mode?.activity===activity&&mode?.view===view);
 const groups={theme:'.stnav-theme,#themeBtn',layers:'#layersBtn,[aria-controls=layers]:not(#layersClose)',wind:'#wxStrip,#windNow,.wind-strip',slack:'#slackNow,.slack-strip,#verdictWhen',location:'#searchBtn,.stnav-search,#locationBtn'};
 data.visible=Object.fromEntries(Object.entries(groups).map(([k,s])=>[k,shown(s).map(name)]));
 for(const [key,items] of Object.entries(data.visible))check('I1-'+key,items.length<=1);
 const top=shown('.stnav,#stModes,#wxStrip').filter(e=>!e.closest('#stModes')||e.id==='stModes');
 data.chrome=Math.round(Math.max(0,...top.map(e=>rect(e).bottom)));
 check('I2-chrome',top.length===2&&data.chrome<=92);
 const hud=shown('.stnav a,.stnav button,#stModes button,#stModes select,#wxStrip,#layersBtn,#sheet,#card,.maplibregl-ctrl-group');
 data.outsideHud=hud.filter(e=>innerWidth>2160&&(rect(e).left<innerWidth/2-1081||rect(e).right>innerWidth/2+1081)).map(name);
 check('I6-HUD',!data.outsideHud.length);
 if(innerWidth===345){
  const bar=shown('#stModes button,#stModes select,#wxStrip');
  data.span=bar.length?Math.round(Math.max(...bar.map(e=>rect(e).right))-Math.min(...bar.map(e=>rect(e).left))):null;
  check('I2-fold',!!data.span&&data.span<=328);
 }
 data.salt=shown('#slackNow,#tideNow,#tideAnswer,#tideChart,.slack-strip,.tide-strip,#verdictWhen').map(e=>e.innerText).filter(t=>t&&!/^loading/i.test(t));
 data.salmon=shown('.hot-card,.salmon-chips,.hot-cards').filter(e=>/salmon|chinook|coho|chum|sockeye|steelhead/i.test(e.innerText)).map(name);
 if(activity==='rivers')check('I3-salt',!data.salt.length);
 if(['rivers','clam','crab'].includes(activity)||view==='live')check('I3-chips',!data.salmon.length);
 if(activity==='all'){
  let free=0;
  data.occluders={};
  for(let j=0;j<24;j++)for(let i=0;i<40;i++){
   const hit=document.elementFromPoint((i+.5)*innerWidth/40,(j+.5)*innerHeight/24);
   if(hit?.closest('#map')&&!hit.closest('.maplibregl-ctrl,.maplibregl-marker'))free++;
   else{
    const item=hit?.closest('.stnav,#stModes,#sheet,.zdock,.maplibregl-ctrl,.maplibregl-marker,#layers,#card')||hit;
    const id=item?.id||item?.classList[0]||item?.tagName||'unknown';
    data.occluders[id]=(data.occluders[id]||0)+1;
   }
  }
  data.canvasPercent=+(free*100/960).toFixed(1);
  check('I2-canvas',data.canvasPercent>=72);
  data.timings=window.auditTimes;
 }
 if(inspect){
  const card=q('#card.open .rb-card'), slot=s=>card?.querySelector(s);
  const glance=card?[...card.querySelectorAll('.rb-tier1,.rb-fish-front,[data-slot=now],.rb-glance,.rb-specs')].filter(e=>e.getClientRects().length).map(e=>e.innerText).join(' ').trim():'';
  const rows=card?[...card.querySelectorAll('.rb-quick,.rb-now>li,.rb-row,.rb-spec-row,[data-spec-row]')].filter(e=>e.getClientRects().length):[];
  data.card={key:card?.dataset.rbPlaceId,title:slot('h3')?.innerText,glance,rows:rows.length,words:glance.match(/\S+/g)?.length||0,tables:card?.querySelectorAll('table').length,hrefs:[...card?.querySelectorAll('a[href]')||[]].map(e=>e.href)};
  check('I4-card',visible(card)&&!!data.card.key);
  check('I4-tables',data.card.tables===0);
  if(activity==='boat'){
   const spot=window.SalishHotspots.list().find(s=>s.spot_id==='double-bluff');
   const raw=spot?.species_calendar||[], terms=slot('.hs-months')?.querySelectorAll('dt')||[];
   const monthNames=Array.from({length:12},(_,i)=>new Date(2026,i,1).toLocaleString('en-US',{month:'long'}));
   data.card.calendar=Array.from(terms,t=>[t.textContent,t.nextElementSibling?.textContent]);
   check('I4-months',raw.length>0&&raw.length===terms.length&&raw.every((row,i)=>data.card.calendar[i][1]===(monthNames.filter((_,m)=>row.months.includes(m+1)).join(', ')||'No months listed')));
  }
  check('I4-rows',rows.length<=6);
  if(!rows.length)data.card.rowCoverage='No recognized row markup. Verify the six spec fields separately.';
  check('I4-words',data.card.words>0&&data.card.words<=55);
  if(activity==='clam'){
   check('R10-beach',!/\b(?:creel|stocked|salmon|chinook|coho)\b/i.test(card?.innerText||''));
   check('R10-270200',data.card.hrefs.some(h=>/^https:\/\/wdfw\.wa\.gov\//.test(h)&&h.includes('270200')));
  }
  if(activity==='rivers')check('Freshwater-card',!/\b(?:slack current|next slack|next tide|tide height)\b/i.test(card?.innerText||''));
 }
 return data;
}

const states=[], problems=[], field=[];
const waitForPaint=p=>p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
async function session(browser,env){
 const {width,height,theme}=env;
 const context=await browser.newContext({viewport:{width,height},hasTouch:width<900,isMobile:width<900,timezoneId:'America/Los_Angeles',serviceWorkers:'block',reducedMotion:'reduce'});
 const errors=[];
 await context.route('**/*',r=>serve(r,errors).catch(e=>{if(!/closed|canceled/.test(e.message))errors.push(e.message)}));
 await context.routeWebSocket('**/*',ws=>ws.close());
 await context.addInitScript(theme=>{
  localStorage.setItem('st_theme',theme);
  window.auditTimes={};window.auditCsp=[];
  addEventListener('securitypolicyviolation',e=>auditCsp.push([e.violatedDirective,e.blockedURI]));
  for(const ev of ['salish:firstpaint','salish:ready','salish:details'])addEventListener(ev,()=>auditTimes[ev]=Math.round(performance.now()));
 },theme);
 const p=await context.newPage();
 p.setDefaultTimeout(7500);
 p.on('pageerror',e=>errors.push('runtime '+e.message));
 p.on('console',m=>{if(m.type()==='error')errors.push('console '+m.text().slice(0,160))});
 const hit=s=>width<900?p.locator(s).first().tap():p.locator(s).first().click();
 const record=(key,data)=>{
  data.errors=[...new Set(errors.splice(0))];
  if(data.errors.length)data.issues.push('I7-errors');
  states.push({...env,...key,...data});
 };
 const fail=(key,e)=>record(key,{issues:['interaction'],exception:e.message.slice(0,350)});
 try{
  for(const route of routes){
   const key={kind:'baseline',route:route||'/'};
   try{
    const response=await p.goto(base+route,{waitUntil:'domcontentloaded',timeout:18000});
    if(!response?.ok())throw Error('HTTP '+response?.status());
    if(route==='map')await p.waitForFunction(()=>window.SalishReady&&window.SalishFirstPaint&&window.SalishModes?.get&&window.SalishPlaces&&window.SalishHotspots&&window.SalishWaters,null,{timeout:12500});
    await p.evaluate(()=>document.fonts.ready.then(()=>true));
    await p.waitForTimeout(route==='map'?400:90);
    const data=await p.evaluate(observe,{theme,...(route==='map'?{activity:'all',view:'live'}:{})});
    record(key,data);
   }catch(e){fail(key,e)}
  }
  async function pickActivity(activity){
   if(await p.locator('#stModes .stm-sel').isVisible())await p.selectOption('#stModes .stm-sel',activity);
   else await hit('#stModes [data-activity="'+activity+'"]');
  }
  for(const activity of activities){
   for(const phase of ['live','seasons','inspect']){
    const key={kind:'map',activity,phase}, inspect=phase==='inspect',view=inspect?'live':phase;
    try{
     if(phase==='live')await pickActivity(activity);
     if((await p.evaluate(()=>SalishModes.get().view))!==view)await hit('#stModes [data-view="'+view+'"]');
     await waitForPaint(p);
     let panel;
     if(inspect){
      if(await p.locator('#layers').isVisible())await hit('#layersClose');
      if(await p.locator('#layersBtn').isVisible())await hit('#layersBtn');
      else{await hit('[data-z=more]');await hit('[data-z=layers]')}
      await p.locator('#layers').waitFor({state:'visible'});
      panel=await p.locator('#layers').evaluate(e=>{
       const {x,y,width,height}=e.getBoundingClientRect();
       return {x,y,width,height,checked:[...e.querySelectorAll('input[type=checkbox]:checked')].map(c=>c.id||c.dataset.layer||c.dataset.place)};
      });
      await hit('#layersClose');
      await p.locator('#layers').waitFor({state:'hidden'});
      await p.evaluate(async a=>{
       if(a==='boat')await SalishHotspots.open('double-bluff');
       else if(a==='rivers')SalishWaters.openCard('lake-washington');
       else await SalishPlaces.openByName({shore:'Edmonds Pier',clam:'Dosewallips State Park',crab:'Point Defiance Boat Launch'}[a]);
      },activity);
      await p.locator('#card.open .rb-card').waitFor({state:'visible'});
      await p.waitForTimeout(240);
     }
     const data=await p.evaluate(observe,{theme,activity,view,inspect});
     if(inspect){
      data.layers=panel;
      if(panel.x< -1||panel.y< -1||panel.x+panel.width>width+1||panel.y+panel.height>height+1||!panel.checked.length)data.issues.push('I6-layers');
      if(width>2160&&(panel.x<width/2-1081||panel.x+panel.width>width/2+1081))data.issues.push('I6-layersHUD');
      if(!new RegExp({boat:'Double Bluff',rivers:'Lake Washington',clam:'Dosewallips',shore:'Edmonds Pier',crab:'Point Defiance'}[activity],'i').test(data.card.title))data.issues.push('I4-identity');
      const anchors=data.card.hrefs.filter(h=>/\/book(?:\.html)?(?:\?[^#]*)?#/.test(h)).map(h=>new URL(h).hash.slice(1));
      data.card.bookAnchors=anchors;
      if(anchors.some(h=>!book.includes('id="'+h+'"')))data.issues.push('I4-broken-anchor');
     }
     record(key,data);
    }catch(e){fail(key,e)}
    finally{if(inspect)await p.evaluate(()=>{window.SalishCloseCard?.();if(document.querySelector('#layers:not([hidden])'))document.querySelector('#layersClose')?.click()}).catch(()=>{})}
   }
  }
  const cycle={...env,name:'Boat to Rivers to Clam to Boat',steps:[]};
  try{
   for(const activity of ['boat','rivers','clam','boat']){
    await pickActivity(activity);
    await waitForPaint(p);
    const row=await p.evaluate(observe,{theme,activity,view:'live'});
    const layers=await p.locator('#layers input[type=checkbox]:checked').evaluateAll(xs=>xs.map(c=>c.id||c.dataset.layer||c.dataset.place));
    const required={boat:['launch','depth','currents','hsLayer'],rivers:['stLayer','wLayer'],clam:['beach','shLayer']}[activity];
    const forbidden={boat:['beach','shLayer','stLayer','wLayer'],rivers:['beach','currents','depth','launch','shLayer','hsLayer'],clam:['launch','currents','depth','hsLayer','stLayer','wLayer']}[activity];
    const issues=row.issues.filter(i=>i.startsWith('I3'));
    if(required.some(l=>!layers.includes(l))||forbidden.some(l=>layers.includes(l)))issues.push('wrong-preset');
    cycle.steps.push({activity,mode:row.mode,layers,issues});
   }
  }catch(e){cycle.exception=e.message.slice(0,260)}
  cycle.errors=[...new Set(errors.splice(0))];field.push(cycle);
 }finally{
  await context.close();
  if(errors.length)problems.push({env,errors});
  console.log(width,theme,states.filter(r=>r.width===width&&r.theme===theme&&r.exception).map(r=>[r.activity||r.route,r.phase,r.exception.slice(0,82)]));
 }
}
const browser=await chromium.launch({args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
const version=browser.version(),queue=envs.slice();
try{await Promise.all(Array.from({length:Math.min(+o.jobs,envs.length)},async()=>{
 while(queue.length){const env=queue.shift();try{await session(browser,env)}catch(e){problems.push({env,exception:e.message})}}
}))}finally{await browser.close()}
const changed=[];
for(const [name,{tier,sha256}] of Object.entries(served)){
 const f=path.join(roots[tier],name);
 if(!fs.existsSync(f)||digest(fs.readFileSync(f))!==sha256)changed.push(name);
}
const counts={};
for(const row of states)for(const issue of row.issues)counts[issue]=(counts[issue]||0)+1;
const summary={baseline:states.filter(r=>r.kind==='baseline'&&!r.exception).length,map:states.filter(r=>r.kind==='map'&&!r.exception).length,exceptions:states.filter(r=>r.exception).length,statesWithFindings:states.filter(r=>r.issues.length).length,counts,changed};
const paint=states.filter(s=>s.route==='map').map(s=>s.timings?.['salish:firstpaint']).filter(Number.isFinite);
diagnostics.I8={firstPaintMs:paint,over300ms:paint.filter(ms=>ms>300).length,desktopTTI:'unverified',throttledTTI:'unverified'};
summary.releaseCertification='unverified';
const limitations=[
 ...(offlineBoot?['OFFLINE test responses extend available_feeds only for absent, unpublished optional collectors. Empty fixtures test UI wiring, never live readings or shellfish status.']:[]),
 'Offline Chromium. Fresh contexts. External tiles and feeds intercepted. No live, cached upgrade, throttled network or outage certification.',
 'Gear is the actual navigation target coming-soon.html. A /gear store is not assumed.',
 'I1-I4 and I6-I7 sample rendered controls, glance sections, card links and route errors. Not all icon, contrast, generated-anchor or cartographic facts are proven.',
 'I5 requires the separate data, plate, station cap and polygon checks. I8 event timings are local diagnostics, not TTI. I9 compiler provenance and I10 CI and writer locks require independent review.',
 'Angle Lake and the offline station transition require separate evidence. The four-step activity switch is recorded outside the 120 map states. No visual grade or release certification.'
];
fs.writeFileSync(o.report,JSON.stringify({version,roots,summary,diagnostics,limitations,fixtures:[...fixtureUse].sort(),externalOriginsBlocked:[...blocked],problems,states,field,served},null,2)+'\n');
console.log(JSON.stringify(summary));
if(summary.statesWithFindings||problems.length||changed.length||states.length!==envs.length*21||field.some(f=>f.exception||f.errors.length||f.steps.some(s=>s.issues.length))||Object.values(diagnostics.I5.pyGates).some(g=>g.status==='fail')||diagnostics.I5.rigLiterals.length||!diagnostics.I7.availableFeeds||missingPublishedFeeds.length||!diagnostics.I10.scriptPresent||!diagnostics.I10.referencedInChecks||step2dFailures.length)process.exitCode=1;
