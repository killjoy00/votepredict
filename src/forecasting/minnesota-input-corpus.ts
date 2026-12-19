import {enrichMinnesotaHf3545BreederFundInput} from './minnesota-hf3545-breeder-fund-input';
import {enrichMinnesotaHf1938A35FloorInput} from './minnesota-hf1938-a35-floor-input';
import {enrichMinnesotaSf1524LegacyAmendments} from './minnesota-sf1524-legacy-amendments-input';
import {enrichMinnesotaNamedGamblingCommitteeInput} from './minnesota-hf2000-hf5274-committee-input';
import {enrichMinnesotaHf2540PassageInput} from './minnesota-hf2540-passage-input';
import {enrichMinnesotaSf4760A12Input} from './minnesota-sf4760-a12-input';
import {enrichMinnesotaSf757CommitteeRoll} from './minnesota-sf757-committee-roll-input';
import {readMinnesotaPinnedIndependentInput} from './minnesota-pinned-ie-input';
import {readMinnesotaVerifiedSenateStatements} from './minnesota-verified-senate-statements-input';
import {readMinnesotaSenateSourceOnlyCommitteeInput} from './minnesota-senate-source-only-committee-input';
import {bindMinnesotaSenateCommitteeParentInput} from './minnesota-senate-committee-parent-input';
import {readMinnesotaSenateAuthorshipReceipts} from './minnesota-senate-authorship-receipts';
import type { PoolClient } from 'pg';
import { readCertifiedMinnesotaRetainedEvidence } from './minnesota-certified-retained-input';
import { enrichMinnesotaSenatePassageBatchInput } from './minnesota-senate-passage-batch-input';
import { enrichMinnesotaSf2219JournalVotes } from './minnesota-sf2219-journal-input';
import { readMinnesotaFinalPassageOriginalInput } from './minnesota-final-passage-original-input';
import { readMinnesotaHearingStatementOriginalInput } from './minnesota-hearing-statement-original-input';
import { enrichMinnesotaHousePassageOriginals } from './minnesota-house-passage-original-input';
import { readMinnesotaHistoricalStatementInput } from './minnesota-historical-statement-input';
import { readMinnesotaHf778ReferralInput } from './minnesota-hf778-referral-input';
import { readMinnesotaHouseOriginalInput } from './minnesota-house-original-input';
import { readMinnesotaSenateOriginalInput } from './minnesota-senate-original-input';
import { readMinnesotaAuthorshipOriginalInput } from './minnesota-authorship-original-input';
import { readMinnesotaCfbReportOriginalInput } from './minnesota-cfb-report-original-input';
import { readMinnesotaCandidateOriginalInput } from './minnesota-candidate-original-input';
import { readMinnesotaMunicipalOriginalInput } from './minnesota-municipal-original-input';
import { prepareMinnesotaForecastInput, type MinnesotaInputFamily, type MinnesotaInputObservation, type MinnesotaInputRequest } from './minnesota-input-preview';

const TARGET = `
SELECT l.id::text AS "legislatorId", substring(l.external_key from '^lrl:([1-9][0-9]*)$') AS "lrlId",
       b.identifier, m.session_id::text AS "sessionId", s.slug AS "sessionSlug"
FROM memberships m JOIN legislators l ON l.id=m.legislator_id
JOIN legislative_sessions s ON s.id=m.session_id AND s.jurisdiction_id=l.jurisdiction_id
JOIN jurisdictions j ON j.id=s.jurisdiction_id AND j.slug='us-mn'
JOIN chambers c ON c.id=m.chamber_id AND c.jurisdiction_id=j.id
JOIN bills b ON b.id=$2::uuid AND b.session_id=s.id
WHERE m.id=$1::uuid`;

const STORED = `
SELECT ei.id::text, ei.evidence_kind AS kind, ei.metadata->>'subtype' AS subtype,
       ei.bill_id::text AS "proposalKey", ei.claim AS question, ei.excerpt, NULL::text AS choice,
       sd.source_url AS url, sd.content_sha256 AS sha, sd.fetched_at::text AS fetched,
       ei.created_at::text AS admitted, ei.published_at::text AS published, NULL::text AS event_day
FROM evidence_items ei JOIN source_documents sd ON sd.id=ei.source_document_id
JOIN jurisdictions j ON j.id=sd.jurisdiction_id AND j.slug='us-mn'
WHERE (ei.bill_id=$2::uuid OR ei.bill_id IS NULL)
 AND (ei.metadata->>'experimentalWebsiteTextForHistoricalEvaluation') IS DISTINCT FROM 'true'
 AND COALESCE(ei.metadata->>'subtype','') NOT IN ('candidate_contribution_record','candidate_expenditure_record','independent_expenditure_record','2026_original_caucus_personally_attributed_quote')
 AND (EXISTS (SELECT 1 FROM memberships old WHERE old.id=ei.membership_id AND old.legislator_id=$1::uuid)
  OR (ei.membership_id IS NULL AND ei.bill_id=$2::uuid))
ORDER BY ei.id LIMIT $3`;

