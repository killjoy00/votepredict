import {readMinnesotaNamedHouseFloorInput} from './minnesota-named-house-floor-input';
import receipt from './data/minnesota-hf1938-a35-floor-roll.json';

export const enrichMinnesotaHf1938A35FloorInput=readMinnesotaNamedHouseFloorInput({
 bill:'HF1938',origin:'house',session:'2023-2024',nativeKey:'300',eventKey:'300:HF1938:2023-04-27:7163:1',
 kind:'other_legislative_vote',day:'2023-04-27',page:'7163',amendment:'H1938A35',count:[64,64],
 verified:'2026-12-19T03:42:00.000Z',named:receipt.named,
 journalAlias:{eventId:receipt.canonicalVoteEventId,sourceId:receipt.canonicalSourceDocumentId,
  sha256:receipt.canonicalSourceHash,motion:receipt.canonicalMotionLabel},
 source:{url:'https://www.house.mn.gov/cco/journals/2023-24/J0427058.htm',sha256:receipt.canonicalSourceHash,
  recordRef:'Official House Journal, printed pp. 7162–7163; House Voting System H1938A35',
  supportingOriginals:[
   {url:'https://www.house.mn.gov/Votes/Details?SessionKey=300&BillNumber=HF1938',
    sha256:'4e3d7715fb4abc67e8bd75f24c6deb0581444f616895713bbec004d917a945f7',pages:[]},
   {url:'https://www.lrl.mn.gov/legdb/results?body=Both&gender=&q=&search=session&sess=93',
    sha256:'61bbd0fe841e5cf0871aae0610c232e2ec271867a4d325128090ab2bd756a9c3',pages:[]},
   {url:'https://www.revisor.mn.gov/bills/93/2023/0/HF/1938/versions/2/',
    sha256:'65635785944b62082a98264f03cd1d5d2049851da4fad89ce9f62b8d9b713ff6',pages:[]},
  ]},
 question:'Adopt Anderson’s H1938A35, retaining prior electronic pull-tab game rules and removing proposed manual-activation requirements',
 scope:'Separate House floor amendment to HF1938’s second engrossment as amended. Failed on a 64–64 tie. The choice is on this amendment package, not final budget passage, each provision separately, or a general gambling position.',
});
