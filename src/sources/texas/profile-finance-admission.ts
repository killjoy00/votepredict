import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { PoolClient } from 'pg';
import publicEvidence from '../../../research/texas-public-source-evidence-20261216.json';
import { getTexasRegularSession, TEXAS_CHAMBER_SEATS, TEXAS_JURISDICTION_SLUG, type TexasRegularSessionCode } from './sessions';

export interface TexasLegislatorProfileInput {
  lrlId: number;
  name: string;
  party: string;
  chamber: 'house' | 'senate';
  district: number;
  session: TexasRegularSessionCode;
  status: string;
  qualificationHold?: string | null;
  startsOn?: string;
  endsOn?: string;
  officialUrl: string;
  sourceSha256: string;
  sourceFetchedAt: string;
}

export interface TexasHistoricalTermInput {
  lrlId: number;
  session: TexasRegularSessionCode;
  chamber: 'house' | 'senate';
  district: number;
  party: string;
  startsOn?: string;
  endsOn?: string;
  officialUrl: string;
}

export interface TexasTecFinanceSummaryInput {
  lrlId: number;
  session: TexasRegularSessionCode;
  filerId: string;
  relationship: 'direct_candidate_or_officeholder' | 'associated_specific_purpose_committee_separate';
  reportCount: number;
  contributionRows: number;
  expenditureRows: number;
  loanRows: number;
  totalContributionsCents?: number | null;
  totalExpendituresCents?: number | null;
  totalLoansCents?: number | null;
  periodLabel: string;
  sourceUrl: string;
  sourceSha256: string;
  fetchedAt: string;
}

export interface TexasPriorOfficeInput {
  lrlId: number;
  recordKey: string;
  office: string;
  dateQualification: string;
  sourceUrl: string;
  sourceSha256: string;
  fetchedAt: string;
}

export interface TexasSeatHoldInput {
  seatId: string;
  session: TexasRegularSessionCode;
  chamber: 'house' | 'senate';
  district: number;
  holdKind: 'vacant_seat' | 'unresolved_freshman_lrl_pending';
  reason: string;
  sourceUrl: string;
  sourceSha256: string;
  fetchedAt: string;
}

export interface TexasProfileFinanceBundle {
  snapshotId: string;
  profiles: readonly TexasLegislatorProfileInput[];
  historicalTerms?: readonly TexasHistoricalTermInput[];
  tecFinance?: readonly TexasTecFinanceSummaryInput[];
  priorOffices?: readonly TexasPriorOfficeInput[];
  seatHolds?: readonly TexasSeatHoldInput[];
}

export interface TexasAdmissionSummary {
  jurisdiction: typeof TEXAS_JURISDICTION_SLUG;
  legislatorsUpserted: number;
  membershipsUpserted: number;
  financeEvidencePrepared: number;
  financeEvidenceInserted: number;
  financeSessionMismatches: number;
  priorOfficeEvidenceInserted: number;
  heldSeatsRecorded: number;
  heldSeatsPersisted: number;
}

const SHA256_RE = /^[a-f0-9]{64}$/;
const FILER_ID_RE = /^[0-9]{8}$/;

