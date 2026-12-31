// Hold the same tab open across a 36-hour boundary. No live location or network.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = file => fs.readFileSync(new URL('../site/' + file, import.meta.url), 'utf8');
const hour = 3600000;
const settle = () => new Promise(resolve => setImmediate(resolve));

async function fixture({fail = 0, cached = false} = {}) {
  const geo = JSON.parse(read('data/places.geojson'));
  const launches = geo.features.filter(f => f.properties.kind === 'launch');
  const doc = JSON.parse(read('data/launch_details.json'));
  let now = Date.parse(doc.generated_utc) + 34 * hour;
  const calls = {geo:0, details:0};
  const fetch = async url => {
    const isGeo = url.endsWith('places.geojson');
    if (isGeo) calls.geo++;
    else if (++calls.details <= fail) throw Error('offline');
    return {ok:true, headers:{get:()=>cached?'1':null},json:async()=>isGeo?geo:doc};
  };
  const timers = new Map();
  let timerId = 0, brief, renders = 0;
  const scroll = {scrollTop:80};
  const card = {hidden:false,querySelector:s=>s==='.card-scroll'?scroll:brief};
  const document = {
    readyState:'loading',head:{appendChild(){}},body:{classList:{contains:()=>true}},
    getElementById:id=>id==='card'?card:null,addEventListener(){},
    createElement:tag=>tag==='template'?{content:{firstElementChild:node()}}:{}
  };
  function node() {
    const button = {tagName:'BUTTON',textContent:'Copy location',focus(){document.activeElement=this;}};
    return {button,isConnected:true,contains:el=>el===button,
      querySelectorAll:s=>s.includes('button')?[button]:[],
      replaceWith(next){this.isConnected=false; brief=next; scroll.scrollTop=0; document.activeElement=null;}};
  }
  let selected = now;
  const timeListeners = [];
  const window = {
    SalishTime:{now:()=>selected, onChange:fn=>timeListeners.push(fn),live:()=>selected===now},
    addEventListener(){},SalishOpenCard(){},SalishRecon:{
      open(spec){if(brief) brief.isConnected=false; brief=node();brief.spec=spec;},
      render(){renders++;return '';},wire(_,spec){brief.spec=spec;}
    },
    setTimeout(fn,ms){timers.set(++timerId,{fn,due:now+ms});return timerId;},
    clearTimeout(id){timers.delete(id);}
  };
  const ctx = vm.createContext({window,document,URL,location:{href:'https://salish.test/map'},fetch,
    navigator:{onLine:true},Date:class extends Date {static now(){return now;}}});
  vm.runInContext(read('fetch.js'),ctx);
  vm.runInContext(read('places.js'),ctx);
  const api = window.SalishPlaces;
  await api.openByName('missing test feature');
  return {calls, launches, card, scroll, timers, document, window,
    scrub(hours){selected=now+hours*hour;timeListeners.forEach(fn=>fn(selected, !hours));},
    get brief(){return brief;}, get renders(){return renders;},
    pick(f){api.openFeature(typeof f==='string'?launches.find(x=>x.properties.name.startsWith(f)):f);return brief.spec;},
    advance(ms,fire=false){
      now+=ms;
      if(fire)for (const [id,t] of [...timers]) if(t.due<=now){ timers.delete(id); t.fn(); }
    }};
}

test('An open launch recomputes the ramp plate and limit at +18h and clears a missing height', async () => {
  const f=await fixture();
  const start=f.window.SalishTime.now();
  f.window.SalishTide={at:(_,__,{timeMs})=>({name:'Test tide',h:timeMs===start?20:timeMs===start+18*hour?-8:null})};
  const launch=f.launches.find(x=>/^Above /.test(f.pick(x).answer));
  assert.ok(launch);
  assert.equal(f.brief.spec.recon.plate.tideFt,20);
  const changed={};
  f.brief.querySelector=q=>['.rb-plate','[data-rb-answer]'].includes(q)?{replaceWith:n=>{changed[q]=n;}}:null;
  f.document.querySelectorAll=()=>[];
  f.window.SalishRecon.render=spec=>spec;
  f.document.createElement=()=>({content:{},set innerHTML(spec){
    this.content.firstElementChild={querySelector:q=>q==='.rb-plate'?spec.recon.plate:{text:spec.answer}};
  }});
  f.scrub(18);
  assert.equal(changed['.rb-plate'].tideFt,-8);
  assert.match(changed['[data-rb-answer]'].text,/^Below /);
  f.scrub(19);
  assert.equal(changed['.rb-plate'].tideFt,null);
  assert.doesNotMatch(changed['[data-rb-answer]'].text,/Above|Below/);
  assert.equal(f.calls.details,1);
});

test('All launches expire on open even if a background tab throttles every timer', async () => {
  const f=await fixture();
  assert.equal(f.launches.length,91);
  assert.ok(f.launches.some(x=>!f.pick(x).demoteDirections));
  f.advance(2*hour);
  for (const x of f.launches) {
    const spec=f.pick(x);
    assert.ok(spec.demoteDirections,spec.name);
    assert.equal(spec.when.passBadge,'');
  }
  assert.equal(f.pick('Fort Worden').answerTone,'closed');
  assert.equal(f.calls.details,1);
});

test('The visible launch expires at 36 hours without losing focus or scroll', async () => {
  const f=await fixture();
  assert.equal(f.pick('Home Boat Launch').when.passBadge,'Free');
  f.brief.button.focus();
  f.advance(2*hour-1,true);
  assert.equal(f.renders,0);
  f.advance(1,true);
  assert.ok(f.brief.spec.demoteDirections);
  assert.equal(f.brief.spec.when.passBadge,'');
  assert.equal(f.document.activeElement,f.brief.button);
  assert.equal(f.scroll.scrollTop,80);
  assert.equal(f.timers.size,0);
});

test('One retry after a rejected feed restores the closure for the latest pick only', async () => {
  const f=await fixture({fail:1});
  assert.ok(f.pick('Home Boat Launch').demoteDirections);
  assert.ok(f.pick('Fort Worden').demoteDirections);
  await settle();
  assert.deepEqual(f.calls,{geo:1,details:2});
  assert.equal(f.brief.spec.answerTone,'closed');
  assert.equal(f.renders,1);
  f.pick('Fort Worden');
  assert.equal(f.calls.details,2);
});

test('Failed retries remain cautious and never reopen a dismissed card', async () => {
  const f=await fixture({fail:2});
  f.pick('Fort Worden');
  await settle();
  assert.ok(f.brief.spec.demoteDirections);
  f.pick('Fort Worden');
  f.card.hidden=true;
  await settle();
  assert.deepEqual(f.calls,{geo:1,details:3});
  assert.equal(f.renders,0);
});

test('Cached data keeps closed launches closed and ordinary launches cautious', async () => {
  const f=await fixture({cached:true});
  assert.equal(f.pick('Fort Worden').answerTone,'closed');
  assert.ok(f.pick('Home Boat Launch').demoteDirections);
  assert.equal(f.timers.size,0);
});
