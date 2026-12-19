import { pool } from '@/lib/db';
import type { Pool } from 'pg';
import publicEvidence from '../../../research/texas-public-source-evidence-20261216.json';
import tecReceipt from '../../../research/texas-tec-private-join-aggregate-receipt-20261215.json';

type Queryable = Pick<Pool, 'query'>;

export interface TexasWorkspaceSummary {
  admittedBills: number;
  admittedBillVersions: number;
  admittedLegislators: number;
  admittedMemberships90R: number;
  admittedHistoricalMemberships: number;
  admittedVoteEvents: number;
  admittedMemberVotes: number;
  admittedEvidenceItems: number;
  admittedFinanceItems: number;
  verifiedTecReceipt: {
    seats: number;
    reports: number;
    transactionRows: number;
    directAccounts: number;
    associatedAccounts: number;
    status: string;
  };
  publicCompanion: {
    snapshotDate: string;
    identityReferences: number;
    seatExceptions: number;
    prefileVersions: number;
    historicalEvents: number;
    priorOfficeEvidence: number;
  };
}

export interface TexasDirectoryFilters {
  session: string;
  chamber: '' | 'house' | 'senate';
  party: string;
  q: string;
  page: number;
}

export interface TexasDirectoryRow {
  legislator_id: string;
  membership_id: string;
  external_key: string;
  name: string;
  party: string;
  district: string;
  title: string;
  chamber_slug: string;
  chamber_name: string;
  session_slug: string;
  source_url: string | null;
  recorded_votes: number;
  evidence_items: number;
  finance_items: number;
}

export interface TexasLegislatorProfileData {
  legislatorId: string;
  externalKey: string;
  name: string;
  memberships: Array<{
    membershipId: string;
    sessionSlug: string;
    sessionName: string;
    chamberSlug: string;
    chamberName: string;
    district: string;
    party: string;
    title: string;
    sourceUrl: string | null;
  }>;
  voteSummary: {
    recordedVotes: number;
    passageVotes: number;
    yeaVotes: number;
    nayVotes: number;
    otherVotes: number;
  };
  recentVotes: Array<{
    voteEventId: string;
    occurredOn: string;
    sessionSlug: string;
    chamberSlug: string;
    billIdentifier: string | null;
    motionText: string;
    voteKind: string;
    choice: 'yea' | 'nay' | 'other';
    yeaCount: number;
    nayCount: number;
    passed: boolean | null;
    sourceUrl: string;
  }>;
  financeEvidence: Array<{
    id: string;
    claim: string;
    publishedAt: string | null;
    sourceUrl: string;
    metadata: Record<string, unknown>;
  }>;
  publicEvidence: Array<{
    id: string;
    kind: string;
    stance: string | null;
    claim: string;
    excerpt: string | null;
    sourceKind: string;
    sourceQuality: string;
    publishedAt: string | null;
    sourceUrl: string;
  }>;
}

export const TEXAS_WORKSPACE_SUMMARY_SQL = `
  WITH tx AS (
    SELECT id FROM jurisdictions WHERE slug = 'us-tx' LIMIT 1
  )
  SELECT
    (SELECT count(*)::int FROM bills b JOIN legislative_sessions s ON s.id = b.session_id JOIN tx ON s.jurisdiction_id = tx.id) AS admitted_bills,
    (SELECT count(*)::int FROM bill_versions bv JOIN bills b ON b.id = bv.bill_id JOIN legislative_sessions s ON s.id = b.session_id JOIN tx ON s.jurisdiction_id = tx.id) AS admitted_bill_versions,
    (SELECT count(*)::int FROM legislators l JOIN tx ON l.jurisdiction_id = tx.id) AS admitted_legislators,
    (SELECT count(*)::int FROM memberships m JOIN legislative_sessions s ON s.id = m.session_id JOIN tx ON s.jurisdiction_id = tx.id WHERE s.slug = '90r') AS admitted_memberships_90r,
    (SELECT count(*)::int FROM memberships m JOIN legislative_sessions s ON s.id = m.session_id JOIN tx ON s.jurisdiction_id = tx.id WHERE s.slug <> '90r') AS admitted_historical_memberships,
    (SELECT count(*)::int FROM vote_events ve JOIN legislative_sessions s ON s.id = ve.session_id JOIN tx ON s.jurisdiction_id = tx.id) AS admitted_vote_events,
    (SELECT count(*)::int FROM member_votes mv JOIN vote_events ve ON ve.id = mv.vote_event_id JOIN legislative_sessions s ON s.id = ve.session_id JOIN tx ON s.jurisdiction_id = tx.id) AS admitted_member_votes,
    (SELECT count(*)::int FROM evidence_items ei JOIN source_documents sd ON sd.id = ei.source_document_id JOIN tx ON sd.jurisdiction_id = tx.id) AS admitted_evidence_items,
    (SELECT count(*)::int FROM evidence_items ei JOIN source_documents sd ON sd.id = ei.source_document_id JOIN tx ON sd.jurisdiction_id = tx.id WHERE sd.source_kind = 'texas_tec_campaign_finance') AS admitted_finance_items
`;

