import assert from 'node:assert/strict';
import test from 'node:test';
import type {PoolClient} from 'pg';
import ledger from '../data/evidence/senate-864-2026-verified-direct-positions-v1.json';
import {previewRetainedMinnesotaInput} from '../src/forecasting/minnesota-input-corpus';
import {readMinnesotaVerifiedSenateStatements} from '../src/forecasting/minnesota-verified-senate-statements-input';

const ids=['15485','15395','15493','15445','15401','15326','15286','15388','10778','15335','15455','15581','15386'];
type Claim=typeof ledger.claims[number];
function stored(c:Claim){
  return {id:c.id,proofId:c.id,excerpt:c.quote,stance:c.stance,
    proposalKey:c.linkToWholeBill?'original-'+c.relatedBillIdentifier:null,bill:c.linkToWholeBill?c.relatedBillIdentifier:null,
    url:c.sourceUrl,sha:c.verifiedWholePublisherHtmlSha256,sourceKind:c.sourceKind,
    contextOnly:true,nonActionable:true,zeroWeight:true,district:String(c.district),startsOn:'2023-01-02',endsOn:'2027-01-03',
    published:c.firstIndependentlyObservedPublicAtUtc,fetched:c.firstIndependentlyObservedPublicAtUtc,admitted:'2026-10-15T04:05:12.389Z'};
}
function db(c:Claim,overrides:Record<string,unknown>={},duplicate=false){
  return {query:async (sql:string,args:unknown[])=>{
    if(sql.includes('substring(l.external_key'))return {rows:[{legislatorId:'member',lrlId:ids[ledger.claims.indexOf(c)],identifier:'SF1',sessionId:'session',sessionSlug:'2027-2028'}]};
    if(sql.includes('AS "proofId"')){
      assert.equal(args[0],'member'); assert.equal(args[1],ids[ledger.claims.indexOf(c)]);
      assert.match(sql,/s\.slug='2025-2026'/); assert.match(sql,/b\.session_id=s\.id/);
      assert(!sql.includes('ei.bill_id=$2'));
      const row={...stored(c),...overrides};
      return {rows:duplicate?[row,row]:[row]};
    }
    if(sql.includes("ei.evidence_kind AS kind"))assert.match(sql,/NOT IN[^\n]+2026_original_caucus_personally_attributed_quote/);
    return {rows:[]};
  }} as unknown as Pick<PoolClient,'query'>;
}
const visible=(result:Awaited<ReturnType<typeof previewRetainedMinnesotaInput>>,c:Claim)=>
  result.modelInput.observations.filter(r=>r.key==='stored:'+c.id);

test('all 13 pinned statements reach the shared preview once after original proof and admission',async()=>{
  for(const claim of ledger.claims){
    const client=db(claim),input={membershipId:'current',billId:'target',cutoff:'2026-10-15T04:05:12.389Z'};
    assert.equal(visible(await previewRetainedMinnesotaInput(client,input),claim).length,0);
    const rows=visible(await previewRetainedMinnesotaInput(client,{...input,cutoff:'2026-10-15T04:05:12.390Z'}),claim);
    assert.equal(rows.length,1,claim.id);
    assert.equal(rows[0].excerpt,claim.quote);
    assert.equal(rows[0].proposalKey,claim.linkToWholeBill?'original-'+claim.relatedBillIdentifier:null);
    assert.equal(rows[0].choice,null);
    assert(rows[0].scope?.includes(claim.scopeQualification));
  }
});
test('prior-bill statement never becomes a vote; source-only sections and amendments never gain a parent-bill claim',async()=>{
  const contexts=ledger.claims.filter(c=>['failed_amendment','section_only','self_reported_vote'].includes(c.billAssociationType));
  for(const claim of contexts){
    const opts={lrlId:ids[ledger.claims.indexOf(claim)],legislatorId:'member'};
    const [row]=await readMinnesotaVerifiedSenateStatements(db(claim),opts);
    assert.equal(row.choice,null);
    assert.match(row.scope??'',/not a position|not an independently verified/);
    if(!claim.linkToWholeBill)assert.equal(row.proposalKey,null);
  }
});
test('holds stale proof, duplicate rows, wrong original bill, later cutoff data and identity drift',async()=>{
  const claim=ledger.claims[6];
  const target={lrlId:ids[6],legislatorId:'member'};
  for(const [changes,status] of [
    [{sha:'a'.repeat(64)},'source_conflict'],
    [{excerpt:'Unverified wording'},'source_conflict'],
    [{bill:null},'identity_or_question_unproved'],
    [{district:'21'},'identity_or_question_unproved'],
    [{startsOn:'2027-01-04'},'identity_or_question_unproved'],
    [{zeroWeight:false},'identity_or_question_unproved'],
    [{published:'2026-04-23T00:00:00Z'},'public_timing_unproved'],
  ] as const){
    const [row]=await readMinnesotaVerifiedSenateStatements(db(claim,changes),target);
    assert.equal(row.hold,status);
    assert.equal(row.choice,null);
    assert.equal(row.proposalKey,null);
  }
  const [dupe]=await readMinnesotaVerifiedSenateStatements(db(claim,{},true),target);
  assert.equal(dupe.hold,'identity_or_question_unproved');
  const [later]=await readMinnesotaVerifiedSenateStatements(db(claim,{fetched:'2026-11-12T01:00:00Z'}),target);
  assert.equal(later.usableAfter,'2026-11-12T01:00:00.000Z');
});
