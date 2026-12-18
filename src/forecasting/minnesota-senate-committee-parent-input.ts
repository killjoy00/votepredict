import {createHash} from 'node:crypto';
import type {PoolClient} from 'pg';
import type {MinnesotaInputObservation} from './minnesota-input-preview';
import additionalOriginals from './data/minnesota-senate-committee-additional-parent-receipts.json';
import health2023 from './data/minnesota-senate-hhs-2023-parent-receipts.json';

const verifiedAt='2026-12-18T00:57:00.000Z';
const receipts=[
  ...health2023,
  ...additionalOriginals,
  {bill:'SF1402',session:'2025-2026',day:'2025-02-26',
   url:'https://www.lrl.mn.gov/archive/minutes/senate/2025/health/20250226/Health_20250226_MINUTES.pdf',
   sha:'a186ce95ccbab5a997772aa2d1e390c71c32b23fda2d60e777d26513b6340c69',
   motionSha:'dc4e3ae65f715f7c9ee74fa94cb92a0eb944948dc2fdbbc8c5276d68f89de1b2',
   recordRef:'Official HHS minutes, PDF pp. 1–2, agenda item 1, 5–4 referral roll',
   question:'Recommend passage of SF1402 as amended and re-refer it to Taxes',
   scope:'Committee recommendation and referral on SF1402 as amended, not chamber passage or adoption of A3. Hoffman was absent.',
   yea:['15525','15557','15545','15389','15578'],nay:['15587','10002','15487','15493']},
  {bill:'SF2669',session:'2025-2026',day:'2025-04-10',
   url:'https://www.lrl.mn.gov/archive/minutes/senate/2025/health/20250410/Health_20250410_MINUTES.pdf',
   sha:'d8ccf2df9737f102e7ad3fe7869eff5f1dce266c05c5cd6628b267d1033a25db',
   motionSha:'a2b8b93f0412505d1fa0ee3234e53acbabc6d573613e05b2ce40584377e57215',
   recordRef:'Official HHS minutes, PDF p. 3, agenda item 1, A36 adopted 6–4',
   question:'Adopt the A36 amendment to SF2669',
   scope:'Named committee A36 amendment vote, not passage of SF2669 or proof of the exact as-voted bill text.',
   yea:['15587','10002','15381','15487','15493','15578'],nay:['15525','15557','15545','15389']}
] as const;
const maxParentProofs=new Set(receipts.map(r=>r.session+':'+r.bill)).size;
const billSql=`
SELECT p.session,p.bill,b.id::text AS id,b.created_at::text AS "createdAt"
FROM jsonb_to_recordset($1::jsonb) p(session text,bill text)
JOIN jurisdictions j ON j.slug='us-mn'
JOIN legislative_sessions s ON s.jurisdiction_id=j.id AND s.slug=p.session
JOIN chambers c ON c.jurisdiction_id=j.id AND c.slug='senate'
JOIN bills b ON b.session_id=s.id AND b.originating_chamber_id=c.id AND b.identifier=p.bill
LIMIT ${maxParentProofs+1}`;

type ChoiceInput={event_day:string|null;question:string|null};

// This already-linked legacy row names the next agenda bill. The archive's
// immediately following recommendation still calls the parent SF4113.
const a41Correction = {
  "currentMislinkedBill": "SF4198",
  "bill": "SF4113",
  "session": "2021-2022",
  "day": "2022-04-19",
  "url": "https://www.lrl.mn.gov/archive/minutes/senate/2022/Fin/20220419/Fin_20220419_minutes.pdf",
  "sha": "c45bfe7178365afdf37e9d633b1754dc135dbcea3aa466b81d39b3a024a16544",
  "motionSha": "eb72768c962e528949551208c4063cf61341b78df528d17d9f3e73ab465e93c4",
  "recordRef": "Official Finance minutes, PDF p. 2, A41 failed 4–5 before SF4113 recommendation and before the SF4198 agenda item",
  "question": "Adopt López Franzen’s A41 amendment on SF4113",
  "scope": "Named committee amendment vote on SF4113, not a chamber vote or evidence on SF4198.",
  "yea": [
    "15317",
    "10403",
    "15379",
    "15384"
  ],
  "nay": [
    "15239",
    "15386",
    "15485",
    "15302",
    "15322"
  ],
  "verifiedAt": "2026-12-18T02:17:00.000Z"
} as const;

