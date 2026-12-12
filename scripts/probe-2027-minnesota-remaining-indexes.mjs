// Read-only public index verification for #1697. No production/DB/workflow dispatch.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
const HOST='https://www.house.mn.gov', API=HOST+'/Votes/GetVoteSummary';
const dir='docs/evaluation/source-proof/';
const sha=x=>createHash('sha256').update(x).digest('hex');
const fold=s=>s.normalize('NFKC').replace(/\s+/g,' ').trim();
const decode=s=>s.replace(/&(?:nbsp|ensp|emsp|thinsp);/gi,' ').replace(/&amp;/gi,'&').replace(/&apos;|&#39;/gi,"'").replace(/&quot;/gi,'"').replace(/&#(x[0-9a-f]+|\d+);/gi,(_m,n)=>{const v=n.startsWith('x')?parseInt(n.slice(1),16):Number(n);return v>=0&&v<=0x10ffff?String.fromCodePoint(v):'\ufffd';});
const clean=s=>fold(decode(String(s??'').replace(/<[^>]+>/g,' ')));
const normId=s=>String(s).toUpperCase().replace(/\s+/g,'').replace(/^([HS][CR])0*([1-9]\d*)$/,'$1$2');
const nameKey=s=>s.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
function check(x,c){if(!x)throw Error(c)}
function dayIso(s){const d=new Date(s+' UTC');check(!Number.isNaN(+d),'DATE_INVALID');const iso=d.toISOString().slice(0,10);const label=new Intl.DateTimeFormat('en-US',{weekday:'long',month:'long',day:'numeric',year:'numeric',timeZone:'UTC'}).format(d);check(label===s,'DATE_WEEKDAY');return iso}
export function parseJournalIndex(html,session,{isolateConflicts=false}={}){
 const links=[...html.matchAll(/<a\b[^>]*?\shref\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s"'=<>`]+))[^>]*>([\s\S]*?)<\/a>/gi)];
 const journalLinks=links.flatMap(m=>{
  const label=clean(m[4]);if(!/^(HTML|PDF)$/i.test(label))return [];
  let href;try{href=new URL(decode(m[1]??m[2]??m[3]),HOST)}catch{return [];}
  if(!['www.house.mn.gov','house.leg.state.mn.us','www.house.leg.state.mn.us'].includes(href.hostname)||href.protocol!=='https:'||href.username||href.password||href.search||href.hash||!/^\/cco\/journals\/[a-z0-9-]+\/[a-z0-9_.-]+\.(?:htm|html|pdf)$/i.test(href.pathname))return [];
  return [{label:label.toUpperCase(),url:href.href,index:m.index,end:m.index+m[0].length}];
 });
 check(journalLinks.length>0,'INDEX_NO_LINKS');
 const entries=[],exceptions=[];
 let lastEnd=0;
 for(let i=0;i<journalLinks.length;i++){
  const a=journalLinks[i];if(a.label!=='HTML')continue;
  const before=clean(html.slice(Math.max(lastEnd,a.index-5000),a.index));
  const dates=[...before.matchAll(/(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday), (?:January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2}, \d{4}/g)];
  const match=dates.at(-1),day=match?/(\d{1,3})(?:st|nd|rd|th) Legislative Day/i.exec(before.slice(match.index+match[0].length)):null;
  const pdf=journalLinks[i+1]?.label==='PDF'?journalLinks[i+1]:null;
  const pair=pdf&&pdf.url.replace(/\.pdf$/i,'').toLowerCase()===a.url.replace(/\.html?$/i,'').toLowerCase()?pdf:null;
  lastEnd=pair?.end??a.end;
  if(!match||!day){exceptions.push({htmlUrl:a.url,pdfUrl:pair?.url??null,reason:/subsequent proceedings/i.test(before)?'SUBSEQUENT_PROCEEDINGS':'DATE_OR_DAY_NOT_EXPLICIT'});continue}
  const date=dayIso(match[0]),n=Number(day[1]);
  check(n>0&&n<=200,'LEGISLATIVE_DAY');
  entries.push({session,date,day:n,htmlUrl:a.url,pdfUrl:pair?.url??null});
 }
 if(!isolateConflicts){
  check(new Set(entries.map(e=>e.date)).size===entries.length&&new Set(entries.map(e=>e.day)).size===entries.length&&new Set(entries.map(e=>e.htmlUrl)).size===entries.length,'INDEX_DUPLICATE');
  return{entries,exceptions,links:journalLinks.length};
 }
 const unique=[],seen=new Set;
 for(const e of entries){
  const key=JSON.stringify(e);
  if(seen.has(key)){exceptions.push({...e,reason:'DUPLICATE_IDENTICAL_ENTRY'});continue;}
  seen.add(key);unique.push(e);
 }
 const dates=new Map,days=new Map,urls=new Map;
 for(const e of unique){for(const [m,k] of [[dates,e.date],[days,e.day],[urls,e.htmlUrl]])m.set(k,(m.get(k)??0)+1);}
 const accepted=[];
 for(const e of unique){
  const conflicts=[...(dates.get(e.date)>1?['date']:[]),...(days.get(e.day)>1?['day']:[]),...(urls.get(e.htmlUrl)>1?['htmlUrl']:[])];
  if(conflicts.length)exceptions.push({...e,reason:'CONFLICTING_INDEX_ENTRY',conflicts});else accepted.push(e);
 }
 return{entries:accepted,exceptions,links:journalLinks.length};
}
function readNames(html){return [...html.matchAll(/<td(?:\s[^>]*)?>([^<]*)/gi)].map(m=>clean(m[1])).filter(Boolean)}
export function parseResolutionPanels(html,session,id,people,members){
 const bill=normId(id);check(/^(HC|HR)\d+$/.test(bill),'RESOLUTION_ID');
 const pieces=String(html).split(/<div class="collapsible-panel"/i).slice(1);check(pieces.length>0&&pieces.length<=1000,'PANEL_COUNT');
 const panels=[],holds=[];
 for(let i=0;i<pieces.length;i++){
  try{
   const p=pieces[i],summary=p.match(/<tbody>[\s\S]*?<\/tbody>/i)?.[0],head=p.match(/<div class="panel-content">[\s\S]*?Those who voted in the affirmative were:/i)?.[0],y=p.match(/Those who voted in the affirmative were:[\s\S]*?<\/table>/i)?.[0],n=p.match(/Those who voted in the negative were:[\s\S]*?<\/table>/i)?.[0];
   check(summary&&head&&y&&n,'PANEL_COMPONENT');
   const cells=[...summary.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(m=>clean(m[1]));
   check(cells.length===7&&normId(cells[0])===bill,'SUMMARY_ID');
   const [,description,amendment,yt,nt,page,dt]=cells;
   check(/^\d{1,3}$/.test(yt)&&/^\d{1,3}$/.test(nt),'TALLY');
   const yeas=+yt,nays=+nt;check(yeas+nays>0&&yeas+nays<=134,'TALLY_RANGE');
   const d=/^(\d{2})\/(\d{2})\/(\d{4})$/.exec(dt);check(d,'DATE');const date=d[3]+'-'+d[1]+'-'+d[2];check(!Number.isNaN(Date.parse(date))&&new Date(date).toISOString().slice(0,10)===date,'DATE');
   const hh=[...head.matchAll(/<h3\b[^>]*>([\s\S]*?)<\/h3>/gi)];check(hh.length===2,'HEADING_COUNT');
   const t=/^(\d+)\s+YEA and (\d+)\s+Nay$/i.exec(clean(hh[1][1]));check(t&&+t[1]===yeas&&+t[2]===nays,'HEADING_TALLY');
   const ht=clean(head),located=/^\d+$/.test(page);
   check(ht.includes('Date: '+dt)&&(!located||ht.includes('Journal Page '+page+' -')),'HEADING_DATE_OR_LOCATOR');
   const heading=clean(hh[0][1]),label=clean(head.slice(hh[0].index+hh[0][0].length,hh[1].index));
   check(description&&[heading,label].filter(Boolean).join(' ')===description,'HEADING_DESCRIPTION');
   const yes=readNames(y),no=readNames(n);check(yes.length===yeas&&no.length===nays,'ROSTER_COUNT');check(new Set([...yes,...no].map(nameKey)).size===yes.length+no.length,'DUPLICATE_ROSTER');
   const eventKey=session+':'+bill+':'+date+':'+(located?page:'no-journal')+':'+(i+1);
   const dispositions=members.map(lrlId=>{
    const m=people[lrlId];check(m,'MEMBER_SCOPE');
    const inTerm=date>=m.from&&date<=m.to,choice=yes.includes(m.surname)?'yea':no.includes(m.surname)?'nay':null;
    return{lrlId,memberName:m.name,historicalDistrict:m.district,historicalParty:m.party,choice:inTerm?choice:null,status:!inTerm?'outside_term':!choice?'not_named_no_choice_inferred':located?'located_named_candidate':'named_candidate_missing_locator'};
   });
   panels.push({eventKey,bill,date,journalPage:located?page:null,ordinal:i+1,yeas,nays,publisherDescription:description,publisherAmendment:amendment,dispositions,semanticReviewRequired:true,servingEligible:false});
  }catch(e){holds.push({panelOrdinal:i+1,reason:/^[A-Z_]+$/.test(e.message)?e.message:'UNPARSED_PANEL'})}
 }
 check(new Set(panels.map(p=>p.eventKey)).size===panels.length,'DUPLICATE_EVENT');
 return{panels,holds,totalPanels:pieces.length};
}
async function capture(url,budget,mime,request={}){
 check(budget.requests<29&&Date.now()-budget.started<180000,'BUDGET');budget.requests++;
 const r=await fetch(url,{...request,redirect:'error',credentials:'omit',cache:'no-store',headers:{accept:mime,'user-agent':'VotePredict/2.0 bounded historical index review',...(request.headers??{})},signal:AbortSignal.timeout(Math.max(1,Math.min(10000,180000-(Date.now()-budget.started))))});
 if(r.status!==200||r.url!==url||!r.body||(r.headers.get('content-type')??'').split(';')[0].trim().toLowerCase()!==mime){await r.body?.cancel();throw Error('HTTP_MIME_URL')}
 const max=Math.min(2097152,33554432-budget.bytes);if(Number(r.headers.get('content-length')??0)>max){await r.body.cancel();throw Error('SIZE')}
 const reader=r.body.getReader(),chunks=[];let size=0;
 try{for(;;){const p=await reader.read();if(p.done)break;size+=p.value.length;budget.bytes+=p.value.length;if(size>max){await reader.cancel();throw Error('SIZE')}chunks.push(p.value)}}finally{reader.releaseLock()}
 return Buffer.concat(chunks);
}
const read=f=>JSON.parse(readFileSync(dir+f,'utf8'));
async function main(){
 check(process.argv.length===3&&['journals','resolutions','journal-markup'].includes(process.argv[2])&&process.env.GITHUB_REPOSITORY==='killjoy00/votepredict'&&process.env.GITHUB_EVENT_NAME==='pull_request'&&process.env.GITHUB_HEAD_REF==='evidence/1697-mn-source-verification-checkpoint'&&process.env.GITHUB_RUN_ATTEMPT==='1'&&/^\d+$/.test(process.env.GITHUB_RUN_ID??'')&&!process.env.NEON_API_KEY&&!process.env.DATABASE_URL&&!process.env.NEON_DATABASE_URL,'KEYLESS_GATE');
 const inventory=read('2027-incoming-house-session-inventory-20261203.json'),base=read('2027-minnesota-source-verification-checkpoint-20261206.json');
 check(inventory.ownerIssue===1697&&inventory.sessions.length===14&&base.ownerIssue===1697&&base.resolutionExceptions.length===9,'SCOPE');
 const budget={started:Date.now(),bytes:0,requests:0};
 if(process.argv[2]==='journal-markup'){
  for(const session of ['257','252']){
   const url=HOST+'/Journals/'+session,raw=await capture(url,budget,'text/html'),html=new TextDecoder('utf-8',{fatal:true}).decode(raw);
   const anchors=[...html.matchAll(/<a\b[^>]*>[\s\S]*?<\/a>/gi)].map(m=>({index:m.index,markup:m[0].slice(0,500)})).filter(x=>/\/cco\/journals\/|>\s*(?:HTML|PDF)\s*</i.test(x.markup));
   const snippets=anchors.slice(0,6).map(a=>({anchor:a.markup,preceding:html.slice(Math.max(0,a.index-400),a.index)}));
   console.log('MNMARKUP '+JSON.stringify({session,sourceUrl:url,bodySha256:sha(raw),bodyBytes:raw.length,candidateAnchors:anchors.length,snippets}));
  }
  return;
 }
 if(process.argv[2]==='journals'){
  const discovery=['2027-minnesota-state-discovery-01-07-20261205.json','2027-minnesota-state-discovery-08-14-20261205.json','2027-minnesota-state-discovery-15-21-20261205.json','2027-minnesota-state-discovery-22-29-20261205.json','2027-state-vote-exception-discovery-20261205.json'].map(read);
  const extra=read('2027-minnesota-baseline-ordinal-crosswalk-20261206.json');
  const added=extra.sources.flatMap(s=>s.extras.filter(x=>x.choice&&x.dedupStatus==='no_matching_prior_or_discovered_tuple').map(x=>({...x,eventKey:x.panelEventKey})));
  const rows=[...base.priorReconciliation,...discovery.flatMap(m=>m.shards.flatMap(s=>s.records.filter(r=>r.target.kind==='mn').flatMap(r=>r.records))),...base.missingLocatorExceptions,...added];
  check(rows.length===3042&&new Set(rows.map(r=>r.lrlId+':'+r.eventKey)).size===3042,'CHOICE_SCOPE');
  const resolution=read('2027-minnesota-excluded-resolution-discovery-20261206.json');
  check(resolution.ownerIssue===1697&&resolution.sources.length===9,'RESOLUTION_DISCOVERY_SCOPE');
  const resolutionRows=resolution.sources.flatMap(s=>s.panels.flatMap(p=>p.dispositions.filter(d=>d.choice).map(d=>({eventKey:p.eventKey,date:p.date,lrlId:d.lrlId}))));
  check(resolutionRows.length===16,'RESOLUTION_CHOICE_COUNT');
  rows.push(...resolutionRows);
  check(rows.length===3058&&new Set(rows.map(r=>r.lrlId+':'+r.eventKey)).size===3058,'UPDATED_CHOICE_SCOPE');
  let matched=0,unmatched=0,sources=0,holds=0;
  for(const s of inventory.sessions){
   const dates=new Map;for(const r of rows.filter(r=>r.eventKey.split(':')[0]===s.key))dates.set(r.date,(dates.get(r.date)??0)+1);
   const url=HOST+'/Journals/'+s.key;
   try{
    const raw=await capture(url,budget,'text/html'),parsed=parseJournalIndex(new TextDecoder('utf-8',{fatal:true}).decode(raw),s.key,{isolateConflicts:true});
    const targets=[...dates].map(([date,count])=>({date,count,journal:parsed.entries.find(e=>e.date===date)??null}));const count=targets.filter(t=>t.journal).reduce((a,t)=>a+t.count,0);matched+=count;unmatched+=[...dates.values()].reduce((a,n)=>a+n,0)-count;sources++;
    console.log('MNINDEX_SOURCE '+JSON.stringify({session:s.key,label:s.label,members:s.members,sourceUrl:url,bodySha256:sha(raw),bodyBytes:raw.length,...parsed,targets,rawBodyRetained:false,servingEligible:false}));
   }catch(e){holds++;unmatched+=[...dates.values()].reduce((a,n)=>a+n,0);console.log('MNINDEX_HOLD '+JSON.stringify({session:s.key,sourceUrl:url,targets:[...dates].map(([date,count])=>({date,count})),state:/^[A-Z_]+$/.test(e.message)?e.message:'SOURCE_OR_PARSE_UNAVAILABLE'}))}
  }
  console.log('MNINDEX_SUMMARY '+JSON.stringify({sessions:14,sources,holds,choices:3058,matchedDateChoices:matched,unmatchedDateChoices:unmatched,requests:budget.requests,bytes:budget.bytes,rawBodiesRetained:0,newVotesInserted:0}));check(sources+holds===14&&matched+unmatched===3058,'ACCOUNTING');
 }else{
  const targets=inventory.sessions.filter(s=>Object.keys(s.excludedResolutionCounts).length);check(targets.length===9,'RESOLUTION_SCOPE');
  let completed=0,indexHolds=0,detailHolds=0,named=0,unlisted=0,panelHolds=0;
  for(const s of targets){
   let indexPin=null,id=null;
   try{
    const body=JSON.stringify({SessionKey:Number(s.key),sortOption:'BillNumber'});
    const raw=await capture(API,budget,'application/json',{method:'POST',headers:{'content-type':'application/json; charset=utf-8'},body});
    check(sha(raw)===s.bodySha256&&raw.length===s.bodyBytes&&sha(body)===s.requestBodySha256,'INDEX_PIN_CHANGED');
    const records=JSON.parse(raw.toString('utf8'));check(Array.isArray(records)&&records.length===s.summaryRows,'INDEX_COUNT');
    const ids=records.map(x=>String(x.Number??'').trim().toUpperCase().replace(/\s+/g,'')).filter(x=>/^(HC|HR)0*[1-9]\d{0,4}$/.test(x));
    check(ids.length===1&&s.excludedResolutionCounts[ids[0].slice(0,2)]===1,'NATIVE_ID_SCOPE');id=ids[0];
    indexPin={sourceUrl:API,bodySha256:sha(raw),bodyBytes:raw.length,requestBodySha256:sha(body),id};
   }catch(e){indexHolds++;console.log('MNRES_HOLD '+JSON.stringify({session:s.key,stage:'summary_index',state:/^[A-Z_]+$/.test(e.message)?e.message:'SOURCE_OR_PARSE_UNAVAILABLE'}));continue}
   const url=HOST+'/Votes/Details?SessionKey='+s.key+'&BillNumber='+id;
   try{
    const raw=await capture(url,budget,'text/html'),parsed=parseResolutionPanels(new TextDecoder('utf-8',{fatal:true}).decode(raw),s.key,id,base.people,s.members);
    const dispositions=parsed.panels.flatMap(p=>p.dispositions);named+=dispositions.filter(d=>d.choice).length;unlisted+=dispositions.filter(d=>d.status==='not_named_no_choice_inferred').length;panelHolds+=parsed.holds.length;completed++;
    console.log('MNRES_SOURCE '+JSON.stringify({session:s.key,members:s.members,indexPin,nativeId:id,sourceUrl:url,bodySha256:sha(raw),bodyBytes:raw.length,...parsed,rawBodyRetained:false,servingEligible:false}));
   }catch(e){detailHolds++;console.log('MNRES_HOLD '+JSON.stringify({session:s.key,stage:'detail',indexPin,nativeId:id,sourceUrl:url,state:/^[A-Z_]+$/.test(e.message)?e.message:'SOURCE_OR_PARSE_UNAVAILABLE',rawBodyRetained:false,servingEligible:false}))}
  }
  console.log('MNRES_SUMMARY '+JSON.stringify({targets:9,completed,indexHolds,detailHolds,named,unlisted,panelHolds,requests:budget.requests,bytes:budget.bytes,rawBodiesRetained:0,newVotesInserted:0}));check(completed+indexHolds+detailHolds===9,'ACCOUNTING');
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(()=>{console.error('Bounded Minnesota index verification failed closed');process.exitCode=1});