export const TEXAS_DIRECTORY_SQL = `
  WITH scoped AS (
    SELECT l.id::text AS legislator_id,
           m.id::text AS membership_id,
           l.external_key,
           l.name,
           m.party,
           m.district,
           m.title,
           c.slug AS chamber_slug,
           c.name AS chamber_name,
           s.slug AS session_slug,
           m.source_url,
           (SELECT count(*)::int
              FROM member_votes mv
              JOIN memberships pm ON pm.id = mv.membership_id AND pm.legislator_id = l.id
              JOIN vote_events ve ON ve.id = mv.vote_event_id
              JOIN legislative_sessions vs ON vs.id = ve.session_id AND vs.jurisdiction_id = j.id) AS recorded_votes,
           (SELECT count(*)::int
              FROM evidence_items ei
              JOIN memberships pm ON pm.id = ei.membership_id AND pm.legislator_id = l.id
              JOIN source_documents sd ON sd.id = ei.source_document_id AND sd.jurisdiction_id = j.id
             WHERE NOT EXISTS (SELECT 1 FROM evidence_relationships er WHERE er.to_evidence_id = ei.id AND er.relation_kind = 'supersedes')) AS evidence_items,
           (SELECT count(*)::int
              FROM evidence_items ei
              JOIN memberships pm ON pm.id = ei.membership_id AND pm.legislator_id = l.id
              JOIN source_documents sd ON sd.id = ei.source_document_id AND sd.jurisdiction_id = j.id
             WHERE sd.source_kind = 'texas_tec_campaign_finance'
               AND NOT EXISTS (SELECT 1 FROM evidence_relationships er WHERE er.to_evidence_id = ei.id AND er.relation_kind = 'supersedes')) AS finance_items
      FROM memberships m
      JOIN legislators l ON l.id = m.legislator_id
      JOIN legislative_sessions s ON s.id = m.session_id AND s.jurisdiction_id = l.jurisdiction_id
      JOIN chambers c ON c.id = m.chamber_id AND c.jurisdiction_id = l.jurisdiction_id
      JOIN jurisdictions j ON j.id = l.jurisdiction_id AND j.slug = 'us-tx'
     WHERE ($1::text = '' OR s.slug = $1)
       AND ($2::text = '' OR c.slug = $2)
       AND ($3::text = '' OR upper(m.party) = upper($3))
       AND ($4::text = '' OR strpos(lower(concat_ws(' ', l.name, m.district, m.party, l.external_key)), lower($4)) > 0)
  )
  SELECT * FROM scoped
   ORDER BY CASE chamber_slug WHEN 'senate' THEN 0 ELSE 1 END,
            CASE WHEN district ~ '^[0-9]+$' THEN district::int ELSE 9999 END,
            name ASC
   LIMIT $5 OFFSET $6
`;

export const TEXAS_DIRECTORY_COUNT_SQL = `
  SELECT count(*)::int AS total
    FROM memberships m
    JOIN legislators l ON l.id = m.legislator_id
    JOIN legislative_sessions s ON s.id = m.session_id AND s.jurisdiction_id = l.jurisdiction_id
    JOIN chambers c ON c.id = m.chamber_id AND c.jurisdiction_id = l.jurisdiction_id
    JOIN jurisdictions j ON j.id = l.jurisdiction_id AND j.slug = 'us-tx'
   WHERE ($1::text = '' OR s.slug = $1)
     AND ($2::text = '' OR c.slug = $2)
     AND ($3::text = '' OR upper(m.party) = upper($3))
     AND ($4::text = '' OR strpos(lower(concat_ws(' ', l.name, m.district, m.party, l.external_key)), lower($4)) > 0)
`;

export const TEXAS_LEGISLATOR_IDENTITY_SQL = `
  SELECT l.id::text AS id, l.external_key, l.name
    FROM legislators l
    JOIN jurisdictions j ON j.id = l.jurisdiction_id AND j.slug = 'us-tx'
   WHERE l.id = $1::uuid
   LIMIT 1
`;

const PAGE_SIZE = 30;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function scalar(v: string | string[] | undefined): string {
  return typeof v === 'string' ? v : '';
}

