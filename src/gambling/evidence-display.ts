/** Presentation-only source hold from #1696 sports review 7464950630.
 * Do not edit canonical votes, forecasts, ratings or admission decisions.
 * Remove only after the source owner resolves both exact named lists. */
export function isHeldSf3414Question(identifier:string,session:string,date:string){
 return identifier==='SF3414'&&session==='2025-2026'&&date.slice(0,10)==='2025-04-23';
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
