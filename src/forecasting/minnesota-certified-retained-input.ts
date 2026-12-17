import type {PoolClient} from 'pg';
import {classifyForecastEvidence,type AccessibleEvidence} from '../evidence/forecast-evidence-access';
import type {MinnesotaInputObservation} from './minnesota-input-preview';

const certifiedRows = `
SELECT ei.id::text,sd.content_sha256 AS "sourceHash",sd.source_url AS "sourceUrl",sd.source_kind AS "sourceKind",
  ei.membership_id::text AS "sourceMembershipId",m.legislator_id::text AS "legislatorId",
  ei.bill_id::text AS "billId",ei.excerpt,ei.published_at::text AS "publishedAt",
  sd.fetched_at::text AS "fetchedAt",ei.metadata,sd.metadata AS "sourceMetadata",
  ei.extraction_version AS "extractionVersion"
FROM evidence_items ei JOIN memberships m ON m.id=ei.membership_id AND m.legislator_id=$1::uuid
JOIN legislative_sessions ls ON ls.id=m.session_id
JOIN source_documents sd ON sd.id=ei.source_document_id AND sd.jurisdiction_id=ls.jurisdiction_id
JOIN jurisdictions j ON j.id=sd.jurisdiction_id AND j.slug='us-mn'
WHERE (ei.bill_id=$2::uuid OR ei.bill_id IS NULL) AND
 (ei.metadata->>'experimentalWebsiteTextForHistoricalEvaluation'='true'
 OR (ei.metadata->>'subtype' IN ('candidate_contribution_record','candidate_expenditure_record','independent_expenditure_record')
 AND ei.metadata->>'historicalFinanceIndependentVerification'='authenticated_source_bytes_exact_row'))
ORDER BY ei.id LIMIT $3`;

const unprovedTransactions = `
SELECT ei.metadata->>'subtype' AS subtype,count(*)::int AS count
FROM evidence_items ei JOIN memberships m ON m.id=ei.membership_id AND m.legislator_id=$1::uuid
JOIN legislative_sessions ls ON ls.id=m.session_id
JOIN source_documents sd ON sd.id=ei.source_document_id AND sd.jurisdiction_id=ls.jurisdiction_id
JOIN jurisdictions j ON j.id=sd.jurisdiction_id AND j.slug='us-mn'
WHERE (ei.bill_id=$2::uuid OR ei.bill_id IS NULL) AND
 ei.metadata->>'subtype' IN ('candidate_contribution_record','candidate_expenditure_record','independent_expenditure_record')
 AND (ei.metadata->>'historicalFinanceIndependentVerification') IS DISTINCT FROM 'authenticated_source_bytes_exact_row'
GROUP BY 1 ORDER BY 1`;

const newest='9999-12-31T00:00:00.000Z';
const types=new Set(['candidate_contribution_record','candidate_expenditure_record','independent_expenditure_record']);
const sha=/^[a-f0-9]{64}$/;
function safeNumber(value:unknown):number|null{
  if(typeof value!=='number'&&(typeof value!=='string'||!/^[-]?\d+(\.\d{1,2})?$/.test(value)))return null;
  const raw=Number(value), cents=Math.round(raw*100);
  return Number.isSafeInteger(cents)&&Math.abs(raw*100-cents)<0.00001?cents:null;
}

