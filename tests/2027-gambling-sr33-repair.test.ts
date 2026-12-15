import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {assertHistoricalJournalPersistenceAllowed,isMisboundSr33Paper} from '../src/sources/minnesota/senate-journal-correction-holds.js';
test('reviewed original source replay is held without disabling unrelated journal ingestion',()=>{
 for(const host of ['www.senate.mn','www.mnsenate.gov'])for(const path of ['/journals/2023-2024/20240519119.pdf','/journals/2025-2026/20250423023.pdf'])assert.throws(()=>assertHistoricalJournalPersistenceAllowed('https://'+host+path),/legacy canonical replay held/);
 assert.doesNotThrow(()=>assertHistoricalJournalPersistenceAllowed('https://www.senate.mn/journals/2025-2026/20250424024.pdf'));
 const u='https://www.senate.mn/journals/2025-2026/20250423023.pdf',a={billIdentifier:'SF3414',questionText:'The question was taken on the adoption of the resolution.',yeas:52,nays:13};
 assert.equal(isMisboundSr33Paper(u,a),true);
 assert.equal(isMisboundSr33Paper(u,{...a,billIdentifier:'SR33'}),false);
 assert.equal(isMisboundSr33Paper(u,{...a,questionText:'The question was taken on the adoption of the motion.',yeas:15,nays:50}),false);
 assert.equal(isMisboundSr33Paper('https://www.senate.mn/journals/2025-2026/20250424024.pdf',a),false);
});
test('production correction plan binds exact reviewed artifact and limits writes to one association transaction',()=>{
 const out=JSON.parse(execFileSync(process.execPath,['--import','tsx','scripts/run-2027-gambling-sr33-repair.mjs','--plan'],{encoding:'utf8',timeout:30000}));
 assert.equal(out.choices,251);assert.equal(out.sourceSnapshotArtifact,16843180392);assert.deepEqual(out.mutations,{resolutionInsert:1,eventAssociation:1,paperAssociation:1,linkFingerprint:1,receipt:1});assert.equal(out.writeReady,false);
});
