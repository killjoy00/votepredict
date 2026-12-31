import assert from 'node:assert/strict';
import type { PoolClient } from 'pg';
import { isWaveReceipt, STAGE2_VINTAGE } from '../src/evidence/stage2-receipts';
import { loadProjectedMinnesotaReceipts } from '../src/evidence/minnesota-unified-evidence';
import { loadTexasUnifiedMemberEvidence } from '../src/sources/texas/unified-evidence';
import { loadTexasBillDetail, loadTexasPacReceipts } from '../src/sources/texas/stored-research';
import { loadDeepTexasBillResearch } from '../src/forecasting/deep-runtime';

export async function verifyStage2Receipts(db: PoolClient) {
  const counts = await db.query(`SELECT jurisdiction, family, count(*)::int n,
    count(DISTINCT subject)::int subjects FROM public.stage2_receipts
    WHERE vintage=$1 GROUP BY jurisdiction,family ORDER BY jurisdiction,family`, [STAGE2_VINTAGE]);
  console.table(counts.rows);
  assert.deepEqual(Object.fromEntries(counts.rows.map(r => [r.jurisdiction + '/' + r.family, r.n])), {
    'us-mn/committee_vote': 35038, 'us-mn/testimony_role': 1851, 'us-mn/questionnaire_scorecard': 1045,
    'us-tx/bill_text': 92977, 'us-tx/bill_analysis': 17641, 'us-tx/fiscal_note': 21719,
    'us-tx/committee_vote': 46843, 'us-tx/floor_vote': 84324, 'us-tx/campaign_finance': 2266,
    'us-tx/pac_purpose': 41992, 'us-tx/statement': 39, 'us-tx/scorecard_questionnaire': 3,
  });
  assert.equal(counts.rows.find(r => r.family === 'bill_text').subjects, 48618);
  const floor = await db.query(`SELECT receipt->>'ballotProvenance' provenance, count(*)::int n
    FROM public.stage2_receipts WHERE jurisdiction='us-tx' AND family='floor_vote' AND vintage=$1
    GROUP BY 1 ORDER BY 1`, [STAGE2_VINTAGE]);
  assert.deepEqual(floor.rows, [
    { provenance: 'derived_from_unanimous_tally', n: 83994 },
    { provenance: 'printed_via_same_as_previous_roll_call', n: 330 },
  ]);

  // Prove SQL objects are consumed, including where the fallback produces identical JSON.
  const seen = new WeakSet<object>();
  const reader = { query: (async (sql: string, args: unknown[]) => {
    const result = await db.query(sql, args);
    if (sql.includes('FROM public.stage2_receipts')) {
      for (const row of result.rows) seen.add(row.receipt);
    }
    return result;
  }) as PoolClient['query'] };
  const asOf = '2027-01-01';
  const mn = await loadProjectedMinnesotaReceipts(reader, 'lrl:15513', asOf);
  const mnRows = mn?.summary.recentRecords.filter(r => isWaveReceipt(r.key)) ?? [];
  assert(mnRows.length > 0 && mnRows.every(r => seen.has(r)));
  const tx = await loadTexasUnifiedMemberEvidence(reader, { identifier: 'tx-lrl:5544', asOf, includeDerivedUnanimous: true });
  const txRows = tx?.records.filter(r => isWaveReceipt(r.key)) ?? [];
  assert.equal(txRows.filter(r => r.ballotProvenance).length, 2720);
  assert.equal(txRows.filter(r => r.family === 'committee_vote').length, 1657);
  assert(txRows.every(r => seen.has(r)));
  const pac = await loadTexasPacReceipts(reader, 5544, asOf);
  assert.equal(pac.length, 349);
  assert(pac.every(r => seen.has(r) && r.stance === null));
  const detail = await loadTexasBillDetail(reader, 'HB10', '89R', asOf);
  const packet = await loadDeepTexasBillResearch({ jurisdiction: 'us-tx', session: '89R', billIdentifier: 'HB10', asOf }, reader);
  assert(packet && packet.stage3ForecastingStatus === 'held');
  assert.deepEqual(detail.historicalBillTexts, packet.billTextVersions);
  assert.deepEqual(detail.historicalAnalysesAndFiscalNotes, [...packet.billAnalyses, ...packet.fiscalNotes]);
  for (const list of [detail.historicalBillTexts, detail.historicalAnalysesAndFiscalNotes,
    packet.billTextVersions, packet.billAnalyses, packet.fiscalNotes]) {
    assert(list.length > 0 && list.every(r => seen.has(r)));
  }
}
