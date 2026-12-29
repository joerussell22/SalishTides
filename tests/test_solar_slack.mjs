import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../site/slack.js';
const {fishingWindow, groups, daylight, backdrop} = globalThis.SalishSlack;
const at = Date.parse;
const event = time_utc => ({type:'slack', time_utc});
const sea = {lat:47.61,lon:-122.34};
const min=60_000;

test('angler windows require predicted current slack and a real zoned instant',()=>{
  for (const v of [null, {}, {type:'high',time_utc:'2026-12-21T16:00Z'}, {type:'low',height:0}, event('2026-12-21T16:00'),event('2026-02-30T06:42Z'),event('bad')]) assert.equal(fishingWindow(v),null);
  const t=at('2026-12-21T16:00Z');
  assert.deepEqual(fishingWindow(event('2026-12-21T08:00:00-08:00')),[t-30*min,t+30*min]);
});
test('close turns join only the fishing windows and retain each prediction',()=>{
  const a=event('2026-12-21T16:00Z'), b=event('2026-12-21T16:45Z'), c=event('2026-12-21T17:46Z');
  const t=at(a.time_utc);
  assert.deepEqual(groups([b,a,a,c,null]),[
    {start:t-30*min,end:t+75*min,turns:[t,t+45*min]},
    {start:t+76*min,end:t+136*min,turns:[t+106*min]}
  ]);
});
test('Seattle solar background has two true edges and an accessible PT label in summer and winter',()=>{
  for(const [date,offset,rise,set] of [['2026-06-21','-07:00','05:11','21:11'],['2026-12-21','-08:00','07:55','16:17']]) {
    const time=hhmm=>at(date+'T'+hhmm+offset);
    const a=time('00:00'),b=time('23:59'),d=daylight(sea,a,b);
    assert.equal(d.periods.length,1);
    const [[r,s]]=d.periods;
    assert.ok(Math.abs(r-time(rise))<9*min && Math.abs(s-time(set))<9*min);
    assert.match(d.label,/Sunrise .*Sunset .* PT/);
    assert.equal(d.contains(r-1),false);
    assert.equal(d.contains(r),true);
    assert.equal(d.contains(s),false);
    assert.equal(d.contains(time('17:45')),offset==='-07:00');
    const svg=backdrop(d,a,b,0,500,0,80);
    assert.match(svg,/solar-day/);assert.match(svg,/solar-night/);
    assert.equal(svg.match(/solar-edge/g).length,2);
    assert.doesNotMatch(svg,/NaN|Infinity/);
  }
});
test('Pacific clock changes do not shift the day, missing locations have no pretend sunrise',()=>{
  for (const [start,end] of [['2026-03-07T22:00-08:00','2026-03-09T22:00-07:00'],['2026-10-31T22:00-07:00','2026-11-02T22:00-08:00']]) {
    const d=daylight(sea,at(start),at(end));
    assert.equal(d.periods.length,2);
    assert.ok(Math.abs((d.periods[1][0]-d.periods[0][0])/min-1440)<5);
  }
  for(const station of [null,{}, {lat:0,lon:0},{lat:91,lon:-122}]) assert.equal(daylight(station,1,5000),null);
  assert.equal(backdrop(null,1,5000,0,500,0,80),'');
});
