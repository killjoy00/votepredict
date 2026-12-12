import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import { canonicalJson } from '@/evidence/canonical-json';
import type { QuickEvidenceMemberShadow } from './quick-evidence-shadow';

export const QUICK_EVIDENCE_PROVENANCE_SCHEMA='quick-evidence-source-receipt-v1' as const;
export const QUICK_EVIDENCE_PROVENANCE_MEDIA_TYPE='application/vnd.votepredict.quick-evidence-source-receipt+json';
export type FeatureSource={
  kind:'evidence'|'vote'|'authorship';rowId:string;sourceDocumentId:string|null;
  sourceUrl:string|null;sourceSha256:string|null;sourceKind:string;
  fetchedAt:string|null;publishedAt:string|null;admittedAt:string|null;
  eventAdmittedAt?:string;eventOn?:string;voteEventId?:string;originalMembershipId?:string;choice?:string;relation?:string;voteKind?:string;
};
export type FeatureSources=Record<string,FeatureSource[]>;
type ReceiptMember={membershipId:string;shadow:QuickEvidenceMemberShadow;byFeature:FeatureSources;directionalInputs:unknown[]};
type ReceiptInput={revisionId:string;forecastId:string;billId:string;chamberId:string;cutoff:string;modelVersion:string;authorshipSnapshot:unknown;members:ReceiptMember[]};
type ReceiptPayload=Omit<ReceiptInput,'members'>&{schemaVersion:typeof QUICK_EVIDENCE_PROVENANCE_SCHEMA;members:ReceiptMember[];outcomeUseAtCapture:'none';servesTraffic:false};
const hash=(body:string|Buffer)=>createHash('sha256').update(body).digest('hex');
const date=(value:string|null|undefined)=>value?Date.parse(value):NaN;
function requireSource(s:FeatureSource,cutoff:string) {
  if(!s.rowId||!s.sourceKind||!s.sourceUrl||!s.sourceSha256||! /^[a-f0-9]{64}$/.test(s.sourceSha256))throw Error('Missing source identity or digest');
  if(s.kind!=='authorship'&&!s.sourceDocumentId)throw Error('Missing source document identity');
  const limit=date(cutoff);
  for(const [label,value,required] of [['fetch',s.fetchedAt,true],['publication',s.publishedAt,false],['admission',s.admittedAt,s.kind!=='authorship'],['event admission',s.eventAdmittedAt,s.kind==='vote']] as const){
    if(!value&&!required)continue;
    const time=date(value);
    if(!Number.isFinite(time)||time>limit)throw Error('Invalid or late '+label+' cutoff');
  }
  if(s.kind==='vote'&&(!s.voteEventId||!s.originalMembershipId||!s.eventOn||s.eventOn>=cutoff.slice(0,10)||!['yea','nay'].includes(s.choice??'')))throw Error('Invalid prior roll-call lineage or cutoff');
}
function checkedMember(member:ReceiptMember,cutoff:string):ReceiptMember{
  if(!member.membershipId||member.shadow.capturedAt!==cutoff||member.shadow.servesTraffic!==false||member.shadow.outcomeUseAtCapture!=='none')throw Error('Shadow provenance lineage mismatch');
  const byFeature:FeatureSources={};
  for(const [key,value] of Object.entries(member.shadow.features)){
    const sources=member.byFeature[key]??[];
    const seen=new Set<string>();
    for(const source of sources){requireSource(source,cutoff);const id=source.kind+':'+source.rowId;if(seen.has(id))throw Error('Duplicate feature source '+key);seen.add(id);}
    if(typeof value==='number'&&!['sourceKinds','newestEvidenceAgeDays','districtElectionTopTwoMarginPct'].includes(key)&&value!==sources.length)throw Error('Feature source count mismatch: '+key);
    if(value===true&&!sources.length)throw Error('Missing positive feature lineage: '+key);
    if(key==='sourceKinds'&&value!==new Set(sources.map(s=>s.sourceKind)).size)throw Error('Source-kind count mismatch');
    if(key==='newestFetchedAt'){
      const newest=sources.reduce((n,s)=>Math.max(n,date(s.fetchedAt)),-Infinity);
      if((value===null&&sources.length)||(value!==null&&date(String(value))!==newest))throw Error('Newest source clock mismatch');
    }
    if(key==='newestEvidenceAgeDays'){
      const newest=sources.reduce((n,s)=>Math.max(n,date(s.fetchedAt)),-Infinity);
      if(sources.length?value!==Math.max(0,(date(cutoff)-newest)/86400000):value!==null)throw Error('Source age mismatch');
    }
    if(value!==null&&['districtElectionTopTwoMarginPct','districtElectionUncontested'].includes(key)&&sources.length!==1)throw Error('Missing selected district context');
    byFeature[key]=[...sources].sort((a,b)=>a.rowId.localeCompare(b.rowId));
  }
  const {provenanceSha256:_,...shadow}=member.shadow;
  return {...member,shadow,byFeature};
}
export function createQuickEvidenceReceipt(input:ReceiptInput){
  if(!input.revisionId||!input.forecastId||!input.billId||!input.chamberId||!Number.isFinite(date(input.cutoff))||input.modelVersion!=='member-eb-v1.2-decay180'||!input.members.length)throw Error('Invalid Quick evidence receipt lineage');
  const ids=new Set(input.members.map(m=>m.membershipId));if(ids.size!==input.members.length)throw Error('Duplicate receipt membership');
  const payload:ReceiptPayload={...input,schemaVersion:QUICK_EVIDENCE_PROVENANCE_SCHEMA,outcomeUseAtCapture:'none',servesTraffic:false,members:input.members.map(m=>checkedMember(m,input.cutoff)).sort((a,b)=>a.membershipId.localeCompare(b.membershipId))};
  const body=canonicalJson(payload);return {sha256:hash(body),body,payload};
}
export type QuickEvidenceReceipt=ReturnType<typeof createQuickEvidenceReceipt>;
export async function retainQuickEvidenceReceipt(db:Pick<PoolClient,'query'>,receipt:QuickEvidenceReceipt){
  if(hash(receipt.body)!==receipt.sha256)throw Error('Provenance receipt digest mismatch');
  await db.query(`INSERT INTO evidence_content_blobs(sha256,body,media_type) VALUES($1,$2,$3) ON CONFLICT(sha256) DO NOTHING`,[receipt.sha256,Buffer.from(receipt.body),QUICK_EVIDENCE_PROVENANCE_MEDIA_TYPE]);
  const stored=(await db.query<{body:Buffer;media_type:string}>(`SELECT body,media_type FROM evidence_content_blobs WHERE sha256=$1`,[receipt.sha256])).rows[0];
  if(!stored||stored.media_type!==QUICK_EVIDENCE_PROVENANCE_MEDIA_TYPE||hash(stored.body)!==receipt.sha256||stored.body.toString('utf8')!==receipt.body)throw Error('Immutable provenance receipt readback mismatch');
}
export async function verifyQuickEvidenceReceipt(db:Pick<PoolClient,'query'>,revisionId:string,expectedMembershipIds:readonly string[]){
  const rows=(await db.query<{membership_id:string;context:QuickEvidenceMemberShadow[];forecast_id:string;bill_id:string;chamber_id:string;generated_at:Date;model_version:string}>(`
    SELECT fmp.membership_id::text,fmp.context,r.forecast_id::text,f.bill_id::text,
           f.target_chamber_id::text AS chamber_id,r.generated_at,r.model_version
      FROM forecast_member_predictions fmp
      JOIN forecast_revisions r ON r.id=fmp.revision_id
      JOIN forecasts f ON f.id=r.forecast_id
     WHERE fmp.revision_id=$1 ORDER BY fmp.membership_id LIMIT 202`,[revisionId])).rows;
  if(!rows.length||rows.length>201||rows.length!==expectedMembershipIds.length||new Set(expectedMembershipIds).size!==rows.length)throw Error('Provenance denominator mismatch');
  const ids=new Set(expectedMembershipIds);
  const members=rows.map(row=>{
    if(!ids.delete(row.membership_id))throw Error('Unexpected provenance membership');
    const matches=row.context.filter(item=>item.kind==='quick_evidence_shadow'&&item.experiment==='quick-evidence-prospective-v1');
    if(matches.length!==1||!matches[0].provenanceSha256)throw Error('Missing sealed provenance pointer');
    return {membershipId:row.membership_id,shadow:matches[0]};
  });
  const sha=members[0].shadow.provenanceSha256!;
  if(members.some(m=>m.shadow.provenanceSha256!==sha))throw Error('Conflicting provenance pointers');
  const stored=(await db.query<{body:Buffer;media_type:string;accepted_at:Date}>(`SELECT body,media_type,accepted_at FROM evidence_content_blobs WHERE sha256=$1 AND octet_length(body) BETWEEN 1 AND 16777216`,[sha])).rows[0];
  if(!stored||stored.media_type!==QUICK_EVIDENCE_PROVENANCE_MEDIA_TYPE||hash(stored.body)!==sha)throw Error('Missing or corrupt provenance receipt');
  const payload=JSON.parse(stored.body.toString('utf8')) as ReceiptPayload;
  const revision=rows[0];
  if(payload.schemaVersion!==QUICK_EVIDENCE_PROVENANCE_SCHEMA||payload.revisionId!==revisionId||payload.members.length!==members.length
    ||payload.forecastId!==revision.forecast_id||payload.billId!==revision.bill_id||payload.chamberId!==revision.chamber_id
    ||payload.modelVersion!==revision.model_version||date(payload.cutoff)!==revision.generated_at?.getTime())throw Error('Receipt revision scope mismatch');
  const verified=createQuickEvidenceReceipt(payload);
  if(verified.sha256!==sha)throw Error('Receipt canonical replay mismatch');
  const byId=new Map(payload.members.map(m=>[m.membershipId,m]));
  for(const m of members){const {provenanceSha256:_,...shadow}=m.shadow;if(canonicalJson(byId.get(m.membershipId)?.shadow)!==canonicalJson(shadow))throw Error('Receipt shadow mismatch');}
  return {sha256:sha,acceptedAt:stored.accepted_at,payload};
}