const VOTES = `
SELECT mv.id::text, CASE WHEN ve.is_passage AND ve.vote_kind='passage' THEN 'final_passage' ELSE 'other_legislative_vote' END AS kind,
       NULL::text AS subtype, ve.bill_id::text AS "proposalKey", ve.motion_text AS question,
       NULL::text AS excerpt, mv.choice, sd.source_url AS url, sd.content_sha256 AS sha,
       sd.fetched_at::text AS fetched, GREATEST(mv.created_at,ve.created_at)::text AS admitted,
       NULL::text AS published, ve.occurred_on::text AS event_day
FROM member_votes mv JOIN memberships old ON old.id=mv.membership_id AND old.legislator_id=$1::uuid
JOIN vote_events ve ON ve.id=mv.vote_event_id AND ve.session_id=old.session_id AND ve.chamber_id=old.chamber_id
JOIN legislative_sessions s ON s.id=ve.session_id
JOIN jurisdictions j ON j.id=s.jurisdiction_id AND j.slug='us-mn'
JOIN source_documents sd ON sd.id=ve.source_document_id AND sd.jurisdiction_id=j.id
LEFT JOIN bills b ON b.id=ve.bill_id AND b.session_id=s.id
WHERE ve.bill_id IS NULL OR b.id IS NOT NULL
ORDER BY mv.id LIMIT $2`;

const VERSIONS = `
SELECT v.id::text, 'bill_version'::text AS kind, NULL::text AS subtype, v.bill_id::text AS "proposalKey",
       v.version_key AS question, NULL::text AS excerpt, NULL::text AS choice,
       COALESCE(v.text_url,v.source_url,'') AS url, v.text_hash AS sha, v.created_at::text AS fetched,
       v.created_at::text AS admitted, v.published_at::text AS published, NULL::text AS event_day
FROM bill_versions v JOIN bills b ON b.id=v.bill_id
JOIN legislative_sessions s ON s.id=b.session_id
JOIN jurisdictions j ON j.id=s.jurisdiction_id AND j.slug='us-mn'
WHERE v.bill_id=$1::uuid ORDER BY v.id LIMIT $2`;

const AUTHORSHIP = `
SELECT a.id::text, 'bill_authorship'::text AS kind, NULL::text AS subtype, a.bill_id::text AS "proposalKey",
       a.role AS question, NULL::text AS excerpt, NULL::text AS choice,
       a.source_url AS url, snap.sha256::text AS sha, snap.fetched_at::text AS fetched,
       snap.fetched_at::text AS admitted, NULL::text AS published, a.added_on::text AS event_day
FROM senate_bill_authors a JOIN memberships m ON m.id=a.membership_id AND m.legislator_id=$1::uuid
JOIN bills b ON b.id=a.bill_id AND b.session_id=a.session_id AND a.session_id=m.session_id
JOIN legislative_sessions s ON s.id=b.session_id
JOIN jurisdictions j ON j.id=s.jurisdiction_id AND j.slug='us-mn'
LEFT JOIN senate_bill_author_snapshots snap ON snap.id=a.snapshot_id AND snap.bill_id=b.id
WHERE a.bill_id=$2::uuid ORDER BY a.id LIMIT $3`;

type SourceRow={id:string;kind:string;subtype:string|null;proposalKey:string|null;question:string|null;
 excerpt:string|null;choice:string|null;url:string;sha:string|null;fetched:string;admitted:string;published:string|null;event_day:string|null};
