import type {PoolClient} from 'pg';
import type {MinnesotaInputObservation} from './minnesota-input-preview';
import feb03 from './data/minnesota-senate-journal-20250203-coauthors.json';
import sportsBetting from './data/minnesota-senate-sports-betting-journal-authorships.json';
import receipts from './data/minnesota-senate-authorship-receipts.json';
import gamblingReceipts from './data/minnesota-senate-gambling-authorship-receipts.json';
import gamblingReceiptsB from './data/minnesota-senate-gambling-authorship-receipts-b.json';
import gamblingReceiptsC from './data/minnesota-senate-gambling-authorship-receipts-c.json';

// Immutable projection of the twelve original Revisor XML bodies replayed through #1908.
// No backend IDs, private roster rows, or source XML travel through the preview.
const verifiedAt='2026-12-17T21:57:39.000Z';
const gamblingVerifiedAt='2026-12-17T22:47:22.000Z';
const entries=[
 ...receipts.flatMap(({authors,...source})=>authors.map(row=>({...source,...row,verifiedAt}))),
 ...gamblingReceipts.flatMap(({authors,...source})=>authors.map(row=>({...source,...row,verifiedAt:gamblingVerifiedAt}))),
 ...gamblingReceiptsB.flatMap(({authors,...source})=>authors.map(row=>({...source,...row,verifiedAt:'2026-12-17T23:21:52.000Z'}))),
 ...gamblingReceiptsC.flatMap(({authors,...source})=>authors.map(row=>({...source,...row,verifiedAt:'2026-12-17T23:45:29.000Z'})))
];
const coauthorMotions=[
  {lrlId:'15487',name:'Koran',session:'2021-2022',identifier:'SF2862',day:'2022-03-10',
   url:'https://www.mnsenate.gov/journals/2021-2022/20220310076.pdf',
   sha:'3319cd7bbcebaca4b19657eb6a99d2a8cf70ee9b03251b608513084e235cb431',recordRef:'Printed p. 5288 (PDF p. 20), motion prevailed'},
  {lrlId:'15558',name:'Duckworth',session:'2023-2024',identifier:'SF3803',day:'2024-04-02',
   url:'https://www.mnsenate.gov/journals/2023-2024/20240402097.pdf',
   sha:'d4ad839d3e1db0f1f39ea8076a0b6668a7652337c268232a7bd7c4774f403044',recordRef:'Printed p. 13340 (PDF p. 446), motion prevailed'},
  {lrlId:'15386',name:'Pratt',session:'2025-2026',identifier:'SF1124',day:'2025-02-13',
   url:'https://www.mnsenate.gov/journals/2025-2026/2025021300.pdf',
   sha:'e666e9d4e035de96b1045b0c30fef3a7d296df8b6839d5f5e34628ae3ee615de',recordRef:'Printed p. 393 (PDF p. 43), motion prevailed'},
  {lrlId:'15386',name:'Pratt',session:'2025-2026',identifier:'SF3152',day:'2025-05-05',
   url:'https://www.mnsenate.gov/journals/2025-2026/20250505030.pdf',
   sha:'398e76c9d62febe34a60bc4b6881a63961413c6069d4ee62540f9501647a069b',recordRef:'Printed p. 4443 (PDF p. 65), motion prevailed'}
].map(event=>({...event,kind:'coauthor-addition',detail:'added as coauthor by a successful motion',verifiedAt:'2026-12-17T23:47:40.000Z'}));
const feb03CoauthorMotions=feb03.actions.map(({lrlId,name,mover,identifier,pdfPage})=>({
  lrlId,name,identifier,session:feb03.session,day:feb03.day,url:feb03.url,sha:feb03.sha,verifiedAt:feb03.verifiedAt,
  kind:'coauthor-addition',
  detail:'added as coauthor by a successful motion',
  recordRef:'Printed p. '+(236+pdfPage)+' (PDF p. '+pdfPage+'), Senator '+mover+' moved; motion prevailed',
}));
const sportsBettingDated=sportsBetting.actions.flatMap(({people,page,pdfPage,mover,kind,...source})=>
  people.map(({lrlId,name},i)=>({...source,lrlId,name,kind,verifiedAt:sportsBetting.verifiedAt,
    detail:kind==='introduction'?'listed as introducer '+(i+1)+' of '+people.length:
      'added as coauthor by a successful motion',
    recordRef:'Printed p. '+page+' (PDF p. '+pdfPage+'), '+(mover?'Senator '+mover+' moved; motion prevailed':'recorded introduction')
  })));
