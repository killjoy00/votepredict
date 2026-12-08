import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
test('the consolidated gambling audit reproduces exact input pins and all scoped reference dispositions',()=>{
 const result=JSON.parse(execFileSync(process.execPath,['scripts/audit-2027-gambling-consolidation.mjs','--check'],{encoding:'utf8',timeout:30000}));
 assert.equal(result.denominator.members,201);
 assert.equal(result.denominator.cells,2613);
 assert.equal(result.denominator.incoming,51);
 assert.equal(result.denominator.distinctMemberReferences,1384);
 assert.equal(result.productionAdmissionVerified,false);
});
