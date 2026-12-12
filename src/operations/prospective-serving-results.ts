import { getLeakageSafeProductionScorecard } from './safe-scorecard';
import { PROSPECTIVE_EVIDENCE_OWNER_USER_ID, PROSPECTIVE_EVIDENCE_STARTING_MEMBER_MODEL_VERSION } from './prospective-evidence-plan';
import type { ScorecardRevision } from './scorecard';
import { pool } from '@/lib/db';

// Owner-facing individual serving results, NOT the primary paired experiment.
// Never expose candidate metrics or substitute an older shadow-present revision.
export async function getProspectiveServingResults(): Promise<ScorecardRevision[]> {
  const scores=await getLeakageSafeProductionScorecard(PROSPECTIVE_EVIDENCE_OWNER_USER_ID);
  const latest=new Map<string,ScorecardRevision>();
  for(const row of scores.revisions) {
    if(row.researchMode!=='quick' || !row.generatedAt) continue;
    const prior=latest.get(row.forecastId);
    if(!prior || row.generatedAt>prior.generatedAt! || (row.generatedAt===prior.generatedAt && row.revisionNumber>prior.revisionNumber)) latest.set(row.forecastId,row);
  }
  const selected=[...latest.values()].filter(row=>row.modelVersion===PROSPECTIVE_EVIDENCE_STARTING_MEMBER_MODEL_VERSION);
  if(!selected.length)return [];
  const seals=await pool.query<{revision_id:string;accepted_on:string}>(`SELECT revision_id::text,(accepted_at AT TIME ZONE 'UTC')::date::text AS accepted_on
    FROM forecast_input_manifests WHERE revision_id=ANY($1::uuid[])`,[selected.map(r=>r.revisionId)]);
  const byId=new Map(seals.rows.map(r=>[r.revision_id,r.accepted_on]));
  // Select first, then exclude unsealed/late rows. Never fall back.
  return selected.filter(row=>{const accepted=byId.get(row.revisionId);return Boolean(accepted&&accepted<row.actualOccurredOn);});
}
