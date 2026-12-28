// Launch status must be conservative until matched. A pending lookup must
// never displace the angler's newer choice, even when the inventory fails.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';
const site=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..','site');
const data=path.join(site,'data');
const read=name=>JSON.parse(fs.readFileSync(path.join(data,name),'utf8'));
const places=fs.readFileSync(path.join(site,'places.js'),'utf8');
function sandbox(){
  const geo=read('places.geojson'), launches=geo.features.filter(f=>f.properties.kind==='launch');
  assert.equal(launches.length,91);
  const details=read('launch_details.json'), opens=[];
  let ok,fail;
  const held=new Promise((resolve,reject)=>{ok=resolve;fail=reject});
  const window={addEventListener(){},SalishOpenCard(){},SalishRecon:{open:s=>opens.push(s)},
    fetchOnce:u=>u.endsWith('places.geojson')?Promise.resolve(geo):held};
  const document={head:{appendChild(){}},createElement(){return {}},addEventListener(){},getElementById(){return null}};
  vm.runInNewContext(places,{window,navigator:{onLine:true},document,URL});
  return {P:window.SalishPlaces,details,opens,launches,ok,fail};
}
for(const status of ['pending','failure','stale','missing']){
  test('All 91 launches keep Directions secondary and no pass claim when '+status,async()=>{
    const {P,details,opens,launches,ok,fail}=sandbox();
    if(status!=='pending'){
      const loaded=P.openByName('NO SUCH LAUNCH');
      if(status==='failure')fail(new Error('503'));
      if(status==='stale')ok({...details,generated_utc:'2020-01-01T00:00:00Z'});
      if(status==='missing')ok({launches:{},generated_utc:new Date().toISOString()});
      await loaded;
    }
    for(const f of launches){
      P.openFeature(f);
      const s=opens.pop();
      assert.equal(s.name,f.properties.name);
      assert.ok(s.demoteDirections,s.name);
      assert.equal(s.when.passBadge,'',s.name);
      if(status!=='stale'){
        assert.equal(s.answerTone,'warn',s.name);
        assert.equal(s.when.facilities.some(x=>x.k==='Fee'),false,s.name);
      }
    }
  });
}
for(const failed of [true,false]){
  test('Delayed lookup cannot replace a newer launch when details '+(failed?'fail':'arrive'),async()=>{
    for(const method of ['openByName','openFirst']){
      const {P,details,opens,launches,ok,fail}=sandbox();
      const first=launches[0].properties, next=launches[1];
      const lookup=P[method]({openByName:first.name,openFirst:'launch'}[method]);
      assert.equal(P.openFeature(next),next.properties.name);
      if(failed)fail(new Error('503')); else ok(details);
      await lookup;
      assert.deepEqual(opens.map(s=>s.name),[next.properties.name],method);
    }
  });
}

