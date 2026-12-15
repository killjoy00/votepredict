import type {MinnesotaPairedVote} from './preseason-minnesota-paired-reader';

export const MINNESOTA_PAIRED_PAGE_SIZE=25;
export type MinnesotaChoiceFilter='all'|'yea'|'nay';

// Pure view logic shared by the client and regression tests. Never modifies
// the verified records or manufactures an additional canonical choice.
export function minnesotaPairedView(records:readonly MinnesotaPairedVote[],search:string,choice:MinnesotaChoiceFilter,page:number){
 const needle=search.trim().toLowerCase();
 const matched=records.filter(v=>(choice==='all'||v.choice===choice)&&(!needle||[v.bill,v.publisherDate,v.sessionKey,v.page,v.question,v.outcome].some(x=>x.toLowerCase().includes(needle))));
 const pages=Math.max(1,Math.ceil(matched.length/MINNESOTA_PAIRED_PAGE_SIZE));
 const current=Math.max(1,Math.min(Number.isSafeInteger(page)?page:1,pages));
 const offset=(current-1)*MINNESOTA_PAIRED_PAGE_SIZE;
 return {matchedCount:matched.length,pages,current,first:matched.length?offset+1:0,last:Math.min(offset+MINNESOTA_PAIRED_PAGE_SIZE,matched.length),rows:matched.slice(offset,offset+MINNESOTA_PAIRED_PAGE_SIZE)};
}
