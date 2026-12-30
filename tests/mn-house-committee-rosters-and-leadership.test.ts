import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const DATA_PATH = path.resolve('data/evidence/mn-house-committee-rosters-and-leadership-2021-2028-20261230.json');
const MANIFEST_PATH = path.resolve('data/evidence/mn-house-committee-rosters-and-leadership-manifest-20261230.json');

test('Minnesota House committee rosters and chamber leadership 2021-2026 reconcile printed counts and session LRL IDs', () => {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  const data = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'));

  assert.equal(data.schemaVersion, 'mn-house-committee-rosters-and-leadership-v1');
  assert.equal(manifest.summary.committeeCountMismatches, 0);
  assert.equal(data.sessions.length, 4);

  const byLeg = new Map<number, (typeof data.sessions)[number]>(
    data.sessions.map((s: { legislature: number }) => [s.legislature, s]),
  );

  // Target 2021-2026 biennia (92nd, 93rd, 94th) must have 100% LRL identity resolution and exact printed count match
  for (const leg of [92, 93, 94]) {
    const sess = byLeg.get(leg);
    assert.ok(sess, `missing legislature ${leg}`);
    assert.match(sess.sources.comrosterPdf.sha256, /^[0-9a-f]{64}$/);
    assert.match(sess.sources.lrlHouseRoster.sha256, /^[0-9a-f]{64}$/);
    assert.ok(sess.sources.chamberLeadership);
    assert.match(sess.sources.chamberLeadership.sha256, /^[0-9a-f]{64}$/);
    assert.ok(sess.committees.length >= 25);
    assert.ok(sess.chamberLeadership.length >= 20);

    for (const c of sess.committees) {
      assert.ok(c.committeeName.length > 0);
      assert.equal(c.countMatchesPrinted, true, `count mismatch on ${leg} ${c.committeeName}`);
      for (const m of c.members) {
        if (m.vacant) {
          assert.equal(m.lrlId, null);
        } else {
          assert.match(String(m.lrlId), /^\d+$/, `unresolved member ${m.printedName} on ${leg} ${c.committeeName}`);
        }
      }
    }

    for (const leader of sess.chamberLeadership) {
      assert.match(String(leader.lrlId), /^\d+$/);
      assert.equal(leader.verifiedInSessionLrlRoster, true, `leader ${leader.fullName} not in ${leg} LRL roster`);
    }
  }

  // Spot-check known historical chairs & speakers
  const s92 = byLeg.get(92)!;
  assert.ok(s92.chamberLeadership.some((l: { role: string; lrlId: string }) => l.role === 'Speaker of the House' && l.lrlId === '12266'));
  const s94 = byLeg.get(94)!;
  assert.ok(s94.chamberLeadership.some((l: { role: string; lrlId: string }) => l.role === 'Speaker of the House' && l.lrlId === '15498'));
  // 94th power-sharing co-chairs
  const ag94 = s94.committees.find((c: { committeeName: string }) => c.committeeName === 'Agriculture Finance and Policy');
  assert.ok(ag94);
  const coChairs = ag94.members.filter((m: { role: string }) => m.role === 'co_chair');
  assert.equal(coChairs.length, 2);
});
