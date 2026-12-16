import assert from 'node:assert/strict';
import test from 'node:test';
import {previewProjectedMinnesotaCfbReportInput as prep} from '../src/forecasting/minnesota-cfb-report-original-input';
import {previewRetainedMinnesotaInput} from '../src/forecasting/minnesota-input-corpus';

const cutoff='2026-12-17T00:00:00Z';
const args={lrlId:'15649',subjectKey:'new-bill',cutoff};
test('three original CFB reports enter as separate principal and version-specific non-directional records',async()=>{
  for(const [id,reg,receipt,cash] of [['15649','19196',1513860,1973158],['15653','19229',105200,1639308],['15620','19233',665643,2104669]] as const){
    const {observations}=JSON.parse((await prep({...args,lrlId:id})).modelJson);
    assert.equal(observations.length,1);
    const [r]=observations;
    assert.equal(r.lrlId,id);
    assert.equal(r.financeReport.filerRegistrationNumber,reg);
    assert.equal(r.financeReport.reportVersion,'original_as_filed');
    assert.equal(r.financeReport.receiptsCents,receipt);
    assert.equal(r.financeReport.endingCashCents,cash);
    assert.equal(r.choice,null);
    assert.equal(r.proposalKey,null);
    assert.deepEqual(r.source.pages,[1,2]);
  }
});
test('a fresh original CFB report does not leak before verification and reaches the retained loader',async()=>{
  const before=await prep({...args,cutoff:'2026-02-04T00:00:00Z'});
  assert.deepEqual(before.modelInput.observations,[]);
  assert.doesNotMatch(before.modelJson,/19196|Doron|endingCash/);
  const t={legislatorId:'L',lrlId:args.lrlId,identifier:'SF999',sessionId:'S',sessionSlug:'2027-2028'};
  const db={query:async(q:string)=>({rows:q.includes('SELECT l.id::text AS "legislatorId"')?[t]:[]})};
  const retained=await previewRetainedMinnesotaInput(db as never,{membershipId:'m',billId:'b',cutoff});
  assert.deepEqual(retained.modelInput.observations,(await prep(args)).modelInput.observations);
});
