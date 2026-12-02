// Temporary, keyless #1693 metadata-only diagnostic. Never merge or use for admission.
// Uses existing official registry and report-index parsers; no report PDFs, secrets or DB.
import { createHash } from 'node:crypto';
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { financeRoster, parseFinanceRegistry, selectCurrentFinanceReference, FINANCE_LIMITS } from '../src/evidence/2027-current-cfb-finance.ts';
import { cfbCandidateReportsTabForm, parseCfbCandidateReportsTabResponse } from '../src/evidence/cfb-candidate-report-history.ts';
const TARGETS=[
  {
    "lrlId": "15631",
    "seat": "house:1B",
    "rosterName": "Steve Gander",
    "electionName": "Steve Gander",
    "boardName": "Steven Gander",
    "registrationNumber": "19052",
    "boardPage": 17
  },
  {
    "lrlId": "15629",
    "seat": "house:2A",
    "rosterName": "Bidal Duran Jr.",
    "electionName": "Bidal Duran Jr",
    "boardName": "Bidal Duran",
    "registrationNumber": "19043",
    "boardPage": 16
  },
  {
    "lrlId": "15623",
    "seat": "house:3A",
    "rosterName": "Roger J Skraba",
    "electionName": "Roger J. Skraba",
    "boardName": "Roger Joseph Skraba",
    "registrationNumber": "18918",
    "boardPage": 22
  },
  {
    "lrlId": "15592",
    "seat": "house:5A",
    "rosterName": "Krista Knudsen",
    "electionName": "Krista Knudsen",
    "boardName": "Krista Knudsen",
    "registrationNumber": "18785",
    "boardPage": 19
  },
  {
    "lrlId": "15593",
    "seat": "senate:5",
    "rosterName": "Mike Wiener",
    "electionName": "Mike Wiener",
    "boardName": "Michael Wiener",
    "registrationNumber": "19413",
    "boardPage": 23
  },
  {
    "lrlId": "15595",
    "seat": "house:8B",
    "rosterName": "Liish Kozlowski",
    "electionName": "Liish Kozlowski",
    "boardName": "Alicia Kozlowski",
    "registrationNumber": "18886",
    "boardPage": 19
  },
  {
    "lrlId": "15428",
    "seat": "house:9A",
    "rosterName": "Jeff Backer",
    "electionName": "Jeff Backer",
    "boardName": "Jeff Backer",
    "registrationNumber": "17735",
    "boardPage": 15
  },
  {
    "lrlId": "15580",
    "seat": "senate:10",
    "rosterName": "Nathan Wesenberg",
    "electionName": "Nathan Wesenberg",
    "boardName": "Nathanial L / Nathan Wesenberg",
    "registrationNumber": "18778",
    "boardPage": null
  },
  {
    "lrlId": "15534",
    "seat": "house:11B",
    "rosterName": "Nathan Nelson",
    "electionName": "Nathan Nelson",
    "boardName": "Nathan Nelson",
    "registrationNumber": "18412",
    "boardPage": 20
  },
  {
    "lrlId": "15347",
    "seat": "house:12B",
    "rosterName": "Mary Franson",
    "electionName": "Mary Franson",
    "boardName": "Mary Franson",
    "registrationNumber": "16986",
    "boardPage": 17
  },
  {
    "lrlId": "15429",
    "seat": "house:16B",
    "rosterName": "Dave Baker",
    "electionName": "Dave Baker",
    "boardName": "David (Dave) Baker",
    "registrationNumber": "17700",
    "boardPage": 15
  },
  {
    "lrlId": "15481",
    "seat": "senate:18",
    "rosterName": "Nick A. Frentz",
    "electionName": "Nick Frentz",
    "boardName": "Nick Andrew Frentz",
    "registrationNumber": "17919",
    "boardPage": 17
  },
  {
    "lrlId": "15645",
    "seat": "house:19B",
    "rosterName": "Thomas J. Sexton",
    "electionName": "Thomas J. Sexton",
    "boardName": "Thomas James Sexton",
    "registrationNumber": "19096",
    "boardPage": 22
  },
  {
    "lrlId": "15602",
    "seat": "house:20A",
    "rosterName": "Pam Altendorf",
    "electionName": "Pam Altendorf",
    "boardName": "Pamela Altendorf",
    "registrationNumber": "18760",
    "boardPage": 15
  },
  {
    "lrlId": "15603",
    "seat": "senate:20",
    "rosterName": "Steven E. Jacob",
    "electionName": "Steven E Jacob",
    "boardName": "Steven Jacob",
    "registrationNumber": "19366",
    "boardPage": 18
  },
  {
    "lrlId": "15604",
    "seat": "house:21B",
    "rosterName": "Marj J. Fogelman",
    "electionName": "Marj J Fogelman",
    "boardName": "Marj Fogelman",
    "registrationNumber": "18826",
    "boardPage": 17
  },
  {
    "lrlId": "15544",
    "seat": "house:22A",
    "rosterName": "Bjorn Olson",
    "electionName": "Bjorn Olson",
    "boardName": "Christian Bjorn Olson",
    "registrationNumber": "18497",
    "boardPage": 20
  },
  {
    "lrlId": "15646",
    "seat": "house:22B",
    "rosterName": "Terry M. Stier",
    "electionName": "Terry Matthew Stier",
    "boardName": "Terry Stier",
    "registrationNumber": "19039",
    "boardPage": 22
  },
  {
    "lrlId": "15366",
    "seat": "house:24A",
    "rosterName": "Duane Quam II",
    "electionName": "Duane Quam",
    "boardName": "Duane Quam",
    "registrationNumber": "17093",
    "boardPage": 21
  },
  {
    "lrlId": "15605",
    "seat": "house:25A",
    "rosterName": "Kimberly C Hicks",
    "electionName": "Kim Hicks",
    "boardName": "Kimberly (Kim) Hicks",
    "registrationNumber": "18519",
    "boardPage": 18
  },
  {
    "lrlId": "15500",
    "seat": "house:27A",
    "rosterName": "Shane Mekeland",
    "electionName": "Shane Mekeland",
    "boardName": "Shane Mekeland",
    "registrationNumber": "18171",
    "boardPage": 20
  },
  {
    "lrlId": "15643",
    "seat": "house:28B",
    "rosterName": "Max Rymer",
    "electionName": "Max Rymer",
    "boardName": "Maxwell (Max) Rymer",
    "registrationNumber": "18005",
    "boardPage": 21
  },
  {
    "lrlId": "15360",
    "seat": "house:29A",
    "rosterName": "Joe McDonald",
    "electionName": "Joe McDonald",
    "boardName": "Joseph (Joe) McDonald",
    "registrationNumber": "17167",
    "boardPage": 20
  },
  {
    "lrlId": "15409",
    "seat": "house:29B",
    "rosterName": "Marion Rarick",
    "electionName": "Marion (O'Neill) Rarick",
    "boardName": "Marion Olivia Rarick",
    "registrationNumber": "17357",
    "boardPage": 21
  },
  {
    "lrlId": "15314",
    "seat": "house:31B",
    "rosterName": "Peggy Scott",
    "electionName": "Peggy Scott",
    "boardName": "Peggy Sue Scott",
    "registrationNumber": "16703",
    "boardPage": 22
  },
  {
    "lrlId": "15455",
    "seat": "senate:31",
    "rosterName": "Calvin K. Bahr",
    "electionName": "Calvin Bahr",
    "boardName": "Calvin (Cal) Bahr",
    "registrationNumber": "18864",
    "boardPage": 15
  },
  {
    "lrlId": "15507",
    "seat": "house:35A",
    "rosterName": "Zack Stephenson",
    "electionName": "Zack Stephenson",
    "boardName": "Zachary Stephenson",
    "registrationNumber": null,
    "boardPage": null
  },
  {
    "lrlId": "15634",
    "seat": "house:38A",
    "rosterName": "Huldah Momanyi-Hiltsley",
    "electionName": "Huldah Momanyi-Hiltsley",
    "boardName": "Huldah Momanyi Hiltsley",
    "registrationNumber": "19040",
    "boardPage": 20
  },
  {
    "lrlId": "15466",
    "seat": "senate:39",
    "rosterName": "Mary K. Kunesh",
    "electionName": "Mary K Kunesh",
    "boardName": "Mary Kunesh",
    "registrationNumber": "18500",
    "boardPage": 19
  },
  {
    "lrlId": "15512",
    "seat": "house:42B",
    "rosterName": "Ginny Klevorn",
    "electionName": "Ginny Klevorn",
    "boardName": "Virginia Klevorn / Ginny Klevorn",
    "registrationNumber": "17950",
    "boardPage": null
  },
  {
    "lrlId": "12269",
    "seat": "house:44B",
    "rosterName": "Leon M. Lillie",
    "electionName": "Leon M. Lillie",
    "boardName": "Leon Lillie",
    "registrationNumber": "16132",
    "boardPage": 19
  },
  {
    "lrlId": "10772",
    "seat": "senate:46",
    "rosterName": "Ronald Steven Latz",
    "electionName": "Ron Latz",
    "boardName": "Ronald Latz",
    "registrationNumber": "16553",
    "boardPage": 19
  },
  {
    "lrlId": "15622",
    "seat": "house:48B",
    "rosterName": "Lucille Rehm",
    "electionName": "Lucille \"Lucy\" Rehm",
    "boardName": "Lucy Rehm",
    "registrationNumber": "18794",
    "boardPage": 21
  },
  {
    "lrlId": "12282",
    "seat": "house:53B",
    "rosterName": "Rick Hansen",
    "electionName": "Rick Hansen",
    "boardName": "Richard (Rick) Hansen",
    "registrationNumber": "16189",
    "boardPage": 17
  },
  {
    "lrlId": "15527",
    "seat": "house:56B",
    "rosterName": "John Huot",
    "electionName": "John Huot",
    "boardName": "John Duffy Huot",
    "registrationNumber": "17962",
    "boardPage": 18
  },
  {
    "lrlId": "15529",
    "seat": "house:61B",
    "rosterName": "Jamie Long",
    "electionName": "Jamie Long",
    "boardName": "James (Jamie) Long",
    "registrationNumber": null,
    "boardPage": null
  },
  {
    "lrlId": "15444",
    "seat": "house:64B",
    "rosterName": "Dave Pinto",
    "electionName": "Dave Pinto",
    "boardName": "David P Pinto",
    "registrationNumber": null,
    "boardPage": null
  },
  {
    "lrlId": "15576",
    "seat": "house:67A",
    "rosterName": "Liz Lee",
    "electionName": "Liz Lee",
    "boardName": "Kaozouapa Elizabeth Lee",
    "registrationNumber": "18701",
    "boardPage": 19
  }
];
const BASE='https://register.cfb.mn.gov';
const APP=BASE+'/reports/current-lists/';
const BOARD=BASE+'/pdf/bdinfo/agendas/2026_11_04_materials.pdf';
const EIS=BASE+'/reports-and-data/officials-financial-disclosure/agency/60200000/';
const hash=b=>createHash('sha256').update(b).digest('hex');
const norm=s=>String(s).normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/['’.-]/g,'').replace(/[^a-z0-9 ]+/g,' ').trim().replace(/\s+/g,' ');
const read=n=>readFileSync('docs/evaluation/source-proof/'+n,'utf8');
const event=JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH,'utf8'));
if(process.env.GITHUB_EVENT_NAME!=='pull_request'||process.env.GITHUB_REPOSITORY!=='killjoy00/votepredict'||process.env.GITHUB_HEAD_REF!=='research/1693-returning-registration-probe'||event.pull_request?.head?.repo?.full_name!==process.env.GITHUB_REPOSITORY||process.env.GITHUB_RUN_ATTEMPT!=='1'||process.env.NEON_API_KEY||process.env.DATABASE_URL_UNPOOLED) throw Error('scope rejected');
const roster=financeRoster(read('2027-preseason-roster-20261126.json'),JSON.parse(read('2027-incoming-evidence-pilot-20261126-part1.json')));
if(TARGETS.length!==38||new Set(TARGETS.map(t=>t.lrlId)).size!==38||TARGETS.some(t=>!roster.some(m=>m.lrlId===t.lrlId&&m.seat===t.seat&&m.name===t.rosterName&&m.electionName===t.electionName&&m.cohort==='returning')))throw Error('target roster rejected');
let requests=0,bytes=0; const started=Date.now();
async function get(url,init={},max=FINANCE_LIMITS.maxGridBytes){
  const send=async u=>{
    if(new URL(u).origin!==BASE||++requests>FINANCE_LIMITS.requests||Date.now()-started>=FINANCE_LIMITS.runMs)throw Error('budget_or_host');
    return fetch(u,{...init,redirect:'manual',signal:AbortSignal.timeout(Math.max(1,Math.min(12000,FINANCE_LIMITS.runMs-(Date.now()-started)))),headers:{'user-agent':'VotePredict/2.0 bounded registration review',...(init.headers||{})}});
  };
  let res=await send(url);
  if([301,302,303,307,308].includes(res.status)){
    const loc=res.headers.get('location'); await res.body?.cancel(); if(!loc)throw Error('redirect_hold');
    const next=new URL(loc,url);
    if(url!==APP||next.origin!==BASE||next.pathname.replace(/\/+$/,'')!=='/reports-and-data/searches-and-lists/other-reports-and-lists/current-lists'||next.searchParams.get('_uri')!=='reports/current-lists/'||[...next.searchParams.keys()].some(k=>k!=='_uri')||next.hash)throw Error('redirect_hold');
    res=await send(next.toString());
  }
  if(res.status!==200){await res.body?.cancel();throw Error('http_'+res.status);}
  const limit=Math.min(max,FINANCE_LIMITS.maxBytes-bytes);
  if(!res.body||Number(res.headers.get('content-length')||0)>limit){await res.body?.cancel();throw Error('size_hold');}
  const reader=res.body.getReader();let n=0;const chunks=[];
  try{for(;;){const {done,value}=await reader.read();if(done)break;n+=value.length;bytes+=value.length;if(n>limit){await reader.cancel();throw Error('size_hold');}chunks.push(value);}}finally{reader.releaseLock();}
  const raw=Buffer.concat(chunks);
  return {raw,headers:res.headers,receipt:{url,finalUrl:res.url,observedAt:new Date().toISOString(),bodySha256:hash(raw),bodyBytes:raw.length}};
}
const app=await get(APP),cookie=(app.headers.getSetCookie?.()??[app.headers.get('set-cookie')||'']).map(s=>s.split(';')[0]).filter(Boolean).join('; ');
const headers=referer=>({'content-type':'application/x-www-form-urlencoded; charset=UTF-8','x-requested-with':'XMLHttpRequest',referer,origin:BASE,accept:'application/json',...(cookie?{cookie}:{})});
const regForm=new URLSearchParams({action:'grid_data','data[action]':'all-registered-candidates','data[type]':'current-lists','data[params][0]':'all'}).toString();
const registry=await get(BASE+'/reports/api/',{method:'POST',headers:headers(APP),body:regForm});
const parsed=parseFinanceRegistry(JSON.parse(registry.raw.toString('utf8')));
if(parsed.malformedLegislativeRows)throw Error('malformed registry hold');
let boardReceipt=null,boardText='',boardHold=null;
try{
  const pdf=await get(BOARD,{headers:{accept:'application/pdf'}},FINANCE_LIMITS.maxPdfBytes);
  if(pdf.raw.subarray(0,5).toString()!=='%PDF-')throw Error('not_pdf');
  boardReceipt=pdf.receipt;
  const dir=mkdtempSync(join(tmpdir(),'cfb-identity-'));
  try{const path=join(dir,'board.pdf');writeFileSync(path,pdf.raw,{mode:0o600});boardText=execFileSync('pdftotext',['-f','15','-l','23','-layout',path,'-'],{encoding:'utf8',timeout:8000,maxBuffer:500000,stdio:['ignore','pipe','ignore']});}finally{rmSync(dir,{force:true,recursive:true});}
}catch{boardHold='board_original_unavailable_or_outside_bound';}
let eisReceipt=null,eisText='';
try{const eis=await get(EIS);eisReceipt=eis.receipt;eisText=norm(eis.raw.toString('utf8').replace(/<[^>]+>/g,' '));}catch{}
console.log('CFB_1693_REGISTRY '+JSON.stringify({registry:{...registry.receipt,requestBodySha256:hash(regForm)},rowCount:parsed.rawRows,boardReceipt,boardHold,eisReceipt,targets:TARGETS.length}));
const rows=[];
for(const t of TARGETS){
  const names=new Set([norm(t.rosterName),norm(t.electionName),norm(t.boardName)]);
  // Independently observed legal-name variants, explicitly review-only.
  if(t.lrlId==='15580')names.add('nathanial l wesenberg');
  if(t.lrlId==='15512'){names.add('virginia klevorn');names.add('ginny klevorn');}
  if(t.lrlId==='15529'){names.add('james long');}
  if(t.lrlId==='15444'){names.add('david pinto');}
  const pinned=t.registrationNumber?parsed.rows.filter(r=>r.registrationNumber===t.registrationNumber):[];
  const exact=parsed.rows.filter(r=>r.seat===t.seat&&names.has(r.nameKey));
  const other=parsed.rows.filter(r=>r.seat!==t.seat&&names.has(r.nameKey));
  const chosen=t.registrationNumber?(pinned.length===1&&pinned[0].seat===t.seat?pinned[0]:null):(exact.length===1?exact[0]:null);
  const boardPage=t.boardPage&&boardText?boardText.split('\f')[t.boardPage-15]??'':'';
  const [chamber,district]=t.seat.split(':');
  const expectedRow=norm(t.boardName+' '+t.registrationNumber+' '+chamber+' '+district);
  const boardRowVerified=!!boardPage&&(' '+norm(boardPage)+' ').includes(' '+expectedRow+' ');
  const row={lrlId:t.lrlId,seat:t.seat,lead:t.registrationNumber,pinnedCount:pinned.length,pinnedSeat:pinned.length===1?pinned[0].seat:null,exactNameSeatCount:exact.length,exactNameOtherSeats:other.map(r=>({registrationNumber:r.registrationNumber,seat:r.seat})),boardRowVerified,boardPage:t.boardPage,eisNameObserved:!!eisText&&[...names].some(n=>(' '+eisText+' ').includes(' '+n+' ')),registration:chosen?{registrationNumber:chosen.registrationNumber,nameKey:chosen.nameKey,registeredOn:chosen.registeredOn,terminatedOn:chosen.terminatedOn,exactKnownName:names.has(chosen.nameKey)}:null,reference:null,referenceReceipt:null,hold:null};
  if(!chosen)row.hold='no_unique_pinned_or_exact_name_same_seat';
  else if(chosen.terminatedOn)row.hold='termination_requires_review';
  else try{
    const form=cfbCandidateReportsTabForm(chosen.registrationNumber,2026).toString();
    const referer=BASE+'/reports-and-data/viewers/campaign-finance/candidates/'+chosen.registrationNumber+'/2026/';
    const res=await get(BASE+'/reports-and-data/viewers/campaign-finance/candidates/api',{method:'POST',headers:headers(referer),body:form});
    const refs=parseCfbCandidateReportsTabResponse(res.raw.toString('utf8'),chosen.registrationNumber,2026);
    const result=selectCurrentFinanceReference(refs,chosen.registrationNumber);
    row.reference=result.reference;row.referenceReceipt={...res.receipt,requestBodySha256:hash(form),referenceCount:refs.length};
    row.hold=result.reason||(!row.registration.exactKnownName?'registry_name_independent_alias_review_required':!boardRowVerified?'independent_original_identity_review_required':'original_retention_and_header_verification_required');
  }catch{row.hold='report_index_source_or_parse_hold';}
  rows.push(row);console.log('CFB_1693_REGISTRATION '+JSON.stringify(row));
}
console.log('CFB_1693_SUMMARY '+JSON.stringify({targets:rows.length,registryLeads:rows.filter(r=>r.registration).length,boardRows:rows.filter(r=>r.boardRowVerified).length,indexedReferences:rows.filter(r=>r.reference).length,requests,bytes,reviewOnly:true,acceptedMatches:0,protectedWrites:0}));
if(rows.length!==38)process.exitCode=1;
