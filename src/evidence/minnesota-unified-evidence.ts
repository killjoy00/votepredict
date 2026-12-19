import { createHash } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { readMinnesotaCandidateOriginalInput } from '@/forecasting/minnesota-candidate-original-input';
import { readMinnesotaCfbReportOriginalInput } from '@/forecasting/minnesota-cfb-report-original-input';
import { readMinnesotaMunicipalOriginalInput } from '@/forecasting/minnesota-municipal-original-input';
import type { MinnesotaInputObservation } from '@/forecasting/minnesota-input-preview';
import correctedSenateRolls from '@/forecasting/data/minnesota-gambling-corrected-senate-rolls.json';
import gamblingCommitteeRolls from '@/forecasting/data/minnesota-hf2000-hf5274-committee-rolls.json';
import senateAuthorshipBase from '@/forecasting/data/minnesota-senate-authorship-receipts.json';
import senateGamblingAuthorshipA from '@/forecasting/data/minnesota-senate-gambling-authorship-receipts.json';
import senateGamblingAuthorshipB from '@/forecasting/data/minnesota-senate-gambling-authorship-receipts-b.json';
import senateGamblingAuthorshipC from '@/forecasting/data/minnesota-senate-gambling-authorship-receipts-c.json';

export const UNIFIED_MN_EVIDENCE_CONTRACT_VERSION = 'mn-unified-stage2-v1' as const;

export const UNIFIED_MN_EVIDENCE_FAMILIES = [
  'floor_vote',
  'committee_vote',
  'authorship',
  'statement',
  'website',
  'campaign_finance',
  'municipal',
  'context',
] as const;

export type UnifiedMinnesotaEvidenceFamily = (typeof UNIFIED_MN_EVIDENCE_FAMILIES)[number];

export interface UnifiedMinnesotaEvidenceRecord {
  key: string;
  family: UnifiedMinnesotaEvidenceFamily;
  origin: 'canonical_db' | 'verified_receipt';
  lrlId: string | null;
  billIdentifier: string | null;
  sessionSlug: string | null;
  label: string;
  excerpt: string | null;
  choice: 'yea' | 'nay' | 'other' | null;
  stance: string | null;
  sourceUrl: string;
  sourceSha256: string | null;
  usableAfter: string | null;
  gamblingRelated: boolean;
}

export interface UnifiedMinnesotaEvidenceSummary {
  contractVersion: typeof UNIFIED_MN_EVIDENCE_CONTRACT_VERSION;
  total: number;
  canonicalDbCount: number;
  verifiedReceiptCount: number;
  countsByFamily: Record<UnifiedMinnesotaEvidenceFamily, number>;
  latestUsableAfter: string | null;
  coverageDigestSha256: string;
  recentRecords: UnifiedMinnesotaEvidenceRecord[];
}

export interface UnifiedEvidenceCoverageDigest {
  contractVersion: typeof UNIFIED_MN_EVIDENCE_CONTRACT_VERSION;
  total: number;
  canonicalDbCount: number;
  verifiedReceiptCount: number;
  countsByFamily: Record<UnifiedMinnesotaEvidenceFamily, number>;
  latestUsableAfter: string | null;
  coverageDigestSha256: string;
}

type Queryable = Pick<Pool, 'query'> | Pick<PoolClient, 'query'>;

const GAMBLING_TEXT = /(?:gambl|sports\s+bett|casino|pull-?tab|horse\s+rac|lottery|sweepstakes|prediction\s+market|fantasy\s+sport|charitable\s+gaming|wagering|tribal\s+gaming)/i;
const FINANCE_KIND = /(?:campaign_finance|finance|contribution|expenditure|lobby)/i;
const WEBSITE_KIND = /(?:campaign_site|candidate_website|website)/i;

export function extractLrlId(externalKey: string | null | undefined): string | null {
  if (!externalKey) return null;
  const match = /^lrl:([1-9][0-9]*)$/.exec(externalKey.trim());
  return match ? match[1] : null;
}