type Target={legislatorId:string;lrlId:string|null;identifier:string;sessionId:string;sessionSlug:string};
const finance = /(?:contribution|expenditure|finance|lobby|filing)/i;
const choice=(c:string|null):'yea'|'nay'|null=>c==='yea'||c==='nay'?c:null;
function usable(row:SourceRow) {
  const values=[row.fetched,row.admitted,row.published,row.event_day && row.event_day+'T23:59:59.999Z'].filter((x):x is string=>x!==null);
  const times=values.map(x=>Date.parse(x));
  return times.every(Number.isFinite)?new Date(Math.max(...times)).toISOString():null;
}
function normalize(row:SourceRow,lrlId:string|null,fromVote:boolean):MinnesotaInputObservation {
  const family:MinnesotaInputFamily=fromVote?(row.kind==='final_passage'?'final_passage':'other_legislative_vote'):
    finance.test(row.subtype??'')?'finance':/^(direct|related)_statement$/.test(row.kind)?'attributed_statement':'bill_or_member_context';
  return {key:(fromVote?'vote:':'stored:')+row.id,family,lrlId,proposalKey:row.proposalKey,
    source:{url:row.url,sha256:row.sha,recordRef:row.id},
    question:row.question,excerpt:row.excerpt,choice:fromVote?choice(row.choice):null,usableAfter:usable(row),
    ...((fromVote&&!row.proposalKey||!fromVote&&row.kind==='inference')?{hold:fromVote?'identity_or_question_unproved':'not_an_observation'} as const:{})};
}

