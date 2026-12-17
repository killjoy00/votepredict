import type {PoolClient} from 'pg';
import original from '../../data/evidence/mn-sf757-hearing-statement-original-20261216.json';
import type {MinnesotaInputObservation} from './minnesota-input-preview';

const BINDING = `
SELECT DISTINCT b.id::text AS "billId", m.created_at::text AS "identityKnownAt"
FROM jurisdictions j
JOIN legislative_sessions s ON s.jurisdiction_id=j.id AND s.slug=$1
JOIN chambers c ON c.jurisdiction_id=j.id AND c.slug='senate'
JOIN bills b ON b.session_id=s.id AND b.originating_chamber_id=c.id AND b.identifier=$2
JOIN legislators l ON l.jurisdiction_id=j.id AND l.id=$4::uuid AND l.external_key='lrl:'||$5
JOIN memberships m ON m.legislator_id=l.id AND m.session_id=s.id AND m.chamber_id=c.id
WHERE j.slug='us-mn' AND (m.starts_on IS NULL OR m.starts_on<=$3::date)
 AND (m.ends_on IS NULL OR m.ends_on>=$3::date)
LIMIT 2`;

const rawReceiptIsValid = (s:{url:string;sha256:string;bytes:number}) =>
  new URL(s.url).origin==='https://www.lrl.mn.gov' && /^[0-9a-f]{64}$/.test(s.sha256) &&
  Number.isSafeInteger(s.bytes) && s.bytes>0;

/** An attributable hearing statement, not the corresponding committee ballot. */
export async function readMinnesotaHearingStatementOriginalInput(
  client:Pick<PoolClient,'query'>, target:{lrlId:string;legislatorId:string},
):Promise<MinnesotaInputObservation[]> {
  if(target.lrlId!==original.lrlId) return [];
  const verifiedAt=Date.parse(original.verifiedBy);
  if(original.schema!=='mn-hearing-statement-original-v1'||original.historicalPublicBy!==null||
      !Number.isFinite(verifiedAt)||![original.captions,...original.support].every(rawReceiptIsValid)) {
    throw new Error('Invalid original Minnesota hearing statement receipt');
  }
  const {rows}=await client.query<{billId:string;identityKnownAt:string}>(BINDING,
    [original.session,original.bill,original.eventDate,target.legislatorId,target.lrlId]);
  const bound=rows.length===1?rows[0]:null;
  const knownAt=bound?Date.parse(bound.identityKnownAt):NaN;
  const resolved=bound&&Number.isFinite(knownAt)?bound:null;
  return [{
    family:'attributed_statement',
    key:'statement:mn:senate:2025-2026:SF757:2025-02-13:lrl:15473:mobile-data-safeguards',
    lrlId:original.lrlId,proposalKey:resolved?.billId??null,
    source:{url:original.captions.url,sha256:original.captions.sha256,recordRef:original.locator,
      supportingOriginals:original.support.map(({url,sha256,pages})=>({url,sha256,pages}))},
    question:'SF757 as amended: use of personal data and algorithms by mobile sports betting operators',
    excerpt:original.excerpt,choice:null,scope:original.scope,
    attribution:original.recordedName+' (official hearing captions and meeting record)',
    usableAfter:resolved?new Date(Math.max(knownAt,verifiedAt)).toISOString():null,
    ...(!resolved?{hold:'identity_or_question_unproved'} as const:{}),
  }];
}