const dated=[
  ...coauthorMotions,
  {verifiedAt:'2026-12-17T23:46:21.000Z',lrlId:'15503',name:'Morrison',session:'2023-2024',identifier:'SF187',
   day:'2023-01-12',kind:'introduction',detail:'listed as an original coauthor at introduction',
   url:'https://www.mnsenate.gov/journals/2023-2024/2023011207.pdf',
   sha:'471bd62dcc7a0e42559769ea4559897671b0ad410419a8d7a6680041c8574787',recordRef:'Printed p. 164 (PDF p. 4), introduction'},
  {verifiedAt:'2026-12-17T23:46:21.000Z',lrlId:'10013',name:'Anderson',session:'2025-2026',identifier:'SF623',
   day:'2025-01-27',kind:'introduction',detail:'listed as an original coauthor at introduction',
   url:'https://www.mnsenate.gov/journals/2025-2026/2025012700.pdf',
   sha:'26dae2f8b0d4aa6eab8be1a75e81055c2a1ba9ea66aec298e35c63d065139761',recordRef:'Printed p. 178 (PDF p. 10), introduction'},
  {verifiedAt:'2026-12-17T23:46:21.000Z',lrlId:'10013',name:'Anderson',session:'2025-2026',identifier:'SF3323',
   day:'2025-04-07',kind:'introduction',detail:'listed as an original coauthor at introduction',
   url:'https://www.mnsenate.gov/journals/2025-2026/20250407019.pdf',
   sha:'b665187fb71592901ab4f239df2face97401a697fa2eb4653a92580b25c1a532',recordRef:'Printed p. 1713 (PDF p. 355), introduction'},
  {verifiedAt:'2026-12-17T23:22:15.000Z',lrlId:'15480',name:'Eichorn',session:'2025-2026',identifier:'SF410',
   day:'2025-01-21',kind:'introduction',detail:'sole listed author at introduction',
   url:'https://www.mnsenate.gov/journals/2025-2026/2025012100.pdf',
   sha:'09341458eccbec3689ad9b5376d816704c0292b807c0b37443091fb930a2ca79',recordRef:'Printed p. 130 (PDF p. 24), introduction'},
  ...['15503','15375'].map((lrlId,i)=>({
    verifiedAt, lrlId, name:['Morrison','Dziedzic'][i], session:'2023-2024',identifier:'SF1',day:'2023-01-04', kind:'introduction',
    detail:'listed as an original coauthor at introduction',
    url:'https://www.mnsenate.gov/journals/2023-2024/2023010402.pdf',
    sha:'25deddcfec84597df9e3e4382cca907f7e19d78f7a6db9a93d27ab60dbfd096e',recordRef:'Printed p. 70 (PDF p. 62), introduction'
  })),
  ...['15486','15481'].map((lrlId,i)=>({
    verifiedAt, lrlId, name:['Klein','Frentz'][i],session:'2025-2026',identifier:'SF757',day:'2025-03-27',kind:'chief-transfer',
    detail:['changed from chief author to coauthor','changed from coauthor to chief author'][i],
    url:'https://www.mnsenate.gov/journals/2025-2026/20250327015.pdf',
    sha:'b242773db9e809d39664893fde9c179032976aa5213b36d49cff1f69e172da86',recordRef:'Printed p. 1113 (PDF p. 79), motion prevailed'
  })),
  ...feb03CoauthorMotions,
  ...sportsBettingDated
];

const xmlSql=`
SELECT p.session,p.identifier,p."printedName",p."authorOrder",p.role,
 p.url,p.sha,p.captured,a.id::text,b.id::text AS "billId",snap.id::text AS "sourceId",
 GREATEST(l.created_at,m.created_at,b.created_at,s.created_at)::text AS "identityKnown"
FROM jsonb_to_recordset($3::jsonb) p(session text,identifier text,"printedName" text,
   "authorOrder" integer,role text,url text,sha text,captured text)
JOIN jurisdictions j ON j.slug='us-mn'
JOIN legislative_sessions s ON s.jurisdiction_id=j.id AND s.slug=p.session
JOIN chambers c ON c.jurisdiction_id=j.id AND c.slug='senate'
JOIN bills b ON b.session_id=s.id AND b.originating_chamber_id=c.id AND b.identifier=p.identifier
JOIN legislators l ON l.id=$1::uuid AND l.jurisdiction_id=j.id AND l.external_key='lrl:'||$2
JOIN memberships m ON m.legislator_id=l.id AND m.session_id=s.id AND m.chamber_id=c.id
JOIN senate_bill_author_snapshots snap ON snap.bill_id=b.id AND snap.http_status=200
 AND snap.source_url=p.url AND snap.sha256::text=p.sha AND snap.fetched_at=p.captured::timestamptz
JOIN senate_bill_authors a ON a.snapshot_id=snap.id AND a.bill_id=b.id AND a.session_id=s.id
 AND a.membership_id=m.id AND a.chamber='senate' AND a.source='revisor_xml' AND a.removed_on IS NULL
 AND a.source_url=p.url AND a.name_raw=p."printedName" AND a.author_order=p."authorOrder" AND a.role=p.role
LIMIT $4`;

