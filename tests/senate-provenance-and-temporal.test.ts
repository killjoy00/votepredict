import test from 'node:test';
import assert from 'node:assert/strict';
import { Pool } from 'pg';
import {
  CANONICAL_MN_SENATE_EVIDENCE_V_WITH_SHA_SQL,
  loadMinnesotaUnifiedMemberEvidence,
} from '../src/evidence/minnesota-unified-evidence';
import { readVerifiedTexasMemberEvidence } from '../src/sources/texas/unified-evidence';
import mnScorecardsData from '../data/evidence/mn-scorecards-and-questionnaires-20261225.json';
import txScorecardsData from '../data/texas/scorecards-88r-89r-20261225.json';

test('Minnesota scorecard PDF sources carry verified pdfinfo ModDate/CreationDate UTC timestamps', () => {
  for (const src of mnScorecardsData.pdfSources) {
    assert.equal(src.publishedDateBasis, 'pdf_mod_date_utc', `${src.sourceId} must use verified PDF ModDate UTC`);
    assert.match(src.publishedOn, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/, `${src.sourceId} publishedOn must be ISO UTC`);
    assert.equal(src.publishedOn, src.pdfModDateUtc, `${src.sourceId} publishedOn must match pdfModDateUtc`);
  }
});

test('Texas scorecards expose verified publisher release dates for static editions and conservative capture dates for live APIs', () => {
  const staticSources = txScorecardsData.sources.filter((s) => s.publishedDateBasis !== 'api_snapshot_fetched_at');
  const apiSources = txScorecardsData.sources.filter((s) => s.publishedDateBasis === 'api_snapshot_fetched_at');
  assert.equal(staticSources.length, 10, 'Expected 10 static Rice/TAL/Environment Texas scorecard sources with verified publisher release dates');
  assert.equal(apiSources.length, 6, 'Expected 6 live API TFR/YCT scorecard sources bound conservatively to fetchedAtUtc');

  // Bryan Hughes (TX-S-01) has 88R & 89R Rice/Mark Jones scorecards published 2023-06-21 & 2025-06-18
  const pre2025 = readVerifiedTexasMemberEvidence('TX-S-01', { asOf: '2025-05-01T00:00:00Z' });
  assert.ok(pre2025);
  assert.ok(
    pre2025.scorecards.some((s) => s.session === '88R' && /Rice/i.test(s.organization)),
    '88R Rice scorecard (published 2023-06-21) must be available on 2025-05-01',
  );
  assert.equal(
    pre2025.scorecards.filter((s) => s.session === '89R').length,
    0,
    '89R scorecards published after May 2025 must NOT leak into 2025-05-01',
  );
});

test('Texas 89R committee assignments use official TLO appointmentDate availability', () => {
  // Senate 89R committees were appointed 2025-01-17 (available by 2025-02-01, absent on 2025-01-15)
  const beforeAppt = readVerifiedTexasMemberEvidence('TX-S-01', { asOf: '2025-01-15T00:00:00Z' });
  const afterAppt = readVerifiedTexasMemberEvidence('TX-S-01', { asOf: '2025-03-01T00:00:00Z' });
  assert.ok(beforeAppt && afterAppt);
  assert.equal(beforeAppt.committees89R.length, 0, '89R Senate committees must not leak before 2025-01-17 appointmentDate');
  assert.ok(afterAppt.committees89R.length > 0, '89R Senate committees must be available after 2025-01-17 appointmentDate');
});

test('Texas TEC campaign finance reconstructs exact point-in-time historical snapshots without future donor leakage', () => {
  const full = readVerifiedTexasMemberEvidence('TX-S-01');
  const hist = readVerifiedTexasMemberEvidence('TX-S-01', { asOf: '2025-05-01T00:00:00Z' });
  const ancient = readVerifiedTexasMemberEvidence('TX-S-01', { asOf: '1900-01-01T00:00:00Z' });
  assert.ok(full?.tecFinance);
  assert.equal(ancient?.tecFinance, null, '1900-01-01 must return zero TEC finance');

  assert.ok(Array.isArray(full.tecFinance.reports) && full.tecFinance.reports.length > 0, 'TEC finance must include per-report timelines');
  assert.ok(hist?.tecFinance, '2025-05-01 must expose point-in-time TEC finance snapshot from pre-May-2025 filings');
  assert.equal(hist.tecFinance.isPointInTimeSnapshot, true);
  assert.equal(hist.tecFinance.itemizedDonorsHeldForHistoricalCutoff, true);
  assert.equal(hist.tecFinance.topDonors.length, 0, 'Future itemized topDonors must be redacted on historical point-in-time cutoffs');
  assert.equal(hist.tecFinance.gamblingIndustryDonors.length, 0, 'Future gambling donors must be redacted on historical point-in-time cutoffs');
  assert.ok(
    hist.tecFinance.totals2021To2026.reports < full.tecFinance.totals2021To2026.reports,
    'Historical point-in-time report count must be strictly less than full 2021-2026 report count',
  );
  assert.ok(
    (hist.tecFinance.totals2021To2026.latestReceivedDt ?? '') <= '20250501',
    `Point-in-time latestReceivedDt (${hist.tecFinance.totals2021To2026.latestReceivedDt}) must not exceed 20250501`,
  );
});

const migration0040DbUrl = process.env.VOTEPREDICT_INTEGRATION_DATABASE_URL || process.env.DATABASE_URL;

