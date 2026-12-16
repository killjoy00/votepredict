import type { PoolClient } from 'pg';
import manifest from '../../data/evaluation/senate-2026-null-bill-official-candidates-20261216.json';
import proof from '../../data/evaluation/mn-senate-official-input-attachment-20261216.json';
import { indexSenateOfficialBillLinkReceipt,querySenateOfficialBillLinks } from '../operations/senate-official-bill-link-review';
import type { MinnesotaInputObservation } from './minnesota-input-preview';

const index=indexSenateOfficialBillLinkReceipt(manifest);
const empty='e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
const readExact = `
SELECT ve.id::text, b.id::text AS "billId", x.named::int, x.bound::int, x.target_count::int AS "targetCount",
 x.target_choice AS choice, x.target_known_at::text AS "choiceKnownAt"
FROM bills b JOIN legislative_sessions s ON s.id=b.session_id AND s.slug='2025-2026'
JOIN jurisdictions j ON j.id=s.jurisdiction_id AND j.slug='us-mn'
JOIN chambers c ON c.jurisdiction_id=j.id AND c.slug='senate'
JOIN vote_events ve ON ve.session_id=s.id AND ve.chamber_id=c.id AND ve.bill_id IS NULL
 AND ve.vote_kind='amendment' AND ve.occurred_on=$3::date AND ve.yea_count=$4::int AND ve.nay_count=$5::int
JOIN source_documents old_source ON old_source.id=ve.source_document_id AND old_source.jurisdiction_id=j.id
 AND old_source.content_sha256=$8
CROSS JOIN LATERAL (
 SELECT count(*) AS named,
 count(*) FILTER(WHERE l.id IS NOT NULL) AS bound,
 count(*) FILTER(WHERE l.id=$9::uuid) AS target_count,
 min(v.choice) FILTER(WHERE l.id=$9::uuid) AS target_choice,
 max(GREATEST(v.created_at,ve.created_at)) FILTER(WHERE l.id=$9::uuid) AS target_known_at,
 encode(sha256(convert_to('['||coalesce(string_agg('['||to_json(v.nm)::text||','||to_json(v.choice)::text||']',',' ORDER BY v.nm COLLATE "C"),'')||']','UTF8')),'hex') hash
 FROM (SELECT regexp_replace(lower(mv.source_member_name),'[^a-z]','','g') nm,mv.choice,mv.membership_id,mv.created_at
       FROM member_votes mv WHERE mv.vote_event_id=ve.id AND mv.choice IN ('yea','nay')) v
 LEFT JOIN memberships m ON m.id=v.membership_id AND m.session_id=s.id AND m.chamber_id=c.id
 LEFT JOIN legislators l ON l.id=m.legislator_id AND l.jurisdiction_id=j.id
) x
WHERE ($1::uuid IS NULL OR b.id=$1::uuid) AND b.identifier=$2
 AND regexp_replace(lower(split_part(ve.motion_text,'[',1)),'[^a-z0-9]','','g')=regexp_replace(lower($6),'[^a-z0-9]','','g')
 AND x.hash=$7
LIMIT 2`;

type Match={id:string;billId:string;named:number;bound:number;targetCount:number;choice:string|null;choiceKnownAt:string|null};

/** At read time, bind the exact original question and complete roll to stored member identities.
 * This replaces no database row and claims no earlier public-by date or as-voted bill edition. */
export async function readMinnesotaSenateOriginalInput(client:Pick<PoolClient,'query'>,input:{
  billId?:string;identifier?:string;legislatorId:string;lrlId:string|null;
}):Promise<MinnesotaInputObservation[]> {
  if(proof.schema!=='mn-senate-official-input-attachment-v1'||proof.historicalPublicBy!==null||
     proof.records.length!==11||new Set(proof.records.map(x=>x.key)).size!==11||!Number.isFinite(Date.parse(proof.verifiedBy))) {
    throw new Error('Invalid Minnesota Senate original attachment proof');
  }
  const rows:MinnesotaInputObservation[]=[];
  for(const candidate of querySenateOfficialBillLinks(index,{bill:input.identifier})){
    const attached=proof.records.find(r=>r.key===candidate.key);
    if(!attached||attached.originalSha256!==candidate.source.sha256||attached.ballotSha256!==candidate.namedChoiceSha256
      ||attached.namedChoices!==candidate.yeas+candidate.nays) throw new Error('Senate attachment does not match pinned original replay');
    const record:MinnesotaInputObservation={key:candidate.key,family:'senate_bill_link_candidate',lrlId:input.lrlId,
      proposalKey:input.billId??null,source:{url:candidate.provenance.question,sha256:candidate.source.sha256,recordRef:candidate.key},
      question:candidate.questionText,excerpt:null,choice:null,usableAfter:null,hold:'identity_or_question_unproved'};
    const result=(await client.query<Match>(readExact,[input.billId??null,candidate.billIdentifier,candidate.date,
      candidate.yeas,candidate.nays,candidate.questionText,candidate.namedChoiceSha256,empty,input.legislatorId])).rows;
    if(result.length!==1||result[0].named!==attached.namedChoices||result[0].bound!==attached.namedChoices) {
      rows.push(record); continue;
    }
    const m=result[0];
    if(m.targetCount===0) continue; // No choice attributed to this exact stable person; not a negative.
    const at=m.choiceKnownAt===null?NaN:Date.parse(m.choiceKnownAt);
    if(m.targetCount!==1||!input.lrlId||!Number.isFinite(at)||(m.choice!=='yea'&&m.choice!=='nay')){
      rows.push({...record,hold:'source_conflict'});continue;
    }
    const {hold:_,...base}=record;
    rows.push({...base,family:'other_legislative_vote',proposalKey:m.billId,choice:m.choice,
      usableAfter:new Date(Math.max(at,Date.parse(proof.verifiedBy))).toISOString()});
  }
  return rows;
}