export async function readCertifiedMinnesotaRetainedEvidence(client:Pick<PoolClient,'query'>,args:{
  legislatorId:string;lrlId:string|null;membershipId:string;billId:string;limit:number;
}):Promise<MinnesotaInputObservation[]>{
  const selected=(await client.query<Omit<AccessibleEvidence,'targetMembershipId'>>(certifiedRows,
    [args.legislatorId,args.billId,args.limit+1])).rows;
  if(selected.length>args.limit)throw new Error('Certified Minnesota evidence selection exceeded its bounded limit');
  const counts=(await client.query<{subtype:string;count:number}>(unprovedTransactions,[args.legislatorId,args.billId])).rows;
  const output:MinnesotaInputObservation[]=counts.flatMap(r=>types.has(r.subtype)&&Number.isSafeInteger(r.count)&&r.count>0?
    [{key:'retained-unproved:'+r.subtype,family:'finance',lrlId:args.lrlId,proposalKey:null,
      source:{url:'',sha256:null,recordRef:''},question:null,excerpt:null,choice:null,usableAfter:null,
      hold:'public_timing_unproved',holdCount:r.count}]:[]);
  const websites=new Map<string,MinnesotaInputObservation>();
  for(const row of selected){
    const metadata=row.metadata??{}, sourceMetadata=row.sourceMetadata??{};
    const website=metadata.experimentalWebsiteTextForHistoricalEvaluation===true;
    const family=website?'candidate_website_text':'finance';
    const key='retained-proof:'+row.id;
    const base:MinnesotaInputObservation={key,family,lrlId:args.lrlId,proposalKey:null,
      source:{url:row.sourceUrl,sha256:row.sourceHash,recordRef:row.id},question:null,excerpt:null,choice:null,usableAfter:null};
    if(!args.lrlId||row.legislatorId!==args.legislatorId||!row.sourceMembershipId||row.billId!==null||
      !sha.test(row.sourceHash)||row.sourceHash==='e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'){
      output.push({...base,hold:'identity_or_question_unproved'});continue;
    }
    const proof=classifyForecastEvidence({...row,metadata,sourceMetadata,targetMembershipId:args.membershipId},newest);
    if(!proof.availableAt||proof.exclusionReason){
      output.push({...base,hold:'public_timing_unproved'});continue;
    }
    if(website&&proof.allowedUse==='website_text_research'){
      const original=String(sourceMetadata.originalUrl??'');
      const clock=new Date(proof.availableAt).toISOString(), stamp=clock.replace(/\D/g,'').slice(0,14);
      if(!/^https?:\/\/[^/\s]+/.test(original)||row.sourceKind!=='wayback_campaign_site'||
        metadata.originalUrl!==original||metadata.archiveUrl!==row.sourceUrl||
        row.sourceUrl!==`https://web.archive.org/web/${stamp}id_/${original}`){
        output.push({...base,hold:'source_conflict'});continue;
      }
      const observation:MinnesotaInputObservation={...base,key:proof.canonicalKey,usableAfter:clock,excerpt:row.excerpt,
        source:{...base.source,recordRef:proof.canonicalKey},
        question:'Literal text observed on an archived candidate website',
        scope:'Candidate-owned website text as captured, not a first-authorship date, personal quote, vote, or named-bill stance.',
        websiteCapture:{capturedAt:clock,originalUrl:original,cdxSha1Base32:String(sourceMetadata.originalCdxSha1Base32)}};
      // The earliest proved copy wins. Later duplicate captures cannot alter historical model bytes.
      const prior=websites.get(proof.canonicalKey);
      if(!prior||observation.usableAfter!<prior.usableAfter!||
        (observation.usableAfter===prior.usableAfter&&row.sourceUrl<prior.source.url))websites.set(proof.canonicalKey,observation);
      continue;
    }
    if(!website&&proof.allowedUse==='historical_finance_research'){
      const subtype=String(metadata.subtype);
      const filer=String(subtype==='independent_expenditure_record'?metadata.spenderRegistrationNumber:metadata.filerRegistrationNumber);
      const amountCents=safeNumber(metadata.amount);
      if(!types.has(subtype)||amountCents===null){output.push({...base,hold:'source_conflict'});continue;}
      output.push({...base,key:proof.canonicalKey,usableAfter:proof.availableAt+'T23:59:59.999Z',
        question:'Certified campaign finance transaction',
        scope:'Exact source row. Not a policy position, committee relationship inference, or vote.',
        financeTransaction:{subtype,filerRegistrationNumber:filer,rowKey:String(metadata.rowKey),
          transactionDate:String(metadata.transactionDate),amountCents,
          proofType:String(metadata.historicalFinanceProofType),proofSha256:String(metadata.historicalFinanceProofDigest)}});
      continue;
    }
    output.push({...base,hold:'source_conflict'});
  }
  return [...output,...websites.values()];
}
