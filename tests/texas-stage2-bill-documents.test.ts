import assert from 'node:assert/strict';
import test from 'node:test';
import {
  TEXAS_BILL_DOCUMENT_SHARD_FILES,
  TEXAS_STAGE2_WIRED_SOURCES,
  readTexasStage2ReadinessSummary,
  readVerifiedTexasBillDetail,
  readVerifiedTexasBillReceipts,
  readVerifiedTexasBillTexts,
  readVerifiedTexasBillAnalysesAndFiscalNotes,
} from '../src/sources/texas/unified-evidence';
import {
  readTexasBillResearchPacketForForecast,
} from '../src/sources/texas/forecast-evidence-access';
import {
  getLoadedTexasBillDocumentShardsForTest,
} from '../src/sources/texas/bill-documents-stage2';

test('TEXAS_STAGE2_WIRED_SOURCES registers all 15 bill-text & analyses shards and readiness summary reads manifests lazily without decompressing shards', () => {
  const wired = new Set<string>(TEXAS_STAGE2_WIRED_SOURCES.stage1CorpusFiles);
  for (const file of TEXAS_BILL_DOCUMENT_SHARD_FILES) {
    assert.ok(wired.has(file), `Missing ${file} from TEXAS_STAGE2_WIRED_SOURCES`);
  }

  const readiness = readTexasStage2ReadinessSummary();
  assert.equal(readiness.jurisdiction, 'us-tx');
  assert.equal(readiness.stage3ForecastingStatus, 'held');
  assert.equal(readiness.historicalBillTexts86Rto89R, 92_977);
  assert.equal(readiness.historicalBillTextBills86Rto89R, 48_618);
  assert.equal(readiness.analysesAndFiscalNotes87Rto89R, 39_360);
  assert.equal(readiness.billAnalyses87Rto89R, 17_641);
  assert.equal(readiness.fiscalNotes87Rto89R, 21_719);

  // Manifest-only readiness summary must NOT eagerly decompress any gzipped bill text or analysis shard
  const loadedBeforeQuery = getLoadedTexasBillDocumentShardsForTest();
  assert.deepEqual(loadedBeforeQuery.billTextShardsLoaded, []);
  assert.deepEqual(loadedBeforeQuery.analysisShardsLoaded, []);
});

test('TX #1 & TX #5: Lazy per-session loading serves multi-version historical bill texts, bill analyses, and fiscal notes across 86R-89R and specials', () => {
  // Query a voted 89R bill (HB 10): must load ONLY 89r-voted (not 89r-unvoted or other sessions!)
  const hb10Texts = readVerifiedTexasBillTexts('89R', 'HB 10');
  assert.ok(hb10Texts.length >= 2, `Expected multiple versions for 89R HB10, got ${hb10Texts.length}`);
  assert.ok(hb10Texts.some((v) => v.versionCode === 'I' && v.versionLabel === 'introduced'));
  assert.ok(hb10Texts.every((v) => v.publishedOn === null));
  assert.ok(hb10Texts.every((v) => v.availabilityBasis === 'session_sine_die_conservative_upper_bound'));
  assert.ok(hb10Texts.every((v) => v.usableAfter === '2025-06-02T23:59:59.999Z'));
  assert.ok(hb10Texts.every((v) => /^[a-f0-9]{64}$/.test(v.sourceSha256)));
  assert.ok(hb10Texts.every((v) => v.sourceUrl.startsWith('https://capitol.texas.gov/')));
  assert.ok(hb10Texts.every((v) => (v.fullText?.length ?? 0) > 0));

  const loadedAfter89RVoted = getLoadedTexasBillDocumentShardsForTest();
  assert.deepEqual(loadedAfter89RVoted.billTextShardsLoaded, ['89r-voted']);
  assert.deepEqual(loadedAfter89RVoted.analysisShardsLoaded, []);

  // Query analyses & fiscal notes for 89R HB10
  const hb10Docs = readVerifiedTexasBillAnalysesAndFiscalNotes('89R', 'HB10');
  assert.ok(hb10Docs.some((d) => d.docType === 'bill_analysis'));
  assert.ok(hb10Docs.some((d) => d.docType === 'fiscal_note'));
  assert.ok(hb10Docs.every((d) => d.publishedOn === null && /^[a-f0-9]{64}$/.test(d.sourceSha256)));
  assert.ok(hb10Docs.every((d) => (d.fullText?.length ?? 0) > 0));

  const loadedAfter89RDocs = getLoadedTexasBillDocumentShardsForTest();
  assert.deepEqual(loadedAfter89RDocs.analysisShardsLoaded, ['89r']);

  // Query special-session bill texts & analyses (871 HB1) and 86R bill text (86R HB1)
  const spTexts = readVerifiedTexasBillTexts('871', 'HB1');
  assert.ok(spTexts.length >= 1);
  assert.equal(spTexts[0].usableAfter, '2021-08-06T23:59:59.999Z');

  const spDocs = readVerifiedTexasBillAnalysesAndFiscalNotes('871', 'HB1');
  assert.ok(spDocs.some((d) => d.docType === 'bill_analysis'));

  const s86Texts = readVerifiedTexasBillTexts('86R', 'HB1');
  assert.ok(s86Texts.length >= 1);
  assert.equal(s86Texts[0].usableAfter, '2019-05-27T23:59:59.999Z');

  // Filtering by versionCode and docType works cleanly
  const introOnly = readVerifiedTexasBillTexts('89R', 'HB10', { versionCode: 'I', includeFullText: false });
  assert.equal(introOnly.length, 1);
  assert.equal(introOnly[0].versionCode, 'I');
  assert.equal(introOnly[0].fullText, null);
  assert.ok(introOnly[0].excerpt.length > 0);

  const fnOnly = readVerifiedTexasBillAnalysesAndFiscalNotes('89R', 'HB10', { docType: 'fiscal_note' });
  assert.ok(fnOnly.length >= 1 && fnOnly.every((d) => d.docType === 'fiscal_note'));
});

