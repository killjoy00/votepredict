import {createHash} from 'node:crypto';
import {assertPublicHost} from '@/evidence/public-http';
import {PRESEASON_LIMITS,type PreseasonBudget} from './2027-preseason-evidence-archive';
// Exact native links on the official House summary index, not arithmetic IDs.
// Special sessions outside the documented office terms are excluded.
export const HOUSE_SESSION_INDEX_SCOPE=[
 {key:'239',label:'2013 - 2014 Regular Session',members:['15393']},
 {key:'242',label:'2013 Special Session',members:['15393']},
 {key:'246',label:'2017 - 2018 Regular Session',members:['15496']},
 {key:'249',label:'2019 - 2020 Regular Session',members:['15496','15524']},
 {key:'251',label:'2019 Special Session',members:['15496','15524']},
 {key:'252',label:'2020 First Special Session',members:['15496','15524']},
 {key:'253',label:'2020 Second Special Session',members:['15496','15524']},
 {key:'254',label:'2020 Third Special Session',members:['15496','15524']},
 {key:'255',label:'2020 Fourth Special Session',members:['15496','15524']},
 {key:'256',label:'2020 Fifth Special Session',members:['15496','15524']},
 {key:'258',label:'2020 Sixth Special Session',members:['15496','15524']},
 {key:'259',label:'2020 Seventh Special Session',members:['15496','15524']},
 {key:'257',label:'2021 - 2022 Regular Session',members:['15496']},
 {key:'299',label:'2021 Special Session',members:['15496']},
] as const;
const API='https://www.house.mn.gov/Votes/GetVoteSummary';
const hash=(s:Buffer|string)=>createHash('sha256').update(s).digest('hex');
export function parseHouseSessionIndex(raw:Buffer){
 if(!raw.length||raw.length>PRESEASON_LIMITS.maxPageBytes)throw Error('INDEX_SIZE');
 let parsed:unknown;try{parsed=JSON.parse(raw.toString('utf8'));}catch{throw Error('INDEX_JSON');}
 if(!Array.isArray(parsed)||parsed.length>3000)throw Error('INDEX_ROWS');
 const bills=new Map<string,string>(),other:Record<string,number>={};let malformed=0;
 for(const r of parsed){
  if(!r||typeof r.Number!=='string'||r.Number.length>24){malformed++;continue;}
  const n=r.Number.trim().toUpperCase().replace(/\s+/g,'');
  const m=/^(HF|SF)0*([1-9]\d{0,4})$/.exec(n);
  if(m){const canonical=m[1]+m[2];const prior=bills.get(canonical);if(prior&&prior!==n)throw Error('INDEX_IDENTIFIER_ALIAS_CONFLICT');bills.set(canonical,n);continue;}
  const prefix=/^(HC|HR|SC|SR|HCR|SCR|HJR|SJR|HJ|SJ|HRES|SRES)0*[1-9]\d{0,4}$/.exec(n)?.[1];
  if(prefix)other[prefix]=(other[prefix]??0)+1;else malformed++;
 }
 return {summaryRows:parsed.length,billIdentifiers:[...bills.values()].sort((a,b)=>a.localeCompare(b,'en-US',{numeric:true})),excludedResolutionCounts:other,unclassifiedRows:malformed};
}
export async function probeHouseSessionIndex(key:string,budget:PreseasonBudget,fetcher:typeof fetch=fetch){
 const scope=HOUSE_SESSION_INDEX_SCOPE.find(s=>s.key===key);
 if(!scope)throw Error('INDEX_SCOPE');
 if(budget.requests>=PRESEASON_LIMITS.sources||budget.bytes>=PRESEASON_LIMITS.maxBytes||Date.now()-budget.started>=PRESEASON_LIMITS.runMs)throw Error('INDEX_BUDGET');
 const url=new URL(API);await assertPublicHost(url);budget.requests++;
 // Official read-only vote-summary query, POST required by publisher.
 const body=JSON.stringify({SessionKey:Number(key),sortOption:'BillNumber'});
 const r=await fetcher(url,{method:'POST',headers:{accept:'application/json','content-type':'application/json; charset=utf-8','user-agent':'VotePredict/2.0 bounded historical index review'},body,cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(Math.max(1,Math.min(PRESEASON_LIMITS.timeoutMs,PRESEASON_LIMITS.runMs-(Date.now()-budget.started))))});
 if(r.status!==200||r.url!==API||r.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json'||!r.body){await r.body?.cancel();throw Error('INDEX_HTTP_TYPE_URL');}
 const max=Math.min(PRESEASON_LIMITS.maxPageBytes,PRESEASON_LIMITS.maxBytes-budget.bytes);
 if(Number(r.headers.get('content-length')??0)>max){await r.body.cancel();throw Error('INDEX_SIZE');}
 const chunks:Uint8Array[]=[];let size=0;const reader=r.body.getReader();
 try{for(;;){const part=await reader.read();if(part.done)break;size+=part.value.byteLength;budget.bytes+=part.value.byteLength;if(size>max){await reader.cancel();throw Error('INDEX_SIZE');}chunks.push(part.value);}}finally{reader.releaseLock();}
 const raw=Buffer.concat(chunks);
 return {...scope,summaryUrl:'https://www.house.mn.gov/Votes/Summary/'+key,apiUrl:API,requestBodySha256:hash(body),bodySha256:hash(raw),bodyBytes:raw.length,observedAt:new Date().toISOString(),...parseHouseSessionIndex(raw),rawBodyRetained:false,namedChoicesVerified:false};
}