export function texasDirectoryFilters(params: Record<string, string | string[] | undefined>): TexasDirectoryFilters {
  const session = scalar(params.session).toLowerCase();
  const chamber = scalar(params.chamber).toLowerCase();
  const party = scalar(params.party).toUpperCase().slice(0, 16);
  const q = scalar(params.q).trim().slice(0, 120);
  const pageRaw = scalar(params.page);
  return {
    session: ['87r', '88r', '89r', '90r'].includes(session) ? session : '',
    chamber: chamber === 'house' || chamber === 'senate' ? chamber : '',
    party: ['REP', 'DEM', 'R', 'D'].includes(party) ? party : '',
    q,
    page: /^\d{1,5}$/.test(pageRaw) ? Math.max(1, Number(pageRaw)) : 1,
  };
}

export function texasDirectoryHref(basePath: string, filters: TexasDirectoryFilters, page = filters.page): string {
  const params = new URLSearchParams();
  if (filters.session) params.set('session', filters.session);
  if (filters.chamber) params.set('chamber', filters.chamber);
  if (filters.party) params.set('party', filters.party);
  if (filters.q) params.set('q', filters.q);
  if (page > 1) params.set('page', String(page));
  const qs = params.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}

export async function loadTexasWorkspaceSummary(db: Queryable = pool): Promise<TexasWorkspaceSummary> {
  const base = {
    verifiedTecReceipt: {
      seats: tecReceipt.seats,
      reports: tecReceipt.reportIndex,
      transactionRows: tecReceipt.transactionRows,
      directAccounts: tecReceipt.directAccounts,
      associatedAccounts: tecReceipt.associatedAccounts,
      status: tecReceipt.status,
    },
    publicCompanion: {
      snapshotDate: publicEvidence.sourceSnapshotDate,
      identityReferences: publicEvidence.identityReferences.length,
      seatExceptions: publicEvidence.seatExceptions.length,
      prefileVersions: publicEvidence.prefileVersions.length,
      historicalEvents: publicEvidence.historicalEvents.length,
      priorOfficeEvidence: publicEvidence.priorOfficeEvidence.length,
    },
  };
  try {
    const res = await db.query<{
      admitted_bills: number;
      admitted_bill_versions: number;
      admitted_legislators: number;
      admitted_memberships_90r: number;
      admitted_historical_memberships: number;
      admitted_vote_events: number;
      admitted_member_votes: number;
      admitted_evidence_items: number;
      admitted_finance_items: number;
    }>(TEXAS_WORKSPACE_SUMMARY_SQL);
    const row = res.rows[0];
    return {
      admittedBills: row?.admitted_bills ?? 0,
      admittedBillVersions: row?.admitted_bill_versions ?? 0,
      admittedLegislators: row?.admitted_legislators ?? 0,
      admittedMemberships90R: row?.admitted_memberships_90r ?? 0,
      admittedHistoricalMemberships: row?.admitted_historical_memberships ?? 0,
      admittedVoteEvents: row?.admitted_vote_events ?? 0,
      admittedMemberVotes: row?.admitted_member_votes ?? 0,
      admittedEvidenceItems: row?.admitted_evidence_items ?? 0,
      admittedFinanceItems: row?.admitted_finance_items ?? 0,
      ...base,
    };
  } catch {
    return {
      admittedBills: 0,
      admittedBillVersions: 0,
      admittedLegislators: 0,
      admittedMemberships90R: 0,
      admittedHistoricalMemberships: 0,
      admittedVoteEvents: 0,
      admittedMemberVotes: 0,
      admittedEvidenceItems: 0,
      admittedFinanceItems: 0,
      ...base,
    };
  }
}

export async function loadTexasLegislatorDirectory(
  rawParams: Record<string, string | string[] | undefined>,
  db: Queryable = pool,
) {
  const filters = texasDirectoryFilters(rawParams);
  const queryArgs = [filters.session, filters.chamber, filters.party, filters.q];
  try {
    const countRes = await db.query<{ total: number }>(TEXAS_DIRECTORY_COUNT_SQL, queryArgs);
    const total = countRes.rows[0]?.total ?? 0;
    const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    const page = Math.min(pages, filters.page);
    const rowsRes = await db.query<TexasDirectoryRow>(TEXAS_DIRECTORY_SQL, [
      ...queryArgs,
      PAGE_SIZE,
      (page - 1) * PAGE_SIZE,
    ]);
    return { filters: { ...filters, page }, rows: rowsRes.rows, total, pages, error: null as string | null };
  } catch {
    return {
      filters,
      rows: [] as TexasDirectoryRow[],
      total: 0,
      pages: 1,
      error: 'Texas legislator records could not be loaded from the database.',
    };
  }
}

