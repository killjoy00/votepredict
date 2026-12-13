import {createHash} from 'node:crypto';
// #1696 keyless validation for the exact bounded retained-original queue.
import {ORGANIZATION_LEADS,buildGamblingFinanceScanPlan} from './2027-gambling-finance-schedule-review.js';
type HistoricalLocator={reportVersionId:string;page:number;transactionLine:number;originalSha256:string;transactionLineSha256:string;sourceUrl:string;amendment:number;layout:string;status:string};
type HistoricalTarget={legacyRowKey:string;lrlId:string;filerRegistration:string;counterpartyRegistration:string;date:string;amountCents:number;requiredReview:string;locators:HistoricalLocator[]};
export type HistoricalPage={originalSha256:string;page:number;reportVersionIds:string[];sourceUrls:string[];targets:HistoricalTarget[]};
type Queue={schemaVersion:string;source:{commit:string;path:string;blob:string};currentShards:Array<{shard:number;reports:number;bytes:number;lrlIds:string[]}>;historicalPages:HistoricalPage[]};
const digest=(s:string)=>/^[0-9a-f]{64}$/.test(s);
const ids=new Set<string>(ORGANIZATION_LEADS.map(x=>x.registration));
export const QUEUE_PATH='docs/evaluation/source-proof/2027-gambling-finance-execution-queue-20261207.json';
export function validateExecutionQueue(raw:string,rosterRaw:string,auditRaw:string){
 if(typeof raw!=='string'||raw.length>300_000)throw Error('FINANCE_EXEC_QUEUE_SIZE');
 const q=JSON.parse(raw) as Queue;
 if(q.schemaVersion!=='2027-gambling-finance-execution-queue-v1'||
 q.source.commit!=='80c0ce001d4e2285f811fafb97ec44e1d2842a1c'||q.source.blob!=='a583687bb9b2968a85d80e8ed68006449be0a851'||
 q.source.path!=='docs/evaluation/source-proof/2027-gambling-finance-operator-handoff-20261206.json'||
 !Array.isArray(q.historicalPages)||q.historicalPages.length!==69||!Array.isArray(q.currentShards)||q.currentShards.length!==11)throw Error('FINANCE_EXEC_QUEUE');
 const current=buildGamblingFinanceScanPlan(rosterRaw,auditRaw);
 const roster=new Set(current.flat().map(t=>t.lrlId));
 for(let i=0;i<current.length;i++){
  const actual=current[i],pin=q.currentShards[i];
  if(pin.shard!==i+1||pin.reports!==actual.length||pin.bytes!==actual.reduce((n,x)=>n+x.bytes,0)||
   JSON.stringify(pin.lrlIds)!==JSON.stringify(actual.map(t=>t.lrlId)))throw Error('FINANCE_EXEC_CURRENT_PIN');
 }
 const pageKeys=new Set<string>(),targetKeys=new Set<string>();
 const byDigest=new Map<string,HistoricalPage[]>(); let strict=0,geometry=0;
 for(const p of q.historicalPages){
  const pageKey=p.originalSha256+':'+p.page;
  if(!digest(p.originalSha256)||!Number.isInteger(p.page)||p.page<1||p.page>200||pageKeys.has(pageKey)||
   !Array.isArray(p.reportVersionIds)||!p.reportVersionIds.length||p.reportVersionIds.length>10||
   new Set(p.reportVersionIds).size!==p.reportVersionIds.length||!Array.isArray(p.targets)||!p.targets.length||p.targets.length>20)throw Error('FINANCE_EXEC_PAGE');
  pageKeys.add(pageKey);
  const a=byDigest.get(p.originalSha256)??[];a.push(p);byDigest.set(p.originalSha256,a);
  const usedVersions=new Set<string>(),usedUrls=new Set<string>();
  for(const t of p.targets){
   if(!digest(t.legacyRowKey)||targetKeys.has(t.legacyRowKey)||!roster.has(t.lrlId)||!/^\d{4,8}$/.test(t.filerRegistration)||
    !ids.has(t.counterpartyRegistration)||!/^\d{4}-\d{2}-\d{2}$/.test(t.date)||
    !Number.isSafeInteger(t.amountCents)||t.amountCents<=0||!Array.isArray(t.locators)||!t.locators.length||t.locators.length>10)throw Error('FINANCE_EXEC_TARGET');
   targetKeys.add(t.legacyRowKey);
   if(t.requiredReview==='legacy_column_geometry_hold')geometry++;
   else if(t.requiredReview==='strict_retained_page_text_match_visual_pending')strict++;
   else throw Error('FINANCE_EXEC_REVIEW');
   for(const l of t.locators){
    const m=/^(\d{4,8}):(\d{2}):pcc:(E|C|YE):0:(0|[1-9]\d*)$/.exec(l.reportVersionId);
    if(!m||m[1]!==t.filerRegistration||m[2]!==t.date.slice(2,4)||l.amendment!==Number(m[4])||
     l.page!==p.page||l.originalSha256!==p.originalSha256||!digest(l.transactionLineSha256)||
     !Number.isInteger(l.transactionLine)||l.transactionLine<1||l.transactionLine>10000)throw Error('FINANCE_EXEC_LOCATOR');
    const u=new URL(l.sourceUrl);
    const params={do:'viewPDF',downloadpdf:'false',year:m[2],type:'pcc',period:m[3],se:'0',regnum:m[1],amend:m[4]};
    if(u.origin!=='https://cfb.mn.gov'||u.pathname!=='/rptViewer/Main.php'||u.hash||u.username||u.password||
     [...u.searchParams.keys()].length!==8||Object.entries(params).some(([k,v])=>u.searchParams.get(k)!==v))throw Error('FINANCE_EXEC_SOURCE');
    usedVersions.add(l.reportVersionId);usedUrls.add(l.sourceUrl);
   }
  }
  if(JSON.stringify([...usedVersions].sort())!==JSON.stringify([...p.reportVersionIds].sort())||
    JSON.stringify([...usedUrls].sort())!==JSON.stringify([...p.sourceUrls].sort()))throw Error('FINANCE_EXEC_PAGE_PINS');
 }
 if(byDigest.size!==59||targetKeys.size!==90||strict!==52||geometry!==38)throw Error('FINANCE_EXEC_TOTALS');
 const groups=[...byDigest.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([sha,pages])=>({sha,pages}));
 const historical=Array.from({length:3},(_,i)=>groups.slice(i*20,(i+1)*20));
 return {current,historical,summary:{currentReports:201,currentShards:11,historicalOriginals:59,historicalPages:69,historicalTargets:90,strict,geometry,readOnly:true,verifiedTransactions:0,visualCertifications:0}};
}

