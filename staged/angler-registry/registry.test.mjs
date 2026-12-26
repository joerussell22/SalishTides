import {test} from 'node:test';
import assert from 'node:assert/strict';
import {harness} from './test-support.mjs';
import {assembleRegistry} from './registry.mjs';
const area={area:'sound',role:'owner',day:'2026-12-27'};
const post={...area,replaceId:null};
const ok={ok:true};
const no={error:'not_allowed'};

async function setup(options={},notify=true) {
  const h=harness(options);
  const {call}=h;
  for(const id of ['A','B','C']) assert.deepEqual(await call(id,'profile',{alias:'Angler'+id,notify}),ok);
  assert.deepEqual(await call('A','post',post),ok);
  const {items}=await call('B','search',area);
  assert.equal(items.length,1);
  const plan={id:items[0].id};
  assert.deepEqual(await call('B','request',plan),ok);
  const intro={id:(await call('A','me')).requests[0].id};
  const accept=()=>call('A','accept',intro);
  const share=async()=>{
    assert.deepEqual(await accept(),ok);
    for(const actor of ['B','A'])assert.deepEqual(await call(actor,'share',intro),ok);
  };
  return {...h,plan,intro,accept,share};
}

test('registered, approved adults only. No other identity, point, fee or arbitrary text accepted',async()=>{
  const {raw,users,call}=harness();
  assert.equal((await raw('unknown',{action:'me'})).status,401);
  users.get('A').eligible=false;
  assert.equal((await raw('A',{action:'me'})).status,403);
  users.get('A').eligible=true;
  for(const alias of ['A@example.test','x1234567','12!','Captain Name'])assert.deepEqual(await call('A','profile',{alias,notify:false}),no);
  assert.deepEqual(await call('A','search',area),no);
  assert.deepEqual(await call('A','profile',{alias:'Alias',notify:false,userId:'B'}),no);
  assert.deepEqual(await call('A','profile',{alias:'Alias',notify:false}),ok);
  for(const change of [{role:'charter'},{area:'pier'},{lat:1},{fee:5},{message:'test'},
    {day:'2026-12-25'},{day:'2026-12-32'},{day:'2027-01-26'}])
    assert.deepEqual(await call('A','post',{...post,...change}),no);
});

test('only matching current plans are searchable. Private IDs and addresses stay server-side',async()=>{
  const {call,plan,intro}=await setup();
  for(const who of ['A','B'])assert.deepEqual(await call(who,'search',area),{items:[]});
  const found=(await call('C','search',area)).items;
  assert.deepEqual(found,[{...plan,alias:'AnglerA',...area}]);
  assert.deepEqual(await call('C','search',{...area,area:'chelan'}),{items:[]});
  assert.deepEqual(await call('C','search',{...area,role:'bank'}),{items:[]});
  assert.deepEqual(await call('B','request',plan),no);
  assert.deepEqual(await call('A','request',plan),no);
  assert.deepEqual(await call('B','accept',intro),no);
  assert.deepEqual(await call('B','close',plan),no);
  assert.deepEqual(await call('C','me'),{profile:{alias:'AnglerC',notify:true},mine:[],requests:[]});
  for(const op of ['accept','reveal','share','block','revoke','withdraw'])
    assert.deepEqual(await call('C',op,intro),no);
  assert(!JSON.stringify(await call('A','me')).includes('@'));
});

test('mutual grants, explicit lookup, revocation, provider changes and re-consent',async()=>{
  const {call,users,intro,accept,sql}=await setup();
  assert.deepEqual(await call('B','share',intro),no);
  assert.deepEqual(await accept(),ok);
  assert.deepEqual(await call('B','share',intro),ok);
  assert.deepEqual(await call('A','reveal',intro),no);
  assert.deepEqual(await call('A','share',intro),ok);
  assert.deepEqual(await call('C','reveal',intro),no);
  assert.deepEqual(await call('B','reveal',intro),{email:'A@example.test'});
  assert.deepEqual(await call('A','reveal',intro),{email:'B@example.test'});
  users.get('B').email='Changed@example.test';
  users.get('B').contactVersion='v2';
  assert.deepEqual(await call('A','reveal',intro),no);
  assert.deepEqual(await call('A','revoke',intro),ok);
  assert.equal((await call('B','me')).requests[0].shared,false);
  assert.deepEqual(await call('B','reveal',intro),no);
  for(const who of ['B','A'])assert.deepEqual(await call(who,'share',intro),ok);
  users.get('B').emailVerified=false;
  assert.deepEqual(await call('A','reveal',intro),no);
  for(const table of ['members','plans','introductions','notices','blocks'])
    assert(!JSON.stringify(sql.prepare('SELECT * FROM '+table).all()).includes('@'));
});

