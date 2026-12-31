import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const VALID_GAP_STATUSES = new Set(['collected', 'published_not_yet_collected', 'proven_not_published']);

test('Stage 1 2026-12-30 MN and TX inventories match verified counts, enforce cross-state isolation, and keep Stage 3 inactive', () => {
  const tx = JSON.parse(fs.readFileSync('data/texas/stage1-inventory-20261225.json', 'utf8'));
  const mn = JSON.parse(fs.readFileSync('data/evidence/mn-stage1-inventory-20261230.json', 'utf8'));
  const doc = fs.readFileSync('docs/STAGE1_INVENTORY_AND_CLOSEOUT_20261230.md', 'utf8');

  assert.equal(tx.jurisdiction, 'us-tx');
  assert.equal(mn.jurisdiction, 'us-mn');
  for (const { stageGateStatus: gate } of [tx, mn]) {
    assert.equal(gate.stage1SubstantiallyComplete, true);
    assert.equal(gate.stage1GapClosureWave20261230OpenAsDraftPrs, false);
    assert.equal(gate.stage2NewDatasetsWiringPending, false);
    assert.equal(gate.stage2RepositoryWiringComplete, true);
    assert.equal(gate.stage3Active, false);
    assert.ok(gate.remainingStage1Gaps.length);
    assert.ok(fs.existsSync(gate.repositoryStatusReport));
  }

  const txWave = tx.stage1GapClosureWave20261230DraftPrs as Record<string, Record<string, unknown>>;
  const mnWave = mn.stage1GapClosureWave20261230DraftPrs as Record<string, Record<string, unknown>>;
  assert.equal(Object.keys(txWave).length, 7);
  assert.equal(Object.keys(mnWave).length, 4);

  for (const [k, entry] of Object.entries(txWave)) {
    assert.ok(VALID_GAP_STATUSES.has(String(entry.status)), `Invalid status for ${k}`);
    assert.equal(entry.spotCheck, '30/30 passed (0.00% error rate)');
    assert.ok(doc.includes(`#${entry.draftPr}`), `Closeout doc missing TX Draft PR #${entry.draftPr}`);
  }
  for (const [k, entry] of Object.entries(mnWave)) {
    assert.ok(VALID_GAP_STATUSES.has(String(entry.status)), `Invalid status for ${k}`);
    assert.equal(entry.spotCheck, '30/30 passed (0.00% error rate)');
    assert.ok(doc.includes(`#${entry.draftPr}`), `Closeout doc missing MN Draft PR #${entry.draftPr}`);
  }

  const floor = txWave.txItem3SenateFloorVotesUnanimousAndJournal;
  const manifest = JSON.parse(fs.readFileSync(String(floor.manifestPath), 'utf8'));
  const rolls = manifest.summary.byCategory;
  const ballots = manifest.summary.ballotsAddedByCategory;
  const total = (counts: Record<string, number>, filter: RegExp) =>
    Object.entries(counts).reduce((n, [k, v]) => n + (filter.test(k) ? v : 0), 0);
  assert.equal(total(rolls, /derived_from_unanimous/), 2710);
  assert.equal(total(rolls, /printed_(full|dissent)/), 298);
  assert.equal(total(ballots, /via_same_as_previous/), floor.previousRollBallots);
  assert.equal(total(rolls, /absent_only|sub_quorum|certification_anomaly/), floor.zeroBallotHolds);
  assert.equal(total(rolls, /.*/), 3998);

  // Spot-check key headline totals
  assert.equal(txWave.txItem1HistoricalBillTexts86Rto89R.totalVersionedDocuments, 92977);
  assert.equal(txWave.txItem2SenateCommitteeVotesBySenator.verifiedCommitteeRolls, 5017);
  assert.equal(txWave.txItem5BillAnalysesAndFiscalNotes87Rto89R.totalDocuments, 39360);
  assert.equal(mnWave.mnItem1HouseCommitteeVotes2025To2026Recovery.htmlMinutesVerifiedRolls, 347);
  assert.equal(mnWave.mnItem2HouseCommitteeVotes2021To2024.verifiedRolls, 1774);
  assert.equal(mnWave.mnItem3HouseCommitteeRostersAndLeadership2021To2028.assignments2021To2026, 1304);
  assert.equal(mnWave.mnItem4CrossSpectrumScorecardsAndEndorsements.totalRecords, 1485);
});
