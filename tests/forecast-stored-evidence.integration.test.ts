import { admitFollowup } from '../src/evidence/stage2-followup-admission';
import { loadBillContext } from '../src/evidence/stage2-followup';
import assert from 'node:assert/strict';
import test from 'node:test';
import { Pool, type PoolClient } from 'pg';
import { executeDeepResearch } from '../src/evidence/deep-revision';
import type { DeepResearchRequest } from '../src/evidence/provider';
import { loadMinnesotaUnifiedMemberEvidence, matchesBill, readVerifiedMinnesotaReceiptBridge } from '../src/evidence/minnesota-unified-evidence';
import { isWaveReceipt, STAGE2_VINTAGE } from '../src/evidence/stage2-receipts';
import { loadDeepStoredEvidence } from '../src/forecasting/deep-runtime';
import { captureQuickEvidenceShadow, type QuickEvidenceMemberShadow } from '../src/forecasting/quick-evidence-shadow';
import { loadQuickRuntimeUnifiedEvidencePage, type ForecastRuntimeRequest, type ForecastRuntimeResult } from '../src/forecasting/runtime';
import { pool as appPool } from '../src/lib/db';

const url = process.env.VOTEPREDICT_INTEGRATION_DATABASE_URL;
const local = Boolean(url && ['127.0.0.1', 'localhost'].includes(new URL(url).hostname));

