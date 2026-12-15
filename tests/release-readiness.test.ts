import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { databaseTargetFingerprint, executionPosture, migrationLedgerDigest, readReleaseBinding } from '../src/operations/release-readiness';
import { assertGreenMainRelease } from '../src/operations/release-ci';
import { verifyOpeningRosterMain } from '../src/operations/2027-opening-roster-activation';
import schema from '../src/operations/release-schema.json';

const entries = readdirSync('migrations').filter(f => f.endsWith('.sql')).sort().map(filename => ({
  filename, checksum: createHash('sha256').update(readFileSync('migrations/' + filename)).digest('hex'),
}));

test('manual release CLI entry loads under the exact workflow command and fails closed without credentials', () => {
  const result = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/check-release-ci.ts'], {
    encoding: 'utf8', timeout: 15_000, env: { ...process.env, GITHUB_TOKEN: '', RELEASE_SHA: 'a'.repeat(40) },
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /GitHub Actions credential required/);
  assert.doesNotMatch(result.stderr, /Transform failed|Top-level await/);
});

test('bundled release schema binds every migration, including changed SQL bytes', () => {
  assert.equal(schema.count, entries.length);
  assert.equal(schema.sha256, migrationLedgerDigest(entries));
  assert.notEqual(schema.sha256, migrationLedgerDigest(entries.slice(1)));
  assert.notEqual(schema.sha256, migrationLedgerDigest([...entries, entries[0]]));
});

test('database binding ignores credentials and pooling but distinguishes endpoint, role and database', () => {
  const original = 'postgresql://owner:secret@ep-example.region.neon.tech/votepredict?sslmode=require';
  const hash = databaseTargetFingerprint(original);
  assert.match(hash!, /^[a-f0-9]{64}$/);
  assert.equal(hash, databaseTargetFingerprint(original.replace(':secret@', ':rotated@').replace('ep-example.', 'ep-example-pooler.')));
  for (const replacement of [original.replace('votepredict', 'other'), original.replace('owner', 'other'), original.replace('ep-example', 'ep-other')])
    assert.notEqual(hash, databaseTargetFingerprint(replacement));
  assert.equal(databaseTargetFingerprint(undefined), null);
  assert.equal(databaseTargetFingerprint('https://example.test/db'), null);
  for (const key of ['host', 'hostaddr', 'port', 'user', 'options', 'service'])
    assert.equal(databaseTargetFingerprint(original + '&' + key + '=other'), null);
});

test('Vercel remains paused even for missing, unknown or requested active modes', () => {
  for (const mode of [undefined, 'readiness', 'paused', 'manual-baseline', 'active']) {
    const posture = executionPosture({ VERCEL: '1', VOTEPREDICT_EXECUTION_MODE: mode });
    assert.equal(posture.forecastsEnabled, false);
    assert.equal(posture.schedulerEnabled, false);
    assert.equal(posture.prospective2027Enabled, false);
    assert.equal(posture.automaticRunsPerDay, 0);
  }
  assert.equal(executionPosture({ VOTEPREDICT_EXECUTION_MODE: 'readiness' }).forecastsEnabled, false);
  assert.equal(executionPosture({}).mode, 'development');
});

function database(ledger = entries, fail = '') {
  const calls: string[] = [];
  let released: boolean | undefined;
  const client = { query: async (sql: string) => {
    calls.push(sql);
    if (fail && sql.includes(fail)) throw new Error('simulated failure');
    return { rows: sql.startsWith('SELECT filename') ? ledger : [{ read_only: 'on', isolation: 'repeatable read' }] };
  }, release: (destroy: boolean) => { released = destroy; } };
  return { db: { connect: async () => client } as never, calls, released: () => released };
}

