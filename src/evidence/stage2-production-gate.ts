import assert from 'node:assert/strict';

export const STAGE2_WORKFLOW = 'killjoy00/votepredict/.github/workflows/stage2-production.yml@refs/heads/main';
export type Stage2Mode = 'commit' | 'readback';

/** Accept only the owner's first manual run of the current main, for the exact operation named. */
export function assertStage2Dispatch(
  env: Record<string, string | undefined>, event: Record<string, unknown>, mode: Stage2Mode,
): void {
  const repo = event.repository as { full_name?: string; default_branch?: string; owner?: { login?: string } } | undefined;
  const sender = event.sender as { login?: string } | undefined;
  const input = event.inputs as Record<string, unknown> | undefined;
  assert(mode === 'commit' || mode === 'readback', 'Invalid Stage 2 mode');
  assert(!env.VERCEL && env.GITHUB_EVENT_NAME === 'workflow_dispatch' &&
    env.GITHUB_REPOSITORY === 'killjoy00/votepredict' && repo?.full_name === env.GITHUB_REPOSITORY &&
    repo.default_branch === 'main' && env.GITHUB_REF === 'refs/heads/main' &&
    env.GITHUB_WORKFLOW_REF === STAGE2_WORKFLOW && env.GITHUB_RUN_ATTEMPT === '1' &&
    sender?.login === repo.owner?.login && Boolean(sender?.login) &&
    /^[a-f0-9]{40}$/.test(env.GITHUB_SHA ?? '') &&
    env.VOTEPREDICT_NEON_PROJECT_ID === 'long-sunset-19921337', 'Stage 2 manual workflow gate failed');
  assert.equal(input?.mode, mode, 'Stage 2 mode mismatch');
  assert.equal(input?.main_sha, env.GITHUB_SHA, 'The approved commit must be the one running');
  assert.equal(input?.approval, mode === 'commit' ? 'ADMIT_STAGE2_20261230' : 'VERIFY_STAGE2_20261230',
    'Explicit Stage 2 approval required');
}
