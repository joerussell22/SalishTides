// Optional, isolated Chromium proof. Only synthetic identities, no real host.
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)('playwright');
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {harness} from './test-support.mjs';
import {createReviewApp,communityLink} from './review-app.mjs';

const origin='https://salish.invalid';
const ctx=harness({origin,clock:Date.now});
const readAsset=name=>readFileSync(new URL(name,import.meta.url),'utf8');
const app=createReviewApp({origin,reviewAccess:async()=>true,registry:ctx,readAsset});
const map=readFileSync(process.argv[2] || new URL('../../site/map.html',import.meta.url),'utf8');
const community=communityLink(map).match(/<nav class="ly-foot"[\s\S]*?<\/nav>/)?.[0];
assert(community?.includes('Fish with someone'));
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,headless:true});
const errors=[],requests=[];
const button=(p,name)=>p.getByRole('button',{name,exact:true}).click();
const confirm=(p,name)=>p.locator('dialog').getByRole('button',{name,exact:true}).click();
const wait=(p,text)=>p.getByText(text,{exact:true}).first().waitFor({state:'visible'});
const date=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Los_Angeles',day:'2-digit',month:'2-digit',year:'numeric'}).format(new Date(Date.now()+86400000));
async function visit(id){
  const c=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:900}});
  if(id)await c.addCookies([{name:'test',value:id,url:origin,secure:true,httpOnly:true,sameSite:'Strict'}]);
  await c.route('**/*',async route=>{
    const r=route.request(),url=new URL(r.url());
    if(url.origin!==origin){errors.push('external request');return route.abort();}
    if(url.pathname==='/map')return route.fulfill({contentType:'text/html',body:community});
    const headers=await r.allHeaders();
    if(url.pathname==='/my-water')assert.equal(headers.referer,undefined);
    const req=new Request(url,{method:r.method(),headers,body:r.postDataBuffer()??undefined});
    const res=await app(req);
    if(url.pathname==='/api/angler'){
      requests.push([id,r.postDataJSON().action,res.status]);
      if(![200,401,403].includes(res.status))errors.push('bad response '+res.status);
      if(!res.ok) console.log('staged response',r.postDataJSON().action,res.status);
      assert.match(res.headers.get('cache-control'),/no-store/);
      assert(!r.postData().includes('private-marker'));
    }
    return route.fulfill({status:res.status,body:await res.text(),headers:Object.fromEntries(res.headers)});
  });
  const p=await c.newPage();
  p.setDefaultTimeout(3000);
  p.on('pageerror',e=>errors.push(e.message));
  await p.goto(origin+'/map?waypoint=private-marker');
  await p.getByText('Fish with someone').click();
  assert.equal(p.url(),origin+'/my-water#introductions');
  return p;
}
async function setup(id,name){
  const p=await visit(id);
  await p.fill('#alias',name);
  assert.equal(await p.isChecked('#notify'),false);
  await button(p,'Create profile');
  await wait(p,'Profile saved.');
  return p;
}
async function selectTrip(p){
  await p.selectOption('#area','sound');await p.selectOption('#role','owner');await p.fill('#day',date);
}
async function layout(p){
  for(const mode of ['light','dark']){
    if(mode==='dark')await p.click('#theme');
    for(const width of [320,345,390,768,1440,5120]){
      await p.setViewportSize({width,height:900});
      assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0);
    }
  }
  await p.click('#theme');await p.setViewportSize({width:390,height:900});
}
try {
  const out=await visit();
  await wait(out,'Check my session');
  assert.equal(await out.locator('#alias').count(),0);
  await layout(out);
  const a=await setup('A','Skipper'),b=await setup('B','NewInTown');
  await button(a,'My plan');await selectTrip(a);
  await button(a,'Share plan');await confirm(a,'Share plan');await wait(a,'Plan saved.');
  await selectTrip(b);await button(b,'Search plans');await wait(b,'Skipper');
  await button(b,'Request introduction');
  await b.selectOption('#familiarity','new');await b.selectOption('#gear','bringing');
  await confirm(b,'Send request');await wait(b,'Request sent.');
  await button(a,'Refresh');await wait(a,'NewInTown');
  await wait(a,'Their reply — New to this water · Bringing my own gear');
  await layout(a);
  await button(a,'Accept');await confirm(a,'Accept');await wait(a,'Share my email');
  await button(a,'Share my email');await confirm(a,'Share my email');await wait(a,'Stop sharing');
  assert.equal(await a.getByText('Show email').count(),0);
  await button(b,'Refresh');await wait(b,'Share my email');
  await button(b,'Share my email');await confirm(b,'Share my email');await wait(b,'Show email');
  await button(a,'Refresh');await wait(a,'Show email');
  await button(b,'Show email');await confirm(b,'Show email');await wait(b,'A@example.test');
  await b.evaluate(()=>window.dispatchEvent(new Event('salish:logout')));
  assert(!/Skipper|example.test/.test(await b.locator('body').textContent()));
  await button(b,'Check my session');await wait(b,'Show email');
  await button(a,'Stop sharing');await confirm(a,'Stop sharing');await wait(a,'Share my email');
  await button(b,'Show email');await confirm(b,'Show email');await wait(b,'Check my session');
  assert(!/example.test/.test(await b.locator('body').textContent()));
  assert.equal(requests.at(-1)[2],403);
  await button(a,'Block');await confirm(a,'Block');await wait(a,'Updated.');
  assert.equal(ctx.sent.length,0);assert.deepEqual(errors,[]);
  console.log('PASS anonymous denial, private map link, 2 registered profiles, one guest, two consents, revoke on stale tab, block, logout, 24 layout checks, zero mail.');
}finally{await browser.close()}
