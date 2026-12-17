import type {PoolClient} from 'pg';
import proof from '../../data/evidence/mn-sf2219-journal-input-20261217.json';
import type {MinnesotaInputObservation} from './minnesota-input-preview';

const exactBoundBallot = `
SELECT ve.id::text AS "eventId",b.id::text AS "billId",
 x.named::int,x.bound::int,x.distinct_lrl::int AS "distinctLrl",x.hash,
 x.target_count::int AS "targetCount",x.target_lrl AS "targetLrl",
 x.choice,x.vote_id AS "voteId",x.known::text AS "choiceKnownAt"
FROM vote_events ve
JOIN legislative_sessions s ON s.id=ve.session_id AND s.slug=$3
JOIN jurisdictions j ON j.id=s.jurisdiction_id AND j.slug='us-mn'
JOIN chambers c ON c.id=ve.chamber_id AND c.jurisdiction_id=j.id AND c.slug='senate'
JOIN bills b ON b.id=ve.bill_id AND b.session_id=ve.session_id AND b.identifier=$2
JOIN source_documents sd ON sd.id=ve.source_document_id AND sd.jurisdiction_id=j.id
 AND sd.source_url=$10 AND sd.content_sha256=$11
CROSS JOIN LATERAL (
 SELECT count(*) AS named,count(DISTINCT l.external_key) AS distinct_lrl,
  count(*) FILTER(WHERE l.external_key ~ '^lrl:[1-9][0-9]*$') AS bound,
  count(*) FILTER(WHERE l.id=$9::uuid) AS target_count,
  min(l.external_key) FILTER(WHERE l.id=$9::uuid) AS target_lrl,
  min(mv.choice) FILTER(WHERE l.id=$9::uuid) AS choice,
  min(mv.id::text) FILTER(WHERE l.id=$9::uuid) AS vote_id,
  max(GREATEST(mv.created_at,ve.created_at,m.created_at)) FILTER(WHERE l.id=$9::uuid) AS known,
  encode(sha256(convert_to('['||coalesce(string_agg('['||to_json(l.external_key)::text||','||to_json(mv.choice)::text||']',','
   ORDER BY l.external_key COLLATE "C"),'')||']','UTF8')),'hex') AS hash
 FROM member_votes mv
 LEFT JOIN memberships m ON m.id=mv.membership_id AND m.session_id=s.id AND m.chamber_id=c.id
  AND (m.starts_on IS NULL OR m.starts_on<=ve.occurred_on) AND (m.ends_on IS NULL OR m.ends_on>=ve.occurred_on)
 LEFT JOIN legislators l ON l.id=m.legislator_id AND l.jurisdiction_id=j.id
 WHERE mv.vote_event_id=ve.id AND mv.choice IN ('yea','nay')
) x
WHERE ve.id=$1::uuid AND ve.occurred_on=$4::date AND ve.vote_kind=$5 AND ve.is_passage=($5='passage')
 AND ve.motion_text=$6 AND ve.yea_count=$7::int AND ve.nay_count=$8::int
LIMIT 2`;

type Match={eventId:string;billId:string;named:number;bound:number;distinctLrl:number;hash:string;
  targetCount:number;targetLrl:string|null;choice:string|null;voteId:string|null;choiceKnownAt:string|null};
const hex=/^[a-f0-9]{64}$/;

/** Attach the official original to the exact stored choices without duplicating them or writing to their rows. */
export async function enrichMinnesotaSf2219JournalVotes(client:Pick<PoolClient,'query'>,
  target:{lrlId:string;legislatorId:string;cutoff:string}, votes:readonly MinnesotaInputObservation[]){
  const verified=Date.parse(proof.verifiedBy),cutoff=Date.parse(target.cutoff);
  if(proof.schema!=='mn-senate-journal-vote-enrichment-v1'||proof.historicalPublicBy!==null||proof.canonicalWriteAllowed!==false||
    !Number.isFinite(verified)||!hex.test(proof.source.sha256)||!(proof.source.bytes>0)||
    proof.events.length!==2||new Set(proof.events.map(x=>x.eventId)).size!==2)
    throw new Error('Invalid exact SF2219 Senate journal receipt');
  const out=[...votes];
  if(!Number.isFinite(cutoff)||verified>=cutoff) return out;
  for(const e of proof.events){
    if(!hex.test(e.stableBallotSha256)||!['passage','motion'].includes(e.voteKind))
      throw new Error('Invalid exact SF2219 Senate roll');
    const family=e.voteKind==='passage'?'final_passage':'other_legislative_vote';
    const candidates=votes.flatMap((r,i)=>r.family===family&&r.lrlId===target.lrlId&&r.question===e.priorQuestion&&
      r.source.url===proof.legacyUrl&&r.source.sha256===proof.legacySha256&&r.choice!==null&&!r.hold?[i]:[]);
    if(candidates.length!==1)continue;
    const [i]=candidates,prior=votes[i];
    const matches=(await client.query<Match>(exactBoundBallot,[e.eventId,proof.billIdentifier,proof.session,proof.occurredOn,e.voteKind,
      e.priorQuestion,e.yea,e.nay,target.legislatorId,proof.legacyUrl,proof.legacySha256])).rows;
    const [m]=matches,total=e.yea+e.nay;
    if(matches.length!==1||m.eventId!==e.eventId||m.named!==total||m.distinctLrl!==total||m.bound!==total||m.hash!==e.stableBallotSha256||
      m.targetCount!==1||m.targetLrl!=='lrl:'+target.lrlId||!m.voteId||prior.key!=='vote:'+m.voteId||
      prior.proposalKey!==m.billId||prior.choice!==m.choice)continue;
    const usable=Math.max(verified,Date.parse(prior.usableAfter??''),Date.parse(m.choiceKnownAt??''));
    if(!Number.isFinite(usable)||usable>=cutoff)continue;
    out[i]={...prior,question:e.question,usableAfter:new Date(usable).toISOString(),
      source:{url:proof.source.sourceUrl,sha256:proof.source.sha256,pages:e.pdfPages,
        recordRef:'Senate Journal printed '+e.printedPages.join('–')+'; SF2219 '+e.ref},
      scope:family==='final_passage'
        ?'SF2219 Senate repassage as amended by the House. This is not a stand-alone position on any single provision; exact as-voted text is not attached.'
        :'Gruenhagen motion to lay SF2219 on the table. The motion failed. Procedural vote only, not passage or a position on the bill or any provision.'};
  }
  return out;
}
