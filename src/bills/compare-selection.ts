export const COMPARE_ROUTE = '/dashboard/bills/compare';
export type CompareParams = Record<string, string | string[] | undefined>;
export type VersionMeta = {
  id: string; version_key: string; published_on: string | null; text_url: string | null;
  source_url: string | null; text_hash: string | null; has_text: boolean; chars: number;
};
export function one(value: string|string[]|undefined): string {
  return typeof value==='string' ? value.trim() : '';
}
export function validId(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}
export function comparisonHref(bill?:string,from?:string,to?:string,query?:string,session?:string):string {
  const p=new URLSearchParams();
  if(bill)p.set('bill',bill);
  if(from)p.set('from',from);
  if(to)p.set('to',to);
  if(query)p.set('q',query);
  if(session)p.set('session',session);
  return COMPARE_ROUTE+(p.size?'?'+p.toString():'');
}
export function safeSource(value:string|null):string|undefined {
  if(!value)return;
  try {
    const url=new URL(value);
    if((url.protocol==='https:'||url.protocol==='http:')&&!url.username&&!url.password)return url.href;
  } catch { /* malformed source metadata */ }
}
export function selectPair(versions:VersionMeta[],from:string,to:string) {
  const available=versions.filter(v=>v.has_text);
  if(from||to) {
    const left=available.find(v=>v.id===from),right=available.find(v=>v.id===to);
    if(!validId(from)||!validId(to)||!left||!right||left.id===right.id)
      return {left:undefined,right:undefined,error:'Choose two different versions of this bill that have text available.'};
    return {left,right,error:undefined};
  }
  // Select dated, distinct endpoints only. Do not infer a sequence from
  // timestamps within the same publication day, undated aliases or UUIDs.
  const dated=available.filter(v=>v.published_on);
  const dates=[...new Set(dated.map(v=>v.published_on!))].sort();
  const first=dated.filter(v=>v.published_on===dates[0]);
  const last=dated.filter(v=>v.published_on===dates.at(-1));
  const unambiguous=(vs:VersionMeta[])=>vs.length===1||(!!vs[0]?.text_hash&&vs.every(v=>v.text_hash===vs[0].text_hash));
  if(dates.length>=2&&unambiguous(first)&&unambiguous(last)&&first[0].id!==last[0].id)
    return {left:first[0],right:last[0],error:undefined};
  return {left:undefined,right:undefined,error:undefined};
}
export function direction(left:VersionMeta,right:VersionMeta):string {
  if(!left.published_on||!right.published_on||left.published_on===right.published_on)
    return 'Publication order not established; differences follow your selected direction.';
  return left.published_on<right.published_on?'Earlier → later publication':'Later → earlier publication (reversed)';
}

/** Ensure access is checked before resolving request parameters or calling a data reader. */
export async function withComparisonOwner<T>(
  requireOwner:()=>Promise<unknown>,
  params:Promise<CompareParams>,
  read:(params:CompareParams)=>Promise<T>,
):Promise<T> {
  await requireOwner();
  return read(await params);
}
