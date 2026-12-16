import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import corpus from '../data/evidence/mn-house-committee-amendment-context-v1.json';
import { readMinnesotaHouseCommitteeEvidence } from '../src/evidence/forecast-evidence-access';

test('all nine public original questions are discoverable by exact person, amendment and meeting keys', () => {
  const counts = {yea:0,nay:0,held:0};
  const identities = new Set<string>();
  const questions = new Set<string>();
  for (const q of corpus.questions) {
    assert.equal(q.candidateKey, `mn:house:94:2026R:${q.committeeId}/${q.meetingId}:${q.meetingOn}:${q.bill}:${q.amendment}`);
    assert(!questions.has(q.candidateKey));
    questions.add(q.candidateKey);
    for (const b of q.ballot) {
      identities.add(b.lrlId);
      const out = readMinnesotaHouseCommitteeEvidence({lrlId:b.lrlId,bill:q.bill,amendment:q.amendment,meetingOn:q.meetingOn});
      assert.equal(out.allowedUse,'context');
      assert.equal(out.availableAt,null);
      assert.equal(out.historicalFeatureEligible,false);
      assert.equal(out.servingAllowed,false);
      assert.equal(out.observation?.lrlId,b.lrlId);
      assert.equal(out.observation?.lrlUrl,`https://www.lrl.mn.gov/legdb/fulldetail?ID=${b.lrlId}`);
      assert.equal(out.question?.candidateKey,q.candidateKey);
      assert.equal(out.question?.kind,'committee_amendment');
      assert.equal(out.question?.isFinalPassage,false);
      assert.equal(out.question?.statedOutcome,'not_adopted');
      assert.deepEqual(out.question?.statedMinutesTally,q.statedMinutesTally);
      assert.equal(out.question?.sources.length,q.bill==='HF4101'?4:5);
      for (const s of out.question!.sources) {
        assert.match(new URL(s.url).hostname,/^(www\.house\.mn\.gov|www\.lrl\.mn\.gov)$/);
        assert.match(s.sha256,/^[a-f0-9]{64}$/);
        assert.ok(Number.isInteger(s.bytes) && s.bytes>0);
      }
      assert(!('ballot' in out.question!));
      if (b.choice==='yea'||b.choice==='nay') {
        assert.equal(out.status,'recorded');
        assert.equal(out.observation?.choice,b.choice);
        counts[b.choice]++;
      } else {
        assert.equal(out.status,'source_conflict_held');
        assert.equal(out.observation?.choice,null);
        counts.held++;
      }
    }
  }
  assert.equal(questions.size,9);
  assert.equal(identities.size,45);
  assert.deepEqual(counts,{yea:67,nay:66,held:1});
});

test('retain the precise March 17 source disagreement without a binary or abstain assignment', () => {
  const query = {lrlId:'15605',bill:'HF4101',amendment:'H4101A2',meetingOn:'2026-03-17'};
  const out = readMinnesotaHouseCommitteeEvidence(query);
  assert.equal(out.status,'source_conflict_held');
  assert.equal(out.observation.choice,null);
  assert.deepEqual(out.observation.sourceReports,{
    lrlId:'15605',meetingMinutesRollCall:'abstain',meetingMinutesOpening:'excused',
    standaloneRollSheet:'absent',normalized:'unresolved_nonbinary',
  });
  assert.deepEqual(out.question.statedMinutesTally,{yea:9,nay:8,abstain:1});
  assert(!out.question.sources.some(s=>s.kind==='officialMinutesPdf'));
  assert(!out.question.sources.some(s=>s.sha256===corpus.excludedSourceReceipts.health_min.sha256));
  assert.match(corpus.excludedSourceReceipts.health_min.reason,/March 17, 2025/);
  // Held on this exact question, yet a different meeting has a verified binary choice.
  const distinct = readMinnesotaHouseCommitteeEvidence({lrlId:'15605',bill:'HF4252',amendment:'H4252A8',meetingOn:'2026-04-16'});
  assert.equal(distinct.observation?.choice,'nay');
});

test('exact matching refuses parent-amendment, mistyped bill, another vote day and unknown voter inference', () => {
  const q = {lrlId:'15504',bill:'HF4252',amendment:'H4252A8',meetingOn:'2026-04-16'};
  assert.equal(readMinnesotaHouseCommitteeEvidence({...q,amendment:'H4252A9'}).status,'question_not_retained');
  assert.equal(readMinnesotaHouseCommitteeEvidence({...q,bill:'HF4492'}).status,'question_not_retained');
  assert.equal(readMinnesotaHouseCommitteeEvidence({...q,meetingOn:'2026-05-04'}).status,'question_not_retained');
  assert.throws(()=>readMinnesotaHouseCommitteeEvidence({...q,amendment:'H4252DE2'}),/Exact LRL ID/);
  const missing = readMinnesotaHouseCommitteeEvidence({...q,lrlId:'1'});
  assert.equal(missing.status,'member_not_observed');
  assert.equal(missing.observation,null);
  assert.equal(missing.missingMeans,'unknown');
  assert.throws(()=>readMinnesotaHouseCommitteeEvidence({...q,meetingOn:'2026-02-30'}),/meeting day/);
});

test('offline package entry point exposes original PDFs, not source availability claims',()=>{
  const stdout = execFileSync('npm',['run','-s','data:evidence:mn-house-committee','--','15504','HF4252','H4252A8','2026-04-16'],{encoding:'utf8'});
  const result = JSON.parse(stdout);
  assert.equal(result.status,'recorded');
  assert.equal(result.observation.choice,'yea');
  assert.equal(result.availableAt,null);
  assert.equal(result.question.parentAmendment,'H4252DE2');
  assert.equal(result.question.sources.find((source:{kind:string})=>source.kind==='officialMinutesPdf').sha256,
    'ac8ad661cf48b8b3e2e3ba02c880b8fe71f792f515e491db102cc83971b22ef1');
});
