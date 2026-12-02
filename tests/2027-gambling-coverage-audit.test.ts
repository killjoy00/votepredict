import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// This is an audit of a dated source-review receipt, not an evidence loader.
// It must never be consumed as a second serving evidence store.
const audit = JSON.parse(readFileSync(
  "docs/evaluation/source-proof/2027-gambling-coverage-baseline-20261202.json",
  "utf8",
)) as {
  members: Array<{
    lrlId: string; seat: string; cohort: string;
    proposalSpecificHistoricalRollReview?: Array<{ eventRef: string; classification: string }>;
    proposalSpecificSponsorshipReview: Array<{ ref: string; status: string }>;
    publicSearchReview?: { statements?: Array<{ sourceProof?: { bodySha256?: string } }> };
  }>;
  newPublisherRollReviews: {
    reviews: Array<{ id: string; bill: string; session: string; amendment: string; motion: string; passed: boolean; sourceUrl: string; amendmentUrl: string; baseUrl: string; originalRetentionVerified: boolean; productionAdmissionVerified: boolean; servingEligible: boolean; modelWeight: number; oralAmendment?: string[]; choices: Array<{ lrlId: string; historicalName: string; historicalDistrict: string; historicalParty: string; projectedRosterMember: boolean; choice: string; classification: string }> }>;
    summary: { rolls: number; publishedEntries: number; namedYeaNay: number; projectedNamedYeaNay: number; projectedMembersWithNamedChoices: number; unionIncludingPendingNewRolls: number };
  };
  sourceEvents: Array<{ id: string; is_passage: boolean; vote_kind: string; amendment_ref?: string; proposalReview?: { amendmentUrl?: string; verification?: string } }>;
  sponsorshipSourceReviews: Array<{ id: string; session: string; identifier: string; originalBodyRetentionVerified: boolean }>;
  sponsorshipReviewSummary: { billStatusPagesReviewed: number; all: { memberBillPairs: number; withSponsorship: number } };
  reviewedEvidenceCoverage: { all: { withReconciledSubstantiveRoll: number; withCorroboratedAuthorship: number; withAttributedPolicyStatement: number; withAnyOfTheseThree: number; withVerifiedOriginalStatementAwaitingAdmission: number } };
};

test("gambling audit covers the projected roster once with 51 incoming members", () => {
  assert.equal(audit.members.length, 201);
  assert.equal(new Set(audit.members.map(m => m.lrlId)).size, 201);
  assert.equal(new Set(audit.members.map(m => m.seat)).size, 201);
  assert.equal(audit.members.filter(m => m.cohort === "incoming").length, 51);
  assert.equal(audit.members.filter(m => m.cohort === "incoming" && m.publicSearchReview).length, 51);
});

test("gambling audit does not encode procedural votes as substantive positions", () => {
  const events = new Map(audit.sourceEvents.map(event => [event.id, event]));
  for (const member of audit.members) {
    for (const roll of member.proposalSpecificHistoricalRollReview ?? []) {
      const event = events.get(roll.eventRef);
      assert.ok(event, roll.eventRef);
      const exactAmendment = event.vote_kind === "amendment" &&
        event.amendment_ref === "A110" &&
        event.proposalReview?.verification === "official_published_roll_full_name_and_choice_reconciliation" &&
        event.proposalReview?.amendmentUrl === "https://www.lrl.mn.gov/archive/minutes/senate/2024/taxes/20240314/taxes_20240314_SF1949-A110-Amendment.pdf";
      assert.ok(event.is_passage || exactAmendment, roll.eventRef);
      assert.ok(["supportive", "opposed"].includes(roll.classification));
    }
  }
});

test("gambling sponsorship receipt references deduplicate member-bill relationships", () => {
  const sources = new Map(audit.sponsorshipSourceReviews.map(source => [source.id, source]));
  assert.equal(sources.size, audit.sponsorshipSourceReviews.length);
  assert.equal(sources.size, audit.sponsorshipReviewSummary.billStatusPagesReviewed);
  assert.equal(new Set(audit.sponsorshipSourceReviews.map(s => `${s.session}:${s.identifier}`)).size, sources.size);
  assert.ok(sources.size >= 61);
  let count = 0;
  for (const member of audit.members) {
    const seen = new Set<string>();
    for (const relationship of member.proposalSpecificSponsorshipReview) {
      assert.ok(sources.has(relationship.ref));
      assert.ok(!seen.has(relationship.ref));
      assert.equal(sources.get(relationship.ref)?.originalBodyRetentionVerified, false);
      assert.equal(relationship.status, "official_author_list_checked_original_retention_pending");
      seen.add(relationship.ref);
      count++;
    }
  }
  assert.equal(count, audit.sponsorshipReviewSummary.all.memberBillPairs);
  assert.ok(count >= 155);
  assert.equal(audit.members.filter(m => m.proposalSpecificSponsorshipReview.length > 0).length, audit.sponsorshipReviewSummary.all.withSponsorship);
});

