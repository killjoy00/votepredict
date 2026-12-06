import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// This is an audit of a dated source-review receipt, not an evidence loader.
// It must never be consumed as a second serving evidence store.
type FinanceLead = { contributor_reg:string; organization:string; distinct_rows:number; evidence_rows:number; exact_pdf_rows:number; bulk_exact_rows:number; bulk_retained_rows:number; same_report_retained_rows:number; filing_url_leads:string[]|null };
type FinanceCoverage = { total:number; withHistoricalOrganizationLeads:number; organizationMemberPairs:number; distinctStoredMemberTransactionRows:number; exactOriginalVerifiedHistoricalTransactionRows:number; withExact2026ReportAndV2Summary:number };
type IssueRef = { type: string; ref: string; choice: string; retainedOriginal?: boolean };
const audit = JSON.parse(readFileSync(
  "docs/evaluation/source-proof/2027-gambling-coverage-baseline-20261202.json",
  "utf8",
)) as {
  members: Array<{
    lrlId: string; seat: string; cohort: string; party: string;
    financeContextReview: { status:string; organizationLeads:FinanceLead[]; exact2026PreGeneralSummary:null|{ registration:string; reviewSha256:string; validationSha256:string; originalSha256:string; bytes:number; reportUrl:string; verification:string }; positionInferenceAllowed:boolean; modelWeight:number };
    issueEvidenceMatrix: Record<string, { direct: IssueRef[]; package: IssueRef[]; leads: IssueRef[]; presentPosition: string; status: string; productionAdmission: string }>;
    proposalSpecificHistoricalRollReview?: Array<{ eventRef: string; classification: string }>;
    proposalSpecificSponsorshipReview: Array<{ ref: string; status: string }>;
    publicSearchReview?: { statements?: Array<{ topic: string; classification: string; sourceProof?: { bodySha256?: string; admittedReviewSha256?: string } }> };
  }>;
  financeContextReview: { registryIds:string[]; groups:Record<string,FinanceCoverage>; positionInferenceAllowed:boolean; modelWeight:number };
  issueEvidenceMatrix: { topics: string[]; rows: number; cells: number; groups: Record<string, Record<string, { direct: number; packageOnly: number; leadOnly: number; unknown: number; byEvidenceType: Record<string, number> }>> };
  newPublisherRollReviews: {
    reviews: Array<{ id: string; bill: string; session: string; amendment: string; motion: string; passed: boolean; sourceUrl: string; amendmentUrl: string; baseUrl: string; originalRetentionVerified: boolean; productionAdmissionVerified: boolean; servingEligible: boolean; modelWeight: number; oralAmendment?: string[]; choices: Array<{ lrlId: string; historicalName: string; historicalDistrict: string; historicalParty: string; projectedRosterMember: boolean; choice: string; classification: string }> }>;
    summary: { rolls: number; publishedEntries: number; namedYeaNay: number; projectedNamedYeaNay: number; projectedMembersWithNamedChoices: number; unionIncludingPendingNewRolls: number };
  };
  sourceEvents: Array<{ id: string; is_passage: boolean; vote_kind: string; amendment_ref?: string; proposalReview?: { amendmentUrl?: string; verification?: string } }>;
  sponsorshipSourceReviews: Array<{ id: string; session: string; identifier: string; originalBodyRetentionVerified: boolean }>;
  sponsorshipReviewSummary: { billStatusPagesReviewed: number; all: { memberBillPairs: number; withSponsorship: number } };
  reviewedEvidenceCoverage: { all: { withReconciledSubstantiveRoll: number; withCorroboratedAuthorship: number; withAttributedPolicyStatement: number; withAnyOfTheseThree: number; withVerifiedOriginalStatementAwaitingAdmission: number; withAdmittedOriginalStatement: number } };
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
      const exactPullTabAmendment = event.id === "V20" && event.vote_kind === "amendment" &&
        event.amendment_ref === "Anderson P. E. journal pp. 7162–7163" &&
        event.proposalReview?.verification === "official_published_roll_full_name_and_choice_reconciliation" &&
        event.proposalReview?.amendmentUrl === "https://www.house.mn.gov/cco/journals/2023-24/J0427058.htm";
      assert.ok(event.is_passage || exactAmendment || exactPullTabAmendment, roll.eventRef);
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
    withVerifiedOriginalStatementAwaitingAdmission: members.filter(m => m.publicSearchReview?.statements?.some(s => s.sourceProof?.bodySha256 && !s.sourceProof?.admittedReviewSha256)).length,
    withAdmittedOriginalStatement: members.filter(m => m.publicSearchReview?.statements?.some(s => s.sourceProof?.admittedReviewSha256)).length,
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

test("all projected members have explicit issue cells, exact references, and no inferred current position", () => {
  const topics = ["sports","mobile_sports","retail_sports","tribal_exclusivity","racing","charitable","electronic_pulltabs","casino_expansion","online_emerging","tax_revenue_regulation","safeguards","general_expansion","lottery"];
  assert.deepEqual(audit.issueEvidenceMatrix.topics, topics);
  assert.equal(audit.issueEvidenceMatrix.rows, 201);
  assert.equal(audit.issueEvidenceMatrix.cells, 201 * topics.length);
  for (const member of audit.members) {
    assert.deepEqual(Object.keys(member.issueEvidenceMatrix), topics);
    for (const [topic, cell] of Object.entries(member.issueEvidenceMatrix)) {
      assert.equal(cell.presentPosition, "unknown");
      assert.equal(cell.productionAdmission, "not_certified");
      assert.equal(cell.status, cell.direct.length ? "proposal_specific_source_reviewed" : cell.package.length ? "package_context_only" : cell.leads.length ? "cross_agent_lead_pending" : "unknown_no_reviewed_issue_evidence");
      const refs = [...cell.direct, ...cell.package, ...cell.leads];
      assert.equal(new Set(refs.map(ref => ref.type + ":" + ref.ref)).size, refs.length);
      for (const ref of refs) {
        if (ref.type === "reconciled_roll") {
          const v = member.proposalSpecificHistoricalRollReview?.find(r => r.eventRef === ref.ref);
          assert.ok(v, ref.ref);
          assert.equal(ref.choice, v.classification === "supportive" ? "yea" : "nay");
        } else if (ref.type === "new_publisher_roll") {
          const choice = audit.newPublisherRollReviews.reviews.find(r => r.id === ref.ref)?.choices.find(c => c.lrlId === member.lrlId);
          assert.ok(choice?.projectedRosterMember);
          assert.ok(["yea","nay"].includes(ref.choice));
          assert.equal(ref.choice, choice.choice);
        } else if (ref.type === "sponsorship") {
          assert.ok(member.proposalSpecificSponsorshipReview.some(r => r.ref === ref.ref));
          assert.equal(ref.choice, "listed_author");
        } else if (ref.type === "candidate_statement" || ref.type === "representative_testimony" || ref.type === "representative_statement") {
          assert.match(ref.ref, /^statement:[0-9]+$/);
          assert.ok(member.publicSearchReview?.statements?.[Number(ref.ref.split(":")[1])]);
        } else if (ref.type === "amendment_motion") {
          const raw = JSON.parse(readFileSync("docs/evaluation/source-proof/2027-gambling-coverage-baseline-20261202.json", "utf8"));
          const motion = raw.amendmentMotionReviews.records.find((r: {id:string}) => r.id === ref.ref);
          assert.ok(motion);
          assert.equal(motion.lrlId, member.lrlId);
          assert.equal(ref.choice, "moved_amendment");
          assert.ok(motion.issueTopics.includes(topic) || (motion.packageTopics ?? []).includes(topic));
          assert.equal(cell.direct.includes(ref), motion.issueTopics.includes(topic));
          assert.equal(motion.namedVoteVerified, false);
          assert.equal(motion.servingEligible, false);
          assert.equal(motion.modelWeight, 0);
        } else {
          assert.equal(ref.type, "cross_agent_vote");
          if (member.lrlId === "15701") {
            assert.equal(topic, "lottery");
            assert.ok(cell.leads.includes(ref) || cell.direct.includes(ref));
            if (cell.direct.includes(ref)) {
              assert.match(ref.ref, /^additionalGovernmentVoteLeads:[01245]$/);
              assert.equal(ref.choice,"yea");
              assert.equal(ref.retainedOriginal,false);
            }
          } else {
            assert.ok(["15524","15496"].includes(member.lrlId));
            assert.ok(["charitable","tax_revenue_regulation"].includes(topic));
            assert.ok(cell.package.includes(ref));
            assert.match(ref.ref,/^governmentVotePackageHandoffs:[01]$/);
            assert.equal(ref.retainedOriginal,false);
          }
        }
      }
    }
  }
  // A broad anti-expansion questionnaire is not opposition to a casino or a sportsbook.
  const claussen = audit.members.find(m => m.lrlId === "15658")!;
  assert.equal(claussen.issueEvidenceMatrix.general_expansion.direct.length, 1);
  assert.equal(claussen.issueEvidenceMatrix.casino_expansion.direct.length, 0);
  assert.equal(claussen.issueEvidenceMatrix.mobile_sports.direct.length, 0);
  // A sports package is context, not a standalone mobile, tribal, or safeguard vote.
  for (const m of audit.members) {
    const mobile = m.issueEvidenceMatrix.mobile_sports;
    for (const ref of mobile.direct) {
      // Direct, individually attributed mobile-policy evidence may be discovered.
      // Package passage and procedure must never become an isolated mobile choice.
      assert.ok(["representative_statement", "candidate_statement", "representative_testimony"].includes(ref.type));
      const statement = m.publicSearchReview?.statements?.[Number(ref.ref.split(":")[1])];
      assert.ok(statement);
      assert.equal(statement.topic, "mobile_sports");
      assert.equal(ref.choice, statement.classification);
    }
    assert.ok(!mobile.package.some(r => r.ref === "V15" || r.ref === "V19"));
  }
  const cumings = audit.members.find(m => m.lrlId === "15698")!;
  assert.equal(cumings.issueEvidenceMatrix.sports.direct[0].choice, "conditional");
  assert.equal(cumings.issueEvidenceMatrix.safeguards.direct[0].choice, "conditional");
  const olson = audit.members.find(m => m.lrlId === "15701")!;
  assert.equal(olson.issueEvidenceMatrix.lottery.direct.length, 5);
  assert.equal(olson.issueEvidenceMatrix.lottery.leads.length, 1);
});

test("issue coverage reconciles by cohort, chamber, party, and evidence type", () => {
  const groups = {
    all: audit.members,
    incoming: audit.members.filter(m => m.cohort === "incoming"),
    returning: audit.members.filter(m => m.cohort === "returning"),
    house: audit.members.filter(m => m.seat.startsWith("house:")),
    senate: audit.members.filter(m => m.seat.startsWith("senate:")),
    DFL: audit.members.filter(m => m.party === "DFL"),
    R: audit.members.filter(m => m.party === "R"),
  };
  for (const [key, members] of Object.entries(groups)) {
    for (const topic of audit.issueEvidenceMatrix.topics) {
      const cells = members.map(m => m.issueEvidenceMatrix[topic]);
      const counts = audit.issueEvidenceMatrix.groups[key][topic];
      assert.equal(counts.direct, cells.filter(c => c.direct.length > 0).length);
      assert.equal(counts.packageOnly, cells.filter(c => !c.direct.length && c.package.length > 0).length);
      assert.equal(counts.leadOnly, cells.filter(c => !c.direct.length && !c.package.length && c.leads.length > 0).length);
      assert.equal(counts.unknown, cells.filter(c => !c.direct.length && !c.package.length && !c.leads.length).length);
      assert.equal(counts.direct + counts.packageOnly + counts.leadOnly + counts.unknown, members.length);
      for (const [type, count] of Object.entries(counts.byEvidenceType)) {
        assert.equal(count, cells.filter(c => [...c.direct,...c.package,...c.leads].some(r => r.type === type)).length);
      }
    }
  }
});

test("finance remains separate from policy direction; exact original summary is not itemized transaction verification",()=>{
  const c=audit.financeContextReview;
  assert.equal(c.positionInferenceAllowed,false);
  assert.equal(c.modelWeight,0);
  assert.deepEqual([...c.registryIds].sort(),["30315","30555","30563","30750","40550","40889"]);
  for(const m of audit.members){
    const f=m.financeContextReview;
    assert.equal(f.positionInferenceAllowed,false);
    assert.equal(f.modelWeight,0);
    assert.equal(f.status,f.organizationLeads.length?"historical_organization_transaction_leads_original_not_verified":"no_matching_organization_lead_in_bounded_screen");
    assert.equal(new Set(f.organizationLeads.map(x=>x.contributor_reg+":"+x.organization)).size,f.organizationLeads.length);
    for(const lead of f.organizationLeads){
      assert.ok(c.registryIds.includes(lead.contributor_reg));
      assert.ok(lead.distinct_rows>0 && lead.evidence_rows>=lead.distinct_rows);
      assert.equal(lead.exact_pdf_rows,0);
      assert.equal(lead.bulk_exact_rows,0);
      assert.equal(lead.bulk_retained_rows,0);
      assert.equal(lead.same_report_retained_rows,0);
      for(const url of lead.filing_url_leads??[])assert.equal(new URL(url).protocol,"https:");
    }
    if(f.exact2026PreGeneralSummary){
      const v=f.exact2026PreGeneralSummary;
      for(const h of [v.reviewSha256,v.validationSha256,v.originalSha256])assert.match(h,/^[0-9a-f]{64}$/);
      assert.match(v.registration,/^[0-9]+$/);
      assert.ok(v.bytes>0);
      assert.match(v.verification,/aggregate only; schedule not reviewed/);
      assert.equal(new URL(v.reportUrl).protocol,"https:");
    }
  }
  const groups={all:audit.members,incoming:audit.members.filter(m=>m.cohort==="incoming"),returning:audit.members.filter(m=>m.cohort==="returning"),house:audit.members.filter(m=>m.seat.startsWith("house:")),senate:audit.members.filter(m=>m.seat.startsWith("senate:")),DFL:audit.members.filter(m=>m.party==="DFL"),R:audit.members.filter(m=>m.party==="R")};
  for(const [name,ms] of Object.entries(groups)){
    const leads=ms.flatMap(m=>m.financeContextReview.organizationLeads);
    assert.deepEqual(c.groups[name],{total:ms.length,withHistoricalOrganizationLeads:ms.filter(m=>m.financeContextReview.organizationLeads.length).length,organizationMemberPairs:leads.length,distinctStoredMemberTransactionRows:leads.reduce((n,l)=>n+l.distinct_rows,0),exactOriginalVerifiedHistoricalTransactionRows:leads.reduce((n,l)=>n+l.exact_pdf_rows,0),withExact2026ReportAndV2Summary:ms.filter(m=>m.financeContextReview.exact2026PreGeneralSummary!==null).length});
  }
  assert.equal(c.groups.all.withHistoricalOrganizationLeads,86);
  assert.equal(c.groups.all.distinctStoredMemberTransactionRows,269);
  assert.equal(c.groups.all.withExact2026ReportAndV2Summary,201);
  assert.equal(c.groups.incoming.withExact2026ReportAndV2Summary,51);
});

test("reviewed racetrack context binds only exact projected seats and cannot become directional evidence", () => {
  const raw = JSON.parse(readFileSync("docs/evaluation/source-proof/2027-gambling-coverage-baseline-20261202.json", "utf8")) as {
    districtContextSourcePlan: { municipalityDistrictReview: {
      links: Array<{ id: string; venue: string; seat: string; lrlId: string; premisesSource: string; districtSource: string;
        originalRetentionVerified: boolean; productionAdmissionVerified: boolean; positionInferenceAllowed: boolean; servingEligible: boolean; canonicalWriteAllowed: boolean; modelWeight: number }>;
      coverage: { distinctVenues: number; distinctProjectedMembers: number; houseDistrictLinks: number; senateDistrictLinks: number; remainingMembersWithoutVerifiedFacilityLink: number };
      holds: Array<{ venue: string; chamber: string; candidateDistricts: string[] }>;
    } };
    members: Array<{ lrlId: string; seat: string; districtContextReferences?: string[] }>;
  };
  const context = raw.districtContextSourcePlan.municipalityDistrictReview;
  const links = context.links;
  assert.equal(new Set(links.map(l => l.id)).size, links.length);
  assert.deepEqual(links.map(l => [l.venue, l.seat, l.lrlId]), [
    ["Running Aces", "house:32A", "15476"],
    ["Running Aces", "senate:32", "15691"],
    ["Canterbury Park", "senate:54", "15701"],
    ["Grand Portage Lodge and Casino", "house:3A", "15623"],
    ["Grand Portage Lodge and Casino", "senate:3", "15577"],
    ["Shooting Star Casino Hotel, Mahnomen", "house:2B", "15458"],
    ["Shooting Star Casino Hotel, Mahnomen", "senate:2", "15395"],
    ["Prairie’s Edge Casino Resort", "house:15A", "15664"],
    ["Prairie’s Edge Casino Resort", "senate:15", "15688"],
    ["Grand Casino Hinckley", "house:11B", "15534"],
    ["Grand Casino Hinckley", "senate:11", "15445"],
    ["Seven Clans Warroad Casino", "house:1A", "15538"],
    ["Seven Clans Warroad Casino", "senate:1", "15485"],
    ["Seven Clans Thief River Falls Casino", "house:1A", "15538"],
    ["Seven Clans Thief River Falls Casino", "senate:1", "15485"],
    ["Black Bear Casino", "house:11A", "15660"],
    ["Black Bear Casino", "senate:11", "15445"],
    ["Shooting Star Casino, Bagley", "house:2B", "15458"],
    ["Shooting Star Casino, Bagley", "senate:2", "15395"],
    ["Seven Clans Red Lake Casino and Bingo", "senate:2", "15395"],
    ["Jackpot Junction Casino Hotel", "house:15B", "15665"],
    ["Jackpot Junction Casino Hotel", "senate:15", "15688"],
    ["Northern Lights Casino", "house:2B", "15458"],
    ["Northern Lights Casino", "senate:2", "15395"],
    ["Fond-du-Luth Casino", "house:8A", "15636"],
    ["Fond-du-Luth Casino", "senate:8", "15537"],
    ["White Oak Casino", "house:2B", "15458"],
    ["White Oak Casino", "senate:2", "15395"],
    ["Mystic Lake Casino Hotel", "house:54B", "15684"],
    ["Mystic Lake Casino Hotel", "senate:54", "15701"],
    ["Little Six Casino", "senate:54", "15701"],
    ["Grand Casino Mille Lacs", "house:10A", "15659"],
    ["Grand Casino Mille Lacs", "senate:10", "15580"],
  ]);
  for (const l of links) {
    assert.equal(new URL(l.premisesSource).protocol, "https:");
    assert.equal(new URL(l.districtSource).protocol, "https:");
    assert.equal(l.originalRetentionVerified, false);
    assert.equal(l.productionAdmissionVerified, false);
    assert.equal(l.positionInferenceAllowed, false);
    assert.equal(l.servingEligible, false);
    assert.equal(l.canonicalWriteAllowed, false);
    assert.equal(l.modelWeight, 0);
    const member = raw.members.find(m => m.lrlId === l.lrlId);
    assert.ok(member);
    assert.equal(member.seat, l.seat);
    assert.ok(member.districtContextReferences?.includes(l.id));
    const issueMember = audit.members.find(m => m.lrlId === l.lrlId)!;
    assert.ok(Object.values(issueMember.issueEvidenceMatrix).every(cell =>
      [...cell.direct, ...cell.package, ...cell.leads].every(ref => ref.ref !== l.id)));
  }
  for (const m of raw.members) {
    assert.deepEqual(m.districtContextReferences ?? [], links.filter(l => l.lrlId === m.lrlId).map(l => l.id));
  }
  assert.deepEqual(context.coverage, {
    distinctVenues: new Set(links.map(l => l.venue)).size,
    distinctProjectedMembers: new Set(links.map(l => l.lrlId)).size,
    houseDistrictLinks: links.filter(l => l.seat.startsWith("house:")).length,
    senateDistrictLinks: links.filter(l => l.seat.startsWith("senate:")).length,
    remainingMembersWithoutVerifiedFacilityLink: raw.members.filter(m => !m.districtContextReferences?.length).length,
  });
  assert.ok(context.holds.some(h => h.venue === "Canterbury Park" && h.chamber === "house" &&
    h.candidateDistricts.includes("54A") && h.candidateDistricts.includes("54B")));
  assert.ok(!links.some(l => l.venue === "Canterbury Park" && l.seat.startsWith("house:")));
});

test("named HF778 safeguards amendment motions are proposals, not roll calls or mobile legalization positions", () => {
  const raw = JSON.parse(readFileSync("docs/evaluation/source-proof/2027-gambling-coverage-baseline-20261202.json", "utf8"));
  const motions = raw.amendmentMotionReviews.records.filter((r: {bill:string}) => r.bill === "HF778") as Array<{id:string;lrlId:string;outcome:string;classification:string;namedVoteVerified:boolean;originalRetentionVerified:boolean;productionAdmissionVerified:boolean;servingEligible:boolean;canonicalWriteAllowed:boolean;modelWeight:number}>;
  assert.equal(motions.length, 5);
  assert.equal(new Set(motions.map(m=>m.lrlId)).size, 5);
  assert.equal(motions.filter(m=>m.outcome==="adopted").length, 4);
  assert.equal(motions.find(m=>m.lrlId==="15541")?.outcome, "not_adopted");
  for(const motion of motions) {
    assert.equal(motion.classification,"supportive");
    assert.equal(motion.namedVoteVerified,false);
    assert.equal(motion.originalRetentionVerified,false);
    assert.equal(motion.productionAdmissionVerified,false);
    assert.equal(motion.servingEligible,false);
    assert.equal(motion.canonicalWriteAllowed,false);
    assert.equal(motion.modelWeight,0);
    const member = audit.members.find(m=>m.lrlId===motion.lrlId)!;
    assert.ok(member.issueEvidenceMatrix.safeguards.direct.some(r=>r.type==="amendment_motion"&&r.ref===motion.id));
    assert.ok(!member.issueEvidenceMatrix.mobile_sports.direct.some(r=>r.ref===motion.id));
  }
  assert.ok(audit.issueEvidenceMatrix.groups.all.safeguards.direct >= 6);
});


test("October 2024 Knudsen debate reservations and Davis 2023 open-all objection remain proposal-specific", () => {
  const raw = JSON.parse(readFileSync("docs/evaluation/source-proof/2027-gambling-coverage-baseline-20261202.json", "utf8"));
  const knudsen = raw.members.find((m: {lrlId:string}) => m.lrlId === "15592");
  const davis = raw.members.find((m: {lrlId:string}) => m.lrlId === "15594");
  for (const topic of ["sports","safeguards"]) {
    const refs = knudsen.issueEvidenceMatrix[topic].direct.filter((r:IssueRef)=>r.type==="candidate_statement");
    assert.equal(refs.length,1);
    assert.equal(refs[0].choice,"conditional");
    assert.equal(refs[0].retainedOriginal,false);
  }
  assert.ok(!knudsen.issueEvidenceMatrix.tribal_exclusivity.direct.some((r:IssueRef)=>r.type==="candidate_statement"));
  assert.ok(davis.issueEvidenceMatrix.electronic_pulltabs.direct.some((r:IssueRef)=>r.type==="representative_statement"&&r.choice==="opposed"&&r.retainedOriginal===false));
  assert.match(davis.publicSearchReview.statements[0].proposal,/HF1938/);
  assert.equal(knudsen.publicSearchReview.statements[0].publishedDate,"2024-10-09");
});


test("terminal gambling supplement readback is distinct from reviewed-only evidence",()=>{
  const raw=JSON.parse(readFileSync("docs/evaluation/source-proof/2027-gambling-coverage-baseline-20261202.json","utf8"));
  const t=raw.integrationCheckpoint.recovery.terminalReadback;
  assert.equal(t.conclusion,"success");
  assert.equal(t.newExactReviews,3);
  assert.equal(t.grantedAdvisoryLocks,0);
  assert.equal(t.servingEligible,false);
  assert.equal(t.modelWeight,0);
  assert.deepEqual(Object.keys(t.reviewHashes).sort(),["15658","15693","15698"]);
  for(const [id,hash] of Object.entries(t.reviewHashes)){
    assert.match(String(hash),/^[a-f0-9]{64}$/);
    const member=audit.members.find(m=>m.lrlId===id)!;
    const statement=member.publicSearchReview?.statements?.find(s=>s.sourceProof?.admittedReviewSha256===hash);
    assert.ok(statement?.sourceProof?.bodySha256);
  }
  assert.equal(audit.reviewedEvidenceCoverage.all.withAdmittedOriginalStatement,3);
  assert.equal(audit.reviewedEvidenceCoverage.all.withVerifiedOriginalStatementAwaitingAdmission,0);
  const igo=audit.members.find(m=>m.lrlId==="15540")!;
  const heintzeman=audit.members.find(m=>m.lrlId==="15435")!;
  assert.ok(igo.issueEvidenceMatrix.sports.direct.some(r=>r.type==="representative_statement"&&r.choice==="supportive"&&r.retainedOriginal===false));
  assert.ok(igo.issueEvidenceMatrix.safeguards.direct.some(r=>r.type==="representative_statement"&&r.choice==="conditional"));
  assert.ok(heintzeman.issueEvidenceMatrix.sports.direct.some(r=>r.type==="representative_statement"&&r.choice==="conditional"));
  for(const m of [igo,heintzeman])for(const topic of ["mobile_sports","retail_sports","tribal_exclusivity"]){
    assert.ok(!m.issueEvidenceMatrix[topic].direct.some(r=>r.type==="representative_statement"));
  }
});


test("December 2 second returning batch preserves narrow historical safeguards and exclusivity attribution",()=>{
  const raw=JSON.parse(readFileSync("docs/evaluation/source-proof/2027-gambling-coverage-baseline-20261202.json","utf8"));
  const member=(id:string)=>raw.members.find((m:{lrlId:string})=>m.lrlId===id);
  const cases=[["15595","sports","supportive"],["15595","safeguards","supportive"],["15428","electronic_pulltabs","opposed"],["15596","electronic_pulltabs","supportive"],["15541","safeguards","supportive"],["15597","tribal_exclusivity","opposed"]];
  for(const [id,topic,choice] of cases){
    const m=member(id);
    const refs=m.issueEvidenceMatrix[topic].direct.filter((r:IssueRef)=>r.type==="representative_statement"&&r.choice===choice);
    assert.equal(refs.length,1);
    assert.equal(refs[0].retainedOriginal,false);
    const s=m.publicSearchReview.statements[Number(refs[0].ref.split(":")[1])];
    assert.equal(s.topic,topic);
    assert.equal(s.classification,choice);
    assert.equal(s.archivePreflight.exactUrlSourceReceiptCount,0);
    assert.equal(s.archivePreflight.exactUrlCanonicalSourceRows,0);
    assert.equal(m.issueEvidenceMatrix[topic].presentPosition,"unknown");
    for(const t of ["mobile_sports","retail_sports","casino_expansion"])assert.ok(!m.issueEvidenceMatrix[t].direct.some((r:IssueRef)=>r.type==="representative_statement"));
  }
  assert.equal(member("15537").publicSearchReview.status,"no_additional_attributed_gambling_statement_found_in_this_screen");
  assert.ok(!member("15537").publicSearchReview.statements);
  assert.match(member("15541").publicSearchReview.statements[0].proposal,/SF1949/);
  assert.match(member("15428").publicSearchReview.statements[0].qualification,/not a verbatim personally spoken quote/);
});


test("December 3 official House statements distinguish restoration from restriction and preserve unanswered screens",()=>{
  const raw=JSON.parse(readFileSync("docs/evaluation/source-proof/2027-gambling-coverage-baseline-20261202.json","utf8"));
  const member=(id:string)=>raw.members.find((m:{lrlId:string})=>m.lrlId===id);
  for(const [id,index,choice,date] of [["15301",0,"supportive","2025-02-21"],["15301",1,"opposed","2023-04-19"],["15347",0,"opposed","2023-05-05"]] as const){
    const m=member(id);
    const s=m.publicSearchReview.statements[index];
    const c=m.issueEvidenceMatrix.electronic_pulltabs;
    assert.equal(s.publishedDate,date);
    assert.equal(s.classification,choice);
    assert.equal(s.archivePreflight.exactUrlSourceReceiptCount,0);
    assert.equal(s.archivePreflight.exactUrlCanonicalSourceRows,0);
    assert.ok(c.direct.some((ref:IssueRef)=>ref.type==="representative_statement"&&ref.ref==="statement:"+index&&ref.choice===choice&&ref.retainedOriginal===false));
    assert.equal(c.presentPosition,"unknown");
    for(const topic of ["sports","mobile_sports","retail_sports","casino_expansion","tribal_exclusivity"])assert.ok(!m.issueEvidenceMatrix[topic].direct.some((ref:IssueRef)=>ref.type==="representative_statement"));
  }
  for(const id of ["15580","15534","15445","10709"]){
    const m=member(id);
    assert.equal(m.publicSearchReview.status,"no_additional_attributed_gambling_statement_found_in_this_screen");
    assert.ok(!m.publicSearchReview.statements);
  }
  assert.match(member("15445").publicSearchReview.notes,/panelist/);
  assert.equal(raw.returningIndividualReview.additionalStatementScreen.remaining,raw.members.filter((m:{cohort:string;publicSearchReview?:unknown})=>m.cohort==="returning"&&!m.publicSearchReview).length);
});


test("December 3 hearing quotes and Harder context do not establish specific licensing votes",()=>{
  const raw=JSON.parse(readFileSync("docs/evaluation/source-proof/2027-gambling-coverage-baseline-20261202.json","utf8"));
  const member=(id:string)=>raw.members.find((m:{lrlId:string})=>m.lrlId===id);
  for(const [id,topic,index] of [["15429","sports",0],["15429","safeguards",1],["15600","sports",0],["15601","electronic_pulltabs",0]] as const){
    const m=member(id),s=m.publicSearchReview.statements[index],c=m.issueEvidenceMatrix[topic];
    assert.equal(s.topic,topic);
    assert.equal(s.classification,"conditional");
    assert.equal(s.archivePreflight.exactUrlSourceReceiptCount,0);
    assert.equal(s.archivePreflight.exactUrlCanonicalSourceRows,0);
    assert.ok(c.direct.some((ref:IssueRef)=>ref.type==="representative_statement"&&ref.ref==="statement:"+index&&ref.choice==="conditional"&&ref.retainedOriginal===false));
    assert.equal(c.presentPosition,"unknown");
    for(const t of ["mobile_sports","retail_sports","tribal_exclusivity"])assert.ok(!m.issueEvidenceMatrix[t].direct.some((ref:IssueRef)=>ref.type==="representative_statement"));
  }
  for(const id of ["15564","15647","15489"]){
    assert.ok(!member(id).publicSearchReview.statements);
    assert.equal(member(id).publicSearchReview.status,"no_additional_attributed_gambling_statement_found_in_this_screen");
  }
  assert.equal(member("15564").publicSearchReview.sourceLeads[0].kind,"reported_amendment_offer");
  assert.equal(member("15489").publicSearchReview.sourceLeads[0].kind,"unverified_bill_authorship_lead");
});


test("December 3 Gruenhagen source reuse and Frentz historical conditional answer remain narrow",()=>{
  const raw=JSON.parse(readFileSync("docs/evaluation/source-proof/2027-gambling-coverage-baseline-20261202.json","utf8"));
  const member=(id:string)=>raw.members.find((m:{lrlId:string})=>m.lrlId===id);
  for(const [id,topic] of [["15350","safeguards"],["15481","sports"]] as const){
    const m=member(id),s=m.publicSearchReview.statements[0];
    assert.equal(s.topic,topic);
    assert.equal(s.classification,"conditional");
    assert.ok(m.issueEvidenceMatrix[topic].direct.some((r:IssueRef)=>r.type==="representative_statement"&&r.ref==="statement:0"&&r.choice==="conditional"&&r.retainedOriginal===false));
    assert.equal(m.issueEvidenceMatrix[topic].presentPosition,"unknown");
    for(const t of ["mobile_sports","retail_sports","tribal_exclusivity"])assert.ok(!m.issueEvidenceMatrix[t].direct.some((r:IssueRef)=>r.type==="representative_statement"));
  }
  const reuse=member("15350").publicSearchReview.statements[0].archivePreflight;
  assert.equal(reuse.exactUrlCanonicalSourceRows,1);
  assert.equal(reuse.retainedOriginalCount,0);
  assert.match(reuse.canonicalContentSha256,/^[0-9a-f]{64}$/);
  assert.match(member("15350").publicSearchReview.statements[0].historicalOffice,/House 18B/);
  assert.match(member("15481").publicSearchReview.statements[0].historicalOffice,/Senate 19/);
  assert.equal(member("15542").publicSearchReview.sourceLeads[0].kind,"publisher_extract_full_page_unavailable");
  for(const id of ["15542","15627","15645","15483"])assert.ok(!member(id).publicSearchReview.statements);
});


test("December 3 racetrack retail and pull-tab restoration statements stay historical and do not imply mobile or tribal licensing",()=>{
  const raw=JSON.parse(readFileSync("docs/evaluation/source-proof/2027-gambling-coverage-baseline-20261202.json","utf8"));
  const member=(id:string)=>raw.members.find((m:{lrlId:string})=>m.lrlId===id);
  for(const [id,topic,index,choice] of [["15602","retail_sports",0,"supportive"],["15602","racing",1,"conditional"],["15604","electronic_pulltabs",0,"supportive"],["15544","electronic_pulltabs",0,"supportive"]] as const){
    const m=member(id), s=m.publicSearchReview.statements[index], c=m.issueEvidenceMatrix[topic];
    assert.equal(s.topic,topic);
    assert.equal(s.classification,choice);
    assert.equal(s.archivePreflight.exactUrlSourceReceiptCount,0);
    assert.equal(s.archivePreflight.exactUrlCanonicalSourceRows,0);
    assert.ok(c.direct.some((r:IssueRef)=>r.type==="representative_statement"&&r.ref==="statement:"+index&&r.choice===choice&&r.retainedOriginal===false));
    assert.equal(c.presentPosition,"unknown");
    assert.equal(c.productionAdmission,"not_certified");
    for(const t of ["mobile_sports","tribal_exclusivity","casino_expansion"])assert.ok(!m.issueEvidenceMatrix[t].direct.some((r:IssueRef)=>r.type==="representative_statement"));
  }
  assert.match(member("15602").publicSearchReview.statements[0].qualification,/Exact bill version not established/);
  assert.match(member("15544").publicSearchReview.statements[0].proposal,/HF733/);
  assert.equal(member("15603").publicSearchReview.sourceLeads[0].kind,"nondirectional_agenda_comment");
  for(const id of ["15603","15646","15561"])assert.ok(!member(id).publicSearchReview.statements);
  for(const id of ["15646","15561"])assert.equal(member(id).publicSearchReview.sourceLeads[0].kind,"unanswered_questionnaire");
});

test("HF1938 exact tied pull-tab amendment reconciles existing canonical choices without duplicating or inferring current positions", () => {
  const raw = JSON.parse(readFileSync("docs/evaluation/source-proof/2027-gambling-coverage-baseline-20261202.json", "utf8"));
  const event = raw.sourceEvents.find((e:{id:string})=>e.id==="V20");
  assert.equal(event.canonicalVoteEventId,"7ab938a0-aad4-4c4c-9c4c-09d0a7d5563b");
  assert.equal(event.canonicalMotionLabel,"CALENDAR FOR THE DAY");
  assert.equal(event.is_passage,false);
  assert.equal(event.passed,false);
  assert.deepEqual(event.proposalReview.sourceRoll,{yea:64,nay:64,matched:128,missing:0,extra:0});
  assert.equal(event.proposalReview.versionUrl,"https://www.revisor.mn.gov/bills/93/2023/0/HF/1938/versions/2/");
  assert.match(event.proposalReview.archiveStatus,/no matching retained blob/);
  const choices=event.proposalReview.choices as Array<{lrlId:string;sourceName:string;historicalName:string;historicalParty:string;historicalDistrict:string;choice:string}>;
  assert.equal(choices.length,128);
  assert.equal(new Set(choices.map(c=>c.lrlId)).size,128);
  assert.equal(choices.filter(c=>c.choice==="yea").length,64);
  assert.equal(choices.filter(c=>c.choice==="nay").length,64);
  assert.equal(choices.find(c=>c.sourceName==="O'Neill")?.lrlId,"15409");
  assert.equal(choices.find(c=>c.sourceName==="Spk. Hortman")?.choice,"nay");
  let count=0;
  for(const m of audit.members){
    const choice=choices.find(c=>c.lrlId===m.lrlId);
    const refs=m.issueEvidenceMatrix.electronic_pulltabs.direct.filter(r=>r.ref==="V20");
    assert.equal(refs.length,choice?1:0);
    if(choice){
      count++;
      assert.equal(refs[0].choice,choice.choice);
      assert.ok(choice.historicalParty&&choice.historicalDistrict);
    }
    for(const [topic,cell] of Object.entries(m.issueEvidenceMatrix)){
      assert.equal(cell.presentPosition,"unknown");
      if(topic!=="electronic_pulltabs")assert.ok(![...cell.direct,...cell.package,...cell.leads].some(r=>r.ref==="V20"));
    }
  }
  assert.equal(count,80);
  for(const id of ["15560","15366","12268","15605","15606","15545"]){
    const m=raw.members.find((x:{lrlId:string})=>x.lrlId===id);
    assert.equal(m.publicSearchReview.status,"no_additional_attributed_gambling_statement_found_in_this_screen");
    assert.ok(!m.publicSearchReview.statements);
  }
  assert.equal(raw.returningIndividualReview.additionalStatementScreen.remaining,raw.members.filter((m:{cohort:string;publicSearchReview?:unknown})=>m.cohort==="returning"&&!m.publicSearchReview).length);
});


test("December 3 Mekeland HF733 and Davids gas-pump lottery observations preserve historical scope",()=>{
  const raw=JSON.parse(readFileSync("docs/evaluation/source-proof/2027-gambling-coverage-baseline-20261202.json","utf8"));
  const member=(id:string)=>raw.members.find((m:{lrlId:string})=>m.lrlId===id);
  for(const [id,topic,classification,date] of [["15500","electronic_pulltabs","supportive","2025-02-21"],["10123","lottery","opposed","2014-03-25"]] as const){
    const m=member(id),s=m.publicSearchReview.statements[0],c=m.issueEvidenceMatrix[topic];
    assert.equal(s.topic,topic);
    assert.equal(s.classification,classification);
    assert.equal(s.publishedDate,date);
    assert.equal(s.archivePreflight.exactUrlSourceReceiptCount,0);
    assert.equal(s.archivePreflight.exactUrlCanonicalSourceRows,0);
    assert.ok(c.direct.some((ref:IssueRef)=>ref.type==="representative_statement"&&ref.ref==="statement:0"&&ref.choice===classification&&ref.retainedOriginal===false));
    assert.equal(c.presentPosition,"unknown");
    assert.equal(c.productionAdmission,"not_certified");
    for(const t of ["sports","mobile_sports","retail_sports","tribal_exclusivity","casino_expansion","online_emerging"])assert.ok(!m.issueEvidenceMatrix[t].direct.some((ref:IssueRef)=>ref.type==="representative_statement"));
  }
  assert.match(member("15500").publicSearchReview.statements[0].proposal,/HF733/);
  assert.match(member("10123").publicSearchReview.statements[0].historicalOffice,/House 28B/);
  assert.match(member("10123").publicSearchReview.statements[0].proposal,/gas pumps/);
  for(const id of ["15626","15491","15632","15643"]){
    const m=member(id);
    assert.equal(m.publicSearchReview.status,"no_additional_attributed_gambling_statement_found_in_this_screen");
    assert.ok(!m.publicSearchReview.statements);
  }
  assert.equal(raw.returningIndividualReview.additionalStatementScreen.remaining,raw.members.filter((m:{cohort:string;publicSearchReview?:unknown})=>m.cohort==="returning"&&!m.publicSearchReview).length);
});


test("December 3 returning screens retain direct proposal context and reject attribution from referral or legislative summaries",()=>{
  const raw=JSON.parse(readFileSync("docs/evaluation/source-proof/2027-gambling-coverage-baseline-20261202.json","utf8"));
  const member=(id:string)=>raw.members.find((m:{lrlId:string})=>m.lrlId===id);
  const cases=[["15360","electronic_pulltabs",0,"opposed"],["15607","electronic_pulltabs",0,"opposed"],["15608","electronic_pulltabs",0,"supportive"],["15455","general_expansion",0,"opposed"],["15476","tribal_exclusivity",0,"opposed"],["15476","retail_sports",1,"supportive"],["15476","racing",2,"opposed"],["15476","electronic_pulltabs",3,"opposed"]] as const;
  for(const [id,topic,index,choice] of cases){
    const m=member(id),s=m.publicSearchReview.statements[index],c=m.issueEvidenceMatrix[topic];
    assert.equal(s.topic,topic);
    assert.equal(s.classification,choice);
    assert.equal(s.archivePreflight.exactUrlSourceReceiptCount,0);
    assert.equal(s.archivePreflight.exactUrlCanonicalSourceRows,0);
    assert.ok(c.direct.some((r:IssueRef)=>r.type===(id==="15455"?"candidate_statement":"representative_statement")&&r.ref==="statement:"+index&&r.choice===choice&&r.retainedOriginal===false));
    assert.equal(c.presentPosition,"unknown");
    assert.equal(c.productionAdmission,"not_certified");
  }
  for(const id of ["15360","15607","15608","15455","15476"])assert.ok(!member(id).issueEvidenceMatrix.mobile_sports.direct.some((r:IssueRef)=>["candidate_statement","representative_statement"].includes(r.type)));
  assert.equal(member("15455").publicSearchReview.statements[0].publishedDate,null);
  assert.match(member("15455").publicSearchReview.statements[0].sourceUrl,/election\/1498$/);
  for(const id of ["15487","15409","15653","15438","15314","15609","15611"])assert.ok(!member(id).publicSearchReview.statements);
  assert.equal(raw.returningIndividualReview.committeeQuestionFollowup.classification,"procedural_only");
  assert.equal(raw.returningIndividualReview.committeeQuestionFollowup.additionalQuestion.status,"exact_proposal_scope_hold");
  assert.equal(raw.returningIndividualReview.additionalStatementScreen.remaining,raw.members.filter((m:{cohort:string;publicSearchReview?:unknown})=>m.cohort==="returning"&&!m.publicSearchReview).length);
});


test("retention census assigns each reviewed source a unique routing disposition without authorizing acquisition or admission",()=>{
  const raw=JSON.parse(readFileSync("docs/evaluation/source-proof/2027-gambling-coverage-baseline-20261202.json","utf8"));
  const q=JSON.parse(readFileSync("docs/evaluation/source-proof/2027-gambling-original-source-queue-20261202.json","utf8"));
  const inventory=raw.retentionFollowupInventory;
  const rows=inventory.rows as Array<{key:string;urls:string[];references:string[];types:string[];admittedStatementRefs:unknown[];firstBatchIds:string[];governmentRefs:string[];exclusions:string[];disposition:string;preflight:{metadataRows:number;retainedMetadataBodies:number;receipts:number;validRetainedReceipts:number}}>;
  assert.equal(rows.length,inventory.total);
  assert.equal(new Set(rows.map(r=>r.key)).size,rows.length);
  const counts:Record<string,number>={};
  for(const r of rows){
    counts[r.disposition]=(counts[r.disposition]??0)+1;
    assert.ok(r.urls.length);
    assert.equal(new Set(r.references).size,r.references.length);
    assert.ok(r.preflight.validRetainedReceipts<=r.preflight.receipts);
    assert.ok(r.preflight.retainedMetadataBodies<=r.preflight.metadataRows);
    if(r.disposition==="admitted_original_reuse")assert.ok(r.admittedStatementRefs.length&&r.preflight.validRetainedReceipts>0);
    if(r.disposition==="future_retention_review_required")assert.equal(r.preflight.validRetainedReceipts+r.preflight.retainedMetadataBodies,0);
    if(r.disposition==="cross_agent_hold_reuse")assert.ok(r.governmentRefs.length||r.exclusions.some(reason=>reason.includes("#1697")||reason.includes("#1701")));
  }
  assert.deepEqual(counts,inventory.sourceCounts);
  assert.deepEqual(rows.flatMap(r=>r.firstBatchIds).sort(),q.sources.map((s:{id:string})=>s.id).sort());
  assert.equal(rows.flatMap(r=>r.admittedStatementRefs).length,3);
  for(const r of rows.filter(r=>r.disposition==="existing_first_queue"))assert.ok(r.firstBatchIds.length);
  assert.match(inventory.scope,/neither a new evidence store nor an executable queue/);
  assert.match(inventory.aliasQualification,/not proof of equivalent content/);
});

test("December 3 direct mobile and retail statements preserve conditional safeguards and historical identity",()=>{
 const raw=JSON.parse(readFileSync("docs/evaluation/source-proof/2027-gambling-coverage-baseline-20261202.json","utf8"));
 const member=(id:string)=>raw.members.find((m:{lrlId:string})=>m.lrlId===id);
 const cases=[["15382","sports",0,"supportive"],["15507","sports",0,"supportive"],["15507","mobile_sports",1,"supportive"],["15507","retail_sports",2,"supportive"],["15507","tribal_exclusivity",3,"supportive"],["15507","safeguards",4,"supportive"],["10403","sports",0,"conditional"],["10403","safeguards",1,"supportive"],["10403","mobile_sports",2,"conditional"]] as const;
 for(const [id,topic,index,choice] of cases){
  const m=member(id),s=m.publicSearchReview.statements[index],cell=m.issueEvidenceMatrix[topic];
  assert.equal(s.topic,topic);
  assert.equal(s.classification,choice);
  assert.equal(s.archivePreflight.retainedOriginalCount,0);
  assert.ok(cell.direct.some((ref:IssueRef)=>ref.type==="representative_statement"&&ref.ref==="statement:"+index&&ref.choice===choice&&ref.retainedOriginal===false));
  assert.equal(cell.presentPosition,"unknown");
  assert.equal(cell.productionAdmission,"not_certified");
  assert.ok(raw.retentionFollowupInventory.rows.some((r:{urls:string[];references:string[]})=>r.urls.includes(s.sourceUrl)&&r.references.includes("statement:"+id+":"+index)));
 }
 assert.match(member("15382").publicSearchReview.statements[0].historicalOffice,/Senate 39/);
 assert.match(member("15507").publicSearchReview.statements[1].historicalOffice,/House 36A/);
 assert.match(member("15507").publicSearchReview.statements[3].historicalOffice,/House 35A/);
 assert.ok(!member("10403").issueEvidenceMatrix.retail_sports.direct.some((r:IssueRef)=>r.type==="representative_statement"));
 assert.ok(!member("15505").publicSearchReview.statements);
 assert.equal(member("15505").publicSearchReview.sourceLeads[0].kind,"attributed_concern_not_directional");
 assert.equal(member("15634").publicSearchReview.sourceLeads[0].kind,"unanswered_questionnaire");
 assert.equal(raw.returningIndividualReview.additionalStatementScreen.remaining,raw.members.filter((m:{cohort:string;publicSearchReview?:unknown})=>m.cohort==="returning"&&!m.publicSearchReview).length);
});


test("SF1949 named amendment offers are historical proposals, not individual votes or component stances",()=>{
  const raw=JSON.parse(readFileSync("docs/evaluation/source-proof/2027-gambling-coverage-baseline-20261202.json","utf8"));
  const rows=raw.amendmentMotionReviews.records.filter((r:{bill:string})=>r.bill==="SF1949");
  assert.deepEqual(rows.map((r:any)=>[r.id,r.lrlId,r.amendment,r.outcome]),[["M6","15564","A104","adopted"],["M7","10142","A108","not_adopted"],["M8","10142","A109","not_adopted"]]);
  for(const r of rows){
    assert.equal(r.namedVoteVerified,false);assert.equal(r.originalRetentionVerified,false);assert.equal(r.productionAdmissionVerified,false);assert.equal(r.servingEligible,false);assert.equal(r.modelWeight,0);
    assert.ok(r.amendmentUrl.endsWith(r.amendment+"-Amendment.pdf"));
    const m=raw.members.find((x:{lrlId:string})=>x.lrlId===r.lrlId);
    for(const [topic,c] of Object.entries(m.issueEvidenceMatrix) as [string,any][]){assert.equal(c.direct.some((x:IssueRef)=>x.ref===r.id),topic==="tax_revenue_regulation");assert.equal(c.package.some((x:IssueRef)=>x.ref===r.id),r.packageTopics.includes(topic));assert.equal(c.presentPosition,"unknown");}
    for(const u of [r.sourceUrl,r.amendmentUrl])assert.ok(raw.retentionFollowupInventory.rows.some((x:any)=>x.urls.includes(u)&&x.references.includes(r.id)));
  }
  const inv=raw.retentionFollowupInventory.rows;
  assert.ok(inv.find((x:any)=>x.urls.includes(rows[0].sourceUrl)).firstBatchIds.includes("G14"));
  assert.ok(inv.find((x:any)=>x.urls.includes(rows[0].amendmentUrl)).firstBatchIds.includes("G16"));
  for(const r of rows.slice(1))assert.equal(inv.find((x:any)=>x.urls.includes(r.amendmentUrl)).disposition,"future_retention_review_required");
});


test("December 3 lottery and charitable raffle evidence remains proposal scoped",()=>{
 const raw=JSON.parse(readFileSync("docs/evaluation/source-proof/2027-gambling-coverage-baseline-20261202.json","utf8"));
 const member=(id:string)=>raw.members.find((m:{lrlId:string})=>m.lrlId===id);
 const source=raw.sponsorshipSourceReviews.find((s:{id:string})=>s.id==="A62");
 assert.equal(source.identifier,"HF51");assert.equal(source.session,"2015-2016");assert.deepEqual(source.issueTopics,["lottery"]);assert.equal(source.originalBodyRetentionVerified,false);
 for(const [id,added] of [["10123","2015-01-08"],["12269","2015-01-12"]]){const row=member(id);const relationship=row.proposalSpecificSponsorshipReview.find((r:{ref:string})=>r.ref==="A62");assert.equal(relationship.authorAddedOn,added);assert.equal(relationship.classification,"supportive");assert.ok(row.issueEvidenceMatrix.lottery.direct.some((r:{type:string;ref:string;choice:string})=>r.type==="sponsorship"&&r.ref==="A62"&&r.choice==="listed_author"));for(const [topic,cell] of Object.entries(row.issueEvidenceMatrix) as [string,{direct:{ref:string}[];package:{ref:string}[]}][])if(topic!=="lottery")assert.ok(![...cell.direct,...cell.package].some(r=>r.ref==="A62"));}
 for(const [id,topic] of [["15441","charitable"],["15584","charitable"],["15515","lottery"]]){const row=member(id);const s=row.publicSearchReview.statements[0];assert.equal(s.topic,topic);assert.equal(s.classification,"supportive");assert.equal(s.archivePreflight.retainedOriginalCount,0);assert.ok(raw.retentionFollowupInventory.rows.some((r:{urls:string[];references:string[]})=>r.urls.includes(s.sourceUrl)&&r.references.includes("statement:"+id+":0")));assert.ok(row.issueEvidenceMatrix[topic].direct.some((r:{type:string;ref:string})=>r.type==="representative_statement"&&r.ref==="statement:0"));}
 assert.equal(member("15584").publicSearchReview.priorSearchReview.status,"no_additional_attributed_gambling_statement_found_in_this_screen");assert.equal(member("15441").publicSearchReview.statements[0].archivePreflight.exactUrlCanonicalSourceRows,1);
 assert.equal(raw.returningIndividualReview.additionalStatementScreen.remaining,raw.members.filter((m:{cohort:string;publicSearchReview?:unknown})=>m.cohort==="returning"&&!m.publicSearchReview).length);
});

test("December 3 loot-box, mobile opposition and underage advertising evidence remain scoped to exact historical statements",()=>{
 const raw=JSON.parse(readFileSync("docs/evaluation/source-proof/2027-gambling-coverage-baseline-20261202.json","utf8"));
 const member=(id:string)=>raw.members.find((m:{lrlId:string})=>m.lrlId===id);
 for(const [id,topic,index,choice] of [["12282","online_emerging",0,"supportive"],["15523","sports",0,"conditional"],["15473","sports",0,"opposed"],["15473","mobile_sports",1,"opposed"],["15436","electronic_pulltabs",0,"opposed"],["15436","safeguards",1,"supportive"]] as const){
  const m=member(id),s=m.publicSearchReview.statements[index],c=m.issueEvidenceMatrix[topic];
  assert.equal(s.topic,topic);assert.equal(s.classification,choice);assert.equal(s.archivePreflight.retainedOriginalCount,0);assert.equal(c.presentPosition,"unknown");assert.equal(c.productionAdmission,"not_certified");
  assert.ok(c.direct.some((r:IssueRef)=>r.type==="representative_statement"&&r.ref==="statement:"+index&&r.choice===choice&&r.retainedOriginal===false));
  assert.ok(raw.retentionFollowupInventory.rows.some((r:{urls:string[];references:string[]})=>r.urls.includes(s.sourceUrl)&&r.references.includes("statement:"+id+":"+index)));
 }
 assert.match(member("12282").publicSearchReview.statements[0].historicalOffice,/House 52A/);assert.match(member("15436").publicSearchReview.statements[1].historicalOffice,/House 58A/);
 assert.ok(!member("15473").issueEvidenceMatrix.retail_sports.direct.some((r:IssueRef)=>r.type==="representative_statement"));
 for(const id of ["15567","15563","15557","15526","15527","15558"])assert.ok(!member(id).publicSearchReview.statements);
 assert.equal(raw.returningIndividualReview.additionalStatementScreen.remaining,raw.members.filter((m:{cohort:string;publicSearchReview?:unknown})=>m.cohort==="returning"&&!m.publicSearchReview).length);
});


test("December 3 Lee package, Champion risk concern and Dibble intended vote remain historical and proposal scoped",()=>{
 const raw=JSON.parse(readFileSync("docs/evaluation/source-proof/2027-gambling-coverage-baseline-20261202.json","utf8"));
 const member=(id:string)=>raw.members.find((m:{lrlId:string})=>m.lrlId===id);
 for(const [id,topic,index,choice] of [["15468","sports",0,"supportive"],["15317","safeguards",0,"conditional"],["10142","sports",0,"opposed"],["10142","safeguards",1,"supportive"]] as const){
  const m=member(id),s=m.publicSearchReview.statements[index],c=m.issueEvidenceMatrix[topic];
  assert.equal(s.topic,topic);assert.equal(s.classification,choice);assert.equal(s.archivePreflight.retainedOriginalCount,0);
  assert.equal(c.presentPosition,"unknown");assert.equal(c.productionAdmission,"not_certified");
  assert.ok(c.direct.some((r:IssueRef)=>r.type==="representative_statement"&&r.ref==="statement:"+index&&r.choice===choice&&r.retainedOriginal===false));
  assert.ok(raw.retentionFollowupInventory.rows.some((r:{urls:string[];references:string[]})=>r.urls.includes(s.sourceUrl)&&r.references.includes("statement:"+id+":"+index)));
  for(const t of ["mobile_sports","retail_sports","tribal_exclusivity"])assert.ok(!m.issueEvidenceMatrix[t].direct.some((r:IssueRef)=>r.type==="representative_statement"));
 }
 assert.match(member("15468").publicSearchReview.statements[0].historicalOffice,/House 59A/);
 assert.match(member("15317").publicSearchReview.statements[0].qualification,/Concern only/);
 assert.match(member("10142").publicSearchReview.statements[0].qualification,/not an actual vote/);
 assert.match(member("10142").publicSearchReview.statements[1].qualification,/Joint statement/);
 for(const id of ["15571","15642","15551","15535","15528","15649","15638","15529"])assert.ok(!member(id).publicSearchReview.statements);
 assert.equal(raw.returningIndividualReview.additionalStatementScreen.remaining,raw.members.filter((m:{cohort:string;publicSearchReview?:unknown})=>m.cohort==="returning"&&!m.publicSearchReview).length);
});


test("December 3 completed bounded statement screen preserves undecided mobile response and prediction-market scope",()=>{
 const raw=JSON.parse(readFileSync("docs/evaluation/source-proof/2027-gambling-coverage-baseline-20261202.json","utf8"));
 const member=(id:string)=>raw.members.find((m:{lrlId:string})=>m.lrlId===id);
 assert.equal(raw.members.filter((m:{cohort:string;publicSearchReview?:unknown})=>m.cohort==="returning"&&m.publicSearchReview).length,150);
 assert.equal(raw.returningIndividualReview.additionalStatementScreen.remaining,0);
 const u=member("15639");
 assert.ok(!u.publicSearchReview.statements);
 assert.equal(u.publicSearchReview.sourceLeads[0].kind,"attributed_answer_indeterminate_position");
 assert.equal(u.publicSearchReview.sourceLeads[0].publishedDate,null);
 assert.equal(u.issueEvidenceMatrix.mobile_sports.presentPosition,"unknown");
 for(const id of ["15552","15284"]){
  const m=member(id),s=m.publicSearchReview.statements[0],c=m.issueEvidenceMatrix.online_emerging;
  assert.equal(s.topic,"online_emerging");assert.equal(s.classification,"supportive");
  assert.match(s.proposal,/prediction.market/i);
  assert.equal(s.archivePreflight.retainedOriginalCount,0);
  assert.equal(c.presentPosition,"unknown");assert.equal(c.productionAdmission,"not_certified");
  assert.ok(c.direct.some((r:IssueRef)=>r.type==="representative_statement"&&r.ref==="statement:0"&&r.choice==="supportive"&&r.retainedOriginal===false));
  for(const t of ["sports","mobile_sports","retail_sports","tribal_exclusivity"])assert.ok(!m.issueEvidenceMatrix[t].direct.some((r:IssueRef)=>r.type==="representative_statement"));
  assert.ok(raw.retentionFollowupInventory.rows.some((r:{urls:string[];references:string[]})=>r.urls.includes(s.sourceUrl)&&r.references.includes("statement:"+id+":0")));
 }
 assert.equal(member("15552").publicSearchReview.statements[0].archivePreflight.exactUrlCanonicalSourceRows,1);
 assert.equal(member("15284").publicSearchReview.statements[0].archivePreflight.exactUrlCanonicalSourceRows,0);
});

 test("dated tribal casino inventory is context only and does not imply a complete active-site census",()=>{
 const raw=JSON.parse(readFileSync("docs/evaluation/source-proof/2027-gambling-coverage-baseline-20261202.json","utf8"));
 const d=raw.districtContextSourcePlan.tribalCasinoInventory;
 assert.equal(d.locations.length,19); assert.equal(new Set(d.locations).size,19); assert.equal(d.originalRetentionVerified,false);
 const links=raw.districtContextSourcePlan.municipalityDistrictReview.links.filter((l:any)=>l.venue==="Grand Portage Lodge and Casino");
 assert.equal(links.length,2); assert.ok(links.every((l:any)=>l.premisesSource===d.sourceUrl&&l.positionInferenceAllowed===false&&l.modelWeight===0));
 });


test("Mahnomen facility context preserves source limitations and pending retention",()=>{
 const raw=JSON.parse(readFileSync("docs/evaluation/source-proof/2027-gambling-coverage-baseline-20261202.json","utf8"));
 const links=raw.districtContextSourcePlan.municipalityDistrictReview.links.filter((l:any)=>l.venue==="Shooting Star Casino Hotel, Mahnomen");
 assert.equal(links.length,2);
 for(const l of links){
  assert.match(l.premisesLocator,/page-image endpoint unavailable/);
  assert.match(l.qualification,/Separate Bagley property excluded/);
  assert.equal(l.positionInferenceAllowed,false); assert.equal(l.originalRetentionVerified,false);
  for(const url of [l.premisesSource,l.corroboratingPremisesSource,l.districtSource]) assert.ok(raw.retentionFollowupInventory.rows.some((r:any)=>r.urls.includes(url)&&r.references.includes(l.id)&&r.disposition==="future_retention_review_required"));
 }
});


test("Prairie’s Edge district context uses physical premises and dated whole-county boundaries",()=>{
 const raw=JSON.parse(readFileSync("docs/evaluation/source-proof/2027-gambling-coverage-baseline-20261202.json","utf8"));
 const links=raw.districtContextSourcePlan.municipalityDistrictReview.links.filter((l:any)=>l.venue==="Prairie’s Edge Casino Resort");
 assert.equal(links.length,2);
 for(const l of links){
  assert.match(l.premisesLocator,/table 2\.22/);
  assert.match(l.districtLocator,/September 2026.*all Yellow Medicine County/);
  assert.match(l.qualification,/not a parcel or point-in-polygon check/);
  assert.equal(l.positionInferenceAllowed,false); assert.equal(l.originalRetentionVerified,false);
  for(const url of [l.premisesSource,l.corroboratingPremisesSource,l.districtSource]) assert.ok(raw.retentionFollowupInventory.rows.some((r:any)=>r.urls.includes(url)&&r.references.includes(l.id)&&r.disposition==="future_retention_review_required"));
 }
});


test("Hinckley House municipal evidence resolves the map-edition hold without claiming parcel proof",()=>{
 const raw=JSON.parse(readFileSync("docs/evaluation/source-proof/2027-gambling-coverage-baseline-20261202.json","utf8"));
 const v=raw.districtContextSourcePlan.municipalityDistrictReview;
 const links=v.links.filter((l:any)=>l.venue==="Grand Casino Hinckley");
 assert.deepEqual(links.map((l:any)=>[l.seat,l.lrlId]),[["house:11B","15534"],["senate:11","15445"]]);
 const [h,s]=links;
 assert.match(h.premisesLocator,/Hinckley municipal/);assert.match(h.districtLocator,/HINCKLEY single municipal precinct/);
 assert.match(h.qualification,/not a surveyed parcel/);assert.match(s.districtLocator,/September 2026.*all Pine County/);
 assert.ok(!v.holds.some((x:any)=>x.venue===h.venue&&x.chamber==="house"));
 assert.ok(v.resolvedHolds.some((x:any)=>x.resolvedContextReference===h.id));
 for(const l of links){assert.equal(l.positionInferenceAllowed,false);assert.equal(l.originalRetentionVerified,false);assert.equal(l.productionAdmissionVerified,false);assert.equal(l.modelWeight,0);
 assert.ok(raw.members.find((m:any)=>m.lrlId===l.lrlId).districtContextReferences.includes(l.id));
 for(const url of [l.premisesSource,l.corroboratingPremisesSource,l.districtSource,...(l.additionalPremisesSource?[l.additionalPremisesSource]:[]),...(l.complementaryDistrictSources??[])])assert.ok(raw.retentionFollowupInventory.rows.some((r:any)=>r.urls.includes(url)&&r.references.includes(l.id)&&r.disposition==="future_retention_review_required"));}
});


test("Warroad facility is contextual only with county-wide district evidence",()=>{
 const raw=JSON.parse(readFileSync("docs/evaluation/source-proof/2027-gambling-coverage-baseline-20261202.json","utf8"));
 const links=raw.districtContextSourcePlan.municipalityDistrictReview.links.filter((l:any)=>l.venue==="Seven Clans Warroad Casino");
 assert.deepEqual(links.map((l:any)=>[l.seat,l.lrlId]),[["house:1A","15538"],["senate:1","15485"]]);
 for(const l of links){assert.match(l.districtLocator,/September 2026.*all Roseau County/);assert.equal(l.positionInferenceAllowed,false);assert.equal(l.originalRetentionVerified,false);assert.equal(l.productionAdmissionVerified,false);assert.equal(l.modelWeight,0);for(const url of [l.premisesSource,l.corroboratingPremisesSource,l.districtSource])assert.ok(raw.retentionFollowupInventory.rows.some((r:any)=>r.urls.includes(url)&&r.references.includes(l.id)&&r.disposition==="future_retention_review_required"));}
});

test("December 3 Thief River Falls, Black Bear and Bagley district context preserves scope and exact source routing",()=>{
 const raw=JSON.parse(readFileSync("docs/evaluation/source-proof/2027-gambling-coverage-baseline-20261202.json","utf8"));
 const links=raw.districtContextSourcePlan.municipalityDistrictReview.links.filter((l:any)=>/^D-CASINO-0[678]-/.test(l.id));
 assert.equal(links.length,6);
 for(const l of links){
  assert.equal(l.positionInferenceAllowed,false);assert.equal(l.originalRetentionVerified,false);assert.equal(l.productionAdmissionVerified,false);assert.equal(l.servingEligible,false);assert.equal(l.modelWeight,0);
  assert.match(l.districtLocator,/September 2026/);
  for(const url of [l.premisesSource,l.corroboratingPremisesSource,l.additionalPremisesSource,l.districtSource])assert.ok(raw.retentionFollowupInventory.rows.some((r:any)=>r.urls.includes(url)&&r.references.includes(l.id)&&r.disposition==="future_retention_review_required"));
 }
 const trf=links.filter((l:any)=>l.venue==="Seven Clans Thief River Falls Casino");
 assert.equal(trf.length,2);assert.ok(trf.every((l:any)=>/draft minutes/.test(l.additionalPremisesLocator)&&/Pennington and Marshall/.test(l.districtLocator)));
 const black=links.filter((l:any)=>l.venue==="Black Bear Casino");
 assert.equal(black.length,2);assert.ok(black.every((l:any)=>/all Carlton County/.test(l.districtLocator)));
 const bagley=links.filter((l:any)=>l.venue==="Shooting Star Casino, Bagley");
 assert.equal(bagley.length,2);assert.ok(bagley.every((l:any)=>l.premisesLocator.includes("Falk Township")&&l.premisesLocator.includes("06.004.0300")));
 assert.match(bagley.find((l:any)=>l.seat==="house:2B").districtLocator,/Falk Township/);
 assert.match(bagley.find((l:any)=>l.seat==="senate:2").districtLocator,/all Clearwater County/);
});


test("December 3 Red Lake casino context is Senate-only pending exact House precinct",()=>{
 const raw=JSON.parse(readFileSync("docs/evaluation/source-proof/2027-gambling-coverage-baseline-20261202.json","utf8"));
 const ctx=raw.districtContextSourcePlan.municipalityDistrictReview;
 const links=ctx.links.filter((l:any)=>l.venue==="Seven Clans Red Lake Casino and Bingo");
 assert.equal(links.length,1);
 const l=links[0];assert.equal(l.seat,"senate:2");assert.equal(l.lrlId,"15395");
 assert.match(l.districtLocator,/all Beltrami and Clearwater Counties/);
 assert.ok(ctx.holds.some((h:any)=>h.venue===l.venue&&h.chamber==="house"));
 for(const url of [l.premisesSource,l.corroboratingPremisesSource,l.additionalPremisesSource,l.districtSource])assert.ok(raw.retentionFollowupInventory.rows.some((r:any)=>r.urls.includes(url)&&r.references.includes(l.id)&&r.disposition==="future_retention_review_required"));
 assert.equal(l.positionInferenceAllowed,false);assert.equal(l.originalRetentionVerified,false);assert.equal(l.productionAdmissionVerified,false);assert.equal(l.modelWeight,0);
});


test("December 3 Jackpot Junction uses county corroboration and dates the complementary geometry",()=>{
 const raw=JSON.parse(readFileSync("docs/evaluation/source-proof/2027-gambling-coverage-baseline-20261202.json","utf8"));
 const links=raw.districtContextSourcePlan.municipalityDistrictReview.links.filter((l:any)=>l.venue==="Jackpot Junction Casino Hotel");
 assert.deepEqual(links.map((l:any)=>[l.seat,l.lrlId]),[["house:15B","15665"],["senate:15","15688"]]);
 for(const l of links){
  assert.equal(l.positionInferenceAllowed,false);assert.equal(l.originalRetentionVerified,false);assert.equal(l.productionAdmissionVerified,false);assert.equal(l.modelWeight,0);assert.equal(l.servingEligible,false);
  assert.ok(raw.members.find((m:any)=>m.lrlId===l.lrlId).districtContextReferences.includes(l.id));
  for(const url of [l.premisesSource,l.corroboratingPremisesSource,l.additionalPremisesSource,l.districtSource,...(l.complementaryDistrictSources??[])])assert.ok(raw.retentionFollowupInventory.rows.some((r:any)=>r.urls.includes(url)&&r.references.includes(l.id)&&r.disposition==="future_retention_review_required"));
 }
 assert.match(links[0].districtLocator,/April 2025.*September 2026.*House 15A excludes Redwood County/);
 assert.match(links[1].districtLocator,/September 2026.*all Redwood County/);
});


test("Treasure Island candidate links remain held pending exact current site geometry",()=>{
 const raw=JSON.parse(readFileSync("docs/evaluation/source-proof/2027-gambling-coverage-baseline-20261202.json","utf8"));
 const ctx=raw.districtContextSourcePlan.municipalityDistrictReview;
 const holds=ctx.holds.filter((h:any)=>h.venue==="Treasure Island Resort and Casino");
 assert.deepEqual(holds.map((h:any)=>[h.chamber,h.candidateDistricts,h.candidateLrlId]),[["house",["20A"],"15602"],["senate",["20"],"15603"]]);
 for(const h of holds){assert.match(h.reason,/rendered map says April 2025/);assert.equal(h.positionInferenceAllowed,false);assert.equal(h.originalRetentionVerified,false);assert.equal(h.productionAdmissionVerified,false);assert.equal(h.modelWeight,0);assert.ok(h.reviewedSources.includes("https://www.dot.state.mn.us/maps/gdma/data/maps/tribal/prairie_island.pdf"));}
 assert.ok(!ctx.links.some((l:any)=>l.venue==="Treasure Island Resort and Casino"));
});

test("December 3 finance reuse and Northern Lights district evidence are context only",()=>{
 const raw=JSON.parse(readFileSync("docs/evaluation/source-proof/2027-gambling-coverage-baseline-20261202.json","utf8"));
 const f=raw.financeContextReview;
 assert.equal(f.latestAggregateReuse.previousVerifiedMembers,123);
 assert.equal(f.latestAggregateReuse.additionalDirectLineageMembers,12);
 assert.equal(f.latestAggregateReuse.currentReferencedMembers,135);
 for(const id of f.latestAggregateReuse.lrlIds){const m=raw.members.find((m:any)=>m.lrlId===id);assert.equal(m.cohort,"returning");assert.match(m.financeContextReview.exact2026PreGeneralSummary.verification,/aggregate only; schedule not reviewed/);assert.equal(m.financeContextReview.positionInferenceAllowed,false);}
 const ctx=raw.districtContextSourcePlan.municipalityDistrictReview;
 const links=ctx.links.filter((l:any)=>l.venue==="Northern Lights Casino");
 assert.deepEqual(links.map((l:any)=>[l.seat,l.lrlId]),[["house:2B","15458"],["senate:2","15395"]]);
 for(const l of links){assert.match(l.additionalPremisesLocator,/resolution 38-22/);assert.equal(l.positionInferenceAllowed,false);assert.equal(l.originalRetentionVerified,false);assert.equal(l.productionAdmissionVerified,false);assert.equal(l.modelWeight,0);for(const u of [l.premisesSource,l.corroboratingPremisesSource,l.additionalPremisesSource,l.districtSource,...l.complementaryDistrictSources])assert.ok(raw.retentionFollowupInventory.rows.some((r:any)=>r.urls.includes(u)&&r.references.includes(l.id)&&r.disposition==="future_retention_review_required"));}
 assert.match(links[0].districtLocator,/April 2025/);assert.match(links[0].districtLocator,/February 3 2026/);
 for(const venue of ["Cedar Lakes Casino & Hotel"]){assert.equal(ctx.holds.filter((h:any)=>h.venue===venue).length,2);assert.ok(!ctx.links.some((l:any)=>l.venue===venue));}
});


test("Fond-du-Luth street-block precinct review ties both seats to context only",()=>{
 const raw=JSON.parse(readFileSync("docs/evaluation/source-proof/2027-gambling-coverage-baseline-20261202.json","utf8"));
 const links=raw.districtContextSourcePlan.municipalityDistrictReview.links.filter((l:any)=>l.venue==="Fond-du-Luth Casino");
 assert.deepEqual(links.map((l:any)=>[l.seat,l.lrlId]),[["house:8A","15636"],["senate:8","15537"]]);
 for(const l of links){assert.match(l.districtLocator,/September 2026.*P-17/);assert.match(l.premisesLocator,/Second Avenue East/);assert.equal(l.positionInferenceAllowed,false);assert.equal(l.originalRetentionVerified,false);assert.equal(l.productionAdmissionVerified,false);assert.equal(l.modelWeight,0);for(const u of [l.premisesSource,l.corroboratingPremisesSource,l.additionalPremisesSource,l.districtSource,...l.complementaryDistrictSources])assert.ok(raw.retentionFollowupInventory.rows.some((r:any)=>r.urls.includes(u)&&r.references.includes(l.id)&&r.disposition==="future_retention_review_required"));}
});

test("December 4 White Oak context uses official Morse Township map and exact precinct corroboration",()=>{
 const raw=JSON.parse(readFileSync("docs/evaluation/source-proof/2027-gambling-coverage-baseline-20261202.json","utf8"));
 const links=raw.districtContextSourcePlan.municipalityDistrictReview.links.filter((l:any)=>l.venue==="White Oak Casino");
 assert.deepEqual(links.map((l:any)=>[l.id,l.seat,l.lrlId]),[["D-CASINO-13-H","house:2B","15458"],["D-CASINO-13-S","senate:2","15395"]]);
 for(const l of links){assert.match(l.premisesLocator,/2024 Township of Morse/);assert.match(l.districtLocator,/Morse Township/);assert.equal(l.positionInferenceAllowed,false);assert.equal(l.originalRetentionVerified,false);assert.equal(l.productionAdmissionVerified,false);assert.equal(l.modelWeight,0);for(const u of [l.premisesSource,l.corroboratingPremisesSource,l.additionalPremisesSource,l.districtSource,...l.complementaryDistrictSources])assert.ok(raw.retentionFollowupInventory.rows.some((r:any)=>r.urls.includes(u)&&r.references.includes(l.id)&&r.disposition==="future_retention_review_required"));}
 assert.match(links[0].districtLocator,/April 2025.*September 2026/);
 assert.match(links[1].districtLocator,/September 2026/);
});


test("Fortune Bay candidate facility links remain held pending authoritative site geometry",()=>{
 const raw=JSON.parse(readFileSync("docs/evaluation/source-proof/2027-gambling-coverage-baseline-20261202.json","utf8"));
 const ctx=raw.districtContextSourcePlan.municipalityDistrictReview;
 const held=ctx.holds.filter((h:any)=>h.venue==="Fortune Bay Resort Casino");
 assert.deepEqual(held.map((h:any)=>[h.chamber,h.candidateDistricts[0],h.candidateLrlId]),[["house","3A","15623"],["senate","3","15577"]]);
 assert.ok(!ctx.links.some((l:any)=>l.venue==="Fortune Bay Resort Casino"));
 for(const h of held){assert.match(h.reason,/not necessarily civil township/);assert.match(h.reason,/April 2025/);assert.equal(h.positionInferenceAllowed,false);assert.equal(h.originalRetentionVerified,false);assert.equal(h.productionAdmissionVerified,false);assert.equal(h.modelWeight,0);}
});


test("December 4 Scott County casino context separates municipality and parcel holds",()=>{
 const raw=JSON.parse(readFileSync("docs/evaluation/source-proof/2027-gambling-coverage-baseline-20261202.json","utf8"));
 const ctx=raw.districtContextSourcePlan.municipalityDistrictReview;
 const links=ctx.links.filter((l:any)=>/^D-CASINO-1[45]-/.test(l.id));
 assert.equal(links.length,3);
 assert.ok(ctx.holds.some((h:any)=>h.venue==="Little Six Casino"&&h.chamber==="house"&&h.candidateDistricts.includes("54A")&&h.candidateDistricts.includes("54B")));
 assert.ok(!links.some((l:any)=>l.venue==="Little Six Casino"&&l.seat.startsWith("house:")));
 for(const l of links){assert.match(l.districtLocator,/September 2026/);assert.equal(l.positionInferenceAllowed,false);assert.equal(l.originalRetentionVerified,false);assert.equal(l.productionAdmissionVerified,false);assert.equal(l.modelWeight,0);for(const u of [l.premisesSource,l.corroboratingPremisesSource,l.additionalPremisesSource,l.districtSource])assert.ok(raw.retentionFollowupInventory.rows.some((r:any)=>r.urls.includes(u)&&r.references.includes(l.id)&&r.disposition==="future_retention_review_required"));}
});


test("December 4 Mille Lacs frontage context resolves both township holds without directional evidence",()=>{
 const raw=JSON.parse(readFileSync("docs/evaluation/source-proof/2027-gambling-coverage-baseline-20261202.json","utf8"));
 const ctx=raw.districtContextSourcePlan.municipalityDistrictReview;
 const links=ctx.links.filter((l:any)=>l.venue==="Grand Casino Mille Lacs");
 assert.equal(links.length,2);
 assert.equal(ctx.holds.filter((h:any)=>h.venue==="Grand Casino Mille Lacs").length,0);
 for(const l of links){assert.match(l.additionalPremisesLocator,/Kathio Township/);assert.match(l.districtLocator,/September 2026/);assert.ok(ctx.resolvedHolds.some((h:any)=>h.resolvedContextReference===l.id));assert.equal(l.originalRetentionVerified,false);assert.equal(l.productionAdmissionVerified,false);assert.equal(l.positionInferenceAllowed,false);assert.equal(l.modelWeight,0);for(const u of [l.premisesSource,l.corroboratingPremisesSource,l.additionalPremisesSource,l.districtSource,...l.complementaryDistrictSources])assert.ok(raw.retentionFollowupInventory.rows.some((r:any)=>r.urls.includes(u)&&r.references.includes(l.id)&&r.disposition==="future_retention_review_required"));}
});

test("December 4 exact finance archive reuse and Michigan historical-agent lottery handoff preserve source ownership and scope",()=>{
 const raw=JSON.parse(readFileSync("docs/evaluation/source-proof/2027-gambling-coverage-baseline-20261202.json","utf8"));
 const f=raw.financeContextReview, q=f.dec4AggregateReuse;
 assert.equal(q.previousVerifiedMembers,135);assert.equal(q.additionalDirectLineageMembers,46);assert.equal(q.currentReferencedMembers,181);
 assert.equal(new Set(q.lrlIds).size,46);assert.equal(f.dec4AggregateReuse.currentReferencedMembers,181);assert.equal(f.groups.incoming.withExact2026ReportAndV2Summary,51);
 assert.deepEqual(q.nonEPeriodReferences.map((r:any)=>[r.lrlId,r.period,r.reportName]),[["15654","K","2026 Pre-General Report"],["15655","H","2026 Pre-General Report"]]);
 for(const id of q.lrlIds){const m=raw.members.find((m:any)=>m.lrlId===id);assert.equal(m.cohort,"returning");assert.match(m.financeContextReview.exact2026PreGeneralSummary.verification,/aggregate only; schedule not reviewed/);assert.equal(m.financeContextReview.positionInferenceAllowed,false);}
 const m=raw.members.find((m:any)=>m.lrlId==="15701"),c=m.issueEvidenceMatrix.lottery,v=m.publicSearchReview.additionalGovernmentVoteLeads;
 assert.deepEqual(c.direct.map((r:any)=>[v[Number(r.ref.split(":")[1])].identifier,v[Number(r.ref.split(":")[1])].roll,r.choice]),[["HB5032",66,"yea"],["SB601",501,"yea"],["HB5033",67,"yea"],["HB5437",464,"yea"],["HB5147",537,"yea"]]);
 for(const r of c.direct){const vote=v[Number(r.ref.split(":")[1])];assert.equal(vote.ownerIssue,1697);assert.equal(vote.ownerLedger.commit,["HB5437","HB5147"].includes(vote.identifier)?"424d7fbcfd7e49d0f54035ce7363e89bba4daabb":"4de6eb9809e254e6999e7390cf10ff85ed862e85");assert.equal(vote.originalRetentionVerified,false);assert.equal(vote.productionAdmissionVerified,false);assert.equal(vote.servingEligible,false);assert.equal(vote.modelWeight,0);assert.ok(raw.retentionFollowupInventory.rows.some((s:any)=>s.urls.includes(vote.sourceUrl)&&s.disposition==="cross_agent_hold_reuse"&&s.references.includes("cross_agent_vote:15701:"+r.ref)));}
 for(const idx of [3]){assert.equal(v[idx].choice,"unknown");assert.equal(v[idx].status,"aggregate_only_named_choice_unverified_hold");}
 assert.equal(c.presentPosition,"unknown");assert.equal(c.productionAdmission,"not_certified");
 for(const [topic,cell] of Object.entries(m.issueEvidenceMatrix) as [string,any][])if(topic!=="lottery")assert.ok(!cell.direct.some((r:any)=>r.type==="cross_agent_vote"));
 assert.equal(raw.crossAgentReviewedCoverage.groups.all.withAnySourceReviewedPoliticalEvidence,148);
 assert.equal(raw.crossAgentReviewedCoverage.groups.incoming.withAnySourceReviewedPoliticalEvidence,9);
 assert.equal(raw.reviewedEvidenceCoverage.all.withAnyOfTheseThree,147);
 assert.equal(raw.retentionFollowupInventory.sourceCounts.existing_first_queue,29);
});

test("December 5 final finance archive coverage and HF3 package-only historical choices",()=>{
 const raw=JSON.parse(readFileSync("docs/evaluation/source-proof/2027-gambling-coverage-baseline-20261202.json","utf8"));
 const f=raw.financeContextReview,q=f.dec5AggregateReuse;
 assert.equal(q.previousVerifiedMembers,181);assert.equal(q.additionalDirectLineageMembers,20);assert.equal(q.currentReferencedMembers,201);
 assert.equal(new Set(q.lrlIds).size,20);assert.equal(f.groups.returning.withExact2026ReportAndV2Summary,150);assert.equal(f.groups.incoming.withExact2026ReportAndV2Summary,51);
 assert.equal(raw.members.filter((m:any)=>m.financeContextReview.exact2026PreGeneralSummary!==null).length,201);
 for(const id of q.lrlIds){const m=raw.members.find((z:any)=>z.lrlId===id);assert.equal(m.cohort,"returning");assert.match(m.financeContextReview.exact2026PreGeneralSummary.verification,/aggregate only; schedule not reviewed/);assert.equal(m.financeContextReview.positionInferenceAllowed,false);}
 for(const [id,choices] of [["15524",["nay","yea"]],["15496",["yea","nay"]]] as const){
  const m=raw.members.find((z:any)=>z.lrlId===id),v=m.publicSearchReview.governmentVotePackageHandoffs;
  assert.deepEqual(v.map((z:any)=>z.choice),choices);assert.deepEqual(v.map((z:any)=>z.outcome),["amendment_failed","bill_failed"]);assert.equal(v[1].tally,"75–57");assert.match(v[1].requiredThreshold,/three-fifths/);
  for(const z of v){assert.equal(z.ownerIssue,1697);assert.equal(z.ownerLedger.commit,"105babb2b596dc0343360504a1f32df6aa21f1dc");assert.equal(z.classificationOfIndividualGamblingProvision,"unknown");assert.equal(z.originalRetentionVerified,false);assert.equal(z.productionAdmissionVerified,false);assert.equal(z.servingEligible,false);assert.equal(z.modelWeight,0);}
  for(const [topic,c] of Object.entries(m.issueEvidenceMatrix) as [string,any][]){
   assert.ok(!c.direct.some((z:any)=>z.ref.startsWith("governmentVotePackageHandoffs:")));
   assert.equal(c.package.filter((z:any)=>z.ref.startsWith("governmentVotePackageHandoffs:")).length,["charitable","tax_revenue_regulation"].includes(topic)?2:0);
   assert.equal(c.presentPosition,"unknown");
  }
  for(let j=0;j<2;j++)for(const u of [v[j].sourceUrl,v[j].corroboratingUrl])assert.ok(raw.retentionFollowupInventory.rows.some((z:any)=>z.urls.includes(u)&&z.disposition==="cross_agent_hold_reuse"&&z.references.includes("cross_agent_vote:"+id+":governmentVotePackageHandoffs:"+j)));
 }
 assert.equal(raw.dec5GovernmentPackageReuse.groups.all.withPriorReviewedPoliticalEvidence,148);
 assert.equal(raw.dec5GovernmentPackageReuse.groups.all.withPriorReviewedPoliticalEvidenceOrNewPackageHandoff,149);
 assert.equal(raw.dec5GovernmentPackageReuse.groups.incoming.withPriorReviewedPoliticalEvidenceOrNewPackageHandoff,10);
 assert.equal(raw.retentionFollowupInventory.sourceCounts.existing_first_queue,29);
});

test("December 5 policy closeout does not substitute a different publisher or a specific gambling product",()=>{
 const raw=JSON.parse(readFileSync("docs/evaluation/source-proof/2027-gambling-coverage-baseline-20261202.json","utf8"));
 const q=JSON.parse(readFileSync("docs/evaluation/source-proof/2027-gambling-original-source-queue-20261202.json","utf8"));
 for(const id of ["15659","15667"]){
  const m=raw.members.find((z:any)=>z.lrlId===id),s=m.publicSearchReview.statements[0];
  assert.equal(s.topic,"general_expansion");assert.equal(m.issueEvidenceMatrix.general_expansion.direct[0].retainedOriginal,false);
  for(const topic of ["casino_expansion","mobile_sports","retail_sports","tribal_exclusivity"])assert.ok(!m.issueEvidenceMatrix[topic].direct.some((z:any)=>z.ref==="statement:0"));
 }
 const m=raw.members.find((z:any)=>z.lrlId==="15667"),p=m.publicSearchReview.policyCloseoutReuse,s=m.publicSearchReview.statements[0];
 assert.equal(p.ownerIssue,1701);assert.equal(p.reviewedPolicyStatements,16);assert.equal(p.gamblingStatements,0);
 assert.equal(p.originalBytes,66318);assert.equal(p.originalRetentionVerified,true);assert.equal(p.sourceReceiptVerified,true);assert.equal(p.policyReviewVerified,true);assert.equal(p.gamblingAdmissionVerified,false);
 assert.equal(p.servingEligible,false);assert.equal(p.canonicalWriteAllowed,false);assert.equal(p.modelWeight,0);
 assert.equal(p.sourceUrl,"https://freedomvoterguide.com/candidates/sara-bertschinger/");assert.notEqual(p.sourceUrl,s.sourceUrl);
 for(const k of ["originalSha256","receiptSha256","startSha256","completionSha256","policyReviewSha256"])assert.match(p[k],/^[a-f0-9]{64}$/);
 const route=raw.retentionFollowupInventory.rows.find((z:any)=>z.urls.includes(s.sourceUrl));
 assert.equal(route.disposition,"future_retention_review_required");assert.deepEqual(route.firstBatchIds,[]);assert.deepEqual(route.admittedStatementRefs,[]);
 assert.equal(route.preflight.metadataRows,0);assert.equal(route.preflight.receipts,0);
 assert.ok(q.excluded.some((z:any)=>z.url===s.sourceUrl));assert.ok(!q.sources.some((z:any)=>z.url===s.sourceUrl||z.url===p.sourceUrl));
 assert.equal(q.sources.length,29);assert.equal(raw.reviewedEvidenceCoverage.all.withAdmittedOriginalStatement,3);
});


test("December 5 owner manifest and retained finance original readiness",()=>{
 const raw=JSON.parse(readFileSync("docs/evaluation/source-proof/2027-gambling-coverage-baseline-20261202.json","utf8"));
 const m=raw.members.find((m:any)=>m.lrlId==="15701"),v=m.publicSearchReview.additionalGovernmentVoteLeads;
 for(const [idx,bill,roll,sha] of [[1,"HB5437",464,"876a5c385906c7dd72d77362c4b7f646cd1e7e9cd37272d94af66d1b7467f2b1"],[5,"HB5147",537,"558eb248cc08442c409897b530dca3bfdae5a0f23a6a3217dc0476b244fad79a"]] as const){const x=v[idx];assert.equal(x.identifier,bill);assert.equal(x.roll,roll);assert.equal(x.keylessFingerprint.sha256,sha);assert.equal(x.ownerLedger.blobSha,"352d9a3b09fd8a8537d48c41967c81717530f092");assert.equal(x.originalRetentionVerified,false);assert.equal(x.productionAdmissionVerified,false);assert.equal(x.modelWeight,0);}
 assert.equal(raw.crossAgentReviewedCoverage.latestOwnerManifestReuse.currentReviewedNamedChoices,5);
 const q=raw.financeContextReview.dec5ScheduleReadiness;assert.equal(q.roster,201);assert.equal(q.sharedOriginalBlobMatches,201);assert.equal(q.validPdfShaSizeSignature,201);assert.equal(q.legacyScheduleMatches,0);assert.equal(q.legacyV2RawMatches,0);assert.equal(raw.financeContextReview.positionInferenceAllowed,false);
});


test("December 5 official finance registry reuse remains distinct from transaction proof and full source routing readback",()=>{
 const raw=JSON.parse(readFileSync("docs/evaluation/source-proof/2027-gambling-coverage-baseline-20261202.json","utf8"));
 const r=raw.financeContextReview.dec5OrganizationRegistryReuse;
 assert.equal(r.verifiedRegistrations,2);assert.deepEqual(r.remainingRegistrations,["30315","30555","30563","30750"]);
 assert.equal(r.organizationMemberPairs,56);assert.equal(r.distinctStoredTransactionLeads,99);assert.equal(r.verifiedTransactions,0);assert.equal(r.positionInferenceAllowed,false);
 for(const x of r.verified){assert.equal(x.originalHtmlHashVerified,true);assert.match(x.bodySha256,/^[a-f0-9]{64}$/);assert.equal(x.verifiedTransactions,0);assert.equal(x.affiliationOrPolicyInferenceAllowed,false);assert.equal(x.servingEligible,false);assert.equal(x.modelWeight,0);const links=raw.members.flatMap((m:any)=>m.financeContextReview.organizationLeads.filter((l:any)=>l.contributor_reg===x.registration));assert.equal(links.length,x.memberLeadPairs);assert.equal(links.reduce((n:number,l:any)=>n+l.distinct_rows,0),x.unverifiedTransactionLeads);}
 const ids=new Set(r.verified.map((v:any)=>v.registration));assert.equal(raw.members.filter((m:any)=>m.financeContextReview.organizationLeads.some((l:any)=>ids.has(l.contributor_reg))).length,r.distinctMembersWithAssociatedUnverifiedLeads);
 const q=raw.retentionFollowupInventory.dec5IndependentReadback;assert.equal(q.total,231);assert.equal(q.verifiedReceiptBody,3);assert.equal(q.unretainedOrNotProven,228);assert.equal(q.groups.reduce((n:number,g:any)=>n+g.groups,0),231);assert.equal(q.groups.reduce((n:number,g:any)=>n+g.verifiedReceiptBody,0),3);assert.equal(q.groups.find((g:any)=>g.disposition==="existing_first_queue").verifiedReceiptBody,0);
});
