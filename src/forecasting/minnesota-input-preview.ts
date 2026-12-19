/** Evidence assembly only. This entry point does not invoke scoring or write any data. */
export const MN_INPUT_FAMILIES = [
  'bill_version','final_passage','other_legislative_vote','bill_authorship',
  'attributed_statement','candidate_website_text','finance','municipal_decision','municipal_permit_context','bill_or_member_context',
  'committee_original','senate_bill_link_candidate',
] as const;
export type MinnesotaInputFamily = typeof MN_INPUT_FAMILIES[number];
export type MinnesotaFinanceReportInput = {
  filerRegistrationNumber:string; versionKey:string; periodStart:string; periodEnd:string; receivedOn:string;
  reportVersion:'original_as_filed';
  receiptsCents:number; expendituresAndDisbursementsCents:number; endingCashCents:number;
  loansOutstandingCents:number|null; unpaidObligationsCents:number|null;
};
export type MinnesotaInputObservation = {
  key:string; family:MinnesotaInputFamily; lrlId:string|null; proposalKey:string|null;
  source:{url:string; sha256:string|null; recordRef:string; pages?:number[]; supportingOriginals?:Array<{url:string;sha256:string;pages:number[]}>};
  question:string|null; excerpt:string|null; choice:'yea'|'nay'|null; scope?:string; attribution?:string;
  financeReport?:MinnesotaFinanceReportInput;
  websiteCapture?:{capturedAt:string;originalUrl:string;cdxSha1Base32:string};
  publisherCapture?:{
    capturedAt:string;originalUrl:string;publisher:string;cdxSha1Base32:string;
    electionDay:string;setting:'candidate_interview'|'senator_elect_interview';issueFamily:string;
  };
  financeTransaction?:{subtype:string;filerRegistrationNumber:string;rowKey:string;transactionDate:string;amountCents:number;proofType:string;proofSha256:string};
  independentExpenditure?:{transactionDate:string;amountCents:number;direction:'for'|'against'|'other';capturedAt:string;publicBy:string};
  holdCount?:number;
  /** When this exact content, its association and the proof were usable. */
  usableAfter:string|null;
  hold?:'identity_or_question_unproved'|'public_timing_unproved'|'source_conflict'|'not_an_observation';
};
export type MinnesotaInputRequest={membershipId:string;billId:string;cutoff:string};
export type MinnesotaInputSource=(request:MinnesotaInputRequest)=>Promise<readonly MinnesotaInputObservation[]>;

const utc=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/;
const hash=/^[a-f0-9]{64}$/;
const emptyHash='e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
const instant=(v:string) => {
  const n=Date.parse(v);
  return utc.test(v) && Number.isFinite(n) && new Date(n).toISOString().slice(0,19)===v.slice(0,19) ? n : NaN;
};
const compare=(a:string,b:string)=>a<b?-1:a>b?1:0;
const keyFor=(x:MinnesotaInputObservation)=>JSON.stringify([x.family,x.key]);

/** Model payload and internal reconciliation never share a serialization. */
export async function prepareMinnesotaForecastInput(
  request:MinnesotaInputRequest,
  read:MinnesotaInputSource,
) {
  const cutoff=instant(request.cutoff);
  if(!Number.isFinite(cutoff)) throw new Error('Exact UTC input cutoff required');
  const rows=await read(request);
  const candidates=new Map<string, Array<ReturnType<typeof visible>>>();
  const audit:Array<{family:MinnesotaInputFamily;key:string;reason:string;count?:number}>=[];
  for(const row of rows){
    if(!MN_INPUT_FAMILIES.includes(row.family)||!row.key) throw new Error('Unexpected Minnesota evidence family or identity');
    const at=row.usableAfter===null?NaN:instant(row.usableAfter);
    const reason=row.hold??(!Number.isFinite(at)?'public_timing_unproved':
      at>=cutoff?'not_available_at_cutoff':
      !row.source.recordRef||!row.source.sha256||!hash.test(row.source.sha256)||row.source.sha256===emptyHash||
      !/^https?:\/\/[^\s]+$/.test(row.source.url)?'source_identity_unproved':null);
    if(reason){audit.push({family:row.family,key:row.key,reason,...(row.holdCount?{count:row.holdCount}:{})});continue;}
    const k=keyFor(row);
    const group=candidates.get(k)??[];
    group.push(visible(row,new Date(at).toISOString()));
    candidates.set(k,group);
  }
  const observations=[];
  for(const [k,group] of [...candidates].sort(([a],[b])=>compare(a,b))){
    const [row]=group;
    const payload=JSON.stringify(row);
    if(group.some(x=>JSON.stringify(x)!==payload)){
      audit.push({family:row.family,key:row.key,reason:'conflicting_visible_revisions'});continue;
    }
    if(group.length>1) audit.push({family:row.family,key:row.key,reason:'duplicate_record'});
    observations.push(row);
  }
  const modelInput={schema:'mn-forecast-input-v1' as const,
    membershipId:request.membershipId,billId:request.billId,cutoff:new Date(cutoff).toISOString(),
    missingMeans:'unknown' as const,observations};
  return {modelInput,modelJson:JSON.stringify(modelInput),audit};
}

function visible(row:MinnesotaInputObservation, usableAfter:string) {
  return {family:row.family,key:row.key,lrlId:row.lrlId,proposalKey:row.proposalKey,
    source:{url:row.source.url,sha256:row.source.sha256,recordRef:row.source.recordRef,
      pages:row.source.pages,supportingOriginals:row.source.supportingOriginals},
    question:row.question,excerpt:row.excerpt,choice:row.choice,scope:row.scope,attribution:row.attribution,financeReport:row.financeReport,websiteCapture:row.websiteCapture,publisherCapture:row.publisherCapture,financeTransaction:row.financeTransaction,independentExpenditure:row.independentExpenditure,usableAfter};
}
