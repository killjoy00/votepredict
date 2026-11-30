import {isDeepStrictEqual} from 'node:util';
import {ROSTER_SHA,type ProjectedMember} from './preseason-preview';

/** The original responses were NOT retained. These are staged digest-backed
 * receipts, separate from canonical or exact-original-reviewed votes. */
const prefix='application/vnd.votepredict.2027-preseason-historical-vote-';
export const HISTORICAL_TYPES={review:prefix+'review+json',document:prefix+'document+json',pilot:prefix+'pilot+json'} as const;
const batches=[
  {batch:'2026-11-26-incoming-historical-votes-v1',manifest:'321117dae46cf6b08e5d546eb4e59328c657f6f0b3f7b536ccae9728e7503e29',commit:'cbf2c9cd6ac6062d07f50c05706f3d988868a3be',run:'45934541467',job:'140294611235'},
  {batch:'2026-11-26-incoming-historical-votes-v2',manifest:'1934d630f55853998cb374e2de358845e5ab09feadbd01ab74642a5889bf3961',commit:'1f437cdc59434f5eae1bf7f3364289a77676c233',run:'45935861102',job:'140298803177'},
] as const;
const targets=[
  {lrlId:'15393',surname:'Dorholt',district:'14B',slug:'2013-2014',from:'2013-01-08',through:'2014-12-31',sessionKey:'239',legislature:'88'},
  {lrlId:'15496',surname:'Munson',district:'23B',slug:'2017-2018',from:'2018-02-20',through:'2018-12-31',sessionKey:'246',legislature:'90'},
  {lrlId:'15496',surname:'Munson',district:'23B',slug:'2019-2020',from:'2019-01-08',through:'2020-12-31',sessionKey:'249',legislature:'91'},
  {lrlId:'15524',surname:'Cantrell',district:'56A',slug:'2019-2020',from:'2019-01-08',through:'2020-12-31',sessionKey:'249',legislature:'91'},
] as const;
export type HistoricalRow={sha256:string;value:unknown;documents:unknown;pilot_sha:string|null;pilot_value:unknown};
export const HISTORICAL_VOTES_SQL=`
  WITH archive AS MATERIALIZED (
    SELECT sha256,media_type,convert_from(body,'UTF8')::jsonb value
      FROM evidence_content_blobs
     WHERE media_type=ANY($2::text[]) AND octet_length(body)<=131072
  ), selected AS (
    SELECT * FROM archive
     WHERE media_type=$3 AND value->>'lrlId'=$1 AND value->>'batch'=ANY($4::text[])
     ORDER BY sha256 LIMIT 501
  )
  SELECT v.sha256,v.value,
         d.documents,p.sha256 AS pilot_sha,p.value AS pilot_value
    FROM selected v
    LEFT JOIN archive p ON p.media_type=$6 AND p.sha256=CASE v.value->>'batch'
       WHEN $7 THEN $8 ELSE $9 END
    CROSS JOIN LATERAL (
      SELECT COALESCE(jsonb_agg(jsonb_build_object('sha256',d.sha256,'value',d.value)),'[]'::jsonb) AS documents
        FROM archive d
       WHERE d.media_type=$5 AND d.value->>'batch'=v.value->>'batch'
         AND d.value->>'priorSession'=v.value->>'priorSession'
         AND d.value->>'billIdentifier'=v.value->>'billIdentifier'
    ) d
   ORDER BY v.sha256
`;
export function historicalVoteParams(id:string){
  return [id,Object.values(HISTORICAL_TYPES),HISTORICAL_TYPES.review,batches.map(x=>x.batch),HISTORICAL_TYPES.document,HISTORICAL_TYPES.pilot,batches[0].batch,batches[0].manifest,batches[1].manifest];
}
type Obj=Record<string,unknown>;
function obj(v:unknown):Obj|undefined{return v!==null&&typeof v==='object'&&!Array.isArray(v)?v as Obj:undefined;}
function sha(v:unknown):v is string{return typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);}
function str(v:unknown,max:number):v is string{return typeof v==='string'&&v.length>0&&v.length<=max&&!/[\u0000-\u001f]/.test(v);}
function int(v:unknown,min:number,max:number):v is number{return typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;}
function day(v:unknown):v is string{return typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v));}
function digestReceipt(v:unknown,expectedUrl:string):boolean{
  const r=obj(v);return !!r&&r.url===expectedUrl&&r.method==='GET'&&r.rawBodyRetained===false&&r.requestBodySha256===null&&
    sha(r.bodySha256)&&int(r.bodyBytes,1,2*1024*1024)&&str(r.observedAt,40)&&/^\d{4}-\d{2}-\d{2}T.*Z$/.test(r.observedAt)&&Number.isFinite(Date.parse(r.observedAt));
}
type Batch=(typeof batches)[number];
function sameBatch(v:Obj,b:Batch,schema:string){
  return v.schemaVersion===schema&&v.batch===b.batch&&v.pilotCommit===b.commit&&v.workflowRunId===b.run&&v.workflowJobId===b.job&&
    v.session==='2027-2028'&&v.rosterSha256===ROSTER_SHA&&v.rosterStatus==='projected_not_activation_verified'&&
    v.rawBodyRetained===false&&v.availableBeforeObservationProved===false&&v.reviewRequired===true&&v.servingEligible===false&&
    v.canonicalWriteAllowed===false&&v.modelWeight===0;
}
export type HistoricalVote={key:string;reviewSha:string;documentSha:string;manifestSha:string;bodySha:string;priorSession:string;priorDistrict:string;billIdentifier:string;
  occurredOn:string;choice:'yea'|'nay';sourceName:string;voteKind:string;motionText:string;sourceUrl:string;identityUrl:string;journalPage:string;yeaCount:number;nayCount:number;observedAt:string};
