import type {PoolClient} from 'pg';
import research from '../../docs/evaluation/source-proof/2027-gambling-2026-amendment-and-incoming-screen-20261214.json';
import type {MinnesotaInputObservation} from './minnesota-input-preview';

const roll=research.rolls.find(r=>r.amendment==='S4760A12')!;
const eventKey='302:SF4760:2026-04-30:6295:3';
const verified='2026-12-19T03:08:30.000Z';
const journalSha='e3ccca792a6b2902b92853aeb6822be5f718be994218767f5e4fce5083ece9bc';
const detailSha='6fd412cf33d3956b8b1072a14ce416018564cf51159a2bba229e6ae86461588a';
const rosterSha='882d9db8d1f04a3a3b454cfa938d321e00676f1f7cf41d230cafc81d7a6cd49d';

const bindingSql=`
SELECT b.id::text AS "billId",m.id::text AS "memberId",
 GREATEST(b.created_at,m.created_at)::text AS "boundAt"
FROM jurisdictions j JOIN legislative_sessions s ON s.jurisdiction_id=j.id AND s.slug='2025-2026'
JOIN chambers h ON h.jurisdiction_id=j.id AND h.slug='house'
JOIN chambers origin ON origin.jurisdiction_id=j.id AND origin.slug='senate'
JOIN bills b ON b.session_id=s.id AND b.identifier='SF4760' AND b.originating_chamber_id=origin.id
JOIN legislators l ON l.jurisdiction_id=j.id AND l.id=$1::uuid AND l.external_key='lrl:'||$2
JOIN memberships m ON m.legislator_id=l.id AND m.session_id=s.id AND m.chamber_id=h.id
 AND m.starts_on<='2026-04-30'::date AND (m.ends_on IS NULL OR m.ends_on>='2026-04-30'::date)
WHERE j.slug='us-mn' LIMIT 2`;

const candidateSql=`
SELECT v.external_key AS "eventKey",v.is_passage AS "passage",v.vote_kind AS "kind",
 v.bill_id::text AS "billId",v.occurred_on::text AS "day",v.journal_page::text AS "page",
 v.amendment_ref AS "amendment",v.yea_count AS "yeas",v.nay_count AS "nays",
 sd.source_url AS "url",sd.source_kind AS "sourceKind",
 GREATEST(v.created_at,sd.fetched_at,
  (SELECT max(mv.created_at) FROM member_votes mv WHERE mv.vote_event_id=v.id))::text AS "knownAt",
 (SELECT array_agg(jsonb_build_object('id',mv.id::text,'memberId',mv.membership_id::text,'name',mv.source_member_name,'choice',mv.choice))
  FROM member_votes mv WHERE mv.vote_event_id=v.id) AS "choices"
FROM jurisdictions j JOIN legislative_sessions s ON s.jurisdiction_id=j.id AND s.slug='2025-2026'
JOIN chambers h ON h.jurisdiction_id=j.id AND h.slug='house'
JOIN vote_events v ON v.session_id=s.id AND v.chamber_id=h.id
JOIN source_documents sd ON sd.id=v.source_document_id AND sd.jurisdiction_id=j.id
WHERE j.slug='us-mn' AND (v.external_key=$2 OR (
 v.occurred_on='2026-04-30'::date AND v.bill_id=$1::uuid AND
 (upper(v.amendment_ref)='S4760A12' OR v.journal_page::text='6295' OR (v.yea_count=72 AND v.nay_count=59))
)) LIMIT 2`;

type Binding={billId:string;memberId:string;boundAt:string};
type Named={id:string;memberId:string|null;name:string;choice:string};
type Candidate={eventKey:string;passage:boolean|null;kind:string;billId:string|null;day:string;page:string|null;
 amendment:string|null;yeas:number;nays:number;url:string;sourceKind:string;knownAt:string;choices:Named[]|null};
const name=(x:string)=>x.trim().replace(/^Spk\. /,'').replace(/[’‘]/g,"'").normalize('NFC');
const fingerprint=(names:readonly {name:string;choice:string}[])=>names.map(x=>name(x.name)+':'+x.choice).sort().join('\n');
const published=fingerprint(roll.namedChoices.map(x=>({name:x.printedName,choice:x.choice})));
const sameDetail=(url:string)=>{
 try{
  const u=new URL(url);
  return u.origin==='https://www.house.mn.gov'&&u.pathname.toLowerCase()==='/votes/details'&&!u.hash&&
   u.searchParams.size===2&&u.searchParams.get('BillNumber')==='SF4760'&&u.searchParams.get('SessionKey')==='302';
 }catch{return false;}
};