function emptyCounts(): Record<UnifiedMinnesotaEvidenceFamily, number> {
  return {
    floor_vote: 0,
    committee_vote: 0,
    authorship: 0,
    statement: 0,
    website: 0,
    campaign_finance: 0,
    municipal: 0,
    context: 0,
  };
}

function parseInstant(value: string | null | undefined): number | null {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

function toIsoDateFloor(day: string): string {
  return `${day.slice(0, 10)}T23:59:59.999Z`;
}

function isAvailableAsOf(usableAfter: string | null, asOfMs: number | null): boolean {
  if (asOfMs === null) return true;
  const at = parseInstant(usableAfter);
  return at !== null && at < asOfMs;
}

function mapObservationFamily(obs: MinnesotaInputObservation): UnifiedMinnesotaEvidenceFamily {
  switch (obs.family) {
    case 'final_passage':
      return 'floor_vote';
    case 'committee_original':
    case 'other_legislative_vote':
      return 'committee_vote';
    case 'bill_authorship':
      return 'authorship';
    case 'attributed_statement':
      return 'statement';
    case 'candidate_website_text':
      return 'website';
    case 'finance':
      return 'campaign_finance';
    case 'municipal_decision':
    case 'municipal_permit_context':
      return 'municipal';
    default:
      return 'context';
  }
}

function fromInputObservation(obs: MinnesotaInputObservation): UnifiedMinnesotaEvidenceRecord | null {
  if (obs.hold) return null;
  const label = obs.question?.trim()
    || obs.scope?.trim()
    || (obs.financeReport
      ? `CFB ${obs.financeReport.versionKey} (${obs.financeReport.periodStart} to ${obs.financeReport.periodEnd})`
      : obs.key);
  return {
    key: `receipt:${obs.family}:${obs.key}`,
    family: mapObservationFamily(obs),
    origin: 'verified_receipt',
    lrlId: obs.lrlId,
    billIdentifier: obs.proposalKey,
    sessionSlug: null,
    label,
    excerpt: obs.excerpt,
    choice: obs.choice,
    stance: null,
    sourceUrl: obs.source.url,
    sourceSha256: obs.source.sha256,
    usableAfter: obs.usableAfter,
    gamblingRelated: GAMBLING_TEXT.test(`${label} ${obs.excerpt ?? ''} ${obs.scope ?? ''}`),
  };
}

const AUTHORSHIP_RECEIPT_SETS = [
  ...senateAuthorshipBase,
  ...senateGamblingAuthorshipA,
  ...senateGamblingAuthorshipB,
  ...senateGamblingAuthorshipC,
];

/**
 * Pure, deterministic bridge for verified Minnesota evidence receipts that
 * previously lived in isolated preview modules. Strictly filtered by `asOf`
 * whenever a forecast cutoff is provided.
 */
export function readVerifiedMinnesotaReceiptBridge(
  lrlId: string,
  options: { asOf?: string } = {},
): UnifiedMinnesotaEvidenceRecord[] {
  if (!/^[1-9][0-9]*$/.test(lrlId)) return [];
  const asOfMs = parseInstant(options.asOf);
  const out: UnifiedMinnesotaEvidenceRecord[] = [];

  const safePush = (observations: readonly MinnesotaInputObservation[]) => {
    for (const obs of observations) {
      const record = fromInputObservation(obs);
      if (record && isAvailableAsOf(record.usableAfter, asOfMs)) {
        out.push(record);
      }
    }
  };

  safePush(readMinnesotaCfbReportOriginalInput(lrlId));
  safePush(readMinnesotaCandidateOriginalInput(lrlId));
  safePush(readMinnesotaMunicipalOriginalInput(lrlId));

  // Verified corrected Senate gambling floor rolls
  for (const roll of correctedSenateRolls) {
    const isYea = roll.yea.includes(lrlId);
    const isNay = roll.nay.includes(lrlId);
    if (!isYea && !isNay) continue;
    const usableAfter = toIsoDateFloor(roll.date);
    if (!isAvailableAsOf(usableAfter, asOfMs)) continue;
    out.push({
      key: `receipt:senate-gambling-roll:${roll.eventKey}:${lrlId}`,
      family: 'floor_vote',
      origin: 'verified_receipt',
      lrlId,
      billIdentifier: roll.targetBill,
      sessionSlug: roll.sessionSlug,
      label: `${roll.targetBill} (${roll.date}): ${roll.question}`,
      excerpt: `${roll.disposition} · ${roll.yeas}–${roll.nays}`,
      choice: isYea ? 'yea' : 'nay',
      stance: null,
      sourceUrl: roll.source.sourceUrl,
      sourceSha256: roll.source.sha256,
      usableAfter,
      gamblingRelated: true,
    });
  }

  // Verified House/Senate gambling committee rolls
  for (const roll of gamblingCommitteeRolls) {
    const entry = roll.choices.find((c) => c.historicalLrlId === lrlId);
    if (!entry) continue;
    const usableAfter = toIsoDateFloor(roll.day);
    if (!isAvailableAsOf(usableAfter, asOfMs)) continue;
    out.push({
      key: `receipt:gambling-committee-roll:${roll.bill}:${roll.ref}:${roll.day}:${lrlId}`,
      family: 'committee_vote',
      origin: 'verified_receipt',
      lrlId,
      billIdentifier: roll.bill,
      sessionSlug: null,
      label: `${roll.bill} committee (${roll.day}): ${roll.question}`,
      excerpt: `${roll.outcome} · ${roll.scope}`,
      choice: entry.choice === 'yea' || entry.choice === 'nay' ? entry.choice : 'other',
      stance: null,
      sourceUrl: roll.minutes.url,
      sourceSha256: roll.minutes.sha256,
      usableAfter,
      gamblingRelated: true,
    });
  }

  // Verified Senate authorship receipts
  for (const bill of AUTHORSHIP_RECEIPT_SETS) {
    const author = bill.authors.find((a) => a.lrlId === lrlId);
    if (!author) continue;
    const usableAfter = parseInstant(bill.captured) !== null
      ? new Date(Date.parse(bill.captured)).toISOString()
      : null;
    if (!isAvailableAsOf(usableAfter, asOfMs)) continue;
    out.push({
      key: `receipt:senate-authorship:${bill.session}:${bill.identifier}:${lrlId}:${author.role}`,
      family: 'authorship',
      origin: 'verified_receipt',
      lrlId,
      billIdentifier: bill.identifier,
      sessionSlug: bill.session,
      label: `${bill.identifier} (${bill.session}) · ${author.role} (#${author.authorOrder})`,
      excerpt: null,
      choice: null,
      stance: 'supports',
      sourceUrl: bill.url,
      sourceSha256: bill.sha,
      usableAfter,
      gamblingRelated: true,
    });
  }

  return deduplicateAndSortRecords(out);
}

/**
 * Summarizes all verified Minnesota gambling receipts across members for the
 * Gambling workspace presentation layer (so verified receipts are inspectable
 * in the UI rather than orphaned in preview-only modules).
 */
export function readVerifiedMinnesotaGamblingReceipts(options: { limit?: number } = {}) {
  const limit = options.limit ?? 30;
  const rolls = [
    ...correctedSenateRolls.map((r) => ({
      key: `senate-roll:${r.eventKey}`,
      kind: 'floor_vote' as const,
      bill: r.targetBill,
      session: r.sessionSlug,
      date: r.date,
      question: r.question,
      tally: `${r.yeas}–${r.nays}`,
      namedChoices: r.yea.length + r.nay.length,
      sourceUrl: r.source.sourceUrl,
    })),
    ...gamblingCommitteeRolls.map((r) => ({
      key: `committee-roll:${r.bill}:${r.ref}:${r.day}`,
      kind: 'committee_vote' as const,
      bill: r.bill,
      session: r.day.startsWith('2023') || r.day.startsWith('2024') ? '2023-2024' : '2025-2026',
      date: r.day,
      question: r.question,
      tally: r.outcome,
      namedChoices: r.choices.length,
      sourceUrl: r.minutes.url,
    })),
  ].sort((a, b) => b.date.localeCompare(a.date) || a.key.localeCompare(b.key));

  const authoredBills = new Set(AUTHORSHIP_RECEIPT_SETS.map((b) => `${b.session}:${b.identifier}`));
  const uniqueLrlIds = new Set<string>();
  for (const r of correctedSenateRolls) {
    for (const id of [...r.yea, ...r.nay]) uniqueLrlIds.add(String(id));
  }
  for (const r of gamblingCommitteeRolls) {
    for (const c of r.choices) if (c.historicalLrlId) uniqueLrlIds.add(c.historicalLrlId);
  }
  for (const b of AUTHORSHIP_RECEIPT_SETS) {
    for (const a of b.authors) uniqueLrlIds.add(a.lrlId);
  }

  return {
    contractVersion: UNIFIED_MN_EVIDENCE_CONTRACT_VERSION,
    floorRollCount: correctedSenateRolls.length,
    committeeRollCount: gamblingCommitteeRolls.length,
    authoredBillCount: authoredBills.size,
    coveredLegislatorCount: uniqueLrlIds.size,
    rolls: rolls.slice(0, limit),
  };
}

export const CANONICAL_MN_EVIDENCE_SQL = `
  SELECT ei.id::text AS row_id,
         ei.evidence_kind,
         ei.stance,
         ei.claim,
         ei.excerpt,
         sd.source_kind,
         sd.source_url,
         sd.content_sha256 AS source_sha256,
         GREATEST(sd.fetched_at, ei.created_at, COALESCE(ei.published_at, sd.fetched_at))::text AS usable_after,
         b.identifier AS bill_identifier,
         s.slug AS session_slug,
         ei.metadata->>'subtype' AS subtype
    FROM evidence_items ei
    JOIN source_documents sd ON sd.id = ei.source_document_id
    JOIN jurisdictions j ON j.id = sd.jurisdiction_id AND j.slug = 'us-mn'
    JOIN memberships m ON m.id = ei.membership_id
    JOIN legislative_sessions s ON s.id = m.session_id AND s.jurisdiction_id = j.id
    LEFT JOIN bills b ON b.id = ei.bill_id
   WHERE m.legislator_id = $1::uuid
     AND NOT EXISTS (
       SELECT 1 FROM evidence_relationships er
        WHERE er.to_evidence_id = ei.id
          AND er.relation_kind = 'supersedes'
     )
     AND ($2::timestamptz IS NULL OR (
       sd.fetched_at < $2::timestamptz
       AND ei.created_at < $2::timestamptz
       AND (ei.published_at IS NULL OR ei.published_at < $2::timestamptz)
     ))
   ORDER BY COALESCE(ei.published_at, ei.created_at) DESC, ei.id DESC
   LIMIT $3
`;

export const CANONICAL_MN_VOTES_SQL = `
  SELECT mv.id::text AS row_id,
         ve.is_passage,
         ve.vote_kind,
         ve.motion_text,
         ve.occurred_on::text AS occurred_on,
         mv.choice,
         sd.source_kind,
         sd.source_url,
         sd.content_sha256 AS source_sha256,
         GREATEST(sd.fetched_at, mv.created_at, ve.created_at)::text AS usable_after,
         b.identifier AS bill_identifier,
         s.slug AS session_slug
    FROM member_votes mv
    JOIN memberships m ON m.id = mv.membership_id
    JOIN vote_events ve ON ve.id = mv.vote_event_id AND ve.session_id = m.session_id AND ve.chamber_id = m.chamber_id
    JOIN legislative_sessions s ON s.id = ve.session_id
    JOIN jurisdictions j ON j.id = s.jurisdiction_id AND j.slug = 'us-mn'
    JOIN source_documents sd ON sd.id = ve.source_document_id AND sd.jurisdiction_id = j.id
    LEFT JOIN bills b ON b.id = ve.bill_id
   WHERE m.legislator_id = $1::uuid
     AND ($2::timestamptz IS NULL OR (
       ve.occurred_on < $2::timestamptz::date
       AND sd.fetched_at < $2::timestamptz
       AND mv.created_at < $2::timestamptz
     ))
   ORDER BY ve.occurred_on DESC, mv.id DESC
   LIMIT $3
`;

type CanonicalEvidenceDbRow = {
  row_id: string;
  evidence_kind: string;
  stance: string | null;
  claim: string;
  excerpt: string | null;
  source_kind: string;
  source_url: string;
  source_sha256: string | null;
  usable_after: string | null;
  bill_identifier: string | null;
  session_slug: string | null;
  subtype: string | null;
};

type CanonicalVoteDbRow = {
  row_id: string;
  is_passage: boolean;
  vote_kind: string;
  motion_text: string;
  occurred_on: string;
  choice: 'yea' | 'nay' | 'other';
  source_kind: string;
  source_url: string;
  source_sha256: string | null;
  usable_after: string | null;
  bill_identifier: string | null;
  session_slug: string | null;
};

function classifyCanonicalEvidenceFamily(row: CanonicalEvidenceDbRow): UnifiedMinnesotaEvidenceFamily {
  const combined = `${row.source_kind} ${row.subtype ?? ''}`;
  if (FINANCE_KIND.test(combined)) return 'campaign_finance';
  if (WEBSITE_KIND.test(combined)) return 'website';
  if (row.subtype === 'committee_rollcall') return 'committee_vote';
  if (row.subtype === 'bill_authorship' || row.source_kind === 'revisor_authorship') return 'authorship';
  if (row.evidence_kind === 'direct_statement' || row.evidence_kind === 'related_statement' || row.source_kind === 'member_primary_article') {
    return 'statement';
  }
  return 'context';
}

function deduplicateAndSortRecords(records: readonly UnifiedMinnesotaEvidenceRecord[]): UnifiedMinnesotaEvidenceRecord[] {
  const seen = new Map<string, UnifiedMinnesotaEvidenceRecord>();
  for (const record of records) {
    if (!seen.has(record.key)) seen.set(record.key, record);
  }
  return [...seen.values()].sort((a, b) => {
    const ta = parseInstant(a.usableAfter) ?? 0;
    const tb = parseInstant(b.usableAfter) ?? 0;
    if (tb !== ta) return tb - ta;
    return a.key.localeCompare(b.key);
  });
}

export function summarizeUnifiedMinnesotaEvidence(
  records: readonly UnifiedMinnesotaEvidenceRecord[],
  maxRecent = 12,
): UnifiedMinnesotaEvidenceSummary {
  const deduped = deduplicateAndSortRecords(records);
  const countsByFamily = emptyCounts();
  let canonicalDbCount = 0;
  let verifiedReceiptCount = 0;
  let latestMs: number | null = null;

  for (const record of deduped) {
    countsByFamily[record.family] += 1;
    if (record.origin === 'canonical_db') canonicalDbCount += 1;
    else verifiedReceiptCount += 1;
    const at = parseInstant(record.usableAfter);
    if (at !== null && (latestMs === null || at > latestMs)) latestMs = at;
  }

  const latestUsableAfter = latestMs !== null ? new Date(latestMs).toISOString() : null;
  const digestPayload = deduped.map((r) => `${r.key}|${r.family}|${r.sourceSha256 ?? ''}|${r.usableAfter ?? ''}`).join('\n');
  const coverageDigestSha256 = createHash('sha256').update(digestPayload).digest('hex');

  return {
    contractVersion: UNIFIED_MN_EVIDENCE_CONTRACT_VERSION,
    total: deduped.length,
    canonicalDbCount,
    verifiedReceiptCount,
    countsByFamily,
    latestUsableAfter,
    coverageDigestSha256,
    recentRecords: deduped.slice(0, Math.max(0, maxRecent)),
  };
}

export function toCoverageDigest(summary: UnifiedMinnesotaEvidenceSummary): UnifiedEvidenceCoverageDigest {
  return {
    contractVersion: summary.contractVersion,
    total: summary.total,
    canonicalDbCount: summary.canonicalDbCount,
    verifiedReceiptCount: summary.verifiedReceiptCount,
    countsByFamily: summary.countsByFamily,
    latestUsableAfter: summary.latestUsableAfter,
    coverageDigestSha256: summary.coverageDigestSha256,
  };
}

/**
 * Single Stage 2 Minnesota evidence reader shared by UI presentation (legislator
 * profiles, gambling views) and forecasting shadow/explanation paths.
 */
export async function loadMinnesotaUnifiedMemberEvidence(
  db: Queryable,
  input: {
    legislatorId: string;
    lrlId: string | null;
    asOf?: string;
    limit?: number;
    maxRecent?: number;
  },
): Promise<UnifiedMinnesotaEvidenceSummary> {
  const limit = Math.min(2000, Math.max(1, input.limit ?? 500));
  const asOf = input.asOf ?? null;

  const [evidenceRes, votesRes] = await Promise.all([
    db.query<CanonicalEvidenceDbRow>(CANONICAL_MN_EVIDENCE_SQL, [input.legislatorId, asOf, limit]),
    db.query<CanonicalVoteDbRow>(CANONICAL_MN_VOTES_SQL, [input.legislatorId, asOf, limit]),
  ]);

  const records: UnifiedMinnesotaEvidenceRecord[] = [];
  for (const row of evidenceRes.rows) {
    records.push({
      key: `db:evidence:${row.row_id}`,
      family: classifyCanonicalEvidenceFamily(row),
      origin: 'canonical_db',
      lrlId: input.lrlId,
      billIdentifier: row.bill_identifier,
      sessionSlug: row.session_slug,
      label: row.claim,
      excerpt: row.excerpt,
      choice: null,
      stance: row.stance,
      sourceUrl: row.source_url,
      sourceSha256: row.source_sha256,
      usableAfter: row.usable_after,
      gamblingRelated: GAMBLING_TEXT.test(`${row.claim} ${row.excerpt ?? ''}`),
    });
  }

  for (const row of votesRes.rows) {
    const isCommittee = row.source_kind.includes('committee');
    records.push({
      key: `db:vote:${row.row_id}`,
      family: isCommittee ? 'committee_vote' : (row.is_passage && row.vote_kind === 'passage' ? 'floor_vote' : 'committee_vote'),
      origin: 'canonical_db',
      lrlId: input.lrlId,
      billIdentifier: row.bill_identifier,
      sessionSlug: row.session_slug,
      label: row.bill_identifier ? `${row.bill_identifier}: ${row.motion_text}` : row.motion_text,
      excerpt: `${row.occurred_on} · ${row.choice.toUpperCase()}`,
      choice: row.choice,
      stance: null,
      sourceUrl: row.source_url,
      sourceSha256: row.source_sha256,
      usableAfter: row.usable_after,
      gamblingRelated: GAMBLING_TEXT.test(row.motion_text),
    });
  }

  if (input.lrlId) {
    records.push(...readVerifiedMinnesotaReceiptBridge(input.lrlId, { asOf: input.asOf }));
  }

  return summarizeUnifiedMinnesotaEvidence(records, input.maxRecent ?? 12);
}

/**
 * Batch loader for forecasting runtime / shadow capture: maps each Minnesota
 * membership UUID to its strictly as-of-filtered Stage 2 evidence coverage digest.
 */
export async function loadMinnesotaUnifiedEvidenceCoverageForMemberships(
  client: Pick<PoolClient, 'query'>,
  membershipIds: readonly string[],
  asOf: string,
): Promise<Map<string, UnifiedEvidenceCoverageDigest>> {
  const result = new Map<string, UnifiedEvidenceCoverageDigest>();
  if (membershipIds.length === 0) return result;

  const schemaCheck = await client.query<{ ready: boolean }>(
    "SELECT (to_regclass('public.legislators') IS NOT NULL AND to_regclass('public.jurisdictions') IS NOT NULL) AS ready",
  );
  if (!schemaCheck.rows[0]?.ready) return result;

  const identityRes = await client.query<{
    membership_id: string;
    legislator_id: string;
    external_key: string;
  }>(`
    SELECT m.id::text AS membership_id,
           l.id::text AS legislator_id,
           l.external_key
      FROM memberships m
      JOIN legislators l ON l.id = m.legislator_id
      JOIN jurisdictions j ON j.id = l.jurisdiction_id AND j.slug = 'us-mn'
     WHERE m.id = ANY($1::uuid[])
  `, [membershipIds]);

  const countsRes = await client.query<{
    membership_id: string;
    evidence_count: number;
    vote_count: number;
    latest_at: string | null;
  }>(`
    WITH targets AS (
      SELECT m.id AS membership_id, m.legislator_id
        FROM memberships m
        JOIN legislators l ON l.id = m.legislator_id
        JOIN jurisdictions j ON j.id = l.jurisdiction_id AND j.slug = 'us-mn'
       WHERE m.id = ANY($1::uuid[])
    )
    SELECT t.membership_id::text,
           (SELECT count(*)::int
              FROM evidence_items ei
              JOIN memberships pm ON pm.id = ei.membership_id AND pm.legislator_id = t.legislator_id
              JOIN source_documents sd ON sd.id = ei.source_document_id
              JOIN jurisdictions j ON j.id = sd.jurisdiction_id AND j.slug = 'us-mn'
             WHERE sd.fetched_at < $2::timestamptz
               AND ei.created_at < $2::timestamptz
               AND (ei.published_at IS NULL OR ei.published_at < $2::timestamptz)
               AND NOT EXISTS (
                 SELECT 1 FROM evidence_relationships er
                  WHERE er.to_evidence_id = ei.id AND er.relation_kind = 'supersedes'
               )) AS evidence_count,
           (SELECT count(*)::int
              FROM member_votes mv
              JOIN memberships pm ON pm.id = mv.membership_id AND pm.legislator_id = t.legislator_id
              JOIN vote_events ve ON ve.id = mv.vote_event_id
              JOIN source_documents sd ON sd.id = ve.source_document_id
              JOIN jurisdictions j ON j.id = sd.jurisdiction_id AND j.slug = 'us-mn'
             WHERE ve.occurred_on < $2::timestamptz::date
               AND sd.fetched_at < $2::timestamptz
               AND mv.created_at < $2::timestamptz) AS vote_count,
           NULL::text AS latest_at
      FROM targets t
  `, [membershipIds, asOf]);

  const dbByMember = new Map(countsRes.rows.map((r) => [r.membership_id, r]));

  for (const row of identityRes.rows) {
    const lrlId = extractLrlId(row.external_key);
    const receipts = lrlId ? readVerifiedMinnesotaReceiptBridge(lrlId, { asOf }) : [];
    const receiptSummary = summarizeUnifiedMinnesotaEvidence(receipts, 0);
    const dbCounts = dbByMember.get(row.membership_id);
    const dbEvidence = dbCounts?.evidence_count ?? 0;
    const dbVotes = dbCounts?.vote_count ?? 0;

    const countsByFamily: Record<UnifiedMinnesotaEvidenceFamily, number> = {
      ...receiptSummary.countsByFamily,
      floor_vote: receiptSummary.countsByFamily.floor_vote + dbVotes,
      context: receiptSummary.countsByFamily.context + dbEvidence,
    };
    const canonicalDbCount = dbEvidence + dbVotes;
    const total = canonicalDbCount + receiptSummary.verifiedReceiptCount;
    const digest = createHash('sha256')
      .update(`${row.membership_id}|${canonicalDbCount}|${receiptSummary.coverageDigestSha256}`)
      .digest('hex');

    result.set(row.membership_id, {
      contractVersion: UNIFIED_MN_EVIDENCE_CONTRACT_VERSION,
      total,
      canonicalDbCount,
      verifiedReceiptCount: receiptSummary.verifiedReceiptCount,
      countsByFamily,
      latestUsableAfter: receiptSummary.latestUsableAfter,
      coverageDigestSha256: digest,
    });
  }

  return result;
}
