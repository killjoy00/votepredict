// #1697 source-specific, keyless verification only. Not a runner or admission path.
import {createHash} from 'node:crypto';
import type {HouseRecoveryDocument,HouseRetryPin} from './2027-preseason-house-original-recovery';
export const HOUSE3_REPLAY_BLOB='1c10da49249a7bfa7255226fd60382a394de70ef';
export const HOUSE3_REPLAY_RUN='48390349545';
const pins=[
  {
    "url": "https://www.house.mn.gov/Votes/Details?SessionKey=257&BillNumber=HF0445",
    "sha": "d1889ecb7e1e0e12483a3356bf80f03ac8fb89498fd4b8f26cd3f654eea021cc",
    "bytes": 105301,
    "panels": 4,
    "choices": [
      {
        "oldKey": "257:HF445:2021-02-10:376:1",
        "panelKey": "257:HF445:2021-02-10:376:2",
        "priorMotionSha": "c1b1ef7e1139d1e54c41e54dd6339320bb6022f1658e5f1beea0d8ced9fd829b",
        "currentMotionSha": "c1b1ef7e1139d1e54c41e54dd6339320bb6022f1658e5f1beea0d8ced9fd829b",
        "priorLength": 53,
        "currentLength": 53,
        "kind": "other",
        "member": "Munson",
        "choice": "nay",
        "date": "2021-02-10",
        "page": "376",
        "yeas": 70,
        "nays": 62,
        "motionException": false
      },
      {
        "oldKey": "257:HF445:2021-02-18:518:2",
        "panelKey": "257:HF445:2021-02-18:518:3",
        "priorMotionSha": "73c598c3565cb8c917bcb4d2b01050b88b2736d2ea3afb36aa05055c36d8ba78",
        "currentMotionSha": "73c598c3565cb8c917bcb4d2b01050b88b2736d2ea3afb36aa05055c36d8ba78",
        "priorLength": 23,
        "currentLength": 23,
        "kind": "other",
        "member": "Munson",
        "choice": "yea",
        "date": "2021-02-18",
        "page": "518",
        "yeas": 63,
        "nays": 71,
        "motionException": false
      },
      {
        "oldKey": "257:HF445:2021-02-18:519:3",
        "panelKey": "257:HF445:2021-02-18:519:4",
        "priorMotionSha": "bdf2ab6807e1e8b7c76c0ce8a41f69ae125d2ef4312d1983e8d45e273b0cf600",
        "currentMotionSha": "bdf2ab6807e1e8b7c76c0ce8a41f69ae125d2ef4312d1983e8d45e273b0cf600",
        "priorLength": 43,
        "currentLength": 43,
        "kind": "passage",
        "member": "Munson",
        "choice": "nay",
        "date": "2021-02-18",
        "page": "519",
        "yeas": 62,
        "nays": 72,
        "motionException": false
      }
    ]
  },
  {
    "url": "https://www.house.mn.gov/Votes/Details?SessionKey=257&BillNumber=HF1077",
    "sha": "726fb738b1a219ce6655de67574312ff88473a0f9bd57c5b9f8072d28b2863e7",
    "bytes": 99206,
    "panels": 3,
    "choices": [
      {
        "oldKey": "257:HF1077:2021-04-15:4434:1",
        "panelKey": "257:HF1077:2021-04-15:4434:1",
        "priorMotionSha": "d4f83114402f9461598be63652239f367a230db023e606aa41a15ef8f53045a7",
        "currentMotionSha": "d4f83114402f9461598be63652239f367a230db023e606aa41a15ef8f53045a7",
        "priorLength": 20,
        "currentLength": 20,
        "kind": "other",
        "member": "Munson",
        "choice": "yea",
        "date": "2021-04-15",
        "page": "4434",
        "yeas": 62,
        "nays": 69,
        "motionException": false
      },
      {
        "oldKey": "257:HF1077:2021-04-15:4435:2",
        "panelKey": "257:HF1077:2021-04-15:4435:2",
        "priorMotionSha": "4382cc3b8523d64e21e3037fddd556cd1d297f831ac359ff0a84a9f145a8ccde",
        "currentMotionSha": "7ecd961ce93c8d0b82460b947fd49b6c46ab29c5732cbbf3108647647069c241",
        "priorLength": 1433,
        "currentLength": 151,
        "kind": "other",
        "member": "Munson",
        "choice": "nay",
        "date": "2021-04-15",
        "page": "4435",
        "yeas": 69,
        "nays": 61,
        "motionException": true
      },
      {
        "oldKey": "257:HF1077:2021-04-15:4436:3",
        "panelKey": "257:HF1077:2021-04-15:4436:3",
        "priorMotionSha": "24dd7a74d611e6ae070d54f2f10a5c281a9076a40b622e21b19889ef100785b6",
        "currentMotionSha": "24dd7a74d611e6ae070d54f2f10a5c281a9076a40b622e21b19889ef100785b6",
        "priorLength": 28,
        "currentLength": 28,
        "kind": "passage",
        "member": "Munson",
        "choice": "nay",
        "date": "2021-04-15",
        "page": "4436",
        "yeas": 69,
        "nays": 62,
        "motionException": false
      }
    ]
  },
  {
    "url": "https://www.house.mn.gov/Votes/Details?SessionKey=257&BillNumber=HF3035",
    "sha": "ba6fd5f01a474f4f9452e738171b7ea277d37007be6bd3ce9a654c0b4294041e",
    "bytes": 123240,
    "panels": 7,
    "choices": [
      {
        "oldKey": "257:HF3035:2022-03-03:7987:1",
        "panelKey": "257:HF3035:2022-03-03:7987:4",
        "priorMotionSha": "cdf4f3eaef29cdb038a628bac14997c16fd82080a7cbffa2196a2d0ef9069e80",
        "currentMotionSha": "cdf4f3eaef29cdb038a628bac14997c16fd82080a7cbffa2196a2d0ef9069e80",
        "priorLength": 54,
        "currentLength": 54,
        "kind": "amendment",
        "member": "Munson",
        "choice": "yea",
        "date": "2022-03-03",
        "page": "7987",
        "yeas": 132,
        "nays": 0,
        "motionException": false
      },
      {
        "oldKey": "257:HF3035:2022-03-03:7988:2",
        "panelKey": "257:HF3035:2022-03-03:7988:5",
        "priorMotionSha": "b3356af4d62bac740beb35eac672a0cafaf90b23bbe0599e57e7ba08be32a62a",
        "currentMotionSha": "b3356af4d62bac740beb35eac672a0cafaf90b23bbe0599e57e7ba08be32a62a",
        "priorLength": 41,
        "currentLength": 41,
        "kind": "amendment",
        "member": "Munson",
        "choice": "yea",
        "date": "2022-03-03",
        "page": "7988",
        "yeas": 132,
        "nays": 0,
        "motionException": false
      },
      {
        "oldKey": "257:HF3035:2022-03-03:7988:3",
        "panelKey": "257:HF3035:2022-03-03:7988:6",
        "priorMotionSha": "24dd7a74d611e6ae070d54f2f10a5c281a9076a40b622e21b19889ef100785b6",
        "currentMotionSha": "24dd7a74d611e6ae070d54f2f10a5c281a9076a40b622e21b19889ef100785b6",
        "priorLength": 28,
        "currentLength": 28,
        "kind": "passage",
        "member": "Munson",
        "choice": "yea",
        "date": "2022-03-03",
        "page": "7988",
        "yeas": 129,
        "nays": 1,
        "motionException": false
      }
    ]
  }
] as const;
const hash=(s:Buffer|string)=>createHash('sha256').update(s).digest('hex');

