import type {HistoricalVote} from './preseason-historical-votes';
import type {RecoveredChoice} from './preseason-government-originals';

type Common={key:string;bill:string;date:string;choice:'yea'|'nay';session:string;district:string;page:string;yeas:number;nays:number;sourceUrl:string;bodySha:string};
export type MinnesotaDisplayVote=Common&(
 {kind:'sampled';sourceName:string;identityUrl:string;observedAt:string;documentSha:string;reviewSha:string;manifestSha:string}|
 {kind:'recovered';party:string;receiptSha:string;exactByteMatch:boolean}
);

// Project only fields independently allowed for the display. In particular,
// legacy motionText and voteKind must not reach the client or search index.
export function sampledMinnesotaDisplay(rows:readonly HistoricalVote[]):MinnesotaDisplayVote[]{
 return rows.map(v=>({kind:'sampled',key:v.key,bill:v.billIdentifier,date:v.occurredOn,choice:v.choice,
  session:v.priorSession,district:v.priorDistrict,page:v.journalPage,yeas:v.yeaCount,nays:v.nayCount,
  sourceUrl:v.sourceUrl,bodySha:v.bodySha,sourceName:v.sourceName,identityUrl:v.identityUrl,
  observedAt:v.observedAt,documentSha:v.documentSha,reviewSha:v.reviewSha,manifestSha:v.manifestSha}));
}
export function recoveredMinnesotaDisplay(rows:readonly RecoveredChoice[]):MinnesotaDisplayVote[]{
 return rows.map(v=>({kind:'recovered',key:v.key,bill:v.bill,date:v.date,choice:v.choice,session:v.session,
  district:v.district,page:v.page,yeas:v.yeas,nays:v.nays,sourceUrl:v.sourceUrl,bodySha:v.bodySha,
  party:v.party,receiptSha:v.receiptSha,exactByteMatch:v.exactByteMatch}));
}
export const MINNESOTA_PAGE_SIZE=25;
export type MinnesotaFilters={query:string;session:string;choice:'all'|'yea'|'nay'};
export const DEFAULT_MINNESOTA_FILTERS:MinnesotaFilters={query:'',session:'all',choice:'all'};
export function filterMinnesotaDisplay(records:readonly MinnesotaDisplayVote[],kind:MinnesotaDisplayVote['kind'],filters:MinnesotaFilters,page:number){
 // Separate provenance scopes even if a future caller passes a mixed list.
 const scoped=records.filter(v=>v.kind===kind);
 const sessions=[...new Set(scoped.map(v=>v.session))].sort();
 const query=filters.query.trim().toLowerCase();
 const matched=scoped.filter(v=>
  (filters.session==='all'||v.session===filters.session)&&
  (filters.choice==='all'||v.choice===filters.choice)&&
  (!query||[v.bill,v.date,v.session,v.page,v.district].some(x=>x.toLowerCase().includes(query))))
  .sort((a,b)=>b.date.localeCompare(a.date)||a.key.localeCompare(b.key));
 const pages=Math.max(1,Math.ceil(matched.length/MINNESOTA_PAGE_SIZE));
 const current=Math.min(pages,Math.max(1,Number.isFinite(page)?Math.trunc(page):1));
 return {records:matched.slice((current-1)*MINNESOTA_PAGE_SIZE,current*MINNESOTA_PAGE_SIZE),total:matched.length,available:scoped.length,sessions,pages,current};
}

// Called only after a successful history read with no remaining sample rows.
export function sampledEmptyMessage(originalSampleCount:number){
 return originalSampleCount>0
  ? 'All sampled votes are included in the paired records above.'
  : 'No sampled votes are available. Earlier service or votes may be missing.';
}

// #1697 OFFICIAL_CONFLICT applies to one roll, even if paired records are unavailable.
// Keep the legacy document accessible without presenting a disputed count as settled.
export function legacyTallyLabel(v:Pick<MinnesotaDisplayVote,'kind'|'key'|'yeas'|'nays'>,memberId?:string){
 if(v.kind==='recovered'&&memberId==='15496'&&v.key==='257:SF4062:2022-04-28:12416:3'){
  return 'Tally withheld. The House roll call and journal disagree.';
 }
 return 'Printed tally '+v.yeas+' Yes / '+v.nays+' No';
}