const datedSql=`
SELECT p.session,p.identifier,p.day,b.id::text AS "billId",
 GREATEST(l.created_at,m.created_at,b.created_at,s.created_at)::text AS "identityKnown"
FROM jsonb_to_recordset($3::jsonb) p(session text,identifier text,day text)
JOIN jurisdictions j ON j.slug='us-mn'
JOIN legislative_sessions s ON s.jurisdiction_id=j.id AND s.slug=p.session
JOIN chambers c ON c.jurisdiction_id=j.id AND c.slug='senate'
JOIN bills b ON b.session_id=s.id AND b.originating_chamber_id=c.id AND b.identifier=p.identifier
JOIN legislators l ON l.id=$1::uuid AND l.jurisdiction_id=j.id AND l.external_key='lrl:'||$2
JOIN memberships m ON m.legislator_id=l.id AND m.session_id=s.id AND m.chamber_id=c.id
 AND m.starts_on<=p.day::date AND m.ends_on>=p.day::date
LIMIT $4`;

type Bound={session:string;identifier:string;billId:string;identityKnown:string};
type XmlBound=Bound & {id:string;sourceId:string;url:string;sha:string;captured:string;printedName:string;authorOrder:number;role:string};
const usability=(...dates:string[])=>{
 const ts=[verifiedAt,...dates].map(Date.parse);
 return ts.every(Number.isFinite)?new Date(Math.max(...ts)).toISOString():null;
};
const slot=(p:{session:string;identifier:string})=>p.session+':'+p.identifier;
const xmlKey=(p:{session:string;identifier:string;authorOrder:number})=>slot(p)+':'+p.authorOrder;
function uniqueRows<T>(rows:T[],key:(row:T)=>string,max:number) {
 if(rows.length>max) throw new Error('Minnesota authorship receipt lookups exceeded their reviewed bounds');
 const grouped=new Map<string,T[]>();
 for(const row of rows) grouped.set(key(row),[...(grouped.get(key(row))??[]),row]);
 return new Map([...grouped].filter(([,group])=>group.length===1).map(([k,group])=>[k,group[0]]));
}
export async function readMinnesotaSenateAuthorshipReceipts(client:Pick<PoolClient,'query'>,target:{lrlId:string;legislatorId:string}){
 const xml=entries.filter(e=>e.lrlId===target.lrlId), journal=dated.filter(e=>e.lrlId===target.lrlId);
 if(xml.length>12||journal.length>6) throw new Error('Minnesota authorship receipt batch exceeded its per-member bounds');
 const out:MinnesotaInputObservation[]=[];
 if(xml.length){
  const {rows}=await client.query<XmlBound>(xmlSql,[target.legislatorId,target.lrlId,JSON.stringify(xml),xml.length+1]);
  const index=uniqueRows(rows,xmlKey,xml.length);
  for(const receipt of xml){
   const r=index.get(xmlKey(receipt));
   if(!r||r.sha!==receipt.sha||r.url!==receipt.url||r.captured!==receipt.captured||r.role!==receipt.role||
      r.printedName!==receipt.printedName)continue;
   const usableAfter=usability(receipt.captured,r.identityKnown,receipt.verifiedAt);
   if(!usableAfter)continue;
   out.push({key:'author:'+r.id,family:'bill_authorship',lrlId:target.lrlId,proposalKey:r.billId,
    source:{url:receipt.url,sha256:receipt.sha,recordRef:'Revisor XML snapshot '+r.sourceId+'; Senate author order '+receipt.authorOrder},
    question:receipt.identifier+': '+(receipt.role==='chief'?'chief-author listing':'coauthor listing'),excerpt:null,choice:null,
    attribution:receipt.printedName+' (Revisor Senate author list)',
    scope:'Exactly as listed in the retained Revisor XML. No introduction-date role, vote, policy position, or precise bill edition inferred.',usableAfter});
  }
 }
 if(journal.length){
  const {rows}=await client.query<Bound & {day:string}>(datedSql,[target.legislatorId,target.lrlId,JSON.stringify(journal),journal.length+1]);
  const dayKey=(r:Bound & {day:string})=>slot(r)+':'+r.day;
  const index=uniqueRows(rows,dayKey,journal.length);
  for(const receipt of journal){
   const r=index.get(slot(receipt)+':'+receipt.day);
   if(!r)continue;
   const usableAfter=usability(r.identityKnown,receipt.day+'T23:59:59.999Z',receipt.verifiedAt);
   if(!usableAfter)continue;
   out.push({key:'author-journal:'+slot(receipt)+':'+receipt.day+':'+target.lrlId,family:'bill_authorship',
    lrlId:target.lrlId,proposalKey:r.billId,source:{url:receipt.url,sha256:receipt.sha,recordRef:receipt.recordRef},
    question:receipt.identifier+': '+receipt.detail,excerpt:null,choice:null,attribution:receipt.name+' (Minnesota Senate Journal)',
    scope:'Official authorship '+(receipt.kind==='introduction'?'at introduction':receipt.kind==='coauthor-addition'?'addition by recorded motion':'role transfer, not a new sign-on')+
     ' on '+receipt.day+'; not a named vote, policy position, or evidence of the bill text then in effect.',usableAfter});
  }
 }
 return out;
}
