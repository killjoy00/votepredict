import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import { getTexasRegularSession, TEXAS_JURISDICTION_SLUG, type TexasRegularSessionCode } from './sessions';

export type TexasPublicEvidenceStream =
  | 'texas_legislator_website'
  | 'texas_campaign_website'
  | 'texas_media_interview'
  | 'texas_press_release'
  | 'texas_gambling_position';

export interface TexasPublicEvidenceInput {
  lrlId?: number | null;
  session: TexasRegularSessionCode;
  billIdentifier?: string | null;
  stream: TexasPublicEvidenceStream;
  evidenceKind: 'direct_statement' | 'related_statement' | 'fact' | 'context';
  stance: 'supports' | 'opposes' | 'mixed' | 'neutral' | 'unclear' | null;
  claim: string;
  excerpt?: string | null;
  topic?: string | null;
  sourceQuality: 'official' | 'member_primary' | 'reputable_secondary' | 'other';
  publishedAt?: string | null;
  fetchedAt: string;
  sourceUrl: string;
  contentSha256: string;
}

export interface TexasPublicEvidenceAdmissionSummary {
  jurisdiction: typeof TEXAS_JURISDICTION_SLUG;
  inserted: number;
  reused: number;
  unresolvedMembers: number;
}

const SHA256_RE = /^[a-f0-9]{64}$/;

export function validateTexasPublicEvidenceInput(item: TexasPublicEvidenceInput): void {
  getTexasRegularSession(item.session);
  if (!item.claim.trim()) throw new Error('Texas public evidence claim is required');
  if (!/^https?:\/\//.test(item.sourceUrl)) throw new Error(`Invalid Texas evidence URL: ${item.sourceUrl}`);
  if (!SHA256_RE.test(item.contentSha256)) throw new Error(`Invalid Texas evidence SHA-256 for ${item.sourceUrl}`);
  if (!Number.isFinite(Date.parse(item.fetchedAt))) throw new Error(`Invalid fetchedAt timestamp: ${item.fetchedAt}`);
  if (item.publishedAt && !Number.isFinite(Date.parse(item.publishedAt))) {
    throw new Error(`Invalid publishedAt timestamp: ${item.publishedAt}`);
  }
}

export function texasPublicEvidenceIngestionKey(item: TexasPublicEvidenceInput): string {
  const payload = [
    TEXAS_JURISDICTION_SLUG,
    item.session,
    item.stream,
    item.lrlId ?? 'bill-level',
    item.billIdentifier ?? 'no-bill',
    item.sourceUrl,
    item.contentSha256,
    item.claim.trim().toLowerCase(),
  ].join('|');
  return `tx-ev:${createHash('sha256').update(payload).digest('hex').slice(0, 32)}`;
}

/**
 * Canonical, idempotent, strictly `us-tx` durable public-evidence ingestion
 * covering Texas legislator/campaign websites, media interviews, press releases,
 * and gambling policy records. All newly ingested items default to
 * `mechanicallyActionable: false` until separately promoted in Stage 3.
 */
export async function admitTexasPublicEvidence(
  client: PoolClient,
  items: readonly TexasPublicEvidenceInput[],
): Promise<TexasPublicEvidenceAdmissionSummary> {
  for (const item of items) validateTexasPublicEvidenceInput(item);
  await client.query("SELECT pg_advisory_xact_lock(hashtext('texas-public-evidence-v1'))");

  await client.query(
    "INSERT INTO jurisdictions(slug, name, country_code) VALUES('us-tx', 'Texas', 'US') ON CONFLICT (slug) DO NOTHING",
  );
  const jRes = await client.query<{ id: string }>(
    "SELECT id::text FROM jurisdictions WHERE slug = 'us-tx' LIMIT 1",
  );
  const jurisdictionId = jRes.rows[0].id;

  let inserted = 0;
  let reused = 0;
  let unresolvedMembers = 0;

  for (const item of items) {
    const meta = getTexasRegularSession(item.session);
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
    const sessionId = sRes.rows[0].id;

    let membershipId: string | null = null;
    if (item.lrlId) {
      const mRes = await client.query<{ id: string }>(
        `SELECT m.id::text
           FROM memberships m
           JOIN legislators l ON l.id = m.legislator_id AND l.jurisdiction_id = $1
          WHERE l.external_key = $2
          ORDER BY CASE WHEN m.session_id = $3 THEN 0 ELSE 1 END, m.created_at DESC
          LIMIT 1`,
        [jurisdictionId, `tx-lrl:${item.lrlId}`, sessionId],
      );
      membershipId = mRes.rows[0]?.id ?? null;
      if (!membershipId) unresolvedMembers += 1;
    }

    let billId: string | null = null;
    if (item.billIdentifier) {
      const bRes = await client.query<{ id: string }>(
        'SELECT id::text FROM bills WHERE session_id = $1 AND identifier = $2 LIMIT 1',
        [sessionId, item.billIdentifier],
      );
      billId = bRes.rows[0]?.id ?? null;
    }

    await client.query(
      `INSERT INTO source_documents(jurisdiction_id, session_id, chamber_id, source_kind, source_url, fetched_at, content_sha256, metadata)
       VALUES($1, $2, NULL, $3, $4, $5, $6, $7::jsonb)
       ON CONFLICT (source_url, content_sha256) DO NOTHING`,
      [
        jurisdictionId,
        sessionId,
        item.stream,
        item.sourceUrl,
        item.fetchedAt,
        item.contentSha256,
        JSON.stringify({ jurisdiction: TEXAS_JURISDICTION_SLUG, stream: item.stream, topic: item.topic ?? null }),
      ],
    );
    const sdRes = await client.query<{ id: string; jurisdiction_id: string }>(
      'SELECT id::text, jurisdiction_id::text FROM source_documents WHERE source_url = $1 AND content_sha256 = $2 LIMIT 1',
      [item.sourceUrl, item.contentSha256],
    );
    if (sdRes.rows.length !== 1 || sdRes.rows[0].jurisdiction_id !== jurisdictionId) {
      throw new Error(`Texas source document cross-state conflict: ${item.sourceUrl}`);
    }
    const sourceDocumentId = sdRes.rows[0].id;
    const ingestionKey = texasPublicEvidenceIngestionKey(item);

    const existingRes = await client.query<{ id: string }>(
      "SELECT id::text FROM evidence_items WHERE source_document_id = $1 AND metadata->>'ingestionKey' = $2 LIMIT 1",
      [sourceDocumentId, ingestionKey],
    );
    if (existingRes.rows.length > 0) {
      reused += 1;
      continue;
    }

    await client.query(
      `INSERT INTO evidence_items(
         source_document_id, bill_id, membership_id, evidence_kind, stance, claim, excerpt,
         published_at, source_quality, relevance, freshness, extraction_method, extraction_version, confidence, metadata
       ) VALUES($1, $2, $3, $4, $5, $6, $7, $8, $9, 'medium', 'current', 'texas_public_evidence_v1', 'v1', NULL, $10::jsonb)`,
      [
        sourceDocumentId,
        billId,
        membershipId,
        item.evidenceKind,
        item.stance,
        item.claim.trim(),
        item.excerpt ?? null,
        item.publishedAt ?? null,
        item.sourceQuality,
        JSON.stringify({
          ingestionKey,
          stream: item.stream,
          topic: item.topic ?? null,
          contextOnly: item.evidenceKind === 'context',
          mechanicallyActionable: false,
        }),
      ],
    );
    inserted += 1;
  }

  return {
    jurisdiction: TEXAS_JURISDICTION_SLUG,
    inserted,
    reused,
    unresolvedMembers,
  };
}