/** Keep the original amendment scope on the existing vote where possible. Do
 * not duplicate a canonical choice or conflate the adjacent motions/passage.
 * A separate source-only row is allowed only after a unique House membership,
 * exact Senate-origin parent, and a bounded collision check. */
export async function enrichMinnesotaSf4760A12Input(client:Pick<PoolClient,'query'>,target:{
 lrlId:string;legislatorId:string;cutoff:string;
},observations:MinnesotaInputObservation[]):Promise<MinnesotaInputObservation[]>{
 const choices=roll.namedChoices.filter(o=>o.lrlId===target.lrlId);
 const cutoff=Date.parse(target.cutoff);
 if(!choices.length||!Number.isFinite(cutoff)||cutoff<=Date.parse(verified))return observations;
 if(choices.length!==1||roll.namedChoices.length!==131||new Set(roll.namedChoices.map(x=>name(x.printedName))).size!==131||
   roll.namedChoices.filter(x=>x.choice==='yea').length!==72||roll.namedChoices.filter(x=>x.choice==='nay').length!==59)
  throw new Error('Invalid SF4760 A12 original named roll receipt');
 const who=choices[0];
 const binding=await client.query<Binding>(bindingSql,[target.legislatorId,target.lrlId]);
 if(binding.rows.length!==1)return observations;
 const bound=binding.rows[0];
 const {rows}=await client.query<Candidate>(candidateSql,[bound.billId,eventKey]);
 const time=[Date.parse(verified),Date.parse(bound.boundAt)];
 if(rows.length>1)return observations;
 let existing:MinnesotaInputObservation|undefined;
 if(rows.length){
  const row=rows[0];
  if(row.eventKey!==eventKey||row.billId!==bound.billId||row.day!==roll.date||row.page!=='6295'||
    row.yeas!==72||row.nays!==59||row.passage===true||!['other','amendment'].includes(row.kind)||
    (row.amendment!==null&&row.amendment!=='S4760A12')||row.sourceKind!=='house_vote_detail'||!sameDetail(row.url)||
    !row.choices||fingerprint(row.choices)!==published)return observations;
  const matching=row.choices.filter(v=>name(v.name)===name(who.printedName)&&v.choice===who.choice);
  if(matching.length!==1||matching[0].memberId!==null&&matching[0].memberId!==bound.memberId||
    row.choices.some(v=>v.memberId===bound.memberId&&v.id!==matching[0].id))return observations;
  time.push(Date.parse(row.knownAt));
  if(matching[0].memberId!==null){
   const prior=observations.filter(o=>o.key==='vote:'+matching[0].id);
   if(prior.length!==1||prior[0].family!=='other_legislative_vote'||prior[0].choice!==who.choice||
      prior[0].proposalKey!==bound.billId||!prior[0].usableAfter)return observations;
   existing=prior[0];
   time.push(Date.parse(prior[0].usableAfter!));
  }
 }
 if(!time.every(Number.isFinite)||Math.max(...time)>=cutoff)return observations;
 const attached:MinnesotaInputObservation={
  key:existing?.key??'mn-house-official-amendment:'+eventKey+':'+target.lrlId,
  family:'other_legislative_vote',lrlId:target.lrlId,proposalKey:bound.billId,
  source:{url:roll.journalUrl!,sha256:journalSha,
   recordRef:'Official House Journal, printed pp. 6295–6296; House Voting System S4760A12',
   supportingOriginals:[{url:roll.sourceUrl,sha256:detailSha,pages:[]},{url:roll.identitySource!,sha256:rosterSha,pages:[]}]},
  question:'Adopt Greenman’s S4760A12, restricting covered prediction-market operations, advertising, and specified supporting services with exceptions',
  scope:'Substantive House floor amendment to SF4760, second engrossment as amended. Adopted 72–59. Not final passage, a vote on a separate bill, or a general position on other forms of gambling.',
  attribution:who.printedName+' as recorded by the House Voting System.',excerpt:null,choice:who.choice==='yea'?'yea':'nay',
  usableAfter:new Date(Math.max(...time)).toISOString(),
 };
 return existing?observations.map(o=>o===existing?attached:o):[...observations,attached];
}
