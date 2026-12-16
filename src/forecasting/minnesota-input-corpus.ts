import type { PoolClient } from 'pg';
import committee from '../../data/evidence/mn-house-committee-amendment-context-v1.json';
import senate from '../../data/evaluation/senate-2026-null-bill-official-candidates-20261216.json';
import { readMinnesotaHouseCommitteeEvidence } from '../evidence/minnesota-house-committee-evidence';
import { readMinnesotaProjectedResearchContext } from '../evidence/minnesota-projected-research-access';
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
WHERE (ei.bill_id=$2::uuid OR ei.bill_id IS NULL) AND
 (EXISTS (SELECT 1 FROM memberships old WHERE old.id=ei.membership_id AND old.legislator_id=$1::uuid)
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
export async function previewRetainedMinnesotaInput(client:Pick<PoolClient,'query'>,request:MinnesotaInputRequest,limit=2000){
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
    const rows=[...stored.rows.map(x=>normalize(x,t.lrlId,false)),...votes.rows.map(x=>normalize(x,t.lrlId,true)),
      ...versions.rows.map((v):MinnesotaInputObservation=>({key:'version:'+v.id,family:'bill_version',lrlId:null,
       proposalKey:r.billId,source:{url:v.url,sha256:v.sha,recordRef:v.id},question:v.question,excerpt:null,
       choice:null,usableAfter:v.published?usable(v):null})),
      ...authors.rows.map((a):MinnesotaInputObservation=>({key:'author:'+a.id,family:'bill_authorship',lrlId:t.lrlId,
       proposalKey:r.billId,source:{url:a.url,sha256:a.sha,recordRef:a.id},question:a.question,excerpt:null,
       // A mutable current snapshot association does not prove when its attribution was known.
       choice:null,usableAfter:null,hold:'public_timing_unproved'}))];
    if(t.lrlId){
      // Inventory future/unknown archive items for reconciliation, not model serialization.
      for(const record of readMinnesotaProjectedResearchContext({lrlId:t.lrlId,cutoff:'9999-12-31T00:00:00Z'}).records){
        const s=record.sources[0];
        rows.push({key:record.key,family:record.family==='municipal_decision'?'municipal_decision':'attributed_statement',lrlId:t.lrlId,
          proposalKey:record.category==='owner_reviewed_report'?null:record.key,
          source:{url:s.url,sha256:s.sha256??null,recordRef:record.key},question:record.exactQuestion??null,
          excerpt:null,choice:record.recordedChoice,usableAfter:null,hold:'public_timing_unproved'});
      }
      for(const q of committee.questions){
        const result=readMinnesotaHouseCommitteeEvidence({lrlId:t.lrlId,bill:q.bill,amendment:q.amendment,meetingOn:q.meetingOn});
        if(!result.observation||!result.question)continue;
        const original=result.question.sources.find(s=>s.kind==='namedRollSheet');
        if(!original)throw new Error('House committee row is missing the marked original');
        const key=[q.meetingOn,q.bill,q.amendment,t.lrlId].join(':');
        rows.push({key,family:'committee_original',lrlId:t.lrlId,proposalKey:q.bill,source:{url:original.url,sha256:original.sha256,recordRef:key},
          question:q.amendment,excerpt:null,choice:result.observation.choice,usableAfter:null,
          hold:result.status==='source_conflict_held'?'source_conflict':'public_timing_unproved'});
      }
    }
    if(t.sessionSlug==='2025-2026')for(const c of senate.candidates.filter(c=>c.billIdentifier===t.identifier)){
      const s=senate.sources[c.date as keyof typeof senate.sources],key=[c.date,c.billIdentifier,c.amendmentId,c.event].join(':');
      if(!s)throw new Error('Senate link candidate is missing its pinned source');
      rows.push({key,family:'senate_bill_link_candidate',lrlId:null,proposalKey:r.billId,source:{url:s.url,sha256:s.sha256,recordRef:key},
        question:c.questionText,excerpt:null,choice:null,usableAfter:null,hold:'identity_or_question_unproved'});
    }
    return rows;
  });
}
