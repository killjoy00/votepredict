import { assertForecastExecutionAllowed } from '@/operations/release-readiness';
import { retainedTargetTextAsOf, retainRuntimeBillText, type RetainedTargetText } from './runtime-bill-text';
import { recordRequiredCaptureAttempts } from '../operations/forecast-capture-observability';
import { createHash } from 'node:crypto';
import { ordinaryMinnesotaPassageRule } from './minnesota-rules';
import type { PoolClient } from 'pg';
import { extractDeterministicBillFeatures, retrieveHistoricalAnalogues, type BillFeatureIdentity, type HistoricalAnalogueCandidate } from '@/features/bills';
import { pool } from '@/lib/db';
import { fetchRevisorBill, fetchRevisorBillVersion, type RevisorBillMetadata, type RevisorBillVersionMetadata } from '@/sources/minnesota/revisor';
import { MINNESOTA_HOUSE_SUPPORTED_SESSIONS } from '@/sources/minnesota/sessions';
import { simulateChamber, type ChamberSimulation, type PassageRule } from './chamber';
import { estimateMemberProbability, type RateEvidence } from './member-model';
import {
  DECAY180_MEMBER_HISTORY_HALF_LIFE_DAYS,
  MEMBER_MODEL_SHADOW_KIND,
  resolveServingMemberModelConfig,
  type ServingMemberModelConfig,
  type ServingMemberModelVersion,
} from './member-model-serving';

const MAX_PREFILTER_EVENTS = 30;
const MAX_ANALOGUES = 10;
const REVISOR_CONCURRENCY = 4;

export type RuntimeResearchMode = 'quick' | 'deep';

export type ForecastRuntimeSubject = {
  kind: 'bill';
  billId: string;
  identifier: string;
  title: string;
  sessionId: string;
  sessionSlug: string;
  sourceUrl?: string | null;
  companionIdentifier?: string | null;
} | {
  kind: 'proposal';
  proposalId: string;
  title: string;
  text: string;
  sessionId: string;
  sessionSlug: string;
};

export interface ForecastRuntimeRequest {
  forecastId: string;
  chamberId: string;
  chamberSlug: string;
  chamberName: string;
  subject: ForecastRuntimeSubject;
  researchMode: RuntimeResearchMode;
  asOf?: string;
}

export interface ForecastRuntimeMember {
  membershipId: string;
  legislatorId: string;
  memberName: string;
  party: string;
  district: string;
  yesProbability?: number;
  cannotPredictReason?: string;
  evidenceQuality: 'strong' | 'moderate' | 'limited';
  uncertainty?: number;
  support: {
    global: number;
    party: number;
    member: number;
    analogue: number;
  };
  analogue?: {
    identifier: string;
    voteEventId: string;
    occurredOn: string;
    score: number;
    memberChoice: 'yea' | 'nay';
    reasons: string[];
  };
  strongestReason: string;
  researched: boolean;
}

export interface ForecastRuntimeAnalogue {
  voteEventId: string;
  billId: string;
  identifier: string;
  title: string;
  chamber: string;
  occurredOn: string;
  score: number;
  similarity: number;
  relationship?: string;
  reasons: string[];
  yeaCount: number;
  nayCount: number;
  passed: boolean | null;
}

export interface ForecastRuntimeResult {
  forecastId: string;
  revisionId: string;
  revisionNumber: number;
  researchMode: RuntimeResearchMode;
  modelVersion: ServingMemberModelVersion;
  asOf: string;
  chamber: {
    id: string;
    slug: string;
    name: string;
    activeMembers: number;
    passageRule: PassageRule;
    requiredYes: number;
    passageProbability?: number;
    expectedYes?: number;
    yesLow?: number;
    yesHigh?: number;
  };
  supportState: 'supported' | 'partial';
  members: ForecastRuntimeMember[];
  analogues: ForecastRuntimeAnalogue[];
  diagnostics: {
    prefilteredEvents: number;
    safeCandidateEvents: number;
    selectedAnalogues: number;
    directAnalogueMembers: number;
    cannotPredictMembers: number;
  };
}

export class ForecastRuntimeError extends Error {
  constructor(readonly code: 'SOURCE_NOT_READY' | 'NO_SAFE_ANALOGUES' | 'NO_MEMBER_ANALOGUE_SUPPORT' | 'NO_ACTIVE_MEMBERS', message: string) {
    super(message);
  }
}

type ActiveMemberRow = {
  membership_id: string;
  legislator_id: string;
  member_name: string;
  party: string;
  district: string;
};

type HistoricalSupportRow = {
  legislator_id: string;
  party: string;
  yes: number;
  total: number;
  decay180_yes: number;
  decay180_total: number;
};

type CandidateEventRow = {
  vote_event_id: string;
  bill_id: string;
  identifier: string;
  title: string;
  session_slug: string;
  chamber_slug: string;
  occurred_on: string;
  yea_count: number;
  nay_count: number;
  passed: boolean | null;
  companion_identifier: string | null;
  lexical_hits: number;
};

type DatedVersionRow = {
  id: string;
  version_key: string;
  published_at: string;
  raw_text: string;
  text_url: string | null;
  retained?: RetainedTargetText;
};

type AnalogueVoteRow = {
  vote_event_id: string;
  legislator_id: string;
  party: string;
  choice: 'yea' | 'nay';
};

