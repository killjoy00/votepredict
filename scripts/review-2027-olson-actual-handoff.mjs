// Test-only compatibility review of actual seven-part evidence against the
// integration owner's pinned, read-only adapter. No actual receipts or approval.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const integrationHead='d139d7d6076abfd3daa1835376d7e710b26fe8a6';
const dir=process.argv[2];
assert.ok(dir);
assert.equal(execFileSync('git',['-C',dir,'rev-parse','HEAD'],{encoding:'utf8'}).trim(),integrationHead);
assert.ok(!process.env.NEON_API_KEY&&!process.env.DATABASE_URL&&!process.env.DATABASE_URL_UNPOOLED&&!process.env.NEON_DATABASE_URL);
const {olsonHandoffDigest,reviewExpandedOlsonHandoff}=await import(pathToFileURL(resolve(dir,'src/legislators/preseason-olson-expanded.ts')).href);
const read=n=>JSON.parse(readFileSync('docs/evaluation/source-proof/2027-olson-'+n+'-20261206.json','utf8'));
const handoff={index:read('profile-integration-index'),floor:[0,1,2,3].map(i=>read('profile-floor-'+i)),committee:read('profile-committee'),nonchoices:read('profile-nonchoices')};
const digest=olsonHandoffDigest(handoff); // test only; never a production approval pin
const hash=x=>createHash('sha256').update(x).digest('hex');
const proofs=handoff.index.journals.filter(j=>j.namedFloor||j.committeeChoices).map(j=>({lrlId:'15701',sourceUrl:j.sourceUrl,bodySha256:j.bodySha256,bodyBytes:j.bodyBytes,receiptSha:hash('synthetic-test-only:'+j.sourceUrl),originalHashVerified:true,receiptHashVerified:true,archiveCompleted:true}));
assert.equal(proofs.length,164);
assert.equal(reviewExpandedOlsonHandoff(handoff,undefined,proofs).state,'not_approved');
const none=reviewExpandedOlsonHandoff(handoff,digest,[]);
assert.equal(none.state,'ready',none.reason);assert.equal(none.decisions.length,0);assert.equal(none.withheld,1756);
const all=reviewExpandedOlsonHandoff(handoff,digest,proofs);
assert.equal(all.state,'ready',all.reason);assert.equal(all.floorReviewed,1504);assert.equal(all.committeeReviewed,252);assert.equal(all.nonchoiceMarkers,28);assert.equal(all.decisions.length,1756);assert.equal(all.withheld,0);
const keys=new Set(all.decisions.map(x=>x.key));assert.equal(keys.size,1756);assert.ok(handoff.nonchoices.rows.every(x=>!keys.has(x.eventKey)));
const old=new Set(handoff.index.journals.filter(j=>j.originalRetained).map(j=>j.sourceUrl));
const prior=reviewExpandedOlsonHandoff(handoff,digest,proofs.filter(p=>old.has(p.sourceUrl)));
assert.equal(prior.state,'ready');assert.equal(prior.decisions.length,249);assert.equal(prior.withheld,1507);
const bad={...proofs[0],bodyBytes:proofs[0].bodyBytes+1};
const held=reviewExpandedOlsonHandoff(handoff,digest,[bad,...proofs.slice(1)]);
assert.equal(held.state,'ready');assert.ok(held.withheld>0);assert.ok(held.decisions.every(r=>r.sourceUrl!==bad.sourceUrl));
const duplicate=reviewExpandedOlsonHandoff(handoff,digest,[...proofs,proofs[0]]);
assert.equal(duplicate.state,'ready');assert.equal(duplicate.withheld,held.withheld);
const mutation=structuredClone(handoff);mutation.nonchoices.rows[0].choice='nay';
assert.equal(reviewExpandedOlsonHandoff(mutation,digest,proofs).state,'not_approved');
assert.equal(reviewExpandedOlsonHandoff(mutation,olsonHandoffDigest(mutation),proofs).state,'invalid');
console.log('OLSON_ACTUAL_COMPAT '+JSON.stringify({integrationHead,floor:all.floorReviewed,committee:all.committeeReviewed,nonchoices:all.nonchoiceMarkers,syntheticAll:all.decisions.length,syntheticPrior:prior.decisions.length,withoutProof:none.withheld,negativeControls:4,actualReceiptsVerified:0,servingApproved:false}));
