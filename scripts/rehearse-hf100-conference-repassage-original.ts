import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import receipt from '../data/evidence/mn-hf100-conference-repassage-original-20261216.json';
import reviewedRoster from '../tests/fixtures/senate-hf100-apr28-reviewed-roll.json';
import {proveExactSenateJournalPassagePdf} from '../src/sources/minnesota/senate-journal-passage-proof';

async function main() {
  if(process.argv.length!==3) throw new Error('Pass one original May 19 Senate journal PDF');
  const {url:sourceUrl,occurredOn}=receipt;
  // Reuse only the official same-session LRL name/ID aliases. This day's active
  // binding is independently checked by the event/session membership join and
  // the all-ballot stable-ID digest at the forecast-input boundary.
  const names=reviewedRoster.roster.map(r=>({...r,startsOn:occurredOn,endsOn:occurredOn}));
  const proof=await proveExactSenateJournalPassagePdf(readFileSync(process.argv[2]),
    {sha256:receipt.sourcePdfSha256,byteLength:receipt.sourcePdfByteLength},{...receipt,sourceUrl},names);
  const pairs=proof.ballots.map(b=>[b.legislatorId,b.choice]).sort(([a],[b])=>a<b?-1:a>b?1:0);
  assert.equal(proof.kind,'repassage');
  assert.equal(proof.extractedTextSha256,receipt.extractedTextSha256);
  assert.deepEqual([proof.questionPdfPage,proof.resultPdfPage],[receipt.questionPdfPage,receipt.resultPdfPage]);
  assert.equal(new Set(pairs.map(p=>p[0])).size,receipt.namedChoices);
  assert.equal(proof.ballots.filter(b=>b.proxyCastBy).length,receipt.explicitProxyVotes);
  assert.equal(createHash('sha256').update(JSON.stringify(pairs)).digest('hex'),receipt.lrlBallotSha256);
  console.log('Verified original conference repassage; 66 unique named choices, including eight Rule 40 entries.');
}
void main().catch((error:unknown)=>{console.error(error);process.exitCode=1;});
