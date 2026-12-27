import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import path from 'node:path';
import type { PoolClient } from 'pg';
import {
  admitTexasProfilesAndFinance,
  buildStage1TexasProfileFinanceBundle,
  normalizeTexasName,
  type TexasAdmissionSummary,
} from './profile-finance-admission';
import { TEXAS_JURISDICTION_SLUG } from './sessions';
import { toIsoDateFloor } from './unified-evidence';

export const TEXAS_CORPUS_ADMISSION_VERSION = 'tx-stage1-full-corpus-admission-v1' as const;

export type TexasCorpusFamily =
  | 'profiles'
  | 'bills'
  | 'votes'
  | 'committee_votes'
  | 'evidence';

export const ALL_TEXAS_CORPUS_FAMILIES: readonly TexasCorpusFamily[] = [
  'profiles',
  'bills',
  'votes',
  'committee_votes',
  'evidence',
] as const;

export interface TexasSessionSpec {
  code: string;
  slug: string;
  name: string;
  startsOn: string;
  endsOn: string;
}

export const TEXAS_ALL_SESSION_SPECS: readonly TexasSessionSpec[] = [
  { code: '86R', slug: '86r', name: '86th Texas Legislature, Regular Session', startsOn: '2019-01-08', endsOn: '2019-05-27' },
  { code: '87R', slug: '87r', name: '87th Texas Legislature, Regular Session', startsOn: '2021-01-12', endsOn: '2021-05-31' },
  { code: '871', slug: '871', name: '87th Texas Legislature, 1st Called Session', startsOn: '2021-07-08', endsOn: '2021-08-06' },
  { code: '872', slug: '872', name: '87th Texas Legislature, 2nd Called Session', startsOn: '2021-08-07', endsOn: '2021-09-02' },
  { code: '873', slug: '873', name: '87th Texas Legislature, 3rd Called Session', startsOn: '2021-09-20', endsOn: '2021-10-18' },
  { code: '88R', slug: '88r', name: '88th Texas Legislature, Regular Session', startsOn: '2023-01-10', endsOn: '2023-05-29' },
  { code: '881', slug: '881', name: '88th Texas Legislature, 1st Called Session', startsOn: '2023-05-30', endsOn: '2023-06-27' },
  { code: '882', slug: '882', name: '88th Texas Legislature, 2nd Called Session', startsOn: '2023-06-28', endsOn: '2023-07-13' },
  { code: '883', slug: '883', name: '88th Texas Legislature, 3rd Called Session', startsOn: '2023-10-09', endsOn: '2023-11-07' },
  { code: '884', slug: '884', name: '88th Texas Legislature, 4th Called Session', startsOn: '2023-11-07', endsOn: '2023-12-05' },
  { code: '89R', slug: '89r', name: '89th Texas Legislature, Regular Session', startsOn: '2025-01-14', endsOn: '2025-06-02' },
  { code: '891', slug: '891', name: '89th Texas Legislature, 1st Called Session', startsOn: '2025-07-21', endsOn: '2025-08-15' },
  { code: '892', slug: '892', name: '89th Texas Legislature, 2nd Called Session', startsOn: '2025-08-15', endsOn: '2025-09-04' },
  { code: '90R', slug: '90r', name: '90th Texas Legislature, Regular Session', startsOn: '2027-01-12', endsOn: '2027-05-31' },
] as const;

export interface TexasFullCorpusAdmissionOptions {
  families?: readonly TexasCorpusFamily[];
  /** Optional cap on floor vote events admitted (useful for fast focused tests). */
  maxFloorVotes?: number;
  /** Optional cap on committee vote events admitted (useful for fast focused tests). */
  maxCommitteeVotes?: number;
  /** Optional cap on witness-list catalog records admitted (default: all 11,247). */
  maxWitnessLists?: number;
}

export interface TexasFullCorpusAdmissionSummary {
  admissionVersion: typeof TEXAS_CORPUS_ADMISSION_VERSION;
  jurisdiction: typeof TEXAS_JURISDICTION_SLUG;
  familiesExecuted: TexasCorpusFamily[];
  sessionsEnsured: number;
  profiles: TexasAdmissionSummary | null;
  bills: {
    historicalBillsUpserted: number;
    prefile90RBillsUpserted: number;
    prefile90RBillVersionsUpserted: number;
    persistedTotalBills: number;
    persistedTotalBillVersions: number;
  };
  votes: {
    floorSourceDocumentsEnsured: number;
    floorVoteEventsUpserted: number;
    floorMemberVotesUpserted: number;
    floorMemberVotesLinkedToMembership: number;
    dissentOnlyRollsPreserved: number;
  };
  committeeVotes: {
    committeeSourceDocumentsEnsured: number;
    committeeVoteEventsUpserted: number;
    committeeQuarantinedSkipped: number;
    committeeMemberVotesUpserted: number;
    committeeMemberVotesLinkedToMembership: number;
    committeeAnonymousTallyOnlyRolls: number;
  };
  evidence: {
    tecLobbyingInserted: number;
    scorecardsInserted: number;
    committeeAssignmentsInserted: number;
    officialWebsitesInserted: number;
    memberMediaInserted: number;
    witnessListsInserted: number;
    skippedAlreadyPresent: number;
  };
  reconciliation: {
    persistedLegislators: number;
    persistedMemberships: number;
    persistedSeatHolds: number;
    persistedBills: number;
    persistedBillVersions: number;
    persistedVoteEvents: number;
    persistedMemberVotes: number;
    persistedEvidenceItems: number;
    outsideTermMemberVotes: number;
  };
}

function texasDataPath(rel: string): string {
  return path.join(process.cwd(), 'data', 'texas', rel);
}

function readJsonFile<T>(rel: string): T {
  const full = texasDataPath(rel);
  const raw = readFileSync(full);
  const text = rel.endsWith('.gz') ? gunzipSync(raw).toString('utf8') : raw.toString('utf8');
  return JSON.parse(text) as T;
}

function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function validSha256OrFallback(candidate: string | null | undefined, fallbackSeed: string): string {
  if (candidate && /^[a-f0-9]{64}$/i.test(candidate.trim())) {
    return candidate.trim().toLowerCase();
  }
  return sha256Hex(fallbackSeed);
}

function parentRegularSession(sessionCode: string): string {
  const up = sessionCode.trim().toUpperCase();
  if (/^87[1-9]$/.test(up)) return '87R';
  if (/^88[1-9]$/.test(up)) return '88R';
  if (/^89[1-9]$/.test(up)) return '89R';
  return up;
}

export const TEXAS_GAMBLING_CAPTION_RE =
  /\b(?:gambl\w*|wager\w*|sports\s+bet\w*|casino\w*|destination\s+resort\w*|lottery|lotteries|bingo|raffle\w*|horse\s+rac\w*|greyhound|pari-?mutuel|eight-?liner\w*|gaming\s+commission|amusement\s+redemption\s+machine\w*|sweepstakes|slot\s+machine\w*)\b/i;

export function isTexasGamblingCaption(caption: string | null | undefined): boolean {
  return Boolean(caption && TEXAS_GAMBLING_CAPTION_RE.test(caption));
}

const TX_REGULAR_SESSION_ENDS: Record<string, string> = {
  '87R': '2021-05-31',
  '88R': '2023-05-29',
  '89R': '2025-06-02',
};

const TX_SPECIAL_SESSION_WINDOWS: ReadonlyArray<[string, string, string, string]> = [
  ['871', '87R', '2021-07-08', '2021-08-06'],
  ['872', '87R', '2021-08-07', '2021-09-02'],
  ['873', '87R', '2021-09-20', '2021-10-18'],
  ['881', '88R', '2023-05-30', '2023-06-27'],
  ['882', '88R', '2023-06-28', '2023-07-13'],
  ['884', '88R', '2023-11-07', '2023-12-05'],
  ['883', '88R', '2023-10-09', '2023-11-07'],
  ['892', '89R', '2025-08-15', '2025-09-04'],
  ['891', '89R', '2025-07-21', '2025-08-15'],
];

function resolveCommitteeSessionAndBill(
  rawSession: string,
  occurredOn: string,
  billId: string | null,
): { sessionCode: string; billIdentifier: string | null } {
  const up = rawSession.trim().toUpperCase();
  const regEnd = TX_REGULAR_SESSION_ENDS[up];
  if (!regEnd || !occurredOn || occurredOn <= regEnd) {
    return { sessionCode: up, billIdentifier: billId };
  }
  for (const [spCode, spParent, sStart, sEnd] of TX_SPECIAL_SESSION_WINDOWS) {
    if (spParent === up && occurredOn >= sStart && occurredOn <= sEnd) {
      return { sessionCode: spCode, billIdentifier: billId };
    }
  }
  // Interim hearing outside any regular or called special session: never link to an ended regular-session bill
  return { sessionCode: up, billIdentifier: null };
}

export function extractTexasCommitteeMeetingStem(
  sourcePath: string | null | undefined,
  committeeCode: string,
  date: string,
): string {
  const base = (sourcePath ?? '').split('/').pop() ?? '';
  const stem = base.replace(/\.[^.]+$/, '').trim().toUpperCase();
  return stem || `${committeeCode}:${date}`;
}

function normalizeBillIdentifier(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().toUpperCase().replace(/\s+/g, ' ');
  const m = /^(HB|SB|HJR|SJR|HCR|SCR|HR|SR)\s*0*(\d+)$/.exec(cleaned);
  if (!m) return cleaned || null;
  return `${m[1]} ${Number(m[2])}`;
}

function compactBillKey(sessionCode: string, identifier: string | null | undefined): string | null {
  if (!identifier) return null;
  const compact = identifier.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!compact) return null;
  return `${sessionCode.trim().toUpperCase()}:${compact}`;
}

function parseIsoTimestampOrNull(raw: string | null | undefined): string | null {
  return toIsoDateFloor(raw);
}

function mapFloorVoteKind(questionKind: string | null | undefined, isPassage: boolean): 'passage' | 'amendment' | 'motion' | 'procedural' | 'other' {
  if (isPassage) return 'passage';
  const k = (questionKind ?? '').toLowerCase();
  if (k.includes('passage') || k.includes('adopt') || k.includes('concur')) return 'passage';
  if (k.includes('amend')) return 'amendment';
  if (k.includes('table') || k.includes('suspend') || k.includes('postpone') || k.includes('reconsider') || k.includes('point_of_order')) {
    return 'procedural';
  }
  if (k.includes('motion')) return 'motion';
  return 'other';
}

async function ensureAllTexasSessions(
  client: PoolClient,
  jurisdictionId: string,
): Promise<Map<string, string>> {
  const sessionIds = new Map<string, string>();
  await client.query(
    `INSERT INTO legislative_sessions(jurisdiction_id, slug, name, starts_on, ends_on, is_current)
     SELECT $1::uuid, u.slug, u.name, u.starts_on::date, u.ends_on::date, false
       FROM UNNEST($2::text[], $3::text[], $4::text[], $5::text[]) AS u(slug, name, starts_on, ends_on)
     ON CONFLICT (jurisdiction_id, slug) DO NOTHING`,
    [
      jurisdictionId,
      TEXAS_ALL_SESSION_SPECS.map((s) => s.slug),
      TEXAS_ALL_SESSION_SPECS.map((s) => s.name),
      TEXAS_ALL_SESSION_SPECS.map((s) => s.startsOn),
      TEXAS_ALL_SESSION_SPECS.map((s) => s.endsOn),
    ],
  );
  const res = await client.query<{ id: string; slug: string }>(
    'SELECT id::text, slug FROM legislative_sessions WHERE jurisdiction_id = $1',
    [jurisdictionId],
  );
  const bySlug = new Map(res.rows.map((r) => [r.slug.toLowerCase(), r.id]));
  for (const spec of TEXAS_ALL_SESSION_SPECS) {
    const id = bySlug.get(spec.slug);
    if (!id) throw new Error(`Failed to resolve Texas session ${spec.code}`);
    sessionIds.set(spec.code, id);
  }
  return sessionIds;
}

