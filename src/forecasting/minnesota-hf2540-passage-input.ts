import research from '../../docs/evaluation/source-proof/2027-gambling-historical-licensing-and-fantasy-review-20261214.json';
import {readMinnesotaNamedHouseFloorInput} from './minnesota-named-house-floor-input';

const roll=research.rolls.find(r=>r.bill==='HF2540'&&r.date==='2016-04-11')!;
export const enrichMinnesotaHf2540PassageInput=readMinnesotaNamedHouseFloorInput({
 bill:'HF2540',origin:'house',session:'2015-2016',nativeKey:'243',eventKey:'243:HF2540:2016-04-11:6854:1',
 kind:'final_passage',day:roll.date,page:'6854',amendment:null,count:[100,28],verified:'2026-12-19T03:13:00.000Z',
 named:roll.namedChoices.flatMap(x=>'printedName' in x?[x]:[]),
 source:{
  url:roll.journalUrl!,sha256:'611edc888b85945b7f65319aa2c9f3c6717d3e9745bba4956cb314170d5dbe90',pages:[87,88],
  recordRef:'Official House Journal, printed pp. 6853–6854; House Voting System final passage',
  supportingOriginals:[
   {url:roll.sourceUrl,sha256:'2f1065ea130cb4f7dcc137227fc430807ad966f1348c1948862b99c5fe9816a5',pages:[]},
   {url:roll.historicalIdentitySource!,sha256:'a14bfde9245a17f2aa61b3d079d7cb5f78e0e78d594c260ef4fb42c962cd563c',pages:[]},
   {url:roll.versionUrl!,sha256:'6f034cf897666abf70ca18b93997cb26c9c2cda00edd48ca54a34b146f7a1882',pages:[]},
  ],
 },
 question:'Pass HF2540 as amended, authorizing and regulating fantasy sports',
 scope:'House final passage of the amended fantasy-sports bill, 100–28. The preceding sports-bookmaking-study amendment failed without a named roll in the journal. This is not an individual vote on that proposal, on sports betting, or on a specific fantasy-sports provision; the Revisor version is corroboration, not a separate as-voted edition assertion.',
});
