import test from 'node:test';
import assert from 'node:assert/strict';
import { getSf3414OsbProceduralVote, SF3414_OSB_PROCEDURAL_VOTE, sf3414ProceduralYeaNames, sf3414OsbSupportNames } from '../src/gambling/osb-procedural.js';

test('SF3414 procedural vote has the official 15-50 tally', () => {
  assert.equal(SF3414_OSB_PROCEDURAL_VOTE.tally, '15-50');
  assert.equal(SF3414_OSB_PROCEDURAL_VOTE.yesNames.length, 15);
  assert.equal(SF3414_OSB_PROCEDURAL_VOTE.noNames.length, 50);
});

test('a yes on failed referral is preserved but not substantive OSB support', () => {
  const vote = getSf3414OsbProceduralVote('Nick A. Frentz');
  assert.equal(vote?.choice, 'yea');
  assert.equal(vote?.supportsOsb, undefined);
});

test('a procedural no is retained but is not automatically scored as OSB opposition', () => {
  const vote = getSf3414OsbProceduralVote('John J. Marty');
  assert.equal(vote?.choice, 'nay');
  assert.equal(vote?.supportsOsb, undefined);
});

test('all 65 procedural choices stay available without a substantive support list', () => {
  assert.equal(sf3414ProceduralYeaNames().length, 15);
  assert.deepEqual(sf3414OsbSupportNames(), []);
  assert.equal(new Set([...SF3414_OSB_PROCEDURAL_VOTE.yesNames, ...SF3414_OSB_PROCEDURAL_VOTE.noNames]).size, 65);
  for (const member of SF3414_OSB_PROCEDURAL_VOTE.yesNames) {
    const vote=getSf3414OsbProceduralVote(member);
    assert.equal(vote?.choice,'yea');
    assert.equal(vote?.supportsOsb,undefined);
  }
  for (const member of SF3414_OSB_PROCEDURAL_VOTE.noNames) {
    const vote=getSf3414OsbProceduralVote(member);
    assert.equal(vote?.choice,'nay');
    assert.equal(vote?.supportsOsb,undefined);
  }
});
