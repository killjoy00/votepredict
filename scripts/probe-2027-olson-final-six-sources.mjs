// Final bounded #1697 public publisher exceptions; no archive writes.
import {readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';import {join} from 'node:path';
import {execFileSync} from 'node:child_process';import {createHash} from 'node:crypto';
const check=(x,m)=>{if(!x)throw Error(m)},sha=x=>createHash('sha256').update(x).digest('hex'),fold=x=>x.normalize('NFKC').replace(/\s+/g,' ').trim();
check(process.env.GITHUB_REPOSITORY==='killjoy00/votepredict'&&process.env.GITHUB_EVENT_NAME==='pull_request'&&process.env.GITHUB_HEAD_REF==='olson-source-verification-1697-20261206'&&process.env.GITHUB_RUN_ATTEMPT==='1'&&!process.env.NEON_API_KEY&&!process.env.DATABASE_URL&&!process.env.DATABASE_URL_UNPOOLED,'KEYLESS_GATE');
const root='docs/evaluation/source-proof/',ledger=JSON.parse(readFileSync(root+'2027-olson-journal-coverage-20261206.json','utf8')),index=JSON.parse(readFileSync(root+'2027-incoming-michigan-house-journal-index-20261202.json','utf8'));
const targets=['2011-05-18','2011-10-05','2011-10-19','2011-12-31','2012-03-28','2012-12-14'];let total=0;
for(const date of targets){let dir;
 try{
 const t=ledger.journals.find(x=>x.date===date),ix=index.journals.find(x=>x.date===date);check(t&&ix&&t.sourceUrl===ix.candidateUrl,'INDEX');
 const u=t.sourceUrl,expected='https://www.legislature.mi.gov/documents/2011-2012/Journal/House/pdf/'+t.year+'-HJ-'+date.slice(5)+'-'+String(t.journalNumber).padStart(3,'0')+'.pdf';check(u===expected||u===expected.replace('www.',''),'URL');
 const resp=await fetch(u,{redirect:'error',credentials:'omit',cache:'no-store',headers:{accept:'application/pdf','user-agent':'VotePredict/2.0 bounded public historical source review'},signal:AbortSignal.timeout(12000)});check(resp.ok&&resp.url===u&&resp.headers.get('content-type')?.split(';')[0]==='application/pdf'&&resp.body,'HTTP');const parts=[],reader=resp.body.getReader();let size=0;try{for(;;){const x=await reader.read();if(x.done)break;size+=x.value.length;total+=x.value.length;if(size>2*1024*1024||total>12*1024*1024){await reader.cancel();throw Error('SIZE')}parts.push(x.value)}}finally{reader.releaseLock()}
 const body=Buffer.concat(parts),hash=sha(body);check(body.subarray(0,5).toString()==='%PDF-'&&(!t.bodySha256||(hash===t.bodySha256&&body.length===t.bodyBytes)),'BODY_PIN');
 dir=mkdtempSync(join(tmpdir(),'olson-final-'));const path=join(dir,'source.pdf');writeFileSync(path,body,{mode:0o600});const layout=execFileSync('pdftotext',['-layout',path,'-'],{encoding:'utf8',timeout:10000,maxBuffer:4000000});const pages=layout.replace(/\r\n/g,'\n').split('\f');while(pages.length&&!pages.at(-1).trim())pages.pop();
 const lines=pages.flatMap((p,i)=>p.split('\n').map((raw,k)=>({p:i+1,line:k+1,text:fold(raw)})).filter(x=>x.text&&!/JOURNAL OF THE HOUSE.*No\.|No\..*JOURNAL OF THE HOUSE/i.test(x.text)));
 const emit={date,sourceUrl:u,bodySha256:hash,bodyBytes:body.length,pages:pages.length};
 if(date==='2011-12-31'){
  // Only public journal identity/adjournment headings and marker counts;
  // never log full attendance or other unrelated document text.
  emit.identityLines=lines.slice(0,40).filter(x=>/\b(?:December|Journal|No\.|House Chamber|House of Representatives|Legislature|Session|adjourn|Sine Die|Saturday|Friday)\b/i.test(x.text)&&x.text.length<350);
  emit.floorMarkers=lines.filter(x=>/^Roll Call No\./i.test(x.text)).length;
  emit.committeeNamedListBlocks=lines.filter(x=>/^Yeas:/i.test(x.text)).length;
  emit.layoutSha256=sha(layout);
 }else if(date==='2012-12-14'){
  emit.rolls=[892,893].map(roll=>{const i=lines.findIndex(x=>new RegExp('^Roll Call No\\.\\s*'+roll+'\\b').test(x.text));check(i>=0,'ROLL');const end=lines.findIndex((x,j)=>j>i&&/^In The Chair:/i.test(x.text));check(end>i,'CHAIR');return {roll,after:lines.slice(end,end+8).filter(x=>/\b(?:bill|question|pass|adopt|motion|reconsider|chair|majority)\b/i.test(x.text)&&x.text.length<=450),sourceContextSha256:sha(lines.slice(end,end+8).map(x=>x.text).join('\n'))};});
 }else{
  const bills=({ '2011-05-18':['4582','4583'],'2011-10-05':['4302'],'2011-10-19':['5031'],'2012-03-28':['5333']})[date];
  emit.committee=bills.map(bill=>{const found=[];for(let i=0;i<lines.length;i++)if(new RegExp('^(?:The Committee on .*reported on )?House Bill No\\. '+bill+'\\b').test(lines[i].text)){
    const end=lines.findIndex((x,j)=>j>i&&j<i+40&&/^Yeas:/i.test(x.text));if(end<0)continue;
    const ctx=lines.slice(Math.max(0,i-2),end).filter(x=>!/\b(?:present|excused|absent)\s*[—–-]/i.test(x.text)&&x.text.length<=500);if(!ctx.some(x=>/The Committee on Tax Policy|To Report Out:/i.test(x.text)))continue;
    found.push({question:ctx,contextSha256:sha(ctx.map(x=>x.text).join('\n')),yeaLocator:{p:lines[end].p,line:lines[end].line}});
   }return {bill:'HB'+bill,matches:found};});
 }
 console.log('FINAL_SOURCE '+JSON.stringify(emit));
 }catch(e){console.log('FINAL_HOLD '+JSON.stringify({date,state:/^[A-Z_]+$/.test(e.message)?e.message:'SOURCE_OR_LAYOUT_ERROR'}));}
 finally{if(dir)rmSync(dir,{recursive:true,force:true})}
}
console.log('FINAL_SUMMARY '+JSON.stringify({targets:targets.length,bytes:total,rawBodiesRetained:0,admittedChoices:0}));
