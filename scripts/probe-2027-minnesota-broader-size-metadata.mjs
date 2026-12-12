// #1697 broad remaining size-held metadata, not a body acquisition or archive operation.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {buildQueue} from './probe-2027-minnesota-routed-journal-rolls.mjs';
import {heads} from './probe-2027-minnesota-remaining-context-metadata.mjs';
const root='docs/evaluation/source-proof/';
const read=n=>JSON.parse(readFileSync(root+n+'.json','utf8'));
const check=(x,m)=>{if(!x)throw Error(m)};
const key=t=>t.lrlId+':'+t.eventKey;
const safe={originalRetained:false,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0,activationAllowed:false,newStrongPromotion:false,independentReviewRequired:true};
export function exactScope(){
 const p=read('2027-minnesota-broader-size-recovery-scope-20261211'),c=read('2027-minnesota-residual-candidate-census-v10-20261211'),b=read('2027-minnesota-baseline-acceptance-crosswalk-20261207'),idx=read('2027-minnesota-journal-date-index-20261206'),routes=buildQueue().targets;
 check(p.ownerIssue===1697&&p.inputs[0].blob==='379a191e678802eb066e418b597212dd5b9d6847'&&c.rows.length===3042&&b.rows.length===533&&p.routes.length===20,'MANIFEST_SCOPE');
 for(const i of p.inputs){const raw=readFileSync(i.path);check(createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex')===i.blob,'INPUT_BLOB')}
 const held=c.rows.filter(x=>x.disposition==='SIZE_CAP_HOLD'),keys=p.routes.flatMap(x=>x.keys);
 check(held.length===516&&keys.length===516&&new Set(keys).size===516&&held.every(x=>keys.includes(x.key))&&!keys.some(k=>b.rows.some(x=>x.key===k)),'FROZEN_NONBASELINE_SCOPE');
 for(const r of p.routes){
  const j=idx.sources.flatMap(s=>s.entries).find(x=>x.htmlUrl===r.htmlUrl),q=routes.find(x=>x.htmlUrl===r.htmlUrl);
  check(j?.pdfUrl===r.pdfUrl&&j.date===r.date&&j.day===r.day&&j.session===r.session&&q?.date===r.date&&q.day===r.day&&/^https:\/\/www\.house\.mn\.gov\/cco\/journals\/[0-9-]+\/J\d+\.pdf$/.test(r.pdfUrl),'INDEXED_JOURNAL');
  const dk=r.details.flatMap(d=>d.keys);check(dk.length===r.keys.length&&new Set(dk).size===dk.length&&dk.every(k=>r.keys.includes(k)),'DETAIL_PARTITION');
  for(const d of r.details){check(/^https:\/\/www\.house\.mn\.gov\/Votes\/Details\?SessionKey=\d+&BillNumber=[HS]F\d{4}$/.test(d.url)&&/^[a-f0-9]{64}$/.test(d.sha256)&&d.bytes>0&&d.bytes<=2097152&&d.priorReferences.length>0&&d.priorReferences.every(x=>x.sha256===d.sha256&&x.bytes===d.bytes),'DETAIL_PIN');
   for(const k of d.keys){const t=q.targets.find(x=>key(x)===k);check(t&&held.some(x=>x.key===k&&x.route===r.htmlUrl)&&t.date===r.date&&t.sourceUrl===d.url&&(!t.bodySha256||t.bodySha256===d.sha256)&&(!t.bodyBytes||t.bodyBytes===d.bytes),'FROZEN_TUPLE')}
  }
  if(r.priorPdf)check(r.priorPdf.url===r.pdfUrl&&r.priorPdf.bytes>2097152&&/^[a-f0-9]{64}$/.test(r.priorPdf.sha256),'PRIOR_EXACT_PIN');
 }
 const urls=p.routes.filter(x=>!x.priorPdf).map(x=>x.pdfUrl);check(urls.length===16&&new Set(urls).size===16&&new Set(p.routes.flatMap(r=>r.details.map(d=>d.url))).size===99,'METADATA_SCOPE');return {packet:p,urls};
}
export async function runMetadata(shard,fetcher=fetch){check(shard===0||shard===1,'SHARD_SCOPE');const {urls}=exactScope();return heads(urls.slice(shard*8,shard*8+8),fetcher)}
async function main(){
 check(process.argv.length===3&&process.env.GITHUB_REPOSITORY==='killjoy00/votepredict'&&process.env.GITHUB_EVENT_NAME==='pull_request'&&process.env.GITHUB_HEAD_REF==='evidence/1697-mn-source-verification-checkpoint'&&process.env.GITHUB_RUN_ATTEMPT==='1'&&/^\d+$/.test(process.env.GITHUB_RUN_ID??'')&&!process.env.NEON_API_KEY&&!process.env.DATABASE_URL&&!process.env.NEON_DATABASE_URL&&!process.env.DATABASE_URL_UNPOOLED,'KEYLESS_GATE');
 const shard=Number(process.argv[2]),rows=await runMetadata(shard);for(const x of rows)console.log('MN_BROADER_HEAD '+JSON.stringify(x));console.log('MN_BROADER_HEAD_SUMMARY '+JSON.stringify({shard,requests:rows.length,valid:rows.filter(x=>x.status===200).length,bodyRequests:0,bodyBytes:0,...safe}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error('Broad metadata held:',e.message);process.exitCode=1});
