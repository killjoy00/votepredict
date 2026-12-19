import research from '../../docs/evaluation/source-proof/2027-gambling-2026-amendment-and-incoming-screen-20261214.json';
import {readMinnesotaNamedHouseFloorInput} from './minnesota-named-house-floor-input';

const roll=research.rolls.find(r=>r.amendment==='S4760A12')!;
const eventKey='302:SF4760:2026-04-30:6295:3';
const verified='2026-12-19T03:08:30.000Z';
const journalSha='e3ccca792a6b2902b92853aeb6822be5f718be994218767f5e4fce5083ece9bc';
const detailSha='6fd412cf33d3956b8b1072a14ce416018564cf51159a2bba229e6ae86461588a';
const rosterSha='882d9db8d1f04a3a3b454cfa938d321e00676f1f7cf41d230cafc81d7a6cd49d';

export const enrichMinnesotaSf4760A12Input=readMinnesotaNamedHouseFloorInput({
 bill:'SF4760',origin:'senate',session:'2025-2026',nativeKey:'302',eventKey,
 kind:'other_legislative_vote',day:roll.date,page:'6295',amendment:'S4760A12',count:[72,59],verified,
 named:roll.namedChoices,
 source:{url:roll.journalUrl!,sha256:journalSha,
  recordRef:'Official House Journal, printed pp. 6295–6296; House Voting System S4760A12',
  supportingOriginals:[{url:roll.sourceUrl,sha256:detailSha,pages:[]},{url:roll.identitySource!,sha256:rosterSha,pages:[]}]},
 question:'Adopt Greenman’s S4760A12, restricting covered prediction-market operations, advertising, and specified supporting services with exceptions',
 scope:'Substantive House floor amendment to SF4760, second engrossment as amended. Adopted 72–59. Not final passage, a vote on a separate bill, or a general position on other forms of gambling.',
});