export function historicalVotes(member:ProjectedMember,rows:HistoricalRow[]){
  if(rows.length>500)throw Error('Historical receipt display limit exceeded');
  const accepted=new Map<string,HistoricalVote>(),conflicts=new Set<string>();let held=0;
  for(const row of rows){
    const v=obj(row.value),p=obj(row.pilot_value),b=batches.find(x=>x.batch===v?.batch);
    const t=targets.find(x=>x.lrlId===member.lrlId&&x.slug===v?.priorSession&&x.district===v?.priorDistrict);
    if(!v||!p||!b||!t||!sha(row.sha256)||row.pilot_sha!==b.manifest||v.lrlId!==member.lrlId||
       !sameBatch(v,b,'2027-preseason-historical-vote-review-v1')||!sameBatch(p,b,'2027-preseason-historical-vote-pilot-v1')||
       v.linked2027BillId!==null||v.historicalBillOutcomeInferred!==false||
       !str(v.billIdentifier,12)||!/^(HF|SF)[1-9]\d{0,4}$/.test(v.billIdentifier)||!day(v.occurredOn)||v.occurredOn<t.from||v.occurredOn>t.through||
       !str(v.externalKey,100)||!str(v.journalPage,20)||!v.externalKey.startsWith(t.sessionKey+':'+v.billIdentifier+':'+v.occurredOn+':'+v.journalPage+':')||
       !/^\d+$/.test(v.externalKey.split(':').at(-1)??'')||v.sourceName!==t.surname||
       (v.choice!=='yea'&&v.choice!=='nay')||!str(v.voteKind,40)||!str(v.motionText,1000)||
       !int(v.yeaCount,0,134)||!int(v.nayCount,0,134)||v.yeaCount+v.nayCount>134||(v.choice==='yea'?v.yeaCount:v.nayCount)===0){held++;continue;}
    const url='https://www.house.mn.gov/Votes/Details?SessionKey='+t.sessionKey+'&BillNumber='+v.billIdentifier;
    const identityUrl='https://www.lrl.mn.gov/legdb/fulldetail?ID='+member.lrlId;
    const registryUrl='https://www.lrl.mn.gov/legdb/results?body=Both&gender=&q=&search=session&sess='+t.legislature;
    const receipt=obj(v.sourceReceipt),identity=obj(v.identitySource),summary=obj(p.summary);
    const {sessionKey,legislature,...target}=t;
    if(v.sourceUrl!==url||!receipt||!digestReceipt(receipt,url)||!identity||!isDeepStrictEqual(identity.target,target)||
       identity.membershipSourceUrl!==identityUrl||identity.registryUrl!==registryUrl||!int(identity.registryCount,190,300)||
       !digestReceipt(identity.profileReceipt,identityUrl)||!digestReceipt(identity.registryReceipt,registryUrl)||
       !Array.isArray(p.identities)||!p.identities.some(i=>isDeepStrictEqual(i,identity))||
       !Array.isArray(p.scopes)||!p.scopes.some(s=>{const x=obj(s);return x?.session===t.slug&&x.sessionKey===t.sessionKey&&Array.isArray(x.selected)&&x.selected.includes(v.billIdentifier);})||
       summary?.canonicalWrites!==0||summary.modelChanges!==0||summary.originalBytesRetained!==0||summary.completeCoverageVerified!==false||
       !Array.isArray(row.documents)||row.documents.length!==1){held++;continue;}
    const document=obj(row.documents[0]),d=obj(document?.value);
    if(!document||!sha(document.sha256)||!d||!sameBatch(d,b,'2027-preseason-historical-vote-document-v1')||
       d.priorSession!==t.slug||d.billIdentifier!==v.billIdentifier||!isDeepStrictEqual(d.receipt,receipt)||
       !int(d.parsedEvents,1,1000)||!int(d.namedVoteCount,1,1000)){held++;continue;}
    const key=t.slug+':'+v.externalKey;
    if(accepted.has(key)||conflicts.has(key)){
      accepted.delete(key);conflicts.add(key);held++;continue;
    }
    accepted.set(key,{key,reviewSha:row.sha256,documentSha:document.sha256,manifestSha:b.manifest,bodySha:String(receipt.bodySha256),
      priorSession:t.slug,priorDistrict:t.district,billIdentifier:v.billIdentifier,occurredOn:v.occurredOn,choice:v.choice,sourceName:t.surname,
      voteKind:v.voteKind,motionText:v.motionText,sourceUrl:url,identityUrl,journalPage:v.journalPage,yeaCount:v.yeaCount,nayCount:v.nayCount,observedAt:String(receipt.observedAt)});
  }
  return {votes:[...accepted.values()].sort((a,b)=>b.occurredOn.localeCompare(a.occurredOn)||a.key.localeCompare(b.key)),held:held+conflicts.size};
}
