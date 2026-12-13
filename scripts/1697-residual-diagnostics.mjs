// Keyless, held-only research. No workflow is installed by this preparation.
// The separately reviewed approval file must exist on the activation parent.
import {readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {preflight,authorizeResidualPush} from './1697-residual-offline-preflight.mjs';
import {fetchExact} from './probe-2027-minnesota-final-baseline-groups.mjs';
import {parseFrozenPanel} from './probe-2027-minnesota-journal-ambiguity.mjs';
import {pdfSegments,extractRolls} from './probe-2027-minnesota-journal-recovery.mjs';
import {assess} from './probe-2027-minnesota-broader-residual-context.mjs';
import {splitInlineHeading} from './probe-2027-minnesota-approved-two-pdfs.mjs';

const root='docs/evaluation/source-proof/2027-minnesota-';
const workflow='.github/workflows/1697-residual-public-research.yml';
const approval=root+'residual-diagnostic-authorization.json';
const script='scripts/1697-residual-diagnostics.mjs';
const template='scripts/1697-residual-public-research.yml.in';
const ledgerPin='e1c1361fbb6aa69ffa140fc3ff07f60c7d577045';
const templatePin='bb4095388336c14f3e7319b67fdf45cc4856f3f2';
const sha=x=>createHash('sha256').update(x).digest('hex');
const check=(x,msg)=>{if(!x)throw Error(msg)};
function pinned(path,blob){
 const b=readFileSync(path);
 check(createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex')===blob,'BLOB_DRIFT');
 return b.toString('utf8');
}

export function scopes(){
 const {scopes:groups,queue}=preflight();
 const index=JSON.parse(pinned(root+'independent-review-delta-index-v15-20261212.json',ledgerPin));
 const source=index.inputs.special;
 const packet=JSON.parse(pinned(source.path,source.blob));
 const p=packet.proposal,j=p.journal;
 check(p.maxRequests===1&&p.maxBytes===804460&&j.bytes===p.maxBytes&&p.keys.length===10,'SPECIAL_LIMITS');
 const known=queue.flatMap(q=>q.targets).filter(t=>t.eventKey.startsWith('251:'));
 const targets=packet.rows.map(r=>({
  ...r,lrlId:r.member,eventKey:r.key.slice(r.key.indexOf(':')+1),detailPage:r.publisherPage,
  detailDate:r.publisherDate,priorPanel:r.panel,known
 }));
 groups.push({id:p.id,journal:j,pins:[j],targets,maxRequests:1,maxBytes:j.bytes,count:10,journalOnly:true});
 const keys=groups.flatMap(s=>s.targets.map(t=>t.key));
 const held=[...index.holds.existingFiniteProposalKeys,...index.holds.newSittingDiagnosticKeys];
 check(new Set(keys).size===63&&keys.length===63&&held.every(k=>keys.includes(k)),'HELD_PARTITION');
 for(const s of groups)check(s.targets.length===s.count&&s.pins.length===s.maxRequests&&
  s.pins.reduce((sum,x)=>sum+x.bytes,0)===s.maxBytes&&s.pins.every(x=>/^[a-f0-9]{64}$/.test(x.sha256)),'PIN_PARTITION');
 return groups;
}

export function scopeDigest(groups){
 return sha(JSON.stringify(groups.map(s=>[s.id,s.maxRequests,s.maxBytes,s.pins,s.targets.map(t=>t.key)])));
}

export function validateApproval(record,reviewedHead,runnerBlob,digest){
 check(record.decision==='APPROVED_ONE_PUSH_ONLY'&&record.issue===1698&&
  /^https:\/\/github\.com\/killjoy00\/votepredict\/issues\/1698#issuecomment-\d+$/.test(record.disposition)&&
  !record.disposition.endsWith('7666106156')&&record.reviewedHead===reviewedHead&&
  record.runnerBlob===runnerBlob&&record.templateBlob===templatePin&&
  record.indexBlob===ledgerPin&&record.scopeSha256===digest,'AUTHORIZATION');
}

export function gate(groups){
 const [before,permit]=process.argv.slice(2);
 check(process.argv.length===4&&[before,permit].every(x=>/^[a-f0-9]{40}$/.test(x)),'ARGUMENTS');
 const git=(...args)=>execFileSync('git',args,{encoding:'utf8',timeout:5000,maxBuffer:65536}).trim();
 const head=git('rev-parse','HEAD');
 const event=JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH,'utf8'));
 const proof=authorizeResidualPush({env:process.env,event,head,expectedBefore:before,workflow,
  parents:git('show','-s','--format=%P',head).split(' '),
  changed:git('diff-tree','--no-commit-id','--name-only','-r',head).split('\n')});
 check(!git('status','--porcelain','--untracked-files=all')&&
  git('diff-tree','--no-commit-id','--name-status','-r',head)==='A\t'+workflow,'CHECKOUT');
 check(process.env.GITHUB_WORKFLOW_SHA===head&&process.env.GITHUB_WORKFLOW_REF===proof.repo+'/'+workflow+'@'+proof.ref,'WORKFLOW_IDENTITY');
 const expected=pinned(template,templatePin).replaceAll('@PREDECESSOR@',before).replaceAll('@APPROVAL_BLOB@',permit);
 check(readFileSync(workflow,'utf8')===expected,'WORKFLOW_BYTES');
 const record=JSON.parse(pinned(approval,permit));
 const parent=git('show','-s','--format=%P',before);
 check(/^[a-f0-9]{40}$/.test(parent)&&git('diff-tree','--no-commit-id','--name-status','-r',before)==='A\t'+approval,'APPROVAL_PARENT');
 validateApproval(record,parent,git('rev-parse',parent+':'+script),scopeDigest(groups));
 return {...proof,permit,disposition:record.disposition};
}

