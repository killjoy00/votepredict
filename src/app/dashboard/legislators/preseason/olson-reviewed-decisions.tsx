import React, {type ReactNode} from 'react';
import type {reviewRetainedOlsonProfile} from '@/legislators/preseason-olson-retained';
import type {OlsonDecision} from '@/legislators/preseason-olson-decisions';
import {selectOlsonHistoricalGamblingDecisions,OLSON_SUBSTANTIVE_GAMBLING_TOTAL} from '@/legislators/preseason-olson-gambling-evidence';

type ReviewResult=ReturnType<typeof reviewRetainedOlsonProfile>;

// A failed stricter adapter may not resurrect the older receipt-only view.
export function reviewOlsonForDisplay(review:()=>ReviewResult):ReviewResult{
 try{return review();}catch{return undefined;}
}

export function OlsonReviewedDecisions({result,noteClassName,renderDecisions}:{
 result:ReviewResult;
 noteClassName?:string;
 renderDecisions:(records:readonly OlsonDecision[])=>ReactNode;
}){
 return <>
  <h3>Reviewed Michigan House votes</h3>
  <p>Historical district 55 · Republican · 2011–12. These are historical questions, not 2027 positions.</p>
  {result?.state==='ready'?<>
   <p>{result.decisions.length} of {result.floorReviewed+result.committeeReviewed} reviewed individual historical decisions linked to exact retained originals ({result.decisions.filter(v=>v.kind==='floor').length} floor, {result.decisions.filter(v=>v.kind==='committee').length} committee).</p>
   <p className={noteClassName}>{result.withheld} reviewed named decisions withheld pending retained-source/provenance checks. {result.nonchoiceMarkers} unlisted markers are excluded, not inferred votes. Committee report dates are not necessarily action dates. This is historical display evidence only, not canonical vote admission or complete service.</p>
   <p className={noteClassName}>{selectOlsonHistoricalGamblingDecisions('15701',result.decisions).length} of {OLSON_SUBSTANTIVE_GAMBLING_TOTAL} substantive gambling-related named questions have exact retained sources. The separate procedural chair-ruling question does not establish a substantive position.</p>
   {result.decisions.length?renderDecisions(result.decisions):null}
  </>:<p role="status">Michigan question review is temporarily unavailable. All reviewed decisions are withheld until exact retained-source and ledger verification succeeds.</p>}
 </>;
}