export function normalizeTexasName(name: string): string {
  return name.trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

export function texasLrlExternalKey(lrlId: number): string {
  if (!Number.isInteger(lrlId) || lrlId <= 0) {
    throw new Error(`Invalid Texas LRL ID: ${lrlId}`);
  }
  return `tx-lrl:${lrlId}`;
}

export function validateTexasDistrict(chamber: 'house' | 'senate', district: number): void {
  const max = TEXAS_CHAMBER_SEATS[chamber];
  if (!Number.isInteger(district) || district < 1 || district > max) {
    throw new Error(`Texas ${chamber} district out of range (1..${max}): ${district}`);
  }
}

export function validateTexasProfileInput(profile: TexasLegislatorProfileInput): void {
  texasLrlExternalKey(profile.lrlId);
  validateTexasDistrict(profile.chamber, profile.district);
  getTexasRegularSession(profile.session);
  if (!profile.name.trim()) throw new Error(`Missing legislator name for tx-lrl:${profile.lrlId}`);
  if (!SHA256_RE.test(profile.sourceSha256)) {
    throw new Error(`Invalid source SHA-256 for tx-lrl:${profile.lrlId}`);
  }
  if (!/^https?:\/\//.test(profile.officialUrl)) {
    throw new Error(`Invalid official URL for tx-lrl:${profile.lrlId}`);
  }
}

export function validateTexasTecFinanceInput(item: TexasTecFinanceSummaryInput): void {
  texasLrlExternalKey(item.lrlId);
  getTexasRegularSession(item.session);
  if (!FILER_ID_RE.test(item.filerId)) {
    throw new Error(`Invalid TEC filer ID for tx-lrl:${item.lrlId}: ${item.filerId}`);
  }
  if (!SHA256_RE.test(item.sourceSha256)) {
    throw new Error(`Invalid TEC source SHA-256 for filer ${item.filerId}`);
  }
  if (item.reportCount < 0 || item.contributionRows < 0 || item.expenditureRows < 0 || item.loanRows < 0) {
    throw new Error(`Negative TEC finance count for filer ${item.filerId}`);
  }
}

async function ensureTexasScope(client: PoolClient): Promise<{
  jurisdictionId: string;
  chambers: Record<'house' | 'senate', string>;
}> {
  await client.query(
    "INSERT INTO jurisdictions(slug, name, country_code) VALUES('us-tx', 'Texas', 'US') ON CONFLICT (slug) DO NOTHING",
  );
  const jRes = await client.query<{ id: string }>(
    "SELECT id::text FROM jurisdictions WHERE slug = 'us-tx' LIMIT 1",
  );
  if (jRes.rows.length !== 1) throw new Error('Unable to resolve us-tx jurisdiction');
  const jurisdictionId = jRes.rows[0].id;

  const chambers = {} as Record<'house' | 'senate', string>;
  for (const [slug, name, kind] of [
    ['house', 'Texas House of Representatives', 'lower'],
    ['senate', 'Texas Senate', 'upper'],
  ] as const) {
    await client.query(
      'INSERT INTO chambers(jurisdiction_id, slug, name, kind) VALUES($1, $2, $3, $4) ON CONFLICT (jurisdiction_id, slug) DO NOTHING',
      [jurisdictionId, slug, name, kind],
    );
    const cRes = await client.query<{ id: string }>(
      'SELECT id::text FROM chambers WHERE jurisdiction_id = $1 AND slug = $2 LIMIT 1',
      [jurisdictionId, slug],
    );
    if (cRes.rows.length !== 1) throw new Error(`Unable to resolve us-tx chamber ${slug}`);
    chambers[slug] = cRes.rows[0].id;
  }

  return { jurisdictionId, chambers };
}

async function ensureTexasSession(
  client: PoolClient,
  jurisdictionId: string,
  code: TexasRegularSessionCode,
): Promise<string> {
  const meta = getTexasRegularSession(code);
  const sessionName = `${meta.legislature}th Texas Legislature, Regular Session`;
  await client.query(
    `INSERT INTO legislative_sessions(jurisdiction_id, slug, name, starts_on, ends_on, is_current)
     VALUES($1, $2, $3, $4, $5, false)
     ON CONFLICT (jurisdiction_id, slug) DO NOTHING`,
    [jurisdictionId, meta.slug, sessionName, meta.convenesOn, meta.adjournsOn],
  );
  const res = await client.query<{ id: string }>(
    'SELECT id::text FROM legislative_sessions WHERE jurisdiction_id = $1 AND slug = $2 LIMIT 1',
    [jurisdictionId, meta.slug],
  );
  if (res.rows.length !== 1) throw new Error(`Unable to resolve us-tx session ${code}`);
  return res.rows[0].id;
}

async function ensureSourceDocument(
  client: PoolClient,
  input: {
    jurisdictionId: string;
    sessionId: string | null;
    chamberId: string | null;
    sourceKind: string;
    sourceUrl: string;
    fetchedAt: string;
    contentSha256: string;
    metadata: Record<string, unknown>;
  },
): Promise<string> {
  await client.query(
    `INSERT INTO source_documents(jurisdiction_id, session_id, chamber_id, source_kind, source_url, fetched_at, content_sha256, metadata)
     VALUES($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
     ON CONFLICT (source_url, content_sha256) DO NOTHING`,
    [
      input.jurisdictionId,
      input.sessionId,
      input.chamberId,
      input.sourceKind,
      input.sourceUrl,
      input.fetchedAt,
      input.contentSha256,
      JSON.stringify(input.metadata),
    ],
  );
  const res = await client.query<{ id: string; jurisdiction_id: string }>(
    'SELECT id::text, jurisdiction_id::text FROM source_documents WHERE source_url = $1 AND content_sha256 = $2 LIMIT 1',
    [input.sourceUrl, input.contentSha256],
  );
  if (res.rows.length !== 1 || res.rows[0].jurisdiction_id !== input.jurisdictionId) {
    throw new Error(`Texas source document conflict or cross-state mismatch: ${input.sourceUrl}`);
  }
  return res.rows[0].id;
}

/**
 * Canonical, idempotent, transaction-scoped Stage 2 admission for Texas
 * legislator profiles, historical service terms, TEC campaign-finance context,
 * and verified prior-office records. Strictly isolated to `us-tx`.
 */
export async function admitTexasProfilesAndFinance(
  client: PoolClient,
  bundle: TexasProfileFinanceBundle,
): Promise<TexasAdmissionSummary> {
  for (const profile of bundle.profiles) validateTexasProfileInput(profile);
  for (const finance of bundle.tecFinance ?? []) validateTexasTecFinanceInput(finance);

  await client.query("SELECT pg_advisory_xact_lock(hashtext('texas-profile-finance-admission-v1'))");
  const { jurisdictionId, chambers } = await ensureTexasScope(client);
  const sessionIds = new Map<TexasRegularSessionCode, string>();
  const getSessionId = async (code: TexasRegularSessionCode) => {
    const existing = sessionIds.get(code);
    if (existing) return existing;
    const id = await ensureTexasSession(client, jurisdictionId, code);
    sessionIds.set(code, id);
    return id;
  };

  const legislatorIdByLrl = new Map<number, string>();
  const membershipIdByKey = new Map<string, string>();
  let legislatorsUpserted = 0;
  let membershipsUpserted = 0;
  let heldSeatsRecorded = 0;

  for (const profile of bundle.profiles) {
    const extKey = texasLrlExternalKey(profile.lrlId);
    const normName = normalizeTexasName(profile.name);
    const legRes = await client.query<{ id: string }>(
      `INSERT INTO legislators(jurisdiction_id, external_key, name, normalized_name)
       VALUES($1, $2, $3, $4)
       ON CONFLICT (jurisdiction_id, external_key)
       DO UPDATE SET name = EXCLUDED.name, normalized_name = EXCLUDED.normalized_name
       RETURNING id::text`,
      [jurisdictionId, extKey, profile.name.trim(), normName],
    );
    const legislatorId = legRes.rows[0].id;
    legislatorIdByLrl.set(profile.lrlId, legislatorId);
    legislatorsUpserted += 1;

    if (profile.qualificationHold) heldSeatsRecorded += 1;

    const sessionId = await getSessionId(profile.session);
    const chamberId = chambers[profile.chamber];
    const title = profile.chamber === 'house' ? 'Representative' : 'Senator';
    const meta = getTexasRegularSession(profile.session);

    const memRes = await client.query<{ id: string }>(
      `INSERT INTO memberships(session_id, chamber_id, legislator_id, district, party, title, starts_on, ends_on, source_url)
       VALUES($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (session_id, chamber_id, legislator_id)
       DO UPDATE SET district = EXCLUDED.district, party = EXCLUDED.party, title = EXCLUDED.title,
                     starts_on = EXCLUDED.starts_on, ends_on = EXCLUDED.ends_on, source_url = EXCLUDED.source_url
       RETURNING id::text`,
      [
        sessionId,
        chamberId,
        legislatorId,
        String(profile.district),
        profile.party,
        title,
        profile.startsOn ?? meta.convenesOn,
        profile.endsOn ?? meta.adjournsOn,
        profile.officialUrl,
      ],
    );
    membershipIdByKey.set(`${profile.lrlId}:${profile.session}`, memRes.rows[0].id);
    membershipsUpserted += 1;
  }

  for (const term of bundle.historicalTerms ?? []) {
    validateTexasDistrict(term.chamber, term.district);
    const legislatorId = legislatorIdByLrl.get(term.lrlId);
    if (!legislatorId) continue;
    const sessionId = await getSessionId(term.session);
    const chamberId = chambers[term.chamber];
    const meta = getTexasRegularSession(term.session);
    const title = term.chamber === 'house' ? 'Representative' : 'Senator';
    const memRes = await client.query<{ id: string }>(
      `INSERT INTO memberships(session_id, chamber_id, legislator_id, district, party, title, starts_on, ends_on, source_url)
       VALUES($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (session_id, chamber_id, legislator_id)
       DO UPDATE SET district = EXCLUDED.district, starts_on = EXCLUDED.starts_on, ends_on = EXCLUDED.ends_on, source_url = EXCLUDED.source_url
       RETURNING id::text`,
      [
        sessionId,
        chamberId,
        legislatorId,
        String(term.district),
        term.party,
        title,
        term.startsOn ?? meta.convenesOn,
        term.endsOn ?? meta.adjournsOn,
        term.officialUrl,
      ],
    );
    membershipIdByKey.set(`${term.lrlId}:${term.session}`, memRes.rows[0].id);
    membershipsUpserted += 1;
  }

  const financeEvidencePrepared = (bundle.tecFinance ?? []).length;
  let financeEvidenceInserted = 0;
  for (const fin of bundle.tecFinance ?? []) {
    const membershipId = membershipIdByKey.get(`${fin.lrlId}:${fin.session}`);
    if (!membershipId) {
      throw new Error(
        `Texas DB admission reconciliation failed: TEC finance row for tx-lrl:${fin.lrlId} (filer ${fin.filerId}, session ${fin.session}) has no matching admitted membership.`,
      );
    }
    const sessionId = await getSessionId(fin.session);
    // Scope source_document per session (preserving exact archive SHA-256) so historical
    // 87R/88R/89R finance items never inherit a 90R source_document session_id.
    const baseArchiveUrl = fin.sourceUrl.split('#')[0];
    const sessionScopedSourceUrl = `${baseArchiveUrl}#session=${fin.session}`;
    const sourceDocId = await ensureSourceDocument(client, {
      jurisdictionId,
      sessionId,
      chamberId: null,
      sourceKind: 'texas_tec_campaign_finance',
      sourceUrl: sessionScopedSourceUrl,
      fetchedAt: fin.fetchedAt,
      contentSha256: fin.sourceSha256,
      metadata: {
        snapshotId: bundle.snapshotId,
        archiveSourceUrl: baseArchiveUrl,
        session: fin.session,
        periodLabel: fin.periodLabel,
        contextOnly: true,
        mechanicallyActionable: false,
      },
    });
    const ingestionKey = `tx-tec:${fin.filerId}:${fin.session}:${fin.periodLabel}:${fin.sourceSha256.slice(0, 16)}`;
    const claim = `Texas Ethics Commission filer ${fin.filerId} (${fin.relationship.replaceAll('_', ' ')}): ${fin.reportCount} indexed reports (${fin.contributionRows} contribution rows, ${fin.expenditureRows} expenditure rows, ${fin.loanRows} loan rows) for ${fin.periodLabel}.`;
    const existsRes = await client.query<{ id: string }>(
      "SELECT id::text FROM evidence_items WHERE source_document_id = $1 AND membership_id = $2 AND metadata->>'ingestionKey' = $3 LIMIT 1",
      [sourceDocId, membershipId, ingestionKey],
    );
    if (existsRes.rows.length === 0) {
      await client.query(
        `INSERT INTO evidence_items(
           source_document_id, bill_id, membership_id, evidence_kind, stance, claim, excerpt,
           published_at, source_quality, relevance, freshness, extraction_method, extraction_version, confidence, metadata
         ) VALUES($1, NULL, $2, 'context', 'neutral', $3, NULL, $4, 'official', 'medium', 'current',
           'texas_tec_canonical_admission', 'v1', NULL, $5::jsonb)`,
        [
          sourceDocId,
          membershipId,
          claim,
          fin.fetchedAt,
          JSON.stringify({
            ingestionKey,
            subtype: 'texas_tec_campaign_finance_summary',
            filerId: fin.filerId,
            relationship: fin.relationship,
            reportCount: fin.reportCount,
            contributionRows: fin.contributionRows,
            expenditureRows: fin.expenditureRows,
            loanRows: fin.loanRows,
            totalContributionsCents: fin.totalContributionsCents ?? null,
            totalExpendituresCents: fin.totalExpendituresCents ?? null,
            totalLoansCents: fin.totalLoansCents ?? null,
            periodLabel: fin.periodLabel,
            contextOnly: true,
            mechanicallyActionable: false,
          }),
        ],
      );
      financeEvidenceInserted += 1;
    }
  }

  const expectedSeatHoldKeys = new Set<string>();
  for (const hold of bundle.seatHolds ?? []) {
    validateTexasDistrict(hold.chamber, hold.district);
    const sessionId = await getSessionId(hold.session);
    const chamberId = chambers[hold.chamber];
    const sourceDocId = await ensureSourceDocument(client, {
      jurisdictionId,
      sessionId,
      chamberId,
      sourceKind: 'texas_seat_qualification_hold_source',
      sourceUrl: hold.sourceUrl,
      fetchedAt: hold.fetchedAt,
      contentSha256: hold.sourceSha256,
      metadata: {
        snapshotId: bundle.snapshotId,
        holdKind: hold.holdKind,
        servingEligible: false,
      },
    });
    await client.query(
      `INSERT INTO public.texas_seat_holds(
         jurisdiction_id, session_id, chamber_id, seat_id, district, hold_kind, reason,
         source_document_id, snapshot_id, serving_eligible, metadata, updated_at
       ) VALUES($1, $2, $3, $4, $5, $6, $7, $8, $9, false, $10::jsonb, now())
       ON CONFLICT (jurisdiction_id, session_id, seat_id)
       DO UPDATE SET
         chamber_id = EXCLUDED.chamber_id,
         district = EXCLUDED.district,
         hold_kind = EXCLUDED.hold_kind,
         reason = EXCLUDED.reason,
         source_document_id = EXCLUDED.source_document_id,
         snapshot_id = EXCLUDED.snapshot_id,
         serving_eligible = false,
         metadata = EXCLUDED.metadata,
         updated_at = now()`,
      [
        jurisdictionId,
        sessionId,
        chamberId,
        hold.seatId,
        String(hold.district),
        hold.holdKind,
        hold.reason,
        sourceDocId,
        bundle.snapshotId,
        JSON.stringify({
          sourceUrl: hold.sourceUrl,
          sourceSha256: hold.sourceSha256,
          fetchedAt: hold.fetchedAt,
        }),
      ],
    );
    expectedSeatHoldKeys.add(`${hold.session}:${hold.seatId}`);
    heldSeatsRecorded += 1;
  }

  let heldSeatsPersisted = 0;
  if (expectedSeatHoldKeys.size > 0) {
    const holdCheck = await client.query<{ persisted: number }>(
      `SELECT count(DISTINCT (session_id::text || ':' || seat_id))::int AS persisted
         FROM public.texas_seat_holds
        WHERE jurisdiction_id = $1
          AND snapshot_id = $2`,
      [jurisdictionId, bundle.snapshotId],
    );
    heldSeatsPersisted = holdCheck.rows[0]?.persisted ?? 0;
    if (heldSeatsPersisted !== expectedSeatHoldKeys.size) {
      throw new Error(
        `Texas DB admission seat-hold reconciliation failed: expected ${expectedSeatHoldKeys.size} distinct seat holds persisted, found ${heldSeatsPersisted}.`,
      );
    }
  }

  let financeSessionMismatches = 0;
  if (financeEvidencePrepared > 0) {
    const mismatchRes = await client.query<{ mismatches: number }>(
      `SELECT count(*)::int AS mismatches
         FROM evidence_items ei
         JOIN memberships m ON m.id = ei.membership_id
         JOIN source_documents sd ON sd.id = ei.source_document_id
        WHERE sd.jurisdiction_id = $1
          AND sd.source_kind = 'texas_tec_campaign_finance'
          AND sd.session_id IS DISTINCT FROM m.session_id`,
      [jurisdictionId],
    );
    financeSessionMismatches = mismatchRes.rows[0]?.mismatches ?? 0;
    if (financeSessionMismatches > 0) {
      throw new Error(
        `Texas DB admission finance provenance reconciliation failed: ${financeSessionMismatches} finance items have mismatched source_document session_id.`,
      );
    }
  }

  let priorOfficeEvidenceInserted = 0;
  for (const office of bundle.priorOffices ?? []) {
    const membershipId = membershipIdByKey.get(`${office.lrlId}:90R`)
      ?? [...membershipIdByKey.entries()].find(([k]) => k.startsWith(`${office.lrlId}:`))?.[1];
    if (!membershipId) continue;
    const sourceDocId = await ensureSourceDocument(client, {
      jurisdictionId,
      sessionId: null,
      chamberId: null,
      sourceKind: 'texas_prior_office_record',
      sourceUrl: office.sourceUrl,
      fetchedAt: office.fetchedAt,
      contentSha256: office.sourceSha256,
      metadata: { recordKey: office.recordKey, contextOnly: true, mechanicallyActionable: false },
    });
    const existsRes = await client.query<{ id: string }>(
      "SELECT id::text FROM evidence_items WHERE source_document_id = $1 AND membership_id = $2 AND metadata->>'ingestionKey' = $3 LIMIT 1",
      [sourceDocId, membershipId, office.recordKey],
    );
    if (existsRes.rows.length === 0) {
      await client.query(
        `INSERT INTO evidence_items(
           source_document_id, bill_id, membership_id, evidence_kind, stance, claim, excerpt,
           published_at, source_quality, relevance, freshness, extraction_method, extraction_version, confidence, metadata
         ) VALUES($1, NULL, $2, 'context', 'neutral', $3, $4, NULL, 'official', 'low', 'recent',
           'texas_prior_office_admission', 'v1', NULL, $5::jsonb)`,
        [
          sourceDocId,
          membershipId,
          `Prior public office: ${office.office}`,
          office.dateQualification,
          JSON.stringify({
            ingestionKey: office.recordKey,
            subtype: 'texas_prior_office',
            office: office.office,
            contextOnly: true,
            mechanicallyActionable: false,
          }),
        ],
      );
      priorOfficeEvidenceInserted += 1;
    }
  }

  return {
    jurisdiction: TEXAS_JURISDICTION_SLUG,
    legislatorsUpserted,
    membershipsUpserted,
    financeEvidencePrepared,
    financeEvidenceInserted,
    financeSessionMismatches,
    priorOfficeEvidenceInserted,
    heldSeatsRecorded,
    heldSeatsPersisted,
  };
}

/**
 * Builds an immediately admissible public-source Texas profile + prior-office
 * bundle from the verified checked-in companion `texas-public-source-evidence-20261216.json`.
 */
export function buildPublicTexasProfileBundle(): TexasProfileFinanceBundle {
  const snapshotSha = createHash('sha256')
    .update(JSON.stringify(publicEvidence.identityReferences))
    .digest('hex');
  const fetchedAt = `${publicEvidence.sourceSnapshotDate}T00:00:00.000Z`;

  const profiles: TexasLegislatorProfileInput[] = [];
  const historicalTerms: TexasHistoricalTermInput[] = [];
  const seatHoldByLrl = new Map<number, string>();
  for (const exc of publicEvidence.seatExceptions) {
    if (typeof exc.historicalOrHeldLrlId === 'number') {
      seatHoldByLrl.set(exc.historicalOrHeldLrlId, exc.status);
    }
  }

  for (const ref of publicEvidence.identityReferences) {
    const seatRef = ref.seatReference90R as { seatKey?: string | null; status?: string } | null;
    const seatKey = seatRef?.seatKey ?? null;
    const seatMatch = seatKey ? /^us-tx:90r:(house|senate):([1-9][0-9]*)$/.exec(seatKey) : null;

    if (seatMatch) {
      profiles.push({
        lrlId: ref.lrlId,
        name: ref.publicName,
        party: 'UNVERIFIED',
        chamber: seatMatch[1] as 'house' | 'senate',
        district: Number(seatMatch[2]),
        session: '90R',
        status: seatRef?.status ?? 'provisional',
        qualificationHold: seatHoldByLrl.get(ref.lrlId) ?? null,
        officialUrl: ref.officialLrlProfile,
        sourceSha256: snapshotSha,
        sourceFetchedAt: fetchedAt,
      });
    }

    for (const page of ref.historicalMemberPages ?? []) {
      const code = page.session.toUpperCase() as TexasRegularSessionCode;
      if (['87R', '88R', '89R'].includes(code) && (page.historicalChamber === 'house' || page.historicalChamber === 'senate')) {
        if (!seatMatch && !profiles.some((p) => p.lrlId === ref.lrlId)) {
          profiles.push({
            lrlId: ref.lrlId,
            name: ref.publicName,
            party: 'UNVERIFIED',
            chamber: page.historicalChamber,
            district: page.historicalDistrict,
            session: code,
            status: 'historical_verified',
            qualificationHold: seatHoldByLrl.get(ref.lrlId) ?? null,
            officialUrl: page.officialMemberPage,
            sourceSha256: snapshotSha,
            sourceFetchedAt: fetchedAt,
          });
        } else {
          historicalTerms.push({
            lrlId: ref.lrlId,
            session: code,
            chamber: page.historicalChamber,
            district: page.historicalDistrict,
            party: 'UNVERIFIED',
            officialUrl: page.officialMemberPage,
          });
        }
      }
    }
  }

  const priorOffices: TexasPriorOfficeInput[] = publicEvidence.priorOfficeEvidence.map((item) => ({
    lrlId: item.identityLrlId,
    recordKey: item.key,
    office: item.office,
    dateQualification: item.dateQualification,
    sourceUrl: item.source,
    sourceSha256: createHash('sha256').update(`${item.key}|${item.source}`).digest('hex'),
    fetchedAt,
  }));

  return {
    snapshotId: `texas-public-companion-${publicEvidence.sourceSnapshotDate}`,
    profiles,
    historicalTerms,
    priorOffices,
  };
}

const TEXAS_BIENNIUM_BOUNDS: Record<
  TexasRegularSessionCode,
  { startYear: number; endYear: number; bienniumEndsOn: string }
> = {
  '87R': { startYear: 2021, endYear: 2023, bienniumEndsOn: '2023-01-09' },
  '88R': { startYear: 2023, endYear: 2025, bienniumEndsOn: '2025-01-13' },
  '89R': { startYear: 2025, endYear: 2027, bienniumEndsOn: '2027-01-11' },
  '90R': { startYear: 2027, endYear: 2029, bienniumEndsOn: '2029-01-08' },
};

export interface TexasLrlSessionServiceWindow {
  chamber?: string | null;
  district?: number | null;
  startsOn?: string | null;
  endsOn?: string | null;
  sworn?: boolean;
  neverSworn?: boolean;
}

/**
 * Resolves individual historical legislative service dates, preferring exact
 * day-level official LRL `sessionServiceWindows` (from `memberDisplay.cfm`)
 * when available and falling back to LRL `yearsRaw` (e.g. `"1991 - 2022"`).
 * Returns `null` when LRL records no sworn service overlapping the session's
 * biennium (for example, Ericka Lomick lrlId 5985: "Elected but never sworn").
 */
export function resolveTexasHistoricalServiceWindow(
  session: TexasRegularSessionCode,
  yearsRaw: string | null | undefined,
  exactWindow?: TexasLrlSessionServiceWindow | null,
): { startsOn: string; endsOn: string } | null {
  const meta = getTexasRegularSession(session);
  const bounds = TEXAS_BIENNIUM_BOUNDS[session];

  if (exactWindow) {
    if (exactWindow.neverSworn || exactWindow.sworn === false) {
      return null;
    }
    if (exactWindow.startsOn && /^\d{4}-\d{2}-\d{2}$/.test(exactWindow.startsOn)) {
      const startYear = Number(exactWindow.startsOn.slice(0, 4));
      // Keep exact oath date within this biennium (including early special-election oaths like 2021-01-06);
      // clamp 4-year Senate term starts from a prior biennium to this session's convening date.
      const startsOn = startYear < bounds.startYear ? meta.convenesOn : exactWindow.startsOn;
      let endsOn = bounds.bienniumEndsOn;
      if (exactWindow.endsOn && /^\d{4}-\d{2}-\d{2}$/.test(exactWindow.endsOn)) {
        endsOn = exactWindow.endsOn < bounds.bienniumEndsOn ? exactWindow.endsOn : bounds.bienniumEndsOn;
      }
      if (endsOn < startsOn) {
        endsOn = bounds.bienniumEndsOn;
      }
      return { startsOn, endsOn };
    }
  }

  const raw = (yearsRaw ?? '').trim();
  const ranges: Array<{ start: number; end: number }> = [];
  for (const m of raw.matchAll(/(\d{4})\s*-\s*(\d{4})/g)) {
    const start = Number(m[1]);
    const end = Number(m[2]);
    if (Number.isInteger(start) && Number.isInteger(end) && start <= end) {
      ranges.push({ start, end });
    }
  }
  if (ranges.length === 0) {
    return null;
  }
  const overlapping = ranges.filter((r) => r.end >= bounds.startYear && r.start <= bounds.endYear);
  if (overlapping.length === 0) {
    return null;
  }
  const minStart = Math.min(...overlapping.map((r) => r.start));
  const maxEnd = Math.max(...overlapping.map((r) => r.end));

  const startsOn = minStart > bounds.startYear ? `${minStart}-01-01` : meta.convenesOn;
  let endsOn: string;
  if (maxEnd < bounds.endYear) {
    endsOn = `${maxEnd}-12-31`;
  } else if (startsOn > meta.adjournsOn) {
    // Special-election winner sworn after regular-session adjournment served through biennium end.
    endsOn = bounds.bienniumEndsOn;
  } else {
    endsOn = meta.adjournsOn;
  }
  if (endsOn < startsOn) {
    endsOn = `${maxEnd}-12-31`;
  }
  return { startsOn, endsOn };
}

/**
 * Builds a validated Stage 2 DB admission bundle from the full verified
 * `data/texas/*` Stage 1 corpus (`90r-elected-roster-20261225.json`,
 * `identity-crosswalk-20261225.json`, and `tec-campaign-finance-2021-2026-20261225.json`),
 * preserving explicit unresolved holds for incoming 90R freshmen awaiting
 * opening-day LRL member IDs and the three vacant seats (`TX-S-14`, `TX-S-16`, `TX-H-093`).
 */
export function buildStage1TexasProfileFinanceBundle(): {
  bundle: TexasProfileFinanceBundle;
  unresolvedFreshmenPendingLrlId: Array<{ seatId: string; name: string; party: string | null; chamber: string; district: number }>;
  vacantSeats: string[];
} {
  const txDir = path.resolve(process.cwd(), 'data', 'texas');
  const roster = JSON.parse(readFileSync(path.join(txDir, '90r-elected-roster-20261225.json'), 'utf8')) as {
    collectedAtUtc?: string;
    generatedAt?: string;
    sources: Array<{ url: string; sha256: string; title?: string }>;
    seats: Array<{
      seatId: string;
      chamber: 'house' | 'senate';
      district: number;
      electedMemberName: string | null;
      party: string | null;
      status: string;
      vacant: boolean;
      vacancyNote?: string | null;
      vacancyProclamation?: { url: string; sha256: string; issuedOn: string };
      lrlMemberId: number | null;
    }>;
  };
  const crosswalk = JSON.parse(readFileSync(path.join(txDir, 'identity-crosswalk-20261225.json'), 'utf8')) as {
    members: Array<{
      lrlMemberId: number;
      fullName: string;
      party: string | null;
      latestChamber: string | null;
      latestDistrict: number | null;
      sessionsServed: string[];
      sessionSeats?: Record<string, { chamber?: string; district?: number }>;
      sessionServiceWindows?: Record<string, TexasLrlSessionServiceWindow>;
      yearsRaw?: string | null;
      lrlProfileUrl: string | null;
    }>;
  };
  const tecFin = JSON.parse(readFileSync(path.join(txDir, 'tec-campaign-finance-2021-2026-20261225.json'), 'utf8')) as {
    collectedAtUtc?: string;
    source: { url: string; archiveSha256: string };
    members: Array<{
      lrlMemberId: number | null;
      is90RMember: boolean;
      tecFilers: Array<{
        filerIdent: string;
        filerTypeCd: string;
        raised: number;
        spent: number;
        reports: number;
        itemizedContribCount: number;
        latestLoanBalance?: number | null;
        latestPeriodEnd?: string | null;
      }>;
      totals2021To2026: {
        raised: number;
        spent: number;
        reports: number;
        itemizedContribCount: number;
        latestLoanBalance?: number | null;
        latestPeriodEnd?: string | null;
      };
    }>;
  };

  const crosswalkByLrl = new Map(crosswalk.members.map((m) => [m.lrlMemberId, m]));
  const houseRosterSource =
    roster.sources.find((s) => /house/i.test(s.url) && !/proc12212026/i.test(s.url)) ?? roster.sources[0];
  const senateRosterSource =
    roster.sources.find((s) => /senate/i.test(s.url)) ?? roster.sources[0];
  const rosterSha = houseRosterSource?.sha256 ?? createHash('sha256').update(JSON.stringify(roster.seats)).digest('hex');
  const fetchedAt = roster.collectedAtUtc ?? roster.generatedAt ?? '2026-12-25T00:00:00Z';

  const profiles: TexasLegislatorProfileInput[] = [];
  const historicalTerms: TexasHistoricalTermInput[] = [];
  const seatHolds: TexasSeatHoldInput[] = [];
  const unresolvedFreshmenPendingLrlId: Array<{ seatId: string; name: string; party: string | null; chamber: string; district: number }> = [];
  const vacantSeats: string[] = [];
  const admittedLatestSessionByLrl = new Map<number, TexasRegularSessionCode>();

  for (const seat of roster.seats) {
    const chamberSource = seat.chamber === 'senate' ? senateRosterSource : houseRosterSource;
    if (seat.vacant) {
      vacantSeats.push(seat.seatId);
      seatHolds.push({
        seatId: seat.seatId,
        session: '90R',
        chamber: seat.chamber,
        district: seat.district,
        holdKind: 'vacant_seat',
        reason: seat.vacancyNote ?? `Vacant 90R seat ${seat.seatId} pending special election.`,
        sourceUrl: seat.vacancyProclamation?.url ?? chamberSource?.url ?? 'https://lrl.texas.gov/',
        sourceSha256: seat.vacancyProclamation?.sha256 ?? chamberSource?.sha256 ?? rosterSha,
        fetchedAt,
      });
      continue;
    }
    if (!seat.lrlMemberId) {
      unresolvedFreshmenPendingLrlId.push({
        seatId: seat.seatId,
        name: seat.electedMemberName ?? seat.seatId,
        party: seat.party,
        chamber: seat.chamber,
        district: seat.district,
      });
      seatHolds.push({
        seatId: seat.seatId,
        session: '90R',
        chamber: seat.chamber,
        district: seat.district,
        holdKind: 'unresolved_freshman_lrl_pending',
        reason: `Incoming 90R freshman ${seat.electedMemberName ?? seat.seatId} awaiting official LRL memberID assignment.`,
        sourceUrl: chamberSource?.url ?? 'https://lrl.texas.gov/',
        sourceSha256: chamberSource?.sha256 ?? rosterSha,
        fetchedAt,
      });
      continue;
    }
    const cw = crosswalkByLrl.get(seat.lrlMemberId);
    const officialUrl =
      cw?.lrlProfileUrl && /^https?:\/\//.test(cw.lrlProfileUrl)
        ? cw.lrlProfileUrl
        : `https://lrl.texas.gov/legeLeaders/members/memberDisplay.cfm?memberID=${seat.lrlMemberId}`;
    const partyNorm = seat.party === 'R' ? 'REP' : seat.party === 'D' ? 'DEM' : (seat.party ?? 'UNVERIFIED');
    profiles.push({
      lrlId: seat.lrlMemberId,
      name: seat.electedMemberName ?? cw?.fullName ?? `tx-lrl:${seat.lrlMemberId}`,
      party: partyNorm,
      chamber: seat.chamber,
      district: seat.district,
      session: '90R',
      status: seat.status,
      qualificationHold: null,
      officialUrl,
      sourceSha256: chamberSource?.sha256 ?? rosterSha,
      sourceFetchedAt: fetchedAt,
    });
    admittedLatestSessionByLrl.set(seat.lrlMemberId, '90R');
  }

  for (const m of crosswalk.members) {
    const partyNorm = m.party === 'R' ? 'REP' : m.party === 'D' ? 'DEM' : (m.party ?? 'UNVERIFIED');
    const officialUrl =
      m.lrlProfileUrl && /^https?:\/\//.test(m.lrlProfileUrl)
        ? m.lrlProfileUrl
        : `https://lrl.texas.gov/legeLeaders/members/memberDisplay.cfm?memberID=${m.lrlMemberId}`;
    // Require verified sworn service overlapping each historical session's biennium
    // (excludes elected-but-never-sworn records such as Ericka Lomick lrlId 5985).
    const verifiedSessionWindows = (m.sessionsServed ?? [])
      .filter((s): s is TexasRegularSessionCode => ['87R', '88R', '89R'].includes(s))
      .map((sCode) => ({
        sCode,
        window: resolveTexasHistoricalServiceWindow(sCode, m.yearsRaw, m.sessionServiceWindows?.[sCode]),
      }))
      .filter((item): item is { sCode: TexasRegularSessionCode; window: { startsOn: string; endsOn: string } } => item.window !== null);

    if (!admittedLatestSessionByLrl.has(m.lrlMemberId) && verifiedSessionWindows.length > 0) {
      const latest = verifiedSessionWindows[verifiedSessionWindows.length - 1];
      const latestSeat = m.sessionSeats?.[latest.sCode];
      const chamber =
        latestSeat?.chamber === 'senate'
          ? 'senate'
          : latestSeat?.chamber === 'house'
            ? 'house'
            : m.latestChamber === 'senate'
              ? 'senate'
              : m.latestChamber === 'house'
                ? 'house'
                : null;
      const district = latestSeat?.district ?? m.latestDistrict;
      if (chamber && typeof district === 'number' && district >= 1 && district <= TEXAS_CHAMBER_SEATS[chamber]) {
        profiles.push({
          lrlId: m.lrlMemberId,
          name: m.fullName,
          party: partyNorm,
          chamber,
          district,
          session: latest.sCode,
          status: 'historical_verified',
          qualificationHold: null,
          startsOn: latest.window.startsOn,
          endsOn: latest.window.endsOn,
          officialUrl,
          sourceSha256: rosterSha,
          sourceFetchedAt: fetchedAt,
        });
        admittedLatestSessionByLrl.set(m.lrlMemberId, latest.sCode);
      }
    }
    for (const { sCode, window } of verifiedSessionWindows) {
      const seatInfo = m.sessionSeats?.[sCode];
      const chamber =
        seatInfo?.chamber === 'senate'
          ? 'senate'
          : seatInfo?.chamber === 'house'
            ? 'house'
            : m.latestChamber === 'senate'
              ? 'senate'
              : m.latestChamber === 'house'
                ? 'house'
                : null;
      const district = seatInfo?.district ?? m.latestDistrict;
      if (chamber && typeof district === 'number' && district >= 1 && district <= TEXAS_CHAMBER_SEATS[chamber]) {
        historicalTerms.push({
          lrlId: m.lrlMemberId,
          session: sCode,
          chamber,
          district,
          party: partyNorm,
          startsOn: window.startsOn,
          endsOn: window.endsOn,
          officialUrl,
        });
      }
    }
  }

  const tecFinance: TexasTecFinanceSummaryInput[] = [];
  const seenFilerPairs = new Set<string>();
  const tecFetchedAt = tecFin.collectedAtUtc ?? fetchedAt;
  for (const fm of tecFin.members) {
    if (!fm.lrlMemberId) continue;
    const admittedSession = admittedLatestSessionByLrl.get(fm.lrlMemberId);
    if (!admittedSession) continue;
    for (const filer of fm.tecFilers) {
      if (!FILER_ID_RE.test(filer.filerIdent)) continue;
      const dedupKey = `${fm.lrlMemberId}:${filer.filerIdent}`;
      if (seenFilerPairs.has(dedupKey)) continue;
      seenFilerPairs.add(dedupKey);
      const relationship =
        filer.filerTypeCd === 'SPAC'
          ? 'associated_specific_purpose_committee_separate'
          : 'direct_candidate_or_officeholder';
      tecFinance.push({
        lrlId: fm.lrlMemberId,
        session: admittedSession,
        filerId: filer.filerIdent,
        relationship,
        reportCount: Math.max(0, Math.trunc(filer.reports ?? 0)),
        contributionRows: Math.max(0, Math.trunc(filer.itemizedContribCount ?? 0)),
        expenditureRows: 0,
        loanRows: 0,
        totalContributionsCents: Math.round((filer.raised ?? 0) * 100),
        totalExpendituresCents: Math.round((filer.spent ?? 0) * 100),
        totalLoansCents: filer.latestLoanBalance ? Math.round(filer.latestLoanBalance * 100) : 0,
        periodLabel: `2021-2026 (through ${filer.latestPeriodEnd ?? fm.totals2021To2026.latestPeriodEnd ?? '20261024'})`,
        sourceUrl: tecFin.source.url,
        sourceSha256: tecFin.source.archiveSha256,
        fetchedAt: tecFetchedAt,
      });
    }
  }

  return {
    bundle: {
      snapshotId: 'texas-stage1-corpus-20261225',
      profiles,
      historicalTerms,
      tecFinance,
      seatHolds,
    },
    unresolvedFreshmenPendingLrlId,
    vacantSeats,
  };
}