test('one seat can only be accepted once and cannot reopen silently',async()=>{
  const {call,plan,intro}=await setup();
  assert.deepEqual(await call('C','request',plan),ok);
  const other={id:(await call('A','me')).requests.find(x=>x.id!==intro.id).id};
  const outcomes=await Promise.all([call('A','accept',intro),call('A','accept',other)]);
  assert.equal(outcomes.filter(x=>x.ok).length,1);
  assert.equal((await call('A','me')).requests.length,1);
  assert.deepEqual(await call('C','search',area),{items:[]});
  const winner=(await call('A','me')).requests[0];
  assert.deepEqual(await call('A','withdraw',{id:winner.id}),ok);
  assert.deepEqual((await call('A','me')).mine,[]);
});

test('new area invalidates old replies, contact grants and pending notices. Stale replacements fail',async()=>{
  const {call,plan,share,intro,sql}=await setup();
  await share();
  const next={...post,area:'chelan',replaceId:plan.id};
  assert.deepEqual(await call('A','post',post),no);
  assert.deepEqual(await call('A','post',next),ok);
  assert.deepEqual(await call('A','post',next),no);
  assert.deepEqual(await call('B','reveal',intro),no);
  assert.deepEqual(await call('B','request',plan),no);
  assert.equal((await call('A','me')).mine[0].area,'chelan');
  assert.equal(sql.prepare('SELECT count(*) n FROM notices').get().n,0);
});

test('blocks cut off both directions and remain effective after profile recreation',async()=>{
  const {call,share,intro,sql}=await setup();
  await share();
  assert.deepEqual(await call('B','block',intro),ok);
  assert.deepEqual(await call('A','reveal',intro),no);
  await call('A','delete');
  await call('A','profile',{alias:'Different',notify:false});
  await call('A','post',post);
  assert.deepEqual(await call('B','search',area),{items:[]});
  assert.equal((await call('C','search',area)).items.length,1);
  assert.equal(sql.prepare('SELECT count(*) n FROM notices').get().n,0);
});

test('Pacific midnight hides expired requests before purge, including around DST',async()=>{
  const {now,call,sql,share,purge,intro}=await setup();
  await share();
  now.value=Date.parse('2026-12-28T07:59:59Z');
  assert.equal((await call('A','me')).requests.length,1);
  now.value+=1000;
  assert.equal((await call('A','me')).requests.length,0);
  assert.deepEqual(await call('A','reveal',intro),no);
  await purge();
  assert.equal(sql.prepare('SELECT count(*) n FROM plans').get().n,0);
  now.value=Date.parse('2027-03-14T09:10Z');
  await call('A','post',{...post,day:'2027-03-14'});
  now.value=Date.parse('2027-03-15T06:59:59Z');
  assert.equal((await call('A','me')).mine.length,1);
  now.value+=1000;
  assert.equal((await call('A','me')).mine.length,0);
});

test('no email without opt-in and a single live atomic claim',async()=>{
  const h=await setup({},false);
  assert.equal(h.sql.prepare('SELECT count(*) n FROM notices').get().n,0);
  const {sql,dispatch,sent,call,accept}=await setup();
  const event=sql.prepare('SELECT id FROM notices').get().id;
  assert.equal((await Promise.all([dispatch(event),dispatch(event)])).filter(Boolean).length,1);
  assert.equal(sent.length,1);
  assert.equal(sent[0].to,'A@example.test');
  assert(!/Angler|sound|2026|@/.test(sent[0].text));
  await accept();
  const accepted=sql.prepare('SELECT id FROM notices').get().id;
  await call('B','notifyOff');
  assert.equal(await dispatch(accepted),false);
});

test('privacy controls stay available when registration and outbound limits are zero',async()=>{
  const {call,share,args}=await setup();
  await share();
  const locked=assembleRegistry({...args,actionsPerDay:0,noticesPerDay:0});
  const request=cmd=>locked.handle(new Request(args.origin+'/api/angler',{method:'POST',
    headers:{cookie:'test=A',origin:args.origin,'x-salish-request':'1','content-type':'application/json'},
    body:JSON.stringify(cmd)}));
  assert.equal((await request({action:'search',...area})).status,403);
  assert.equal((await request({action:'notifyOff'})).status,200);
  assert.equal((await request({action:'delete'})).status,200);
  assert.deepEqual((await call('B','me')).requests,[]);
});

test('a verified session alone does not enable email dispatch or survive a suspension',async()=>{
  const {dispatch,sql,call,intro}=await setup({send:undefined});
  const event=sql.prepare('SELECT id FROM notices').get().id;
  assert.equal(await dispatch(event),false);
  sql.exec("UPDATE members SET enabled=0 WHERE subject='B'");
  assert.deepEqual(await call('A','accept',intro),no);
  assert.equal((await call('A','me')).requests.length,0);
  assert.equal(sql.prepare('SELECT count(*) n FROM notices').get().n,0);
});
