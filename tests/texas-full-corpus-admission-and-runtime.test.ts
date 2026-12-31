import test from 'node:test';
import assert from 'node:assert/strict';
import { Pool, type PoolClient } from 'pg';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { loadTexasBillDetail } from '../src/sources/texas/stored-research';
import { ownedTexasSources } from '../src/sources/texas/source-ownership';
import { texasBillRoles } from '../src/sources/texas/bill-roles';
import {
  admitTexasStage1Corpus,
  TEXAS_ALL_SESSION_SPECS,
  TEXAS_CORPUS_ADMISSION_VERSION,
} from '../src/sources/texas/corpus-admission';
import { collectMemberFloorVotes, loadTexasUnifiedMemberEvidence, filterUnifiedTexasEvidence, readVerifiedTexasMemberFloorVotes } from '../src/sources/texas/unified-evidence';
import {
  FORECAST_RUNTIME_UNIFIED_EVIDENCE_VERSION,
  loadForecastRuntimeUnifiedEvidenceCoverage,
  queryForecastRuntimeUnifiedEvidencePage,
} from '../src/forecasting/unified-evidence-runtime';
import { loadQuickRuntimeUnifiedEvidencePage } from '../src/forecasting/runtime';
import { loadQuickShadowUnifiedEvidencePage } from '../src/forecasting/quick-evidence-shadow';
import { loadDeepRuntimeUnifiedEvidencePage, loadDeepTexasBillResearch } from '../src/forecasting/deep-runtime';

const dbUrl = process.env.VOTEPREDICT_INTEGRATION_DATABASE_URL || process.env.DATABASE_URL;
const isLocalPg = Boolean(dbUrl && ['localhost', '127.0.0.1'].includes(new URL(dbUrl).hostname));
const runUnboundedTxAudit = process.env.VOTEPREDICT_UNBOUNDED_TX_AUDIT === '1';

// The corpus holds the unique us-tx jurisdiction key until rollback. Give it
// a clean, local database so concurrent isolation tests can use that key.
// Cleanup follows the actual query lifetime, even if the test deadline fires.
async function withCorpusDatabase(run: (client: PoolClient) => Promise<void>) {
  const url = new URL(dbUrl!);
  assert(isLocalPg && !url.search && !url.hash, 'Expected a local disposable PostgreSQL URL');
  const name = 'tx_corpus_' + randomUUID().replaceAll('-', '');
  const admin = new Pool({ connectionString: url.href, max: 1 });
  try {
    await admin.query(`CREATE DATABASE "${name}"`);
    try {
      url.pathname = '/' + name;
      execFileSync(process.execPath, ['--import', 'tsx', 'scripts/migrate.ts'], {
        env: { ...process.env, DATABASE_URL: url.href, DATABASE_URL_UNPOOLED: url.href },
      });
      const pool = new Pool({ connectionString: url.href, max: 1 });
      try {
        const client = await pool.connect();
        try { await run(client); } finally { client.release(true); }
      } finally {
        await pool.end();
      }
    } finally {
      await admin.query(`DROP DATABASE "${name}"`);
    }
  } finally {
    await admin.end();
  }
}

