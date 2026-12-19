import type {PoolClient} from 'pg';
import type {MinnesotaInputObservation} from './minnesota-input-preview';

const bindingSql=`
SELECT b.id::text AS "billId",m.id::text AS "memberId",
 GREATEST(b.created_at,m.created_at)::text AS "boundAt"
FROM jurisdictions j JOIN legislative_sessions s ON s.jurisdiction_id=j.id AND s.slug=$3
JOIN chambers h ON h.jurisdiction_id=j.id AND h.slug='house'
JOIN chambers origin ON origin.jurisdiction_id=j.id AND origin.slug=$5
JOIN bills b ON b.session_id=s.id AND b.identifier=$4 AND b.originating_chamber_id=origin.id
JOIN legislators l ON l.jurisdiction_id=j.id AND l.id=$1::uuid AND l.external_key='lrl:'||$2
JOIN memberships m ON m.legislator_id=l.id AND m.session_id=s.id AND m.chamber_id=h.id
 AND m.starts_on<=$6::date AND (m.ends_on IS NULL OR m.ends_on>=$6::date)
WHERE j.slug='us-mn' LIMIT 2`;

const candidateSql=`
SELECT v.id::text AS "eventId",sd.id::text AS "sourceId",sd.content_sha256 AS "sourceSha",
 v.motion_text AS "motion",v.external_key AS "eventKey",v.is_passage AS "passage",v.vote_kind AS "kind",
 v.bill_id::text AS "billId",v.occurred_on::text AS "day",v.journal_page::text AS "page",
 v.amendment_ref AS "amendment",v.yea_count AS "yeas",v.nay_count AS "nays",
 sd.source_url AS "url",sd.source_kind AS "sourceKind",
 GREATEST(v.created_at,sd.fetched_at,
  (SELECT max(mv.created_at) FROM member_votes mv WHERE mv.vote_event_id=v.id))::text AS "knownAt",
 (SELECT array_agg(jsonb_build_object('id',mv.id::text,'memberId',mv.membership_id::text,'name',mv.source_member_name,'choice',mv.choice))
  FROM member_votes mv WHERE mv.vote_event_id=v.id) AS "choices"
FROM jurisdictions j JOIN legislative_sessions s ON s.jurisdiction_id=j.id AND s.slug=$3
JOIN chambers h ON h.jurisdiction_id=j.id AND h.slug='house'
JOIN vote_events v ON v.session_id=s.id AND v.chamber_id=h.id
JOIN source_documents sd ON sd.id=v.source_document_id AND sd.jurisdiction_id=j.id
WHERE j.slug='us-mn' AND (v.external_key=$2 OR (
 v.occurred_on=$4::date AND v.bill_id=$1::uuid AND
 (upper(v.amendment_ref)=$5 OR v.journal_page::text=$6 OR (v.yea_count=$7::int AND v.nay_count=$8::int))
 ) OR v.id::text=$9) LIMIT 2`;

type Binding={billId:string;memberId:string;boundAt:string};
type Named={id:string;memberId:string|null;name:string;choice:string};
type Candidate={eventId:string;sourceId:string;sourceSha:string;motion:string;eventKey:string;passage:boolean;kind:string;billId:string|null;day:string;page:string|null;
 amendment:string|null;yeas:number;nays:number;url:string;sourceKind:string;knownAt:string;choices:Named[]|null};
type Roll={
 bill:string;origin:'house'|'senate';session:string;nativeKey:string;eventKey:string;
 kind:'final_passage'|'other_legislative_vote';day:string;page:string;amendment:string|null;
 count:[number,number];verified:string;
 named:readonly {printedName:string;choice:string;lrlId:string|null}[];
 source:MinnesotaInputObservation['source'];question:string;scope:string;
 journalAlias?:{eventId:string;sourceId:string;sha256:string;motion:string};
};
const name=(x:string)=>x.trim().replace(/^Spk\. /,'').replace(/[’‘]/g,"'").normalize('NFC');
const fingerprint=(names:readonly {name:string;choice:string}[])=>names.map(x=>name(x.name)+':'+x.choice).sort().join('\n');
const sameDetail=(url:string,bill:string,nativeKey:string)=>{
 try{
  const u=new URL(url);
  return u.origin==='https://www.house.mn.gov'&&u.pathname.toLowerCase()==='/votes/details'&&!u.hash&&
   u.searchParams.size===2&&u.searchParams.get('BillNumber')===bill&&u.searchParams.get('SessionKey')===nativeKey;
 }catch{return false;}
};

