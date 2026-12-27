import test from 'node:test';
import assert from 'node:assert/strict';
import { Pool } from 'pg';
import {
  admitTexasStage1Corpus,
  TEXAS_ALL_SESSION_SPECS,
  TEXAS_CORPUS_ADMISSION_VERSION,
} from '../src/sources/texas/corpus-admission';
import { loadTexasUnifiedMemberEvidence } from '../src/sources/texas/unified-evidence';
import {
  FORECAST_RUNTIME_UNIFIED_EVIDENCE_VERSION,
  loadForecastRuntimeUnifiedEvidenceCoverage,
  queryForecastRuntimeUnifiedEvidencePage,
} from '../src/forecasting/unified-evidence-runtime';
import { loadQuickRuntimeUnifiedEvidencePage } from '../src/forecasting/runtime';
import { loadQuickShadowUnifiedEvidencePage } from '../src/forecasting/quick-evidence-shadow';
import { loadDeepRuntimeUnifiedEvidencePage } from '../src/forecasting/deep-runtime';

const dbUrl = process.env.VOTEPREDICT_INTEGRATION_DATABASE_URL || process.env.DATABASE_URL;
const isLocalPg = Boolean(dbUrl && ['localhost', '127.0.0.1'].includes(new URL(dbUrl).hostname));

test(
  'Full Texas Stage 1 canonical corpus admission (all 5 families), idempotency, dedup, and Quick/Shadow/Deep read-only runtime bridge',
  { skip: !isLocalPg, timeout: 120_000 },
  async () => {
    const pool = new Pool({ connectionString: dbUrl, max: 1 });
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      // 1. Admit all 5 Texas Stage 1 families (bounded vote/witness slice for fast test execution;
      //    all 50,850 bills, 2,243 full prefile texts, 265 profiles, 31 holds, 292 finance rows,
      //    and all member lobbying/scorecard/committee/website/media records are admitted in full).
      const first = await admitTexasStage1Corpus(client, {
        maxFloorVotes: 250,
        maxCommitteeVotes: 250,
        maxWitnessLists: 500,
      });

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

      // All non-finance evidence families admitted
      assert.ok(first.evidence.tecLobbyingInserted > 100);
      assert.ok(first.evidence.scorecardsInserted > 1_000);
      assert.ok(first.evidence.committeeAssignmentsInserted > 400);
      assert.ok(first.evidence.officialWebsitesInserted > 100);
      assert.ok(first.evidence.memberMediaInserted >= 250, `expected >=250 official press/media items, got ${first.evidence.memberMediaInserted}`);
      assert.ok(first.evidence.witnessListsInserted > 100);

      // 2. Verify idempotency: re-running must not duplicate bills, vote events, or evidence items
      const second = await admitTexasStage1Corpus(client, {
        maxFloorVotes: 250,
        maxCommitteeVotes: 250,
        maxWitnessLists: 500,
      });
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

      // Use the database clock after admission; the strict cutoff must include newly inserted rows.
      // A fixed calendar cutoff makes this integration test expire after that date.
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
      assert.equal(
        hughesDossier.records.filter((r) => r.key.startsWith('tx:tec-finance:')).length,
        0,
        'offline tx:tec-finance must not duplicate canonical finance',
      );
      assert.equal(
        hughesDossier.records.filter((r) => r.key.startsWith('tx:tec-lobby:')).length,
        0,
        'offline tx:tec-lobby must not duplicate canonical lobbying',
      );
      assert.equal(
        hughesDossier.records.filter((r) => r.key.startsWith('tx:scorecard:')).length,
        0,
        'offline tx:scorecard must not duplicate canonical scorecards',
      );
      assert.equal(
        hughesDossier.records.filter((r) => r.key.startsWith('tx:committee-role-89r:')).length,
        0,
        'offline tx:committee-role-89r must not duplicate canonical committee assignments',
      );
      assert.equal(
        hughesDossier.records.filter((r) => r.key.startsWith('tx:official-site:')).length,
        0,
        'offline tx:official-site must not duplicate canonical official website',
      );
      assert.equal(
        hughesDossier.records.filter((r) => r.key.startsWith('tx:senate-press:')).length,
        0,
        'offline tx:senate-press must not duplicate canonical press releases',
      );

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
        cmteOutcomesRes.rows[0].non_null_passed >= cmteOutcomesRes.rows[0].total - 2,
        `Expected prevailed/carried committee votes to map passed boolean, got ${JSON.stringify(cmteOutcomesRes.rows[0])}`,
      );

      // Verify canonical floor_vote count reconciles 1:1 between PostgreSQL, digest, and paginated Quick/Shadow/Deep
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
            AND ve.occurred_on < ($1::timestamptz AT TIME ZONE 'UTC')::date
            AND sd.fetched_at < $1::timestamptz
            AND mv.created_at < $1::timestamptz`,
        [asOf],
      );
      const canonicalFloorCount = canonicalFloorRes.rows[0].c;
      const quickFloorPage = await loadQuickRuntimeUnifiedEvidencePage(
        { jurisdiction: 'us-tx', membershipId: hughesMembershipId, asOf, family: 'floor_vote', limit: 500, offset: 0 },
        client,
      );
      if (canonicalFloorCount > 0) {
        assert.equal(hughesDigest.countsByFamily.floor_vote, canonicalFloorCount);
        assert.equal(quickFloorPage.total, canonicalFloorCount);
        assert.ok(quickFloorPage.items.every((i) => i.origin === 'canonical_db' && i.family === 'floor_vote'));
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
      client.release();
      await pool.end();
    }
  },
);