/**
 * Verified public-source provisional Texas roster baseline (129 official LRL
 * identities + 4 explicit seat exceptions). Used alongside DB admission so the
 * Texas Legislators / 2027 Profiles pages show real verified Texas identities
 * even before full 181-seat DB admission runs.
 */
export function loadPublicTexasProvisionalDirectory(filters: TexasDirectoryFilters) {
  const needle = filters.q.toLowerCase();
  const rows = publicEvidence.identityReferences
    .map((ref) => {
      const seatRef = ref.seatReference90R as { seatKey?: string | null; status?: string } | null;
      const seatKey = seatRef?.seatKey ?? '';
      const match = /^us-tx:90r:(house|senate):([1-9][0-9]*)$/.exec(seatKey);
      const chamber = match ? (match[1] as 'house' | 'senate') : (ref.historicalMemberPages?.[0]?.historicalChamber ?? 'house');
      const district = match ? Number(match[2]) : (ref.historicalMemberPages?.[0]?.historicalDistrict ?? 0);
      return {
        lrlId: ref.lrlId,
        name: ref.publicName,
        chamber,
        district,
        seatKey: seatKey || null,
        seatStatus: seatRef?.status ?? 'historical_only',
        officialUrl: ref.officialLrlProfile,
        historicalSessions: (ref.historicalMemberPages ?? []).map((h) => h.session),
      };
    })
    .filter((row) => {
      if (filters.chamber && row.chamber !== filters.chamber) return false;
      if (needle && !`${row.name} ${row.district} ${row.lrlId} ${row.seatStatus}`.toLowerCase().includes(needle)) {
        return false;
      }
      return true;
    })
    .sort((a, b) => (a.chamber === b.chamber ? a.district - b.district : a.chamber === 'senate' ? -1 : 1));

  return {
    snapshotDate: publicEvidence.sourceSnapshotDate,
    total: rows.length,
    rows: rows.slice(0, 60),
    seatExceptions: publicEvidence.seatExceptions,
  };
}

