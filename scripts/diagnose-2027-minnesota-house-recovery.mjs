// #1697 isolated diagnostic for archive-operator-supplied public originals. No network, database, workflow or admission writes.
import {readFileSync,statSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';

function check(x,c){if(!x)throw Error(c)}

function decode(s){return s.replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(+n)).replace(/&#x([a-f0-9]+);/gi,(_,n)=>String.fromCodePoint(parseInt(n,16))).replace(/&amp;/g,"&").replace(/&quot;/g,'"').replace(/&apos;|&#39;/g,"'").replace(/&nbsp;/g," ").replace(/&lt;/g,"<").replace(/&gt;/g,">")}

function clean(s){return decode(String(s??"").replace(/<[^>]+>/g," ")).replace(/\s+/g," ").trim()}

function billId(s){return s.toUpperCase().replace(/^([HS])\.?F\.?\s*(?:NO\.?\s*)?0*(\d+)$/,"$1F$2")}

function nameId(s){return s.normalize("NFKD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim()}

function lines(s){return String(s??"").split(/<br\s*\/?>/i).map(clean).filter(Boolean)}

function names(s){return [...String(s??"").matchAll(/<td(?:\s[^>]*)?>([^<]*)/gi)].map(m=>clean(m[1])).filter(Boolean)}

function scope(url){const m=/^https:\/\/www\.house\.mn\.gov\/Votes\/Details\?SessionKey=(239|246|249|251|252|257)&BillNumber=([HS]F)0*(\d+)$/.exec(url);check(m,"SOURCE_SCOPE");return{session:m[1],bill:m[2]+m[3]}}

function parsePanel(panel,ordinal,url){
 const target=scope(url),summary=panel.match(/<tbody>[\s\S]*?<\/tbody>/i)?.[0],heading=panel.match(/<div class="panel-content">[\s\S]*?Those who voted in the affirmative were:/i)?.[0],affirmative=panel.match(/Those who voted in the affirmative were:[\s\S]*?<\/table>/i)?.[0],negative=panel.match(/Those who voted in the negative were:[\s\S]*?<\/table>/i)?.[0];
 check(summary&&heading&&affirmative&&negative,"PANEL_COMPONENT_MISSING");
 const cells=[...summary.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(m=>m[1]);check(cells.length===7,"SUMMARY_CELL_COUNT");
 const [billCell,descCell,amendmentCell,yeaCell,nayCell,pageCell,dateCell]=cells,bill=billId(clean(billCell)),yt=clean(yeaCell),nt=clean(nayCell),journalPage=clean(pageCell),dt=clean(dateCell);
 check(bill===target.bill,"BILL_SCOPE");check(/^\d{1,3}$/.test(yt)&&/^\d{1,3}$/.test(nt),"SUMMARY_TALLY");
 const yeas=+yt,nays=+nt;check(yeas+nays>0&&yeas+nays<=134,"TALLY_RANGE");
 const d=/^(\d{2})\/(\d{2})\/(\d{4})$/.exec(dt);check(d,"DATE");const date=d[3]+"-"+d[1]+"-"+d[2];check(!Number.isNaN(Date.parse(date))&&new Date(date).toISOString().slice(0,10)===date,"DATE");
 check(/^\d+$/.test(journalPage),"LOCATOR_MISSING");
 const h=[...heading.matchAll(/<h3\b[^>]*>([\s\S]*?)<\/h3>/gi)];check(h.length===2,"HEADING_COUNT");
 const t=/^(\d+)\s+YEA and (\d+)\s+Nay$/i.exec(clean(h[1][1]));check(t&&+t[1]===yeas&&+t[2]===nays,"HEADING_TALLY_MISMATCH");
 const ht=clean(heading);check(ht.includes("Date: "+dt)&&ht.includes("Journal Page "+journalPage+" -"),"HEADING_DATE_OR_LOCATOR");
 const publisherDescription=lines(descCell),publisherAmendment=lines(amendmentCell),publisherHeading=clean(h[0][1]),detailLabel=clean(heading.slice(h[0].index+h[0][0].length,h[1].index));
 check(publisherDescription.length>0&&[publisherHeading,detailLabel].filter(Boolean).join(" ")===publisherDescription.join(" "),"HEADER_DESCRIPTION_MISMATCH");
 const yes=names(affirmative),no=names(negative),all=[...yes,...no];check(yes.length===yeas&&no.length===nays,"NAME_COUNT_MISMATCH");check(new Set(all.map(nameId)).size===all.length,"DUPLICATE_NAME");
 const b=billId(publisherDescription[0]),hasBillHeading=/^[HS]F\d+$/.test(b);check(!hasBillHeading||b===bill,"HEADER_BILL_MISMATCH");
 return{eventKey:target.session+":"+bill+":"+date+":"+journalPage+":"+ordinal,bill,date,journalPage,ordinal,yeas,nays,publisherDescription,publisherAmendment,publisherHeading,hasBillHeading,yes,no};
}

function parsePanels(html,url){scope(url);const pieces=String(html).split(/<div class="collapsible-panel"/i).slice(1);check(pieces.length>0&&pieces.length<=1000,"PANEL_COUNT");const panels=[],holds=[];for(let i=0;i<pieces.length;i++)try{panels.push(parsePanel(pieces[i],i+1,url))}catch(e){holds.push({panelOrdinal:i+1,reason:e.message})}check(new Set(panels.map(p=>p.eventKey)).size===panels.length,"DUPLICATE_EVENT");return{panels,holds,totalPanels:pieces.length}}

function compare(doc,parsed){const map=new Map(parsed.panels.map(p=>[p.eventKey,p])),seen=new Set(),records=[];
 for(const v of doc.votes){const lrlId=v.lrlId??doc.lrlId,key=lrlId+":"+v.eventKey;check(["15393","15496","15524"].includes(lrlId)&&!seen.has(key),"PRIOR_IDENTITY");seen.add(key);const surname={"15393":"Dorholt","15496":"Munson","15524":"Cantrell"}[lrlId];check(v.sourceName===surname&&v.url===doc.url,"PRIOR_SOURCE");const p=map.get(v.eventKey);if(!p){records.push({lrlId,eventKey:v.eventKey,status:"event_key_unmatched",requiresJournal:true});continue}
 const yes=p.yes.filter(n=>n===surname).length,no=p.no.filter(n=>n===surname).length,fields=[];if(p.date!==v.date)fields.push("date");if(p.journalPage!==v.journalPage)fields.push("journalPage");if(p.yeas!==v.yeas)fields.push("yeas");if(p.nays!==v.nays)fields.push("nays");if(yes+no!==1||v.choice!==(yes===1?"yea":"nay"))fields.push("namedChoice");
 const legacy=v.motion.replace(/\s+/g," ").trim(),publisherMotion=p.publisherDescription.slice(p.hasBillHeading?1:0).join(" "),filtered=p.publisherDescription.slice(1).filter(x=>!/^(Bill #|Description|Amendment|Yeas|Nays|J pg\.|Date)$/i.test(x)).join(" "),spill=/\d+\s+YEA and \d+\s+Nay Date:/i.test(legacy);
 const motionDisposition=legacy===publisherMotion?"exact_label_match":spill&&!p.hasBillHeading?"confirmed_cross_panel_spill":spill?"cross_panel_spill_requires_review":p.hasBillHeading&&legacy===filtered?"legacy_filtered_label":"publisher_label_difference";
 records.push({lrlId,eventKey:v.eventKey,status:fields.length?"identity_or_vote_mismatch":"named_choice_and_tally_match",mismatchingFields:fields,legacyMotionLength:legacy.length,legacySpill:spill,motionDisposition,publisherHeading:p.publisherHeading,publisherMotion,publisherAmendment:p.publisherAmendment,requiresJournal:true,questionAndOutcomeVerified:false})}
 return{priorChoices:doc.votes.length,matched:records.filter(r=>r.status==="named_choice_and_tally_match").length,records,sourcePanelHolds:parsed.holds,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0}}

export {parsePanel,parsePanels,compare};
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
 const [url,inputPath]=process.argv.slice(2);
 const failed=new Set(['HF2128','HF1952','SF0970','SF0972','HF1065','HF4293','SF4410','SF4091','SF0959','SF2677','SF1098','SF4062','HF4300','HF4366']);
 check(process.argv.length===4&&url?.startsWith('https://www.house.mn.gov/Votes/Details?SessionKey=257&BillNumber=')&&failed.has(url.split('BillNumber=')[1]),'FROZEN_SCOPE');
 const baseline=JSON.parse(readFileSync('docs/evaluation/source-proof/2027-incoming-house-original-recovery-baseline-20261202.json','utf8'));
 const doc=baseline.canonicalDocuments.find(d=>d.url===url);check(baseline.ownerIssue===1697&&doc,'BASELINE_SCOPE');
 const size=statSync(inputPath).size;check(size>0&&size<=2097152,'SIZE');
 const raw=readFileSync(inputPath);check(raw.length===size,'SIZE_CHANGED');
 const bodySha256=createHash('sha256').update(raw).digest('hex'),parsed=parsePanels(new TextDecoder('utf-8',{fatal:true}).decode(raw),url),diagnostic=compare(doc,parsed);
 console.log(JSON.stringify({schemaVersion:'2027-minnesota-house-panel-diagnostic-v1',ownerIssue:1697,sourceUrl:url,bodySha256,bodyBytes:raw.length,priorBodySha256:doc.oldBodySha,exactByteMatch:bodySha256===doc.oldBodySha,totalPanels:parsed.totalPanels,...diagnostic,archiveAdmissionAllowed:false},null,2));
 if(diagnostic.matched!==diagnostic.priorChoices||diagnostic.sourcePanelHolds.length)process.exitCode=1;
}
