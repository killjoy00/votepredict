// #1697: one-source, alias-only retention proof. Never changes canonical keys.
import {createHash} from 'node:crypto';
import type {HouseRecoveryDocument,HouseRetryPin} from './2027-preseason-house-original-recovery';
export const HOUSE6_REPLAY_BLOB='1220e58a23291c0bdb49211ae0217627195d0c1c';
export const HOUSE6_RETRY_MARKER='VOTEPREDICT_PRESEASON_HOUSE6_EXACT_RETRY_V1';
const URL='https://www.house.mn.gov/Votes/Details?SessionKey=257&BillNumber=SF0026';
const SHA='e269ed1561265b20282948c5d0078298558793d8d2d45df5b3955dda3e272125';
const KEY='257:SF26:2021-01-28:249:1',PANEL='257:SF26:2021-01-28:249:3';
const MOTION='24dd7a74d611e6ae070d54f2f10a5c281a9076a40b622e21b19889ef100785b6';
const digest=(s:string)=>createHash('sha256').update(s).digest('hex');
function exactPin(d:HouseRecoveryDocument):HouseRetryPin{
 if(d.url!==URL||d.oldBodySha!==SHA||d.receiptSha||d.lrlId!=='15496'||d.district!=='23B'||d.session!=='2021-2022'||d.namedCount!==1||d.votes.length!==1||d.exactOriginalPresent!==false)throw Error('HOUSE6_RETRY_SOURCE');
 const v=d.votes[0];
 if(v.url!==URL||v.oldBodySha!==SHA||v.eventKey!==KEY||v.date!=='2021-01-28'||v.journalPage!=='249'||v.sourceName!=='Munson'||v.choice!=='yea'||v.yeas!==127||v.nays!==3||v.voteKind!=='passage'||v.motion.length!==28||digest(v.motion)!==MOTION)throw Error('HOUSE6_RETRY_TUPLE');
 return {house6:true,sourceUrl:URL,bodySha256:SHA,bodyBytes:99042,legacyParsedEvents:3,comparisons:new Map([[KEY,{eventKey:KEY,panelEventKey:PANEL,fields:[],priorMotionSha256:MOTION,currentMotionSha256:MOTION,priorMotionLength:28,currentMotionLength:28}]])};
}
export function buildHouse6RetryPins(targets:HouseRecoveryDocument[]):ReadonlyMap<string,HouseRetryPin>{
 if(targets.length!==29||new Set(targets.map(t=>t.url)).size!==29)throw Error('HOUSE6_RETRY_SCOPE');
 const d=targets.find(t=>t.url===URL);
 if(!d)throw Error('HOUSE6_RETRY_SOURCE');
 return new Map([[d.url,exactPin(d)]]);
}
export function assertHouse6RetryPin(d:HouseRecoveryDocument,pin:HouseRetryPin){
 const p=exactPin(d),got=pin.comparisons.get(KEY),want=p.comparisons.get(KEY)!;
 if(pin.house6!==true||pin.house3||pin.sourceUrl!==p.sourceUrl||pin.bodySha256!==p.bodySha256||pin.bodyBytes!==p.bodyBytes||pin.legacyParsedEvents!==p.legacyParsedEvents||pin.comparisons.size!==1||!got||got.eventKey!==KEY||got.panelEventKey!==PANEL||got.fields.length!==0||got.priorMotionSha256!==want.priorMotionSha256||got.currentMotionSha256!==want.currentMotionSha256||got.priorMotionLength!==28||got.currentMotionLength!==28)throw Error('HOUSE6_RETRY_PIN');
}
