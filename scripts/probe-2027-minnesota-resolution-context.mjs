// #1697: frozen resolution-only detail/journal diagnostic; no serving or admission.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {buildQueue} from './probe-2027-minnesota-routed-journal-rolls.mjs';
import {capture} from './probe-2027-minnesota-targeted-journal-questions.mjs';
import {htmlSegments,extractRolls,canonicalRoster} from './probe-2027-minnesota-journal-recovery.mjs';
const read=n=>JSON.parse(readFileSync('docs/evaluation/source-proof/2027-minnesota-'+n+'.json','utf8')),sha=v=>createHash('sha256').update(v).digest('hex'),key=x=>x.lrlId+':'+x.eventKey;
const people={'15393':'Dorholt','15496':'Munson','15524':'Cantrell'};
const check=(v,c)=>{if(!v)throw Error(c)};
function clean(s){return String(s??'').replace(/<[^>]+>/g,' ').replace(/&nbsp;|&#160;/gi,' ').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&apos;|&#39;|&rsquo;/gi,"'").replace(/&#(\d+);/g,(_m,n)=>String.fromCodePoint(+n)).normalize('NFKC').replace(/\s+/g,' ').trim()}
const normBill=s=>s.toUpperCase().replace(/[.\s]/g,'').replace(/^HCR(?:NO)?0*(\d+)$/,'HC$1').replace(/^(HC|HR)(?:NO)?0*(\d+)$/,'$1$2');
const names=s=>[...s.matchAll(/<td(?:\s[^>]*)?>([^<]*)/gi)].map(m=>clean(m[1])).filter(Boolean);
function parseResolutionPanel(html,t){
 const pieces=html.split(/<div class="collapsible-panel"/i).slice(1);
 check(pieces.length>0&&pieces.length<=1000,'PANEL_COUNT');
 const ordinal=Number(t.eventKey.split(':').at(-1)),p=pieces[ordinal-1];
 check(p&&ordinal>0,'ORDINAL_MISSING');
 const summary=p.match(/<tbody>[\s\S]*?<\/tbody>/i)?.[0],head=p.match(/<div class="panel-content">[\s\S]*?Those who voted in the affirmative were:/i)?.[0],ys=p.match(/Those who voted in the affirmative were:[\s\S]*?<\/table>/i)?.[0],ns=p.match(/Those who voted in the negative were:[\s\S]*?<\/table>/i)?.[0];
 check(summary&&head&&ys&&ns,'PANEL_COMPONENTS');
 const cells=[...summary.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(m=>m[1]);
 check(cells.length===7,'SUMMARY_CELLS');
 const [b,ds,am,yt,nt,pg,dt]=cells.map(clean),loc=/^\d+$/.test(pg)&&+pg>0?pg:null;
 const m=/^(\d{2})\/(\d{2})\/(\d{4})$/.exec(dt);
 check(m&&m[3]+'-'+m[1]+'-'+m[2]===t.detailDate&&normBill(b)===t.bill&&loc===t.detailPage&&/^\d{1,3}$/.test(yt)&&/^\d{1,3}$/.test(nt)&&+yt===t.yeas&&+nt===t.nays,'DETAIL_IDENTITY_TUPLE');
 const h=[...head.matchAll(/<h3\b[^>]*>([\s\S]*?)<\/h3>/gi)];check(h.length===2,'HEADING_COUNT');
 const tally=/^(\d+)\s+YEA and (\d+)\s+Nay$/i.exec(clean(h[1][1]));
 check(tally&&+tally[1]===t.yeas&&+tally[2]===t.nays&&clean(head).includes('Date: '+dt)&&(!loc||clean(head).includes('Journal Page '+loc+' -')),'HEADING_TUPLE');
 const description=[clean(h[0][1]),clean(head.slice(h[0].index+h[0][0].length,h[1].index))].filter(Boolean).join(' ');
 check(description&&description===ds,'HEADING_DESCRIPTION');
 const yes=names(ys),no=names(ns),roster=canonicalRoster(yes,no);
 check(yes.length===t.yeas&&no.length===t.nays&&roster,'ROSTER_COUNT_OR_DUPLICATE');
 const surname=people[t.lrlId],choice=yes.includes(surname)?'yea':no.includes(surname)?'nay':null;
 check(choice===t.choice,'NAMED_CHOICE');
 return {ordinal,description,amendment:am,canonicalRosterSha256:roster,namedListSha256:sha(JSON.stringify([yes,no]))};
}

const safe={originalRetained:false,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0,newStrongPromotion:false};
export function queue(){
 const disc=read('excluded-resolution-discovery-20261206'),ledger=read('candidate-evidence-ledger-20261206'),broad=[1,2,3].flatMap(i=>read('broad-replay-results-20261207-part-0'+i).rows),routes=buildQueue().targets;
 check(disc.records.length===16&&disc.sources.length===9&&disc.ownerIssue===1697,'DISCOVERY_SCOPE');
 const groups=new Map;
 for(const d of disc.records){
  const p=broad.filter(x=>key(x)===key(d)&&x.reason==='DETAIL_IDENTITY_TUPLE'),l=ledger.rows.find(x=>x.key===key(d));
  check(p.length===1&&l&&!['DUAL_PARSER','FULL_ROSTER_AND_QUESTION'].includes(l.tier)&&p[0].detailSourceUrl===d.sourceUrl&&p[0].detailBodySha256===d.bodySha256&&p[0].detailDate===d.date&&p[0].choice===d.choice,'FROZEN_ROW');
  const j=routes.find(x=>x.htmlUrl===p[0].journalSourceUrl);check(j?.date===d.date,'ROUTE');
  if(!groups.has(d.sourceUrl))groups.set(d.sourceUrl,[]);
  groups.get(d.sourceUrl).push({d,p:p[0],j});
 }
 const all=[...groups.values()];return [all.slice(0,5).flat(),all.slice(5).flat()];
}
async function main(){
 check(process.argv.length===2&&process.env.GITHUB_REPOSITORY==='killjoy00/votepredict'&&process.env.GITHUB_EVENT_NAME==='pull_request'&&process.env.GITHUB_HEAD_REF==='evidence/1697-mn-source-verification-checkpoint'&&process.env.GITHUB_RUN_ATTEMPT==='1'&&/^\d+$/.test(process.env.GITHUB_RUN_ID??'')&&!process.env.NEON_API_KEY&&!process.env.DATABASE_URL&&!process.env.NEON_DATABASE_URL&&!process.env.DATABASE_URL_UNPOOLED,'KEYLESS_GATE');
 const shard=Number(process.env.VOTEPREDICT_RESOLUTION_SHARD),rows=queue()[shard];check(rows,'SHARD');
 const allow=new Map;for(const {d,p} of rows)for(const [url,digest,bytes] of [[d.sourceUrl,d.bodySha256,d.bodyBytes],[p.journalSourceUrl,p.journalBodySha256,p.journalBodyBytes]]){check(/^https:\/\/www\.house\.mn\.gov\/(?:Votes\/Details\?SessionKey=\d+&BillNumber=H[CR]\d+|cco\/journals\/20(?:19-20|21-22)\/J\d+\.htm)$/.test(url)&&/^[a-f0-9]{64}$/.test(digest)&&bytes>0&&bytes<=2097152,'SOURCE_SCOPE');if(allow.has(url))check(allow.get(url).digest===digest&&allow.get(url).bytes===bytes,'PIN_CONFLICT');allow.set(url,{digest,bytes})}
 check(allow.size<=15&&[...allow.values()].reduce((s,x)=>s+x.bytes,0)<=33554432,'SHARD_BUDGET');
 const cache=new Map,budget={bytes:0},start=Date.now(),out=[];
 async function get(url){const pin=allow.get(url);check(pin,'URL_SCOPE');if(!cache.has(url)){check(cache.size<15&&Date.now()-start<180000&&budget.bytes<33554432,'BUDGET');try{cache.set(url,{data:await capture(url,budget)})}catch(e){cache.set(url,{error:e})}}const v=cache.get(url);if(v.error)throw v.error;check(v.data.raw.length===pin.bytes&&sha(v.data.raw)===pin.digest,'SOURCE_PIN_DRIFT');return v.data.html;}
 for(const {d,p,j} of rows){const base={key:key(d),bill:d.bill,date:d.date,detailPage:d.journalPage,choice:d.choice,yeas:d.yeas,nays:d.nays,detail:{url:d.sourceUrl,sha256:d.bodySha256,bytes:d.bodyBytes},journal:{url:p.journalSourceUrl,sha256:p.journalBodySha256,bytes:p.journalBodyBytes},...safe};try{
  const panel=parseResolutionPanel(await get(d.sourceUrl),{...p,detailPage:d.journalPage});check(panel.description===d.publisherDescription&&panel.amendment===d.publisherAmendment,'FROZEN_DESCRIPTION');
  const parsed=htmlSegments(await get(p.journalSourceUrl),j.date,j.day),{rolls,stages}=extractRolls(parsed),same=rolls.filter(x=>x.yeas===d.yeas&&x.nays===d.nays&&x.choices[d.lrlId]===d.choice&&x.canonicalRosterSha256===panel.canonicalRosterSha256);
  const page=same.filter(x=>!d.journalPage||(+d.journalPage>=x.firstPrintedPage&&+d.journalPage<=x.lastPrintedPage));
  const context=page.map(x=>{const [id,i]=x.rollId.split(':').map(Number),seg=parsed.segments.find(y=>y.id===id),prior=seg.blocks.slice(Math.max(0,i-240),i).filter(y=>/resolution|H\.\s*[CR]\.\s*(?:R\.\s*)?No\.|suspend|moved|amend/i.test(y.s)).map(y=>({page:y.page,text:y.s.slice(0,900),sha256:sha(y.s)}));return {...x,prior:prior.slice(-15)}});
  // If the strict extraction omits a question, record the exact tally-neighborhood only for review, not a match.
  const tallyHints=parsed.segments.flatMap(s=>s.blocks.flatMap((b,i)=>{if(!b.s.includes('There were '+d.yeas+' yeas and '+d.nays+' nays as follows:'))return [];return [{page:b.page,tally:b.s,preceding:s.blocks.slice(Math.max(0,i-4),i).map(y=>({page:y.page,text:y.s.slice(0,900)}))}]}));
  out.push({...base,panel,stages,fullRosterMatches:same.length,pageMatches:page.length,matches:context,tallyHints:tallyHints.slice(0,15),status:'RESOLUTION_REVIEW_REQUIRED'});
 }catch(e){out.push({...base,status:'HOLD',reason:/^[A-Z_]+$/.test(e.message)?e.message:'SOURCE_OR_PARSE_UNAVAILABLE'})}}
 check(out.length===rows.length&&new Set(out.map(x=>x.key)).size===rows.length,'ACCOUNTING');
 for(const x of out)console.log('MNRESOLUTION_ROW '+JSON.stringify(x));
 console.log('MNRESOLUTION_SUMMARY '+JSON.stringify({shard,targets:out.length,reviewable:out.filter(x=>x.status==='RESOLUTION_REVIEW_REQUIRED').length,holds:out.filter(x=>x.status==='HOLD').length,requests:cache.size,bytes:budget.bytes,rawBodiesRetained:0,newVotesInserted:0}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error('Resolution replay failed closed:',/^[A-Z_]+$/.test(e.message)?e.message:'ERROR');process.exitCode=1});
