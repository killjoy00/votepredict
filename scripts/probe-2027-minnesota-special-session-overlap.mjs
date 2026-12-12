// #1697: public-only exact source pin, full named roll and session/date crosswalk.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {parsePanels} from './diagnose-2027-minnesota-house-recovery.mjs';
import {blocksFor,readNames,capture} from './probe-2027-minnesota-targeted-journal-questions.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex');
const check=(x,e)=>{if(!x)throw Error(e)};
const people={'15496':'Munson','15524':'Cantrell'};
const journalByDate={'2019-05-25':{session:'251',date:'2019-05-24',day:1,url:'https://www.house.mn.gov/cco/journals/2019-20/J0524001.htm'},'2020-06-12':{session:'252',date:'2020-06-12',day:1,url:'https://www.house.mn.gov/cco/journals/2019-20/J0612001.htm'}};
const normalize=s=>s.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const rosterHash=(yes,no)=>sha(JSON.stringify([yes.map(normalize).sort(),no.map(normalize).sort()]));
export function journalRolls(html,date,day){
 const {blocks,headers}=blocksFor(html,date,day),rolls=[];
 const pattern=/^((?:The|the) (?:question|vote) (?:was taken|recurred) on .+? and the roll was called\.)\s*There were (\d{1,3}) yeas and (\d{1,3}) nays as follows:$/i;
 for(let i=0;i<blocks.length;i++){
  let m=pattern.exec(blocks[i].s),j=i;
  if(!m&&/^The (?:question|vote) (?:was taken|recurred) on /i.test(blocks[i].s)&&blocks[i+1]){m=pattern.exec(blocks[i].s+' '+blocks[i+1].s);if(m)j++}
  if(!m)continue;const yeas=+m[2],nays=+m[3];
  if(yeas+nays<1||yeas+nays>134||!/^Those who voted in the affirmative were:$/i.test(blocks[j+1]?.s??''))continue;
  const yes=readNames(blocks,j+2,yeas);if(!yes)continue;
  let next=j+2+yeas;if(/^Those who voted in the negative were:$/i.test(blocks[next]?.s??''))next++;else if(nays)continue;
  const no=readNames(blocks,next,nays);if(!no)continue;next+=nays;
  if(new Set([...yes,...no].map(normalize)).size!==yeas+nays)continue;
  const outcome=blocks[next]?.s??'';
  if(!/^(?:The (?:bill|motion|amendment|resolution|question|report|conference committee report|first portion|second portion)\b.{0,300}(?:prevailed|adopted|passed|repassed|concurred|agreed to|not prevail|not adopted|not pass|not passed|lost|failed)\.?|So it was the judgment of the House\b.{0,300}\.)$/i.test(outcome))continue;
  const before=blocks.slice(Math.max(0,i-20),i);
  const context=before.filter(x=>/\b(?:moved|motion|amendment|offered|read for the third time|placed upon|reported to the House)\b/i.test(x.s)&&x.s.length<=1500).slice(-5).map(x=>({page:x.page,text:x.s}));
  rolls.push({rollBlock:i,question:m[1],outcome,yeas,nays,firstPrintedPage:blocks[i].page,lastPrintedPage:blocks[next].page,rosterSha256:rosterHash(yes,no),journalContextSha256:sha(blocks.slice(i,next+1).map(x=>x.page+':'+x.s).join('\n')),context,namedChoices:Object.fromEntries(Object.entries(people).map(([id,n])=>[id,yes.includes(n)?'yea':no.includes(n)?'nay':null]))});
 }
 return{headers,rolls};
}
async function main(){
 check(process.argv.length===2&&process.env.GITHUB_REPOSITORY==='killjoy00/votepredict'&&process.env.GITHUB_EVENT_NAME==='pull_request'&&process.env.GITHUB_HEAD_REF==='evidence/1697-mn-source-verification-checkpoint'&&process.env.GITHUB_RUN_ATTEMPT==='1'&&/^\d+$/.test(process.env.GITHUB_RUN_ID??'')&&!process.env.NEON_API_KEY&&!process.env.DATABASE_URL&&!process.env.NEON_DATABASE_URL,'KEYLESS_GATE');
 const m=JSON.parse(readFileSync('docs/evaluation/source-proof/2027-minnesota-cross-session-overlap-20261206.json','utf8'));
 check(m.ownerIssue===1697&&m.crossSessionOverlapGroups.length===16,'SCOPE');
 const rows=m.crossSessionOverlapGroups.flatMap(g=>g.records);const budget={bytes:0},start=Date.now();
 const detailPins=[...new Map(rows.map(r=>[r.sourceUrl,r])).values()];check(detailPins.length===2,'DETAIL_SCOPE');
 const allPanels=new Map;for(const p of detailPins){
  check(/^https:\/\/www\.house\.mn\.gov\/Votes\/Details\?SessionKey=(251|252)&BillNumber=HF0005$/.test(p.sourceUrl),'DETAIL_SCOPE');
  const {raw,html}=await capture(p.sourceUrl,budget);check(sha(raw)===p.bodySha256&&raw.length===p.bodyBytes,'DETAIL_PIN_CHANGED');
  const result=parsePanels(html,p.sourceUrl);check(result.holds.length===0,'PANEL_HOLDS');
  for(const panel of result.panels)allPanels.set(panel.eventKey,panel);
  console.log('MNALIAS_DETAIL '+JSON.stringify({sourceUrl:p.sourceUrl,bodySha256:sha(raw),bodyBytes:raw.length,totalPanels:result.totalPanels,rawBodyRetained:false}));
 }
 const journals={};
 for(const [detailDate,j] of Object.entries(journalByDate)){
  try{check(Date.now()-start<180000,'BUDGET');const {raw,html}=await capture(j.url,budget),result=journalRolls(html,j.date,j.day);journals[detailDate]={...j,...result,bodySha256:sha(raw),bodyBytes:raw.length};console.log('MNALIAS_JOURNAL '+JSON.stringify({...j,bodySha256:sha(raw),bodyBytes:raw.length,headers:result.headers,parsedRolls:result.rolls.length,rawBodyRetained:false}));}
  catch(e){console.log('MNALIAS_HOLD '+JSON.stringify({...j,state:/^[A-Z_]+$/.test(e.message)?e.message:'SOURCE_OR_PARSE_UNAVAILABLE'}))}
 }
 let confirmed=0;for(const group of m.crossSessionOverlapGroups){
  const [a,b]=group.records,pa=allPanels.get(a.eventKey),pb=allPanels.get(b.eventKey);
  const signature=p=>p?JSON.stringify([p.bill,p.date,p.journalPage,p.ordinal,p.yeas,p.nays,p.publisherDescription,p.publisherAmendment,p.publisherHeading,rosterHash(p.yes,p.no)]):null;
  const panelsEqual=!!pa&&!!pb&&signature(pa)===signature(pb),surname=people[a.lrlId];
  const validChoice=p=>!!p&&p.yeas===a.yeas&&p.nays===a.nays&&(a.choice==='yea'?p.yes:p.no).includes(surname);
  const j=journals[a.date],matches=j&&pa&&panelsEqual&&validChoice(pa)&&validChoice(pb)?j.rolls.filter(r=>r.rosterSha256===rosterHash(pa.yes,pa.no)&&r.yeas===a.yeas&&r.nays===a.nays&&r.namedChoices[a.lrlId]===a.choice&&+a.journalPage>=r.firstPrintedPage&&+a.journalPage<=r.lastPrintedPage):[];
  // Full named roll hash, tally, page span, and unique journal roll identify the occurrence. Preserve civil date and legislative date separately.
  const match=matches.length===1?matches[0]:null;
  const canonical=match?group.records.find(x=>x.eventKey.startsWith(j.session+':')):null;
  if(canonical)confirmed++;
  console.log('MNALIAS_GROUP '+JSON.stringify({lrlId:a.lrlId,keys:[a.eventKey,b.eventKey],panelsEqual,publisherDescription:pa?.publisherDescription??null,publisherAmendment:pa?.publisherAmendment??null,matchingJournalRolls:matches.length,status:canonical?'confirmed_source_alias':'hold',canonicalKey:canonical?.eventKey??null,journal:match?{sourceUrl:j.url,bodySha256:j.bodySha256,bodyBytes:j.bodyBytes,legislativeDate:j.date,detailDate:a.date,...match}:null,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0}));
 }
 console.log('MNALIAS_SUMMARY '+JSON.stringify({groups:16,confirmed,held:16-confirmed,rawBodiesRetained:0,newVotesInserted:0,bytes:budget.bytes}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error('Keyless overlap review failed closed:',/^[A-Z_]+$/.test(e.message)?e.message:'ERROR');process.exitCode=1});
