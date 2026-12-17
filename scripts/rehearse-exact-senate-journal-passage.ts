/** Offline published-original rehearsal. Input must be the retained exact HF100 original, no downloads or writes. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { proveExactSenateJournalPassagePdf } from '../src/sources/minnesota/senate-journal-passage-proof.js';
import type { ExactSenatePassageExpectation } from '../src/sources/minnesota/senate-journal-passage-proof.js';
import type { MembershipCandidate } from '../src/sources/minnesota/member-reconciliation.js';

async function main(){
  const path = process.argv[2];
  if (!path || process.argv.length !== 3) throw Error('Pass the exact retained official PDF as one local file.');
  const fixture = JSON.parse(readFileSync(new URL('../tests/fixtures/senate-hf100-apr28-reviewed-roll.json', import.meta.url), 'utf8')) as {
    receipt: { sha256: string; byteLength: number }; expected: ExactSenatePassageExpectation;
    roster: MembershipCandidate[]; expectedTextSha256: string; expectedProxyCount: number;
  };
  const proof = await proveExactSenateJournalPassagePdf(
    new Uint8Array(readFileSync(path)), fixture.receipt, fixture.expected, fixture.roster,
  );
  assert.equal(proof.extractedTextSha256, fixture.expectedTextSha256);
  assert.deepEqual([proof.questionPdfPage, proof.resultPdfPage], [290, 291]);
  assert.equal(proof.ballots.length, 67);
  const explicitProxyVotes = proof.ballots.filter(b => b.proxyCastBy).length;
  assert.equal(explicitProxyVotes, fixture.expectedProxyCount);
  assert.equal(proof.canonicalWriteAllowed, false);
  const { ballots, ...receipt } = proof;
  const pairs=ballots.map(b=>[b.legislatorId,b.choice]).sort(([a],[b])=>a<b?-1:a>b?1:0);
  assert.equal(new Set(pairs.map(b=>b[0])).size,67);
  const lrlBallotSha256=createHash('sha256').update(JSON.stringify(pairs)).digest('hex');
  process.stdout.write(JSON.stringify({ ...receipt, namedChoices: ballots.length, explicitProxyVotes, lrlBallotSha256 }) + '\n');
}
void main().catch(error=>{console.error(error);process.exitCode=1;});