/** Keep the published question and source on the existing vote key when
 * possible. A source-only row requires a unique historical House membership,
 * exact same-session parent, and a full check for stored roll collisions. */
export function readMinnesotaNamedHouseFloorInput(roll:Roll){
 const [yeas,nays]=roll.count;
 const passage=roll.kind==='final_passage';
 const published=fingerprint(roll.named.map(x=>({name:x.printedName,choice:x.choice})));
 return async(client:Pick<PoolClient,'query'>,target:{lrlId:string;legislatorId:string;cutoff:string},
  observations:MinnesotaInputObservation[]):Promise<MinnesotaInputObservation[]>=>{
  const choices=roll.named.filter(o=>o.lrlId===target.lrlId);
  const cutoff=Date.parse(target.cutoff);
  if(!choices.length||!Number.isFinite(cutoff)||cutoff<=Date.parse(roll.verified))return observations;
  if(choices.length!==1||roll.named.length!==yeas+nays||new Set(roll.named.map(x=>name(x.printedName))).size!==yeas+nays||
    roll.named.filter(x=>x.choice==='yea').length!==yeas||roll.named.filter(x=>x.choice==='nay').length!==nays||
    passage!==!roll.amendment)throw new Error('Invalid Minnesota House original named roll receipt');
  const who=choices[0];
  const binding=await client.query<Binding>(bindingSql,[target.legislatorId,target.lrlId,roll.session,roll.bill,roll.origin,roll.day]);
  if(binding.rows.length!==1)return observations;
  const bound=binding.rows[0];
  const {rows}=await client.query<Candidate>(candidateSql,
    [bound.billId,roll.eventKey,roll.session,roll.day,roll.amendment,roll.page,yeas,nays,roll.journalAlias?.eventId??null]);
  const time=[Date.parse(roll.verified),Date.parse(bound.boundAt)];
  if(rows.length>1)return observations;
  let existing:MinnesotaInputObservation|undefined;
  if(rows.length){
   const row=rows[0];
   const detail=row.eventKey===roll.eventKey&&row.page===roll.page&&row.sourceKind==='house_vote_detail'&&
    sameDetail(row.url,roll.bill,roll.nativeKey);
   // One previously read-back journal alias. Do not generalize from the date,
   // duplicate 64–64 totals, or generic calendar wording.
   const a=roll.journalAlias;
   const alias=!!a&&row.eventId===a.eventId&&row.sourceId===a.sourceId&&row.sourceSha===a.sha256&&
    row.sourceKind==='house_journal'&&row.url===roll.source.url&&row.motion===a.motion;
   if((!detail&&!alias)||row.billId!==bound.billId||row.day!==roll.day||
     row.yeas!==yeas||row.nays!==nays||row.passage!==passage||
     !(passage?['passage']:['other','amendment']).includes(row.kind)||
     (!alias&&row.amendment!==null&&row.amendment.toUpperCase()!==roll.amendment)||
     !row.choices||fingerprint(row.choices)!==published)return observations;
   const matching=row.choices.filter(v=>name(v.name)===name(who.printedName)&&v.choice===who.choice);
   if(matching.length!==1||(matching[0].memberId!==null&&matching[0].memberId!==bound.memberId)||
     row.choices.some(v=>v.memberId===bound.memberId&&v.id!==matching[0].id))return observations;
   time.push(Date.parse(row.knownAt));
   if(matching[0].memberId!==null){
    const prior=observations.filter(o=>o.key==='vote:'+matching[0].id);
    if(prior.length!==1||prior[0].family!==roll.kind||prior[0].choice!==who.choice||
       prior[0].proposalKey!==bound.billId||!prior[0].usableAfter)return observations;
    existing=prior[0];
    time.push(Date.parse(prior[0].usableAfter!));
   }
  }
  if(!time.every(Number.isFinite)||Math.max(...time)>=cutoff)return observations;
  const attached:MinnesotaInputObservation={
   key:existing?.key??(passage?'mn-house-official-passage:':'mn-house-official-amendment:')+roll.eventKey+':'+target.lrlId,
   family:roll.kind,lrlId:target.lrlId,proposalKey:bound.billId,source:roll.source,
   question:roll.question,scope:roll.scope,
   attribution:who.printedName+' as recorded by the House Voting System.',excerpt:null,choice:who.choice==='yea'?'yea':'nay',
   usableAfter:new Date(Math.max(...time)).toISOString(),
  };
  return existing?observations.map(o=>o===existing?attached:o):[...observations,attached];
 };
}
