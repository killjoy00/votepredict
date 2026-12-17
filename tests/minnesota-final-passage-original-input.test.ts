import assert from 'node:assert/strict';
import test from 'node:test';
import proof from '../data/evidence/mn-hf100-final-passage-original-20261216.json';
import repassage from '../data/evidence/mn-hf100-conference-repassage-original-20261216.json';
import {previewRetainedMinnesotaInput} from '../src/forecasting/minnesota-input-corpus';

const scoped={legislatorId:'L',lrlId:'15485',identifier:'SF999',sessionId:'S',sessionSlug:'2027-2028'};
const exact={eventId:'official-event',billId:'historical-HF100',named:67,bound:67,distinctLrl:67,hash:proof.lrlBallotSha256,
  targetCount:1,targetLrl:'lrl:15485',choice:'nay',choiceKnownAt:'2025-05-01T00:00:00Z'};
const later=new Date(Date.parse(proof.verifiedBy)+60_000).toISOString();
const request={membershipId:'m-later',billId:'future-bill',cutoff:later};
function preview(hits:unknown[],cutoff=later){
  const query=async(q:string,args?:unknown[])=>({rows:q.includes('SELECT l.id::text AS "legislatorId"')?[scoped]:
    q.includes('AS "distinctLrl"')&&args?.[3]===proof.occurredOn?hits:[]});
  return previewRetainedMinnesotaInput({query} as never,{...request,cutoff});
}
test('exact original HF100 final passage reaches later input with historical bill and no inferred version',async()=>{
  const r=await preview([exact]);
  const [p]=r.modelInput.observations;
  assert.equal(r.modelInput.observations.length,1);
  assert.equal(p.family,'final_passage');
  assert.equal(p.choice,'nay');
  assert.equal(p.proposalKey,'historical-HF100');
  assert.deepEqual(p.source.pages,[290,291]);
  assert.match(p.scope??'',/Exact as-voted text is not established/);
  assert.deepEqual((await preview([exact],proof.verifiedBy)).modelInput.observations,[]);
});
test('partial, competing or altered exact rolls never leak a choice',async()=>{
  for(const hits of [[{...exact,bound:66}],[{...exact,hash:'different'}],[exact,exact],[{...exact,targetLrl:'lrl:99999'}]]){
    const r=await preview(hits);
    assert.deepEqual(r.modelInput.observations,[]);
    assert.ok(r.audit.some(a=>a.family==='final_passage'));
  }
  assert.deepEqual((await preview([])).modelInput.observations,[]);
});

test('same historical bill carries separately named passage and conference repassage',async()=>{
  const result={...exact,eventId:'conference-event',named:66,bound:66,distinctLrl:66,hash:repassage.lrlBallotSha256};
  const query=async(q:string,args?:unknown[])=>({rows:q.includes('SELECT l.id::text AS "legislatorId"')?[scoped]:
    q.includes('AS "distinctLrl"')?args?.[3]===repassage.occurredOn?[result]:[exact]:[]});
  const laterBoth=new Date(Date.parse(repassage.verifiedBy)+1000).toISOString();
  const r=await previewRetainedMinnesotaInput({query} as never,{...request,cutoff:laterBoth});
  const rows=r.modelInput.observations;
  assert.equal(rows.length,2);
  assert.equal(new Set(rows.map(p=>p.key)).size,2);
  assert.ok(rows.every(p=>p.proposalKey==='historical-HF100'&&p.choice==='nay'));
  const conference=rows.find(p=>p.question===repassage.question)!;
  assert.deepEqual(conference.source.pages,[712,713]);
  assert.match(conference.scope??'',/Distinct from report adoption and earlier passage/);
  const before=await previewRetainedMinnesotaInput({query} as never,{...request,cutoff:repassage.verifiedBy});
  assert.equal(before.modelInput.observations.length,1);
});
