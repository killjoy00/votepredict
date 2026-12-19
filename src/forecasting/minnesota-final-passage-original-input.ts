import type {PoolClient} from 'pg';
import initialPassage from '../../data/evidence/mn-hf100-final-passage-original-20261216.json';
import conferenceRepassage from '../../data/evidence/mn-hf100-conference-repassage-original-20261216.json';
import type {MinnesotaInputObservation} from './minnesota-input-preview';

const exactPassage=`
SELECT ve.id::text AS "eventId",ve.external_key AS "eventKey",b.id::text AS "billId",
 x.named::int,x.distinct_lrl::int AS "distinctLrl",x.bound::int,x.hash,
 x.target_count::int AS "targetCount",x.target_lrl AS "targetLrl",
 x.choice,x.vote_id AS "voteId",x.known::text AS "choiceKnownAt"
FROM vote_events ve JOIN bills b ON b.id=ve.bill_id AND b.session_id=ve.session_id AND b.identifier=$1
JOIN legislative_sessions s ON s.id=ve.session_id AND s.slug=$2
JOIN jurisdictions j ON j.id=s.jurisdiction_id AND j.slug='us-mn'
JOIN chambers c ON c.id=ve.chamber_id AND c.jurisdiction_id=j.id AND c.slug=$9
JOIN source_documents sd ON sd.id=ve.source_document_id AND sd.jurisdiction_id=j.id AND sd.source_url=$3
 AND sd.content_sha256=$10
CROSS JOIN LATERAL (
 SELECT count(*) AS named,count(DISTINCT l.external_key) AS distinct_lrl,
   count(*) FILTER(WHERE l.external_key ~ '^lrl:[1-9][0-9]*$') AS bound,
   count(*) FILTER(WHERE l.id=$8::uuid) AS target_count,
   min(l.external_key) FILTER(WHERE l.id=$8::uuid) AS target_lrl,
   min(mv.choice) FILTER(WHERE l.id=$8::uuid) AS choice,
   min(mv.id::text) FILTER(WHERE l.id=$8::uuid) AS vote_id,
   max(GREATEST(mv.created_at,ve.created_at,m.created_at)) FILTER(WHERE l.id=$8::uuid) AS known,
   encode(sha256(convert_to('['||coalesce(string_agg('['||to_json(l.external_key)::text||','||to_json(mv.choice)::text||']',','
      ORDER BY l.external_key COLLATE "C"),'')||']','UTF8')),'hex') hash
 FROM member_votes mv
 LEFT JOIN memberships m ON m.id=mv.membership_id AND m.session_id=s.id AND m.chamber_id=c.id
   AND (m.starts_on IS NULL OR m.starts_on<=ve.occurred_on) AND (m.ends_on IS NULL OR m.ends_on>=ve.occurred_on)
 LEFT JOIN legislators l ON l.id=m.legislator_id AND l.jurisdiction_id=j.id
 WHERE mv.vote_event_id=ve.id AND mv.choice IN ('yea','nay')
) x
WHERE ve.occurred_on=$4::date AND ve.motion_text=$5 AND ve.yea_count=$6::int AND ve.nay_count=$7::int
 AND ve.is_passage AND ve.vote_kind='passage'
LIMIT 2`;
const exactAmendment=exactPassage.replace(
 "AND ve.is_passage AND ve.vote_kind='passage'",
 "AND NOT ve.is_passage AND ve.vote_kind='amendment' AND ve.passed=$11::boolean",
);
type Match={eventId:string;eventKey:string;billId:string;named:number;distinctLrl:number;bound:number;hash:string;
  targetCount:number;targetLrl:string|null;choice:string|null;voteId:string|null;choiceKnownAt:string|null};

export async function queryExactMinnesotaPassage(client:Pick<PoolClient,'query'>,input:{
  billIdentifier:string;session:string;url:string;day:string;question:string;yeaCount:number;nayCount:number;
  legislatorId:string;chamber:'house'|'senate';sourceHash:string;amendmentPassed?:boolean;
}):Promise<Match[]>{
  const {billIdentifier,session,url,day,question,yeaCount,nayCount,legislatorId,chamber,sourceHash}=input;
  const params=[billIdentifier,session,url,day,question,yeaCount,nayCount,legislatorId,chamber,sourceHash];
  const passed=input.amendmentPassed;
  return (await client.query<Match>(passed===undefined?exactPassage:exactAmendment,
    passed===undefined?params:[...params,passed])).rows;
}

/** Enrich the matching legacy, unhashed event at the input boundary; never edits its row. */
export async function readMinnesotaFinalPassageOriginalInput(client:Pick<PoolClient,'query'>,
  target:{legislatorId:string;lrlId:string}):Promise<MinnesotaInputObservation[]>{
  const rows:MinnesotaInputObservation[]=[];
  for(const proof of [initialPassage,conferenceRepassage]){
    rows.push(...await readExactPassage(client,target,proof));
  }
  return rows;
}

async function readExactPassage(client:Pick<PoolClient,'query'>,target:{legislatorId:string;lrlId:string},
  proof:typeof initialPassage):Promise<MinnesotaInputObservation[]>{
  if(proof.schema!=='mn-final-passage-original-input-v1'||proof.historicalPublicBy!==null||
     proof.asVotedVersionStatus!=='not_established_by_journal_roll'||proof.canonicalWriteAllowed!==false||
     proof.yeaCount+proof.nayCount!==proof.namedChoices||!Number.isFinite(Date.parse(proof.verifiedBy)))
    throw new Error('Invalid original final-passage receipt');
  const rows=await queryExactMinnesotaPassage(client,{...proof,day:proof.occurredOn,legislatorId:target.legislatorId,chamber:'senate',
    sourceHash:'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'});
  // A subsequently source-corrected event should come from the ordinary canonical reader, not this overlay.
  if(!rows.length)return [];
  const key=`final-passage:mn:senate:${proof.session}:${proof.billIdentifier}:${proof.occurredOn}:lrl:${target.lrlId}`;
  const base:MinnesotaInputObservation={key,family:'final_passage',lrlId:target.lrlId,proposalKey:null,
    source:{url:proof.url,sha256:proof.sourcePdfSha256,recordRef:`Senate Journal printed ${proof.questionPrintedPage}–${proof.resultPrintedPage}`,
      pages:[proof.questionPdfPage,proof.resultPdfPage]},question:proof.question,excerpt:null,choice:null,usableAfter:null,
    scope:proof.kind==='repassage'
      ?'Named repassage as amended by the Conference Committee. Distinct from report adoption and earlier passage. No individual provision stance or separate exact text version attached.'
      :'Named final passage of the bill as amended. Exact as-voted text is not established by the journal roll; no individual provision stance.'};
  const v=rows[0];
  if(rows.length!==1||v.named!==proof.namedChoices||v.bound!==proof.namedChoices||
    v.distinctLrl!==proof.namedChoices||v.hash!==proof.lrlBallotSha256)
    return [{...base,hold:'identity_or_question_unproved'}];
  if(v.targetCount===0)return [];
  const at=Date.parse(v.choiceKnownAt??'');
  if(v.targetCount!==1||v.targetLrl!=='lrl:'+target.lrlId||!Number.isFinite(at)||(v.choice!=='yea'&&v.choice!=='nay'))
    return [{...base,hold:'source_conflict'}];
  return [{...base,proposalKey:v.billId,choice:v.choice,usableAfter:new Date(Math.max(at,Date.parse(proof.verifiedBy))).toISOString()}];
}
