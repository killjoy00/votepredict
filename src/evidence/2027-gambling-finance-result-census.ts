// #1696. Validate complete sanitized machine-result census; never admit evidence.
import type {validateExecutionQueue} from './2027-gambling-finance-execution-plan.js';
type Plan=ReturnType<typeof validateExecutionQueue>;
type Obj=Record<string,unknown>;
const obj=(v:unknown):Obj=>{if(!v||typeof v!=='object'||Array.isArray(v))throw Error('FINANCE_RESULT_OBJECT');return v as Obj;};
const arr=(v:unknown):unknown[]=>{if(!Array.isArray(v))throw Error('FINANCE_RESULT_ARRAY');return v;};
const int=(v:unknown,max:number)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=max;
const hex=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
function nonServing(x:Obj){
 if(x.readOnly!==true||x.verifiedTransactions!==0)throw Error('FINANCE_RESULT_FLAGS');
}
function matched<T>(items:unknown[],expected:T[],key:(x:T)=>string,got:(x:Obj)=>unknown,code:string){
 if(items.length!==expected.length)throw Error(code);
 const map=new Map(expected.map(e=>[key(e),e]));
 const out:Array<[Obj,T]>=[];
 for(const v of items){const x=obj(v),k=got(x);if(typeof k!=='string'||!map.has(k))throw Error(code);const e=map.get(k)!;map.delete(k);out.push([x,e]);}
 if(map.size)throw Error(code);
 return out;
}
export function validateFinanceResultCensus(plan:Plan,currentRaw:unknown[],historicalRaw:unknown[]){
 const cur=matched(currentRaw,plan.current.map((targets,i)=>({shard:i+1,targets})),e=>String(e.shard),x=>int(x.shard,11)?String(x.shard):null,'FINANCE_RESULT_CURRENT_SHARD');
 let reports=0,locatorHits=0,currentCandidates=0,currentHolds=0,blankPages=0,ambiguousPages=0;
 for(const [file,p] of cur){
  nonServing(file);
  if(file.reports!==p.targets.length)throw Error('FINANCE_RESULT_REPORT_COUNT');
  for(const [r,t] of matched(arr(file.results),p.targets,t=>t.lrlId,x=>x.lrlId,'FINANCE_RESULT_REPORT_ID')){
   if(r.registration!==t.registration||r.originalSha256!==t.originalSha256||r.reportUrl!==t.reportUrl||r.verifiedTransactions!==0||
   r.reviewRequired!==true||r.positionInferenceAllowed!==false||r.servingEligible!==false||r.canonicalWriteAllowed!==false||r.modelWeight!==0||
   !int(r.pageCount,200)||r.pageCount===0||!int(r.blankPages,Number(r.pageCount)))throw Error('FINANCE_RESULT_REPORT_PIN');
   const hits=arr(r.hits),block=obj(r.contributionBlockReview),candidates=arr(block.candidates),holds=arr(block.holds);
   if(hits.length>2000||candidates.length+holds.length>2000||block.pageCount!==r.pageCount||
      block.reviewRequired!==true||block.completeCoverage!==false||block.visualCertifications!==0||block.verifiedTransactions!==0||
      block.servingEligible!==false||block.canonicalWriteAllowed!==false||block.positionInferenceAllowed!==false||block.modelWeight!==0||
      !int(block.ambiguousPages,Number(r.pageCount)))throw Error('FINANCE_RESULT_CANDIDATE_FLAGS');
   reports++;locatorHits+=hits.length;currentCandidates+=candidates.length;currentHolds+=holds.length;blankPages+=Number(r.blankPages);ambiguousPages+=Number(block.ambiguousPages);
  }
 }
 const hist=matched(historicalRaw,plan.historical.map((groups,i)=>({shard:i+1,groups})),e=>String(e.shard),x=>int(x.shard,3)?String(x.shard):null,'FINANCE_RESULT_HISTORY_SHARD');
 let originals=0,pages=0,keys=0,originalHolds=0,replayed=0,extractionHolds=0,cacheMissing=0,lineDigestMatches=0,uniqueMachineCandidates=0;
 for(const [file,p] of hist){
  nonServing(file);
  if(file.visualCertifications!==0||file.originals!==p.groups.length)throw Error('FINANCE_RESULT_HISTORY_COUNT');
  for(const [r,g] of matched(arr(file.results),p.groups,g=>g.sha,x=>x.originalSha256,'FINANCE_RESULT_HISTORY_SHA')){
   originals++;
   const held=['registry_pin_hold','byte_limit_hold','original_integrity_hold'].includes(String(r.status));
   if(!held&&r.status!=='original_hash_rechecked')throw Error('FINANCE_RESULT_HISTORY_STATUS');
   if(held)originalHolds++;
   else if(!int(r.bytes,2*1024*1024)||Number(r.bytes)<300)throw Error('FINANCE_RESULT_HISTORY_BYTES');
   for(const [pResult,pin] of matched(arr(r.pages),g.pages,p=>String(p.page),x=>int(x.page,200)?String(x.page):null,'FINANCE_RESULT_HISTORY_PAGE')){
    pages++;keys+=pin.targets.length;
    if(held){
     const ks=arr(pResult.keys);
     if(JSON.stringify([...ks].sort())!==JSON.stringify(pin.targets.map(t=>t.legacyRowKey).sort()))throw Error('FINANCE_RESULT_HELD_KEYS');
     continue;
    }
    if(pResult.extraction==='layout_text_replayed')replayed++;
    else if(pResult.extraction==='extraction_hold')extractionHolds++;
    else throw Error('FINANCE_RESULT_EXTRACTION');
    if(typeof pResult.cachePresent!=='boolean')throw Error('FINANCE_RESULT_CACHE');
    if(!pResult.cachePresent)cacheMissing++;
    for(const [x,t] of matched(arr(pResult.targets),pin.targets,t=>t.legacyRowKey,x=>x.legacyRowKey,'FINANCE_RESULT_HISTORY_KEY')){
     if(x.requiredReview!==t.requiredReview||x.visualReviewRequired!==true||!int(x.locatorDigestMatches,t.locators.length)||!int(x.candidateMatches,2000)||
     (x.candidateMatches===1?!hex(x.candidateLineSha256):x.candidateLineSha256!==null)||
     (!pResult.cachePresent&&x.locatorDigestMatches!==0)||(pResult.extraction==='extraction_hold'&&x.candidateMatches!==0))throw Error('FINANCE_RESULT_HISTORY_TARGET');
     lineDigestMatches+=Number(x.locatorDigestMatches);
     if(x.candidateMatches===1)uniqueMachineCandidates++;
    }
   }
  }
 }
 if(reports!==201||originals!==59||pages!==69||keys!==90)throw Error('FINANCE_RESULT_CENSUS');
 return {current:{reports,locatorHits,currentCandidates,currentHolds,blankPages,ambiguousPages},
 historical:{originals,pages,keys,originalHolds,replayed,extractionHolds,cacheMissing,lineDigestMatches,uniqueMachineCandidates},
 completeMachineResultCensus:true,visualCertifications:0,verifiedTransactions:0,productionAdmissionAllowed:false,positionInferenceAllowed:false,servingEligible:false,modelWeight:0};
}
