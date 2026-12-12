import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {contextScope} from '../scripts/probe-2027-minnesota-dorholt-four-journals.mjs';
const read=n=>JSON.parse(readFileSync('docs/evaluation/source-proof/2027-minnesota-'+n+'.json','utf8'));
test('seventeen exact never-context-replayed held keys and eight in-cap source pins',()=>{
 const c=read('residual-candidate-census-v5-20261211'),p=read('broad-replay-results-20261207-part-01'),t=read('residual-context-triage-20261209');
 const out=contextScope(c,p,t);assert.equal(out.targets.length,17);assert.equal(out.allow.size,8);assert.ok([...out.allow.values()].every(p=>p.bytes<=2097152));assert.ok([...out.allow.values()].reduce((a,p)=>a+p.bytes,0)<=5600000);
 const x=out.targets[0];c.rows.find(y=>y.key===x.lrlId+':'+x.eventKey).disposition='PRIOR_STRONG';assert.throws(()=>contextScope(c,p,t));
});
