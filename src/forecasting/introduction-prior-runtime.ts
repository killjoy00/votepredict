import { createHash } from 'node:crypto';
import meta from './generated/introduction-v4-2025-2026-meta.json';
import titleStats1 from './generated/introduction-v4-title-stats-1.json';
import titleStats2 from './generated/introduction-v4-title-stats-2.json';
import titleStats3 from './generated/introduction-v4-title-stats-3.json';
import textStats from './generated/introduction-v4-text-stats.json';
import candidate2027 from '../../data/evaluation/frozen-introduction-v4-2027-2028-candidate.json';
import { LIFECYCLE_P8_INTRO_MODEL_CONTENT_SHA256, LIFECYCLE_P8_INTRO_TRAINING_CORPUS_SHA256 } from '../evaluation/lifecycle-p8-prospective';
import {
  INTRODUCTION_PRIOR_MODEL_VERSION,
  predictIntroductionPriorFromArtifact,
  type IntroductionPriorStat,
  type SerializedIntroductionPriorModelV4,
} from './introduction-prior-model';
import { pool } from '@/lib/db';
import { executionPosture } from '../operations/release-readiness';

export const INTRODUCTION_PRIOR_SERVING_PROVENANCE = Object.freeze({
  expectedTargetRows: 10_472,
  expectedTextEligibleRows: 10_471,
  expectedTitleOnlyFallbackRows: 1,
  runtimeAssembledArtifactSha256: '7e1f87193ffe3182a27086d1d5a66e6f730f0f4b31bd2785ef25d9a45700d200',
  originalMinifiedArtifactSha256: '646b428ce6a2192bc97c0cd5301fc5a9bac7c4866bf9a33c52b0a2d0d8a36e4d',
  originalExportSha256: 'a5731c809298e7b6d914259178c9fcafe45b8cba314fea4c4253d3bfb144ae84',
  predictionSha256: '56ef5169cca75b8586a4e2571bcb7745c33770c8a55d1723db9cdab97e9f3ca4',
});

function asStats(value: unknown): IntroductionPriorStat[] {
  if (!Array.isArray(value)) throw new Error('Invalid frozen introduction prior stats');
  return value as IntroductionPriorStat[];
}

export const FROZEN_INTRODUCTION_PRIOR_ARTIFACT: SerializedIntroductionPriorModelV4 = {
  ...(meta as Omit<SerializedIntroductionPriorModelV4, 'titleStats' | 'textStats'>),
  titleStats: [...asStats(titleStats1), ...asStats(titleStats2), ...asStats(titleStats3)],
  textStats: asStats(textStats),
};

function verifyFrozenArtifact(): void {
  const artifact = FROZEN_INTRODUCTION_PRIOR_ARTIFACT;
  if (artifact.model !== INTRODUCTION_PRIOR_MODEL_VERSION
    || artifact.targetSessionSlug !== '2025-2026'
    || artifact.targetSessionStart !== '2025-01-01'
    || artifact.trainedThroughSessionSlug !== '2023-2024'
    || artifact.trainingRows !== 20_538
    || artifact.trainingPositives !== 402
    || artifact.titleStats.length !== 1_175
    || artifact.textStats.length !== 306) {
    throw new Error('Frozen introduction prior artifact metadata failed integrity checks');
  }
  const sha256 = createHash('sha256').update(JSON.stringify(artifact)).digest('hex');
  if (sha256 !== INTRODUCTION_PRIOR_SERVING_PROVENANCE.runtimeAssembledArtifactSha256) {
    throw new Error(`Frozen introduction prior artifact hash mismatch: ${sha256}`);
  }
}

verifyFrozenArtifact();

export const INTRODUCTION_2027_ROLLBACK_ENV = 'VOTEPREDICT_DISABLE_2027_INTRODUCTION_PRIOR' as const;
export const INTRODUCTION_2027_STAGE3_AUTH_ENV = 'VOTEPREDICT_AUTHORIZE_MN_STAGE3_2027' as const;
export const INTRODUCTION_2027_SERVING_PROVENANCE = Object.freeze({
  runtimeAssembledArtifactSha256: '522e4f838b982145215e7cd759962bb57d26165857435c2c4690ced7b52dbe2d',
  frozenModelContentSha256: LIFECYCLE_P8_INTRO_MODEL_CONTENT_SHA256,
  trainingCorpusSha256: LIFECYCLE_P8_INTRO_TRAINING_CORPUS_SHA256,
  sourceRunId: 35910925882,
  sourceArtifactId: 10772991611,
});
export const FROZEN_INTRODUCTION_2027_ARTIFACT = candidate2027 as unknown as SerializedIntroductionPriorModelV4;

