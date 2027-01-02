import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {harness,origin} from './test-support.mjs';
import {createReviewApp,communityLink} from './review-app.mjs';

test('staged app requires a separate review gate and cannot serve server files',async()=>{
  const h=harness();
  const get=path=>new Request(origin+path);
  const app=createReviewApp({origin,registry:h,reviewAccess:async()=>true,
    readAsset:name=>readFileSync(new URL(name,import.meta.url),'utf8')});
  assert.equal((await createReviewApp({origin})(get('/member.html'))).status,404);
  for(const path of ['/schema.sql','/registry.mjs','/guard.mjs','/notify.mjs','/cost.mjs','/test-support.mjs','/member.html?area=sound'])
    assert.equal((await app(get(path))).status,404);
  const html=await app(get('/my-water'));
  assert.equal(html.status,200);
  assert.match(html.headers.get('cache-control'),/no-store/);
  assert.match(html.headers.get('content-security-policy'),/frame-ancestors 'none'/);
  for(const path of ['/member.mjs','/examples.html','/member.css','/examples.css'])
    assert.equal((await app(get(path))).status,200);
  const sample=await (await app(get('/examples.html'))).text();
  assert.doesNotMatch(sample,/<(script|form|input)\b/i);
  assert.equal(sample.match(/<article>/g).length,6);
});

test('map handoff is idempotent and drops all location and search context',()=>{
  const map='<a class="panel-link" href="./charters.html">Local guides &amp; charters</a>';
  const result=communityLink(map);
  assert.match(result,/href=".\/my-water#introductions" rel="noreferrer"/);
  assert.equal(communityLink(result),result);
  assert.throws(()=>communityLink(''));
  assert.throws(()=>communityLink(map+map));
});

test('fresh authentication required even for a valid session at deletion',async()=>{
  for(const reauth of [undefined,async()=>false]){
    const {call}=harness({reauth});
    await call('A','profile',{alias:'Creek',notify:false});
    assert.deepEqual(await call('A','delete'),{error:'not_allowed'});
    assert.equal((await call('A','me')).profile.alias,'Creek');
  }
});

test('replies are structured, optional, trip-specific and never part of search',async()=>{
  const {call}=harness();
  // Use named test accounts from the identity harness.
  for(const id of ['A','B','C'])
    await call(id,'profile',{alias:'Fisher'+id,notify:false});
  const plan={day:'2026-12-26',role:'bank',area:'green'};
  await call('A','post',{...plan,replaceId:null});
  const {id}=(await call('B','search',plan)).items[0];
  assert.deepEqual(await call('B','request',{id,familiarity:'email',gear:null}),{error:'not_allowed'});
  assert.deepEqual(await call('B','request',{id,familiarity:'new',gear:'bringing'}),{ok:true});
  const mine=(await call('A','me')).requests[0];
  assert.equal(mine.familiarity,'new');
  assert.equal(mine.gear,'bringing');
  assert.equal((await call('C','me')).requests.length,0);
  assert.deepEqual(Object.keys((await call('C','search',plan)).items[0]).sort(),['alias','area','day','id','role']);
});
