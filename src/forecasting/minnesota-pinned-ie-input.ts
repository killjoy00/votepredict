import {createHash} from 'node:crypto';
import type {PoolClient} from 'pg';
import roster from '../../docs/evaluation/source-proof/2027-opening-roster-20261126.json';
import {parseCfbIndependentExpenditureCsv,type CfbIndependentExpenditureRow} from '../evidence/cfb-independent-expenditure-history';
import type {MinnesotaInputObservation} from './minnesota-input-preview';

const official='https://cfb.mn.gov/reports-and-data/self-help/data-downloads/campaign-finance/?download=-617535497';
export const mnIndependentArchive={
  url:`https://web.archive.org/web/20230612043206id_/${official}`,
  bytes:7555831,sha256:'03aaa6009fa5f7643da22d8100cb00e1453d618b64dfc416d19926d4653b1691',
  cdx:'BAFB2WZTN23HXTTH5F4ACQJXJQDNCLQH',capturedAt:'2023-06-12T04:32:06.000Z',
  publicBy:'2023-06-12',
  // First capture is not first publication, nor our later identity verification.
  usableAfter:'2026-12-18T21:45:00.000Z',
} as const;
// Aggregate commitment only: no underlying evidence row keys or identities are published.
const bindingSha='28fe12f5daf265995fa968b34ecac8f6abeddba09e68b18adf2958080b6883c8';
const rosters=new Set(roster.detailDigests.map(x=>x.lrlId));
const fields=['year','transactionDate','spender','spenderRegistrationNumber','affectedCommitteeName',
  'affectedCommitteeRegistrationNumber','candidateName','chamber','direction','amount','unpaidAmount','totalAmount'] as const;