const flags={status:'HELD_REVIEW_ONLY',selected:null,originalRetained:false,newStrongPromotion:false,
 servingEligible:false,canonicalWriteAllowed:false,activationAllowed:false,modelWeight:0,independentReviewRequired:true};
const reason=e=>/^[A-Z_]+$/.test(e?.message??'')?e.message:'UNAVAILABLE';
const report=(kind,data)=>console.log('MN_RESIDUAL_'+kind+' '+JSON.stringify({...data,...flags}));

// Keep header defects visible without treating any inferred page as verified.
export function layoutDiagnostic(layout,date,day,count){
 const pages=layout.replace(/\r\n/g,'\n').split('\f');
 while(pages.length&&!pages.at(-1).trim())pages.pop();
 check(count===pages.length&&count>0&&count<=1200&&layout.length<=8000000,'LAYOUT_CAP');
 const headers=pages.map((p,i)=>{
  const h=p.split('\n').find(l=>l.trim())?.trim().replace(/\s+/g,' ')??'';
  return {physical:i+1,header:h.slice(0,150),sha256:sha(h),truncated:h.length>150};
 });
 try{return {parsed:pdfSegments(layout,date,day,count),headers}}
 catch(e){return {headers,error:reason(e)}}
}
function examine(raw,j){
 const dir=mkdtempSync(join(tmpdir(),'mn-residual-'));
 try{
  const file=join(dir,'source.pdf');
  writeFileSync(file,raw,{mode:0o600});
  const run=(cmd,args,maxBuffer,timeout)=>execFileSync('prlimit',
   ['--as=536870912','--cpu=20','--fsize=16777216','--',cmd,...args],
   {encoding:'utf8',timeout,maxBuffer,stdio:['ignore','pipe','ignore']});
  const count=Number(/^Pages:\s+(\d+)\s*$/m.exec(run('pdfinfo',[file],100000,10000))?.[1]);
  check(count>0&&count<=1200,'PAGE_LIMIT');
  return layoutDiagnostic(run('pdftotext',['-layout',file,'-'],8000000,15000),j.date,j.day,count);
 }finally{rmSync(dir,{recursive:true,force:true})}
}
function evidence(scope,p){
 const j=scope.journal;
 check(p&&p.segments.length===1&&!p.issues.length&&!p.duplicatedPages.length,'JOURNAL_IDENTITY');
 if(j.verifiedRange)check(j.verifiedRange[0]===p.firstPrintedPage&&j.verifiedRange[1]===p.segments[0].pages.at(-1),'PAGE_DRIFT');
 const seg=p.segments[0];
 const dates=seg.blocks.filter(b=>/\b(midnight|after 12|next day|following day|continued in session|past twelve|adjourned|special session|may 25|april 30)\b/i.test(b.s));
 report('SITTING',{id:scope.id,journal:j,count:dates.length,truncated:dates.length>60,
  excerpts:dates.slice(-60).map(b=>({page:b.page,text:b.s.slice(0,700),truncated:b.s.length>700,sha256:sha(b.s)}))});
 const parsed={...p,segments:[{...seg,blocks:seg.blocks.flatMap(b=>splitInlineHeading(b)??[b])}]};
 return {parsed,rolls:extractRolls(parsed).rolls};
}

