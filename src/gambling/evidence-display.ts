/** Presentation-only source hold from #1696 sports review 7464950630.
 * Do not edit canonical votes, forecasts, benchmark weights or admission decisions.
 * Remove only after the source owner resolves both exact named lists. */
export const GAMBLING_NAMED_CHOICE_HOLDS=[
 {identifier:'SF3414',session_slug:'2025-2026',occurred_on:'2025-04-23'},
 {identifier:'SF2219',session_slug:'2023-2024',occurred_on:'2024-05-19'},
] as const;
export const GAMBLING_NAMED_CHOICE_HOLDS_JSON=JSON.stringify(GAMBLING_NAMED_CHOICE_HOLDS);
function matchesHold(pin:typeof GAMBLING_NAMED_CHOICE_HOLDS[number],identifier:string,session:string,date:string){
 return pin.identifier===identifier&&pin.session_slug===session&&pin.occurred_on===date.slice(0,10);
}
export function isHeldSf3414Question(identifier:string,session:string,date:string){
 return matchesHold(GAMBLING_NAMED_CHOICE_HOLDS[0],identifier,session,date);
}
export const SF3414_HOLD_NOTICE='The April 23, 2025 SF3414 procedural questions are under exact-source review. Individual choices are withheld; the 15–50 re-referral failure is corroborated. Neither procedural tally establishes a legalization position.';
export function gamblingQuestionLabel(kind:string,isPassage:boolean){
 if(isPassage)return 'Passage question';
 if(/amend/i.test(kind))return 'Amendment question';
 if(/motion|procedur|refer|table|reconsider/i.test(kind))return 'Procedural question';
 return 'Recorded question ('+kind.replaceAll('_',' ')+')';
}
/** Stored metadata for a vote, sponsorship or contextual source is not a
 * standalone statement direction. Do not promote it in display labels. */
export function statementDirection(kind:string,quality:string,stance:string|null){
 return ['related_statement','direct_statement','member_statement'].includes(kind)&&
 ['official','member_primary'].includes(quality)&&['supports','opposes'].includes(stance??'')?stance:undefined;
}

// #1703 exact reviewed question corrections. These are presentation-only
// dispositions of stored rolls, not new canonical records or admission.
export const SF2219_HOLD_NOTICE='The May 19, 2024 SF2219 passage and motion-to-table named lists remain under source review. The bill version and aggregate questions were reviewed; individual choices are withheld. A procedural choice is not a position on horse racing.';
export function isHeldSf2219Question(identifier:string,session:string,date:string){
 return matchesHold(GAMBLING_NAMED_CHOICE_HOLDS[1],identifier,session,date);
}
export function isHeldGamblingNamedChoice(identifier:string,session:string,date:string){
 return isHeldSf3414Question(identifier,session,date)||isHeldSf2219Question(identifier,session,date);
}
type QuestionReview={label:string;description:string;held:boolean;note:string};
export function reviewedGamblingQuestion(identifier:string,session:string,date:string,yeas:number,nays:number,sourceUrl?:string|null):QuestionReview|undefined{
 const day=date.slice(0,10);
 if(isHeldSf3414Question(identifier,session,date))return {
  label:'Question under source review',
  description:yeas===15&&nays===50?'Motion to withdraw and re-refer SF3414 (failed); named choices unverified':'Stored SF3414 roll — exact question review pending',
  held:true,note:SF3414_HOLD_NOTICE};
 if(isHeldSf2219Question(identifier,session,date)){
  const knownSource=sourceUrl==='https://www.senate.mn/journals/2023-2024/20240519119.pdf';
  return {label:knownSource&&yeas===36&&nays===25?'Passage question — named list held':knownSource&&yeas===24&&nays===36?'Procedural question — named list held':'Question under source review',
   description:knownSource&&yeas===36&&nays===25?'Passage of SF2219, historical horse racing prohibition':knownSource&&yeas===24&&nays===36?'Motion to table SF2219 (failed)':'Stored SF2219 roll — exact named list review pending',
   held:true,note:SF2219_HOLD_NOTICE};
 }
 if(identifier==='HF778'&&session==='2021-2022'&&day==='2022-05-19'&&yeas===4&&nays===6&&sourceUrl==='https://www.lrl.mn.gov/archive/minutes/senate/2022/Fin/20220519/Fin_20220519_minutes.pdf')
  return {label:'Procedural question',description:'Motion to withdraw amended HF778 from Finance and re-refer to State Government Finance and Policy and Elections (failed)',held:false,note:'Signed minutes distinguish this roll from the separately adopted voice amendments. Stored choices are historical records; no new original admission or legalization position established.'};
 if(identifier==='SF757'&&session==='2025-2026'&&day==='2025-02-13'&&yeas===6&&nays===6&&sourceUrl==='https://www.lrl.mn.gov/archive/minutes/senate/2025/finstlocalgov/20250213/finstlocalgov_20250213_Minutes.pdf')
  return {label:'Procedural question',description:'Motion to recommend amended SF757 pass and be re-referred (failed)',held:false,note:'The official committee minutes distinguish this tied recommendation from the separate A13 adoption. Do not infer a named vote on A13 or a legalization position.'};
 return undefined;
}

/** A held, conflicting or procedural choice cannot be presented as agreement
 * with a substantive bill benchmark. This is display eligibility only; the
 * existing benchmark weights and scoring formula are unchanged. */
export function benchmarkQuestionEligible(identifier:string,session:string,date:string,yeas:number,nays:number,sourceUrl:string|null,isPassage:boolean,choice:string|null){
 if(!isPassage||(choice!=='yea'&&choice!=='nay')||isHeldGamblingNamedChoice(identifier,session,date))return false;
 const review=reviewedGamblingQuestion(identifier,session,date,yeas,nays,sourceUrl);
 return !review||(!review.held&&review.label==='Passage question');
}
