import type { PoolClient } from 'pg';
import corpus from '../../data/evidence/mn-house-committee-amendment-context-v1.json';
import receipt from '../../data/evidence/mn-house-committee-input-attachment-20261216.json';
import { readMinnesotaHouseCommitteeEvidence } from '../evidence/minnesota-house-committee-evidence';
import type { MinnesotaInputObservation } from './minnesota-input-preview';

const bind = `
SELECT b.id::text AS "billId", m.created_at::text AS "identityKnownAt",
 EXISTS (SELECT 1 FROM vote_events ve WHERE ve.bill_id=b.id AND ve.session_id=s.id AND ve.chamber_id=c.id
 AND ve.occurred_on=$2::date AND (
  regexp_replace(upper(coalesce(ve.amendment_ref,'')),'[^A-Z0-9]','','g')=$5 OR
  upper(ve.motion_text) ~ ('(^|[^A-Z0-9])'||$5||'([^A-Z0-9]|$)')
 )) AS "possibleDuplicate"
FROM bills b JOIN legislative_sessions s ON s.id=b.session_id AND s.slug='2025-2026'
JOIN jurisdictions j ON j.id=s.jurisdiction_id AND j.slug='us-mn'
JOIN chambers c ON c.jurisdiction_id=j.id AND c.slug='house' AND c.id=b.originating_chamber_id
JOIN legislators l ON l.id=$3::uuid AND l.external_key='lrl:'||$4 AND l.jurisdiction_id=j.id
JOIN memberships m ON m.session_id=s.id AND m.chamber_id=c.id AND m.legislator_id=l.id
WHERE b.identifier=$1 AND (m.starts_on IS NULL OR m.starts_on<=$2::date) AND (m.ends_on IS NULL OR m.ends_on>=$2::date)
LIMIT 2`;

type Binding={billId:string;identityKnownAt:string;possibleDuplicate:boolean};

/** Does not assign a stance on the underlying bill. Older sessions retain their own proposal ID. */
export async function readMinnesotaHouseOriginalInput(client:Pick<PoolClient,'query'>,input:{lrlId:string|null;legislatorId:string}){
  if(!input.lrlId)return [];
  if(!/^[1-9]\d{0,5}$/.test(input.lrlId))return [];
  if(receipt.schema!=='mn-house-committee-input-attachment-v1'||receipt.historicalPublicBy!==null
      ||receipt.verifiedSourceBytes!==Object.keys(corpus.sources).length||receipt.exactMotions!==corpus.questions.length
      ||receipt.namedBinary!==corpus.summary.namedBinaryChoices||receipt.heldNonbinary!==corpus.summary.nonbinaryConflicts
      ||!Number.isFinite(Date.parse(receipt.verifiedBy))) throw new Error('Invalid Minnesota House original attachment proof');
  const rows:MinnesotaInputObservation[]=[];
  for(const q of corpus.questions) {
    const found=readMinnesotaHouseCommitteeEvidence({lrlId:input.lrlId,bill:q.bill,amendment:q.amendment,meetingOn:q.meetingOn});
    if(!found.question||!found.observation)continue;
    const original=found.question.sources.find(s=>s.kind==='namedRollSheet');
    if(!original)throw new Error('House committee vote missing verified original');
    const key=q.candidateKey+':'+input.lrlId;
    const record:MinnesotaInputObservation={key,family:'committee_original',lrlId:input.lrlId,proposalKey:null,
      source:{url:original.url+'#page='+q.sourceLocators.originalRollSheetPdfPage,sha256:original.sha256,recordRef:key},
      question:q.question,excerpt:null,choice:found.observation.choice,usableAfter:null};
    if(found.status==='source_conflict_held') {rows.push({...record,hold:'source_conflict'});continue;}
    const bound=(await client.query<Binding>(bind,[q.bill,q.meetingOn,input.legislatorId,input.lrlId,q.amendment])).rows;
    const at=bound.length===1?Date.parse(bound[0].identityKnownAt):NaN;
    if(!Number.isFinite(at)){rows.push({...record,hold:'identity_or_question_unproved'});continue;}
    if(bound[0].possibleDuplicate){rows.push({...record,hold:'source_conflict'});continue;}
    rows.push({...record,proposalKey:bound[0].billId,usableAfter:new Date(Math.max(at,Date.parse(receipt.verifiedBy))).toISOString()});
  }
  return rows;
}