async function diagnostic(s){
 const budget={bytes:0,requests:0,seen:new Set()};
 const details=new Map();
 let journal,error;
 for(const pin of s.pins){
  try{
   const v=await fetchExact(s,pin.url,budget);
   if(pin.url===s.journal.url){
    const result=examine(v.raw,s.journal);
    if(s.id==='header-diagnostic-g5'||s.journalOnly||result.error){
     for(let i=0;i<result.headers.length;i+=35)
      report('HEADERS',{id:s.id,error:result.error,headers:result.headers.slice(i,i+35)});
    }
    journal=evidence(s,result.parsed);
   }else details.set(pin.url,v.html);
  }catch(e){
   report('SOURCE_ERROR',{id:s.id,pin,reason:reason(e)});
   if(pin.url===s.journal.url)error=reason(e);
  }
 }
 for(const t of s.targets){
  const row={id:s.id,key:t.key,detail:t.detail,journal:s.journal,publisherDate:t.detailDate,
   publisherPage:t.detailPage,sittingDate:s.journal.date,bill:t.bill,choice:t.choice,yeas:t.yeas,nays:t.nays};
  try{
   const panel=s.journalOnly?t.priorPanel:parseFrozenPanel(details.get(t.detail.url),t);
   check(panel&&panel.canonicalRosterSha256===t.priorPanel?.canonicalRosterSha256&&
    panel.namedListSha256===t.priorPanel.namedListSha256,'PANEL_DRIFT');
   row.panel=panel;
   check(journal,error??'JOURNAL_UNAVAILABLE');
   const a=assess(t,panel,journal.parsed,journal.rolls);
   row.diagnostic={...a,selected:null,status:'HELD_REVIEW_ONLY'};
   if(s.journalOnly){
    row.replayRollId=t.selectedRollId;
    row.replayMatch=a.rosterMatches.filter(r=>r.rollId===t.selectedRollId&&r.question===t.question&&
     r.outcome===t.outcome&&r.journalContextSha256===t.journalContextSha256).length===1;
    row.antecedent=journal.parsed.segments[0].blocks.filter(b=>b.page===Number(t.detailPage)&&
     /\b(moved|amendment|amend|read for the third time|passage|Zerwas|Swedzinski|Franson)\b/i.test(b.s))
     .slice(-15).map(b=>({page:b.page,text:b.s.slice(0,700),truncated:b.s.length>700,sha256:sha(b.s)}));
   }
  }catch(e){row.reason=reason(e)}
  report('ROW',row);
 }
 check(budget.requests===s.maxRequests&&budget.seen.size===s.maxRequests&&budget.bytes<=s.maxBytes,'BUDGET');
 report('SUMMARY',{id:s.id,count:s.count,requests:budget.requests,bytes:budget.bytes,maxBytes:s.maxBytes});
}

async function main(){
 const groups=scopes();
 report('GATE',gate(groups));
 for(const s of groups)await diagnostic(s);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
 main().catch(e=>{console.error('Residual diagnostics stopped:',reason(e));process.exitCode=1});
