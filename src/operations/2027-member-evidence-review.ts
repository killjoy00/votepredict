import { createHash } from 'node:crypto';
import type { Pool } from 'pg';
import { canonicalJson } from '@/evidence/canonical-json';
import type { DurableEvidenceDraft, DurableSourceDescriptor } from '@/evidence/durable-ingestion';
import { decodeRetainedPublicPage, publicPageMentionsPerson } from '@/evidence/public-http';
import { findSenateMemberProfileUrl, houseMemberNewsUrl, memberPrimaryArticleMatches, memberPrimaryProfileMatches,
  memberPrimaryPublishedAt, parseHouseMemberNewsArchiveEntries, selectMemberPrimaryArticleCandidates,
  MN_SENATE_DFL_DIRECTORY_URL, MN_SENATE_REPUBLICAN_DIRECTORY_URL, type MemberPrimaryDiscovery } from '@/evidence/member-primary';
import { classify2027CollectionUrl, COLLECTION_LIMITS, type CollectionSourceReceipt } from '@/sources/minnesota/2027-collection-source';
import { DAILY_COLLECTION_SOURCE_RECEIPT_TYPE } from './2027-daily-collection';
import { HOUSE_NEWS_INDEXES, MEMBER_EVIDENCE_CANDIDATE_TYPE, stageMemberStatementDrafts, type EvidenceMember } from './2027-member-evidence-intake';

const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const isSha = (s: string) => /^[a-f0-9]{64}$/.test(s);
const clock = (s: string) => {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/.test(s) || !Number.isFinite(Date.parse(s)))
    throw Error('Exact UTC-offset evidence clock required');
  return Date.parse(s);
};

type Candidate = {
  schemaVersion: '2027-member-evidence-candidate-v1'; session: '2027-2028';
  membershipId: string; legislatorId: string; externalKey: string; memberName: string;
  chamber: 'house'|'senate'; district: string; sourceUrl: string; sourceBodySha256: string;
  sourceReceiptSha256: string; discoveryReceiptSha256s: string[]; observedAt: string;
  claimedPublicationAt: string; drafts: Array<DurableEvidenceDraft & {
    candidateKind: 'bill_statement_candidate'|'general_issue_context';
  }>;
  servingEligible: false; canonicalWriteAllowed: false; availableBeforeObservationProved: false;
};

export type MemberEvidenceReview = {
  candidateSha256: string; reviewedAt: string;
  decisions: readonly { index: number; decision: 'exact_bill_shadow'|'issue_context'|'hold';
    reason: string; attributedExcerpt?: string }[];
};
type Store = Pick<Pool, 'query'>;
async function exactBlob(db: Store, digest: string, maxBytes: number, mediaType?: string) {
  if (!isSha(digest)) throw Error('Invalid receipt or original digest');
  const { rows } = await db.query<{ body: Buffer; acceptedAt: string; mediaType: string }>(
    'SELECT body, accepted_at AS "acceptedAt",media_type AS "mediaType" FROM evidence_content_blobs WHERE sha256=$1 AND octet_length(body) BETWEEN 1 AND $2',
    [digest,maxBytes]);
  const row = rows[0];
  if (rows.length !== 1 || !row || !Buffer.isBuffer(row.body) || sha(row.body)!==digest
    || (mediaType && row.mediaType!==mediaType)) throw Error('Missing or mismatched retained evidence bytes');
  return { ...row, acceptedAt: new Date(row.acceptedAt).toISOString() };
}
async function source(db: Store, receiptHash: string, reviewed: number) {
  const item = await exactBlob(db,receiptHash,32*1024,DAILY_COLLECTION_SOURCE_RECEIPT_TYPE);
  const receipt = JSON.parse(item.body.toString('utf8')) as CollectionSourceReceipt;
  if (receipt.schemaVersion!=='2027-source-observation-v1' || receipt.session!=='2027-2028' ||
      receipt.sourceKind!=='member_evidence' || receipt.httpStatus!==200 || receipt.requestMethod==='POST' ||
      classify2027CollectionUrl(receipt.sourceUrl)!=='member_evidence' || !/^[0-9]{1,20}:[0-9]{1,6}$/.test(receipt.runId))
    throw Error('Unapproved retained member evidence source');
  const body = await exactBlob(db,receipt.responseBodySha256,COLLECTION_LIMITS.maxResponseBytes);
  if (body.body.length!==receipt.responseBodyBytes || Math.abs(clock(receipt.observedAt)-clock(item.acceptedAt))>300_000
      || clock(body.acceptedAt)>clock(item.acceptedAt) || clock(item.acceptedAt)>reviewed)
    throw Error('Evidence source clock or byte length mismatch');
  return {receipt,body:body.body,acceptedAt:item.acceptedAt};
}

function decodeSource({receipt,body}:Awaited<ReturnType<typeof source>>) {
  return decodeRetainedPublicPage({requestedUrl:receipt.sourceUrl,finalUrl:receipt.sourceUrl,fetchedAt:receipt.observedAt,
    httpStatus:receipt.httpStatus,contentTypeHeader:receipt.mediaType,bytes:body});
}

