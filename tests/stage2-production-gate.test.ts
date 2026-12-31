import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { assertStage2Dispatch, STAGE2_WORKFLOW } from '../src/evidence/stage2-production-gate';

const sha = 'a'.repeat(40);
const env = { GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REPOSITORY: 'killjoy00/votepredict', GITHUB_REF: 'refs/heads/main',
  GITHUB_WORKFLOW_REF: STAGE2_WORKFLOW, GITHUB_RUN_ATTEMPT: '1', GITHUB_SHA: sha, VOTEPREDICT_NEON_PROJECT_ID: 'long-sunset-19921337' };
const event = (inputs: object, sender = 'killjoy00') => ({ inputs, sender: { login: sender },
  repository: { full_name: 'killjoy00/votepredict', default_branch: 'main', owner: { login: 'killjoy00' } } });
const commit = { mode: 'commit', main_sha: sha, approval: 'ADMIT_STAGE2_20261230' };

test('Stage 2 admission needs the owner, the exact main commit, a first attempt and matching approval', () => {
  assertStage2Dispatch(env, event(commit), 'commit');
  assertStage2Dispatch(env, event({ mode: 'readback', main_sha: sha, approval: 'VERIFY_STAGE2_20261230' }), 'readback');
  for (const change of [{ GITHUB_EVENT_NAME: 'push' }, { GITHUB_REF: 'refs/heads/x' }, { GITHUB_RUN_ATTEMPT: '2' },
    { GITHUB_WORKFLOW_REF: 'other' }, { VERCEL: '1' }, { VOTEPREDICT_NEON_PROJECT_ID: 'other' }]) {
    assert.throws(() => assertStage2Dispatch({ ...env, ...change }, event(commit), 'commit'), /gate failed/);
  }
  assert.throws(() => assertStage2Dispatch(env, event(commit, 'someone-else'), 'commit'), /gate failed/);
  assert.throws(() => assertStage2Dispatch(env, event(commit), 'readback'), /mode mismatch/);
  assert.throws(() => assertStage2Dispatch(env, event({ ...commit, main_sha: 'b'.repeat(40) }), 'commit'), /approved commit/);
  assert.throws(() => assertStage2Dispatch(env, event({ ...commit, approval: 'VERIFY_STAGE2_20261230' }), 'commit'), /approval/);
});

test('The Stage 2 production workflow starts only by hand', () => {
  const workflow = readFileSync('.github/workflows/stage2-production.yml', 'utf8');
  const triggers = workflow.slice(workflow.indexOf('\non:'), workflow.indexOf('\npermissions:'));
  assert.match(triggers, /workflow_dispatch:/);
  assert.doesNotMatch(triggers, /\b(?:push|pull_request|schedule|workflow_run|repository_dispatch):/);
});