test('Strict two-clock asOf safety prevents mid-session leakage while serving completed prior sessions', () => {
  // 1900-01-01: zero documents across every session
  assert.equal(readVerifiedTexasBillTexts('86R', 'HB1', { asOf: '1900-01-01' }).length, 0);
  assert.equal(readVerifiedTexasBillTexts('89R', 'HB10', { asOf: '1900-01-01' }).length, 0);
  assert.equal(readVerifiedTexasBillAnalysesAndFiscalNotes('89R', 'HB10', { asOf: '1900-01-01' }).length, 0);

  // Mid-89R cutoff (2025-04-01): 89R (sine die 2025-06-02) MUST be strictly withheld, while 87R/88R are available
  assert.equal(readVerifiedTexasBillTexts('89R', 'HB10', { asOf: '2025-04-01' }).length, 0);
  assert.equal(readVerifiedTexasBillAnalysesAndFiscalNotes('89R', 'HB10', { asOf: '2025-04-01' }).length, 0);
  assert.ok(readVerifiedTexasBillTexts('88R', 'HB1942', { asOf: '2025-04-01' }).length >= 1);
  assert.ok(readVerifiedTexasBillAnalysesAndFiscalNotes('88R', 'HB1942', { asOf: '2025-04-01' }).length >= 1);

  // Exact sine die boundary for 89R (2025-06-02 withheld, 2025-06-03 visible)
  assert.equal(readVerifiedTexasBillTexts('89R', 'HB10', { asOf: '2025-06-02' }).length, 0);
  assert.ok(readVerifiedTexasBillTexts('89R', 'HB10', { asOf: '2025-06-03' }).length >= 2);
  assert.equal(readVerifiedTexasBillAnalysesAndFiscalNotes('89R', 'HB10', { asOf: '2025-06-02' }).length, 0);
  assert.ok(readVerifiedTexasBillAnalysesAndFiscalNotes('89R', 'HB10', { asOf: '2025-06-03' }).length >= 2);

  // Invalid cutoffs fail closed
  for (const bad of ['bad', '2026-02-30', '2025-04-01T12:00:00']) {
    assert.equal(readVerifiedTexasBillTexts('88R', 'HB1942', { asOf: bad }).length, 0);
    assert.equal(readVerifiedTexasBillAnalysesAndFiscalNotes('88R', 'HB1942', { asOf: bad }).length, 0);
    assert.equal(readTexasBillResearchPacketForForecast('88R', 'HB1942', { asOf: bad }), null);
  }
});