function verifyAttribution(c:Candidate,m:EvidenceMember,article:Awaited<ReturnType<typeof source>>,
    discovery:readonly Awaited<ReturnType<typeof source>>[]) {
  const page=decodeSource(article), indexes=discovery.map(decodeSource);
  const displayedPublication=memberPrimaryPublishedAt(page);
  let provenance:MemberPrimaryDiscovery;
  let publication=displayedPublication;
  if (m.chamber_slug==='house') {
    const index=indexes[0];
    if (indexes.length!==1||!index||
        (![...HOUSE_NEWS_INDEXES,houseMemberNewsUrl(m.external_key)].includes(index.finalUrl)))
      throw Error('No exact official House discovery index');
    const matching=parseHouseMemberNewsArchiveEntries(index,m.external_key).filter(row=>row.url===page.finalUrl);
    if (matching.length!==1||matching[0].publishedOn!==c.claimedPublicationAt.slice(0,10))
      throw Error('Original House index does not bind the article and date');
    publication??=matching[0].publishedOn+'T12:00:00.000Z';
    provenance={hostKind:'house_official',publisher:'Minnesota House of Representatives',registryPage:index,articleIndexPage:index};
  } else {
    const directory=indexes[0], profile=indexes[1];
    const dfl=m.party==='DFL', republican=['R','GOP','REPUBLICAN'].includes(m.party);
    if (indexes.length!==2||!directory||!profile||(!dfl&&!republican)||
        directory.finalUrl!==(dfl?MN_SENATE_DFL_DIRECTORY_URL:MN_SENATE_REPUBLICAN_DIRECTORY_URL)||
        findSenateMemberProfileUrl(directory,m)!==profile.finalUrl||!memberPrimaryProfileMatches(profile,m))
      throw Error('Original Senate directory/profile attribution could not be replayed');
    provenance={hostKind:dfl?'senate_dfl_caucus':'senate_republican_caucus',
      publisher:dfl?'Minnesota Senate DFL':'Minnesota Senate Republicans',registryPage:profile,articleIndexPage:profile};
    if (!selectMemberPrimaryArticleCandidates(provenance,m,COLLECTION_LIMITS.memberEvidenceArticles).includes(page.finalUrl))
      throw Error('Original Senate profile does not bind the article');
  }
  if (!publication || clock(publication)!==clock(c.claimedPublicationAt)||
      !publicPageMentionsPerson(page.text,m.name)||!memberPrimaryArticleMatches(page,provenance,m))
    throw Error('Reviewed original no longer corroborates attributed identity or publication');
  return page;
}

/** Preview the exact canonical descriptors a separately authorized reviewer could
 * admit. This function does SELECTs only. It never writes or invokes a model. */
