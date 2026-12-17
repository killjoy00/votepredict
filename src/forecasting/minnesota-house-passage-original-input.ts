import type {PoolClient} from 'pg';
import originalHf100 from '../../data/evidence/mn-hf100-house-journal-originals-20261216.json';
import hf778 from '../../data/evidence/mn-hf778-house-journal-original-20261217.json';
import sf2219 from '../../data/evidence/mn-sf2219-house-scope-conflict-20261217.json';
import {queryExactMinnesotaPassage} from './minnesota-final-passage-original-input';
import type {MinnesotaInputObservation} from './minnesota-input-preview';

/** Enrich the existing vote keys, never emit a second observation for a ballot. */
export async function enrichMinnesotaHousePassageOriginals(client:Pick<PoolClient,'query'>,
  target:{lrlId:string;legislatorId:string;cutoff:string},votes:readonly MinnesotaInputObservation[]){
  const out=[...votes];
  const cutoff=Date.parse(target.cutoff);
  for(const original of [originalHf100,hf778,sf2219]){
    const verified=Date.parse(original.verifiedBy);
    if(original.schema!=='mn-house-journal-passage-enrichment-v1'||original.historicalPublicBy!==null||
        !Number.isFinite(verified)||!Number.isFinite(cutoff)||verified>=cutoff) continue;
    for(const e of original.events){
      if(!/^[a-f0-9]{64}$/.test(e.sha256)||!e.bytes||e.yeaCount+e.nayCount!==e.choiceCount)
        throw new Error('Invalid Minnesota House passage journal receipt');
      const candidates=votes.flatMap((v,i)=>v.family==='final_passage'&&v.question===e.oldQuestion&&
        v.lrlId===target.lrlId&&v.choice!==null&&v.source.url===original.url&&v.source.sha256===original.contentSha256?[i]:[]);
      if(!candidates.length) continue;
      const conflict='scopeConflict' in e?e.scopeConflict:null;
      // Once an exact published conflict is known, the legacy version must not
      // keep presenting as unqualified passage if the stronger join now fails.
      if(conflict)for(const i of candidates)out[i]={...out[i],hold:'source_conflict'};
      const matches=await queryExactMinnesotaPassage(client,{...e,billIdentifier:original.billIdentifier,session:original.session,
        url:original.url,question:e.oldQuestion,legislatorId:target.legislatorId,chamber:'house',sourceHash:original.contentSha256});
      const [m]=matches;
      if(matches.length!==1||('eventId' in e&&m.eventId!==e.eventId)||m.named!==e.choiceCount||m.distinctLrl!==e.choiceCount||m.bound!==e.choiceCount||
         m.hash!==e.stableBallotSha256||m.targetCount!==1||m.targetLrl!=='lrl:'+target.lrlId||!m.voteId) continue;
      const indices=candidates.filter(i=>votes[i].key==='vote:'+m.voteId&&votes[i].proposalKey===m.billId&&votes[i].choice===m.choice);
      if(indices.length!==1) continue;
      const [i]=indices;
      const prior=votes[i];
      const usable=Math.max(verified,Date.parse(prior.usableAfter??''),Date.parse(m.choiceKnownAt??''));
      if(!Number.isFinite(usable)||usable>=cutoff||prior.hold) continue;
      const edition='version' in e?e.version:null;
      const history='versionHistory' in e?e.versionHistory:null;
      const references=[edition,history,...(conflict?.sources??[])];
      if((edition&&!history)||references.some(d=>d&&(!/^https:\/\//.test(d.url)||!/^[a-f0-9]{64}$/.test(d.sha256)||!d.bytes)))
        throw new Error('Invalid exact House as-passed edition proof');
      const supportingOriginals:NonNullable<MinnesotaInputObservation['source']['supportingOriginals']>=[{url:original.url,sha256:original.contentSha256,pages:[]}];
      for(const d of references)if(d)supportingOriginals.push({url:d.url,sha256:d.sha256,pages:d.pages});
      out[i]={...prior,family:conflict?'bill_or_member_context':prior.family,question:e.question,usableAfter:new Date(usable).toISOString(),
        source:{url:e.url,sha256:e.sha256,pages:e.pdfPages,recordRef:`House Journal printed ${e.printedPages.join('–')}; ${e.day} ${e.kind}`,
          supportingOriginals},
        scope:conflict?conflict.description:edition
          ?'HF778 House passage as amended. The official sixth engrossment identifies itself as the text that passed, including the floor amendments. This is a bundled bill vote, not an individual stance on mobile betting or any other provision.'
          :e.kind==='repassage'
          ?'HF100 repassage as amended by Conference; separate from report adoption and first passage. No individual provision stance or separate bill version attached.'
          :'HF100 initial final passage as amended. No individual provision stance or separate bill version attached.',
      };
    }
  }
  return out;
}