test("gambling audit evidence coverage is a union rather than a sum of evidence types", () => {
  const members = audit.members;
  const roll = (m: typeof members[number]) => Boolean(m.proposalSpecificHistoricalRollReview?.length);
  const authorship = (m: typeof members[number]) => Boolean(m.proposalSpecificSponsorshipReview.length);
  const statement = (m: typeof members[number]) => Boolean(m.publicSearchReview?.statements?.length);
  assert.deepEqual(audit.reviewedEvidenceCoverage.all, {
    total: 201,
    withReconciledSubstantiveRoll: members.filter(roll).length,
    withCorroboratedAuthorship: members.filter(authorship).length,
    withAttributedPolicyStatement: members.filter(statement).length,
    withAnyOfTheseThree: members.filter(m => roll(m) || authorship(m) || statement(m)).length,
    withVerifiedOriginalStatementAwaitingAdmission: members.filter(m => m.publicSearchReview?.statements?.some(s => s.sourceProof?.bodySha256)).length,
  });
});

test("new publisher amendment reviews stay separate from retained canonical votes and procedural referrals", () => {
  const { reviews, summary } = audit.newPublisherRollReviews;
  const roster = new Set(audit.members.map(m => m.lrlId));
  const expected = { A21: [8, 4, 1, true], A28: [9, 10, 2, false], A31: [9, 11, 1, false], A33: [8, 9, 4, false] } as const;
  assert.equal(reviews.length, 4);
  assert.equal(new Set(reviews.map(r => r.id)).size, reviews.length);
  let published = 0, named = 0, projectedNamed = 0;
  const projectedMembers = new Set<string>();
  for (const r of reviews) {
    assert.equal(r.bill, "HF2000");
    assert.equal(r.session, "2023-2024");
    assert.equal(r.originalRetentionVerified, false);
    assert.equal(r.productionAdmissionVerified, false);
    assert.equal(r.servingEligible, false);
    assert.equal(r.modelWeight, 0);
    assert.ok(r.sourceUrl.startsWith("https://www.house.mn.gov/"));
    assert.ok(r.amendmentUrl.startsWith("https://www.house.mn.gov/comm/docs/"));
    assert.ok(r.baseUrl.startsWith("https://www.revisor.mn.gov/"));
    assert.equal(r.motion, "Adopt " + r.amendment + (r.amendment === "A33" ? " as orally amended" : ""));
    if (r.amendment === "A33") assert.equal(r.oralAmendment?.length, 2);
    assert.equal(new Set(r.choices.map(c => c.lrlId)).size, r.choices.length);
    assert.deepEqual([r.choices.filter(c => c.choice === "yea").length, r.choices.filter(c => c.choice === "nay").length, r.choices.filter(c => c.choice === "excused").length, r.passed], expected[r.amendment as keyof typeof expected]);
    for (const c of r.choices) {
      assert.equal(c.projectedRosterMember, roster.has(c.lrlId));
      assert.ok(c.historicalName && c.historicalDistrict && c.historicalParty);
      assert.ok(["yea", "nay", "excused"].includes(c.choice));
      assert.equal(c.classification, c.choice === "yea" ? "supportive" : c.choice === "nay" ? "opposed" : "unknown");
      published++;
      if (c.choice !== "excused") {
        named++;
        if (c.projectedRosterMember) {
          projectedNamed++;
          projectedMembers.add(c.lrlId);
        }
      }
    }
  }
  assert.equal(summary.rolls, reviews.length);
  assert.equal(summary.publishedEntries, published);
  assert.equal(summary.namedYeaNay, named);
  assert.equal(summary.projectedNamedYeaNay, projectedNamed);
  assert.equal(summary.projectedMembersWithNamedChoices, projectedMembers.size);
  const previouslyCovered = audit.members.filter(m => m.proposalSpecificHistoricalRollReview?.length || m.proposalSpecificSponsorshipReview.length || m.publicSearchReview?.statements?.length).map(m => m.lrlId);
  assert.equal(summary.unionIncludingPendingNewRolls, new Set([...previouslyCovered, ...projectedMembers]).size);
});