function verifyFrozen2027Artifact(): void {
  const artifact = FROZEN_INTRODUCTION_2027_ARTIFACT;
  const { provenance: _provenance, ...core } = artifact;
  const sha = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
  if (artifact.schemaVersion !== 1 || artifact.model !== INTRODUCTION_PRIOR_MODEL_VERSION ||
      artifact.targetKind !== 'source_chamber_passage' ||
      artifact.targetSessionSlug !== '2027-2028' || artifact.targetSessionStart !== '2027-01-01' ||
      artifact.trainedThroughSessionSlug !== '2025-2026' ||
      artifact.trainingRows !== 31010 || artifact.trainingPositives !== 654 ||
      artifact.titleStats.length !== 1606 || artifact.textStats.length !== 422 ||
      JSON.stringify(artifact.trainingSessions) !== JSON.stringify(['2021-2022','2023-2024','2025-2026']) ||
      sha(core) !== INTRODUCTION_2027_SERVING_PROVENANCE.frozenModelContentSha256 ||
      sha(artifact) !== INTRODUCTION_2027_SERVING_PROVENANCE.runtimeAssembledArtifactSha256) {
    throw new Error('Frozen 2027 introduction artifact failed pinned identity or content verification');
  }
}
verifyFrozen2027Artifact();

export function selectFrozenIntroductionArtifact(sessionSlug: string, sessionStart: string,
  env: Record<string,string|undefined> = process.env): SerializedIntroductionPriorModelV4 | undefined {
  if (sessionSlug === '2025-2026' && sessionStart === '2025-01-01') return FROZEN_INTRODUCTION_PRIOR_ARTIFACT;
  const mnStage3Authorized = ['1', 'true', 'yes'].includes(
    env[INTRODUCTION_2027_STAGE3_AUTH_ENV]?.trim().toLowerCase() ?? '',
  );
  if (sessionSlug === '2027-2028' && sessionStart === '2027-01-01' &&
      executionPosture(env).forecastsEnabled &&
      mnStage3Authorized &&
      !['1','true','yes'].includes(env[INTRODUCTION_2027_ROLLBACK_ENV]?.toLowerCase() ?? '')) {
    return FROZEN_INTRODUCTION_2027_ARTIFACT;
  }
  return undefined;
}

export interface ForecastIntroductionPrior {
  targetKind: 'source_chamber_passage';
  modelVersion: typeof INTRODUCTION_PRIOR_MODEL_VERSION;
  probability: number;
  introducedOn: string;
  originatingChamber: 'house' | 'senate';
  inputMode: 'title+purpose-text' | 'title-only-fallback';
  artifact: {
    targetSessionSlug: string;
    trainedThroughSessionSlug: string;
    trainingRows: number;
    trainingPositives: number;
    evaluationCommit: string;
    generatedAt: string;
    runtimeAssembledSha256: string;
    originalMinifiedSha256: string | null;
    originalExportSha256: string | null;
    predictionSha256: string | null;
    frozenModelContentSha256?: string;
    trainingCorpusSha256?: string;
    sourceRunId?: number;
    sourceArtifactId?: number;
  };
}

export interface IntroductionPriorBillRow {
  session_slug: string;
  session_start: string;
  originating_chamber: 'house' | 'senate';
  title: string;
  introduced_on: string | null;
  model_eligible: string | null;
  raw_text: string | null;
  text_hash: string | null;
  in_authoritative_universe: boolean;
}

