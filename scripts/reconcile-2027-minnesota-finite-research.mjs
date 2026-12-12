// Offline-only reconciliation of immutable #1697 finite research logs.
// No network calls, archive, production, promotion or deployment.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {canonicalRoster} from './probe-2027-minnesota-journal-recovery.mjs';
const dir='docs/evaluation/source-proof/';
const read=n=>JSON.parse(readFileSync(dir+n+'.json','utf8'));
const hash=s=>createHash('sha256').update(s).digest('hex');
const blob=p=>{const b=readFileSync(p);return createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex')};
const check=(x,m)=>{if(!x)throw Error(m)};
const safe={originalRetained:false,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0,activationAllowed:false,newStrongPromotion:false,independentReviewRequired:true};
const manifest=read('2027-minnesota-finite-research-execution-index-20261212');
check(blob(dir+'2027-minnesota-finite-research-execution-index-20261212.json')==='ffa1995dd53f38dc6fb6a185d224f2fb62cf4c09','manifest');
const old=read('2027-minnesota-independent-review-unified-index-v11-20261211'),census=read('2027-minnesota-residual-candidate-census-v11-20261211'),base=read('2027-minnesota-baseline-acceptance-crosswalk-20261207');
const prior=new Set(old.rows.map(r=>r.key)),baseKeys=new Set(base.rows.map(r=>r.key)),censusBy=new Map(census.rows.map(r=>[r.key,r]));
check(prior.size===407&&baseKeys.size===533&&censusBy.size===3042,'prior denominators');
const manual={
'249:HF1555:2019-04-29:4846:16':['0:1177','Parent Nash amendment recurred after distinct nested Nash question; explicit HF1555 nested anchor.'],
'249:HF1555:2019-04-29:4851:19':['0:1629','Explicit Lucero amendment to Runbeck, distinct same-page roster-identical parent recurrence.'],
'249:HF1555:2019-04-29:4851:20':['0:1764','Explicit Runbeck parent recurrence after distinct Lucero nested roll.'],
'249:SF802:2019-04-29:5111:12':['0:9371','Appeal of Speaker on Franson amendment; explicit SF802 anchor and Neu appeal, not passage.'],
'249:SF802:2019-04-29:5132:22':['0:11003','Parent Drazkowski amendment recurred after distinct nested Drazkowski roll.'],
'249:HF2208:2019-04-23:4194:1':['0:14856','Albright re-referral motion, explicit committee and bill, not passage.'],
'249:HF2208:2019-04-23:4205:3':['0:15321','Lesch parent recurrence after distinct Haley nested amendment.'],
'249:HF2400:2019-04-23:4005:1':['0:5615','Kresha re-referral motion, explicit bill and committee.'],
'249:HF2400:2019-04-23:4022:5':['0:6401','Explicit first portion of Youakim amendment to Kresha; second portion was voted on first and is distinct.'],
'249:HF2400:2019-04-23:4028:8':['0:6895','Scott parent amendment as amended, after separate Youakim nested amendment.'],
'249:HF2400:2019-04-23:4031:10':['0:7306','Scott amendment recurrence after call-of-House procedure; explicit bill anchor.'],
'249:HF2400:2019-04-23:4032:11':['0:7585','Bennett amendment recurrence after call-of-House procedure; explicit bill anchor.'],
'249:HF2400:2019-04-23:4165:28':['0:11863','Demuth parent recurrence after distinct Kresha nested amendment.'],
'249:HF2400:2019-04-23:4191:46':['0:14566','Exact Ecklund et al multi-mover amendment anchor.'],
'249:SF2227:2019-04-30:5444:1':['0:5779','Explicit Kiel amendment to Nelson, M., amendment; raw nested classifier discrepancy preserved.'],
'249:HF2414:2019-04-25:4361:8':['0:2250','Franson parent recurrence after separate Franson nested amendment.'],
'249:HF2414:2019-04-25:4367:15':['0:3222','Explicit Zerwas and Franson joint amendment, distinct exact page.'],
'239:HF3172:2014-04-03:9031:1':['0:1191','Explicit Loon amendment to Carlson amendment as amended.'],
'239:HF3172:2014-04-03:9322:3':['0:5735','Explicit first portion of Holberg amendment.'],
'239:HF3172:2014-04-03:9370:17':['0:8482','Franson and Schomacker parent recurrence following Faust nested amendment.'],
'239:HF2531:2014-05-15:11074:5':['0:5620','Peppin refusal to adopt conference report; explicit motion and bill.'],
'239:HF2531:2014-05-15:11075:6':['0:5756','Explicit Laine conference report adoption recurrence; distinct Peppin refusal.'],
'239:HF3169:2014-05-15:10849:3':['0:195','Metsa concurrence in Senate amendments; not repassage roll.'],
'239:SF1770:2014-05-15:10873:1':['0:1675','Explicit Bly nested amendment to Hortman.'],
'239:SF1770:2014-05-15:10874:2':['0:1815','Explicit Liebling nested amendment to Hortman.'],
'239:SF1770:2014-05-15:10875:3':['0:1950','Hortman parent amendment recurrence after distinct Liebling nested amendment.'],
'239:SF1770:2014-05-15:10881:4':['0:2171','Explicit Holberg amendment to her own amendment.'],
'239:SF2255:2014-05-15:10858:1':['0:581','Explicit Runbeck nested amendment, exact page and distinct ordinal.'],
'239:SF2255:2014-05-15:10861:2':['0:738','Second explicit Runbeck nested amendment, exact distinct page and ordinal.'],
'239:SF2255:2014-05-15:10864:3':['0:906','Explicit Scott nested amendment.'],
'239:SF2255:2014-05-15:10864:4':['0:1040','Albright parent recurrence after separate Scott nested roll.'],
'239:HF1233:2013-05-17:5418:44':['0:11458','Explicit Huntley conference report adoption, not repassage.'],
'239:HF1823:2013-05-17:4851:2':['0:2306','Daudt appeal of Speaker pro tempore Hortman decision, explicit HF1823 anchor.'],
'239:HF1823:2013-05-17:4852:3':['0:2441','Explicit Daudt motion to lay bill on table, failed.'],
'239:HF270:2013-05-17:4847:1':['0:1743','Explicit Hausman amendment to her amendment.'],
'239:HF270:2013-05-17:4848:2':['0:1878','Hausman parent recurrence after distinct nested amendment.'],
'239:HF729:2013-04-15:2998:2':['0:9688','Explicit Winkler amendment to Mahoney amendment as amended.'],
'239:HF729:2013-04-15:3073:6':['0:11412','Explicit Albright nested amendment to Zellers.'],
'239:HF729:2013-04-15:3073:7':['0:11555','Explicit Kieffer nested amendment to Zellers, separate roll.'],
'239:HF729:2013-04-15:3074:8':['0:11696','Explicit Leidiger nested amendment to Zellers.'],
'239:HF729:2013-04-15:3077:10':['0:11984','Explicit Johnson, S., nested amendment to Anderson, S.'],
'239:HF729:2013-04-15:3086:14':['0:12643','Explicit Radinovich nested amendment to Zerwas.'],
'239:HF853:2013-04-11:2348:3':['0:4737','Explicit Benson, M., nested amendment to Drazkowski.'],
'239:HF853:2013-04-11:2348:4':['0:4872','Drazkowski parent recurrence after separate Benson nested roll.'],
'239:HF1444:2013-05-19:5962:11':['0:1518','Explicit Hornstein conference report adoption, not repassage.'],
'239:HF677:2013-05-19:6293:10':['0:7000','Explicit Lenczewski conference report adoption, not repassage.'],
'239:HF894:2013-05-19:6011:2':['0:2929','Explicit Simon conference report adoption, not repassage.'],
'239:HF2835:2014-03-31:8585:1':['0:5600','Explicit Drazkowski re-referral, not passage.'],
'257:SF970:2021-04-22:6326:20':['0:13265','Publisher date unchanged; Apr 21 sitting explicitly continued after midnight on p6325, exact SF970 passage p6326.'],
'239:HF1951:2014-05-16:11060:4':['0:5181','Publisher date unchanged; May 15 sitting explicitly continued after midnight; 12:25 a.m. excusal precedes Murphy, M., conference report adoption p11060–61. Distinct repassage p11062.']
};
const all=[], sourceBy=new Map, executed=new Set, rejected=[];
for(const proof of manifest.proofs){
 check(blob(proof.path)===proof.sha,'proof blob '+proof.id);
 const p=JSON.parse(readFileSync(proof.path,'utf8'));sourceBy.set(proof.id,p.source);
 for(const r of p.rows){check(!executed.has(r.key)&&!prior.has(r.key)&&censusBy.has(r.key)&&censusBy.get(r.key).disposition!=='PRIOR_STRONG'&&censusBy.get(r.key).disposition!=='OFFICIAL_CONFLICT','scope '+r.key);executed.add(r.key);all.push({r,p,proof});}
}
check(executed.size===524,'executed denominator');
const rows=[],holds=[];
const literalSpec={
 '257:HF1913:2021-04-12:3703:1':{anchor:/H\. F\. No\. 1913, A bill/,question:/The question was taken on the passage of the bill/,outcome:/The bill was passed, as amended, and its title agreed to/,qualification:'Literal full 82/49 roster; negative heading contains 30 inline names plus 19 following name blocks. Exact bill and question p3703; negative roster continuation and dispositive outcome p3704.'},
 '249:SF802:2019-04-29:5133:23':{anchor:/Lucero moved to amend S\. F\. No\. 802/,question:/question was taken on the Lucero amendment/,outcome:/motion did not prevail and the amendment was not adopted/,qualification:'Zero-yea literal roster and exact Lucero amendment, not an absent vote.'},
 '239:SF778:2013-05-19:5964:10':{anchor:/Murphy, E\., moved that S\. F\. No\. 778 be taken from the table/,question:/question was taken on the Murphy, E\., motion/,outcome:/motion prevailed and S\. F\. No\. 778 was taken from the table/,qualification:'Literal take-from-table motion, not passage.'},
 '246:HF3138:2018-04-26:9597:1':{anchor:/Minority Report.*H\. F\. No\. 3138/,question:/question recurred on the Peppin motion/,outcome:/motion prevailed and the Minority Report.*H\. F\. No\. 3138 was laid on the table/,qualification:'Literal minority report tabling motion, not passage or final bill vote.'}
};
function layout(r,spec){
 const w=r.layoutEvidence?.windows?.[0];if(!w||r.layoutEvidence.total!==1||w.truncated||w.page!==+r.publisherPage)return null;
 const a=w.blocks,yi=w.headings.find(x=>/affirmative were:/.test(x.s)),ni=w.headings.find(x=>/negative were:/.test(x.s));
 if(!ni||(!yi&&r.yeas!==0))return null;
 const q=a.find(x=>spec.question.test(x.text)),o=a.find(x=>spec.outcome.test(x.text)),anchor=a.find(x=>spec.anchor.test(x.text));if(!q||!o||!anchor)return null;
 const end=a.indexOf(o), name=/^(?:Spk\. )?[A-Z][\p{L}'-]*(?: [A-Z][\p{L}'-]*)?(?:, (?:[A-Z]\. ?){1,3})?$/u;
 const parse=(h,end)=>{if(!h)return [];const rest=h.s.split('were:')[1]?.trim();if(rest&&r.bill!=='HF1913')return null;const inline=rest?rest.split(/\s+/):[];const names=a.slice(h.j+1,end).map(z=>z.text).filter(s=>name.test(s));return [...inline,...names]};
 const y=parse(yi,ni.j),n=parse(ni,end);if(!y||!n||y.length!==r.yeas||n.length!==r.nays||canonicalRoster(y,n)!==r.panel.canonicalRosterSha256)return null;
 const person={'15393':'Dorholt','15496':'Munson','15524':'Cantrell'}[r.key.split(':')[0]];if(!(r.choice==='yea'?y:n).includes(person))return null;
 // Derive span from the selected question, complete roster and dispositive outcome.
 const start=a.indexOf(q), finish=a.indexOf(o);
 if(start<0||finish<=start||ni.j<=start||ni.j>=finish||(yi&&(yi.j<=start||yi.j>=ni.j)))return null;
 const pages=a.slice(start,finish+1).map(z=>z.page);
 if(pages[0]!==w.page||pages.some((page,i)=>!Number.isSafeInteger(page)||(i>0&&(page<pages[i-1]||page>pages[i-1]+1))))return null;
 return {rollId:null,firstPrintedPage:pages[0],lastPrintedPage:pages.at(-1),question:q.text,outcome:o.text,yeas:r.yeas,nays:r.nays,choices:{[r.key.split(':')[0]]:r.choice},bill:r.bill,canonicalRosterSha256:r.panel.canonicalRosterSha256,journalContextSha256:w.sequenceSha256,billAnchor:{page:anchor.page,text:anchor.text,textSha256:anchor.sha256},layoutEvidence:{sequenceSha256:w.sequenceSha256,headingIndices:w.headings,counts:[y.length,n.length],namedRosterSha256:canonicalRoster(y,n)}}
}
for(const {r,p,proof} of all){
 const event=r.key.split(':').slice(1).join(':'),member=r.key.split(':')[0],m=manual[event],l=literalSpec[event];let selected=r.selected,kind='strict',qualification='Exact full roster, publisher page, bill/question/outcome, unique selected roll. Independent staged review required.';
 if(!selected&&m){
  const matches=(r.rosterMatches||[]).filter(z=>z.rollId===m[0]);
  if(matches.length===1){selected=matches[0];kind='event-specific';qualification=m[1];}
 }
 if(!selected&&l){selected=layout(r,l);if(selected){kind='literal-layout';qualification=l.qualification;}}
 if(selected){
  const match=(r.rosterMatches||[]).find(z=>z.rollId===selected.rollId),anchor=match?.context?.anchor||selected.billAnchor;
  const paired=event.endsWith('HF1555:2019-04-29:4851:19')||event.endsWith('HF1555:2019-04-29:4851:20');
  const onpage=+r.publisherPage>=selected.firstPrintedPage&&+r.publisherPage<=selected.lastPrintedPage;
  const identity=r.sourceIdentityClean===true&&p.source.status==='PARSED'&&p.source.pageScope?.allHeadersVerified;
  const context=kind==='literal-layout'||!!anchor;
  const competitorOK=(r.competingKeys||[]).length===0||(paired&&(r.competingKeys||[]).every(k=>k.split(':').slice(1).join(':')==='249:HF1555:2019-04-29:4851:20'));
  const exact=identity&&context&&onpage&&selected.choices?.[member]===r.choice&&selected.yeas===r.yeas&&selected.nays===r.nays&&selected.canonicalRosterSha256===r.panel?.canonicalRosterSha256&&!!selected.question&&!!selected.outcome&&!!selected.journalContextSha256&&competitorOK&&!r.rosterMatchesTruncated;
  if(exact){
   const row={key:r.key,member,baseline:baseKeys.has(r.key),cohort:r.id[0]==='b'?'finite-baseline-final':'finite-broader-size',disposition:'ADDITIONAL_FINITE_REVIEW_CANDIDATE',proof:{path:proof.path,blob:proof.sha},detail:r.detail,journal:{url:r.journal.url,sha256:r.journal.sha256,bytes:r.journal.bytes},panel:r.panel,detailPanelEventKey:event,publisherPage:r.publisherPage,publisherDate:r.date,legislativeSittingDate:r.journal.date,journalDay:r.journal.day,journalPages:[selected.firstPrintedPage,selected.lastPrintedPage],question:selected.question,outcome:selected.outcome,rosterSha256:selected.canonicalRosterSha256,journalContextSha256:selected.journalContextSha256,choice:r.choice,yeas:r.yeas,nays:r.nays,rollId:selected.rollId,qualification,kind,journalAnchor:anchor,...safe};
   if(selected.layoutEvidence)row.layoutEvidence=selected.layoutEvidence;
   rows.push(row);continue;
  }
  rejected.push({key:r.key,reason:'OFFLINE_EXACTNESS_GUARD',kind});
 }
 holds.push({key:r.key,priorDisposition:r.priorDisposition,status:r.status,reason:r.reason||p.source.reason||'Exact unique event not established',proof:{path:proof.path,blob:proof.sha},competingKeys:r.competingKeys||[],...safe});
}
// No two choices by the same legislator may bind the same exact journal roll.
const rollKey=x=>x.member+':'+x.journal.url+':'+(x.rollId||x.journalContextSha256);
const duplicates=rows.filter((x,i)=>rows.findIndex(z=>rollKey(z)===rollKey(x))!==i);
check(!duplicates.length,'same-member roll collision '+duplicates.map(x=>x.key).join(','));
const outKeys=new Set(rows.map(x=>x.key));check(rows.length+holds.length===524&&outKeys.size===rows.length,'reconciled denominator');
const untouched=census.rows.filter(x=>x.disposition!=='PRIOR_STRONG'&&!prior.has(x.key)&&!executed.has(x.key));
check(untouched.length===67&&untouched.some(x=>x.disposition==='OFFICIAL_CONFLICT'),'unexecuted hold scope');
const summary={targets:524,strict:rows.filter(x=>x.kind==='strict').length,eventSpecific:rows.filter(x=>x.kind==='event-specific').length,literalLayout:rows.filter(x=>x.kind==='literal-layout').length,incrementalReview:rows.length,baselineIncrement:rows.filter(x=>x.baseline).length,heldInExecutedScope:holds.length,untouchedHolds:untouched.length,held:holds.length+untouched.length,rejected,priorReviewed:407,strong:2044};
for(const row of rows)console.log('MN_RECON_ROW '+JSON.stringify(row));
for(const hold of holds)console.log('MN_RECON_HOLD '+JSON.stringify(hold));
console.log('MN_RECON_SUMMARY '+JSON.stringify(summary));
