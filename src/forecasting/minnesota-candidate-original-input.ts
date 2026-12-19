import replay from '../../docs/evaluation/source-proof/2027-gambling-research-replay-20261214.json';
import { readMinnesotaArchivedPublisherInput } from './minnesota-archived-publisher-input';
import originals from '../../data/evidence/mn-candidate-questionnaire-originals-20261216.json';
import {readMinnesotaProjectedResearchContext} from '../evidence/minnesota-projected-research-access';
import {prepareMinnesotaForecastInput,type MinnesotaInputObservation} from './minnesota-input-preview';

const validOriginal=(s:{url:string;sha256:string;bytes:number})=>
  /^https:\/\//.test(s.url)&&/^[a-f0-9]{64}$/.test(s.sha256)&&Number.isSafeInteger(s.bytes)&&s.bytes>0;

/** Keep one attributable source answer, rather than emitting one observation per topic. */
export function readMinnesotaCandidateOriginalInput(lrlId:string):MinnesotaInputObservation[]{
  if(originals.schema!=='mn-candidate-questionnaire-originals-v1'||originals.historicalPublicBy!==null||
    !Number.isFinite(Date.parse(originals.verifiedBy))) throw new Error('Invalid candidate original receipt');
  const result=originals.records.filter(r=>r.lrlId===lrlId).map((r):MinnesotaInputObservation=>{
    if(!replay.members.some(m=>m.id===lrlId)||!validOriginal(r.source)||!validOriginal(r.identity)||
      new URL(r.identity.url).searchParams.get('ID')!==lrlId||!r.question||!r.excerpt||!r.source.locator)
      throw new Error('Candidate source or identity binding is not verified');
    return {family:'attributed_statement',key:r.key,lrlId,proposalKey:null,
      source:{url:r.source.url,sha256:r.source.sha256,recordRef:r.source.locator,
        supportingOriginals:[{url:r.identity.url,sha256:r.identity.sha256,pages:[]}]},
      question:r.question,excerpt:r.excerpt,choice:null,scope:r.scope,
      attribution:r.identity.name+' (published candidate questionnaire response)',usableAfter:originals.verifiedBy};
  });
  result.push(...readMinnesotaArchivedPublisherInput(lrlId));
  for(const r of readMinnesotaProjectedResearchContext({lrlId,cutoff:'9999-12-31T00:00:00Z'}).records){
    if(r.family==='municipal_decision')continue;
    const s=r.sources[0];
    result.push({key:r.key,family:'attributed_statement',lrlId,proposalKey:null,
      source:{url:s.url,sha256:s.sha256??null,recordRef:r.key},
      question:null,excerpt:null,choice:null,usableAfter:null,hold:'public_timing_unproved'});
  }
  return result;
}

export function previewProjectedMinnesotaCandidateInput(input:{lrlId:string;subjectKey:string;cutoff:string}){
  if(!replay.members.some(m=>m.id===input.lrlId)||!/^[A-Za-z0-9][A-Za-z0-9:_-]{0,100}$/.test(input.subjectKey))
    throw new Error('Exact pinned projected Minnesota LRL identity and a preview subject key required');
  return prepareMinnesotaForecastInput({membershipId:'mn-projected:lrl:'+input.lrlId,
    billId:'mn-preview-subject:'+input.subjectKey,cutoff:input.cutoff},async()=>readMinnesotaCandidateOriginalInput(input.lrlId));
}
