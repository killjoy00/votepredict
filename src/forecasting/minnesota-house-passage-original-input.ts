import type {PoolClient} from 'pg';
import original from '../../data/evidence/mn-hf100-house-journal-originals-20261216.json';
import {queryExactMinnesotaPassage} from './minnesota-final-passage-original-input';
import type {MinnesotaInputObservation} from './minnesota-input-preview';

/** Enrich the existing vote keys, never emit a second observation for a ballot. */
export async function enrichMinnesotaHousePassageOriginals(client:Pick<PoolClient,'query'>,
  target:{lrlId:string;legislatorId:string;cutoff:string},votes:readonly MinnesotaInputObservation[]){
  const out=[...votes];
  const verified=Date.parse(original.verifiedBy), cutoff=Date.parse(target.cutoff);
  if(original.schema!=='mn-house-journal-passage-enrichment-v1'||original.historicalPublicBy!==null||
      !Number.isFinite(verified)||!Number.isFinite(cutoff)||verified>=cutoff) return out;
  for(const e of original.events){
    if(!/^[a-f0-9]{64}$/.test(e.sha256)||!e.bytes||e.yeaCount+e.nayCount!==e.choiceCount)
      throw new Error('Invalid Minnesota House passage journal receipt');
    const candidates=votes.flatMap((v,i)=>v.family==='final_passage'&&v.question===e.oldQuestion&&
      v.lrlId===target.lrlId&&v.choice!==null&&v.source.url===original.url&&v.source.sha256===original.contentSha256?[i]:[]);
    if(!candidates.length) continue;
    const matches=await queryExactMinnesotaPassage(client,{...e,billIdentifier:original.billIdentifier,session:original.session,
      url:original.url,question:e.oldQuestion,legislatorId:target.legislatorId,chamber:'house',sourceHash:original.contentSha256});
    const [m]=matches;
    if(matches.length!==1||m.named!==e.choiceCount||m.distinctLrl!==e.choiceCount||m.bound!==e.choiceCount||
       m.hash!==e.stableBallotSha256||m.targetCount!==1||m.targetLrl!=='lrl:'+target.lrlId||!m.voteId) continue;
    const indices=candidates.filter(i=>votes[i].key==='vote:'+m.voteId&&votes[i].proposalKey===m.billId&&votes[i].choice===m.choice);
    if(indices.length!==1) continue;
    const [i]=indices;
    const prior=votes[i];
    const usable=Math.max(verified,Date.parse(prior.usableAfter??''),Date.parse(m.choiceKnownAt??''));
    if(!Number.isFinite(usable)||usable>=cutoff||prior.hold) continue;
    out[i]={...prior,question:e.question,usableAfter:new Date(usable).toISOString(),
      source:{url:e.url,sha256:e.sha256,pages:e.pdfPages,recordRef:`House Journal printed ${e.printedPages.join('–')}; ${e.day} ${e.kind}`,
        supportingOriginals:[{url:original.url,sha256:original.contentSha256,pages:[]}]},
      scope:e.kind==='repassage'
        ?'HF100 repassage as amended by Conference; separate from report adoption and first passage. No individual provision stance or separate bill version attached.'
        :'HF100 initial final passage as amended. No individual provision stance or separate bill version attached.',
    };
  }
  return out;
}