// Runs the real Shadow capture and the real Deep request builder, not only their readers.
test('Profile, Quick, Shadow capture and Deep provider receive one identical stored record set at zero weight', { skip: !local }, async (t) => {
  const pool = new Pool({ connectionString: url, max: 1 });
  const db = await pool.connect();
  const id = async (sql: string, args: unknown[]) => (await db.query<{ id: string }>(sql + ' RETURNING id', args)).rows[0].id;
  try {
    await db.query('BEGIN');
    await db.query('DELETE FROM stage2_receipts');
    const j = await id("INSERT INTO jurisdictions(slug,name,country_code) VALUES('us-mn','Minnesota','US') ON CONFLICT(slug) DO UPDATE SET slug=EXCLUDED.slug", []);
    const c = await id("INSERT INTO chambers(jurisdiction_id,slug,name,kind) VALUES($1,'house','House','lower') ON CONFLICT(jurisdiction_id,slug) DO UPDATE SET slug=EXCLUDED.slug", [j]);
    const s = await id(`INSERT INTO legislative_sessions(jurisdiction_id,slug,name,starts_on,ends_on)
      VALUES($1,'2021-2022','92nd','2021-01-01','2022-12-31') ON CONFLICT(jurisdiction_id,slug) DO UPDATE SET slug=EXCLUDED.slug`, [j]);
    // HF1433 is the second of two bills one committee roll decided.
    const b = await id(`INSERT INTO bills(session_id,originating_chamber_id,identifier,title) VALUES($1,$2,'HF1433','Fixture')
      ON CONFLICT(session_id,identifier) DO UPDATE SET identifier=EXCLUDED.identifier`, [s, c]);
    const l = await id(`INSERT INTO legislators(jurisdiction_id,external_key,name,normalized_name) VALUES($1,'lrl:15510','Samantha Vang','samantha vang')
      ON CONFLICT(jurisdiction_id,external_key) DO UPDATE SET external_key=EXCLUDED.external_key`, [j]);
    const m = await id(`INSERT INTO memberships(legislator_id,session_id,chamber_id,district,party,title,starts_on,ends_on)
      VALUES($1,$2,$3,'40B','DFL','Representative','2021-01-01','2022-12-31')`, [l, s, c]);
    const asOf = '2027-01-01T00:00:00.000Z';
    await admitFollowup(db,'us-mn');
    const context = await loadBillContext(db,'2021-2022','HF1433',Date.parse(asOf));
    assert(context.length > 0 && context.every(r=>r.contextSource==='db' && r.modelWeight===0));
    // Correct one stored row, so agreement below also proves that all four read the database.
    for (const r of readVerifiedMinnesotaReceiptBridge('15510').filter((x) => isWaveReceipt(x.key))) {
      const receipt = matchesBill(r, 'HF1433', '2021-2022') ? { ...r, choice: 'nay' } : r;
      await db.query('INSERT INTO stage2_receipts VALUES($1,$2,$3,$4,$5,$6,$7)',
        ['us-mn', STAGE2_VINTAGE, 'lrl:15510', r.key, r.family, r.usableAfter, receipt]);
    }
    const f = await id(`INSERT INTO forecasts(owner_user_id,target_type,target_kind,bill_id,target_chamber_id,session_id)
      VALUES('fixture','bill','house_floor_passage',$1,$2,$3)`, [b, c, s]);
    const revision = await id(`INSERT INTO forecast_revisions(forecast_id,revision_number,research_mode,model_version,generated_at)
      VALUES($1,1,'quick','member-eb-v1.2-decay180',$2)`, [f, asOf]);
    await db.query(`INSERT INTO forecast_member_predictions(revision_id,membership_id,yes_probability,probability_low,probability_high,evidence_quality)
      VALUES($1,$2,0.6,0,1,'low')`, [revision, m]);

    // Keep the capture's own transaction inside this one.
    const query = (async (sql: string, args?: unknown[]) => /^(BEGIN|COMMIT|ROLLBACK)\b/.test(sql)
      ? { rows: [], rowCount: 0 } : db.query(sql, args)) as unknown as PoolClient['query'];
    t.mock.method(appPool, 'query', query as unknown as typeof appPool.query);
    t.mock.method(appPool, 'connect', (async () => ({ query, release() {} })) as unknown as typeof appPool.connect);

    const subject = { kind: 'bill' as const, billId: b, identifier: 'HF1433', title: 'Fixture', sessionId: s, sessionSlug: '2021-2022' };
    const request = { forecastId: f, chamberId: c, chamberSlug: 'house', chamberName: 'House', subject, researchMode: 'quick', asOf } as ForecastRuntimeRequest;
    const quick = { forecastId: f, revisionId: revision, researchMode: 'quick', modelVersion: 'member-eb-v1.2-decay180', asOf,
      chamber: { id: c }, members: [{ membershipId: m, yesProbability: 0.6 }] } as unknown as ForecastRuntimeResult;

    const profile = await loadMinnesotaUnifiedMemberEvidence(db, {
      legislatorId: l, lrlId: '15510', memberName: 'Samantha Vang', asOf, completeLedger: true });
    const expected = profile.recentRecords.filter((r) => matchesBill(r, 'HF1433', '2021-2022'));
    const keys = expected.map((r) => r.key);
    assert.ok(keys.some((k) => k.includes(':92001:88997:r1:')));
    assert.ok(expected.filter((r) => isWaveReceipt(r.key)).every((r) => r.choice === 'nay'));
    assert.equal(profile.stage2Receipts?.source, 'db');

    const page = await loadQuickRuntimeUnifiedEvidencePage({
      jurisdiction: 'us-mn', membershipId: m, asOf, billIdentifier: 'HF1433', sessionSlug: '2021-2022', limit: 500 });
    assert.deepEqual(page.items.map((r) => r.key), keys);
    assert(page.jurisdiction==='us-mn');
    assert.deepEqual(page.billContext,context);

    assert.equal((await captureQuickEvidenceShadow(request, quick))?.capturedMembers, 1);
    const saved = (await db.query<{ yes_probability: number; context: QuickEvidenceMemberShadow[] }>(
      'SELECT yes_probability, context FROM forecast_member_predictions WHERE revision_id=$1', [revision])).rows[0];
    const shadow = saved.context.find((x) => x.kind === 'quick_evidence_shadow')!;
    assert.deepEqual(shadow.unifiedEvidence?.forecastBill?.records.map((r) => [r.key, r.choice]), expected.map((r) => [r.key, r.choice]));
    assert.deepEqual(shadow.unifiedEvidence?.forecastBill?.billContext,context);
    assert.equal(shadow.unifiedEvidence?.coverageDigestSha256, profile.coverageDigestSha256);
    assert.deepEqual(shadow.unifiedEvidence?.stage2Receipts, { source: 'db', vintage: STAGE2_VINTAGE });
    // Zero weight: the stored records move neither the saved nor the candidate probability.
    assert.equal(saved.yes_probability, 0.6);
    assert.equal(shadow.appliedLogitDelta, 0);
    assert.equal(shadow.servesTraffic, false);

    let received: DeepResearchRequest | undefined;
    const execution = await executeDeepResearch([{ membershipId: m, memberName: 'Samantha Vang', yesProbability: 0.6, evidenceQuality: 0.3 }], {
      forecastId: f, billId: b, chamberId: c, asOf, passageRule: { kind: 'fixed', requiredYes: 1 },
      subject: { identifier: 'HF1433', title: 'Fixture' },
      loadStoredEvidence: (ids) => loadDeepStoredEvidence(ids, subject, asOf),
    }, { name: 'fixture', research: async (input) => { received = input; return { provider: 'fixture', evidence: [] }; } });
    const stored = received?.targets[0].storedEvidence;
    assert.deepEqual(stored?.records.map((r) => [r.key, r.choice]), expected.map((r) => [r.key, r.choice]));
    assert.equal(stored?.coverageDigestSha256, profile.coverageDigestSha256);
    assert.equal(stored?.total, profile.total);
    assert.deepEqual(stored?.billContext,context);
    assert.deepEqual(execution.chamberAfter?.passageProbability, execution.chamberBefore?.passageProbability);
  } finally {
    await db.query('ROLLBACK');
    db.release();
    await pool.end();
  }
});