function validateDocument(d:HouseRecoveryDocument){
 const p=pins.find(p=>p.url===d.url);
 if(!p||d.oldBodySha!==p.sha||d.receiptSha||d.lrlId!=='15496'||d.district!=='23B'||d.session!=='2021-2022'||d.namedCount!==3||d.votes.length!==3||new Set(d.votes.map(v=>v.eventKey)).size!==3)throw Error('HOUSE3_RETRY_SOURCE');
 if(new Set(p.choices.map(c=>c.panelKey)).size!==3)throw Error('HOUSE3_RETRY_ALIAS');
 for(const v of d.votes){
  const c=p.choices.find(c=>c.oldKey===v.eventKey);
  if(!c||v.url!==p.url||v.oldBodySha!==p.sha||v.sourceName!==c.member||v.choice!==c.choice||v.date!==c.date||v.journalPage!==c.page||v.yeas!==c.yeas||v.nays!==c.nays||v.voteKind!==c.kind||v.motion.length!==c.priorLength||hash(v.motion)!==c.priorMotionSha)throw Error('HOUSE3_RETRY_TUPLE');
 }
 return p;
}
export function validateHouse3RetryTargets(targets:HouseRecoveryDocument[]){
 if(targets.length!==29||new Set(targets.map(t=>t.url)).size!==29)throw Error('HOUSE3_RETRY_SCOPE');
 let aliases=0,exceptions=0,choices=0;
 for(const p of pins){
  const d=targets.find(t=>t.url===p.url);
  if(!d)throw Error('HOUSE3_RETRY_SOURCE');
  validateDocument(d);
  for(const c of p.choices){choices++;aliases+=Number(c.oldKey!==c.panelKey);exceptions+=Number(c.motionException);}
 }
 if(choices!==9||aliases!==6||exceptions!==1)throw Error('HOUSE3_RETRY_COUNTS');
 return targets.filter(t=>pins.some(p=>p.url===t.url));
}
export const HOUSE3_RETRY_MARKER='VOTEPREDICT_PRESEASON_HOUSE3_EXACT_RETRY_V1';
function exactPin(d:HouseRecoveryDocument):HouseRetryPin{
 const p=validateDocument(d);
 return {house3:true,sourceUrl:p.url,bodySha256:p.sha,bodyBytes:p.bytes,legacyParsedEvents:p.panels,comparisons:new Map(p.choices.map(c=>[c.oldKey,{eventKey:c.oldKey,panelEventKey:c.panelKey,fields:c.motionException?['motionText']:[],priorMotionSha256:c.priorMotionSha,currentMotionSha256:c.currentMotionSha,priorMotionLength:c.priorLength,currentMotionLength:c.currentLength}]))};
}
export function buildHouse3RetryPins(targets:HouseRecoveryDocument[]):ReadonlyMap<string,HouseRetryPin>{
 return new Map(validateHouse3RetryTargets(targets).map(d=>[d.url,exactPin(d)]));
}
/** Runtime check: callers cannot substitute aliases, motion, body, or panel pins. */
export function assertHouse3RetryPin(d:HouseRecoveryDocument,pin:HouseRetryPin){
 const expected=exactPin(d);
 if(pin.house3!==true||pin.sourceUrl!==expected.sourceUrl||pin.bodySha256!==expected.bodySha256||pin.bodyBytes!==expected.bodyBytes||pin.legacyParsedEvents!==expected.legacyParsedEvents||pin.comparisons.size!==expected.comparisons.size)throw Error('HOUSE3_RETRY_PIN');
 for(const [key,want] of expected.comparisons){
  const got=pin.comparisons.get(key);
  if(!got||got.eventKey!==want.eventKey||got.panelEventKey!==want.panelEventKey||got.fields.join(',')!==want.fields.join(',')||got.priorMotionSha256!==want.priorMotionSha256||got.currentMotionSha256!==want.currentMotionSha256||got.priorMotionLength!==want.priorMotionLength||got.currentMotionLength!==want.currentMotionLength)throw Error('HOUSE3_RETRY_PIN');
 }
}