test('Migration 0040 projects native source_sha256 onto public.senate_evidence_v for standalone Senate tables', {
  skip: !migration0040DbUrl,
}, async () => {
  const pool = new Pool({ connectionString: migration0040DbUrl });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const colRes = await client.query<{ column_name: string }>(`
      SELECT column_name
        FROM information_schema.columns
       WHERE table_schema = 'public'
         AND table_name = 'senate_evidence_v'
         AND column_name = 'source_sha256'
    `);
    assert.equal(colRes.rowCount, 1, 'Migration 0040 must expose source_sha256 column on public.senate_evidence_v');

    // Insert a standalone Senate scorecard + role + questionnaire row (not in source_documents) and verify native source_sha256 flows through loadMinnesotaUnifiedMemberEvidence!
    const jur = (await client.query<{ id: string }>(
      `INSERT INTO jurisdictions (slug, name, country_code) VALUES ('us-mn', 'Minnesota', 'US')
       ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
    )).rows[0].id;
    const ses = (await client.query<{ id: string }>(
      `INSERT INTO legislative_sessions (jurisdiction_id, slug, name, starts_on, ends_on)
       VALUES ($1, '2025-2026', '94th Legislature', '2025-01-14', '2027-01-04')
       ON CONFLICT (jurisdiction_id, slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      [jur],
    )).rows[0].id;
    const ch = (await client.query<{ id: string }>(
      `INSERT INTO chambers (jurisdiction_id, slug, name, kind)
       VALUES ($1, 'senate', 'Senate', 'upper')
       ON CONFLICT (jurisdiction_id, slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      [jur],
    )).rows[0].id;
    const leg = (await client.query<{ id: string }>(
      `INSERT INTO legislators (jurisdiction_id, external_key, name, normalized_name)
       VALUES ($1, 'lrl:999991', 'Provenance Test Senator', 'provenance test senator') RETURNING id`,
      [jur],
    )).rows[0].id;
    const mem = (await client.query<{ id: string }>(
      `INSERT INTO memberships (legislator_id, session_id, chamber_id, district, party, title, starts_on, ends_on)
       VALUES ($1, $2, $3, '99', 'DFL', 'Senator', '2025-01-14', '2027-01-04') RETURNING id`,
      [leg, ses, ch],
    )).rows[0].id;

    const scSha = 'a'.repeat(64);
    const snap = (await client.query<{ id: string }>(
      `INSERT INTO senate_scorecard_snapshots (url, group_name, year, fetched_at, content_type, sha256, raw_text)
       VALUES ('https://example.org/test-sc-0040', 'Test Group', 2025, '2025-09-01T00:00:00Z', 'text/plain', $1, 'raw')
       RETURNING id`,
      [scSha],
    )).rows[0].id;
    await client.query(
      `INSERT INTO senate_scorecard_entries (snapshot_id, source_ordinal, group_name, year, kind, name_raw, membership_id, value_raw, value_numeric, source_url)
       VALUES ($1, 1, 'Test Group', 2025, 'score', 'Provenance Test Senator', $2, '100%', 100, 'https://example.org/test-sc-0040')`,
      [snap, mem],
    );

    const qSha = 'b'.repeat(64);
    await client.query(
      `INSERT INTO mn_senate_questionnaire_captures (source_id, source_url, source_kind, publisher, questionnaire_title, election_cycle, candidate_name, membership_id, fetched_at, content_type, content_sha256, raw_content)
       VALUES ('test-q-0040', 'https://example.org/test-q-0040', 'publisher_response', 'Test Publisher', '2024 Survey', 2024, 'Provenance Test Senator', $1, '2025-08-01T00:00:00Z', 'text/html', $2, 'Q&A raw')`,
      [mem, qSha],
    );

    const roleSha = 'c'.repeat(64);
    const roleSnap = (await client.query<{ id: string }>(
      `INSERT INTO senate_role_source_snapshots (session_id, source_url, fetched_at, source_session, content_type, content_sha256, raw_content)
       VALUES ($1, 'https://example.org/test-role-0040', '2025-02-01T00:00:00Z', '2025-2026', 'text/html', $2, 'role raw')
       RETURNING id`,
      [ses, roleSha],
    )).rows[0].id;
    await client.query(
      `INSERT INTO senate_role_observations (membership_id, session_id, source_snapshot_id, source_ordinal, senator_name, role, committee, fetched_at, source_session, source_url, raw_content)
       VALUES ($1, $2, $3, 1, 'Provenance Test Senator', 'chair', 'Judiciary', '2025-02-01T00:00:00Z', '2025-2026', 'https://example.org/test-role-0040', 'Chair Judiciary')`,
      [mem, ses, roleSnap],
    );

    assert.ok(CANONICAL_MN_SENATE_EVIDENCE_V_WITH_SHA_SQL.includes('se.source_sha256'));
    const unified = await loadMinnesotaUnifiedMemberEvidence(client, {
      legislatorId: leg,
      lrlId: null,
      asOf: '2026-01-01T00:00:00Z',
    });
    const bySha = new Map(unified.recentRecords.map((r) => [r.sourceUrl, r.sourceSha256]));
    assert.equal(bySha.get('https://example.org/test-sc-0040'), scSha, 'Scorecard row must carry native snapshot sha256');
    assert.equal(bySha.get('https://example.org/test-q-0040'), qSha, 'Questionnaire row must carry native content_sha256');
    assert.equal(bySha.get('https://example.org/test-role-0040'), roleSha, 'Role observation row must carry native content_sha256');
    assert.equal(
      unified.recentRecords.filter((r) => r.origin === 'canonical_db' && !r.sourceSha256).length,
      0,
      'Zero canonical Senate rows may have null sourceSha256 after migration 0040',
    );
  } finally {
    await client.query('ROLLBACK');
    client.release();
    await pool.end();
  }
});
