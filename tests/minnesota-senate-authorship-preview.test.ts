import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {qualifySenateAuthorshipPilot} from '../src/forecasting/minnesota-senate-authorship-preview';
import {prepareMinnesotaForecastInput} from '../src/forecasting/minnesota-input-preview';

const body=`<?xml version="1.0"?><BILL><FILE_TYPE>SF</FILE_TYPE><FILE_NUMBER>2219</FILE_NUMBER>
 <AUTHORS><SENATE><AUTHOR><MEMBER_NAME>Klein</MEMBER_NAME></AUTHOR></SENATE></AUTHORS></BILL>`;
const hash=(xml:string)=>createHash('sha256').update(xml).digest('hex');
const row={id:'a',billId:'historical',identifier:'SF2219',session:'2023-2024',printedName:'Klein',
 authorKey:'klein',role:'chief',authorOrder:1,membershipId:'historical-member',externalKey:'lrl:15486',sourceId:'s',
 url:'https://api.revisor.mn.gov/bills/v1/93/2023/0/SF/2219/',body,sha:hash(body),
 captured:'2026-10-17T01:32:57.977Z',identityKnown:'2026-12-17T23:00:00.000Z',introducedOn:'2023-03-01',
 sessionEnd:'2025-01-13',termStart:'2023-01-02',termEnd:'2027-01-03',
 roster:[{membershipId:'historical-member',name:'Matt D. Klein'},{membershipId:'other',name:'Lindsey Port'}]};
test('an exact Revisor named role reaches a later preview under its historical bill key',async()=>{
  const x=qualifySenateAuthorshipPilot(row,'15486');
  assert.ok(x);
  assert.equal(x.proposalKey,'historical');
  assert.equal(x.choice,null);
  assert.equal(x.usableAfter,row.identityKnown);
  const request={billId:'future',membershipId:'new',cutoff:row.identityKnown};
  const before=await prepareMinnesotaForecastInput(request,async()=>[x]);
  const after=await prepareMinnesotaForecastInput({...request,cutoff:'2026-12-17T23:00:00.001Z'},async()=>[x]);
  assert.equal(before.modelInput.observations.length,0);
  assert.equal(after.modelInput.observations[0].proposalKey,'historical');
});
test('does not promote surname collisions, term uncertainty or wrong bill, source, order or role',()=>{
  const wrong=body.replace('2219','2220');
  for(const change of [{roster:[...row.roster,{membershipId:'K',name:'Other Klein'}]},{termStart:'2023-03-02'},
    {termEnd:'2024-12-31'},{authorOrder:2},{role:'coauthor'},{url:row.url.replace('/93/','/94/')},
    {body:wrong,sha:hash(wrong)},{sha:'0'.repeat(64)},{identityKnown:'unknown'}]){
    assert.equal(qualifySenateAuthorshipPilot({...row,...change},'15486'),null);
  }
});

test('Revisor URL uses the verified introduction calendar year in the exact session',()=>{
 const even={...row,url:row.url.replace('/2023/','/2024/'),introducedOn:'2024-04-08'};
 assert.ok(qualifySenateAuthorshipPilot(even,'15486'));
 assert.equal(qualifySenateAuthorshipPilot({...even,url:row.url},'15486'),null);
 assert.equal(qualifySenateAuthorshipPilot({...even,introducedOn:'2025-01-01'},'15486'),null);
});
