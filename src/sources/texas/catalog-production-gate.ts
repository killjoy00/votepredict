/** Offline preparation only until the owner clears the staged-app release hold. */
import assert from 'node:assert/strict';
export const REVIEWED_APP_SHA='9e7525f781b68643f575477c47b1e835d68f29bf';
export const CATALOG_PROJECT='long-sunset-19921337';
export const CATALOG_FINGERPRINT='c83b5c90959a206d07079762d50255adca7ba97b2e920a3c7ee70b4ce64425ba';
export const WORKFLOW='killjoy00/votepredict/.github/workflows/texas-catalog-production.yml@refs/heads/main';
export type CatalogMode='commit'|'readback';
export function assertCatalogDispatch(env:Record<string,string|undefined>,event:Record<string,unknown>,mode:CatalogMode){
 const repo=event.repository as {full_name?:string;default_branch?:string}|undefined;
 const input=event.inputs as Record<string,unknown>|undefined;
 assert.ok(mode==='commit'||mode==='readback','Invalid catalog mode');
 assert.ok(!env.VERCEL&&env.GITHUB_EVENT_NAME==='workflow_dispatch'&&env.GITHUB_REPOSITORY==='killjoy00/votepredict'&&
  repo?.full_name===env.GITHUB_REPOSITORY&&repo.default_branch==='main'&&env.GITHUB_REF==='refs/heads/main'&&
  env.GITHUB_WORKFLOW_REF===WORKFLOW&&env.GITHUB_RUN_ATTEMPT==='1'&&/^[a-f0-9]{40}$/.test(env.GITHUB_SHA??'')&&
  /^\d{1,20}$/.test(env.GITHUB_RUN_ID??'')&&env.VOTEPREDICT_CATALOG_CI_VERIFIED==='true'&&
  env.VOTEPREDICT_NEON_PROJECT_ID===CATALOG_PROJECT,'Catalog protected manual workflow gate failed');
 assert.equal(input?.mode,mode,'Catalog mode mismatch');
 assert.equal(input?.live_app_sha,REVIEWED_APP_SHA,'Reviewed state-safe deployment must be live');
 assert.equal(input?.release_accepted,'true','Operator must confirm signed-in, alias, quota and cron gates');
 assert.equal(input?.approval,mode==='commit'?'ADMIT_TX_23692':'VERIFY_TX_23692','Explicit operation approval required');
 assert.ok(typeof input?.release_receipt==='string'&&/^https:\/\/github\.com\/killjoy00\/votepredict\/issues\/732#issuecomment-[0-9]+$/.test(input.release_receipt),'Required independently recorded #732 release receipt');
 return {mode,runId:env.GITHUB_RUN_ID,releaseSha:REVIEWED_APP_SHA};
}
