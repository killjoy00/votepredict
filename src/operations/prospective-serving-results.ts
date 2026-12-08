import { getLeakageSafeProductionScorecard } from './safe-scorecard';
import { PROSPECTIVE_EVIDENCE_OWNER_USER_ID, PROSPECTIVE_EVIDENCE_STARTING_MEMBER_MODEL_VERSION } from './prospective-evidence-plan';
import type { ScorecardRevision } from './scorecard';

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
  return [...latest.values()].filter(row=>row.modelVersion===PROSPECTIVE_EVIDENCE_STARTING_MEMBER_MODEL_VERSION);
}
