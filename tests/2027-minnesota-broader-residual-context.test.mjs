import test from 'node:test';
import assert from 'node:assert/strict';
import {exactScope,layoutEvidence,assess} from '../scripts/probe-2027-minnesota-broader-residual-context.mjs';
test('exact 82 nonbaseline keys; existing context inspections excluded, in-cap source and shard bounds',()=>{
 const s=exactScope(),ts=s.flatMap(x=>x.targets);assert.equal(ts.length,82);assert.equal(new Set(ts.map(x=>x.key)).size,82);assert.equal(ts.filter(x=>x.priorDisposition==='PRIOR_REPLAY_UNRESOLVED').length,63);assert.equal(ts.filter(x=>x.priorDisposition==='HOLD_REPLAY_NONMATCH').length,19);assert.ok(s.length<=16);assert.ok(s.every(x=>x.maxRequests<=16&&x.maxBytes<=10000000&&x.pins.every(p=>p.bytes<=2097152&&p.bytes>0)));assert.ok(!ts.some(x=>x.key==='15393:239:HF1777:2014-03-06:6891:3'));
});
test('layout diagnostic preserves exact text and no inference; no full roster stays held',()=>{
 const p={segments:[{id:0,pages:[10],blocks:['The question was taken on the motion and the roll was called.','There were 60 yeas and 70 nays as follows:','Those who voted in the affirmative were:','Broken list','Those who voted in the negative were:','Another broken list'].map(s=>({page:10,s}))}],issues:[],duplicatedPages:[]},t={key:'15496:257:HF1:2021-01-01:10:1',detailPage:'10',yeas:60,nays:70,lrlId:'15496',choice:'nay',known:[]};
 const l=layoutEvidence(p,t);assert.equal(l.total,1);assert.equal(l.windows[0].blocks[3].text,'Broken list');const r=assess(t,{canonicalRosterSha256:'x'},p,[]);assert.equal(r.status,'HOLD_NO_FULL_ROSTER');assert.equal(r.selected,null);
});