test('binding verifies one bounded read-only snapshot and rollback; mismatches never pass', async () => {
  const hash = 'a'.repeat(64);
  const mock = database();
  assert.equal((await readReleaseBinding(mock.db, hash, hash)).verified, true);
  assert.equal(mock.calls[0], 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  assert.equal(mock.calls.at(-1), 'ROLLBACK');
  assert.equal(mock.released(), false);
  assert.equal((await readReleaseBinding(database().db, hash, 'b'.repeat(64))).verified, false);
  assert.equal((await readReleaseBinding(database().db, hash, undefined)).verified, false);
  assert.equal((await readReleaseBinding(database(entries.slice(1)).db, hash, hash)).verified, false);
  for (const failure of ['SELECT filename', 'ROLLBACK']) {
    const broken = database(entries, failure);
    await assert.rejects(readReleaseBinding(broken.db, hash, hash));
    assert.equal(broken.calls.at(-1), 'ROLLBACK');
    assert.equal(broken.released(), failure === 'ROLLBACK');
  }
});

test('release CI gate requires latest successful exact-main trusted workflow run', () => {
  const sha = 'a'.repeat(40);
  const green = { head_sha: sha, head_branch: 'main', event: 'push', path: '.github/workflows/ci.yml',
    run_number: 10, run_attempt: 1, status: 'completed', conclusion: 'success' };
  assert.doesNotThrow(() => assertGreenMainRelease(sha, [green]));
  for (const changes of [{ head_sha: 'b'.repeat(40) }, { head_branch: 'topic' }, { event: 'pull_request' },
    { path: '.github/workflows/other.yml' }, { conclusion: 'failure' }, { status: 'in_progress' }])
    assert.throws(() => assertGreenMainRelease(sha, [{ ...green, ...changes }]));
  assert.throws(() => assertGreenMainRelease(sha, [green, { ...green, run_attempt: 2, conclusion: 'failure' }]));
  assert.throws(() => assertGreenMainRelease(sha, []));
});


test('Opening Day preflight requires actual checkout, latest green exact-main CI and main freshness on both sides of lookup',async()=>{
  const sha='a'.repeat(40),stale='b'.repeat(40);
  const current={ref:'refs/heads/main',object:{type:'commit',sha}};
  const green={head_sha:sha,head_branch:'main',event:'push',path:'.github/workflows/ci.yml',
    run_number:10,run_attempt:1,status:'completed',conclusion:'success'};
  function mock(values:{body:unknown;status?:number}[]){
    const calls:string[]=[];
    const fetcher:typeof fetch=async(url,init)=>{
      calls.push(String(url));
      assert.equal(init?.method,'GET');
      assert.equal(init?.redirect,'error');
      assert.equal(new Headers(init?.headers).get('authorization'),'Bearer synthetic-test-token');
      const value=values.shift();
      assert.ok(value,'unexpected request');
      return new Response(JSON.stringify(value.body),{status:value.status??200,headers:{'Content-Type':'application/json'}});
    };
    return {fetcher,calls};
  }
  const run={body:{workflow_runs:[green]}};
  const good=mock([{body:current},run,{body:current}]);
  await verifyOpeningRosterMain(sha,sha,'synthetic-test-token',good.fetcher);
  assert.deepEqual(good.calls,[
    'https://api.github.com/repos/killjoy00/votepredict/git/ref/heads/main',
    'https://api.github.com/repos/killjoy00/votepredict/actions/workflows/ci.yml/runs?head_sha='+sha+'&event=push&per_page=10',
    'https://api.github.com/repos/killjoy00/votepredict/git/ref/heads/main']);
  const noNetwork=mock([]);
  await assert.rejects(verifyOpeningRosterMain(sha,stale,'synthetic-test-token',noNetwork.fetcher),/checkout/);
  await assert.rejects(verifyOpeningRosterMain(sha,sha,undefined,noNetwork.fetcher),/credential/);
  assert.equal(noNetwork.calls.length,0);
  const wrong={body:{...current,object:{...current.object,sha:stale}}};
  const cases:Array<[{body:unknown;status?:number}[],RegExp]>=[
    [[wrong],/main advanced/],
    [[{body:current},run,wrong],/main advanced/],
    [[{body:current},{body:{workflow_runs:[green,{...green,run_attempt:2,conclusion:'failure'}]}}],/Latest exact-main CI/],
    [[{body:current},{body:{workflow_runs:[{...green,event:'pull_request'}]}}],/Latest exact-main CI/],
    [[{body:current},{body:{workflow_runs:[]}}],/Latest exact-main CI/],
    [[{body:{},status:403}],/lookup failed/],
  ];
  for(const [values,pattern] of cases){
    const fixture=mock([...values]);
    await assert.rejects(verifyOpeningRosterMain(sha,sha,'synthetic-test-token',fixture.fetcher),pattern);
  }
});

test('Opening Day workflow keeps both exact-current-main preflights on the manual first-attempt path',()=>{
  const workflow=readFileSync('.github/workflows/opening-day-readiness.yml','utf8');
  assert.match(workflow,/workflow_dispatch:/);
  assert.match(workflow,/actions: read/);
  assert.match(workflow,/github\.run_attempt == 1/);
  const validate='run: node --import tsx scripts/validate-2027-opening-roster-activation.ts';
  assert.equal(workflow.split(validate).length-1,2);
  assert.ok(workflow.indexOf(validate)<workflow.indexOf('name: Read production environment privately'));
  assert.ok(workflow.lastIndexOf(validate)>workflow.indexOf('name: Read production environment privately'));
  assert.ok(workflow.lastIndexOf(validate)<workflow.indexOf('name: Bootstrap and refresh live'));
});

test('readiness hides the live smoke control and rejects direct fixture requests before fixture access', () => {
  for (const env of [{ VERCEL: '1' }, { VERCEL: '1', VOTEPREDICT_EXECUTION_MODE: 'active' },
    { VOTEPREDICT_EXECUTION_MODE: 'readiness' }, { VOTEPREDICT_EXECUTION_MODE: 'paused' }]) {
    assert.equal(executionPosture(env).forecastsEnabled, false);
  }
  assert.equal(executionPosture({}).forecastsEnabled, true);
  const route = readFileSync('src/app/api/operations/release-smoke/route.ts', 'utf8');
  const post = route.slice(route.indexOf('export async function POST()'));
  const auth = post.indexOf('await requireOwner()');
  const guard = post.indexOf('if (!executionPosture().forecastsEnabled)');
  const lookup = post.indexOf('await currentSession()');
  assert.ok(auth >= 0 && guard > auth && lookup > guard);
  const denied = post.slice(guard, lookup);
  assert.match(denied, /FORECAST_EXECUTION_PAUSED/);
  assert.match(denied, /return NextResponse\.json/);
  assert.match(denied, /status: 409/);
  assert.doesNotMatch(denied, /pool\.|currentFixture\(|currentSession\(|INSERT INTO/);
  const page = readFileSync('src/app/dashboard/operations/page.tsx', 'utf8');
  assert.match(page, /releaseSmokeEnabled=\{executionPosture\(\).forecastsEnabled\}/);
  const desk = readFileSync('src/app/dashboard/operations/operations-desk.tsx', 'utf8');
  assert.match(desk, /releaseSmokeEnabled = false/);
  assert.match(desk, /releaseSmokeEnabled \? <ReleaseSmokePanel \/> :/);
  assert.match(desk, /Live release smoke is paused/);
});
