import type {PoolClient} from 'pg';
import type {MinnesotaInputObservation} from './minnesota-input-preview';

const retainedHistoricalStatements=`
SELECT ei.id::text, b.id::text AS "proposalKey",b.identifier, s.slug AS "sessionSlug",
 ei.claim AS question,ei.excerpt,
 sd.source_url AS url,sd.content_sha256 AS sha,sd.source_kind AS "sourceKind",
 ei.metadata->>'exactBillIdentifier' AS "statedBill",
 ei.metadata->>'statementAttribution' AS attribution,
 (ei.metadata->'sourceVerified'='true'::jsonb) AS verified,
 (m.session_id=b.session_id AND ei.published_at IS NOT NULL
  AND (m.starts_on IS NULL OR m.starts_on<=ei.published_at::date)
  AND (m.ends_on IS NULL OR m.ends_on>=ei.published_at::date)) AS "historicalTermAgrees",
 CASE WHEN ei.published_at IS NOT NULL AND sd.fetched_at IS NOT NULL THEN
  GREATEST(sd.fetched_at,ei.created_at,ei.published_at,m.created_at)::text END AS "knownAt"
FROM evidence_items ei
JOIN memberships m ON m.id=ei.membership_id AND m.legislator_id=$1::uuid
JOIN legislators l ON l.id=m.legislator_id AND l.external_key='lrl:'||$2
JOIN bills b ON b.id=ei.bill_id AND b.id<>$3::uuid
JOIN legislative_sessions s ON s.id=b.session_id AND s.jurisdiction_id=l.jurisdiction_id
JOIN jurisdictions j ON j.id=s.jurisdiction_id AND j.slug='us-mn'
JOIN source_documents sd ON sd.id=ei.source_document_id AND sd.jurisdiction_id=j.id
WHERE ei.evidence_kind='direct_statement' AND ei.metadata->>'subtype'='explicit_bill_statement'
 AND (ei.metadata->>'experimentalWebsiteTextForHistoricalEvaluation') IS DISTINCT FROM 'true'
ORDER BY ei.id LIMIT $4`;

type Row={id:string;proposalKey:string;identifier:string;sessionSlug:string;question:string|null;excerpt:string|null;url:string;sha:string;
 sourceKind:string;statedBill:string|null;attribution:string|null;verified:boolean|null;historicalTermAgrees:boolean;knownAt:string|null};
const goodHash=/^[a-f0-9]{64}$/;
const emptyDigest='e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
const authoredSourceKinds=new Set(['wayback_member_primary','wayback_campaign_site','house_member_primary_historical_article',
  'member_primary_article','senate_member_primary_historical_article','campaign_site']);
const billKey=(s:string)=>s.toUpperCase().replace(/[^A-Z0-9]/g,'');

/** Historical proposal-linked statements stay on their original bills, not the forecast target. */
export async function readMinnesotaHistoricalStatementInput(client:Pick<PoolClient,'query'>,
  input:{legislatorId:string;lrlId:string;billId:string;limit:number}):Promise<MinnesotaInputObservation[]>{
  const {rows}=await client.query<Row>(retainedHistoricalStatements,[input.legislatorId,input.lrlId,input.billId,input.limit+1]);
  if(rows.length>input.limit)throw new Error('Historical Minnesota statement evidence exceeded its bounded limit');
  return rows.flatMap<MinnesotaInputObservation>(r=>{
    if(r.proposalKey===input.billId)return []; // The current-target retained reader owns this observation.
    const base:MinnesotaInputObservation={key:'stored:'+r.id,family:'attributed_statement',lrlId:input.lrlId,
      proposalKey:r.proposalKey,source:{url:r.url,sha256:r.sha,recordRef:r.id},
      question:r.question,excerpt:r.excerpt,choice:null,usableAfter:null};
    if(!r.historicalTermAgrees||!r.proposalKey||!r.statedBill||!billKey(r.identifier)||billKey(r.statedBill)!==billKey(r.identifier)||
      r.attribution!=='member_or_first_person'||r.verified!==true||!r.excerpt?.trim())
      return [{...base,hold:'identity_or_question_unproved'} as const];
    if(!authoredSourceKinds.has(r.sourceKind)||!goodHash.test(r.sha)||r.sha===emptyDigest||!/^https?:\/\/[^\s]+$/.test(r.url))
      return [{...base,hold:'source_conflict'} as const];
    const known=Date.parse(r.knownAt??'');
    if(!Number.isFinite(known))return [{...base,hold:'public_timing_unproved'} as const];
    return [{...base,usableAfter:new Date(known).toISOString(),
      attribution:'Member-authored or first-person statement bound to the retained historical LRL identity.',
      scope:'Recorded statement about '+r.identifier+' ('+r.sessionSlug+'), not about the current forecast target and not a recorded vote.'}];
  });
}
