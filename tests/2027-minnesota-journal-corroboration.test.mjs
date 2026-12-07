import test from 'node:test';
import assert from 'node:assert/strict';
import {classify,corroborationQueue} from '../scripts/probe-2027-minnesota-journal-corroboration.mjs';
const before={status:'strict_machine_question_outcome_candidate',bill:'HF5',choice:'yea',yeas:90,nays:40,firstPrintedPage:5,lastPrintedPage:6,question:'passage',outcome:'passed',namedListSha256:'list',journalContextSha256:'context'};
const after={...before,status:'RECOVERY_MACHINE_MATCH'};
test('all semantic, identity and digest fields must agree',()=>{
 assert.equal(classify(before,after).status,'TWO_PARSER_EXACT_AGREEMENT');
 for(const k of ['bill','choice','yeas','nays','firstPrintedPage','lastPrintedPage','question','outcome','namedListSha256','journalContextSha256'])assert.deepEqual(classify(before,{...after,[k]:'other'}).differences,[k]);
 assert.equal(classify(before,{status:'NO_STRICT_MATCH'}).status,'PRIOR_MATCH_NOT_CORROBORATED');
 assert.equal(classify({status:'AMBIGUOUS_ROLL'},after).status,'ADDITIONAL_MACHINE_CANDIDATE');
});
test('all 201 prior parsed sources, 1775 rows and 1398 prior matches reconstructed',()=>{
 const q=corroborationQueue();assert.equal(q.length,201);assert.equal(q.reduce((n,j)=>n+j.targets.length,0),1775);assert.equal(q.flatMap(j=>j.priorRows).filter(x=>x.status==='strict_machine_question_outcome_candidate').length,1398);
});
