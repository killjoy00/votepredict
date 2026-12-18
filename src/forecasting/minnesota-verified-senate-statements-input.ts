import type {PoolClient} from 'pg';
import ledger from '../../data/evidence/senate-864-2026-verified-direct-positions-v1.json';
import type {MinnesotaInputObservation} from './minnesota-input-preview';

const lrlByDistrict = new Map<number,string>([
  [1,'15485'],[2,'15395'],[5,'15493'],[11,'15445'],[13,'15401'],[15,'15326'],
  [20,'15286'],[21,'15388'],[24,'10778'],[26,'15335'],[31,'15455'],[32,'15581'],[54,'15386'],
]);

const exactStoredStatements=`
SELECT ei.id::text,ei.metadata->>'verifiedStatementId' AS "proofId",
  ei.excerpt,ei.stance,ei.bill_id::text AS "proposalKey",b.identifier AS bill,
  sd.source_url AS url,sd.content_sha256 AS sha,sd.source_kind AS "sourceKind",
  ei.metadata->'contextOnly'='true'::jsonb AS "contextOnly",
  ei.metadata->'mechanicallyActionable'='false'::jsonb AS "nonActionable",
  ei.metadata->'modelWeight'='0'::jsonb AS "zeroWeight",
  m.district,m.starts_on::text AS "startsOn",m.ends_on::text AS "endsOn",
  ei.published_at::text AS published,sd.fetched_at::text AS fetched,
  GREATEST(ei.created_at,m.created_at)::text AS admitted
FROM evidence_items ei JOIN memberships m ON m.id=ei.membership_id AND m.legislator_id=$1::uuid
JOIN legislators l ON l.id=m.legislator_id AND l.external_key='lrl:'||$2
JOIN legislative_sessions s ON s.id=m.session_id AND s.slug='2025-2026' AND s.jurisdiction_id=l.jurisdiction_id
JOIN jurisdictions j ON j.id=s.jurisdiction_id AND j.slug='us-mn'
JOIN chambers ch ON ch.id=m.chamber_id AND ch.jurisdiction_id=j.id AND ch.slug='senate'
JOIN source_documents sd ON sd.id=ei.source_document_id AND sd.jurisdiction_id=j.id
LEFT JOIN bills b ON b.id=ei.bill_id AND b.session_id=s.id AND b.originating_chamber_id=ch.id
WHERE ei.evidence_kind='direct_statement'
  AND ei.metadata->>'subtype'='2026_original_caucus_personally_attributed_quote'
ORDER BY ei.id LIMIT 2`;

type Stored = {id:string;proofId:string|null;excerpt:string|null;stance:string;proposalKey:string|null;bill:string|null;
  url:string;sha:string;sourceKind:string;contextOnly:boolean;nonActionable:boolean;zeroWeight:boolean;
  district:string;startsOn:string|null;endsOn:string|null;published:string;fetched:string;admitted:string};

const scopeByAssociation:Record<string,string>={
  policy_only:'Policy statement; no specific bill proven.',
  failed_amendment:'Statement about a failed amendment only; not a position on the parent bill.',
  section_only:'Statement about one provision only; not a position on the whole bill.',
  whole_proposal:'Statement on this exact historical proposal, not a recorded vote.',
  self_reported_vote:'A member’s own account, not an independently verified roll call.',
};

/** The frozen publisher cohort complements the exact-bill statement reader.
 * It includes prior bill-linked observations without projecting them onto a
 * new target. Use the stored row's key; the general reader excludes this subtype. */
export async function readMinnesotaVerifiedSenateStatements(client:Pick<PoolClient,'query'>,target:{
  lrlId:string;legislatorId:string;
}):Promise<MinnesotaInputObservation[]>{
  const claim=ledger.claims.find(c=>lrlByDistrict.get(c.district)===target.lrlId);
  if(!claim)return [];
  const {rows}=await client.query<Stored>(exactStoredStatements,[target.legislatorId,target.lrlId]);
  const row=rows.length===1?rows[0]:null;
  const base:MinnesotaInputObservation={
    key:row?'stored:'+row.id:'verified-senate-statement:'+claim.id,family:'attributed_statement',
    lrlId:target.lrlId,proposalKey:null,source:{url:claim.sourceUrl,sha256:claim.verifiedWholePublisherHtmlSha256,recordRef:claim.id},
    question:null,excerpt:null,choice:null,usableAfter:null,
  };
  const expectedBill=claim.linkToWholeBill?claim.relatedBillIdentifier:null;
  const association=scopeByAssociation[claim.billAssociationType];
  if(!row||row.proofId!==claim.id||row.district!==String(claim.district)||!row.startsOn||
     row.startsOn>claim.displayedPublisherDay||row.endsOn!==null&&row.endsOn<claim.displayedPublisherDay||
     row.bill!==expectedBill||Boolean(row.proposalKey)!==Boolean(expectedBill)||!association||
     !claim.contextOnly||claim.mechanicallyActionable||row.contextOnly!==true||row.nonActionable!==true||row.zeroWeight!==true)
    return [{...base,hold:'identity_or_question_unproved'}];
  if(row.url!==claim.sourceUrl||row.sha!==claim.verifiedWholePublisherHtmlSha256||
     row.sourceKind!==claim.sourceKind||row.excerpt!==claim.quote||row.stance!==claim.stance)
    return [{...base,hold:'source_conflict'}];
  const first=Date.parse(claim.firstIndependentlyObservedPublicAtUtc);
  const fetched=Date.parse(row.fetched),published=Date.parse(row.published),admitted=Date.parse(row.admitted);
  if(![first,fetched,published,admitted].every(Number.isFinite)||first!==published||fetched<first||admitted<first)
    return [{...base,hold:'public_timing_unproved'}];
  const reference=claim.relatedBillIdentifier?' '+claim.relatedBillIdentifier+' (2025–2026).':'';
  return [{...base,question:claim.scope,excerpt:claim.quote,proposalKey:row.proposalKey,
    attribution:claim.senator+'; '+claim.attributionMode.replaceAll('_',' ')+'.',
    scope:association+reference+' '+claim.scopeQualification+' Source context only.',
    usableAfter:new Date(Math.max(first,fetched,admitted)).toISOString()}];
}
