// Client-safe view model. Only server-verified decisions may be passed here.
export type OlsonDecision = {
 key:string;kind:'floor'|'committee';date:string;bill:string|null;choice:'yea'|'nay';action:string;
 question:string;topic?:string;outcome:string;roll?:number;committee?:string;adjacentMeetingDate?:string|null;
 yeas:number;nays:number;journalNumber:number;firstPrintedPage:number;lastPrintedPage:number;
 sourceUrl:string;firstPdfPage:number;bodySha256:string;receiptSha:string;method:string;
};
export const OLSON_PAGE_SIZE=25;
export type OlsonFilters={query:string;kind:'all'|'floor'|'committee';year:'all'|'2011'|'2012';choice:'all'|'yea'|'nay'};
export const DEFAULT_OLSON_FILTERS:OlsonFilters={query:'',kind:'all',year:'all',choice:'all'};
export function filterOlsonDecisions(records:readonly OlsonDecision[],filters:OlsonFilters,page:number){
 const words=filters.query.toLowerCase().trim().split(/\s+/).filter(Boolean);
 const matches=records.filter(r=>{
  if(filters.kind!=='all'&&r.kind!==filters.kind)return false;
  if(filters.year!=='all'&&!r.date.startsWith(filters.year+'-'))return false;
  if(filters.choice!=='all'&&r.choice!==filters.choice)return false;
  const text=[r.bill,r.question,r.topic,r.committee,r.action,r.outcome,r.date,r.roll==null?'':String(r.roll)].join(' ').toLowerCase();
  return words.every(word=>text.includes(word));
 }).sort((a,b)=>b.date.localeCompare(a.date)||(b.roll??0)-(a.roll??0)||a.key.localeCompare(b.key));
 const pages=Math.max(1,Math.ceil(matches.length/OLSON_PAGE_SIZE));
 const current=Number.isFinite(page)?Math.min(pages,Math.max(1,Math.floor(page))):1;
 return {total:matches.length,pages,current,records:matches.slice((current-1)*OLSON_PAGE_SIZE,current*OLSON_PAGE_SIZE)};
}