export function scoreIntroductionPriorRow(
  row: IntroductionPriorBillRow,
  env: Record<string, string | undefined> = process.env,
): ForecastIntroductionPrior | undefined {
  const artifact = selectFrozenIntroductionArtifact(row.session_slug,row.session_start,env);
  if (!artifact) return undefined;
  if (!row.in_authoritative_universe || !row.introduced_on) return undefined;
  if (row.model_eligible !== 'true' && row.model_eligible !== 'false') return undefined;
  if (row.model_eligible === 'true' && (!row.raw_text || !row.text_hash)) return undefined;

  const probability = predictIntroductionPriorFromArtifact(artifact, {
    sessionSlug: row.session_slug,
    sessionStart: row.session_start,
    title: row.title,
    initialText: row.model_eligible === 'true' ? row.raw_text : null,
    initialTextAvailableAtIntroduction: row.model_eligible === 'true',
  });
  if (probability === undefined) return undefined;

  return {
    targetKind: 'source_chamber_passage',
    modelVersion: INTRODUCTION_PRIOR_MODEL_VERSION,
    probability,
    introducedOn: row.introduced_on,
    originatingChamber: row.originating_chamber,
    inputMode: row.model_eligible === 'true' ? 'title+purpose-text' : 'title-only-fallback',
    artifact: {
      targetSessionSlug: artifact.targetSessionSlug,
      trainedThroughSessionSlug: artifact.trainedThroughSessionSlug,
      trainingRows: artifact.trainingRows,
      trainingPositives: artifact.trainingPositives,
      evaluationCommit: artifact.provenance.evaluationCommit,
      generatedAt: artifact.provenance.generatedAt,
      ...(artifact.targetSessionSlug === '2027-2028'
        ? { runtimeAssembledSha256: INTRODUCTION_2027_SERVING_PROVENANCE.runtimeAssembledArtifactSha256,
            frozenModelContentSha256: INTRODUCTION_2027_SERVING_PROVENANCE.frozenModelContentSha256,
            trainingCorpusSha256: INTRODUCTION_2027_SERVING_PROVENANCE.trainingCorpusSha256,
            sourceRunId: INTRODUCTION_2027_SERVING_PROVENANCE.sourceRunId,
            sourceArtifactId: INTRODUCTION_2027_SERVING_PROVENANCE.sourceArtifactId,
            originalMinifiedSha256: null, originalExportSha256: null, predictionSha256: null }
        : {
          runtimeAssembledSha256: INTRODUCTION_PRIOR_SERVING_PROVENANCE.runtimeAssembledArtifactSha256,
          originalMinifiedSha256: INTRODUCTION_PRIOR_SERVING_PROVENANCE.originalMinifiedArtifactSha256,
          originalExportSha256: INTRODUCTION_PRIOR_SERVING_PROVENANCE.originalExportSha256,
          predictionSha256: INTRODUCTION_PRIOR_SERVING_PROVENANCE.predictionSha256,
        }),
    },
  };
}

export async function loadIntroductionPriorForBill(billId: string): Promise<ForecastIntroductionPrior | undefined> {
  const result = await pool.query<IntroductionPriorBillRow>(`
    SELECT s.slug AS session_slug,
           s.starts_on::text AS session_start,
           c.slug AS originating_chamber,
           COALESCE(b.title, '') AS title,
           COALESCE(b.metadata #>> '{revisorIntroduction,introducedOn}', b.introduced_at::date::text) AS introduced_on,
           b.metadata #>> '{revisorIntroduction,initialDocument,modelEligible}' AS model_eligible,
           bv.raw_text,
           bv.text_hash,
           (b.metadata ? 'revisorUniverse') AS in_authoritative_universe
      FROM bills b
      JOIN legislative_sessions s ON s.id = b.session_id
      JOIN jurisdictions j ON j.id=s.jurisdiction_id AND j.slug='us-mn'
      JOIN chambers c ON c.id = b.originating_chamber_id AND c.jurisdiction_id=j.id AND c.slug IN ('house','senate')
      LEFT JOIN bill_versions bv
        ON bv.bill_id = b.id
       AND bv.version_key = b.metadata #>> '{revisorIntroduction,initialDocument,documentName}'
     WHERE b.id = $1
     LIMIT 1`, [billId]);
  const row = result.rows[0];
  return row ? scoreIntroductionPriorRow(row) : undefined;
}
