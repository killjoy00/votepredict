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
  assert.ok(sources.size >= 55);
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
  assert.ok(count >= 137);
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
