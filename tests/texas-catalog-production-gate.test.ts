import test from 'node:test';
import assert from 'node:assert/strict';
import {assertCatalogDispatch,CATALOG_PROJECT,REVIEWED_APP_SHA,WORKFLOW} from '../src/sources/texas/catalog-production-gate';
const env={GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_REPOSITORY:'killjoy00/votepredict',GITHUB_REF:'refs/heads/main',GITHUB_WORKFLOW_REF:WORKFLOW,GITHUB_RUN_ATTEMPT:'1',GITHUB_SHA:'a'.repeat(40),GITHUB_RUN_ID:'123',VOTEPREDICT_CATALOG_CI_VERIFIED:'true',VOTEPREDICT_NEON_PROJECT_ID:CATALOG_PROJECT};
const event={repository:{full_name:env.GITHUB_REPOSITORY,default_branch:'main'},inputs:{mode:'commit',live_app_sha:REVIEWED_APP_SHA,release_accepted:'true',approval:'ADMIT_TX_23692',release_receipt:'https://github.com/killjoy00/votepredict/issues/732#issuecomment-123'}};
test('catalog approval is manual exact-main first-attempt only',()=>{
 assert.equal(assertCatalogDispatch(env,event,'commit').mode,'commit');
 for(const patch of [{GITHUB_EVENT_NAME:'push'},{GITHUB_EVENT_NAME:'pull_request'},{GITHUB_REF:'refs/heads/test'},{GITHUB_RUN_ATTEMPT:'2'},{VOTEPREDICT_CATALOG_CI_VERIFIED:'false'},{VOTEPREDICT_NEON_PROJECT_ID:'other-project'},{VERCEL:'1'},{GITHUB_WORKFLOW_REF:'wrong'}])assert.throws(()=>assertCatalogDispatch({...env,...patch},event,'commit'));
});
test('catalog refuses absent release receipt, wrong release and missing approval',()=>{
 for(const patch of [{live_app_sha:'b'.repeat(40)},{release_accepted:'false'},{release_receipt:'https://example.com'},{approval:'wrong'},{mode:'readback'}])assert.throws(()=>assertCatalogDispatch(env,{...event,inputs:{...event.inputs,...patch}},'commit'));
 assert.equal(assertCatalogDispatch(env,{...event,inputs:{...event.inputs,mode:'readback',approval:'VERIFY_TX_23692'}},'readback').mode,'readback');
});
