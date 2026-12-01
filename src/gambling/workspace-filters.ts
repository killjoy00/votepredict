import type { GamblingBillRecord } from './intelligence';
import type { GamblingTopic } from './policy';

export const SECTIONS = [
  ['overview','Overview'],['sports','Sports betting'],['tribal','Tribal gaming'],
  ['charitable','Charitable gambling'],['pull-tabs','Electronic pull-tabs'],
  ['racing','Horse racing'],['other','Casinos & other'],['timeline','Legislative history'],
  ['members','Legislators'],['finance','Campaign finance'],['forecasts','Saved forecasts'],
  ['sources','Coverage & methodology'],
] as const;
export type Section = typeof SECTIONS[number][0];
export type Params = Record<string,string|string[]|undefined>;
export const POLICY_SECTIONS: Section[] = ['sports','tribal','charitable','pull-tabs','racing','other'];
export function scalar(v:string|string[]|undefined):string {return typeof v==='string'?v.trim().slice(0,120):'';}
export function sectionOf(v: Params['view']): Section {
  const key=scalar(v);
  return SECTIONS.find(([id])=>id===key)?.[0]??'overview';
}
export function workspaceHref(params:Record<string,string|number|undefined>) {
  const p=new URLSearchParams();
  for(const [k,v] of Object.entries(params)) if(v!==undefined&&v!==''&&v!=='all')p.set(k,String(v));
  return '/dashboard/gambling'+(p.size?'?'+p.toString():'');
}
export const TOPICS: Record<string,GamblingTopic[]> = {
  sports:['sports_betting'], charitable:['charitable_gambling'], racing:['horse_racing'],
  other:['lottery','sweepstakes','prediction_markets','election_betting','casino_gaming','fantasy_sports','other_gambling'],
};
export type BillLeadFlags = {tribal_phrase:string|null;pulltab_phrase:string|null;racing_phrase:string|null};
export function inSection(bill:Pick<GamblingBillRecord,'topic'> & Partial<BillLeadFlags>, section:Section) {
  if(section==='tribal')return Boolean(bill.tribal_phrase);
  if(section==='pull-tabs')return Boolean(bill.pulltab_phrase);
  if(section==='racing')return bill.topic==='horse_racing'||Boolean(bill.racing_phrase);
  return !TOPICS[section]||TOPICS[section].includes(bill.topic);
}
export function positionLabel(support:number,opposition:number,records:number,votes:number) {
  if(support&&opposition)return 'Mixed recorded directions';
  if(support)return 'Recorded support';
  if(opposition)return 'Recorded opposition';
  if(records||votes)return 'Insufficient directional evidence';
  return 'Unknown — no linked record';
}
export function pageOf<T>(rows:readonly T[],raw:string,per=25) {
  const pages=Math.max(1,Math.ceil(rows.length/per));
  const requested=/^\d{1,6}$/.test(raw)?Number(raw):1;
  const page=Math.min(pages,Math.max(1,requested));
  return {page,pages,total:rows.length,rows:rows.slice((page-1)*per,page*per)};
}
export function gamingFinanceLead(name:string,employer='') {
  return /\b(?:gaming|casino|canterbury|running aces|tribal|tribe|mdewakanton|shakopee|miga|draftkings|fanduel|betmgm|sportsbook|wagering|gambling|racetrack)\b/i.test(name+' '+employer);
}

/** Attach past records only through a unique exact Minnesota LRL identity. */
export function projectedHistory<T extends {legislator_id:string;session_slug:string;status:string;votes:number;yeas:number;nays:number;conflicts:number;records:number;supports:number;opposes:number;committees:string[]}>(
 lrlId:string,identities:readonly {external_key:string;legislator_id:string}[],members:readonly T[]
) {
 const ids=[...new Set(identities.filter(i=>i.external_key==='lrl:'+lrlId).map(i=>i.legislator_id))];
 const legislatorId=ids.length===1?ids[0]:undefined;
 const terms=legislatorId?members.filter(m=>m.legislator_id===legislatorId&&/^\d{4}-\d{4}$/.test(m.session_slug)&&m.session_slug<'2027-2028'&&m.status!=='future'):[];
 const total={votes:0,yeas:0,nays:0,conflicts:0,records:0,supports:0,opposes:0};
 for(const m of terms)for(const k of Object.keys(total) as (keyof typeof total)[])total[k]+=m[k];
 return {...total,legislatorId,terms,committees:[...new Set(terms.flatMap(m=>m.committees))].sort()};
}