export async function previewReviewed2027MemberEvidence(db: Store, review: MemberEvidenceReview) {
  const reviewed = clock(review.reviewedAt);
  const archived = await exactBlob(db,review.candidateSha256,1_000_000,MEMBER_EVIDENCE_CANDIDATE_TYPE);
  const c = JSON.parse(archived.body.toString('utf8')) as Candidate;
  if (c.schemaVersion!=='2027-member-evidence-candidate-v1'||c.session!=='2027-2028'||
      c.servingEligible!==false||c.canonicalWriteAllowed!==false||c.availableBeforeObservationProved!==false||
      !['house','senate'].includes(c.chamber) || !Array.isArray(c.drafts) || c.drafts.length<1 || c.drafts.length>100 ||
      !Array.isArray(c.discoveryReceiptSha256s) || c.discoveryReceiptSha256s.length<1 ||
      c.discoveryReceiptSha256s.length>4 ||
      new Set([c.sourceReceiptSha256,...c.discoveryReceiptSha256s]).size!==c.discoveryReceiptSha256s.length+1 ||
      clock(c.claimedPublicationAt)>clock(c.observedAt)||clock(c.observedAt)>clock(archived.acceptedAt)||
      clock(archived.acceptedAt)>reviewed) throw Error('Unsupported candidate scope or clocks');
  if (review.decisions.length!==c.drafts.length ||
      new Set(review.decisions.map(d=>d.index)).size!==c.drafts.length ||
      review.decisions.some(d=>!Number.isInteger(d.index)||d.index<0||d.index>=c.drafts.length||
        !['exact_bill_shadow','issue_context','hold'].includes(d.decision)||!d.reason.trim()||d.reason.length>500))
    throw Error('One explicit bounded review decision per draft is required');
  const article = await source(db,c.sourceReceiptSha256,reviewed);
  const discovery=await Promise.all(c.discoveryReceiptSha256s.map(key=>source(db,key,reviewed)));
  if (c.sourceUrl!==article.receipt.sourceUrl || c.sourceBodySha256!==article.receipt.responseBodySha256 ||
      c.observedAt!==article.receipt.observedAt || clock(article.acceptedAt)>clock(archived.acceptedAt) ||
      discovery.some(d=>d.receipt.runId!==article.receipt.runId || clock(d.receipt.observedAt)>clock(c.observedAt) ||
        clock(d.acceptedAt)>clock(archived.acceptedAt)))
    throw Error('Candidate article or discovery receipt lineage mismatch');

  const {rows:members}=await db.query<EvidenceMember>(`
    SELECT m.id::text AS membership_id,l.id::text AS legislator_id,l.external_key,l.name,
      ch.slug AS chamber_slug,m.district,m.party,false AS "newSincePrior"
    FROM memberships m JOIN legislators l ON l.id=m.legislator_id
    JOIN legislative_sessions s ON s.id=m.session_id AND s.slug='2027-2028' AND s.jurisdiction_id=l.jurisdiction_id
    JOIN jurisdictions j ON j.id=s.jurisdiction_id AND j.slug='us-mn'
    JOIN chambers ch ON ch.id=m.chamber_id AND ch.jurisdiction_id=j.id
    WHERE m.id=$1::uuid AND ($2::timestamptz AT TIME ZONE 'America/Chicago')::date BETWEEN m.starts_on AND m.ends_on
  `,[c.membershipId,c.claimedPublicationAt]);
  const m=members[0];
  if (members.length!==1||!m||m.legislator_id!==c.legislatorId||m.external_key!==c.externalKey||
      m.name!==c.memberName||m.chamber_slug!==c.chamber||m.district!==c.district)
    throw Error('Exact dated Minnesota membership could not be rebound');

  const selected=review.decisions.filter(d=>d.decision!=='hold');
  const billIds=[...new Set(selected.flatMap(d=>c.drafts[d.index].target?.billId??[]))];
  const {rows:bills}=await db.query<{id:string;identifier:string}>(`
    SELECT b.id::text,b.identifier FROM bills b JOIN legislative_sessions s ON s.id=b.session_id AND s.slug='2027-2028'
    JOIN jurisdictions j ON j.id=s.jurisdiction_id AND j.slug='us-mn'
    WHERE b.id=ANY($1::uuid[]) AND b.metadata #>> '{revisorUniverse,liveSync}'='true'
  `,[billIds]);
  if (bills.length!==billIds.length || new Set(bills.map(b=>b.identifier)).size!==bills.length)
    throw Error('Exact 2027 bill binding could not be replayed');

  const page=verifyAttribution(c,m,article,discovery);
  const replay=stageMemberStatementDrafts(m,{ ...page,publishedAt:c.claimedPublicationAt },bills);
  const drafts:DurableEvidenceDraft[]=selected.map(d=>{
    const staged=c.drafts[d.index];
    const matches=replay.filter(r=>canonicalJson(r)===canonicalJson(staged));
    if (matches.length!==1||staged.target?.membershipId!==m.membership_id || (d.attributedExcerpt?.trim().length??0)<20 ||
        !d.attributedExcerpt || !staged.excerpt?.includes(d.attributedExcerpt) || !page.text.replace(/\s+/g,' ').includes(d.attributedExcerpt))
      throw Error('Reviewed attribution or retained draft could not be replayed');
    const {candidateKind,...draft}=staged;
    const exact=d.decision==='exact_bill_shadow';
    if (exact?(candidateKind!=='bill_statement_candidate'||!draft.target?.billId||draft.kind!=='direct_statement'||
        !['supports','opposes'].includes(draft.stance??'')||draft.metadata?.originalExtractorQuickCandidate!==true)
      :(candidateKind!=='general_issue_context'||Boolean(draft.target?.billId)))
      throw Error('Review cannot broaden the staged evidence scope');
    return {...draft, ...(exact?{}:{kind:'context' as const,stance:'neutral' as const}),
      metadata:{...draft.metadata, stagedOnly:false, servingEligible:false, mechanicallyActionable:false,
        modelWeight:0, quickEvidenceCandidate:exact, contextOnly:!exact,
        originalIssueStance:exact?undefined:draft.stance, candidateSha256:review.candidateSha256,
        sourceReceiptSha256:c.sourceReceiptSha256, sourceReviewAt:review.reviewedAt,
        sourceReviewReason:d.reason, attributedExcerpt:d.attributedExcerpt}};
  });
  const durableSource:DurableSourceDescriptor={sourceKind:'member_primary_article',sourceUrl:c.sourceUrl,
    jurisdictionSlug:'us-mn',sessionSlug:c.session,chamberSlug:c.chamber,
    contentSha256:c.sourceBodySha256, fetchedAt:c.observedAt,httpStatus:article.receipt.httpStatus,
    metadata:{retainedMemberEvidenceCandidateSha256:review.candidateSha256,sourceReceiptSha256:c.sourceReceiptSha256}};
  return {mode:'review_preview_only' as const, authorizedWrite:false as const,
    availableBeforeObservationProved:false as const, durableSource,drafts,
    held:review.decisions.filter(d=>d.decision==='hold').map(({index,reason})=>({index,reason}))};
}
