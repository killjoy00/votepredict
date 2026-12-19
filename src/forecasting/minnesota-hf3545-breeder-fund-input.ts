import type {PoolClient} from 'pg';
import proof from '../../data/evidence/mn-hf3545-breeder-fund-passage-originals.json';
import {readMinnesotaNamedHouseFloorInput} from './minnesota-named-house-floor-input';
import type {MinnesotaInputObservation} from './minnesota-input-preview';
import {queryExactMinnesotaPassage} from './minnesota-final-passage-original-input';

const {house,senate}=proof;
const scope='Specific expansion of permissible spending from the existing breeders fund to support racehorse adoption, retirement, and repurposing. Not a new wager authorization, increase in tax rate, or general racing expansion.';
const houseReader=readMinnesotaNamedHouseFloorInput({
 bill:'HF3545',origin:'house',session:'2021-2022',nativeKey:'257',eventKey:house.eventKey,
 kind:'final_passage',day:'2022-03-31',page:'8720',amendment:null,count:[101,30],verified:proof.verifiedBy,named:house.named,
 source:{url:house.source.url,sha256:house.source.sha256,pages:house.source.pages,
  recordRef:'Official House Journal, printed pp. 8720–8721; initial House passage 101–30',
  supportingOriginals:[house.detail,proof.lrl,proof.law].map(({url,sha256,pages})=>({url,sha256,pages}))},
 question:'House final passage of HF3545, permitting additional racehorse aftercare uses of the existing breeders fund',
 scope:'House final passage, 101–30. '+scope,
});

export async function enrichMinnesotaHf3545BreederFundInput(client:Pick<PoolClient,'query'>,target:{
 lrlId:string;legislatorId:string;cutoff:string;
},observations:MinnesotaInputObservation[]){
 const withHouse=await houseReader(client,target,observations);
 const voter=senate.named.find(n=>n.lrlId===target.lrlId);
 const cutoff=Date.parse(target.cutoff);
 const verified=Date.parse(proof.verifiedBy);
 if(!voter||!Number.isFinite(cutoff)||cutoff<=verified)return withHouse;
 const prior=withHouse.filter(o=>o.family==='final_passage'&&o.source.url===senate.legacyUrl&&
   [senate.source.sha256,proof.legacyEmptySha256].includes(o.source.sha256??'')&&
   o.question===senate.question&&o.choice==='yea'&&!o.hold);
 if(!prior.length)return withHouse;
 // Full membership/printed ballot are checked even for this unanimous result.
 const rows=await queryExactMinnesotaPassage(client,{
  billIdentifier:'HF3545',session:'2021-2022',url:senate.legacyUrl,day:'2022-05-03',question:senate.question,
  yeaCount:67,nayCount:0,legislatorId:target.legislatorId,chamber:'senate',sourceHash:prior[0].source.sha256!,
 });
 const [m]=rows;
 if(rows.length!==1||m.eventKey!==senate.eventKey||m.named!==67||m.bound!==67||m.distinctLrl!==67||
   m.hash!==senate.stableBallotSha256||m.targetCount!==1||m.targetLrl!=='lrl:'+target.lrlId||m.choice!=='yea')return withHouse;
 const matched=prior.filter(o=>o.key==='vote:'+m.voteId&&o.proposalKey===m.billId);
 if(matched.length!==1)return withHouse;
 const at=Math.max(verified,Date.parse(m.choiceKnownAt??''),Date.parse(matched[0].usableAfter??''));
 if(!Number.isFinite(at)||at>=cutoff)return withHouse;
 return withHouse.map(o=>o!==matched[0]?o:{
  ...o,source:{url:senate.source.url,sha256:senate.source.sha256,pages:senate.pdfPages,
   recordRef:'Official Senate Journal, printed pp. 7843–7844; May 3, 2022 Senate passage 67–0',
   supportingOriginals:[proof.lrl,proof.law].map(({url,sha256,pages})=>({url,sha256,pages}))},
  question:'Senate final passage of HF3545, permitting additional racehorse aftercare uses of the existing breeders fund',
  scope:'Senate final passage, 67–0. '+scope,
  ...(voter.castBy?{attribution:'Officially recorded affirmative vote cast by Senator '+voter.castBy+' under Rule 40.'}:{}),
  usableAfter:new Date(at).toISOString(),
 });
}
