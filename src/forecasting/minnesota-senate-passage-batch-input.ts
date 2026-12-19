import sweepstakesProof from '../../data/evidence/mn-senate-online-sweepstakes-passage-original.json';
import {enrichMinnesotaGamblingCorrectedSenateInput} from './minnesota-gambling-corrected-senate-input';
import type {PoolClient} from 'pg';
import proof from '../../data/evidence/mn-senate-journal-passage-batch-20261217.json';
import nextProof from '../../data/evidence/mn-senate-journal-passage-batch-20261217-b.json';
import proxyProof from '../../data/evidence/mn-senate-journal-passage-batch-20261217-c.json';
import fourthProof from '../../data/evidence/mn-senate-journal-passage-batch-20261217-d.json';
import amendmentProof from '../../data/evidence/mn-senate-journal-amendment-batch-20261217.json';
import moreAmendmentProof from '../../data/evidence/mn-senate-journal-amendment-batch-20261217-b.json';
import type {MinnesotaInputObservation} from './minnesota-input-preview';
import {queryExactMinnesotaPassage} from './minnesota-final-passage-original-input';

type ReceiptRecord=Omit<typeof nextProof.records[number],'outcome'>&{amendmentPassed?:boolean;anchor?:string;subjectScope?:string;
 sourceInputs?:Array<{url:string;sha256:string;bytes:number;pages:number[]}>;proxyCastByLrl?:Readonly<Record<string,string>>};
type JournalBatch={schema:string;historicalPublicBy:unknown;verifiedBy:string;legacySha256:string;records:readonly ReceiptRecord[]};

const digest=/^[0-9a-f]{64}$/;

/** Original-source annotations of exact existing keys. Held legacy rows do not get a replacement hash. */
export async function enrichMinnesotaSenatePassageBatchInput(client:Pick<PoolClient,'query'>,
 target:{lrlId:string;legislatorId:string;cutoff:string},votes:readonly MinnesotaInputObservation[]){
  const batches:readonly JournalBatch[]=[proof,nextProof,proxyProof,fourthProof,amendmentProof,moreAmendmentProof,sweepstakesProof];
  const records=batches.flatMap(b=>b.records);
  const locations=new Set(records.map(r=>JSON.stringify([r.source.url,r.billIdentifier,r.printedPages,r.printedBallotSha256])));
  if(new Set(records.map(r=>r.eventId)).size!==records.length||locations.size!==records.length)
    throw new Error('Overlapping exact Minnesota Senate passage receipts');
  let out=[...votes];
  for(const batch of batches)out=await enrichBatch(client,target,out,batch);
  return enrichMinnesotaGamblingCorrectedSenateInput(client,target,out);
}

async function enrichBatch(client:Pick<PoolClient,'query'>,
 target:{lrlId:string;legislatorId:string;cutoff:string},votes:readonly MinnesotaInputObservation[],proof:JournalBatch){
  const verified=Date.parse(proof.verifiedBy),cutoff=Date.parse(target.cutoff);
  const out=[...votes];
  const isAmendment=proof.schema==='mn-senate-journal-amendment-overlay-v1';
  if((!isAmendment&&proof.schema!=='mn-senate-journal-passage-overlay-v1')||proof.historicalPublicBy!==null||
     !Number.isFinite(verified)||new Set(proof.records.map(r=>r.eventId)).size!==proof.records.length)
    throw new Error('Invalid original Minnesota Senate passage batch');
  if(!Number.isFinite(cutoff)||verified>=cutoff)return out;
  for(const r of proof.records){
    if((isAmendment&&(typeof r.amendmentPassed!=='boolean'||!r.anchor))||!digest.test(r.source.sha256)||!digest.test(r.stableBallotSha256)||!digest.test(r.printedBallotSha256)||
       !Number.isSafeInteger(r.source.bytes)||r.source.bytes<1000||
       r.source.url.replace('https://www.mnsenate.gov/','https://www.senate.mn/')!==r.legacyUrl||
       !r.pdfPages.length||r.pdfPages.some(p=>!Number.isSafeInteger(p)||p<1)||
       r.sourceInputs?.some(d=>!d.url.startsWith('https://')||!digest.test(d.sha256)||!Number.isSafeInteger(d.bytes)||d.bytes<1000))
      throw new Error('Invalid original Minnesota Senate passage receipt');
    const candidates=votes.flatMap((v,i)=>v.family===(isAmendment?'other_legislative_vote':'final_passage')&&v.lrlId===target.lrlId&&
      v.source.url===r.legacyUrl&&v.source.sha256===proof.legacySha256&&v.question===r.question&&v.choice!==null&&!v.hold?[i]:[]);
    if(!candidates.length) continue;
    const rows=await queryExactMinnesotaPassage(client,{billIdentifier:r.billIdentifier,session:r.session,
      url:r.legacyUrl,day:r.day,question:r.question,yeaCount:r.yeaCount,nayCount:r.nayCount,
      legislatorId:target.legislatorId,chamber:'senate',sourceHash:proof.legacySha256,amendmentPassed:isAmendment?r.amendmentPassed:undefined});
    const [m]=rows,total=r.yeaCount+r.nayCount;
    if(rows.length!==1||m.eventId!==r.eventId||m.named!==total||m.distinctLrl!==total||m.bound!==total||
      m.hash!==r.stableBallotSha256||m.targetCount!==1||m.targetLrl!=='lrl:'+target.lrlId||!m.voteId)continue;
    const matched=candidates.filter(i=>votes[i].key==='vote:'+m.voteId&&votes[i].proposalKey===m.billId&&votes[i].choice===m.choice);
    if(matched.length!==1)continue;
    const [i]=matched,prior=votes[i];
    const usable=Math.max(verified,Date.parse(prior.usableAfter??''),Date.parse(m.choiceKnownAt??''));
    if(!Number.isFinite(usable)||usable>=cutoff)continue;
    const proxyCarrier=r.proxyCastByLrl?.[target.lrlId];
    out[i]={...prior,usableAfter:new Date(usable).toISOString(),
      ...(proxyCarrier?{attribution:'Officially recorded affirmative vote cast by Senator '+proxyCarrier+' under Rule 40.'}:{}),
      source:{url:r.source.url,sha256:r.source.sha256,pages:r.pdfPages,
        supportingOriginals:r.sourceInputs?.map(({url,sha256,pages})=>({url,sha256,pages})),
        recordRef:'Senate Journal printed '+r.printedPages.join('–')+'; '+r.day+' '+r.billIdentifier},
      scope:r.subjectScope??(isAmendment?'Exact Senate amendment action and named roll, not passage, a bill position, or an as-voted bill edition.':
        'Exact recorded Senate passage question and official named roll. No standalone position on a provision or exact as-voted text is asserted.')};
  }
  return out;
}
