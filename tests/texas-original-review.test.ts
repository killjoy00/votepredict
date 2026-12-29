import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import type { PoolClient } from 'pg';
import {
  admitTexasProfilesAndFinance, buildPublicTexasProfileBundle, buildStage1TexasProfileFinanceBundle,
} from '../src/sources/texas/profile-finance-admission';
import {
  texasOriginalReceipt, texasPriorOfficeReceipt, texasProvisionalIdentity, type TexasOriginalKind,
} from '../src/sources/texas/original-receipts';
import { texasBillRoles } from '../src/sources/texas/bill-roles';
import companion from '../research/texas-public-source-evidence-20261216.json';

function read<T>(file: string): T {
  const raw = readFileSync('data/texas/' + file);
  return JSON.parse((file.endsWith('.gz') ? gunzipSync(raw) : raw).toString('utf8'));
}
const roster = read<{
  seats: Array<{ seatId: string; lrlMemberId: number | null; electedMemberName: string | null;
    party: string | null; election2026: { sourceUrl?: string; sourceSha256?: string; winnerVotes?: number } }>;
}>('90r-elected-roster-20261225.json');
const original = read<{
  originals: Array<{ url: string; sourceUrl: string; owners: string[]; kind: TexasOriginalKind;
    sourceSha256: string; recordKey?: string; discoverySha256: string | null }>;
  profiles: Array<{ lrlId: number; disposition: string; serviceRows: unknown[] }>;
  provisional: Array<{ seatId: string; party: string; winnerVotes: number }>;
}>('original-receipts-20261227.json');
const { researchReview, holds } = read<{
  researchReview: Array<{ kind: string; key: string; disposition: string; reason: string;
    sourceSha256?: string; eventKey?: string; namedRows?: number }>;
  holds: Array<{ kind: TexasOriginalKind; owner: string | null; url: string; reason: string }>;
}>('original-holds-20261227.json');

test('Texas originals are owner-specific, separate from discovery and explicitly held where unavailable', () => {
  assert.equal(original.originals.length, 686);
  for (const r of original.originals) {
    const receipt = r.recordKey ? texasPriorOfficeReceipt(r.recordKey)
      : texasOriginalReceipt(r.url, r.owners[0], r.kind);
    assert.ok(receipt);
    assert.equal(receipt.sourceSha256, r.sourceSha256);
    assert.equal(receipt.sourceUrl, r.sourceUrl);
    assert.notEqual(receipt.sourceSha256, r.discoverySha256);
    assert.equal(texasOriginalReceipt(r.url, 'A different owner', r.kind), null);
    assert.ok(Date.parse(receipt.usableAfter) <= Date.parse(receipt.fetchedAtUtc));
    if (receipt.publishedOn) {
      assert.ok(receipt.historicalSession);
      assert.ok(Date.parse(receipt.usableAfter) > Date.parse(receipt.publishedOn));
    } else {
      assert.equal(receipt.usableAfter, receipt.fetchedAtUtc);
    }
  }
  assert.equal(holds.length, 691);
  for (const hold of holds) {
    assert.ok(hold.reason);
    if (hold.owner) assert.equal(texasOriginalReceipt(hold.url, hold.owner, hold.kind), null);
  }
});

test('Texas identities 5944–5985 reconcile to elections with distinct identity and service holds', () => {
  const { bundle } = buildStage1TexasProfileFinanceBundle();
  assert.deepEqual(original.profiles.map(p => p.lrlId), Array.from({ length: 42 }, (_, i) => i + 5944));
  assert.equal(original.provisional.length, 28);
  const blocked = new Set<number>();
  for (const p of original.provisional) {
    const seat = roster.seats.find(s => s.seatId === p.seatId)!;
    const id = texasProvisionalIdentity(p.seatId)!;
    assert.equal(id.name, seat.electedMemberName);
    assert.equal(seat.party, p.party);
    assert.equal(seat.election2026.winnerVotes, p.winnerVotes);
    assert.equal(id.swornServiceVerified, false);
    const hold = bundle.seatHolds?.find(h => h.seatId === p.seatId);
    assert.equal(hold?.identity, id);
    assert.equal(hold?.holdKind, id.status + '_identity');
    assert.equal(hold?.sourceSha256, id.sourceSha256);
    for (const candidate of id.candidateLrlIds) blocked.add(candidate);
    if (id.name === 'Tyler Smith') {
      assert.deepEqual(id.candidateLrlIds, [5976, 5977]);
      assert.equal(id.lrlId, null);
    } else {
      assert.equal(id.status, 'provisional');
      assert.equal(id.lrlId, id.candidateLrlIds[0]);
    }
  }
  assert.equal(blocked.size, 29);
  for (const id of [5944, 5946, 5980]) assert.ok(blocked.has(id));
  blocked.add(5985); // HD93 never sworn
  assert.ok(!bundle.profiles.some(p => blocked.has(p.lrlId)));
  assert.ok(!bundle.historicalTerms?.some(t => blocked.has(t.lrlId)));

  const { lrlRosterSources } = read<{ lrlRosterSources: Array<{ session: string; url: string; sha256: string }> }>(
    'identity-crosswalk-20261225.json');
  for (const profile of bundle.profiles) {
    if (profile.session === '90R') {
      const seat = roster.seats.find(s => s.lrlMemberId === profile.lrlId)!;
      assert.equal(profile.officialUrl, seat.election2026.sourceUrl);
      assert.equal(profile.sourceSha256, seat.election2026.sourceSha256);
    } else {
      const source = lrlRosterSources.find(s => s.session === profile.session)!;
      assert.equal(profile.officialUrl, source.url);
      assert.equal(profile.sourceSha256, source.sha256);
    }
  }
});