type Claim={lrlId:string;term:string;starts:string;ends:string;publishedDay:string;metadata:Record<string,unknown>};
const digest=(s:string)=>createHash('sha256').update(s).digest('hex');
const urlWithoutProtocol=(url:string)=>url.replace(/^https?:\/\//,'');
const acceptableLocators=[official,mnIndependentArchive.url,mnIndependentArchive.url.replace('id_/','/')]
  .map(urlWithoutProtocol);

const sql=`
SELECT substring(l.external_key from '^lrl:([1-9][0-9]*)$') AS "lrlId",
 m.district AS term,m.starts_on::text AS starts,m.ends_on::text AS ends,
 to_char(e.published_at AT TIME ZONE 'UTC','YYYY-MM-DD') AS "publishedDay", e.metadata
FROM evidence_items e
JOIN source_documents sd ON sd.id=e.source_document_id
JOIN jurisdictions j ON j.id=sd.jurisdiction_id AND j.slug='us-mn'
JOIN memberships m ON m.id=e.membership_id
JOIN legislative_sessions s ON s.id=m.session_id AND s.jurisdiction_id=j.id AND s.slug='2021-2022'
JOIN chambers c ON c.id=m.chamber_id AND c.jurisdiction_id=j.id AND c.slug='senate'
JOIN legislators l ON l.id=m.legislator_id AND l.jurisdiction_id=j.id
WHERE l.external_key=ANY($1::text[]) AND e.bill_id IS NULL
 AND sd.source_kind='campaign_finance_independent_expenditure_bulk'
 AND e.metadata->>'subtype'='independent_expenditure_record'
 AND e.metadata->>'archiveDigest'=$2
 AND e.metadata->>'availabilityProof'='independent_archive_capture_exact_row'
LIMIT 1241`;

export function authenticateMinnesotaIndependentArchive(bytes:Uint8Array){
  if(bytes.byteLength!==mnIndependentArchive.bytes||
    createHash('sha256').update(bytes).digest('hex')!==mnIndependentArchive.sha256){
    throw new Error('Minnesota CFB original does not match the independently authenticated archive');
  }
  const parsed=parseCfbIndependentExpenditureCsv(Buffer.from(bytes).toString('utf8').replace(/^\uFEFF/,''),{fromYear:2021,toYear:2022});
  const rows=new Map(parsed.map(r=>[r.rowKey,r]));
  if(parsed.length!==7907||parsed.filter(r=>r.year===2021).length!==101||rows.size!==7306)
    throw new Error('Minnesota CFB original parser census changed');
  return rows;
}

export function matchMinnesotaIndependentClaims(claims:readonly Claim[], rows:ReadonlyMap<string,CfbIndependentExpenditureRow>){
  if(claims.length!==1240)throw new Error('Pinned Minnesota CFB stored observation census changed');
  const unique=new Map<string,{lrlId:string;term:string;row:CfbIndependentExpenditureRow;copies:number}>();
  for(const c of claims){
    const m=c.metadata;
    const row=typeof m.rowKey==='string'?rows.get(m.rowKey):undefined;
    if(!row||row.chamber!=='senate'||!row.transactionDate||!row.spenderRegistrationNumber||
       !rosters.has(c.lrlId)||!c.term||!c.starts||!c.ends||
       row.transactionDate<c.starts||row.transactionDate>c.ends||row.transactionDate>=mnIndependentArchive.publicBy||
       c.publishedDay!==mnIndependentArchive.publicBy||m.asOfEligible!==true||m.contextOnly!==true||
       m.mechanicallyActionable!==false||m.historicalFinanceIndependentVerification==='authenticated_source_bytes_exact_row'||
       typeof m.archiveCapturedAt!=='string'||Date.parse(m.archiveCapturedAt)!==Date.parse(mnIndependentArchive.capturedAt)||
       typeof m.availabilitySourceUrl!=='string'||!acceptableLocators.includes(urlWithoutProtocol(m.availabilitySourceUrl))||
       fields.some(f=>m[f]!==row[f])){
      throw new Error('Pinned Minnesota CFB original, timing, or member linkage failed exact parity');
    }
    const before=unique.get(row.rowKey);
    if(before&&(before.lrlId!==c.lrlId||before.term!==c.term))
      throw new Error('Pinned Minnesota CFB stored copies disagree on historical identity');
    unique.set(row.rowKey,{lrlId:c.lrlId,term:c.term,row,copies:(before?.copies??0)+1});
  }
  if(unique.size!==248||new Set([...unique.values()].map(x=>x.lrlId)).size!==8||
    [...unique.values()].some(x=>x.copies!==5))
    throw new Error('Pinned Minnesota CFB stored transaction census changed');
  return unique;
}

export function minnesotaIndependentObservations(
  claims:ReturnType<typeof matchMinnesotaIndependentClaims>,lrlId:string,
):MinnesotaInputObservation[]{
  return [...claims.values()].filter(c=>c.lrlId===lrlId).map(({row})=>{
    const ref=digest('mn-ie-20230612|'+lrlId+'|'+row.rowKey);
    const cents=Math.round(row.amount*100);
    if(!Number.isSafeInteger(cents)||!row.transactionDate||Math.abs(cents-row.amount*100)>0.00001)
      throw new Error('Pinned Minnesota CFB amount or transaction date invalid');
    return {key:'mn-ie-context:'+ref,family:'finance',lrlId,proposalKey:null,
      source:{url:mnIndependentArchive.url,sha256:mnIndependentArchive.sha256,recordRef:ref},
      question:'Verified third-party independent expenditure',excerpt:null,choice:null,
      scope:'Context only. Third-party spending for or against a candidate; not a donation to them, a policy position, or a vote.',
      independentExpenditure:{transactionDate:row.transactionDate,amountCents:cents,direction:row.direction,
        capturedAt:mnIndependentArchive.capturedAt,publicBy:mnIndependentArchive.publicBy},usableAfter:mnIndependentArchive.usableAfter};
  });
}

/** Opt-in only, from a protected read-only preview. No archive or query for unrelated identities/cutoffs. */
export async function readMinnesotaPinnedIndependentInput(client:Pick<PoolClient,'query'>,
  lrlId:string|null,cutoff:string,loadBytes:()=>Promise<Uint8Array>):Promise<MinnesotaInputObservation[]>{
  if(!lrlId||!rosters.has(lrlId)||Date.parse(cutoff)<=Date.parse(mnIndependentArchive.usableAfter))return [];
  const transaction=(await client.query<{mode:string}>("SELECT current_setting('transaction_read_only') AS mode")).rows[0];
  if(transaction?.mode!=='on')throw new Error('Pinned CFB archive requires a read-only transaction');
  const claims=(await client.query<Claim>(sql,[[...rosters].map(x=>'lrl:'+x),mnIndependentArchive.cdx])).rows;
  if(!claims.some(c=>c.lrlId===lrlId))return [];
  const unique=matchMinnesotaIndependentClaims(claims,authenticateMinnesotaIndependentArchive(await loadBytes()));
  if(digest([...unique].map(([key,c])=>key+'|'+c.lrlId+'|'+c.term).sort().join('\n'))!==bindingSha)
    throw new Error('Pinned Minnesota CFB aggregate historical identity binding changed');
  return minnesotaIndependentObservations(unique,lrlId);
}
