import type {PoolClient} from 'pg';
import proof from '../../data/evidence/mn-hf778-referral-20261217.json';
import type {MinnesotaInputObservation} from './minnesota-input-preview';

const bindReferral=`
SELECT b.id::text AS "billId",m.created_at::text AS "identityKnownAt",
 EXISTS (
  SELECT 1 FROM vote_events ve LEFT JOIN source_documents sd ON sd.id=ve.source_document_id
  WHERE ve.session_id=s.id AND ve.chamber_id=c.id AND ve.occurred_on=$3::date
  AND (ve.bill_id=b.id OR (sd.source_url=$6 AND ve.motion_text ~* '(HF[ .]*778|re-?refer.*tax)'))
 ) AS "possibleCommitteeReferralDuplicate"
FROM bills b JOIN legislative_sessions s ON s.id=b.session_id AND s.slug=$2
JOIN jurisdictions j ON j.id=s.jurisdiction_id AND j.slug='us-mn'
JOIN chambers c ON c.id=b.originating_chamber_id AND c.jurisdiction_id=j.id AND c.slug='house'
JOIN legislators l ON l.id=$4::uuid AND l.external_key='lrl:'||$5 AND l.jurisdiction_id=j.id
JOIN memberships m ON m.session_id=s.id AND m.chamber_id=c.id AND m.legislator_id=l.id
 AND (m.starts_on IS NULL OR m.starts_on<=$3::date) AND (m.ends_on IS NULL OR m.ends_on>=$3::date)
WHERE b.identifier=$1 LIMIT 2`;

type Binding={billId:string;identityKnownAt:string;possibleCommitteeReferralDuplicate:boolean};

/** A recorded procedural action, not adoption of DE4, passage, or support for any provision. */
export async function readMinnesotaHf778ReferralInput(client:Pick<PoolClient,'query'>,
  target:{lrlId:string;legislatorId:string}):Promise<MinnesotaInputObservation[]>{
  const r=proof.choices.find(x=>x.lrlId===target.lrlId);
  if(!r)return [];
  const verified=Date.parse(proof.verifiedBy);
  if(proof.schema!=='mn-hf778-committee-referral-v1'||proof.historicalPublicBy!==null||
     proof.choices.length!==17||new Set(proof.choices.map(x=>x.lrlId)).size!==17||
     proof.choices.filter(x=>x.recordedChoice==='yea').length!==9||
     proof.choices.filter(x=>x.recordedChoice==='nay').length!==6||
     proof.choices.filter(x=>x.recordedChoice==='abstain').length!==2||
     !Object.values(proof.sources).every(s=>/^https:\/\//.test(s.url)&&/^[a-f0-9]{64}$/.test(s.sha256)&&s.bytes>0)||
     !Number.isFinite(verified))throw new Error('Invalid original HF778 committee referral proof');
  const {minutes,roster,amendment}=proof.sources;
  const base:MinnesotaInputObservation={
    key:'mn:house:2022-03-24:hf778:judiciary-referral-to-taxes:lrl:'+target.lrlId,
    family:'committee_original',lrlId:target.lrlId,proposalKey:null,usableAfter:null,
    source:{url:minutes.url,sha256:minutes.sha256,recordRef:'House Judiciary Finance and Civil Law, March 24, 2022, HF778 roll call on re-referral',
      supportingOriginals:[{url:roster.url,sha256:roster.sha256,pages:[]},{url:amendment.url,sha256:amendment.sha256,pages:[1]}]},
    question:proof.question,excerpt:null,
    choice:r.recordedChoice==='yea'||r.recordedChoice==='nay'?r.recordedChoice:null,
    attribution:r.printedName+' (committee minutes: '+r.recordedChoice+')',
    scope:'Procedural recommendation to re-refer HF778 as amended to Taxes, adopted 9–6 with two abstentions. Not the separate DE4 adoption, final passage, or a vote on any specific provision.'};
  const result=(await client.query<Binding>(bindReferral,[proof.document,proof.session,proof.occurredOn,target.legislatorId,target.lrlId,minutes.url])).rows;
  const known=result.length===1?Date.parse(result[0].identityKnownAt):NaN;
  if(!Number.isFinite(known))return [{...base,hold:'identity_or_question_unproved'}];
  const [link]=result;
  if(link.possibleCommitteeReferralDuplicate)return [{...base,hold:'source_conflict'}];
  return [{...base,proposalKey:link.billId,usableAfter:new Date(Math.max(known,verified)).toISOString()}];
}