test('Isolated Texas companion has a decision per item and cannot enter the shared store', async () => {
  assert.equal(companion.forecastEligible, false);
  assert.equal(companion.productionEligible, false);
  const preview = buildPublicTexasProfileBundle();
  assert.equal(preview.scope, companion.scope);
  await assert.rejects(admitTexasProfilesAndFinance({} as PoolClient, preview), /research only/);
  assert.equal(researchReview.length, 152);
  assert.ok(researchReview.every(r => r.disposition === companion.scope && r.reason));
  const keys = new Map(researchReview.map(r => [r.key, r]));
  assert.equal(keys.size, researchReview.length);
  const campaign = companion.candidateGamblingEvidence;
  const final = campaign.campaignSourceFinalReview20261226;
  const statements = campaign.statements.map(row => keys.get(row.key)!);
  assert.equal(statements.length, 24);
  assert.equal(statements.filter(e => e.reason === 'original_unavailable').length, 2);
  assert.equal(statements.filter(e => e.sourceSha256?.length === 64).length, 22);
  for (const row of [...final.reportedPositionEvidence, ...companion.historicalProposalEvidence,
    ...companion.predictionMarketHearingEvidence.hearings, ...companion.predictionMarketHearingEvidence.statements]) {
    assert.ok(keys.has(row.key));
  }
  assert.equal(preview.priorOffices?.length, 18);
  for (const office of preview.priorOffices!) {
    assert.equal(keys.get(office.recordKey)?.reason, 'verified_office_context_only');
    const source = texasPriorOfficeReceipt(office.recordKey)!;
    assert.equal(source.lrlId, office.lrlId);
    assert.equal(source.sourceSha256, office.sourceSha256);
    assert.equal(source.sourceUrl, office.sourceUrl);
  }
  assert.equal(buildStage1TexasProfileFinanceBundle().bundle.priorOffices, undefined);
  for (const e of final.historicalTargetedVoteEvidence) {
    const review = keys.get(e.eventKey)!;
    assert.equal(review.reason, 'outside_session_range');
    assert.equal(review.namedRows, e.namedVotes.length);
  }
});

test('Texas targeted research roles and House records independently match the regular Stage 1 corpus', () => {
  const review = new Map(researchReview.map(r => [r.key, r]));
  const campaign = companion.candidateGamblingEvidence;
  const lead = campaign.campaignLeadGapFollowUp;
  for (const row of [...lead.historicalAuthorship, ...campaign.campaignGapHistoricalAuthorScreen.historicalAuthorship,
    ...campaign.campaignSourceFinalReview20261226.historicalTargetedAuthorship]) {
    const [, session, bill] = row.measureKey.split(':');
    const roles = texasBillRoles(bill, session).filter(r => r.lrlId === row.identityLrlId);
    const decision = review.get(row.measureKey + ':' + row.identityLrlId)!;
    if (session === '77r') {
      assert.equal(roles.length, 0);
      assert.equal(decision.reason, 'outside_session_range');
    } else {
      assert.equal(decision.reason, 'independent_tlo_role');
      // Additional names on a Senate filing are additional primary authors.
      assert.equal(roles.length, 1);
      assert.equal(roles[0].role, bill.startsWith('H') && row.role === 'joint_author' ? 'joint_author' : 'author');
    }
  }
  const texts = read<{ bills: Array<{ billIdentifier: string; stageCode: string }> }>('90r-bill-texts-20261225.json.gz');
  for (const version of companion.prefileVersions) {
    assert.ok(review.has(version.key));
    assert.ok(texts.bills.some(b => b.billIdentifier === version.measureKey.split(':')[2] && b.stageCode === 'I'));
  }
  for (const item of companion.authorRoles) {
    assert.ok(review.has(item.key));
    const seat = roster.seats.find(s => s.lrlMemberId === item.identityLrlId)!;
    assert.ok(texasBillRoles(item.versionKey.split(':')[2], '90R').some(r => r.seatId === seat.seatId));
  }
  for (const session of ['88r', '89r']) {
    const { votes } = read<{ votes: Array<{ eventKey: string; billIdentifier: string; printedYeas: number;
      printedNays: number; recordNumber: number }> }>(`votes/${session}-house-votes.json.gz`);
    for (const event of [...companion.historicalEvents, ...lead.historicalFloorEvidence]) {
      const id = 'key' in event ? event.key : event.eventKey;
      const decision = review.get(id)!;
      assert.equal(decision.namedRows, event.namedVotes.length);
      if (!id.startsWith('tx:' + session + ':house:')) continue;
      const match = votes.find(v => v.eventKey === decision.eventKey)!;
      assert.equal(String(match.recordNumber), id.split(':').at(-1));
      assert.equal(match.billIdentifier, event.measureKey.split(':')[2]);
      assert.equal(match.printedYeas, event.printedCounts.yea ?? 0);
      assert.equal(match.printedNays, event.printedCounts.nay ?? 0);
    }
  }
});

test('A recovered official PDF establishes only the date precision supported by its original', () => {
  const release = texasOriginalReceipt(
    'https://senate.texas.gov/members/d01/press/en/p20260515a.pdf','Bryan Hughes','senate_press');
  assert.ok(release);
  assert.equal(release.historicalSession,'89R');
  assert.equal(release.publishedOn,'2026-05-15');
  assert.equal(release.usableAfter,'2026-05-16T07:00:00Z');
  const issue = texasOriginalReceipt(
    'https://senate.texas.gov/members/d20/nl/en/HinojosaNL2022.pdf',"Juan 'Chuy' Hinojosa",'senate_press');
  assert.ok(issue);
  assert.equal(issue.historicalSession,'87R');
  assert.equal(issue.publishedOn,null);
  assert.equal(issue.usableAfter,issue.fetchedAtUtc);
});