test(
  'Full Texas Stage 1 canonical corpus admission (all 5 families), idempotency, dedup, and Quick/Shadow/Deep read-only runtime bridge',
  { skip: !isLocalPg, timeout: runUnboundedTxAudit ? 600_000 : 120_000 },
  () => withCorpusDatabase(async client => {
    try {
      await client.query('BEGIN');

      const admissionOpts = runUnboundedTxAudit
        ? {}
        : {
            maxFloorVotes: 250,
            maxCommitteeVotes: 250,
            maxWitnessLists: 500,
          };

      // 1. Admit all 5 Texas Stage 1 families (bounded vote/witness slice for fast CI;
      //    set VOTEPREDICT_UNBOUNDED_TX_AUDIT=1 for full unbounded release-gate verification).
      const first = await admitTexasStage1Corpus(client, admissionOpts);

      assert.equal(first.admissionVersion, TEXAS_CORPUS_ADMISSION_VERSION);
      assert.equal(first.jurisdiction, 'us-tx');
      assert.equal(first.sessionsEnsured, TEXAS_ALL_SESSION_SPECS.length);
      assert.ok(first.profiles, 'profiles family must execute');
      assert.equal(first.profiles.heldSeatsRecorded, 31);
      assert.equal(first.profiles.heldSeatsPersisted, 31);
      assert.equal(first.profiles.financeEvidenceInserted, 291);

      // Bills & 90R full prefile texts
      assert.equal(first.bills.historicalBillsUpserted, 48_607);
      assert.equal(first.bills.prefile90RBillsUpserted, 2_243);
      assert.equal(first.bills.prefile90RBillVersionsUpserted, 2_243);
      assert.equal(first.reconciliation.persistedBills, 48_607 + 2_243);
      assert.equal(first.reconciliation.persistedBillVersions, 2_243);

      // Fourth-audit TX-C2: persisted bills.metadata->>'isGamblingRelated' classifies 88R SB 643 true and 89R HB 4751 false
      const gamblingBillMetaRes = await client.query<{
        sess: string;
        ident: string;
        is_gambling: boolean;
      }>(
        `SELECT s.slug AS sess,
                b.identifier AS ident,
                COALESCE((b.metadata->>'isGamblingRelated')::boolean, false) AS is_gambling
           FROM bills b
           JOIN legislative_sessions s ON s.id = b.session_id
           JOIN jurisdictions j ON j.id = s.jurisdiction_id AND j.slug = 'us-tx'
          WHERE (s.slug = '88r' AND b.identifier = 'SB 643')
             OR (s.slug = '89r' AND b.identifier = 'HB 4751')
             OR (s.slug = '88r' AND b.identifier = 'HB 2291')`,
      );
      const gamblingMetaByBill = new Map(gamblingBillMetaRes.rows.map((r) => [`${r.sess}:${r.ident}`, r.is_gambling]));
      assert.equal(gamblingMetaByBill.get('88r:SB 643'), true, '88R SB 643 (charitable bingo) must be classified as gambling-related');
      assert.equal(gamblingMetaByBill.get('89r:HB 4751'), false, '89R HB 4751 (Texas Quantum Initiative) must NOT be classified as gambling-related');
      assert.equal(gamblingMetaByBill.get('88r:HB 2291'), false, '88R HB 2291 (handguns for retired judges) must NOT be classified as gambling-related');

      // Verify full untruncated 90R bill text persisted in bill_versions (> 1,200 chars)
      const longTextRes = await client.query<{ n: number }>(
        `SELECT count(*)::int AS n
           FROM bill_versions bv
          WHERE length(bv.raw_text) > 1200
            AND bv.bill_id IN (
              SELECT b.id
                FROM bills b
                JOIN legislative_sessions s ON s.id = b.session_id
                JOIN jurisdictions j ON j.id = s.jurisdiction_id AND j.slug = 'us-tx'
               WHERE s.slug = '90r'
            )`,
      );
      assert.ok(
        longTextRes.rows[0].n >= 2_100,
        `expected >=2,100 full untruncated 90R prefile texts in bill_versions, got ${longTextRes.rows[0].n}`,
      );

      // Floor votes & committee votes (with strict quarantine exclusion)
      assert.ok(first.votes.floorVoteEventsUpserted > 0);
      assert.ok(first.votes.floorMemberVotesUpserted > 0);
      assert.ok(first.votes.floorMemberVotesLinkedToMembership > 0);
      assert.ok(first.committeeVotes.committeeVoteEventsUpserted > 0);
      assert.ok(
        first.committeeVotes.committeeQuarantinedSkipped >= 15,
        `expected >=15 quarantined TX committee rolls skipped, got ${first.committeeVotes.committeeQuarantinedSkipped}`,
      );

      // Fourth-audit TX-C1: zero post-Sine-Die regular-session committee votes linked to a regular-session bill
      const postSineDieCmteRes = await client.query<{ c: number }>(
        `SELECT count(*)::int AS c
           FROM vote_events ve
           JOIN legislative_sessions s ON s.id = ve.session_id
           JOIN source_documents sd ON sd.id = ve.source_document_id
           JOIN jurisdictions j ON j.id = sd.jurisdiction_id AND j.slug = 'us-tx'
          WHERE sd.source_kind = 'texas_committee_minutes'
            AND ve.bill_id IS NOT NULL
            AND (
              (s.slug = '87r' AND ve.occurred_on > '2021-05-31'::date)
              OR (s.slug = '88r' AND ve.occurred_on > '2023-05-29'::date)
              OR (s.slug = '89r' AND ve.occurred_on > '2025-06-02'::date)
            )`,
      );
      assert.equal(postSineDieCmteRes.rows[0].c, 0, 'No post-Sine-Die committee vote may link to an ended regular-session bill');

      // All non-finance evidence families admitted
      assert.ok(first.evidence.tecLobbyingInserted > 100);
      assert.equal(first.evidence.scorecardsInserted, 1811);
      assert.equal(first.evidence.committeeAssignmentsInserted, 705);
      const expected = ownedTexasSources().filter(row => row.lrlId !== null);
      const verifyOwners = async () => {
        const actual = await client.query(
          `SELECT ei.metadata->>'texasEvidenceKey' k, sd.source_url url, sd.content_sha256 sha,
                  l.external_key person, s.slug session, c.slug chamber, m.district
           FROM evidence_items ei JOIN source_documents sd ON sd.id=ei.source_document_id
           JOIN memberships m ON m.id=ei.membership_id JOIN legislators l ON l.id=m.legislator_id
           JOIN legislative_sessions s ON s.id=m.session_id JOIN chambers c ON c.id=m.chamber_id
           JOIN jurisdictions j ON l.jurisdiction_id=j.id AND j.slug='us-tx'
           WHERE ei.metadata ? 'ownerLrlId'`);
        const index = new Map(actual.rows.map(r => [r.k, r]));
        assert.equal(index.size, expected.length);
        assert.equal(actual.rowCount, expected.length);
        for (const source of expected) {
          const row = index.get(source.key);
          assert.ok(row, source.key);
          assert.equal(row.person, 'tx-lrl:' + source.lrlId);
          assert.equal(row.session, source.session.toLowerCase());
          assert.equal(row.chamber, source.chamber);
          assert.equal(Number(row.district), source.district);
          assert.equal(row.url, source.sourceUrl);
          assert.equal(row.sha, source.sourceSha256);
          assert.notEqual(row.sha, source.discoverySha256);
        }
      };
      await verifyOwners();
      const leach = await loadTexasUnifiedMemberEvidence(client, { identifier: 'tx-lrl:5722', asOf: '2025-04-01' });
      assert.ok(leach?.records.some(r => r.key === 'tx:history-role:88R:HB1942:author:5722'
        && r.gamblingRelated && /sports wagering/i.test(r.excerpt ?? '')));
      const stored = await client.query(
        `SELECT b.metadata->'authorRelationships' roles FROM bills b
          JOIN legislative_sessions s ON s.id=b.session_id
          JOIN jurisdictions j ON j.id=s.jurisdiction_id AND j.slug='us-tx'
          WHERE s.slug='88r' AND b.identifier='HB 1942'`);
      assert.deepEqual(stored.rows[0].roles, texasBillRoles('HB1942','88R'));
      assert.equal(first.evidence.witnessListsInserted, runUnboundedTxAudit ? 11_247 : 500);
      const lists = await client.query(
        `SELECT upper(s.slug) AS session, count(*)::int hearings,
                count(DISTINCT sd.source_url)::int originals,
                sum(jsonb_array_length(ei.metadata->'witnesses'))::int entries
           FROM evidence_items ei JOIN source_documents sd ON sd.id = ei.source_document_id
           JOIN jurisdictions j ON j.id = sd.jurisdiction_id AND j.slug = 'us-tx'
           JOIN bills b ON b.id = ei.bill_id
           JOIN legislative_sessions s ON s.id = b.session_id AND s.jurisdiction_id = j.id
          WHERE sd.source_kind = 'texas_witness_list' AND sd.session_id = s.id
            AND upper(s.slug) = ei.metadata->>'session' AND sd.source_url = ei.metadata->>'tloUrl'
            AND ei.membership_id IS NULL AND ei.stance IS NULL AND ei.evidence_kind = 'context'
            AND jsonb_array_length(ei.metadata->'witnesses') > 0
          GROUP BY s.slug ORDER BY s.slug`,
      );
      assert.equal(lists.rows.reduce((sum, row) => sum + row.originals, 0), first.evidence.witnessListsInserted);
      if (runUnboundedTxAudit) {
        const seen = new WeakSet<object>();
        const reader = { query: (async (sql: string, args: unknown[]) => {
          const result = await client.query(sql, args);
          for (const row of result.rows) if (row.witnesses) seen.add(row.witnesses);
          return result;
        }) as PoolClient['query'] };
        const cutoff = '2021-03-30';
        const detail = await loadTexasBillDetail(reader, 'HB1002', '87R', cutoff);
        const packet = await loadDeepTexasBillResearch({
          jurisdiction: 'us-tx', session: '87R', billIdentifier: 'HB1002', asOf: cutoff,
        }, reader);
        assert.equal(detail.witnessHearings.length, 1);
        assert.deepEqual(detail.witnessHearings, packet?.witnessHearings);
        assert.ok(seen.has(detail.witnessHearings[0].witnesses));
        assert.ok(packet && seen.has(packet.witnessHearings[0].witnesses));
        assert.deepEqual(lists.rows, [
          { session: '87R', hearings: 3497, originals: 3497, entries: 44427 },
          { session: '88R', hearings: 3880, originals: 3880, entries: 60763 },
          { session: '89R', hearings: 3870, originals: 3870, entries: 52946 },
        ]);
      }

      // 2. Verify idempotency: re-running must not duplicate bills, vote events, or evidence items
      if (!runUnboundedTxAudit) {
        // Deliberately attach Nichols's article to the incoming senator. Same key,
        // wrong member. Skipping existing keys would preserve the contamination.
        const contaminated = await client.query(
          `UPDATE evidence_items ei SET membership_id = (
             SELECT m.id FROM memberships m JOIN legislators l ON l.id=m.legislator_id
             JOIN legislative_sessions s ON s.id=m.session_id
             WHERE l.external_key='tx-lrl:5737' AND s.slug='90r')
           FROM source_documents sd
           WHERE sd.id=ei.source_document_id AND sd.source_kind='texas_member_media'
             AND ei.metadata->>'ownerLrlId'=$1`, [
            '5631',
          ]);
        assert.ok(contaminated.rowCount);
        const second = await admitTexasStage1Corpus(client, admissionOpts);
        await verifyOwners();
        assert.equal(second.reconciliation.persistedBills, first.reconciliation.persistedBills);
        assert.equal(second.reconciliation.persistedBillVersions, first.reconciliation.persistedBillVersions);
        assert.equal(second.reconciliation.persistedVoteEvents, first.reconciliation.persistedVoteEvents);
        assert.equal(second.reconciliation.persistedEvidenceItems, first.reconciliation.persistedEvidenceItems);
        assert.equal(second.evidence.tecLobbyingInserted, 0);
        assert.equal(second.evidence.scorecardsInserted, 0);
        assert.equal(second.evidence.committeeAssignmentsInserted, 0);
        assert.equal(second.evidence.officialWebsitesInserted, 0);
        assert.equal(second.evidence.memberMediaInserted, 0);
        assert.equal(second.evidence.witnessListsInserted, 0);
        assert.ok(second.evidence.skippedAlreadyPresent > 2_000);
      }

      // Use the database clock after admission; the strict cutoff must include newly inserted rows.
      const cutoff = await client.query<{ as_of: Date }>('SELECT clock_timestamp() AS as_of');
      const asOf = new Date(cutoff.rows[0].as_of).toISOString();

      // 3. Verify zero double-counting in loadTexasUnifiedMemberEvidence for Bryan Hughes (tx-lrl:5544)
      const hughesDossier = await loadTexasUnifiedMemberEvidence(client, {
        identifier: 'tx-lrl:5544',
        asOf,
        limit: 500,
      });
      assert.ok(hughesDossier, 'Bryan Hughes dossier must load');
      const canonicalRecords = hughesDossier.records.filter((r) => r.origin === 'canonical_db');
      assert.ok(canonicalRecords.length >= 10, `expected >=10 canonical DB records for Hughes, got ${canonicalRecords.length}`);
      const canonicalFamilies = new Set(canonicalRecords.map((r) => r.family));
      assert.ok(canonicalFamilies.has('campaign_finance'), 'Hughes must have canonical campaign_finance');
      assert.ok(canonicalFamilies.has('lobbying'), 'Hughes must have canonical lobbying');
      assert.ok(canonicalFamilies.has('scorecard_questionnaire'), 'Hughes must have canonical scorecards');
      assert.ok(canonicalFamilies.has('testimony_role'), 'Hughes must have canonical committee assignments');
      assert.ok(canonicalFamilies.has('website'), 'Hughes must have canonical official website');
      assert.ok(canonicalFamilies.has('statement'), 'Hughes must have canonical official press releases');
      // Offline duplicates for those admitted families must be removed!
      assert.equal(hughesDossier.records.filter((r) => r.key.startsWith('tx:tec-finance:')).length, 0);
      assert.equal(hughesDossier.records.filter((r) => r.key.startsWith('tx:tec-lobby:')).length, 0);
      assert.equal(hughesDossier.records.filter((r) => r.key.startsWith('tx:scorecard:')).length, 0);
      assert.equal(hughesDossier.records.filter((r) => r.key.startsWith('tx:committee-role-89r:')).length, 0);
      assert.equal(hughesDossier.records.filter((r) => r.key.startsWith('tx:official-site:')).length, 0);
      assert.equal(hughesDossier.records.filter((r) => r.key.startsWith('tx:senate-press:')).length, 0);

      // Projected seat lookup returns the same canonical originals after admission.
      const documents = canonicalRecords.filter(r => r.documentTerms?.length);
      assert.ok(documents.length > 0);
      assert.ok(documents.every(r => r.stance === null));
      assert.equal(hughesDossier.records.filter(r => r.key.startsWith('tx:original:')).length, 0);
      for (const read of [loadQuickRuntimeUnifiedEvidencePage,loadQuickShadowUnifiedEvidencePage,loadDeepRuntimeUnifiedEvidencePage]) {
        const statements = await read({ jurisdiction:'us-tx',projectedKey:'TX-S-01',asOf, family:'statement',limit:500 },client);
        assert.deepEqual(statements.items,hughesDossier.records.filter(r => r.family === 'statement'));
      }

      // 4. Verify shared Quick / Shadow / Deep read-only forecasting runtime bridge
      const hughesMemRes = await client.query<{ id: string }>(
        `SELECT m.id::text
           FROM memberships m
           JOIN legislators l ON l.id = m.legislator_id
           JOIN jurisdictions j ON j.id = l.jurisdiction_id AND j.slug = 'us-tx'
           JOIN legislative_sessions s ON s.id = m.session_id AND s.slug = '90r'
          WHERE l.external_key = 'tx-lrl:5544'
          LIMIT 1`,
      );
      const hughesMembershipId = hughesMemRes.rows[0]?.id;
      assert.ok(hughesMembershipId, 'Hughes 90R membership must exist');

      const txCoverage = await loadForecastRuntimeUnifiedEvidenceCoverage(client, {
        jurisdiction: 'us-tx',
        membershipIds: [hughesMembershipId],
        asOf,
        maxItems: 50,
      });
      assert.equal(txCoverage.version, FORECAST_RUNTIME_UNIFIED_EVIDENCE_VERSION);
      assert.equal(txCoverage.jurisdiction, 'us-tx');
      assert.equal(txCoverage.stage3ForecastingStatus, 'held');
      assert.equal(txCoverage.servesProbabilityWeights, false);
      assert.equal(txCoverage.membersCovered, 1);
      assert.ok(txCoverage.totalCanonicalDbRecords >= 10);
      const hughesDigest = txCoverage.digests.get(hughesMembershipId);
      assert.ok(hughesDigest);
      assert.equal(hughesDigest.stage3ForecastingStatus, 'held');
      assert.ok(hughesDigest.items.some((i) => i.origin === 'canonical_db' && /^[a-f0-9]{64}$/.test(i.sourceSha256 ?? '')));

      // Verify Quick, Shadow, and Deep paginated runtime accessors all return identical canonical TX records
      const quickPage = await loadQuickRuntimeUnifiedEvidencePage(
        { jurisdiction: 'us-tx', membershipId: hughesMembershipId, asOf, limit: 10, offset: 0 },
        client,
      );
      const shadowPage = await loadQuickShadowUnifiedEvidencePage(
        { jurisdiction: 'us-tx', membershipId: hughesMembershipId, asOf, limit: 10, offset: 0 },
        client,
      );
      const deepPage = await loadDeepRuntimeUnifiedEvidencePage(
        { jurisdiction: 'us-tx', membershipId: hughesMembershipId, asOf, limit: 10, offset: 0 },
        client,
      );
      assert.equal(quickPage.servesProbabilityWeights, false);
      assert.equal(shadowPage.servesProbabilityWeights, false);
      assert.equal(deepPage.servesProbabilityWeights, false);
      assert.equal(quickPage.total, shadowPage.total);
      assert.equal(quickPage.total, deepPage.total);
      assert.equal(quickPage.total, hughesDigest.total, 'Paginated Quick total must reconcile 1:1 with coverage digest total');
      assert.deepEqual(quickPage.countsByFamily, hughesDigest.countsByFamily, 'Paginated countsByFamily must reconcile 1:1 with coverage digest');
      assert.ok(quickPage.total >= 10);
      assert.equal(quickPage.items.length, 10);
      assert.equal(quickPage.hasMore, quickPage.total > 10);

      // Verify zero outside-term member votes & non-null committee outcomes (TX-H1 & TX-H2)
      assert.equal(first.reconciliation.outsideTermMemberVotes, 0);
      const cmteOutcomesRes = await client.query<{ total: number; non_null_passed: number }>(
        `SELECT count(*)::int AS total,
                count(*) FILTER (WHERE ve.passed IS NOT NULL)::int AS non_null_passed
           FROM vote_events ve
           JOIN source_documents sd ON sd.id = ve.source_document_id
           JOIN jurisdictions j ON j.id = sd.jurisdiction_id AND j.slug = 'us-tx'
          WHERE sd.source_kind = 'texas_committee_minutes'`,
      );
      assert.ok(
        cmteOutcomesRes.rows[0].non_null_passed >= cmteOutcomesRes.rows[0].total - 20,
        `Expected prevailed/carried committee votes to map passed boolean, got ${JSON.stringify(cmteOutcomesRes.rows[0])}`,
      );

      // Fourth-audit TX-H2: canonical floor_vote count reconciles 1:1 at BOTH post-import cutoff AND historical backtest cutoffs (2025-04-01 & 2026-12-26)
      for (const testCutoff of [asOf, '2026-12-26T00:00:00.000Z', '2025-04-01T00:00:00.000Z']) {
        const canonicalFloorRes = await client.query<{ c: number }>(
          `SELECT count(*)::int AS c
             FROM member_votes mv
             JOIN memberships m ON m.id = mv.membership_id
             JOIN legislators l ON l.id = m.legislator_id
             JOIN vote_events ve ON ve.id = mv.vote_event_id
             JOIN source_documents sd ON sd.id = ve.source_document_id
             JOIN jurisdictions j ON j.id = sd.jurisdiction_id AND j.slug = 'us-tx'
            WHERE l.external_key = 'tx-lrl:5544'
              AND sd.source_kind NOT ILIKE '%committee%'
              AND ve.occurred_on < ($1::timestamptz AT TIME ZONE 'UTC')::date`,
          [testCutoff],
        );
        const canonicalFloorCount = canonicalFloorRes.rows[0].c;
        const pageAtCutoff = await loadQuickRuntimeUnifiedEvidencePage(
          { jurisdiction: 'us-tx', membershipId: hughesMembershipId, asOf: testCutoff, family: 'floor_vote', limit: 500, offset: 0 },
          client,
        );
        const covAtCutoff = await loadForecastRuntimeUnifiedEvidenceCoverage(client, {
          jurisdiction: 'us-tx',
          membershipIds: [hughesMembershipId],
          asOf: testCutoff,
          maxItems: 50,
        });
        const digestAtCutoff = covAtCutoff.digests.get(hughesMembershipId)!;
        assert.equal(digestAtCutoff.countsByFamily.floor_vote, pageAtCutoff.countsByFamily.floor_vote);
        if (canonicalFloorCount > 0) {
          assert.equal(pageAtCutoff.total, canonicalFloorCount, `Mismatch at ${testCutoff}: page ${pageAtCutoff.total} vs DB ${canonicalFloorCount}`);
          assert.ok(pageAtCutoff.items.every((i) => i.origin === 'canonical_db' && i.family === 'floor_vote'));
        }
      }

      if (runUnboundedTxAudit) {
        // Unbounded release-gate checks matching every fourth-audit benchmark
        assert.equal(first.reconciliation.persistedVoteEvents, 32_369);
        assert.equal(first.reconciliation.persistedMemberVotes, 1_512_925);

        const c050Res = await client.query<{ sess: string; ident: string | null; title: string | null }>(
          `SELECT s.slug AS sess, b.identifier AS ident, b.title
             FROM vote_events ve
             JOIN legislative_sessions s ON s.id = ve.session_id
             LEFT JOIN bills b ON b.id = ve.bill_id
            WHERE ve.external_key = 'cmte:872:C0502021090110301:1'`,
        );
        assert.equal(c050Res.rows.length, 1);
        assert.equal(c050Res.rows[0].sess, '872');
        assert.equal(c050Res.rows[0].ident, 'SB 3');
        assert.match(c050Res.rows[0].title ?? '', /social studies|civics|public school/i);

        const hughesApr2025 = await loadQuickRuntimeUnifiedEvidencePage(
          { jurisdiction: 'us-tx', membershipId: hughesMembershipId, asOf: '2025-04-01T00:00:00.000Z', family: 'floor_vote', limit: 10, offset: 0 },
          client,
        );
        const hughesDec2026 = await loadQuickRuntimeUnifiedEvidencePage(
          { jurisdiction: 'us-tx', membershipId: hughesMembershipId, asOf: '2026-12-26T00:00:00.000Z', family: 'floor_vote', limit: 10, offset: 0 },
          client,
        );
        assert.equal(hughesApr2025.total, 2691);
        assert.equal(hughesDec2026.total, 4495);

        for (const [day, quick] of [['2025-04-01', hughesApr2025], ['2026-12-26', hughesDec2026]] as const) {
          const member = await loadTexasUnifiedMemberEvidence(client, { identifier: 'tx-lrl:5544', asOf: day });
          assert.ok(member);
          const profile = filterUnifiedTexasEvidence(member.records, { family: 'floor_vote', pageSize: 10 });
          assert.equal(profile.total, quick.total);
          assert.deepEqual(profile.rows.map(r => r.key), quick.items.map(r => r.key));
          const ledger = readVerifiedTexasMemberFloorVotes('tx-lrl:5544', { asOf: day });
          assert.equal(ledger?.total, quick.total);
          const allFloor = member.records.filter(r => r.family === 'floor_vote');
          assert.equal(new Set(allFloor.map(r => r.key)).size, quick.total);
          const expected = new Map(collectMemberFloorVotes(5544, Date.parse(day)).map(r => [r.eventKey, r.choice]));
          assert.equal(expected.size, quick.total);
          for (const r of allFloor) {
            assert.equal(r.lrlId, 5544);
            assert.ok(r.eventKey);
            assert.equal(expected.get(r.eventKey), r.choice, r.eventKey);
            expected.delete(r.eventKey);
          }
          assert.equal(expected.size, 0);
        }
        const hughesSb643 = await loadQuickRuntimeUnifiedEvidencePage(
          { jurisdiction: 'us-tx', membershipId: hughesMembershipId, asOf: '2027-01-01T00:00:00.000Z', family: 'floor_vote', billIdentifier: 'SB 643', limit: 20, offset: 0 },
          client,
        );
        const sb643_88r = hughesSb643.items.filter((i) => i.sessionSlug === '88r');
        assert.ok(sb643_88r.length >= 1, 'Hughes must have canonical 88R SB 643 floor vote');
        assert.ok(sb643_88r.every((i) => i.gamblingRelated === true), '88R SB 643 (charitable bingo) must return gamblingRelated: true');
      }

      // Strict asOf fail-closed checks through shared runtime bridge
      const historic1900 = await queryForecastRuntimeUnifiedEvidencePage(client, {
        jurisdiction: 'us-tx',
        membershipId: hughesMembershipId,
        asOf: '1900-01-01T00:00:00.000Z',
      });
      assert.equal(historic1900.total, 0);
      const invalidDate = await queryForecastRuntimeUnifiedEvidencePage(client, {
        jurisdiction: 'us-tx',
        membershipId: hughesMembershipId,
        asOf: '2026-02-30',
      });
      assert.equal(invalidDate.total, 0);

      // Cross-state isolation: querying Texas membership via us-mn bridge AND SQL senate_evidence_asof must return 0 rows
      const crossStateCoverage = await loadForecastRuntimeUnifiedEvidenceCoverage(client, {
        jurisdiction: 'us-mn',
        membershipIds: [hughesMembershipId],
        asOf,
      });
      assert.equal(crossStateCoverage.membersCovered, 0);
      const crossStatePage = await loadDeepRuntimeUnifiedEvidencePage(
        { jurisdiction: 'us-mn', membershipId: hughesMembershipId, asOf },
        client,
      );
      assert.equal(crossStatePage.total, 0);

      const senateSqlLeakRes = await client.query<{ view_rows: number; fn_rows: number }>(
        `SELECT
           (SELECT count(*)::int FROM public.senate_evidence_v e
              JOIN memberships m ON m.id = e.membership_id
              JOIN legislators l ON l.id = m.legislator_id
              JOIN jurisdictions j ON j.id = l.jurisdiction_id AND j.slug = 'us-tx') AS view_rows,
           (SELECT count(*)::int FROM public.senate_evidence_asof('2027-01-01'::date, $1::uuid)) AS fn_rows`,
        [hughesMembershipId],
      );
      assert.equal(senateSqlLeakRes.rows[0].view_rows, 0, 'senate_evidence_v must NEVER return us-tx rows');
      assert.equal(senateSqlLeakRes.rows[0].fn_rows, 0, 'senate_evidence_asof must NEVER return us-tx rows');
    } finally {
      await client.query('ROLLBACK');
    }
  }),
);