/** Call with a client already in a read-only transaction. No implicit truncation. */
export async function previewRetainedMinnesotaInput(client:Pick<PoolClient,'query'>,request:MinnesotaInputRequest,limit=2000, options:{loadPinnedIndependentExpenditureOriginal?:()=>Promise<Uint8Array>}={}){
  if(!Number.isInteger(limit)||limit<1||limit>5000) throw new Error('Minnesota input limit must be 1..5000');
  return prepareMinnesotaForecastInput(request, async r=>{
    const scoped=(await client.query<Target>(TARGET,[r.membershipId,r.billId])).rows;
    if(scoped.length!==1) throw new Error('Exact Minnesota membership and target bill in the same session required');
    const t=scoped[0];
    // A single transaction client runs one statement at a time.
    const stored=await client.query<SourceRow>(STORED,[t.legislatorId,r.billId,limit+1]);
    const votes=await client.query<SourceRow>(VOTES,[t.legislatorId,limit+1]);
    const versions=await client.query<SourceRow>(VERSIONS,[r.billId,limit+1]);
    const authors=await client.query<SourceRow>(AUTHORSHIP,[t.legislatorId,r.billId,limit+1]);
    if(stored.rows.length>limit||votes.rows.length>limit||versions.rows.length>limit||authors.rows.length>limit) throw new Error('Minnesota selection exceeded its bounded limit; no partial payload returned');
    const rawVotes=votes.rows.map(x=>normalize(x,t.lrlId,true));
    const recordedVotes=t.lrlId?await bindMinnesotaSenateCommitteeParentInput(client,t.lrlId,rawVotes,votes.rows):rawVotes;
    const annotatedVotes=t.lrlId?await enrichMinnesotaHousePassageOriginals(client,
      {lrlId:t.lrlId,legislatorId:t.legislatorId,cutoff:r.cutoff},recordedVotes):recordedVotes;
    const officialVotes=t.lrlId?await enrichMinnesotaSf2219JournalVotes(client,
      {lrlId:t.lrlId,legislatorId:t.legislatorId,cutoff:r.cutoff},annotatedVotes):annotatedVotes;
    const batchedVotes=t.lrlId?await enrichMinnesotaSenatePassageBatchInput(client,
      {lrlId:t.lrlId,legislatorId:t.legislatorId,cutoff:r.cutoff},officialVotes):officialVotes;
    const verifiedCommitteeVotes=t.lrlId?await enrichMinnesotaSf757CommitteeRoll(client,
      {lrlId:t.lrlId,legislatorId:t.legislatorId,cutoff:r.cutoff},batchedVotes,votes.rows):batchedVotes;
    const scopedHouseVotes=t.lrlId?await enrichMinnesotaSf4760A12Input(client,
      {lrlId:t.lrlId,legislatorId:t.legislatorId,cutoff:r.cutoff},verifiedCommitteeVotes):verifiedCommitteeVotes;
    const boundedHouseVotes=t.lrlId?await enrichMinnesotaHf2540PassageInput(client,
      {lrlId:t.lrlId,legislatorId:t.legislatorId,cutoff:r.cutoff},scopedHouseVotes):scopedHouseVotes;
    const withLegacyAmendments=t.lrlId?await enrichMinnesotaSf1524LegacyAmendments(client,
      {lrlId:t.lrlId,legislatorId:t.legislatorId,cutoff:r.cutoff},boundedHouseVotes):boundedHouseVotes;
    const withNamedCommittee=t.lrlId?await enrichMinnesotaNamedGamblingCommitteeInput(client,
      {lrlId:t.lrlId,legislatorId:t.legislatorId,cutoff:r.cutoff},withLegacyAmendments):withLegacyAmendments;
    const withPulltabAmendment=t.lrlId?await enrichMinnesotaHf1938A35FloorInput(client,
      {lrlId:t.lrlId,legislatorId:t.legislatorId,cutoff:r.cutoff},withNamedCommittee):withNamedCommittee;
    const withRacingFund=t.lrlId?await enrichMinnesotaHf3545BreederFundInput(client,
      {lrlId:t.lrlId,legislatorId:t.legislatorId,cutoff:r.cutoff},withPulltabAmendment):withPulltabAmendment;
    const senateAuthors=t.lrlId?await readMinnesotaSenateAuthorshipReceipts(client,{lrlId:t.lrlId,legislatorId:t.legislatorId}):[];
    const boundAuthorIds=new Set(senateAuthors.map(row=>row.key));
    const rows=[...senateAuthors,...stored.rows.map(x=>normalize(x,t.lrlId,false)),...withRacingFund,
      ...versions.rows.map((v):MinnesotaInputObservation=>({key:'version:'+v.id,family:'bill_version',lrlId:null,
       proposalKey:r.billId,source:{url:v.url,sha256:v.sha,recordRef:v.id},question:v.question,excerpt:null,
       choice:null,usableAfter:v.published?usable(v):null})),
      ...authors.rows.filter(a=>!boundAuthorIds.has('author:'+a.id)).map((a):MinnesotaInputObservation=>({key:'author:'+a.id,family:'bill_authorship',lrlId:t.lrlId,
       proposalKey:r.billId,source:{url:a.url,sha256:a.sha,recordRef:a.id},question:a.question,excerpt:null,
       // A mutable current snapshot association does not prove when its attribution was known.
       choice:null,usableAfter:null,hold:'public_timing_unproved'}))];
    const retained=await readCertifiedMinnesotaRetainedEvidence(client,{...t,membershipId:r.membershipId,billId:r.billId,limit});
    const independent=options.loadPinnedIndependentExpenditureOriginal?
      await readMinnesotaPinnedIndependentInput(client,t.lrlId,r.cutoff,options.loadPinnedIndependentExpenditureOriginal):[];
    const replaced=independent.length*5;
    for(const row of retained){
      if(row.key!=='retained-unproved:independent_expenditure_record'||replaced===0){rows.push(row);continue;}
      const remaining=(row.holdCount??0)-replaced;
      if(remaining<0)throw new Error('Pinned Minnesota CFB hold census does not reconcile');
      if(remaining>0)rows.push({...row,holdCount:remaining});
    }
    if(replaced&&!retained.some(r=>r.key==='retained-unproved:independent_expenditure_record'))
      throw new Error('Pinned Minnesota CFB hold census is missing');
    rows.push(...independent);
    if(t.lrlId){
      rows.push(...await readMinnesotaHistoricalStatementInput(client,{...t,lrlId:t.lrlId,billId:r.billId,limit}));
      rows.push(...await readMinnesotaVerifiedSenateStatements(client,{lrlId:t.lrlId,legislatorId:t.legislatorId}));
      rows.push(...await readMinnesotaFinalPassageOriginalInput(client,{lrlId:t.lrlId,legislatorId:t.legislatorId}));
      rows.push(...readMinnesotaMunicipalOriginalInput(t.lrlId));
      rows.push(...readMinnesotaCandidateOriginalInput(t.lrlId));
      rows.push(...await readMinnesotaHearingStatementOriginalInput(client,{lrlId:t.lrlId,legislatorId:t.legislatorId}));
      rows.push(...readMinnesotaCfbReportOriginalInput(t.lrlId));
      rows.push(...await readMinnesotaAuthorshipOriginalInput(client,{lrlId:t.lrlId,legislatorId:t.legislatorId}));
      rows.push(...await readMinnesotaHouseOriginalInput(client,{lrlId:t.lrlId,legislatorId:t.legislatorId}));
      rows.push(...await readMinnesotaHf778ReferralInput(client,{lrlId:t.lrlId,legislatorId:t.legislatorId}));
    }
    if(t.lrlId)rows.push(...await readMinnesotaSenateOriginalInput(client,{legislatorId:t.legislatorId,lrlId:t.lrlId}));
    if(t.lrlId)rows.push(...await readMinnesotaSenateSourceOnlyCommitteeInput(client,{lrlId:t.lrlId,legislatorId:t.legislatorId}));
    return rows;
  });
}
