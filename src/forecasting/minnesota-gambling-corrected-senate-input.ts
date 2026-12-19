import type {PoolClient} from 'pg';
import type {MinnesotaInputObservation} from './minnesota-input-preview';
import receipts from './data/minnesota-gambling-corrected-senate-rolls.json';

const verified='2026-12-19T02:59:00.000Z';
const exactRows=`
SELECT p.ref, v.external_key AS "eventKey", v.occurred_on::text AS day,
  v.yea_count AS yeas,v.nay_count AS nays,
  stored.identifier AS "storedBill", target.id::text AS "targetId",
  x.id::text AS "choiceId", x.choice AS "choice",
  source.source_url AS "sourceUrl",
  GREATEST(v.created_at,x.created_at,target.created_at,member.created_at)::text AS "knownAt",
  (SELECT array_agg(l.external_key||':'||mv.choice)
   FROM member_votes mv JOIN memberships m ON m.id=mv.membership_id AND m.session_id=v.session_id AND m.chamber_id=v.chamber_id
   JOIN legislators l ON l.id=m.legislator_id AND l.jurisdiction_id=j.id
   WHERE mv.vote_event_id=v.id AND mv.choice IN ('yea','nay')) AS choices
FROM jsonb_to_recordset($3::jsonb) p(ref text, "eventKey" text, "sessionSlug" text, "targetBill" text)
JOIN jurisdictions j ON j.slug='us-mn'
JOIN legislative_sessions s ON s.jurisdiction_id=j.id AND s.slug=p."sessionSlug"
JOIN chambers ch ON ch.jurisdiction_id=j.id AND ch.slug='senate'
JOIN vote_events v ON v.session_id=s.id AND v.chamber_id=ch.id AND v.external_key=p."eventKey"
JOIN source_documents source ON source.id=v.source_document_id AND source.jurisdiction_id=j.id
JOIN legislators legislator ON legislator.id::text=$1 AND legislator.external_key='lrl:'||$2 AND legislator.jurisdiction_id=j.id
JOIN memberships member ON member.session_id=s.id AND member.chamber_id=ch.id AND member.legislator_id=legislator.id
 AND member.starts_on<=v.occurred_on AND (member.ends_on IS NULL OR member.ends_on>=v.occurred_on)
JOIN member_votes x ON x.membership_id=member.id AND x.vote_event_id=v.id
LEFT JOIN bills stored ON stored.id=v.bill_id AND stored.session_id=s.id
LEFT JOIN bills target ON target.session_id=s.id AND target.originating_chamber_id=ch.id AND target.identifier=p."targetBill"
LIMIT 9`;

type Readback={ref:string;eventKey:string;day:string;yeas:number;nays:number;storedBill:string|null;targetId:string|null;
 choiceId:string;choice:string;knownAt:string|null;sourceUrl:string;choices:string[]|null};
const officialPath=(u:string)=>{
 try{const p=new URL(u);return p.protocol==='https:'&&['www.senate.mn','www.mnsenate.gov'].includes(p.hostname)?p.pathname:'';}
 catch{return '';}
};
const sameOriginal=(reported:string,pin:string)=>{
 const p=officialPath(reported),q=officialPath(pin);
 return !!p&&(p===q||(q.endsWith('/20250423023.pdf')&&p===q.replace('/20250423023.pdf','/20250423.pdf')));
};

/** Preview-only original ballot overlay. No choice or stored event is written.
 * The separate Governor-escort resolution must never retain an SF3414 association. */
export async function enrichMinnesotaGamblingCorrectedSenateInput(client:Pick<PoolClient,'query'>,input:{
 lrlId:string;legislatorId:string;cutoff:string;
},observations:MinnesotaInputObservation[]){
 const selected=receipts.filter(r=>(r.yea.includes(input.lrlId)||r.nay.includes(input.lrlId))&&
  observations.some(o=>o.key.startsWith('vote:')&&sameOriginal(o.source.url,r.source.sourceUrl)));
 if(!selected.length)return observations;
 const {rows}=await client.query<Readback>(exactRows,[input.legislatorId,input.lrlId,JSON.stringify(selected.map(
  ({ref,eventKey,sessionSlug,targetBill})=>({ref,eventKey,sessionSlug,targetBill})))]);
 const out=[...observations];
 for(const r of selected){
  const found=rows.filter(row=>row.ref===r.ref&&row.eventKey===r.eventKey);
  if(!found.length)continue;
  const positions=out.flatMap((o,i)=>found.some(x=>o.key==='vote:'+x.choiceId)?[i]:[]);
  if(!positions.length)continue;
  const isResolution=r.ref==='V13';
  const [i]=positions, o=out[i], x=found[0];
  const times=[verified,x.knownAt??'',o.usableAfter??''].map(Date.parse);
  const timing=times.every(Number.isFinite)&&Math.max(...times)<Date.parse(input.cutoff);
  if(!timing&&!isResolution&&found.length===1&&positions.length===1)continue;
  const exact=[...r.yea.map(p=>'lrl:'+p+':yea'),...r.nay.map(p=>'lrl:'+p+':nay')].sort();
  const choice=r.yea.includes(input.lrlId)?'yea':'nay';
  if(found.length!==1||positions.length!==1||!timing||!x.targetId||x.day!==r.date||x.yeas!==r.yeas||x.nays!==r.nays||
     ![r.storedBill,r.targetBill].includes(x.storedBill??'')||!sameOriginal(x.sourceUrl,r.source.sourceUrl)||
     !x.choices||JSON.stringify([...x.choices].sort())!==JSON.stringify(exact)||x.choice!==choice||o.choice!==choice){
   for(const at of positions)out[at]={...out[at],proposalKey:null,hold:timing?'source_conflict':'public_timing_unproved'};
   continue;
  }
  const scope=isResolution?'Separate administrative Senate resolution. It is not a vote on SF3414 or gambling policy.':
   r.ref==='V11'?'Named Senate repassage of the amended SF2219 package. No isolated policy-clause vote or as-voted edition is inferred.':
   'Named procedural Senate motion. It does not establish final bill passage or individual policy position.';
  out[i]={...o,family:r.ref==='V11'?'final_passage':'other_legislative_vote',proposalKey:x.targetId,question:r.question,scope,
   source:{url:r.source.sourceUrl,sha256:r.source.sha256,recordRef:'Official Senate journal, printed p. '+r.pages.join('–')+'; '+r.ref},
   usableAfter:new Date(Math.max(...times)).toISOString(),hold:undefined};
 }
 return out;
}
