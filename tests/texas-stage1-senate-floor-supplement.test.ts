import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import zlib from 'node:zlib';

const DATA_PATH = path.resolve('data/texas/senate-floor-votes-supplement-87r-89r-20261230.json.gz');
const MANIFEST_PATH = path.resolve('data/texas/senate-floor-votes-supplement-manifest-20261230.json');
const CROSSWALK_PATH = path.resolve('data/texas/identity-crosswalk-20261225.json');

test('Texas Stage 1 Senate floor vote supplement is verified, exact, and never infers unprinted Yeas on sub-quorum rolls', () => {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  const data = JSON.parse(zlib.gunzipSync(fs.readFileSync(DATA_PATH)).toString('utf8'));
  const crosswalk = JSON.parse(fs.readFileSync(CROSSWALK_PATH, 'utf8'));
  const validIds = new Set<number>(crosswalk.members.map((m: { lrlMemberId: number }) => m.lrlMemberId));

  assert.equal(data.schemaVersion, 'texas-senate-floor-votes-supplement-v1');
  assert.equal(manifest.journalSha256Mismatches, 0);
  assert.equal(manifest.summary.unresolvedSenatorNames, 0);
  assert.equal(manifest.summary.totalUnnamedSenateFloorVotesAudited, 3998);
  assert.equal(manifest.summary.passageUnnamedAudited, 2398);
  assert.equal(manifest.summary.nonPassageUnnamedAudited, 1600);
  assert.equal(data.records.length, 3998);

  const seenKeys = new Set<string>();
  let derivedPassage = 0;
  let derivedNonPassage = 0;
  let hancockIn89Special = 0;

  for (const r of data.records) {
    assert.ok(!seenKeys.has(r.eventKey), `duplicate eventKey ${r.eventKey}`);
    seenKeys.add(r.eventKey);
    assert.match(r.sourceSha256, /^[0-9a-f]{64}$/);
    assert.ok(r.sourceUrl.startsWith('https://journals.senate.texas.gov/'));

    if (r.resolutionKind === 'derived_from_unanimous_tally') {
      assert.equal(r.printedNays, 0);
      assert.equal(r.printedPresentNotVoting, 0);
      assert.equal(r.printedYeas, r.activeSenatorsServing);
      assert.equal(r.ballots.length, r.activeSenatorsServing);
      assert.equal(r.ballotSource, 'derived_from_unanimous_tally');
      const ids = new Set<number>();
      for (const b of r.ballots) {
        assert.ok(validIds.has(b.lrlMemberId), `unknown lrlMemberId ${b.lrlMemberId}`);
        assert.equal(b.choice, 'yea');
        assert.equal(b.ballotSource, 'derived_from_unanimous_tally');
        ids.add(b.lrlMemberId);
        if ((r.session === '891' || r.session === '892') && b.lrlMemberId === 5645) {
          hancockIn89Special += 1;
        }
      }
      assert.equal(ids.size, r.activeSenatorsServing);
      if (r.isPassage) derivedPassage += 1;
      else derivedNonPassage += 1;
    } else if (r.resolutionKind === 'printed_dissent_or_pnv_via_same_as_previous_roll_call') {
      assert.ok(r.referencedEventKey);
      assert.ok(r.ballots.length > 0);
      // Never infer unprinted Yeas on dissent-only rolls
      for (const b of r.ballots) {
        assert.ok(validIds.has(b.lrlMemberId));
        assert.notEqual(b.choice, 'yea');
        assert.equal(b.ballotSource, 'printed_via_same_as_previous_roll_call');
      }
    } else if (r.resolutionKind === 'abbreviated_sub_quorum_yeas_unprinted') {
      assert.equal(r.ballots.length, 0);
      assert.equal(r.gapStatus, 'proven_not_published');
    }
  }

  assert.equal(derivedPassage, 1554);
  assert.equal(derivedNonPassage, 1156);
  assert.equal(hancockIn89Special, 0, 'Kelly Hancock resigned before 891/892 and must not receive derived ballots');
});