async function correctMinnesotaCommitteeParentInput(client:Pick<PoolClient,'query'>,lrlId:string,
 observations:MinnesotaInputObservation[],sourceRows:ChoiceInput[]){
 const proof=a41Correction;
 const matches=observations.flatMap((o,i)=>
  o.family==='other_legislative_vote'&&o.lrlId===lrlId&&o.source.url===proof.url&&o.source.sha256===proof.sha&&
  sourceRows[i].event_day===proof.day&&sourceRows[i].question&&
  createHash('sha256').update(sourceRows[i].question!,'utf8').digest('hex')===proof.motionSha?[i]:[]);
 if(!matches.length)return observations;
 const held=observations.map((o,i):MinnesotaInputObservation=>matches.includes(i)?
  {...o,proposalKey:null,hold:'source_conflict'}:o);
 if(matches.length!==1)return held;
 const [i]=matches;
 const cur=observations[i];
 if(!cur.choice||!(proof[cur.choice] as readonly string[]).includes(lrlId)||!cur.usableAfter||cur.hold||!cur.proposalKey)return held;
 const expected=[proof.currentMislinkedBill,proof.bill].map(bill=>({session:proof.session,bill}));
 const {rows}=await client.query<{session:string;bill:string;id:string;createdAt:string}>(billSql,[JSON.stringify(expected)]);
 const old=rows.filter(r=>r.session===proof.session&&r.bill===proof.currentMislinkedBill&&r.id);
 const corrected=rows.filter(r=>r.session===proof.session&&r.bill===proof.bill&&r.id);
 if(rows.length!==2||old.length!==1||corrected.length!==1||old[0].id===corrected[0].id||
    ![old[0].id,corrected[0].id].includes(cur.proposalKey))return held;
 const times=[cur.usableAfter,old[0].createdAt,corrected[0].createdAt,proof.verifiedAt].map(Date.parse);
 if(!times.every(Number.isFinite))return held;
 held[i]={...cur,proposalKey:corrected[0].id,source:{...cur.source,recordRef:proof.recordRef},
  question:proof.question,scope:proof.scope,usableAfter:new Date(Math.max(...times)).toISOString()};
 return held;
}

export async function bindMinnesotaSenateCommitteeParentInput(client:Pick<PoolClient,'query'>,lrlId:string,
 observations:MinnesotaInputObservation[],sourceRows:ChoiceInput[]){
 if(observations.length!==sourceRows.length)throw new Error('Committee original input source index length mismatch');
 observations=await correctMinnesotaCommitteeParentInput(client,lrlId,observations,sourceRows);
 const matched=observations.flatMap((o,i)=>{
  const row=sourceRows[i];
  if(o.family!=='other_legislative_vote'||o.lrlId!==lrlId||o.proposalKey!==null||
    o.hold!=='identity_or_question_unproved'||!o.usableAfter||!o.choice||!row.question)return [];
  if(!receipts.some(p=>p.day===row.event_day&&p.url===o.source.url&&p.sha===o.source.sha256))return [];
  const motionSha=createHash('sha256').update(row.question,'utf8').digest('hex');
  const r=receipts.find(p=>p.day===row.event_day&&p.motionSha===motionSha&&p.url===o.source.url&&p.sha===o.source.sha256);
  if(!r||!(r[o.choice] as readonly string[]).includes(lrlId))return [];
  return [{i,r}];
 });
 if(!matched.length)return observations;
 const proofKey=(r:{session:string;bill:string})=>r.session+':'+r.bill;
 const uniqueProofs=new Map(matched.map(({r})=>[proofKey(r),{session:r.session,bill:r.bill}]));
 if(uniqueProofs.size>maxParentProofs||matched.length>receipts.length)return observations;
 const duplicates=new Map<string,number>();
 for(const {r} of matched)duplicates.set(r.motionSha,(duplicates.get(r.motionSha)??0)+1);
 const {rows}=await client.query<{session:string;bill:string;id:string;createdAt:string}>(billSql,[
  JSON.stringify([...uniqueProofs.values()])]);
 if(rows.length>uniqueProofs.size)return observations;
 const result=observations.slice();
 for(const {i,r} of matched){
  if(duplicates.get(r.motionSha)!==1)continue;
  const bills=rows.filter(b=>b.session===r.session&&b.bill===r.bill&&b.id);
  if(bills.length!==1)continue;
  const [b]=bills, o=observations[i];
  if(observations.some((other,j)=>j!==i&&other.proposalKey===b.id&&other.source.url===r.url&&other.source.sha256===r.sha&&
    sourceRows[j].event_day===r.day&&sourceRows[j].question===sourceRows[i].question))continue;
  const times=[o.usableAfter!,b.createdAt,'verifiedAt' in r?r.verifiedAt:verifiedAt].map(Date.parse);
  if(!times.every(Number.isFinite))continue;
  result[i]={...o,proposalKey:b.id,source:{...o.source,recordRef:r.recordRef},question:r.question,scope:r.scope,
    usableAfter:new Date(Math.max(...times)).toISOString(),hold:undefined};
 }
 return result;
}
