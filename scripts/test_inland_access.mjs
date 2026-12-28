// Reproduce freshwater routing and launch detail transitions without a network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = name => readFileSync(new URL('../'+name,import.meta.url),'utf8');
const json = name => JSON.parse(read(name));
const recon = read('site/recon.js');
function makePage() {
  const routes = [], store = new Map();
  const window = {addEventListener(){},SalishOpenCard(){},SalishTap:{directionsUrl(lat,lon){
    routes.push([lat,lon]);
    return 'https://www.google.com/maps/dir/?api=1&destination='+lat+','+lon;
  }}};
  const document={head:{appendChild(){}},createElement:()=>({}),addEventListener(){},getElementById:()=>null};
  const localStorage={getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v)};
  const ctx=vm.createContext({window,document,localStorage,URL,navigator:{onLine:true}});
  vm.runInContext(recon,ctx);
  const R=window.SalishRecon;
  function toggle(spec){
    let click;
    const root={setAttribute(){},querySelector:()=>null,addEventListener(t,f){if(t==='click')click=f;}};
    R.wire({querySelector:()=>root,setAttribute(){}},spec);
    click({target:{closest:s=>s==='[data-rb-wp]'?{classList:{toggle(){}},setAttribute(){}}:null}});
  }
  return {window,ctx,R,routes,toggle,store};
}
test('47 freshwater locations are water markers, six are list-only, none are access coordinates',()=>{
  const {R,routes}=makePage();
  const counts={};
  for(const w of json('site/data/waters.json').waters){
    const type=w.coords?.point||'none';
    counts[type]=(counts[type]||0)+1;
    const html=R.render({name:w.name,kind:w.type,lat:w.lat??NaN,lon:w.lon??NaN,coords:w.coords});
    assert.doesNotMatch(html,/google\.com\/maps\/dir|>Directions/,w.id);
    if(w.lat!=null){
      assert.match(html,/data-rb-wp=/);
      assert.match(html,/data-rb-ddm=/);
      assert.match(html,/No public access point is verified/);
    }
  }
  assert.deepEqual(counts,{'stream mouth':33,'lake point':14,none:6});
  assert.deepEqual(routes,[]);
});
for (const kind of ['river','lake']) test(kind+' only routes to an explicitly sourced access point',()=>{
  const {R,routes,toggle}=makePage();
  const marker={kind,name:'Marker',lat:47,lon:-122,id:'water:test',when:{banner:{title:'Notice',text:'Access limited'}}};
  const entry={lat:47.125,lon:-122.25,source:{title:'Landing & ramp',url:'https://example.org/entry'}};
  for(const accessPoint of [null,{}, {lat:47.1,lon:-122.2}, {...entry,lat:null}, {...entry,lon:-190},
      {...entry,source:{title:'Record',url:'javascript:invalid'}}]){
    const h=R.render({...marker,accessPoint});
    assert.doesNotMatch(h,/maps\/dir/);
    assert.ok(h.indexOf('Access limited')>0 && h.indexOf('Access limited')<h.indexOf('data-rb-wp='));
  }
  assert.equal(routes.length,0);
  const sourced={...marker,accessPoint:entry},h=R.render(sourced);
  assert.deepEqual(routes,[[entry.lat,entry.lon]]);
  assert.match(h,/destination=47.125,-122.25/);
  assert.match(h,/Landing &amp; ramp/);
  assert.ok(h.indexOf('Access limited')<h.indexOf('maps/dir'));
  assert.match(h,/data-rb-ddm="47° 00\.000/);
  toggle(sourced);
  assert.deepEqual([R.waypoints()[0].lat,R.waypoints()[0].lon],[47,-122]);
});
test('Roosevelt source and generated record agree and retain WDFW warning without a fixed-season claim',()=>{
  const raw=json('data/waters/lake-roosevelt.json');
  const built=json('site/data/waters.json').waters.find(w=>w.id==='lake-roosevelt');
  assert.equal(raw.note,built.note);
  assert.match(raw.note,/check WDFW/i);
  assert.doesNotMatch(raw.note,/sturgeon harvest|no fixed months/i);
});
test('Saving a launch once survives the transition from name to inventory ID in either direction',async t=>{
  const {window,ctx,R,toggle}=makePage();
  const fc=json('site/data/places.geojson'), launches=fc.features.filter(f=>f.properties.kind==='launch');
  const details=json('site/data/launch_details.json');
  let current;
  window.fetchOnce=async url=>url.endsWith('places.geojson')?fc:details;
  R.open=spec=>{current=spec;};
  vm.runInContext(read('site/places.js'),ctx);
  const P=window.SalishPlaces;
  const spec=f=>{current=null; P.openFeature(f);assert.ok(current);return current;};
  const before=launches.map(spec);
  await P.openByName('NO SUCH LAUNCH');
  const after=launches.map(spec);
  let changed=0;
  assert.equal(launches.length,91);
  for(let i=0;i<launches.length;i++){
    if(before[i].id!==after[i].id)changed++;
    for(const [a,b] of [[before[i],after[i]],[after[i],before[i]]]){
      toggle(a);
      assert.equal(R.waypoints().length,1,a.name);
      assert.match(R.render(b),/data-rb-wp="1" aria-pressed="true"/,a.name);
      toggle(b);
      assert.equal(R.waypoints().length,0,b.name);
    }
  }
  assert.ok(changed>0);
  t.diagnostic(changed+' of 91 launch identifiers changed after details arrived');
});
test('The launch alias cannot adopt a private waypoint or a different ramp',()=>{
  const {R,store,toggle}=makePage();
  const spec={id:'launch:Ramp',name:'Ramp',kind:'launch',lat:47,lon:-122};
  const pins=[{...spec,id:'w123',note:'Personal'},{...spec,id:'launch:Other',lat:46.5}];
  store.set('st-waypoints',JSON.stringify(pins));
  assert.match(R.render(spec),/data-rb-wp="1" aria-pressed="false"/);
  toggle(spec);
  toggle({...spec,id:'launch:312'});
  assert.deepEqual(JSON.parse(store.get('st-waypoints')),pins);
});