// Shared fail-closed approval check for BOTH retained-original read-only tools.
// This checks the existing workflow identity and marker; it grants no archive
// slot or approval. The operator must reserve the existing serialized lane.
export function assertGamblingFinanceReadOnlyApproval(env:Record<string,string|undefined>,event:unknown){
 const e=event as {after?:unknown;head_commit?:{id?:unknown;message?:unknown};forced?:unknown;deleted?:unknown}|null;
 if(env.VERCEL||env.GITHUB_REPOSITORY!=='killjoy00/votepredict'||env.GITHUB_REF!=='refs/heads/main'||
 env.GITHUB_EVENT_NAME!=='push'||env.GITHUB_RUN_ATTEMPT!=='1'||
 env.GITHUB_WORKFLOW_REF!=='killjoy00/votepredict/.github/workflows/2027-gambling-finance-readonly.yml@refs/heads/main'||
 env.VOTEPREDICT_GAMBLING_FINANCE_READONLY!=='1'||!/^[a-f0-9]{40}$/.test(env.GITHUB_SHA??'')||
 !e||e.after!==env.GITHUB_SHA||e.head_commit?.id!==env.GITHUB_SHA||e.forced||e.deleted||
 typeof e.head_commit?.message!=='string'||e.head_commit.message.split(/\r?\n/).filter(l=>l==='VOTEPREDICT_GAMBLING_FINANCE_READONLY_V1').length!==1)
  throw Error('FINANCE_READONLY_APPROVAL');
}

// #1696: narrower follow-up, not another scan. The base approval marker,
// exact-main check and serialized protected environment remain mandatory.
export const FINANCE_LAYOUT_REPLAY_MARKER='VOTEPREDICT_PRESEASON_FINANCE_EXACT_LAYOUT_REPLAY_V1';
export const FINANCE_LAYOUT_BRIDGE_MARKER='VOTEPREDICT_PRESEASON_FINANCE_LAYOUT_BRIDGE_V1';
export function assertFinanceLayoutReplayMode(event:unknown,layoutOnly:boolean,bridgeOnly=false){
 const message=(event as {head_commit?:{message?:unknown}}|null)?.head_commit?.message;
 if(typeof message!=='string'||message.split(/\r?\n/).filter(l=>l===FINANCE_LAYOUT_REPLAY_MARKER).length!==(layoutOnly?1:0)||message.split(/\r?\n/).filter(l=>l===FINANCE_LAYOUT_BRIDGE_MARKER).length!==(bridgeOnly?1:0)||layoutOnly&&bridgeOnly)throw Error('FINANCE_LAYOUT_REPLAY_APPROVAL');
}
export function exactHistoricalLayoutShards(plan:ReturnType<typeof validateExecutionQueue>){
 const out=plan.historical.map(shard=>shard.flatMap(g=>{
  const pages=g.pages.flatMap(p=>{
   const targets=p.targets.filter(t=>t.requiredReview==='strict_retained_page_text_match_visual_pending');
   if(!targets.length)return [];
   return [{...p,targets,reportVersionIds:[...new Set(targets.flatMap(t=>t.locators.map(l=>l.reportVersionId)))],sourceUrls:[...new Set(targets.flatMap(t=>t.locators.map(l=>l.sourceUrl)))]}];
  });
  return pages.length?[{sha:g.sha,pages}]:[];
 }));
 const groups=out.flat(),pages=groups.flatMap(g=>g.pages),targets=pages.flatMap(p=>p.targets);
 if(groups.length!==38||pages.length!==46||targets.length!==52||targets.reduce((n,t)=>n+t.locators.length,0)!==56||targets.some(t=>t.requiredReview!=='strict_retained_page_text_match_visual_pending'))throw Error('FINANCE_LAYOUT_REPLAY_SCOPE');
 return out;
}