async function ensureTexasScopeAndSessions(client: PoolClient): Promise<{
  jurisdictionId: string;
  chambers: Record<'house' | 'senate', string>;
  sessionIds: Map<string, string>;
}> {
  await client.query(
    "INSERT INTO jurisdictions(slug, name, country_code) VALUES('us-tx', 'Texas', 'US') ON CONFLICT (slug) DO NOTHING",
  );
  const jRes = await client.query<{ id: string }>(
    "SELECT id::text FROM jurisdictions WHERE slug = 'us-tx' LIMIT 1",
  );
  const jurisdictionId = jRes.rows[0]?.id;
  if (!jurisdictionId) throw new Error('Unable to resolve us-tx jurisdiction');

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
    if (!cRes.rows[0]?.id) throw new Error(`Unable to resolve us-tx chamber ${slug}`);
    chambers[slug] = cRes.rows[0].id;
  }

  const sessionIds = await ensureAllTexasSessions(client, jurisdictionId);
  return { jurisdictionId, chambers, sessionIds };
}

interface SourceDocInput {
  sessionId: string | null;
  chamberId: string | null;
  sourceKind: string;
  sourceUrl: string;
  fetchedAt: string;
  contentSha256: string;
  metadata: Record<string, unknown>;
}

async function ensureSourceDocumentsBatch(
  client: PoolClient,
  jurisdictionId: string,
  docs: readonly SourceDocInput[],
): Promise<Map<string, string>> {
  const dedup = new Map<string, SourceDocInput>();
  for (const d of docs) {
    const key = `${d.sourceUrl}\0${d.contentSha256}`;
    if (!dedup.has(key)) dedup.set(key, d);
  }
  const unique = [...dedup.values()];
  const idByKey = new Map<string, string>();
  const BATCH = 500;
  for (let i = 0; i < unique.length; i += BATCH) {
    const chunk = unique.slice(i, i + BATCH);
    await client.query(
      `INSERT INTO source_documents(jurisdiction_id, session_id, chamber_id, source_kind, source_url, fetched_at, content_sha256, metadata)
       SELECT $1::uuid, u.session_id, u.chamber_id, u.source_kind, u.source_url, u.fetched_at::timestamptz, u.content_sha256, u.metadata::jsonb
         FROM UNNEST($2::uuid[], $3::uuid[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[])
              AS u(session_id, chamber_id, source_kind, source_url, fetched_at, content_sha256, metadata)
       ON CONFLICT (source_url, content_sha256) DO NOTHING`,
      [
        jurisdictionId,
        chunk.map((c) => c.sessionId),
        chunk.map((c) => c.chamberId),
        chunk.map((c) => c.sourceKind),
        chunk.map((c) => c.sourceUrl),
        chunk.map((c) => c.fetchedAt),
        chunk.map((c) => c.contentSha256),
        chunk.map((c) => JSON.stringify(c.metadata)),
      ],
    );
    const res = await client.query<{ id: string; source_url: string; content_sha256: string; jurisdiction_id: string }>(
      `SELECT sd.id::text, sd.source_url, sd.content_sha256, sd.jurisdiction_id::text
         FROM source_documents sd
         JOIN UNNEST($1::text[], $2::text[]) AS u(source_url, content_sha256)
           ON sd.source_url = u.source_url AND sd.content_sha256 = u.content_sha256`,
      [chunk.map((c) => c.sourceUrl), chunk.map((c) => c.contentSha256)],
    );
    for (const row of res.rows) {
      if (row.jurisdiction_id !== jurisdictionId) {
        throw new Error(`Cross-jurisdiction source_documents collision on ${row.source_url}`);
      }
      idByKey.set(`${row.source_url}\0${row.content_sha256}`, row.id);
    }
  }
  return idByKey;
}

interface TexasMembershipWindow {
  membershipId: string;
  sessionCode: string;
  chamber: 'house' | 'senate';
  startsOn: string | null;
  endsOn: string | null;
}

async function loadTexasMembershipIndex(client: PoolClient, jurisdictionId: string): Promise<{
  byLrlSessionChamber: Map<string, string>;
  byLrlSession: Map<string, string>;
  latestByLrl: Map<number, string>;
  windowsByLrl: Map<number, TexasMembershipWindow[]>;
}> {
  const res = await client.query<{
    membership_id: string;
    external_key: string;
    session_slug: string;
    chamber_slug: string;
    starts_on: string | null;
    ends_on: string | null;
  }>(
    `SELECT m.id::text AS membership_id,
            l.external_key,
            s.slug AS session_slug,
            c.slug AS chamber_slug,
            to_char(m.starts_on, 'YYYY-MM-DD') AS starts_on,
            to_char(m.ends_on, 'YYYY-MM-DD') AS ends_on
       FROM memberships m
       JOIN legislators l ON l.id = m.legislator_id
       JOIN legislative_sessions s ON s.id = m.session_id
       JOIN chambers c ON c.id = m.chamber_id
      WHERE l.jurisdiction_id = $1
      ORDER BY s.starts_on DESC NULLS LAST, m.id DESC`,
    [jurisdictionId],
  );
  const byLrlSessionChamber = new Map<string, string>();
  const byLrlSession = new Map<string, string>();
  const latestByLrl = new Map<number, string>();
  const windowsByLrl = new Map<number, TexasMembershipWindow[]>();
  for (const row of res.rows) {
    const m = /^tx-lrl:(\d+)$/.exec(row.external_key);
    if (!m) continue;
    const lrlId = Number(m[1]);
    const sessCode = row.session_slug.toUpperCase();
    const chamber: 'house' | 'senate' = row.chamber_slug === 'senate' ? 'senate' : 'house';
    byLrlSessionChamber.set(`${lrlId}:${sessCode}:${row.chamber_slug}`, row.membership_id);
    if (!byLrlSession.has(`${lrlId}:${sessCode}`)) {
      byLrlSession.set(`${lrlId}:${sessCode}`, row.membership_id);
    }
    if (!latestByLrl.has(lrlId)) {
      latestByLrl.set(lrlId, row.membership_id);
    }
    const list = windowsByLrl.get(lrlId) ?? [];
    list.push({
      membershipId: row.membership_id,
      sessionCode: sessCode,
      chamber,
      startsOn: row.starts_on,
      endsOn: row.ends_on,
    });
    windowsByLrl.set(lrlId, list);
  }
  return { byLrlSessionChamber, byLrlSession, latestByLrl, windowsByLrl };
}

async function loadTexasBillIndex(client: PoolClient, jurisdictionId: string): Promise<Map<string, string>> {
  const res = await client.query<{ id: string; session_slug: string; identifier: string }>(
    `SELECT b.id::text, s.slug AS session_slug, b.identifier
       FROM bills b
       JOIN legislative_sessions s ON s.id = b.session_id
      WHERE s.jurisdiction_id = $1`,
    [jurisdictionId],
  );
  const map = new Map<string, string>();
  for (const row of res.rows) {
    const key = compactBillKey(row.session_slug, row.identifier);
    if (key) map.set(key, row.id);
  }
  return map;
}

interface RawCrosswalkDoc {
  members: Array<{
    lrlMemberId: number;
    fullName: string;
    journalPrintedNames?: Record<string, string[]>;
  }>;
}

function buildPrintedNameToLrlMap(): Map<string, number> {
  const crosswalk = readJsonFile<RawCrosswalkDoc>('identity-crosswalk-20261225.json');
  const map = new Map<string, number>();
  for (const m of crosswalk.members) {
    for (const [shardKey, names] of Object.entries(m.journalPrintedNames ?? {})) {
      for (const rawName of names) {
        const key = `${shardKey.toUpperCase()}\0${rawName.trim().toLowerCase()}`;
        if (!map.has(key)) map.set(key, m.lrlMemberId);
      }
    }
  }
  return map;
}

/**
 * Full canonical Stage 2 PostgreSQL admission for all Texas Stage 1 evidence families:
 * profiles/memberships/TEC finance/seat holds, 86R–90R bills + 90R full texts,
 * 87R–89R regular + 9 special-session floor roll calls, verified non-quarantined
 * committee roll calls, and TEC lobbying / scorecards / 89R committee assignments /
 * official websites / member media / witness-list catalog.
 *
 * Strictly `us-tx`-scoped, idempotent, zero-fabrication, and transaction-safe.
 */