type RuntimeTargetVersion = {
  retained?: RetainedTargetText;
  billVersionId?: string;
  id: string;
  versionKey: string;
  publishedAt: string;
  text: string;
  companionIdentifier?: string;
};

type MemberModelShadow = {
  kind: typeof MEMBER_MODEL_SHADOW_KIND;
  modelVersion: ServingMemberModelVersion;
  memberHistoryHalfLifeDays: number | null;
  yesProbability: number | null;
  cannotPredictReason: string | null;
  servingModelVersion: ServingMemberModelVersion;
  relationshipToServing: 'rollback-baseline' | 'promotion-candidate';
  servesTraffic: false;
  outcomeUseAtCapture: 'none';
  capturedAt: string;
};

function toCount(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function sessionForSlug(slug: string) {
  const session = MINNESOTA_HOUSE_SUPPORTED_SESSIONS.find((candidate) => candidate.slug === slug);
  if (!session) throw new Error(`Unsupported Minnesota session slug: ${slug}`);
  return session;
}

function rateEvidence(yes: number, total: number): RateEvidence {
  return { yes, total };
}

function qualityForSupport(memberSupport: number, analogueSupport: number): ForecastRuntimeMember['evidenceQuality'] {
  if (memberSupport >= 20 && analogueSupport >= 1) return 'strong';
  if (memberSupport >= 5 || analogueSupport >= 0.5) return 'moderate';
  return 'limited';
}

function persistedEvidenceQuality(quality: ForecastRuntimeMember['evidenceQuality']): 'high' | 'medium' | 'low' {
  if (quality === 'strong') return 'high';
  if (quality === 'moderate') return 'medium';
  return 'low';
}

function uncertainty(probability: number | undefined): number | undefined {
  if (probability === undefined) return undefined;
  return 1 - Math.abs(probability - 0.5) * 2;
}

function candidateTokens(identity: BillFeatureIdentity): string[] {
  const candidates = [
    ...identity.features.titleTokens,
    ...identity.features.policyAreas,
    ...identity.features.actionTypes,
    ...identity.features.keywords.slice(0, 12),
  ].map((token) => token.toLowerCase().trim())
    .filter((token) => token.length >= 4 && !/^\d+$/.test(token));
  return [...new Set(candidates)].slice(0, 18);
}

async function mapWithConcurrency<T, R>(items: readonly T[], limit: number, mapper: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await mapper(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
  return results;
}

async function persistRevisorVersion(billId: string, version: RevisorBillVersionMetadata & { text: string; textSha256: string }, observedTitle?: string): Promise<DatedVersionRow> {
  const client=await pool.connect();
  try {
  await client.query('BEGIN');
  const result = await client.query<DatedVersionRow>(`
    INSERT INTO bill_versions (bill_id, version_key, published_at, text_url, text_hash, raw_text, source_url)
    VALUES ($1, $2, $3::date, $4, $5, $6, $4)
    ON CONFLICT (bill_id, version_key) DO UPDATE SET
      published_at = EXCLUDED.published_at,
      text_url = EXCLUDED.text_url,
      text_hash = EXCLUDED.text_hash,
      raw_text = EXCLUDED.raw_text,
      source_url = EXCLUDED.source_url
    RETURNING id, version_key, published_at::text, raw_text, text_url`, [
    billId,
    version.versionKey,
    version.postedOn,
    version.textUrl,
    version.textSha256,
    version.text,
  ]);
  const row=result.rows[0];
  row.retained=await retainRuntimeBillText(client,{billId,billVersionId:row.id,versionKey:row.version_key,sourceUrl:version.textUrl,claimedPublishedAt:row.published_at,observedAt:new Date().toISOString(),text:row.raw_text,title:observedTitle});
  await client.query('COMMIT');
  return row;
  } catch(error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
}

async function existingDatedVersionAsOf(billId: string, occurredOn: string): Promise<DatedVersionRow | undefined> {
  const result = await pool.query<DatedVersionRow>(`
    SELECT id, version_key, published_at::text, raw_text, text_url
      FROM bill_versions
     WHERE bill_id = $1
       AND published_at IS NOT NULL
       AND published_at <= $2::date
       AND raw_text IS NOT NULL
       AND length(raw_text) >= 100
     ORDER BY published_at DESC, created_at DESC
     LIMIT 1`, [billId, occurredOn]);
  return result.rows[0];
}

async function targetVersionFromDatabase(billId: string, asOf: string): Promise<RuntimeTargetVersion | undefined> {
  const retained=await retainedTargetTextAsOf(pool,billId,asOf);
  return retained ? {...retained,retained} : undefined;
}

async function ensureTargetBillVersion(subject: Extract<ForecastRuntimeSubject, { kind: 'bill' }>, asOf: string, allowLive: boolean): Promise<RuntimeTargetVersion> {
  const session = sessionForSlug(subject.sessionSlug);
  try {
    if (!allowLive) throw new Error('Historical requests use retained observations only');
    const metadata = await fetchRevisorBill(session.sessionKey, subject.identifier, false);
    const current = metadata.versions.find((version) => metadata.currentVersion && version.versionKey === metadata.currentVersion)
      ?? metadata.versions.at(-1);
    if (current) {
      const fetched = await fetchRevisorBillVersion(current);
      const persisted = await persistRevisorVersion(subject.billId, fetched, subject.title);
      return {
        id: persisted.retained!.id,
        billVersionId: persisted.id,
        retained: persisted.retained,
        versionKey: persisted.version_key,
        publishedAt: persisted.published_at,
        text: persisted.raw_text,
        companionIdentifier: metadata.companionIdentifier,
      };
    }
  } catch {
    // A current target may still be forecastable from the stored current text. Historical analogue
    // candidates never use this undated fallback; they require a dated version as of their vote.
  }

  const stored = await targetVersionFromDatabase(subject.billId, asOf);
  if (!stored || (!allowLive && !stored.retained?.title)) throw new ForecastRuntimeError('SOURCE_NOT_READY', 'The selected bill does not have usable official text yet.');
  return { ...stored, companionIdentifier: subject.companionIdentifier ?? undefined };
}

async function loadActiveMembers(sessionId: string, chamberId: string, asOfDate: string): Promise<ActiveMemberRow[]> {
  const result = await pool.query<ActiveMemberRow>(`
    SELECT m.id AS membership_id,
           m.legislator_id,
           l.name AS member_name,
           COALESCE(NULLIF(btrim(m.party), ''), 'UNKNOWN') AS party,
           m.district
      FROM memberships m
      JOIN legislators l ON l.id = m.legislator_id
      JOIN legislative_sessions s ON s.id=m.session_id AND s.jurisdiction_id=l.jurisdiction_id
      JOIN chambers c ON c.id=m.chamber_id AND c.jurisdiction_id=s.jurisdiction_id
      JOIN jurisdictions j ON j.id=s.jurisdiction_id AND j.slug='us-mn'
     WHERE m.session_id = $1
       AND m.chamber_id = $2
       AND (m.starts_on IS NULL OR m.starts_on <= $3::date)
       AND (m.ends_on IS NULL OR m.ends_on >= $3::date)
     ORDER BY m.district, l.name`, [sessionId, chamberId, asOfDate]);
  return result.rows;
}

async function loadHistoricalSupport(asOfDate: string, chamberId: string): Promise<{
  global: RateEvidence;
  parties: Map<string, RateEvidence>;
  legacyMembers: Map<string, RateEvidence>;
  decay180Members: Map<string, RateEvidence>;
}> {
  const result = await pool.query<HistoricalSupportRow>(`
    SELECT m.legislator_id,
           COALESCE(NULLIF(btrim(m.party), ''), 'UNKNOWN') AS party,
           sum(CASE WHEN mv.choice = 'yea' THEN 1 ELSE 0 END)::double precision AS yes,
           count(*)::double precision AS total,
           sum(
             CASE WHEN mv.choice = 'yea' THEN
               power(2.0, -(($1::date - ve.occurred_on::date)::double precision / $3::double precision))
             ELSE 0 END
           )::double precision AS decay180_yes,
           sum(
             power(2.0, -(($1::date - ve.occurred_on::date)::double precision / $3::double precision))
           )::double precision AS decay180_total
      FROM member_votes mv
      JOIN vote_events ve ON ve.id = mv.vote_event_id
      JOIN memberships m ON m.id = mv.membership_id AND m.session_id=ve.session_id AND m.chamber_id=ve.chamber_id
      JOIN legislative_sessions s ON s.id=ve.session_id
      JOIN chambers c ON c.id=ve.chamber_id AND c.jurisdiction_id=s.jurisdiction_id
      JOIN legislators l ON l.id=m.legislator_id AND l.jurisdiction_id=s.jurisdiction_id
      JOIN jurisdictions j ON j.id=s.jurisdiction_id AND j.slug='us-mn'
     WHERE ve.is_passage = true
       AND ve.occurred_on < $1::date
       AND ve.chamber_id = $2
       AND mv.choice IN ('yea', 'nay')
     GROUP BY m.legislator_id, COALESCE(NULLIF(btrim(m.party), ''), 'UNKNOWN')`, [
    asOfDate,
    chamberId,
    DECAY180_MEMBER_HISTORY_HALF_LIFE_DAYS,
  ]);

  const parties = new Map<string, RateEvidence>();
  const legacyMembers = new Map<string, RateEvidence>();
  const decay180Members = new Map<string, RateEvidence>();
  let globalYes = 0;
  let globalTotal = 0;
  for (const row of result.rows) {
    const yes = toCount(row.yes);
    const total = toCount(row.total);
    const decay180Yes = toCount(row.decay180_yes);
    const decay180Total = toCount(row.decay180_total);
    globalYes += yes;
    globalTotal += total;
    const party = parties.get(row.party) ?? rateEvidence(0, 0);
    party.yes += yes;
    party.total += total;
    parties.set(row.party, party);
    legacyMembers.set(row.legislator_id, rateEvidence(yes, total));
    decay180Members.set(row.legislator_id, rateEvidence(decay180Yes, decay180Total));
  }
  return { global: rateEvidence(globalYes, globalTotal), parties, legacyMembers, decay180Members };
}

async function prefilterCandidateEvents(tokens: string[], asOfDate: string, targetBillId?: string, companionIdentifier?: string): Promise<CandidateEventRow[]> {
  const result = await pool.query<CandidateEventRow>(`
    SELECT ve.id AS vote_event_id,
           b.id AS bill_id,
           b.identifier,
           b.title,
           s.slug AS session_slug,
           c.slug AS chamber_slug,
           ve.occurred_on::text,
           ve.yea_count,
           ve.nay_count,
           ve.passed,
           b.metadata #>> '{revisor,companionIdentifier}' AS companion_identifier,
           lexical.hits::int AS lexical_hits
      FROM vote_events ve
      JOIN bills b ON b.id = ve.bill_id AND b.session_id=ve.session_id
      JOIN legislative_sessions s ON s.id = ve.session_id
      JOIN chambers c ON c.id = ve.chamber_id AND c.jurisdiction_id=s.jurisdiction_id
      JOIN jurisdictions j ON j.id=s.jurisdiction_id AND j.slug='us-mn'
      CROSS JOIN LATERAL (
        SELECT count(*) AS hits
          FROM unnest($2::text[]) token
         WHERE lower(b.title) LIKE '%' || token || '%'
      ) lexical
     WHERE ve.is_passage = true
       AND ve.occurred_on < $1::date
       AND (
         lexical.hits > 0
         OR ($3::uuid IS NOT NULL AND b.id = $3::uuid)
         OR ($4::text IS NOT NULL AND b.identifier = $4::text)
       )
     ORDER BY CASE WHEN $3::uuid IS NOT NULL AND b.id = $3::uuid THEN 3
                   WHEN $4::text IS NOT NULL AND b.identifier = $4::text THEN 2
                   ELSE 1 END DESC,
              lexical.hits DESC,
              ve.occurred_on DESC,
              ve.id
     LIMIT ${MAX_PREFILTER_EVENTS}`, [asOfDate, tokens, targetBillId ?? null, companionIdentifier ?? null]);
  return result.rows;
}

function versionAsOf(metadata: RevisorBillMetadata, occurredOn: string): RevisorBillVersionMetadata | undefined {
  return [...metadata.versions]
    .filter((version) => version.postedOn <= occurredOn)
    .sort((a, b) => b.postedOn.localeCompare(a.postedOn) || b.ordinal - a.ordinal)[0];
}

async function loadSafeCandidates(events: readonly CandidateEventRow[], historical = false): Promise<HistoricalAnalogueCandidate[]> {
  const metadataCache = new Map<string, Promise<RevisorBillMetadata>>();
  const fetchedVersionCache = new Map<string, Promise<DatedVersionRow>>();

  const results = await mapWithConcurrency(events, REVISOR_CONCURRENCY, async (event): Promise<HistoricalAnalogueCandidate | undefined> => {
    const retained=historical ? await retainedTargetTextAsOf(pool,event.bill_id,event.occurred_on+'T00:00:00.000Z') : undefined;
    if (historical && !retained?.title) return undefined;
    let dated: DatedVersionRow | undefined = retained
      ? {id:retained.id,version_key:retained.versionKey,published_at:retained.publishedAt,raw_text:retained.text,text_url:retained.sourceUrl,retained}
      : await existingDatedVersionAsOf(event.bill_id, event.occurred_on);
    if (!dated) {
      const session = sessionForSlug(event.session_slug);
      const metadataKey = `${event.session_slug}:${event.identifier}`;
      let metadataPromise = metadataCache.get(metadataKey);
      if (!metadataPromise) {
        metadataPromise = fetchRevisorBill(session.sessionKey, event.identifier, false);
        metadataCache.set(metadataKey, metadataPromise);
      }
      try {
        const metadata = await metadataPromise;
        const version = versionAsOf(metadata, event.occurred_on);
        if (!version) return undefined;
        let versionPromise = fetchedVersionCache.get(version.textUrl);
        if (!versionPromise) {
          versionPromise = fetchRevisorBillVersion(version).then((fetched) => persistRevisorVersion(event.bill_id, fetched));
          fetchedVersionCache.set(version.textUrl, versionPromise);
        }
        dated = await versionPromise;
      } catch {
        return undefined;
      }
    }

    return {
      billId: event.bill_id,
      billVersionId: dated.id,
      identifier: event.identifier,
      session: event.session_slug,
      title: retained?.title ?? event.title,
      publishedAt: dated.published_at,
      companionIdentifier: historical ? undefined : event.companion_identifier ?? undefined,
      features: extractDeterministicBillFeatures({ title: retained?.title ?? event.title, text: dated.raw_text }),
      voteEventId: event.vote_event_id,
      occurredAt: `${event.occurred_on}T23:59:59Z`,
      chamber: event.chamber_slug,
      yeaCount: toCount(event.yea_count),
      nayCount: toCount(event.nay_count),
      passed: event.passed,
    };
  });

  return results.filter((candidate): candidate is HistoricalAnalogueCandidate => candidate !== undefined);
}

async function loadAnalogueVotes(eventIds: readonly string[]): Promise<AnalogueVoteRow[]> {
  if (eventIds.length === 0) return [];
  const result = await pool.query<AnalogueVoteRow>(`
    SELECT mv.vote_event_id,
           m.legislator_id,
           COALESCE(NULLIF(btrim(m.party), ''), 'UNKNOWN') AS party,
           mv.choice
      FROM member_votes mv
      JOIN vote_events ve ON ve.id=mv.vote_event_id
      JOIN memberships m ON m.id = mv.membership_id AND m.session_id=ve.session_id AND m.chamber_id=ve.chamber_id
      JOIN legislative_sessions s ON s.id=ve.session_id
      JOIN chambers c ON c.id=ve.chamber_id AND c.jurisdiction_id=s.jurisdiction_id
      JOIN legislators l ON l.id=m.legislator_id AND l.jurisdiction_id=s.jurisdiction_id
      JOIN jurisdictions j ON j.id=s.jurisdiction_id AND j.slug='us-mn'
     WHERE mv.vote_event_id = ANY($1::uuid[])
       AND mv.choice IN ('yea', 'nay')`, [eventIds]);
  return result.rows;
}

function strongestReason(
  memberName: string,
  memberSupport: RateEvidence | undefined,
  analogue: ForecastRuntimeMember['analogue'],
  memberHistoryHalfLifeDays: number | null,
): string {
  if (analogue) {
    return `${analogue.identifier} is the strongest selected analogue with a direct ${memberName} vote (${analogue.memberChoice === 'yea' ? 'Yes' : 'No'}).`;
  }
  if (memberSupport?.total) {
    if (memberHistoryHalfLifeDays !== null) {
      return `${memberSupport.total.toFixed(1)} effective prior passage-vote weight (${memberHistoryHalfLifeDays}-day half-life) supports the member estimate; no direct vote was found on the selected analogues.`;
    }
    return `${memberSupport.total} prior passage votes support the member estimate; no direct vote was found on the selected analogues.`;
  }
  return 'No direct member history or direct analogue vote is available; the estimate relies on broader historical support.';
}

function simulationForMembers(members: readonly ForecastRuntimeMember[], passageRule: PassageRule): ChamberSimulation | undefined {
  if (members.some((member) => member.yesProbability === undefined)) return undefined;
  return simulateChamber(members.map((member) => member.yesProbability as number), passageRule);
}

async function persistRevision(
  request: ForecastRuntimeRequest,
  targetVersionId: string | null,
  members: readonly ForecastRuntimeMember[],
  memberShadows: ReadonlyMap<string, MemberModelShadow>,
  modelConfig: ServingMemberModelConfig,
  simulation: ChamberSimulation | undefined,
  passageRule: PassageRule,
  analogues: readonly ForecastRuntimeAnalogue[],
  diagnostics: ForecastRuntimeResult['diagnostics'],
  asOf: string,
  inputManifest: Record<string, unknown>,
): Promise<{ revisionId: string; revisionNumber: number }> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT id FROM forecasts WHERE id = $1 FOR UPDATE', [request.forecastId]);
    const revisionNumberResult = await client.query<{ revision_number: number }>(
      'SELECT COALESCE(max(revision_number), 0)::int + 1 AS revision_number FROM forecast_revisions WHERE forecast_id = $1',
      [request.forecastId],
    );
    const revisionNumber = revisionNumberResult.rows[0]?.revision_number ?? 1;
    const metadata = {
      asOf,
      passageRule,
      passageRuleAssumption: 'ordinary floor passage; special majority rules require separate verification',
      requiredYes: simulation?.requiredYes ?? (passageRule.kind === 'absolute-majority' ? Math.floor(passageRule.seats / 2) + 1 : undefined),
      activeMemberCount: members.length,
      predictedMemberCount: members.filter((member) => member.yesProbability !== undefined).length,
      cannotPredictCount: diagnostics.cannotPredictMembers,
      billSpecific: true,
      calibration: 'off',
      memberModel: {
        memberHistoryHalfLifeDays: modelConfig.memberHistoryHalfLifeDays,
        rollbackActive: modelConfig.rollbackActive,
        shadowModelVersion: modelConfig.shadowModelVersion,
        shadowMemberHistoryHalfLifeDays: modelConfig.shadowMemberHistoryHalfLifeDays,
      },
      memberProbabilityBounds: 'non-informative [0,1] until a validated interval model earns promotion',
      analogue: {
        selected: analogues,
        directMemberCoverage: members.length === 0 ? 0 : diagnostics.directAnalogueMembers / members.length,
      },
      procedure: {
        basis: 'Minnesota Constitution Article IV, Section 22: majority of all members elected',
        sourceUrl: 'https://www.revisor.mn.gov/constitution/#article_4',
      },
    };
    const revisionResult = await client.query<{ id: string }>(`
      INSERT INTO forecast_revisions (
        forecast_id, revision_number, research_mode, bill_version_id, generated_at,
        passage_probability, expected_yes, yes_low, yes_high, model_version, metadata
      ) VALUES ($1, $2, $3, $4, $5::timestamptz, $6, $7, $8, $9, $10, $11::jsonb)
      RETURNING id`, [
      request.forecastId,
      revisionNumber,
      request.researchMode,
      targetVersionId,
      asOf,
      simulation?.passageProbability ?? null,
      simulation?.expectedYes ?? null,
      simulation?.yesLow ?? null,
      simulation?.yesHigh ?? null,
      modelConfig.modelVersion,
      JSON.stringify(metadata),
    ]);
    const revisionId = revisionResult.rows[0].id;
    const manifestJson=JSON.stringify(inputManifest);
    await client.query(`INSERT INTO forecast_input_manifests(revision_id,schema_version,manifest_json,manifest_sha256)
      VALUES($1,'forecast-input-manifest-v1',$2,$3)`,[revisionId,manifestJson,createHash('sha256').update(manifestJson).digest('hex')]);
    if (request.researchMode === 'quick') await recordRequiredCaptureAttempts(client, revisionId);
    await insertMemberPredictions(client, revisionId, members, memberShadows);
    await client.query(`UPDATE forecasts SET status = 'complete', updated_at = now() WHERE id = $1`, [request.forecastId]);
    await client.query('COMMIT');
    return { revisionId, revisionNumber };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function insertMemberPredictions(
  client: PoolClient,
  revisionId: string,
  members: readonly ForecastRuntimeMember[],
  memberShadows: ReadonlyMap<string, MemberModelShadow>,
): Promise<void> {
  if (members.length === 0) return;
  const values: unknown[] = [];
  const placeholders = members.map((member, index) => {
    const base = index * 11;
    const yesProbability = member.yesProbability ?? null;
    const shadow = memberShadows.get(member.membershipId);
    values.push(
      revisionId,
      member.membershipId,
      yesProbability,
      yesProbability === null ? null : 0,
      yesProbability === null ? null : 1,
      persistedEvidenceQuality(member.evidenceQuality),
      member.cannotPredictReason ?? null,
      member.strongestReason,
      JSON.stringify([{
        kind: 'model_support',
        global: member.support.global,
        party: member.support.party,
        member: member.support.member,
        analogue: member.support.analogue,
      }]),
      JSON.stringify(member.analogue ? [{ kind: 'historical_analogue', ...member.analogue }] : []),
      JSON.stringify([
        { uncertainty: member.uncertainty, researched: member.researched },
        ...(shadow ? [shadow] : []),
      ]),
    );
    return `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, $${base + 8}, $${base + 9}::jsonb, $${base + 10}::jsonb, $${base + 11}::jsonb)`;
  });
  await client.query(`
    INSERT INTO forecast_member_predictions (
      revision_id, membership_id, yes_probability, probability_low, probability_high,
      evidence_quality, cannot_predict_reason, reasoning_summary, facts, inferences, context
    ) VALUES ${placeholders.join(', ')}`, values);
}

export const MINNESOTA_2027_STAGE3_AUTH_ENV = 'VOTEPREDICT_AUTHORIZE_MN_STAGE3_2027' as const;

/** Explicit jurisdiction-specific Stage 3 authorization gate for Minnesota 2027-2028
 * forecast execution across Quick, Deep, and Introduction entry points. */
export function assertMinnesota2027Stage3Authorized(
  sessionSlug: string,
  env: Record<string, string | undefined> = process.env,
): void {
  if (sessionSlug === '2027-2028') {
    const authorized = ['1', 'true', 'yes'].includes(
      env[MINNESOTA_2027_STAGE3_AUTH_ENV]?.trim().toLowerCase() ?? '',
    );
    if (!authorized) {
      throw new ForecastRuntimeError(
        'SOURCE_NOT_READY',
        `Minnesota 2027-2028 Stage 3 forecasting is held pending explicit authorization (${MINNESOTA_2027_STAGE3_AUTH_ENV}=true).`,
      );
    }
  }
}

/** Minnesota serving models must never be applied to another jurisdiction, even
 * if a caller passes a valid UUID or a colliding session slug. */
export async function assertMinnesotaRuntimeScope(request:ForecastRuntimeRequest):Promise<void>{
  const subject=request.subject;
  assertMinnesota2027Stage3Authorized(subject.sessionSlug);
  const result=await pool.query(`
    SELECT f.id FROM forecasts f
    JOIN chambers c ON c.id=f.target_chamber_id
    JOIN jurisdictions j ON j.id=c.jurisdiction_id AND j.slug='us-mn'
    JOIN legislative_sessions s ON s.id=$3 AND s.jurisdiction_id=j.id AND s.slug=$4
    LEFT JOIN bills b ON b.id=f.bill_id
    LEFT JOIN proposals p ON p.id=f.proposal_id
    WHERE f.id=$1 AND c.id=$2 AND c.slug=$5
      AND coalesce(f.session_id,b.session_id)=s.id
      AND (($6='bill' AND f.target_type='bill' AND b.id=$7 AND b.session_id=s.id AND b.identifier=$8)
        OR ($6='proposal' AND f.target_type='proposal' AND p.id=$7 AND p.target_chamber_id=c.id))
    LIMIT 1`,[request.forecastId,request.chamberId,subject.sessionId,subject.sessionSlug,request.chamberSlug,
    subject.kind,subject.kind==='bill'?subject.billId:subject.proposalId,subject.kind==='bill'?subject.identifier:null]);
  if(result.rows.length!==1)throw new ForecastRuntimeError('SOURCE_NOT_READY','Forecast jurisdiction or target is unsupported or mismatched. Texas forecasting is disabled.');
}

export async function executeRuntimeForecast(request: ForecastRuntimeRequest): Promise<ForecastRuntimeResult> {
  assertForecastExecutionAllowed();
  await assertMinnesotaRuntimeScope(request);
  let asOf = request.asOf ?? new Date().toISOString();
  const modelConfig = resolveServingMemberModelConfig();
  const targetVersion = request.subject.kind === 'bill'
    ? await ensureTargetBillVersion(request.subject, asOf, request.asOf === undefined)
    : {
      id: `proposal:${request.subject.proposalId}`,
      versionKey: 'proposal',
      publishedAt: asOf,
      text: request.subject.text,
      companionIdentifier: undefined,
    };

  if (request.asOf === undefined) asOf = new Date().toISOString();
  const asOfDate = asOf.slice(0, 10);
  const targetIdentity: BillFeatureIdentity = {
    billId: request.subject.kind === 'bill' ? request.subject.billId : `proposal:${request.subject.proposalId}`,
    billVersionId: targetVersion.id,
    identifier: request.subject.kind === 'bill' ? request.subject.identifier : 'PROPOSAL',
    session: request.subject.sessionSlug,
    title: request.asOf && request.subject.kind === 'bill' ? targetVersion.retained!.title! : request.subject.title,
    publishedAt: targetVersion.publishedAt,
    companionIdentifier: request.asOf ? undefined : targetVersion.companionIdentifier ?? (request.subject.kind === 'bill' ? request.subject.companionIdentifier ?? undefined : undefined),
    features: extractDeterministicBillFeatures({ title: request.asOf && request.subject.kind === 'bill' ? targetVersion.retained!.title! : request.subject.title, text: targetVersion.text }),
  };

  const [activeMembers, historicalSupport] = await Promise.all([
    loadActiveMembers(request.subject.sessionId, request.chamberId, asOfDate),
    loadHistoricalSupport(asOfDate, request.chamberId),
  ]);
  if (activeMembers.length === 0) throw new ForecastRuntimeError('NO_ACTIVE_MEMBERS', 'No active memberships are available for the selected chamber and as-of date.');

  const prefilteredEvents = await prefilterCandidateEvents(
    candidateTokens(targetIdentity),
    asOfDate,
    request.subject.kind === 'bill' ? request.subject.billId : undefined,
    targetIdentity.companionIdentifier,
  );
  const safeCandidates = await loadSafeCandidates(prefilteredEvents,request.asOf !== undefined);
  if (safeCandidates.length === 0) {
    throw new ForecastRuntimeError('NO_SAFE_ANALOGUES', 'No dated, as-of-safe historical analogue text could be assembled for this measure.');
  }
  const selected = retrieveHistoricalAnalogues(targetIdentity, safeCandidates, asOf, { limit: MAX_ANALOGUES });
  if (selected.length === 0) {
    throw new ForecastRuntimeError('NO_SAFE_ANALOGUES', 'Historical candidates were available, but none met the substantive analogue threshold.');
  }

  const analogueByEvent = new Map(selected.map((analogue) => [analogue.candidate.voteEventId, analogue]));
  const analogueVotes = await loadAnalogueVotes([...analogueByEvent.keys()]);
  const votesByLegislator = new Map<string, AnalogueVoteRow[]>();
  for (const row of analogueVotes) {
    const rows = votesByLegislator.get(row.legislator_id) ?? [];
    rows.push(row);
    votesByLegislator.set(row.legislator_id, rows);
  }

  const modelInputs: unknown[] = [];
  let directAnalogueMembers = 0;
  const memberShadows = new Map<string, MemberModelShadow>();
  const servingMemberMap = modelConfig.memberHistoryHalfLifeDays === null
    ? historicalSupport.legacyMembers
    : historicalSupport.decay180Members;
  const shadowMemberMap = modelConfig.shadowMemberHistoryHalfLifeDays === null
    ? historicalSupport.legacyMembers
    : historicalSupport.decay180Members;

  const members: ForecastRuntimeMember[] = activeMembers.map((member) => {
    const directRows = votesByLegislator.get(member.legislator_id) ?? [];
    let analogueYesWeight = 0;
    let analogueWeight = 0;
    let strongest: ForecastRuntimeMember['analogue'];
    for (const row of directRows) {
      const analogue = analogueByEvent.get(row.vote_event_id);
      if (!analogue) continue;
      analogueWeight += analogue.score;
      if (row.choice === 'yea') analogueYesWeight += analogue.score;
      if (!strongest || analogue.score > strongest.score) {
        strongest = {
          identifier: analogue.candidate.identifier,
          voteEventId: analogue.candidate.voteEventId,
          occurredOn: analogue.candidate.occurredAt.slice(0, 10),
          score: analogue.score,
          memberChoice: row.choice,
          reasons: analogue.reasons,
        };
      }
    }
    if (analogueWeight > 0) directAnalogueMembers += 1;
    const memberSupport = servingMemberMap.get(member.legislator_id);
    const shadowMemberSupport = shadowMemberMap.get(member.legislator_id);
    const partySupport = historicalSupport.parties.get(member.party);
    const commonInput = {
      memberId: member.legislator_id,
      party: member.party,
      global: historicalSupport.global,
      partyHistory: partySupport,
      analogueYesRate: analogueWeight > 0 ? analogueYesWeight / analogueWeight : undefined,
      analogueEffectiveWeight: analogueWeight,
    };
    modelInputs.push({membershipId:member.membership_id,serving:{...commonInput,memberHistory:memberSupport},shadow:{...commonInput,memberHistory:shadowMemberSupport}});
    const estimate = estimateMemberProbability({
      ...commonInput,
      memberHistory: memberSupport,
    });
    const shadowEstimate = estimateMemberProbability({
      ...commonInput,
      memberHistory: shadowMemberSupport,
    });
    memberShadows.set(member.membership_id, {
      kind: MEMBER_MODEL_SHADOW_KIND,
      modelVersion: modelConfig.shadowModelVersion,
      memberHistoryHalfLifeDays: modelConfig.shadowMemberHistoryHalfLifeDays,
      yesProbability: shadowEstimate.probability ?? null,
      cannotPredictReason: shadowEstimate.cannotPredictReason ?? null,
      servingModelVersion: modelConfig.modelVersion,
      relationshipToServing: modelConfig.rollbackActive ? 'promotion-candidate' : 'rollback-baseline',
      servesTraffic: false,
      outcomeUseAtCapture: 'none',
      capturedAt: asOf,
    });
    return {
      membershipId: member.membership_id,
      legislatorId: member.legislator_id,
      memberName: member.member_name,
      party: member.party,
      district: member.district,
      yesProbability: estimate.probability,
      cannotPredictReason: estimate.cannotPredictReason,
      evidenceQuality: qualityForSupport(memberSupport?.total ?? 0, analogueWeight),
      uncertainty: uncertainty(estimate.probability),
      support: estimate.support,
      analogue: strongest,
      strongestReason: strongestReason(
        member.member_name,
        memberSupport,
        strongest,
        modelConfig.memberHistoryHalfLifeDays,
      ),
      researched: false,
    };
  });

  if (directAnalogueMembers === 0) {
    throw new ForecastRuntimeError('NO_MEMBER_ANALOGUE_SUPPORT', 'The selected analogues contain no direct votes from the active chamber membership, so VotePredict will not substitute a bill-insensitive prior.');
  }

  const passageRule = ordinaryMinnesotaPassageRule(request.chamberSlug);
  const simulation = simulationForMembers(members, passageRule);
  const requiredYes = simulation?.requiredYes ?? Math.floor(activeMembers.length / 2) + 1;
  const analogues: ForecastRuntimeAnalogue[] = selected.map((analogue) => ({
    voteEventId: analogue.candidate.voteEventId,
    billId: analogue.candidate.billId,
    identifier: analogue.candidate.identifier,
    title: analogue.candidate.title,
    chamber: analogue.candidate.chamber,
    occurredOn: analogue.candidate.occurredAt.slice(0, 10),
    score: analogue.score,
    similarity: analogue.similarity,
    relationship: analogue.relationship,
    reasons: analogue.reasons,
    yeaCount: analogue.candidate.yeaCount,
    nayCount: analogue.candidate.nayCount,
    passed: analogue.candidate.passed,
  }));
  const cannotPredictMembers = members.filter((member) => member.yesProbability === undefined).length;
  const diagnostics: ForecastRuntimeResult['diagnostics'] = {
    prefilteredEvents: prefilteredEvents.length,
    safeCandidateEvents: safeCandidates.length,
    selectedAnalogues: analogues.length,
    directAnalogueMembers,
    cannotPredictMembers,
  };
  const supportState: ForecastRuntimeResult['supportState'] = analogues.length >= 3 && directAnalogueMembers / members.length >= 0.5
    ? 'supported'
    : 'partial';
  const persisted = await persistRevision(
    request,
    request.subject.kind === 'bill' ? targetVersion.billVersionId ?? null : null,
    members,
    memberShadows,
    modelConfig,
    simulation,
    passageRule,
    analogues,
    diagnostics,
    asOf,
    {schemaVersion:'forecast-input-manifest-v1',asOf,modelConfig,
      codeRevision:process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.GITHUB_SHA ?? null,
      target:{billId:request.subject.kind==='bill'?request.subject.billId:null,textSha256:createHash('sha256').update(targetVersion.text).digest('hex'),retained:'retained' in targetVersion?targetVersion.retained:null,providedText:request.subject.kind==='proposal'?targetVersion.text:undefined},
      passageRule,modelInputs,analogues,retrievalInputs:safeCandidates,targetFeatures:targetIdentity.features},
  );

  return {
    forecastId: request.forecastId,
    revisionId: persisted.revisionId,
    revisionNumber: persisted.revisionNumber,
    researchMode: request.researchMode,
    modelVersion: modelConfig.modelVersion,
    asOf,
    chamber: {
      id: request.chamberId,
      slug: request.chamberSlug,
      name: request.chamberName,
      activeMembers: members.length,
      passageRule,
      requiredYes,
      passageProbability: simulation?.passageProbability,
      expectedYes: simulation?.expectedYes,
      yesLow: simulation?.yesLow,
      yesHigh: simulation?.yesHigh,
    },
    supportState,
    members,
    analogues,
    diagnostics,
  };
}

/**
 * Read-only Stage 2 unified evidence accessor for Quick runtime consumers.
 * Supports both Minnesota (`us-mn`) and Texas (`us-tx`, Stage 3 held) with
 * strict as-of cutoffs, pagination, and SHA-256 provenance without altering
 * any serving probabilities or model weights.
 */
export async function loadQuickRuntimeUnifiedEvidencePage(
  input: Parameters<typeof import('./unified-evidence-runtime').queryForecastRuntimeUnifiedEvidencePage>[1],
  db: Pick<PoolClient, 'query'> = pool,
) {
  const { queryForecastRuntimeUnifiedEvidencePage } = await import('./unified-evidence-runtime');
  return queryForecastRuntimeUnifiedEvidencePage(db, input);
}