export const FINANCE_BRIDGE_QUEUE='docs/evaluation/source-proof/2027-gambling-finance-layout-bridge-queue-20261211.json';
export const FINANCE_BRIDGE_QUEUE_BLOB='6fe6a4fd742d95f1e1300f2ec86a4b7714ac75d2';
type BridgeLocator={legacyRowKey:string;reportVersionId:string;originalSha256:string;page:number;transactionLine:number;transactionLineSha256:string;cachedMatchCount:number;disposition:string};
const bridgeKey=(legacyRowKey:string,l:HistoricalLocator|BridgeLocator)=>JSON.stringify([legacyRowKey,l.reportVersionId,l.originalSha256,l.page,l.transactionLine,l.transactionLineSha256]);
export function exactFinanceBridgeShards(plan:ReturnType<typeof validateExecutionQueue>,raw:string){
 if(createHash('sha1').update('blob '+Buffer.byteLength(raw)+'\0').update(raw).digest('hex')!==FINANCE_BRIDGE_QUEUE_BLOB)throw Error('FINANCE_BRIDGE_QUEUE_PIN');
 const q=JSON.parse(raw) as {schemaVersion:string;ownerIssue:number;sourceQueueBlob:string;priorDiagnosticRun:string;priorIndependentClearance:number;expectedLocators:number;eligibleLocators:number;heldLocators:number;verifiedTransactions:number;visualCertifications:number;servingEligible:boolean;canonicalWriteAllowed:boolean;modelWeight:number;locators:BridgeLocator[]};
 if(q.schemaVersion!=='2027-finance-layout-bridge-queue-v1'||q.ownerIssue!==1696||q.sourceQueueBlob!=='3224b2a066980a7f09dbfd189609575c3cf8c9a6'||q.priorDiagnosticRun!=='48850626642'||q.priorIndependentClearance!==7632171670||q.expectedLocators!==56||q.eligibleLocators!==43||q.heldLocators!==13||q.verifiedTransactions!==0||q.visualCertifications!==0||q.servingEligible!==false||q.canonicalWriteAllowed!==false||q.modelWeight!==0||!Array.isArray(q.locators)||q.locators.length!==56)throw Error('FINANCE_BRIDGE_QUEUE_SCOPE');
 const expected=new Set(exactHistoricalLayoutShards(plan).flatMap(s=>s.flatMap(g=>g.pages.flatMap(p=>p.targets.flatMap(t=>t.locators.map(l=>bridgeKey(t.legacyRowKey,l)))))));
 const seen=new Set<string>(),allowed=new Set<string>();
 for(const l of q.locators){
  const k=bridgeKey(l.legacyRowKey,l);
  if(!expected.has(k)||seen.has(k)||!Number.isSafeInteger(l.cachedMatchCount)||l.cachedMatchCount<1||l.disposition!==(l.cachedMatchCount===1?'eligible_for_unique_fresh_bridge_review':'duplicate_cached_row_hold'))throw Error('FINANCE_BRIDGE_LOCATOR_SCOPE');
  seen.add(k);if(l.cachedMatchCount===1)allowed.add(k);
 }
 if(seen.size!==56||allowed.size!==43)throw Error('FINANCE_BRIDGE_COUNTS');
 const out=exactHistoricalLayoutShards(plan).map(shard=>shard.flatMap(g=>{
  const pages=g.pages.flatMap(p=>{
   const targets=p.targets.flatMap(t=>{
    const locators=t.locators.filter(l=>allowed.has(bridgeKey(t.legacyRowKey,l)));
    return locators.length?[{...t,locators}]:[];
   });
   return targets.length?[{...p,targets,reportVersionIds:[...new Set(targets.flatMap(t=>t.locators.map(l=>l.reportVersionId)))],sourceUrls:[...new Set(targets.flatMap(t=>t.locators.map(l=>l.sourceUrl)))]}]:[];
  });
  return pages.length?[{sha:g.sha,pages}]:[];
 }));
 const groups=out.flat(),pages=groups.flatMap(g=>g.pages),targets=pages.flatMap(p=>p.targets);
 if(groups.length!==31||pages.length!==36||new Set(targets.map(t=>t.legacyRowKey)).size!==39||targets.reduce((n,t)=>n+t.locators.length,0)!==43)throw Error('FINANCE_BRIDGE_SCOPE');
 return out;
}