test('Presentation (readVerifiedTexasBillDetail / receipts) and Deep forecast bill research packet reconcile 1:1 with URL deduplication', () => {
  const asOf = '2026-12-26T00:00:00.000Z';
  const detail = readVerifiedTexasBillDetail('HB10', '89R', { asOf });
  const packet = readTexasBillResearchPacketForForecast('89R', 'HB10', { asOf })!;

  assert.equal(packet.jurisdiction, 'us-tx');
  assert.equal(packet.stage3ForecastingStatus, 'held');
  assert.equal(packet.billTextVersions.length, detail.historicalBillTexts.length);
  assert.equal(
    packet.billAnalyses.length + packet.fiscalNotes.length,
    detail.historicalAnalysesAndFiscalNotes.length,
  );
  assert.deepEqual(
    packet.billTextVersions.map((v) => v.sourceSha256),
    detail.historicalBillTexts.map((v) => v.sourceSha256),
  );

  // Gambling bill 88R HB1942 deduplicates cleanly by URL in readVerifiedTexasBillReceipts
  const receipts = readVerifiedTexasBillReceipts('HB1942', '88R', { asOf });
  const urls = receipts.analysesAndFiscalNotes.map((d) => d.url);
  assert.equal(new Set(urls).size, urls.length, 'Expected zero duplicate analysis/fiscal-note URLs');
  assert.ok(urls.length >= 2);

  // Mid-89R cutoff withheld in both detail and forecast packet
  const detailApr = readVerifiedTexasBillDetail('HB10', '89R', { asOf: '2025-04-01' });
  const packetApr = readTexasBillResearchPacketForForecast('89R', 'HB10', { asOf: '2025-04-01' })!;
  assert.equal(detailApr.historicalBillTexts.length, 0);
  assert.equal(detailApr.historicalAnalysesAndFiscalNotes.length, 0);
  assert.equal(packetApr.billTextVersions.length, 0);
  assert.equal(packetApr.billAnalyses.length, 0);
  assert.equal(packetApr.fiscalNotes.length, 0);
});

test('Texas bill detail and search respect availability for nested records and prefiles', async () => {
  const { searchTexasStage1BillIndex } = await import('../src/sources/texas/unified-evidence');
  const asOf = '2025-04-01';
  const early = readVerifiedTexasBillDetail('HB101', '90R', { asOf });
  assert.equal(early.prefile90RText, null);
  assert.deepEqual(early.prefiles90R, []);
  assert.deepEqual(early.authorRelationships, []);
  assert.equal(searchTexasStage1BillIndex({ session: '90R', asOf }).total, 0);
  assert.equal(searchTexasStage1BillIndex({ session: '89R', asOf }).total, 0);
  assert.equal(searchTexasStage1BillIndex({ session: '88R', asOf: '2026-02-30' }).total, 0);
  assert.ok(searchTexasStage1BillIndex({ session: '88R', asOf }).total > 0);
  const during = readVerifiedTexasBillDetail('HB10', '89R', { asOf });
  assert.deepEqual(during.indexedHistories, []);
  assert.deepEqual(during.recoveredHistories, []);
  assert.ok(during.authorRelationships.every(r => Date.parse(r.usableAfter) < Date.parse(asOf)));
  const before = readVerifiedTexasBillReceipts('HB1002', '87R', { asOf: '2021-03-29' });
  assert.equal(before.witnessCatalogCount, 0);
  assert.equal(readTexasBillResearchPacketForForecast('us-mn', 'HB10', { asOf }), null);
  assert.equal(readTexasBillResearchPacketForForecast('89R', 'HF10', { asOf }), null);
});

test('TLO resolution filenames map to full bill IDs, including analysis and research packets', () => {
  const asOf = '2027-01-02';
  for (const id of ['HJR1', 'SJR1', 'SCR1', 'HCR5']) {
    const short = id.slice(0, 2) + id.slice(3);
    const detail = readVerifiedTexasBillDetail(id, '89R', { asOf });
    assert(detail.historicalBillTexts.length > 0, id);
    assert.deepEqual(readVerifiedTexasBillTexts('89R', short), detail.historicalBillTexts);
    const packet = readTexasBillResearchPacketForForecast('89R', id, { asOf })!;
    assert.deepEqual(packet.billTextVersions, detail.historicalBillTexts);
    assert([...packet.billTextVersions, ...packet.billAnalyses, ...packet.fiscalNotes].every(r => r.billIdentifier === id));
    assert.deepEqual(readVerifiedTexasBillTexts('89R', id, { asOf: '2025-06-02' }), []);
  }
});