export async function loadTexasLegislatorProfile(
  legislatorId: string,
  db: Queryable = pool,
): Promise<TexasLegislatorProfileData | undefined> {
  if (!UUID_RE.test(legislatorId)) return undefined;
  const idRes = await db.query<{ id: string; external_key: string; name: string }>(
    TEXAS_LEGISLATOR_IDENTITY_SQL,
    [legislatorId],
  );
  const identity = idRes.rows[0];
  if (!identity) return undefined;

  const [memRes, voteSummaryRes, recentVotesRes, evidenceRes] = await Promise.all([
    db.query<{
      membership_id: string;
      session_slug: string;
      session_name: string;
      chamber_slug: string;
      chamber_name: string;
      district: string;
      party: string;
      title: string;
      source_url: string | null;
    }>(`
      SELECT m.id::text AS membership_id, s.slug AS session_slug, s.name AS session_name,
             c.slug AS chamber_slug, c.name AS chamber_name, m.district, m.party, m.title, m.source_url
        FROM memberships m
        JOIN legislative_sessions s ON s.id = m.session_id
        JOIN chambers c ON c.id = m.chamber_id
        JOIN jurisdictions j ON j.id = s.jurisdiction_id AND j.slug = 'us-tx'
       WHERE m.legislator_id = $1::uuid
       ORDER BY s.starts_on DESC NULLS LAST, s.slug DESC
    `, [legislatorId]),
    db.query<{
      recorded_votes: number;
      passage_votes: number;
      yea_votes: number;
      nay_votes: number;
      other_votes: number;
    }>(`
      SELECT count(*)::int AS recorded_votes,
             count(*) FILTER (WHERE ve.is_passage)::int AS passage_votes,
             count(*) FILTER (WHERE mv.choice = 'yea')::int AS yea_votes,
             count(*) FILTER (WHERE mv.choice = 'nay')::int AS nay_votes,
             count(*) FILTER (WHERE mv.choice = 'other')::int AS other_votes
        FROM member_votes mv
        JOIN memberships m ON m.id = mv.membership_id AND m.legislator_id = $1::uuid
        JOIN vote_events ve ON ve.id = mv.vote_event_id
        JOIN legislative_sessions s ON s.id = ve.session_id
        JOIN jurisdictions j ON j.id = s.jurisdiction_id AND j.slug = 'us-tx'
    `, [legislatorId]),
    db.query<{
      vote_event_id: string;
      occurred_on: string;
      session_slug: string;
      chamber_slug: string;
      bill_identifier: string | null;
      motion_text: string;
      vote_kind: string;
      choice: 'yea' | 'nay' | 'other';
      yea_count: number;
      nay_count: number;
      passed: boolean | null;
      source_url: string;
    }>(`
      SELECT ve.id::text AS vote_event_id, ve.occurred_on::text AS occurred_on,
             s.slug AS session_slug, c.slug AS chamber_slug,
             b.identifier AS bill_identifier, ve.motion_text, ve.vote_kind,
             mv.choice, ve.yea_count, ve.nay_count, ve.passed, sd.source_url
        FROM member_votes mv
        JOIN memberships m ON m.id = mv.membership_id AND m.legislator_id = $1::uuid
        JOIN vote_events ve ON ve.id = mv.vote_event_id
        JOIN legislative_sessions s ON s.id = ve.session_id
        JOIN chambers c ON c.id = ve.chamber_id
        JOIN jurisdictions j ON j.id = s.jurisdiction_id AND j.slug = 'us-tx'
        JOIN source_documents sd ON sd.id = ve.source_document_id AND sd.jurisdiction_id = j.id
        LEFT JOIN bills b ON b.id = ve.bill_id
       ORDER BY ve.occurred_on DESC, ve.id DESC
       LIMIT 30
    `, [legislatorId]),
    db.query<{
      id: string;
      evidence_kind: string;
      stance: string | null;
      claim: string;
      excerpt: string | null;
      source_kind: string;
      source_quality: string;
      published_at: string | null;
      source_url: string;
      metadata: Record<string, unknown> | null;
    }>(`
      SELECT ei.id::text, ei.evidence_kind, ei.stance, ei.claim, ei.excerpt,
             sd.source_kind, ei.source_quality, ei.published_at::text, sd.source_url, ei.metadata
        FROM evidence_items ei
        JOIN memberships m ON m.id = ei.membership_id AND m.legislator_id = $1::uuid
        JOIN source_documents sd ON sd.id = ei.source_document_id
        JOIN jurisdictions j ON j.id = sd.jurisdiction_id AND j.slug = 'us-tx'
       WHERE NOT EXISTS (
         SELECT 1 FROM evidence_relationships er
          WHERE er.to_evidence_id = ei.id AND er.relation_kind = 'supersedes'
       )
       ORDER BY COALESCE(ei.published_at, ei.created_at) DESC, ei.id DESC
       LIMIT 40
    `, [legislatorId]),
  ]);

  const vs = voteSummaryRes.rows[0];
  const financeEvidence = evidenceRes.rows
    .filter((r) => r.source_kind === 'texas_tec_campaign_finance')
    .map((r) => ({
      id: r.id,
      claim: r.claim,
      publishedAt: r.published_at,
      sourceUrl: r.source_url,
      metadata: r.metadata ?? {},
    }));
  const publicEvidenceRows = evidenceRes.rows
    .filter((r) => r.source_kind !== 'texas_tec_campaign_finance')
    .map((r) => ({
      id: r.id,
      kind: r.evidence_kind,
      stance: r.stance,
      claim: r.claim,
      excerpt: r.excerpt,
      sourceKind: r.source_kind,
      sourceQuality: r.source_quality,
      publishedAt: r.published_at,
      sourceUrl: r.source_url,
    }));

  return {
    legislatorId: identity.id,
    externalKey: identity.external_key,
    name: identity.name,
    memberships: memRes.rows.map((m) => ({
      membershipId: m.membership_id,
      sessionSlug: m.session_slug,
      sessionName: m.session_name,
      chamberSlug: m.chamber_slug,
      chamberName: m.chamber_name,
      district: m.district,
      party: m.party,
      title: m.title,
      sourceUrl: m.source_url,
    })),
    voteSummary: {
      recordedVotes: vs?.recorded_votes ?? 0,
      passageVotes: vs?.passage_votes ?? 0,
      yeaVotes: vs?.yea_votes ?? 0,
      nayVotes: vs?.nay_votes ?? 0,
      otherVotes: vs?.other_votes ?? 0,
    },
    recentVotes: recentVotesRes.rows.map((v) => ({
      voteEventId: v.vote_event_id,
      occurredOn: v.occurred_on,
      sessionSlug: v.session_slug,
      chamberSlug: v.chamber_slug,
      billIdentifier: v.bill_identifier,
      motionText: v.motion_text,
      voteKind: v.vote_kind,
      choice: v.choice,
      yeaCount: v.yea_count,
      nayCount: v.nay_count,
      passed: v.passed,
      sourceUrl: v.source_url,
    })),
    financeEvidence,
    publicEvidence: publicEvidenceRows,
  };
}
