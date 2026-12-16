import replay from '../../docs/evaluation/source-proof/2027-gambling-research-replay-20261214.json';
import sources from '../../data/evidence/mn-municipal-input-originals-20261216.json';
import {readMinnesotaProjectedResearchContext} from '../evidence/minnesota-projected-research-access';
import {prepareMinnesotaForecastInput,type MinnesotaInputObservation} from './minnesota-input-preview';

const ford='15691', fox='15680';
const foxDecision='local:MN:Hastings:2024-02-05:2024-03:option-A';
const validOriginal=(s:{url:string;sha256:string;bytes:number})=>
  /^https:\/\//.test(s.url)&&/^[a-f0-9]{64}$/.test(s.sha256)&&Number.isInteger(s.bytes)&&s.bytes>0;

/** Shared current/prior-session input adapter. A projected LRL person is not a sworn member. */
export function readMinnesotaMunicipalOriginalInput(lrlId:string):MinnesotaInputObservation[]{
  if(sources.schema!=='mn-municipal-input-originals-v1'||sources.historicalPublicBy!==null||
    !Number.isFinite(Date.parse(sources.verifiedBy))) throw new Error('Invalid Minnesota municipal original receipt');
  if(lrlId!==ford&&lrlId!==fox) return [];
  const records=readMinnesotaProjectedResearchContext({lrlId,cutoff:'9999-12-31T00:00:00Z'}).records;
  return records.flatMap((record):MinnesotaInputObservation[]=>{
    if(record.family!=='municipal_decision'||!record.recordedChoice)return [];
    let originals:Array<{url:string;sha256:string;bytes:number;pages?:number[]}>;
    if(lrlId===ford){
      if(!record.originalRetentionVerified)return [];
      originals=record.sources.map(s=>{
        const p=sources.blaineOriginals.find(v=>v.url===s.url&&v.sha256===s.sha256&&v.bytes===s.bytes);
        if(!p||!validOriginal(p))throw new Error('Blaine source receipt does not match exact retained original');
        return {...p,pages:s.pages};
      });
    }else{
      if(record.key!==foxDecision||sources.hastingsOriginals.length!==2||sources.hastingsOriginals[0].kind!=='signedMinutes'
        ||!sources.hastingsOriginals.every(validOriginal)) throw new Error('Hastings exact ordinance packet or minutes not verified');
      originals=sources.hastingsOriginals;
    }
    const [original,...supporting]=originals;
    if(!original)throw new Error('Missing verified municipal original');
    return [{key:record.key,family:record.category==='individual_permit_context'?'municipal_permit_context':'municipal_decision',
      lrlId,proposalKey:record.key,source:{url:original.url,sha256:original.sha256,recordRef:record.key,
        pages:original.pages??[],supportingOriginals:supporting.map(s=>({url:s.url,sha256:s.sha256,pages:s.pages??[]}))},
      question:record.exactQuestion??null,excerpt:null,choice:record.recordedChoice,
      scope:record.scope,attribution:record.attribution,usableAfter:sources.verifiedBy}];
  });
}

/** Preseason route to the same serializer with explicit projected, not canonical, request IDs. */
export function previewProjectedMinnesotaMunicipalInput(input:{lrlId:string;subjectKey:string;cutoff:string}){
  if(!replay.members.some(m=>m.id===input.lrlId)||!/^[A-Za-z0-9][A-Za-z0-9:_-]{0,100}$/.test(input.subjectKey))
    throw new Error('Exact pinned projected Minnesota LRL identity and a preview subject key required');
  return prepareMinnesotaForecastInput({membershipId:'mn-projected:lrl:'+input.lrlId,
    billId:'mn-preview-subject:'+input.subjectKey,cutoff:input.cutoff},async()=>readMinnesotaMunicipalOriginalInput(input.lrlId));
}
