import type { PoolClient } from 'pg';
import { getTexasRegularSession, TEXAS_JURISDICTION_SLUG, type TexasRegularSessionCode } from './sessions';
import {
  normalizeTexasMemberName,
  resolveTexasMemberName,
  type ParsedTexasVoteEvent,
  type TexasRosterEntry,
} from './tlo-rollcall-parser';

export interface TexasVoteIngestionResult {
  jurisdiction: typeof TEXAS_JURISDICTION_SLUG;
  eventsProcessed: number;
  eventsUpserted: number;
  memberVotesUpserted: number;
  resolvedMembers: number;
  ambiguousMembers: number;
  unresolvedMembers: number;
  skippedTallyMismatch: number;
}

export interface TexasVoteIngestionOptions {
  /** Reject events whose parsed Yea/Nay names do not match the printed tally. Defaults to true. */
  requireExactTallyMatch?: boolean;
  /** Fetch timestamp recorded on canonical source_documents. */
  fetchedAt?: string;
}

async function resolveTexasSessionAndChamber(
  client: PoolClient,
  session: TexasRegularSessionCode,
  chamber: 'house' | 'senate',
): Promise<{ jurisdictionId: string; sessionId: string; chamberId: string }> {
  await client.query(
    "INSERT INTO jurisdictions(slug, name, country_code) VALUES('us-tx', 'Texas', 'US') ON CONFLICT (slug) DO NOTHING",
  );
  const jRes = await client.query<{ id: string }>(
    "SELECT id::text FROM jurisdictions WHERE slug = 'us-tx' LIMIT 1",
  );
  if (jRes.rows.length !== 1) throw new Error('Unable to resolve us-tx jurisdiction');
  const jurisdictionId = jRes.rows[0].id;

  const meta = getTexasRegularSession(session);
  await client.query(
    `INSERT INTO legislative_sessions(jurisdiction_id, slug, name, starts_on, ends_on, is_current)
     VALUES($1, $2, $3, $4, $5, false)
     ON CONFLICT (jurisdiction_id, slug) DO NOTHING`,
    [jurisdictionId, meta.slug, `${meta.legislature}th Texas Legislature, Regular Session`, meta.convenesOn, meta.adjournsOn],
  );
  const sRes = await client.query<{ id: string }>(
    'SELECT id::text FROM legislative_sessions WHERE jurisdiction_id = $1 AND slug = $2 LIMIT 1',
    [jurisdictionId, meta.slug],
  );
  if (sRes.rows.length !== 1) throw new Error(`Unable to resolve us-tx session ${session}`);

  const chamberName = chamber === 'house' ? 'Texas House of Representatives' : 'Texas Senate';
  const kind = chamber === 'house' ? 'lower' : 'upper';
  await client.query(
    'INSERT INTO chambers(jurisdiction_id, slug, name, kind) VALUES($1, $2, $3, $4) ON CONFLICT (jurisdiction_id, slug) DO NOTHING',
    [jurisdictionId, chamber, chamberName, kind],
  );
  const cRes = await client.query<{ id: string }>(
    'SELECT id::text FROM chambers WHERE jurisdiction_id = $1 AND slug = $2 LIMIT 1',
    [jurisdictionId, chamber],
  );
  if (cRes.rows.length !== 1) throw new Error(`Unable to resolve us-tx chamber ${chamber}`);

  return { jurisdictionId, sessionId: sRes.rows[0].id, chamberId: cRes.rows[0].id };
}

async function loadTexasSessionChamberRoster(
  client: PoolClient,
  sessionId: string,
  chamberId: string,
): Promise<TexasRosterEntry[]> {
  const res = await client.query<{
    membership_id: string;
    external_key: string;
    name: string;
    district: string;
  }>(`
    SELECT m.id::text AS membership_id, l.external_key, l.name, m.district
      FROM memberships m
      JOIN legislators l ON l.id = m.legislator_id
      JOIN jurisdictions j ON j.id = l.jurisdiction_id AND j.slug = 'us-tx'
     WHERE m.session_id = $1::uuid
       AND m.chamber_id = $2::uuid
  `, [sessionId, chamberId]);

  return res.rows.map((r) => {
    const norm = normalizeTexasMemberName(r.name);
    const tokens = norm.split(' ').filter(Boolean);
    const lrlMatch = /^tx-lrl:([1-9][0-9]*)$/.exec(r.external_key);
    return {
      membershipId: r.membership_id,
      lrlId: lrlMatch ? Number(lrlMatch[1]) : null,
      fullName: r.name,
      normalizedFullName: norm,
      lastName: tokens.at(-1) ?? norm,
      district: r.district,
    };
  });
}

/**
 * Canonical, idempotent, transaction-scoped Stage 1->2 ingestion for parsed
 * Texas House/Senate recorded roll calls into `source_documents`, `vote_events`,
 * and `member_votes`. Strictly isolated to `us-tx`.
 */
