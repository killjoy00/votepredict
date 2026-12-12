// #1697: offline validation and preparation ONLY. There is no source-fetch entrypoint.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {buildQueue} from './probe-2027-minnesota-routed-journal-rolls.mjs';
const fail=m=>{throw Error(m)};
const check=(v,m)=>{if(!v)fail(m)};
const root='docs/evaluation/source-proof/2027-minnesota-';
const pins={plan:'75251ba515b16ff74437eb657df139e0840ada0a',index:'eca3103177621dc795a584f06a7894854edcb98d',census:'9474cf9411ab2ce48b7d28dac5cbb6a44be7af2f',delta:'de370da83ecf38b3801b8ef58d40befb47e7130f'};
const names={plan:'residual-holds-v13-review-plan-20261212',index:'independent-review-unified-index-v14-20261212',census:'residual-candidate-census-v14-20261212',delta:'residual-offline-context-delta-20261212'};
export const limits=Object.freeze({'alternate-sf802':[14,2,2799416],'header-diagnostic-g5':[20,9,4637594],'no-journal-g11':[16,16,3742708],'no-journal-g19':[3,4,5184469]});
const shaOK=s=>/^[a-f0-9]{64}$/.test(s??'');
const samePin=(a,b)=>!!a&&!!b&&a.url===b.url&&a.sha256===b.sha256&&a.bytes===b.bytes;
const read=(path,sha)=>{const b=readFileSync(path);check(createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex')===sha,'PINNED_BLOB');return JSON.parse(b)};
const source=f=>read(f.path,f.blob);
const k=x=>x.lrlId+':'+x.eventKey;
export function validateScope(group,plan,census,index,queue){
 const L=limits[group.id];check(L,'GROUP_ID');
 const j=source(group.sourceProof),t=source(group.targetProof);
 const [journal,...details]=group.pins;
 check(samePin(journal,j.source)&&shaOK(journal.sha256)&&Number.isInteger(journal.bytes)&&journal.bytes>2097152&&/^https:\/\/www\.house\.mn\.gov\/cco\/journals\/[0-9-]+\/J\d+\.pdf$/.test(journal.url),'JOURNAL_PIN');
 check(j.source.date===group.journalDate&&j.source.day===group.journalDay&&j.source.session===group.journalSession,'JOURNAL_IDENTITY');
 const knownRoute=queue.find(r=>r.htmlUrl===journal.url.replace(/\.pdf$/,'.htm'));
 const targetRoute=queue.find(r=>r.htmlUrl===t.source.url.replace(/\.pdf$/,'.htm'));
 check(knownRoute&&targetRoute&&knownRoute.date===group.journalDate&&knownRoute.day===group.journalDay,'FROZEN_ROUTE');
 check(group.keys.length===L[0]&&new Set(group.keys).size===L[0]&&group.maxRequests===L[1]&&group.maxBytes===L[2]&&group.pins.length===L[1]&&new Set(group.pins.map(x=>x.url)).size===L[1]&&group.pins.reduce((n,x)=>n+x.bytes,0)===L[2],'INDIVIDUAL_LIMITS');
 check(details.every(x=>shaOK(x.sha256)&&Number.isInteger(x.bytes)&&x.bytes>0&&x.bytes<=2097152&&/^https:\/\/www\.house\.mn\.gov\/Votes\/Details\?SessionKey=\d+&BillNumber=[HS]F\d{4}$/.test(x.url)),'DETAIL_PINS');
 const held=new Map(plan.rows.map(x=>[x.key,x])),prior=new Set(index.rows.map(x=>x.key)),cr=new Map(census.rows.map(x=>[x.key,x]));
 const used=new Set();
 const targets=group.keys.map(key=>{
  const r=t.rows.find(x=>x.key===key),f=targetRoute.targets.find(x=>k(x)===key),h=held.get(key),d=details.find(x=>samePin(x,r?.detail));
  check(r&&f&&h&&d&&h.finiteProof.blob===group.targetProof.blob&&cr.has(key)&&cr.get(key).disposition!=='PRIOR_STRONG'&&cr.get(key).disposition!=='OFFICIAL_CONFLICT'&&!prior.has(key),'HELD_KEY_SCOPE');
  check(r.status==='HOLD_DIAGNOSTIC'&&f.bill===r.bill&&f.date===r.date&&(f.journalPage??null)===r.publisherPage&&f.choice===r.choice&&f.yeas===r.yeas&&f.nays===r.nays&&f.sourceUrl===d.url&&(!f.bodySha256||f.bodySha256===d.sha256)&&(!f.bodyBytes||f.bodyBytes===d.bytes),'FROZEN_TARGET_TUPLE');
  if(group.id==='alternate-sf802')check(r.bill==='SF802'&&r.date!==group.journalDate&&+r.publisherPage>=group.verifiedRange[0]&&+r.publisherPage<=group.verifiedRange[1]&&h.category==='ALTERNATE_SITTING_LOCATOR','ALTERNATE_SITTING');
  else if(group.id==='header-diagnostic-g5')check(t.source.reason==='PDF_PRINTED_HEADER'&&h.category==='PRINTED_HEADER_DIAGNOSTIC','HEADER_DIAGNOSTIC');
  else check(r.publisherPage===null&&key.includes(':no-journal:')&&h.category==='PUBLISHER_NO_JOURNAL','NO_JOURNAL_SCOPE');
  used.add(d.url);
  return {key,lrlId:key.split(':')[0],eventKey:key.split(':').slice(1).join(':'),bill:r.bill,detailDate:r.date,detailPage:r.publisherPage,choice:r.choice,yeas:r.yeas,nays:r.nays,detail:d,priorPanel:r.panel,known:[...new Map([...targetRoute.targets,...knownRoute.targets].map(x=>[k(x),x])).values()]};
 });
 check(used.size===details.length,'DETAIL_PARTITION');
 return {id:group.id,targets,pins:group.pins,journal:{...journal,date:group.journalDate,day:group.journalDay,session:group.journalSession,verifiedRange:group.verifiedRange},maxRequests:L[1],maxBytes:L[2],count:L[0]};
}
export function preflight(){
 const [plan,index,census,delta]=['plan','index','census','delta'].map(x=>read(root+names[x]+'.json',pins[x]));
 const queue=buildQueue().targets;
 const reviewed=new Set(index.rows.map(x=>x.key)),held=census.rows.filter(x=>x.disposition!=='PRIOR_STRONG'&&!reviewed.has(x.key));
 check(census.rows.length===3042&&new Set(census.rows.map(x=>x.key)).size===3042&&census.rows.filter(x=>x.disposition==='PRIOR_STRONG').length===2044&&reviewed.size===851&&held.length===147&&new Set(plan.rows.map(x=>x.key)).size===147&&held.every(x=>plan.rows.some(y=>y.key===x.key)),'CENSUS_PARTITION');
 check(index.summary.independentlyReviewedStaged===851&&index.summary.pendingIndependentStagedReview===0&&census.summary.baselineIndependentHeldIncludingPending===1&&held.filter(x=>x.disposition==='OFFICIAL_CONFLICT').length===1,'REVIEW_DISPOSITION');
 const scopes=plan.proposals.map(g=>validateScope(g,plan,census,index,queue)),keys=scopes.flatMap(x=>x.targets.map(y=>y.key));
 check(scopes.length===4&&new Set(scopes.map(x=>x.id)).size===4&&keys.length===53&&new Set(keys).size===53&&delta.rows.length===4&&delta.rows.every(x=>held.some(y=>y.key===x.key)&&!keys.includes(x.key)),'DISJOINT_OPERATIONS');
 return {scopes,plan,index,census,delta,queue};
}
// Dedicated gate for a future, separately approved activation. This preparation
// commit intentionally has no network workflow or source-fetch CLI. A future
// runner must verify the actual Git checkout/diff and exact approval blob before
// any request; simply passing a group ID does not authorize execution.
export function authorizeResidualPush({env,event,head,parents,changed,expectedBefore,workflow}){
 const deny=()=>fail('RESIDUAL_PUSH_GATE');
 const repo='killjoy00/votepredict',ref='refs/heads/evidence/1697-mn-source-verification-checkpoint',hash=/^[a-f0-9]{40}$/;
 if(!hash.test(expectedBefore)||workflow!=='.github/workflows/1697-residual-public-research.yml')deny();
 if(env.GITHUB_REPOSITORY!==repo||env.GITHUB_EVENT_NAME!=='push'||env.GITHUB_REF!==ref||env.GITHUB_RUN_ATTEMPT!=='1'||!/^\d+$/.test(env.GITHUB_RUN_ID??'')||!hash.test(env.GITHUB_SHA??''))deny();
 if(['NEON_API_KEY','DATABASE_URL','DATABASE_URL_UNPOOLED','NEON_DATABASE_URL','VOTEPREDICT_INTEGRATION_DATABASE_URL'].some(k=>env[k]))deny();
 if(event.repository?.full_name!==repo||event.ref!==ref||event.before!==expectedBefore||event.after!==env.GITHUB_SHA||event.head_commit?.id!==event.after||event.created!==false||event.deleted!==false||event.forced!==false||event.commits?.length!==1||event.commits[0]?.id!==event.after)deny();
 if(head!==event.after||parents?.length!==1||parents[0]!==expectedBefore||changed?.length!==1||changed[0]!==workflow)deny();
 return {repo,ref,before:expectedBefore,head,attempt:1,runId:env.GITHUB_RUN_ID,workflow};
}