export async function admitTexasStage1Corpus(
  client: PoolClient,
  options: TexasFullCorpusAdmissionOptions = {},
): Promise<TexasFullCorpusAdmissionSummary> {
  const familySet = new Set<TexasCorpusFamily>(options.families ?? ALL_TEXAS_CORPUS_FAMILIES);
  const familiesExecuted = ALL_TEXAS_CORPUS_FAMILIES.filter((f) => familySet.has(f));

  await client.query("SELECT pg_advisory_xact_lock(hashtext('texas-stage1-full-corpus-admission-v1'))");
  const { jurisdictionId, chambers, sessionIds } = await ensureTexasScopeAndSessions(client);

  let profilesSummary: TexasAdmissionSummary | null = null;
  if (familySet.has('profiles')) {
    const stage1 = buildStage1TexasProfileFinanceBundle();
    profilesSummary = await admitTexasProfilesAndFinance(client, stage1.bundle);
  }

  const memberships = await loadTexasMembershipIndex(client, jurisdictionId);
  const resolveMembership = (lrlId: number, sessionCode: string, chamber?: 'house' | 'senate' | null): string | null => {
    const reg = parentRegularSession(sessionCode);
    if (chamber) {
      const exact = memberships.byLrlSessionChamber.get(`${lrlId}:${reg}:${chamber}`);
      if (exact) return exact;
    }
    return memberships.byLrlSession.get(`${lrlId}:${reg}`) ?? memberships.latestByLrl.get(lrlId) ?? null;
  };
  const resolveMembershipForVoteDate = (
    lrlId: number,
    sessionCode: string,
    chamber: 'house' | 'senate',
    occurredOn: string,
  ): string | null => {
    const windows = memberships.windowsByLrl.get(lrlId);
    if (!windows || windows.length === 0) return null;
    const reg = parentRegularSession(sessionCode);
    const inWindow = (w: TexasMembershipWindow): boolean => {
      if (!w.startsOn || !w.endsOn) return false;
      return occurredOn >= w.startsOn && occurredOn <= w.endsOn;
    };
    const exactSessionChamber = windows.find((w) => w.sessionCode === reg && w.chamber === chamber && inWindow(w));
    if (exactSessionChamber) return exactSessionChamber.membershipId;
    const exactSession = windows.find((w) => w.sessionCode === reg && inWindow(w));
    if (exactSession) return exactSession.membershipId;
    const chamberWindow = windows.find((w) => w.chamber === chamber && inWindow(w));
    if (chamberWindow) return chamberWindow.membershipId;
    const anyWindow = windows.find((w) => inWindow(w));
    return anyWindow ? anyWindow.membershipId : null;
  };

  // -------------------------------------------------------------------------
  // 2. BILLS & 90R PREFILE FULL TEXTS (48,607 historical + 2,243 90R prefiles)
  // -------------------------------------------------------------------------
  let historicalBillsUpserted = 0;
  let prefile90RBillsUpserted = 0;
  let prefile90RBillVersionsUpserted = 0;

  if (familySet.has('bills')) {
    interface RawHistBillsDoc {
      collectedAtUtc: string;
      bills: Array<{
        session: string;
        billId: string;
        chamber: string;
        authors?: string[];
        sponsors?: string[];
        lastActionDate?: string | null;
        lastAction?: string | null;
        caption?: string | null;
        historyUrl?: string | null;
        passedBothChambers?: boolean;
        disposition?: string | null;
      }>;
    }
    const histDoc = readJsonFile<RawHistBillsDoc>('bill-histories-index-86r-89r-20261225.json.gz');
    const dedupHist = new Map<string, {
      sessionId: string;
      chamberId: string | null;
      identifier: string;
      title: string;
      status: string | null;
      sourceUrl: string | null;
      latestActionAt: string | null;
      metadata: string;
    }>();
    for (const b of histDoc.bills) {
      const sessCode = b.session.trim().toUpperCase();
      const sessionId = sessionIds.get(sessCode);
      if (!sessionId) continue;
      const ident = normalizeBillIdentifier(b.billId);
      if (!ident) continue;
      const chamberId = b.chamber === 'house' ? chambers.house : b.chamber === 'senate' ? chambers.senate : null;
      const key = `${sessionId}\0${ident}`;
      dedupHist.set(key, {
        sessionId,
        chamberId,
        identifier: ident,
        title: (b.caption ?? '').trim() || ident,
        status: b.disposition ?? b.lastAction ?? null,
        sourceUrl: b.historyUrl ?? null,
        latestActionAt: parseIsoTimestampOrNull(b.lastActionDate),
        metadata: JSON.stringify({
          admissionVersion: TEXAS_CORPUS_ADMISSION_VERSION,
          session: sessCode,
          authors: b.authors ?? [],
          sponsors: b.sponsors ?? [],
          lastAction: b.lastAction ?? null,
          lastActionDate: b.lastActionDate ?? null,
          passedBothChambers: Boolean(b.passedBothChambers),
          disposition: b.disposition ?? null,
          isGamblingRelated: isTexasGamblingCaption(b.caption),
        }),
      });
    }
    const histRows = [...dedupHist.values()];
    const BILL_BATCH = 2000;
    for (let i = 0; i < histRows.length; i += BILL_BATCH) {
      const chunk = histRows.slice(i, i + BILL_BATCH);
      await client.query(
        `INSERT INTO bills(session_id, originating_chamber_id, identifier, title, status, source_url, latest_action_at, metadata)
         SELECT u.session_id, u.chamber_id, u.identifier, u.title, u.status, u.source_url, u.latest_action_at::timestamptz, u.metadata::jsonb
           FROM UNNEST($1::uuid[], $2::uuid[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[])
                AS u(session_id, chamber_id, identifier, title, status, source_url, latest_action_at, metadata)
         ON CONFLICT (session_id, identifier) DO UPDATE SET
           originating_chamber_id = COALESCE(EXCLUDED.originating_chamber_id, bills.originating_chamber_id),
           title = CASE WHEN length(EXCLUDED.title) >= length(bills.title) THEN EXCLUDED.title ELSE bills.title END,
           status = COALESCE(EXCLUDED.status, bills.status),
           source_url = COALESCE(EXCLUDED.source_url, bills.source_url),
           latest_action_at = COALESCE(EXCLUDED.latest_action_at, bills.latest_action_at),
           metadata = bills.metadata || EXCLUDED.metadata,
           updated_at = now()`,
        [
          chunk.map((r) => r.sessionId),
          chunk.map((r) => r.chamberId),
          chunk.map((r) => r.identifier),
          chunk.map((r) => r.title),
          chunk.map((r) => r.status),
          chunk.map((r) => r.sourceUrl),
          chunk.map((r) => r.latestActionAt),
          chunk.map((r) => r.metadata),
        ],
      );
      historicalBillsUpserted += chunk.length;
    }

    // 90R Prefiles + full bill texts -> bills + bill_versions
    interface RawPrefileDoc {
      collectedAtUtc: string;
      bills: Array<{
        billIdentifier: string;
        billId: string;
        stageCode?: string;
        chamber: string;
        authors?: string[];
        caption?: string | null;
        isGamblingRelated?: boolean;
        url: string;
        rawSha256: string;
        wordCount?: number;
        charCount?: number;
        text: string;
      }>;
    }
    const prefileDoc = readJsonFile<RawPrefileDoc>('90r-bill-texts-20261225.json.gz');
    const session90R = sessionIds.get('90R')!;
    const prefileDedup = new Map<string, RawPrefileDoc['bills'][number]>();
    for (const b of prefileDoc.bills) {
      const ident = normalizeBillIdentifier(b.billIdentifier || b.billId);
      if (ident) prefileDedup.set(ident, { ...b, billIdentifier: ident });
    }
    const prefileRows = [...prefileDedup.values()];
    const prefileBillIdByIdent = new Map<string, string>();
    for (let i = 0; i < prefileRows.length; i += BILL_BATCH) {
      const chunk = prefileRows.slice(i, i + BILL_BATCH);
      const res = await client.query<{ id: string; identifier: string }>(
        `INSERT INTO bills(session_id, originating_chamber_id, identifier, title, status, source_url, metadata)
         SELECT $1::uuid, u.chamber_id, u.identifier, u.title, 'prefiled', u.source_url, u.metadata::jsonb
           FROM UNNEST($2::uuid[], $3::text[], $4::text[], $5::text[], $6::text[])
                AS u(chamber_id, identifier, title, source_url, metadata)
         ON CONFLICT (session_id, identifier) DO UPDATE SET
           title = EXCLUDED.title,
           source_url = COALESCE(EXCLUDED.source_url, bills.source_url),
           metadata = bills.metadata || EXCLUDED.metadata,
           updated_at = now()
         RETURNING id::text, identifier`,
        [
          session90R,
          chunk.map((b) => (b.chamber === 'house' ? chambers.house : b.chamber === 'senate' ? chambers.senate : null)),
          chunk.map((b) => b.billIdentifier),
          chunk.map((b) => (b.caption ?? '').trim() || b.billIdentifier),
          chunk.map((b) => b.url),
          chunk.map((b) =>
            JSON.stringify({
              admissionVersion: TEXAS_CORPUS_ADMISSION_VERSION,
              session: '90R',
              authors: b.authors ?? [],
              isGamblingRelated: Boolean(b.isGamblingRelated) || isTexasGamblingCaption(b.caption),
              wordCount: b.wordCount ?? null,
              charCount: b.charCount ?? null,
              rawSha256: b.rawSha256,
            }),
          ),
        ],
      );
      for (const row of res.rows) {
        prefileBillIdByIdent.set(row.identifier, row.id);
      }
      prefile90RBillsUpserted += chunk.length;
    }

    const VER_BATCH = 250;
    const prefilePublishedAt = parseIsoTimestampOrNull(prefileDoc.collectedAtUtc);
    for (let i = 0; i < prefileRows.length; i += VER_BATCH) {
      const chunk = prefileRows.slice(i, i + VER_BATCH).filter((b) => prefileBillIdByIdent.has(b.billIdentifier));
      if (chunk.length === 0) continue;
      await client.query(
        `INSERT INTO bill_versions(bill_id, version_key, published_at, text_url, text_hash, raw_text, source_url)
         SELECT u.bill_id, u.version_key, u.published_at::timestamptz, u.text_url, u.text_hash, u.raw_text, u.source_url
           FROM UNNEST($1::uuid[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[])
                AS u(bill_id, version_key, published_at, text_url, text_hash, raw_text, source_url)
         ON CONFLICT (bill_id, version_key) DO UPDATE SET
           text_hash = EXCLUDED.text_hash,
           raw_text = EXCLUDED.raw_text,
           text_url = EXCLUDED.text_url,
           source_url = EXCLUDED.source_url`,
        [
          chunk.map((b) => prefileBillIdByIdent.get(b.billIdentifier)!),
          chunk.map((b) => (b.stageCode ?? 'I').trim() || 'I'),
          chunk.map(() => prefilePublishedAt),
          chunk.map((b) => b.url),
          chunk.map((b) => b.rawSha256),
          chunk.map((b) => b.text),
          chunk.map((b) => b.url),
        ],
      );
      prefile90RBillVersionsUpserted += chunk.length;
    }
  }

  const billIdByCompactKey = await loadTexasBillIndex(client, jurisdictionId);

  // -------------------------------------------------------------------------
  // 3. FLOOR VOTES (87R-89R Regular + 9 Special Sessions)
  // -------------------------------------------------------------------------
  let floorSourceDocumentsEnsured = 0;
  let floorVoteEventsUpserted = 0;
  let floorMemberVotesUpserted = 0;
  let floorMemberVotesLinkedToMembership = 0;
  let dissentOnlyRollsPreserved = 0;

  if (familySet.has('votes')) {
    const printedNameToLrl = buildPrintedNameToLrlMap();
    interface RawFloorVote {
      eventKey: string;
      session: string;
      chamber: 'house' | 'senate';
      occurredOn: string;
      recordNumber: number | null;
      billIdentifier: string | null;
      questionKind?: string;
      isPassage?: boolean;
      passed?: boolean | null;
      motionText?: string;
      printedYeas?: number | null;
      printedNays?: number | null;
      printedPresentNotVoting?: number | null;
      namedVotesPrinted?: boolean;
      tallyVerified?: boolean;
      dissentOnlyPrinted?: boolean;
      yeas?: string[];
      nays?: string[];
      presentNotVoting?: string[];
      absentExcused?: string[];
      absent?: string[];
      sourceUrl: string;
      sourceSha256: string;
    }
    const REGULAR_SHARDS = [
      'votes/87r-house-votes.json.gz',
      'votes/87r-senate-votes.json.gz',
      'votes/88r-house-votes.json.gz',
      'votes/88r-senate-votes.json.gz',
      'votes/89r-house-votes.json.gz',
      'votes/89r-senate-votes.json.gz',
    ] as const;

    const allFloorVotes: Array<{ vote: RawFloorVote; fetchedAt: string }> = [];
    for (const shard of REGULAR_SHARDS) {
      const doc = readJsonFile<{ apiFetchedAtUtc?: string; votes: RawFloorVote[] }>(shard);
      const fetchedAt = parseIsoTimestampOrNull(doc.apiFetchedAtUtc) ?? '2026-12-25T02:34:55.000Z';
      for (const vote of doc.votes ?? []) {
        allFloorVotes.push({ vote, fetchedAt });
      }
    }
    const specialDoc = readJsonFile<{ collectedAtUtc?: string; floorVotes: RawFloorVote[] }>(
      'special-sessions-votes-87-89-20261225.json.gz',
    );
    const specialFetchedAt = parseIsoTimestampOrNull(specialDoc.collectedAtUtc) ?? '2026-12-25T14:20:30.000Z';
    for (const vote of specialDoc.floorVotes ?? []) {
      allFloorVotes.push({ vote, fetchedAt: specialFetchedAt });
    }

    const selectedFloor = options.maxFloorVotes !== undefined
      ? allFloorVotes.slice(0, Math.max(0, options.maxFloorVotes))
      : allFloorVotes;

    // Ensure journal source documents
    const docInputs: SourceDocInput[] = [];
    for (const { vote, fetchedAt } of selectedFloor) {
      const sessionId = sessionIds.get(vote.session.trim().toUpperCase()) ?? null;
      const chamberId = vote.chamber === 'house' ? chambers.house : chambers.senate;
      docInputs.push({
        sessionId,
        chamberId,
        sourceKind: 'texas_floor_journal',
        sourceUrl: vote.sourceUrl,
        fetchedAt,
        contentSha256: validSha256OrFallback(vote.sourceSha256, `tx-floor:${vote.sourceUrl}`),
        metadata: {
          admissionVersion: TEXAS_CORPUS_ADMISSION_VERSION,
          session: vote.session,
          chamber: vote.chamber,
        },
      });
    }
    const sourceDocMap = await ensureSourceDocumentsBatch(client, jurisdictionId, docInputs);
    floorSourceDocumentsEnsured = sourceDocMap.size;

    // Deduplicate events by (session_id, chamber_id, external_key)
    const eventDedup = new Map<string, {
      sessionId: string;
      chamberId: string;
      billId: string | null;
      sourceDocId: string;
      externalKey: string;
      voteKind: 'passage' | 'amendment' | 'motion' | 'procedural' | 'other';
      motionText: string;
      occurredOn: string;
      yeaCount: number;
      nayCount: number;
      otherCount: number;
      passed: boolean | null;
      isPassage: boolean;
      metadata: string;
      vote: RawFloorVote;
    }>();
    for (const { vote } of selectedFloor) {
      const sessCode = vote.session.trim().toUpperCase();
      const sessionId = sessionIds.get(sessCode);
      if (!sessionId) continue;
      const chamberId = vote.chamber === 'house' ? chambers.house : chambers.senate;
      const sha = validSha256OrFallback(vote.sourceSha256, `tx-floor:${vote.sourceUrl}`);
      const sourceDocId = sourceDocMap.get(`${vote.sourceUrl}\0${sha}`);
      if (!sourceDocId) continue;
      const billKey = compactBillKey(sessCode, vote.billIdentifier);
      const billId = billKey ? billIdByCompactKey.get(billKey) ?? null : null;
      const isPassage = Boolean(vote.isPassage);
      const yeaCount = Math.max(0, vote.printedYeas ?? vote.yeas?.length ?? 0);
      const nayCount = Math.max(0, vote.printedNays ?? vote.nays?.length ?? 0);
      const otherCount = Math.max(
        0,
        vote.printedPresentNotVoting ??
          ((vote.presentNotVoting?.length ?? 0) + (vote.absentExcused?.length ?? 0) + (vote.absent?.length ?? 0)),
      );
      const key = `${sessionId}\0${chamberId}\0${vote.eventKey}`;
      if (vote.dissentOnlyPrinted) dissentOnlyRollsPreserved += 1;
      eventDedup.set(key, {
        sessionId,
        chamberId,
        billId,
        sourceDocId,
        externalKey: vote.eventKey,
        voteKind: mapFloorVoteKind(vote.questionKind, isPassage),
        motionText: (vote.motionText ?? '').trim() || `${sessCode} ${vote.chamber} record vote ${vote.recordNumber ?? ''}`.trim(),
        occurredOn: vote.occurredOn,
        yeaCount,
        nayCount,
        otherCount,
        passed: vote.passed ?? null,
        isPassage,
        metadata: JSON.stringify({
          admissionVersion: TEXAS_CORPUS_ADMISSION_VERSION,
          session: sessCode,
          chamber: vote.chamber,
          recordNumber: vote.recordNumber,
          billIdentifier: vote.billIdentifier,
          questionKind: vote.questionKind ?? null,
          namedVotesPrinted: Boolean(vote.namedVotesPrinted),
          tallyVerified: Boolean(vote.tallyVerified),
          dissentOnlyPrinted: Boolean(vote.dissentOnlyPrinted),
        }),
        vote,
      });
    }

    const eventRows = [...eventDedup.values()];
    const eventIdByKey = new Map<string, string>();
    const EV_BATCH = 1000;
    for (let i = 0; i < eventRows.length; i += EV_BATCH) {
      const chunk = eventRows.slice(i, i + EV_BATCH);
      const res = await client.query<{ id: string; session_id: string; chamber_id: string; external_key: string }>(
        `INSERT INTO vote_events(
           session_id, chamber_id, bill_id, source_document_id, external_key,
           vote_kind, motion_text, occurred_on, yea_count, nay_count, other_count,
           passed, is_passage, metadata
         )
         SELECT u.session_id, u.chamber_id, u.bill_id, u.source_doc_id, u.external_key,
                u.vote_kind, u.motion_text, u.occurred_on::date, u.yea_count, u.nay_count, u.other_count,
                u.passed, u.is_passage, u.metadata::jsonb
           FROM UNNEST(
             $1::uuid[], $2::uuid[], $3::uuid[], $4::uuid[], $5::text[],
             $6::text[], $7::text[], $8::text[], $9::int[], $10::int[], $11::int[],
             $12::boolean[], $13::boolean[], $14::text[]
           ) AS u(
             session_id, chamber_id, bill_id, source_doc_id, external_key,
             vote_kind, motion_text, occurred_on, yea_count, nay_count, other_count,
             passed, is_passage, metadata
           )
         ON CONFLICT (session_id, chamber_id, external_key) DO UPDATE SET
           bill_id = COALESCE(EXCLUDED.bill_id, vote_events.bill_id),
           yea_count = EXCLUDED.yea_count,
           nay_count = EXCLUDED.nay_count,
           other_count = EXCLUDED.other_count,
           metadata = vote_events.metadata || EXCLUDED.metadata
         RETURNING id::text, session_id::text, chamber_id::text, external_key`,
        [
          chunk.map((r) => r.sessionId),
          chunk.map((r) => r.chamberId),
          chunk.map((r) => r.billId),
          chunk.map((r) => r.sourceDocId),
          chunk.map((r) => r.externalKey),
          chunk.map((r) => r.voteKind),
          chunk.map((r) => r.motionText),
          chunk.map((r) => r.occurredOn),
          chunk.map((r) => r.yeaCount),
          chunk.map((r) => r.nayCount),
          chunk.map((r) => r.otherCount),
          chunk.map((r) => r.passed),
          chunk.map((r) => r.isPassage),
          chunk.map((r) => r.metadata),
        ],
      );
      for (const r of res.rows) {
        eventIdByKey.set(`${r.session_id}\0${r.chamber_id}\0${r.external_key}`, r.id);
      }
      floorVoteEventsUpserted += chunk.length;
    }

    // Batch-insert individual floor member_votes (zero fabrication on dissent-only rolls!)
    const MV_BATCH = 5000;
    let mvBuf: Array<{
      eventId: string;
      membershipId: string | null;
      sourceName: string;
      normName: string;
      choice: 'yea' | 'nay' | 'other';
      ordinal: number;
      metadata: string;
    }> = [];
    const flushMemberVotes = async (isFloor: boolean) => {
      if (mvBuf.length === 0) return;
      await client.query(
        `INSERT INTO member_votes(vote_event_id, membership_id, source_member_name, normalized_member_name, choice, source_ordinal, metadata)
         SELECT u.event_id, u.membership_id, u.source_name, u.norm_name, u.choice, u.ordinal, u.metadata::jsonb
           FROM UNNEST($1::uuid[], $2::uuid[], $3::text[], $4::text[], $5::text[], $6::int[], $7::text[])
                AS u(event_id, membership_id, source_name, norm_name, choice, ordinal, metadata)
         ON CONFLICT (vote_event_id, normalized_member_name) DO UPDATE SET
           membership_id = EXCLUDED.membership_id,
           choice = EXCLUDED.choice,
           metadata = member_votes.metadata || EXCLUDED.metadata`,
        [
          mvBuf.map((m) => m.eventId),
          mvBuf.map((m) => m.membershipId),
          mvBuf.map((m) => m.sourceName),
          mvBuf.map((m) => m.normName),
          mvBuf.map((m) => m.choice),
          mvBuf.map((m) => m.ordinal),
          mvBuf.map((m) => m.metadata),
        ],
      );
      if (isFloor) {
        floorMemberVotesUpserted += mvBuf.length;
        floorMemberVotesLinkedToMembership += mvBuf.filter((m) => m.membershipId !== null).length;
      }
      mvBuf = [];
    };

    for (const ev of eventRows) {
      const v = ev.vote;
      if (!v.namedVotesPrinted) continue;
      const eventId = eventIdByKey.get(`${ev.sessionId}\0${ev.chamberId}\0${ev.externalKey}`);
      if (!eventId) continue;
      const regSess = parentRegularSession(v.session);
      const shardPrefix = `${regSess}:${v.chamber}`.toUpperCase();
      const seenNorm = new Set<string>();
      let ordinal = 1;
      const groups: Array<[string[] | undefined, 'yea' | 'nay' | 'other', string]> = [
        [v.yeas, 'yea', 'yea'],
        [v.nays, 'nay', 'nay'],
        [v.presentNotVoting, 'other', 'present_not_voting'],
        [v.absentExcused, 'other', 'absent_excused'],
        [v.absent, 'other', 'absent'],
      ];
      for (const [names, choice, rawKind] of groups) {
        if (!Array.isArray(names)) continue;
        for (const rawName of names) {
          const trimmed = rawName.trim();
          if (!trimmed) continue;
          const normName = normalizeTexasName(trimmed);
          if (!normName || seenNorm.has(normName)) continue;
          seenNorm.add(normName);
          const lrlId = printedNameToLrl.get(`${shardPrefix}\0${trimmed.toLowerCase()}`) ?? null;
          const membershipId =
            lrlId !== null ? resolveMembershipForVoteDate(lrlId, v.session, v.chamber, v.occurredOn) : null;
          mvBuf.push({
            eventId,
            membershipId,
            sourceName: trimmed,
            normName,
            choice,
            ordinal: ordinal++,
            metadata: JSON.stringify({
              rawChoice: rawKind,
              lrlMemberId: lrlId,
              dissentOnlyPrinted: Boolean(v.dissentOnlyPrinted),
            }),
          });
          if (mvBuf.length >= MV_BATCH) {
            await flushMemberVotes(true);
          }
        }
      }
    }
    await flushMemberVotes(true);
  }

  // -------------------------------------------------------------------------
  // 4. COMMITTEE VOTES (87R-89R Verified Non-Quarantined Committee Roll Calls)
  // -------------------------------------------------------------------------
  let committeeSourceDocumentsEnsured = 0;
  let committeeVoteEventsUpserted = 0;
  let committeeQuarantinedSkipped = 0;
  let committeeMemberVotesUpserted = 0;
  let committeeMemberVotesLinkedToMembership = 0;
  let committeeAnonymousTallyOnlyRolls = 0;

  if (familySet.has('committee_votes')) {
    interface RawCmteFile {
      session: string;
      chamber: string;
      committeeCode: string;
      committeeName: string;
      date: string;
      url: string;
      sha256: string;
    }
    interface RawCmteVote {
      session: string;
      chamber: string;
      committeeCode: string;
      committeeName: string;
      date: string;
      seq: number;
      billId: string | null;
      outcome: string | null;
      motion: string;
      printedTally?: { ayes?: number; nays?: number; pnv?: number; absent?: number };
      tallyVerified?: boolean;
      hasNamedBallots?: boolean;
      uniqueMemberChoices?: boolean;
      quarantined?: boolean;
      quarantineReason?: string | null;
      sourcePath?: string;
      ballots?: Array<{ n?: string; v: string; id?: number | null }>;
    }
    const cmteDoc = readJsonFile<{ generatedAtUtc?: string; files: RawCmteFile[]; votes: RawCmteVote[] }>(
      'committee-votes-87r-89r-20261225.json.gz',
    );
    const cmteFetchedAt = parseIsoTimestampOrNull(cmteDoc.generatedAtUtc) ?? '2026-12-25T04:38:11.000Z';
    const fileByPath = new Map<string, RawCmteFile>();
    for (const f of cmteDoc.files) {
      const relPath = f.url.replace(/^https?:\/\/capitol\.texas\.gov\//i, '').toLowerCase();
      fileByPath.set(relPath, f);
    }

    const admittedCmteVotes: RawCmteVote[] = [];
    for (const v of cmteDoc.votes) {
      if (v.quarantined === true || v.tallyVerified === false || v.uniqueMemberChoices === false) {
        committeeQuarantinedSkipped += 1;
        continue;
      }
      if (v.hasNamedBallots && Array.isArray(v.ballots)) {
        const seenIds = new Set<number>();
        let dup = false;
        for (const b of v.ballots) {
          if (typeof b.id === 'number') {
            if (seenIds.has(b.id)) {
              dup = true;
              break;
            }
            seenIds.add(b.id);
          }
        }
        if (dup) {
          committeeQuarantinedSkipped += 1;
          continue;
        }
      }
      admittedCmteVotes.push(v);
    }
    const selectedCmte = options.maxCommitteeVotes !== undefined
      ? admittedCmteVotes.slice(0, Math.max(0, options.maxCommitteeVotes))
      : admittedCmteVotes;

    const cmteDocInputs: SourceDocInput[] = [];
    for (const v of selectedCmte) {
      const resolved = resolveCommitteeSessionAndBill(v.session, v.date, v.billId);
      const rel = (v.sourcePath ?? '').replace(/^\/+/, '');
      const f = fileByPath.get(rel.toLowerCase());
      const sourceUrl = f?.url ?? (rel ? `https://capitol.texas.gov/${rel}` : 'https://capitol.texas.gov/');
      const sha = validSha256OrFallback(f?.sha256, `tx-cmte-doc:${sourceUrl}`);
      const sessId = sessionIds.get(resolved.sessionCode) ?? null;
      const chId = v.chamber.toLowerCase() === 'senate' ? chambers.senate : chambers.house;
      cmteDocInputs.push({
        sessionId: sessId,
        chamberId: chId,
        sourceKind: 'texas_committee_minutes',
        sourceUrl,
        fetchedAt: cmteFetchedAt,
        contentSha256: sha,
        metadata: {
          admissionVersion: TEXAS_CORPUS_ADMISSION_VERSION,
          session: resolved.sessionCode,
          chamber: v.chamber,
          committeeCode: v.committeeCode,
          committeeName: v.committeeName,
        },
      });
    }
    const cmteSourceDocMap = await ensureSourceDocumentsBatch(client, jurisdictionId, cmteDocInputs);
    committeeSourceDocumentsEnsured = cmteSourceDocMap.size;

    const cmteEventDedup = new Map<string, {
      sessionId: string;
      chamberId: string;
      billId: string | null;
      sourceDocId: string;
      externalKey: string;
      motionText: string;
      occurredOn: string;
      yeaCount: number;
      nayCount: number;
      otherCount: number;
      passed: boolean | null;
      metadata: string;
      vote: RawCmteVote;
    }>();
    for (const v of selectedCmte) {
      const resolved = resolveCommitteeSessionAndBill(v.session, v.date, v.billId);
      const sessCode = resolved.sessionCode;
      const sessionId = sessionIds.get(sessCode);
      if (!sessionId) continue;
      const chamber: 'house' | 'senate' = v.chamber.toLowerCase() === 'senate' ? 'senate' : 'house';
      const chamberId = chambers[chamber];
      const rel = (v.sourcePath ?? '').replace(/^\/+/, '');
      const f = fileByPath.get(rel.toLowerCase());
      const sourceUrl = f?.url ?? (rel ? `https://capitol.texas.gov/${rel}` : 'https://capitol.texas.gov/');
      const sha = validSha256OrFallback(f?.sha256, `tx-cmte-doc:${sourceUrl}`);
      const sourceDocId = cmteSourceDocMap.get(`${sourceUrl}\0${sha}`);
      if (!sourceDocId) continue;
      const meetingStem = extractTexasCommitteeMeetingStem(v.sourcePath, v.committeeCode, v.date);
      const externalKey = `cmte:${sessCode}:${meetingStem}:${v.seq}`;
      const billKey = compactBillKey(sessCode, resolved.billIdentifier);
      const billId = billKey ? billIdByCompactKey.get(billKey) ?? null : null;
      const yeas = Math.max(0, v.printedTally?.ayes ?? 0);
      const nays = Math.max(0, v.printedTally?.nays ?? 0);
      const other = Math.max(0, (v.printedTally?.pnv ?? 0) + (v.printedTally?.absent ?? 0));
      const outcomeLower = (v.outcome ?? '').toLowerCase();
      const passed =
        outcomeLower.includes('fail') ||
        outcomeLower.includes('not adopted') ||
        outcomeLower.includes('defeated') ||
        outcomeLower.includes('lost')
          ? false
          : outcomeLower.includes('prevail') ||
              outcomeLower.includes('carried') ||
              outcomeLower.includes('carry') ||
              outcomeLower.includes('favor') ||
              outcomeLower.includes('adopt') ||
              outcomeLower.includes('pass') ||
              outcomeLower.includes('report')
            ? true
            : null;
      if (!v.hasNamedBallots) committeeAnonymousTallyOnlyRolls += 1;
      const dedupKey = `${sessionId}\0${chamberId}\0${externalKey}`;
      if (cmteEventDedup.has(dedupKey)) {
        throw new Error(`Texas committee vote external_key collision on ${externalKey} (${v.sourcePath ?? 'no-path'})`);
      }
      cmteEventDedup.set(dedupKey, {
        sessionId,
        chamberId,
        billId,
        sourceDocId,
        externalKey,
        motionText: `${v.committeeName}: ${(v.motion ?? '').trim() || v.outcome || 'Committee roll call'}`,
        occurredOn: v.date,
        yeaCount: yeas,
        nayCount: nays,
        otherCount: other,
        passed,
        metadata: JSON.stringify({
          admissionVersion: TEXAS_CORPUS_ADMISSION_VERSION,
          venue: 'committee',
          committeeCode: v.committeeCode,
          committeeName: v.committeeName,
          meetingStem,
          billIdentifier: resolved.billIdentifier,
          outcome: v.outcome,
          hasNamedBallots: Boolean(v.hasNamedBallots),
          tallyVerified: Boolean(v.tallyVerified),
        }),
        vote: v,
      });
    }

    const cmteEventRows = [...cmteEventDedup.values()];
    if (cmteEventRows.length !== selectedCmte.length) {
      throw new Error(
        `Texas committee vote event reconciliation failed: expected ${selectedCmte.length} events, prepared ${cmteEventRows.length}`,
      );
    }
    const cmteEventIdByKey = new Map<string, string>();
    const EV_BATCH = 1000;
    for (let i = 0; i < cmteEventRows.length; i += EV_BATCH) {
      const chunk = cmteEventRows.slice(i, i + EV_BATCH);
      const res = await client.query<{ id: string; session_id: string; chamber_id: string; external_key: string }>(
        `INSERT INTO vote_events(
           session_id, chamber_id, bill_id, source_document_id, external_key,
           vote_kind, motion_text, occurred_on, yea_count, nay_count, other_count,
           passed, is_passage, metadata
         )
         SELECT u.session_id, u.chamber_id, u.bill_id, u.source_doc_id, u.external_key,
                'motion', u.motion_text, u.occurred_on::date, u.yea_count, u.nay_count, u.other_count,
                u.passed, false, u.metadata::jsonb
           FROM UNNEST(
             $1::uuid[], $2::uuid[], $3::uuid[], $4::uuid[], $5::text[],
             $6::text[], $7::text[], $8::int[], $9::int[], $10::int[], $11::boolean[], $12::text[]
           ) AS u(
             session_id, chamber_id, bill_id, source_doc_id, external_key,
             motion_text, occurred_on, yea_count, nay_count, other_count, passed, metadata
           )
         ON CONFLICT (session_id, chamber_id, external_key) DO UPDATE SET
           bill_id = EXCLUDED.bill_id,
           passed = EXCLUDED.passed,
           metadata = vote_events.metadata || EXCLUDED.metadata
         RETURNING id::text, session_id::text, chamber_id::text, external_key`,
        [
          chunk.map((r) => r.sessionId),
          chunk.map((r) => r.chamberId),
          chunk.map((r) => r.billId),
          chunk.map((r) => r.sourceDocId),
          chunk.map((r) => r.externalKey),
          chunk.map((r) => r.motionText),
          chunk.map((r) => r.occurredOn),
          chunk.map((r) => r.yeaCount),
          chunk.map((r) => r.nayCount),
          chunk.map((r) => r.otherCount),
          chunk.map((r) => r.passed),
          chunk.map((r) => r.metadata),
        ],
      );
      for (const r of res.rows) {
        cmteEventIdByKey.set(`${r.session_id}\0${r.chamber_id}\0${r.external_key}`, r.id);
      }
      committeeVoteEventsUpserted += chunk.length;
    }

    const MV_BATCH = 5000;
    let cmvBuf: Array<{
      eventId: string;
      membershipId: string | null;
      sourceName: string;
      normName: string;
      choice: 'yea' | 'nay' | 'other';
      ordinal: number;
      metadata: string;
    }> = [];
    const flushCmteVotes = async () => {
      if (cmvBuf.length === 0) return;
      await client.query(
        `INSERT INTO member_votes(vote_event_id, membership_id, source_member_name, normalized_member_name, choice, source_ordinal, metadata)
         SELECT u.event_id, u.membership_id, u.source_name, u.norm_name, u.choice, u.ordinal, u.metadata::jsonb
           FROM UNNEST($1::uuid[], $2::uuid[], $3::text[], $4::text[], $5::text[], $6::int[], $7::text[])
                AS u(event_id, membership_id, source_name, norm_name, choice, ordinal, metadata)
         ON CONFLICT (vote_event_id, normalized_member_name) DO UPDATE SET
           membership_id = EXCLUDED.membership_id,
           choice = EXCLUDED.choice,
           metadata = member_votes.metadata || EXCLUDED.metadata`,
        [
          cmvBuf.map((m) => m.eventId),
          cmvBuf.map((m) => m.membershipId),
          cmvBuf.map((m) => m.sourceName),
          cmvBuf.map((m) => m.normName),
          cmvBuf.map((m) => m.choice),
          cmvBuf.map((m) => m.ordinal),
          cmvBuf.map((m) => m.metadata),
        ],
      );
      committeeMemberVotesUpserted += cmvBuf.length;
      committeeMemberVotesLinkedToMembership += cmvBuf.filter((m) => m.membershipId !== null).length;
      cmvBuf = [];
    };

    let expectedCommitteeNamedBallots = 0;
    for (const ev of cmteEventRows) {
      const v = ev.vote;
      if (!v.hasNamedBallots || !Array.isArray(v.ballots) || v.ballots.length === 0) continue;
      const eventId = cmteEventIdByKey.get(`${ev.sessionId}\0${ev.chamberId}\0${ev.externalKey}`);
      if (!eventId) continue;
      const chamber: 'house' | 'senate' = v.chamber.toLowerCase() === 'senate' ? 'senate' : 'house';
      const seenNorm = new Set<string>();
      let ordinal = 1;
      for (const b of v.ballots) {
        const rawName = (b.n ?? (b.id ? `tx-lrl:${b.id}` : '')).trim();
        if (!rawName) continue;
        const normName = normalizeTexasName(rawName);
        if (!normName || seenNorm.has(normName)) continue;
        seenNorm.add(normName);
        expectedCommitteeNamedBallots += 1;
        const vLower = (b.v ?? '').toLowerCase();
        const choice: 'yea' | 'nay' | 'other' =
          vLower === 'aye' || vLower === 'yea' ? 'yea' : vLower === 'nay' || vLower === 'no' ? 'nay' : 'other';
        const membershipId =
          typeof b.id === 'number' ? resolveMembershipForVoteDate(b.id, v.session, chamber, v.date) : null;
        cmvBuf.push({
          eventId,
          membershipId,
          sourceName: rawName,
          normName,
          choice,
          ordinal: ordinal++,
          metadata: JSON.stringify({ rawChoice: b.v, lrlMemberId: b.id ?? null, venue: 'committee' }),
        });
        if (cmvBuf.length >= MV_BATCH) {
          await flushCmteVotes();
        }
      }
    }
    await flushCmteVotes();
    if (committeeMemberVotesUpserted !== expectedCommitteeNamedBallots) {
      throw new Error(
        `Texas committee ballot reconciliation failed: expected ${expectedCommitteeNamedBallots} ballots, upserted ${committeeMemberVotesUpserted}`,
      );
    }
  }

  // -------------------------------------------------------------------------
  // 5. NON-FINANCE EVIDENCE ITEMS (Lobbying, Scorecards, 89R Committees,
  //    Official Websites, Member Media/Campaigns, Witness-List Catalog)
  // -------------------------------------------------------------------------
  let tecLobbyingInserted = 0;
  let scorecardsInserted = 0;
  let committeeAssignmentsInserted = 0;
  let officialWebsitesInserted = 0;
  let memberMediaInserted = 0;
  let witnessListsInserted = 0;
  let skippedAlreadyPresent = 0;

  if (familySet.has('evidence')) {
    // Load existing texasEvidenceKey set for exact idempotency
    const existingRes = await client.query<{ k: string }>(
      `SELECT ei.metadata->>'texasEvidenceKey' AS k
         FROM evidence_items ei
         JOIN source_documents sd ON sd.id = ei.source_document_id
        WHERE sd.jurisdiction_id = $1
          AND ei.metadata ? 'texasEvidenceKey'`,
      [jurisdictionId],
    );
    const existingKeys = new Set(existingRes.rows.map((r) => r.k));

    interface PendingEvidenceRow {
      texasEvidenceKey: string;
      bucket: 'lobbying' | 'scorecard' | 'committee' | 'website' | 'media' | 'witness';
      sourceDoc: SourceDocInput;
      billId: string | null;
      membershipId: string | null;
      evidenceKind: 'direct_statement' | 'related_statement' | 'fact' | 'context' | 'inference';
      stance: 'supports' | 'opposes' | 'mixed' | 'neutral' | 'unclear' | null;
      claim: string;
      excerpt: string | null;
      publishedAt: string | null;
      sourceQuality: 'official' | 'member_primary' | 'reputable_secondary' | 'other' | 'unknown';
      relevance: 'direct' | 'high' | 'medium' | 'low';
      freshness: 'current' | 'recent' | 'stale' | 'unknown';
      extractionMethod: string;
      metadata: Record<string, unknown>;
    }
    const pending: PendingEvidenceRow[] = [];
    const seenPendingKeys = new Set<string>();
    const enqueue = (row: PendingEvidenceRow) => {
      if (existingKeys.has(row.texasEvidenceKey) || seenPendingKeys.has(row.texasEvidenceKey)) {
        skippedAlreadyPresent += 1;
        return;
      }
      seenPendingKeys.add(row.texasEvidenceKey);
      pending.push(row);
    };

    // 5a. TEC Lobbying (2021-2026)
    interface RawLobbyDoc {
      collectedAtUtc: string;
      source: { url: string; archiveSha256: string };
      members: Array<{
        targetKey: string;
        lrlMemberId: number | null;
        fullName: string;
        totalLobbyRecipientItems: number;
        totalLobbyRecipientAmount: number;
        gamblingRelatedItems: number;
        gamblingRelatedAmount: number;
        topClients?: Array<{ client: string; items?: number; amount?: number }>;
        gamblingClients?: Array<{ client: string; items?: number; amount?: number }>;
      }>;
    }
    const lobbyDoc = readJsonFile<RawLobbyDoc>('tec-lobbying-2021-2026-20261225.json');
    const lobbyFetchedAt = parseIsoTimestampOrNull(lobbyDoc.collectedAtUtc) ?? '2026-12-25T15:15:14.000Z';
    const lobbySourceDoc: SourceDocInput = {
      sessionId: sessionIds.get('89R')!,
      chamberId: null,
      sourceKind: 'texas_tec_lobbying',
      sourceUrl: lobbyDoc.source.url,
      fetchedAt: lobbyFetchedAt,
      contentSha256: validSha256OrFallback(lobbyDoc.source.archiveSha256, 'tx-tec-lobbying'),
      metadata: { admissionVersion: TEXAS_CORPUS_ADMISSION_VERSION, years: '2021-2026' },
    };
    for (const m of lobbyDoc.members) {
      if (!m.lrlMemberId || m.totalLobbyRecipientItems <= 0) continue;
      const membershipId = resolveMembership(m.lrlMemberId, '89R', null);
      if (!membershipId) continue;
      const topClientList = (m.topClients ?? []).slice(0, 5).map((c) => c.client).join(', ');
      enqueue({
        texasEvidenceKey: `tx:tec-lobby:${m.targetKey}`,
        bucket: 'lobbying',
        sourceDoc: lobbySourceDoc,
        billId: null,
        membershipId,
        evidenceKind: 'context',
        stance: null,
        claim: `TEC lobby activity (2021-2026): ${m.totalLobbyRecipientItems} recipient records ($${m.totalLobbyRecipientAmount.toFixed(2)})${m.gamblingRelatedItems > 0 ? `, including ${m.gamblingRelatedItems} gambling-sector items ($${m.gamblingRelatedAmount.toFixed(2)})` : ''}`,
        excerpt: topClientList ? `Top clients: ${topClientList}` : null,
        publishedAt: null, // Conservative: use fetchedAt unless per-filing received date is materialized
        sourceQuality: 'official',
        relevance: m.gamblingRelatedItems > 0 ? 'high' : 'medium',
        freshness: 'recent',
        extractionMethod: 'texas_tec_lobbying_csv_bulk_v1',
        metadata: {
          texasEvidenceKey: `tx:tec-lobby:${m.targetKey}`,
          lrlMemberId: m.lrlMemberId,
          totalLobbyRecipientItems: m.totalLobbyRecipientItems,
          totalLobbyRecipientAmount: m.totalLobbyRecipientAmount,
          gamblingRelatedItems: m.gamblingRelatedItems,
          gamblingRelatedAmount: m.gamblingRelatedAmount,
          gamblingClients: m.gamblingClients ?? [],
        },
      });
    }

    // 5b. Scorecards (87R-89R) — uses verified `source.publishedOn` when available!
    interface RawScorecardsDoc {
      collectedAtUtc: string;
      sources: Array<{
        key: string;
        organization: string;
        session: string;
        chamber: string;
        articleUrl: string;
        datasetUrl: string;
        sha256: string;
        fetchedAtUtc: string;
        publishedOn?: string | null;
        publishedDateBasis?: string | null;
      }>;
      entries: Array<{
        scorecardKey: string;
        organization: string;
        session: string;
        chamber: string;
        memberName: string;
        lrlMemberId: number | null;
        metric: string;
        scoreNumeric: number | null;
        scoreRaw: string | null;
        sourceUrl: string;
      }>;
    }
    const scDoc = readJsonFile<RawScorecardsDoc>('scorecards-88r-89r-20261225.json');
    const scSourceByKey = new Map(scDoc.sources.map((s) => [s.key, s]));
    for (const entry of scDoc.entries) {
      if (!entry.lrlMemberId) continue;
      const src = scSourceByKey.get(entry.scorecardKey);
      const chamber: 'house' | 'senate' | null =
        entry.chamber === 'house' ? 'house' : entry.chamber === 'senate' ? 'senate' : null;
      const membershipId = resolveMembership(entry.lrlMemberId, entry.session, chamber);
      if (!membershipId) continue;
      const fetchedAt = parseIsoTimestampOrNull(src?.fetchedAtUtc ?? scDoc.collectedAtUtc) ?? '2026-12-25T04:36:26.000Z';
      const publishedAt = parseIsoTimestampOrNull(src?.publishedOn);
      const sourceUrl = src?.datasetUrl || entry.sourceUrl || src?.articleUrl || 'https://capitol.texas.gov/';
      const sha = validSha256OrFallback(src?.sha256, `tx-scorecard:${entry.scorecardKey}:${sourceUrl}`);
      const sessId = sessionIds.get(entry.session.trim().toUpperCase()) ?? null;
      enqueue({
        texasEvidenceKey: `tx:scorecard:${entry.scorecardKey}:${entry.lrlMemberId}`,
        bucket: 'scorecard',
        sourceDoc: {
          sessionId: sessId,
          chamberId: chamber ? chambers[chamber] : null,
          sourceKind: 'texas_scorecard',
          sourceUrl,
          fetchedAt,
          contentSha256: sha,
          metadata: {
            admissionVersion: TEXAS_CORPUS_ADMISSION_VERSION,
            scorecardKey: entry.scorecardKey,
            organization: entry.organization,
            session: entry.session,
            publishedOn: src?.publishedOn ?? null,
            publishedDateBasis: src?.publishedDateBasis ?? null,
          },
        },
        billId: null,
        membershipId,
        evidenceKind: 'context',
        stance: null,
        claim: `${entry.organization} (${entry.session} ${entry.metric}): ${entry.scoreRaw ?? entry.scoreNumeric ?? 'recorded'}`,
        excerpt: `Scorecard ${entry.scorecardKey} for ${entry.memberName}`,
        publishedAt,
        sourceQuality: 'reputable_secondary',
        relevance: 'medium',
        freshness: 'recent',
        extractionMethod: 'texas_scorecards_verified_v2',
        metadata: {
          texasEvidenceKey: `tx:scorecard:${entry.scorecardKey}:${entry.lrlMemberId}`,
          scorecardKey: entry.scorecardKey,
          organization: entry.organization,
          session: entry.session,
          metric: entry.metric,
          scoreNumeric: entry.scoreNumeric,
          scoreRaw: entry.scoreRaw,
          publishedDateBasis: src?.publishedDateBasis ?? null,
        },
      });
    }

    // 5c. 89R Committee Assignments (official TLO `appointmentDate`)
    interface RawCommitteeRosterDoc {
      collectedAtUtc: string;
      committees: Array<{
        session: string;
        chamber: 'house' | 'senate';
        committeeCode: string;
        committeeName: string;
        appointmentDate: string | null;
        sourceUrl: string;
        sourceSha256: string;
        fetchedAtUtc: string;
      }>;
    }
    const cmteRosterDoc = readJsonFile<RawCommitteeRosterDoc>('89r-committee-rosters-20261225.json');
    const cmteMetaByCode = new Map(cmteRosterDoc.committees.map((c) => [c.committeeCode, c]));
    const crosswalkDoc = readJsonFile<{
      members: Array<{
        lrlMemberId: number;
        fullName: string;
        committees89R?: Array<{ code?: string; name?: string; committeeCode?: string; committeeName?: string; role?: string }>;
      }>;
    }>('identity-crosswalk-20261225.json');
    for (const m of crosswalkDoc.members) {
      for (const c of m.committees89R ?? []) {
        const code = c.code ?? c.committeeCode ?? '';
        const name = c.name ?? c.committeeName ?? '';
        if (!code || !name) continue;
        const meta = cmteMetaByCode.get(code);
        const chamber: 'house' | 'senate' | null = meta?.chamber ?? null;
        const membershipId = resolveMembership(m.lrlMemberId, '89R', chamber);
        if (!membershipId) continue;
        const fetchedAt = parseIsoTimestampOrNull(meta?.fetchedAtUtc ?? cmteRosterDoc.collectedAtUtc) ?? '2026-12-25T02:36:37.000Z';
        const publishedAt = parseIsoTimestampOrNull(meta?.appointmentDate);
        const sourceUrl = meta?.sourceUrl ?? `https://capitol.texas.gov/Committees/MembershipCmte.aspx?LegSess=89R&CmteCode=${code}`;
        const sha = validSha256OrFallback(meta?.sourceSha256, `tx-cmte-roster:${code}`);
        enqueue({
          texasEvidenceKey: `tx:committee-role-89r:${code}:${m.lrlMemberId}`,
          bucket: 'committee',
          sourceDoc: {
            sessionId: sessionIds.get('89R')!,
            chamberId: chamber ? chambers[chamber] : null,
            sourceKind: 'texas_committee_assignment',
            sourceUrl,
            fetchedAt,
            contentSha256: sha,
            metadata: {
              admissionVersion: TEXAS_CORPUS_ADMISSION_VERSION,
              session: '89R',
              committeeCode: code,
              committeeName: name,
              appointmentDate: meta?.appointmentDate ?? null,
            },
          },
          billId: null,
          membershipId,
          evidenceKind: 'fact',
          stance: null,
          claim: `89R Committee assignment: ${name} (${c.role ?? 'member'})`,
          excerpt: `Committee ${code} · appointed ${meta?.appointmentDate ?? '89R'}`,
          publishedAt,
          sourceQuality: 'official',
          relevance: 'medium',
          freshness: 'current',
          extractionMethod: 'texas_tlo_committee_roster_v1',
          metadata: {
            texasEvidenceKey: `tx:committee-role-89r:${code}:${m.lrlMemberId}`,
            session: '89R',
            committeeCode: code,
            committeeName: name,
            role: c.role ?? 'member',
            appointmentDate: meta?.appointmentDate ?? null,
          },
        });
      }
    }

    // 5d. Official Member Websites
    interface RawWebsitesDoc {
      collectedAtUtc: string;
      members: Array<{
        chamber: 'house' | 'senate';
        district: number;
        name: string;
        officialPageUrl: string;
        officialPageSha256: string;
        biographyExcerpt?: string | null;
        fetchedAtUtc?: string;
      }>;
    }
    const webDoc = readJsonFile<RawWebsitesDoc>('official-member-websites-20261225.json');
    const rosterDoc = readJsonFile<{
      seats: Array<{ seatId: string; chamber: 'house' | 'senate'; district: number; lrlMemberId: number | null; vacant?: boolean }>;
    }>('90r-elected-roster-20261225.json');
    const lrlBySeatKey = new Map<string, number>();
    for (const s of rosterDoc.seats) {
      if (!s.vacant && typeof s.lrlMemberId === 'number') {
        lrlBySeatKey.set(`${s.chamber}:${s.district}`, s.lrlMemberId);
      }
    }
    // Also map 89R crosswalk seats for retiring 89R members whose official page was captured
    const crosswalkSeatsDoc = readJsonFile<{
      members: Array<{ lrlMemberId: number; sessionSeats?: Record<string, string> }>;
    }>('identity-crosswalk-20261225.json');
    for (const m of crosswalkSeatsDoc.members) {
      const seat89 = m.sessionSeats?.['89R'];
      if (seat89 && !lrlBySeatKey.has(seat89)) {
        lrlBySeatKey.set(seat89, m.lrlMemberId);
      }
    }
    for (const w of webDoc.members) {
      const lrlId = lrlBySeatKey.get(`${w.chamber}:${w.district}`);
      if (!lrlId || !w.officialPageUrl) continue;
      const membershipId = resolveMembership(lrlId, '89R', w.chamber);
      if (!membershipId) continue;
      const fetchedAt = parseIsoTimestampOrNull(w.fetchedAtUtc ?? webDoc.collectedAtUtc) ?? '2026-12-25T19:23:43.000Z';
      enqueue({
        texasEvidenceKey: `tx:official-site:${w.chamber}:${w.district}:${lrlId}`,
        bucket: 'website',
        sourceDoc: {
          sessionId: sessionIds.get('89R')!,
          chamberId: chambers[w.chamber],
          sourceKind: 'texas_official_website',
          sourceUrl: w.officialPageUrl,
          fetchedAt,
          contentSha256: validSha256OrFallback(w.officialPageSha256, `tx-official-site:${w.officialPageUrl}`),
          metadata: {
            admissionVersion: TEXAS_CORPUS_ADMISSION_VERSION,
            chamber: w.chamber,
            district: w.district,
            lrlMemberId: lrlId,
          },
        },
        billId: null,
        membershipId,
        evidenceKind: 'context',
        stance: null,
        claim: `Official Texas Legislature member page for ${w.name} (${w.chamber === 'house' ? 'HD' : 'SD'}-${w.district})`,
        excerpt: w.biographyExcerpt ? w.biographyExcerpt.slice(0, 600) : null,
        publishedAt: null, // Official member pages are live mutable pages; use fetchedAt conservatively
        sourceQuality: 'official',
        relevance: 'medium',
        freshness: 'current',
        extractionMethod: 'texas_official_website_capture_v1',
        metadata: {
          texasEvidenceKey: `tx:official-site:${w.chamber}:${w.district}:${lrlId}`,
          chamber: w.chamber,
          district: w.district,
          lrlMemberId: lrlId,
        },
      });
    }

    // 5e. Verified Campaign Page Captures, Official Senate Press Releases (274), & House Official Media/Newsletters
    interface RawMediaDoc {
      collectedAtUtc: string;
      houseOfficialMediaAndNewsletters?: Array<{
        district: number;
        name: string;
        mediaUrl?: string;
        newslettersUrl?: string;
        mediaItems?: Array<{ url: string; title?: string; date?: string | null }>;
        newsletterItems?: Array<{ url: string; title?: string; date?: string | null }>;
        mediaSha256?: string;
        newslettersSha256?: string;
      }>;
      seatProfiles90R: Array<{
        seatId: string;
        chamber: 'house' | 'senate';
        district: number;
        electedMemberName: string | null;
        vacant?: boolean;
        lrlMemberId: number | null;
        verifiedCampaignPageCaptures?: Array<{
          url: string;
          sha256: string;
          title?: string | null;
          excerpt?: string | null;
          fetchedAtUtc?: string;
        }>;
      }>;
    }
    const mediaDoc = readJsonFile<RawMediaDoc>('member-media-and-campaigns-20261225.json');
    const mediaFetchedAt = parseIsoTimestampOrNull(mediaDoc.collectedAtUtc) ?? '2026-12-25T04:40:08.000Z';

    // Official Senate press releases from official-member-websites-20261225.json
    const webDocWithPress = readJsonFile<{
      collectedAtUtc: string;
      members: Array<{
        chamber: 'house' | 'senate';
        district: number;
        name: string;
        officialPageUrl: string;
        officialPageSha256: string;
        fetchedAtUtc?: string;
        pressReleases?: Array<{ date?: string | null; title?: string; url?: string }>;
      }>;
    }>('official-member-websites-20261225.json');
    for (const w of webDocWithPress.members) {
      if (!w.pressReleases || w.pressReleases.length === 0) continue;
      const lrlId = lrlBySeatKey.get(`${w.chamber}:${w.district}`);
      if (!lrlId) continue;
      const membershipId = resolveMembership(lrlId, '89R', w.chamber);
      if (!membershipId) continue;
      const fetchedAt = parseIsoTimestampOrNull(w.fetchedAtUtc ?? webDocWithPress.collectedAtUtc) ?? '2026-12-25T19:23:43.000Z';
      for (const pr of w.pressReleases) {
        if (!pr.url) continue;
        enqueue({
          texasEvidenceKey: `tx:senate-press:${w.district}:${pr.url}`,
          bucket: 'media',
          sourceDoc: {
            sessionId: sessionIds.get('89R')!,
            chamberId: chambers[w.chamber],
            sourceKind: 'texas_member_media',
            sourceUrl: pr.url,
            fetchedAt,
            contentSha256: validSha256OrFallback(w.officialPageSha256, `tx-senate-press:${pr.url}`),
            metadata: {
              admissionVersion: TEXAS_CORPUS_ADMISSION_VERSION,
              chamber: w.chamber,
              district: w.district,
              lrlMemberId: lrlId,
              subtype: 'official_senate_press_release',
              listedOnOfficialPageUrl: w.officialPageUrl,
            },
          },
          billId: null,
          membershipId,
          evidenceKind: 'related_statement',
          stance: null,
          claim: `${w.name} official press release${pr.date ? ` (${pr.date})` : ''}: ${(pr.title ?? pr.url).slice(0, 220)}`,
          excerpt: pr.url,
          publishedAt: parseIsoTimestampOrNull(pr.date),
          sourceQuality: 'official',
          relevance: 'medium',
          freshness: 'current',
          extractionMethod: 'texas_official_senate_press_v1',
          metadata: {
            texasEvidenceKey: `tx:senate-press:${w.district}:${pr.url}`,
            lrlMemberId: lrlId,
            pressReleaseUrl: pr.url,
            pressReleaseDate: pr.date ?? null,
          },
        });
      }
    }

    // Official House media & newsletter items
    for (const hm of mediaDoc.houseOfficialMediaAndNewsletters ?? []) {
      const lrlId = lrlBySeatKey.get(`house:${hm.district}`);
      if (!lrlId) continue;
      const membershipId = resolveMembership(lrlId, '89R', 'house');
      if (!membershipId) continue;
      const groups: Array<[Array<{ url: string; title?: string; date?: string | null }> | undefined, string | undefined, string | undefined, string]> = [
        [hm.mediaItems, hm.mediaUrl, hm.mediaSha256, 'house_media'],
        [hm.newsletterItems, hm.newslettersUrl, hm.newslettersSha256, 'house_newsletter'],
      ];
      for (const [items, pageUrl, pageSha, kind] of groups) {
        if (!Array.isArray(items) || items.length === 0 || !pageUrl) continue;
        for (const item of items) {
          if (!item.url) continue;
          enqueue({
            texasEvidenceKey: `tx:house-media:${hm.district}:${item.url}`,
            bucket: 'media',
            sourceDoc: {
              sessionId: sessionIds.get('89R')!,
              chamberId: chambers.house,
              sourceKind: 'texas_member_media',
              sourceUrl: item.url,
              fetchedAt: mediaFetchedAt,
              contentSha256: validSha256OrFallback(pageSha, `tx-house-media:${item.url}`),
              metadata: {
                admissionVersion: TEXAS_CORPUS_ADMISSION_VERSION,
                chamber: 'house',
                district: hm.district,
                lrlMemberId: lrlId,
                subtype: kind,
                listedOnPageUrl: pageUrl,
              },
            },
            billId: null,
            membershipId,
            evidenceKind: 'related_statement',
            stance: null,
            claim: `${hm.name} official House ${kind === 'house_newsletter' ? 'newsletter' : 'media'}: ${(item.title ?? item.url).slice(0, 220)}`,
            excerpt: item.url,
            publishedAt: parseIsoTimestampOrNull(item.date),
            sourceQuality: 'official',
            relevance: 'medium',
            freshness: 'current',
            extractionMethod: 'texas_official_house_media_v1',
            metadata: {
              texasEvidenceKey: `tx:house-media:${hm.district}:${item.url}`,
              lrlMemberId: lrlId,
              itemUrl: item.url,
              itemDate: item.date ?? null,
              subtype: kind,
            },
          });
        }
      }
    }

    for (const sp of mediaDoc.seatProfiles90R) {
      if (sp.vacant || !sp.lrlMemberId) continue;
      const membershipId = resolveMembership(sp.lrlMemberId, '90R', sp.chamber);
      if (!membershipId) continue;
      for (const cap of sp.verifiedCampaignPageCaptures ?? []) {
        if (!cap.url || !cap.sha256) continue;
        const fetchedAt = parseIsoTimestampOrNull(cap.fetchedAtUtc ?? mediaDoc.collectedAtUtc) ?? '2026-12-25T15:15:26.000Z';
        enqueue({
          texasEvidenceKey: `tx:capture:${cap.sha256.slice(0, 16)}:${sp.seatId}`,
          bucket: 'media',
          sourceDoc: {
            sessionId: sessionIds.get('90R')!,
            chamberId: chambers[sp.chamber],
            sourceKind: 'texas_member_media',
            sourceUrl: cap.url,
            fetchedAt,
            contentSha256: validSha256OrFallback(cap.sha256, `tx-capture:${cap.url}`),
            metadata: {
              admissionVersion: TEXAS_CORPUS_ADMISSION_VERSION,
              seatId: sp.seatId,
              lrlMemberId: sp.lrlMemberId,
            },
          },
          billId: null,
          membershipId,
          evidenceKind: 'context',
          stance: null,
          claim: `Campaign/public website capture for ${sp.electedMemberName ?? sp.seatId}: ${(cap.title ?? cap.url).slice(0, 180)}`,
          excerpt: cap.excerpt ? cap.excerpt.slice(0, 600) : null,
          publishedAt: null, // Conservative: website capture available as of fetchedAt
          sourceQuality: 'member_primary',
          relevance: 'medium',
          freshness: 'current',
          extractionMethod: 'texas_campaign_capture_v1',
          metadata: {
            texasEvidenceKey: `tx:capture:${cap.sha256.slice(0, 16)}:${sp.seatId}`,
            seatId: sp.seatId,
            lrlMemberId: sp.lrlMemberId,
          },
        });
      }
    }

    // 5f. Witness Lists Catalog (bill-linked)
    interface RawWitnessCatalogDoc {
      collectedAtUtc: string;
      records: Array<{
        session: string;
        billId: string;
        originChamber?: string;
        hearingChamber?: string;
        fileName: string;
        tloUrl: string;
        ftpPath: string;
      }>;
    }
    const witManifest = readJsonFile<{ shard: { sha256: string } }>('witness-lists-catalog-manifest-87r-89r-20261225.json');
    const witDoc = readJsonFile<RawWitnessCatalogDoc>('witness-lists-catalog-87r-89r-20261225.json.gz');
    const witFetchedAt = parseIsoTimestampOrNull(witDoc.collectedAtUtc) ?? '2026-12-25T14:20:37.000Z';
    const witRecords = options.maxWitnessLists !== undefined
      ? witDoc.records.slice(0, Math.max(0, options.maxWitnessLists))
      : witDoc.records;
    // Published testimony and registration are bill context, never inferred legislator positions.
    const verifiedHearings = readJsonFile<{ hearings: Array<{
      sourceUrl: string; sourceSha256: string; fetchedAtUtc: string; session: string;
      billIdentifier: string; chamber: string; totalWitnesses: number; witnesses: unknown[];
      hearingDate: string; counts: Record<string, number>; committee: string;
    }> }>('gambling-witness-lists-87r-89r-20261225.json');
    const byWitnessUrl = new Map(verifiedHearings.hearings.map((h) => [h.sourceUrl, h]));
    const witDocBySession = new Map<string, SourceDocInput>();
    for (const r of witRecords) {
      const sessCode = r.session.trim().toUpperCase();
      const billKey = compactBillKey(sessCode, r.billId);
      const billId = billKey ? billIdByCompactKey.get(billKey) ?? null : null;
      if (!billId) continue;
      let sd = witDocBySession.get(sessCode);
      if (!sd) {
        sd = {
          sessionId: sessionIds.get(sessCode) ?? null,
          chamberId: null,
          sourceKind: 'texas_witness_list',
          sourceUrl: `https://capitol.texas.gov/tlodocs/${sessCode}/witlistbill/`,
          fetchedAt: witFetchedAt,
          contentSha256: validSha256OrFallback(witManifest.shard.sha256, `tx-witlist:${sessCode}`),
          metadata: {
            admissionVersion: TEXAS_CORPUS_ADMISSION_VERSION,
            session: sessCode,
            catalogManifestSha256: witManifest.shard.sha256,
          },
        };
        witDocBySession.set(sessCode, sd);
      }
      const hearing = byWitnessUrl.get(r.tloUrl);
      if (hearing) {
        if (hearing.session !== sessCode || hearing.billIdentifier !== r.billId.replace(/\s/g, '') ||
            hearing.chamber !== r.hearingChamber || !/^[a-f0-9]{64}$/.test(hearing.sourceSha256) ||
            !hearing.totalWitnesses || hearing.totalWitnesses !== hearing.witnesses.length) {
          throw new Error(`Invalid witness list for ${r.fileName}`);
        }
        sd = { ...sd, sourceUrl: hearing.sourceUrl, contentSha256: hearing.sourceSha256,
          fetchedAt: hearing.fetchedAtUtc };
      }
      enqueue({
        texasEvidenceKey: `tx:witness-list:${sessCode}:${r.fileName}`,
        bucket: 'witness',
        sourceDoc: sd,
        billId,
        membershipId: null,
        evidenceKind: 'context',
        stance: null,
        claim: `${sessCode} ${r.billId} official ${r.hearingChamber ?? 'committee'} hearing witness list (${r.fileName})`,
        excerpt: hearing
          ? `${hearing.committee} · ${hearing.hearingDate} · ${hearing.totalWitnesses} entries, including ${hearing.counts.registeredNotTestifying} registrations without testimony`
          : r.tloUrl,
        publishedAt: null,
        sourceQuality: 'official',
        relevance: 'medium',
        freshness: 'recent',
        extractionMethod: hearing ? 'texas_tlo_witness_list_v2' : 'texas_tlo_witness_list_catalog_v1',
        metadata: {
          texasEvidenceKey: `tx:witness-list:${sessCode}:${r.fileName}`,
          session: sessCode,
          billIdentifier: r.billId,
          hearingChamber: r.hearingChamber ?? null,
          fileName: r.fileName,
          tloUrl: r.tloUrl,
          ftpPath: r.ftpPath,
          ...(hearing ? { hearingDate: hearing.hearingDate, committee: hearing.committee,
            counts: hearing.counts, witnesses: hearing.witnesses } : {}),
        },
      });
    }

    // Persist source_documents for all pending evidence items and bulk-insert evidence_items
    const evSourceMap = await ensureSourceDocumentsBatch(
      client,
      jurisdictionId,
      pending.map((p) => p.sourceDoc),
    );
    const EI_BATCH = 1000;
    for (let i = 0; i < pending.length; i += EI_BATCH) {
      const chunk = pending.slice(i, i + EI_BATCH);
      await client.query(
        `INSERT INTO evidence_items(
           source_document_id, bill_id, membership_id, evidence_kind, stance,
           claim, excerpt, published_at, source_quality, relevance, freshness,
           extraction_method, extraction_version, metadata
         )
         SELECT u.source_doc_id, u.bill_id, u.membership_id, u.evidence_kind, u.stance,
                u.claim, u.excerpt, u.published_at::timestamptz, u.source_quality, u.relevance, u.freshness,
                u.extraction_method, $14::text, u.metadata::jsonb
           FROM UNNEST(
             $1::uuid[], $2::uuid[], $3::uuid[], $4::text[], $5::text[],
             $6::text[], $7::text[], $8::text[], $9::text[], $10::text[], $11::text[],
             $12::text[], $13::text[]
           ) AS u(
             source_doc_id, bill_id, membership_id, evidence_kind, stance,
             claim, excerpt, published_at, source_quality, relevance, freshness,
             extraction_method, metadata
           )`,
        [
          chunk.map((p) => evSourceMap.get(`${p.sourceDoc.sourceUrl}\0${p.sourceDoc.contentSha256}`)!),
          chunk.map((p) => p.billId),
          chunk.map((p) => p.membershipId),
          chunk.map((p) => p.evidenceKind),
          chunk.map((p) => p.stance),
          chunk.map((p) => p.claim),
          chunk.map((p) => p.excerpt),
          chunk.map((p) => p.publishedAt),
          chunk.map((p) => p.sourceQuality),
          chunk.map((p) => p.relevance),
          chunk.map((p) => p.freshness),
          chunk.map((p) => p.extractionMethod),
          chunk.map((p) => JSON.stringify(p.metadata)),
          TEXAS_CORPUS_ADMISSION_VERSION,
        ],
      );
      for (const p of chunk) {
        if (p.bucket === 'lobbying') tecLobbyingInserted += 1;
        else if (p.bucket === 'scorecard') scorecardsInserted += 1;
        else if (p.bucket === 'committee') committeeAssignmentsInserted += 1;
        else if (p.bucket === 'website') officialWebsitesInserted += 1;
        else if (p.bucket === 'media') memberMediaInserted += 1;
        else if (p.bucket === 'witness') witnessListsInserted += 1;
      }
    }
  }

  // -------------------------------------------------------------------------
  // 6. PRE-COMMIT RECONCILIATION AGAINST ACTUAL PERSISTED `us-tx` ROWS
  // -------------------------------------------------------------------------
  // A previous rolled-back rehearsal can leave zero-row planner statistics.
  // Autovacuum cannot see the new ballots until this transaction commits. Refresh
  // estimates before counting a full ledger so the joins do not rescan millions
  // of ballots for each membership. Keep small, bounded preview imports cheap.
  if (floorMemberVotesUpserted + committeeMemberVotesUpserted >= 100_000) {
    await client.query(`ANALYZE legislative_sessions, legislators, memberships, source_documents,
                               bills, bill_versions, vote_events, member_votes, evidence_items`);
  }
  const reconRes = await client.query<{
    legislators: number;
    memberships: number;
    seat_holds: number;
    bills: number;
    bill_versions: number;
    vote_events: number;
    member_votes: number;
    evidence_items: number;
    committee_vote_events: number;
    committee_member_votes: number;
    outside_term_member_votes: number;
  }>(
    `SELECT
       (SELECT count(*)::int FROM legislators WHERE jurisdiction_id = $1) AS legislators,
       (SELECT count(*)::int FROM memberships m JOIN legislative_sessions s ON s.id = m.session_id WHERE s.jurisdiction_id = $1) AS memberships,
       CASE WHEN to_regclass('texas_seat_holds') IS NOT NULL
            THEN (SELECT count(*)::int FROM texas_seat_holds)
            ELSE 0 END AS seat_holds,
       (SELECT count(*)::int FROM bills b JOIN legislative_sessions s ON s.id = b.session_id WHERE s.jurisdiction_id = $1) AS bills,
       (SELECT count(*)::int FROM bill_versions bv JOIN bills b ON b.id = bv.bill_id JOIN legislative_sessions s ON s.id = b.session_id WHERE s.jurisdiction_id = $1) AS bill_versions,
       (SELECT count(*)::int FROM vote_events ve JOIN legislative_sessions s ON s.id = ve.session_id WHERE s.jurisdiction_id = $1) AS vote_events,
       (SELECT count(*)::int FROM member_votes mv JOIN vote_events ve ON ve.id = mv.vote_event_id JOIN legislative_sessions s ON s.id = ve.session_id WHERE s.jurisdiction_id = $1) AS member_votes,
       (SELECT count(*)::int FROM evidence_items ei JOIN source_documents sd ON sd.id = ei.source_document_id WHERE sd.jurisdiction_id = $1) AS evidence_items,
       (SELECT count(*)::int
          FROM vote_events ve
          JOIN legislative_sessions s ON s.id = ve.session_id
          JOIN source_documents sd ON sd.id = ve.source_document_id
         WHERE s.jurisdiction_id = $1
           AND sd.source_kind = 'texas_committee_minutes') AS committee_vote_events,
       (SELECT count(*)::int
          FROM member_votes mv
          JOIN vote_events ve ON ve.id = mv.vote_event_id
          JOIN legislative_sessions s ON s.id = ve.session_id
          JOIN source_documents sd ON sd.id = ve.source_document_id
         WHERE s.jurisdiction_id = $1
           AND sd.source_kind = 'texas_committee_minutes') AS committee_member_votes,
       (SELECT count(*)::int
          FROM member_votes mv
          JOIN vote_events ve ON ve.id = mv.vote_event_id
          JOIN memberships m ON m.id = mv.membership_id
          JOIN legislators l ON l.id = m.legislator_id
         WHERE l.jurisdiction_id = $1
           AND (m.starts_on IS NULL OR m.ends_on IS NULL OR ve.occurred_on NOT BETWEEN m.starts_on AND m.ends_on)) AS outside_term_member_votes`,
    [jurisdictionId],
  );
  const rec = reconRes.rows[0];

  if (rec.outside_term_member_votes !== 0) {
    throw new Error(
      `Texas pre-commit reconciliation failed: ${rec.outside_term_member_votes} member_votes fall outside their assigned membership service window`,
    );
  }
  if (familySet.has('committee_votes')) {
    if (rec.committee_vote_events < committeeVoteEventsUpserted) {
      throw new Error(
        `Texas pre-commit reconciliation failed: upserted ${committeeVoteEventsUpserted} committee vote_events but only ${rec.committee_vote_events} persisted`,
      );
    }
    if (rec.committee_member_votes < committeeMemberVotesUpserted) {
      throw new Error(
        `Texas pre-commit reconciliation failed: upserted ${committeeMemberVotesUpserted} committee member_votes but only ${rec.committee_member_votes} persisted`,
      );
    }
  }

  return {
    admissionVersion: TEXAS_CORPUS_ADMISSION_VERSION,
    jurisdiction: TEXAS_JURISDICTION_SLUG,
    familiesExecuted,
    sessionsEnsured: sessionIds.size,
    profiles: profilesSummary,
    bills: {
      historicalBillsUpserted,
      prefile90RBillsUpserted,
      prefile90RBillVersionsUpserted,
      persistedTotalBills: rec.bills,
      persistedTotalBillVersions: rec.bill_versions,
    },
    votes: {
      floorSourceDocumentsEnsured,
      floorVoteEventsUpserted,
      floorMemberVotesUpserted,
      floorMemberVotesLinkedToMembership,
      dissentOnlyRollsPreserved,
    },
    committeeVotes: {
      committeeSourceDocumentsEnsured,
      committeeVoteEventsUpserted,
      committeeQuarantinedSkipped,
      committeeMemberVotesUpserted,
      committeeMemberVotesLinkedToMembership,
      committeeAnonymousTallyOnlyRolls,
    },
    evidence: {
      tecLobbyingInserted,
      scorecardsInserted,
      committeeAssignmentsInserted,
      officialWebsitesInserted,
      memberMediaInserted,
      witnessListsInserted,
      skippedAlreadyPresent,
    },
    reconciliation: {
      persistedLegislators: rec.legislators,
      persistedMemberships: rec.memberships,
      persistedSeatHolds: rec.seat_holds,
      persistedBills: rec.bills,
      persistedBillVersions: rec.bill_versions,
      persistedVoteEvents: rec.vote_events,
      persistedMemberVotes: rec.member_votes,
      persistedEvidenceItems: rec.evidence_items,
      outsideTermMemberVotes: rec.outside_term_member_votes,
    },
  };
}