export async function ingestTexasVoteEvents(
  client: PoolClient,
  events: readonly ParsedTexasVoteEvent[],
  options: TexasVoteIngestionOptions = {},
): Promise<TexasVoteIngestionResult> {
  const requireExact = options.requireExactTallyMatch ?? true;
  const fetchedAt = options.fetchedAt ?? new Date().toISOString();

  await client.query("SELECT pg_advisory_xact_lock(hashtext('texas-vote-ingestion-v1'))");

  const rosterCache = new Map<string, TexasRosterEntry[]>();
  let eventsProcessed = 0;
  let eventsUpserted = 0;
  let memberVotesUpserted = 0;
  let resolvedMembers = 0;
  let ambiguousMembers = 0;
  let unresolvedMembers = 0;
  let skippedTallyMismatch = 0;

  for (const event of events) {
    eventsProcessed += 1;
    if (requireExact && !event.tallyMatchesParsedNames) {
      skippedTallyMismatch += 1;
      continue;
    }

    const { jurisdictionId, sessionId, chamberId } = await resolveTexasSessionAndChamber(
      client,
      event.session,
      event.chamber,
    );

    await client.query(
      `INSERT INTO source_documents(jurisdiction_id, session_id, chamber_id, source_kind, source_url, fetched_at, content_sha256, metadata)
       VALUES($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
       ON CONFLICT (source_url, content_sha256) DO NOTHING`,
      [
        jurisdictionId,
        sessionId,
        chamberId,
        event.chamber === 'house' ? 'texas_house_journal_vote' : 'texas_senate_journal_vote',
        event.sourceUrl,
        fetchedAt,
        event.sourceSha256,
        JSON.stringify({
          externalKey: event.externalKey,
          recordVoteNumber: event.recordVoteNumber,
          journalPage: event.journalPage,
          tallyMatchesParsedNames: event.tallyMatchesParsedNames,
        }),
      ],
    );
    const sdRes = await client.query<{ id: string; jurisdiction_id: string }>(
      'SELECT id::text, jurisdiction_id::text FROM source_documents WHERE source_url = $1 AND content_sha256 = $2 LIMIT 1',
      [event.sourceUrl, event.sourceSha256],
    );
    if (sdRes.rows.length !== 1 || sdRes.rows[0].jurisdiction_id !== jurisdictionId) {
      throw new Error(`Texas vote source document conflict: ${event.sourceUrl}`);
    }
    const sourceDocumentId = sdRes.rows[0].id;

    let billId: string | null = null;
    if (event.billIdentifier) {
      const bRes = await client.query<{ id: string }>(
        'SELECT id::text FROM bills WHERE session_id = $1::uuid AND identifier = $2 LIMIT 1',
        [sessionId, event.billIdentifier],
      );
      billId = bRes.rows[0]?.id ?? null;
    }

    const veRes = await client.query<{ id: string }>(
      `INSERT INTO vote_events(
         session_id, chamber_id, bill_id, source_document_id, external_key, vote_kind,
         motion_text, amendment_ref, occurred_on, journal_page, yea_count, nay_count,
         other_count, passed, is_passage, metadata
       ) VALUES($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16::jsonb)
       ON CONFLICT (session_id, chamber_id, external_key)
       DO UPDATE SET
         bill_id = COALESCE(vote_events.bill_id, EXCLUDED.bill_id),
         passed = COALESCE(vote_events.passed, EXCLUDED.passed),
         metadata = vote_events.metadata || EXCLUDED.metadata
       RETURNING id::text`,
      [
        sessionId,
        chamberId,
        billId,
        sourceDocumentId,
        event.externalKey,
        event.voteKind,
        event.motionText,
        event.amendmentRef,
        event.occurredOn,
        event.journalPage,
        event.yeaCount,
        event.nayCount,
        event.otherCount,
        event.passed,
        event.isPassage,
        JSON.stringify({
          measureKind: event.measureKind,
          recordVoteNumber: event.recordVoteNumber,
          readingStage: event.readingStage,
          isFinalPassage: event.isFinalPassage,
          isConstitutionalResolution: event.isConstitutionalResolution,
          requiresTwoThirds: event.requiresTwoThirds,
          tallyMatchesParsedNames: event.tallyMatchesParsedNames,
        }),
      ],
    );
    const voteEventId = veRes.rows[0].id;
    eventsUpserted += 1;

    const rosterKey = `${sessionId}:${chamberId}`;
    let roster = rosterCache.get(rosterKey);
    if (!roster) {
      roster = await loadTexasSessionChamberRoster(client, sessionId, chamberId);
      rosterCache.set(rosterKey, roster);
    }

    for (const member of event.members) {
      const resolution = resolveTexasMemberName(member.sourceMemberName, roster);
      if (resolution.status === 'resolved') resolvedMembers += 1;
      else if (resolution.status === 'ambiguous') ambiguousMembers += 1;
      else unresolvedMembers += 1;

      await client.query(
        `INSERT INTO member_votes(
           vote_event_id, membership_id, source_member_name, normalized_member_name,
           choice, source_ordinal, metadata
         ) VALUES($1, $2, $3, $4, $5, $6, $7::jsonb)
         ON CONFLICT (vote_event_id, normalized_member_name)
         DO UPDATE SET
           membership_id = COALESCE(member_votes.membership_id, EXCLUDED.membership_id),
           metadata = member_votes.metadata || EXCLUDED.metadata`,
        [
          voteEventId,
          resolution.membershipId,
          member.sourceMemberName,
          member.normalizedMemberName,
          member.choice,
          member.sourceOrdinal,
          JSON.stringify({
            rawStatus: member.rawStatus,
            resolutionStatus: resolution.status,
            ...(resolution.status === 'ambiguous' ? { candidates: resolution.candidates } : {}),
          }),
        ],
      );
      memberVotesUpserted += 1;
    }
  }

  return {
    jurisdiction: TEXAS_JURISDICTION_SLUG,
    eventsProcessed,
    eventsUpserted,
    memberVotesUpserted,
    resolvedMembers,
    ambiguousMembers,
    unresolvedMembers,
    skippedTallyMismatch,
  };
}
