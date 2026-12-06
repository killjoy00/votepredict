import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {parseHouseVoteDetailHtml} from '@/sources/minnesota/house-votes';
import {reviewMinnesotaDetail,type StateDiscoveryTarget} from './2027-preseason-state-vote-discovery';
import {verifyStateOriginalCapture,type StateOriginalPin} from './2027-preseason-state-original-archive';

type MinnesotaTarget=Extract<StateDiscoveryTarget,{kind:'mn'}>;
type PriorMinnesotaProof={
 target:StateDiscoveryTarget;bodySha256:string;bodyBytes:number;
 namedChoiceCandidates:number;records:unknown[];locatorHolds?:unknown[];
 rawBodyRetained:boolean;admittedChoices:number;
};
const sha=(s:string)=>createHash('sha256').update(s).digest('hex');
// This classifier describes the publisher's explicit question label, not the
// bill's subject, the result, or a member's stance. In particular, a bare
// agenda heading, ambiguous amendment or unlabelled floor vote stays held.
export function classifyMinnesotaPublishedQuestion(label:string){
 const stripped=label.replace(/^(?:CALENDAR FOR THE DAY|CONSENT CALENDAR|MESSAGES FROM THE SENATE|CONFERENCE COMMITTEE REPORT|MOTIONS AND RESOLUTIONS|SPECIAL ORDERS|GENERAL REGISTER|REPORTS OF STANDING COMMITTEES)\s+/i,'').trim();
 if(/^(?:final )?(?:repassage|passage)(?:, as amended(?: by (?:the Senate|Conference))?)?$/i.test(stripped))return 'explicit_passage_label' as const;
 return 'question_review_required' as const;
}
/** Replays a retained, immutable Minnesota vote-detail original against the
 * entire earlier keyless source proof. The question text is the publisher
 * label, not a reconstructed question or an inferred disposition. No
 * historical vote is admitted merely by calling this function. */
export function replayMinnesotaStateOriginal(pin:StateOriginalPin,raw:Buffer,prior:PriorMinnesotaProof){
 if(pin.target.kind!=='mn'||!isDeepStrictEqual(pin.target,prior.target)||prior.bodySha256!==pin.bodySha256||
    prior.bodyBytes!==pin.bodyBytes||prior.namedChoiceCandidates!==pin.candidates||
    prior.rawBodyRetained!==false||prior.admittedChoices!==0)throw Error('STATE_REPLAY_PIN_SCOPE');
 verifyStateOriginalCapture(pin,raw);
 const target=pin.target as MinnesotaTarget;
 const replay=reviewMinnesotaDetail(target,raw);
 if(replay.namedChoiceCandidates!==pin.candidates||replay.locatorHolds.length!==pin.held||
    !isDeepStrictEqual(replay.records,prior.records)||!isDeepStrictEqual(replay.locatorHolds,prior.locatorHolds??[]))
  throw Error('STATE_REPLAY_DISCOVERY_DRIFT');
 const events=parseHouseVoteDetailHtml({html:raw.toString('utf8'),sessionKey:target.key,sourceUrl:target.sourceUrl});
 const eventMap=new Map(events.map(e=>[e.externalKey,e]));
 if(eventMap.size!==events.length)throw Error('STATE_REPLAY_DUPLICATE_EVENT');
 const seen=new Set<string>();
 const choices=replay.records.map(r=>{
  const e=eventMap.get(r.eventKey),key=r.lrlId+':'+r.eventKey;
  if(!e||seen.has(key)||e.billIdentifier!==r.bill||e.occurredOn!==r.date||e.journalPage!==r.journalPage||
     e.yeaCount!==r.yeas||e.nayCount!==r.nays||sha(e.motionText)!==r.motionSha256||
     e.motionText.length!==r.motionLength||e.voteKind!==r.voteKindHint||
     (e.amendmentRef??null)!==r.amendmentHint||!e.motionText||e.motionText.length>32768)
   throw Error('STATE_REPLAY_EVENT_DRIFT');
  seen.add(key);
  return {lrlId:r.lrlId,eventKey:r.eventKey,bill:r.bill,date:r.date,journalPage:r.journalPage,
   choice:r.choice,yeas:r.yeas,nays:r.nays,historicalOffice:'Minnesota House' as const,
   historicalDistrict:r.historicalDistrict,historicalParty:r.historicalParty,
   publisherMotionLabel:e.motionText,motionSha256:r.motionSha256,
   questionStatus:classifyMinnesotaPublishedQuestion(e.motionText),
   outcomeStatus:'not_established_from_vote_detail' as const,
   questionAndOutcomeReviewRequired:true as const,servingEligible:false as const};
 });
 return {schemaVersion:'2027-state-original-minnesota-replay-v1' as const,ownerIssue:1697,
  sourceUrl:target.sourceUrl,bodySha256:pin.bodySha256,bodyBytes:pin.bodyBytes,
  locatedChoices:choices,locatedChoiceCount:choices.length,locatorHolds:replay.locatorHolds,
  explicitPassageLabels:choices.filter(c=>c.questionStatus==='explicit_passage_label').length,
  newVotesInserted:0,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0};
}
