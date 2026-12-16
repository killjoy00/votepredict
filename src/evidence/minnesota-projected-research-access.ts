import replay from '../../docs/evaluation/source-proof/2027-gambling-research-replay-20261214.json';
import blaine from '../../docs/evaluation/source-proof/2027-gambling-blaine-ford-candidate-20261214.json';
import blaineReview from '../../docs/evaluation/source-proof/2027-gambling-blaine-ford-reviewed-20261214.json';
import blaineRetention from '../../docs/evaluation/source-proof/2027-gambling-blaine-retention-verified-20261215.json';
import hastings from '../../docs/evaluation/source-proof/2027-gambling-hastings-named-policy-vote-20261214.json';
import seifert from '../../docs/evaluation/source-proof/2027-gambling-seifert-owner-reviewed-video-20261215.json';

type Source = { url: string; sha256?: string; bytes?: number; pages?: number[]; receiptSha256?: string };
export type MinnesotaProjectedResearchRecord = {
  key: string;
  family: 'candidate_statement' | 'municipal_decision';
  category: 'owner_reviewed_report' | 'substantive_local_vote' | 'individual_permit_context';
  date: string;
  verifiedBy: string;
  sources: Source[];
  topics: string[];
  scope: string;
  exactQuestion?: string;
  recordedChoice: 'yea' | 'nay' | null;
  attribution: string;
  originalRetentionVerified: boolean;
  historicalPublicBy: null;
};
const sha256 = /^[a-f0-9]{64}$/;
const binary = (value: string): 'yea' | 'nay' | null => value === 'yea' || value === 'nay' ? value : null;
const before = (day: string, cutoff: string) => day < cutoff.slice(0, 10);

function readBlaine(cutoff: string): MinnesotaProjectedResearchRecord[] {
  if (!before(blaineRetention.observedAt.slice(0,10), cutoff)
    || !blaineReview.researchSemanticVerified || blaineReview.member.lrlId !== blaine.member.lrlId
    || blaineReview.candidateBlob !== blaineRetention.candidateBlob
    || blaineRetention.memberId !== blaine.member.lrlId || blaineRetention.state !== 'retained_verified'
    || !blaineRetention.primaryReadOnly || blaineRetention.reports.length !== blaine.originals.length
    || blaineRetention.expectedSources !== blaine.originals.length
    || blaine.originals.reduce((sum, original) => sum + original.bytes, 0) !== blaineRetention.expectedBytes
    || blaineRetention.productionAdmissionVerified || blaineRetention.servingEligible
    || blaineRetention.canonicalWriteAllowed || blaineRetention.modelWeight !== 0
    || new Set(blaineRetention.reports.map(r => r.receiptSha256)).size !== blaineRetention.reports.length
    || blaineRetention.ledgerSha256.length !== 2 || !blaineRetention.ledgerSha256.every(s => sha256.test(s))) return [];
  const sources = new Map<string, Source>();
  for (const original of blaine.originals) {
    const retained = blaineRetention.reports.filter(r => r.id === original.id && r.sha256 === original.sha256
      && r.bytes === original.bytes && sha256.test(r.receiptSha256));
    const inspected = blaineReview.sourceCapture.originals.filter(r => r.id === original.id
      && r.sha256 === original.sha256 && r.bytes === original.bytes && r.localHashRecomputed);
    if (retained.length !== 1 || inspected.length !== 1 || !sha256.test(original.sha256)) return [];
    sources.set(original.id,{url:original.url,sha256:original.sha256,bytes:original.bytes,
      pages:inspected[0].pages,receiptSha256:retained[0].receiptSha256});
  }
  return blaine.records.flatMap(r => {
    const findings = blaineReview.verification.findings.filter(f => f.recordKey === r.recordKey
      && f.sourceIds.join('|') === r.sourceIds.join('|'));
    const selected = r.sourceIds.flatMap(id => sources.get(id) ?? []);
    const recordedChoice = binary(r.choice);
    if (!before(r.date,cutoff) || findings.length !== 1 || !recordedChoice || selected.length !== r.sourceIds.length
      || !['direct','motionContext'].includes(r.category)) return [];
    return [{key:r.recordKey,family:'municipal_decision',category:r.category === 'direct'
      ? 'substantive_local_vote' : 'individual_permit_context',date:r.date,verifiedBy:blaineRetention.observedAt,
      topics:r.topics,scope:r.scope,exactQuestion:findings[0].question,recordedChoice,sources:selected,
      attribution:r.attribution ?? 'Limited to the exact individual permit motion; not a general policy decision.',
      originalRetentionVerified:true,historicalPublicBy:null}];
  });
}

function readHastings(lrlId: string, cutoff: string): MinnesotaProjectedResearchRecord[] {
  if (!before(hastings.reviewDate,cutoff)) return [];
  return hastings.localEvents.flatMap(e => {
    if (!e.vote?.namedProjectedChoice) return [];
    const choice=e.vote.namedProjectedChoice;
    const records=hastings.records.filter(r => r.lrlId===lrlId && r.eventId===e.eventId && r.date===e.date
      && r.action===choice.choice && r.sourceUrl===e.sources.minutes && r.proposalVersionUrl===e.sources.itemPacket);
    if (choice.lrlId!==lrlId || !records.length || !before(e.date,cutoff) || e.adoptedOption!=='A'
      || choice.choice!=='yea' || e.vote.yes!==7 || e.vote.no!==0 || e.vote.absent!==0
      || new Set(e.vote.memberAttendance).size!==7 || e.vote.seconder!=='Fox') return [];
    return [{key:e.eventId,family:'municipal_decision',category:'substantive_local_vote',date:e.date,
      verifiedBy:hastings.reviewDate,topics:[...new Set(records.map(r=>r.topic))],scope:records[0].proposalScope,
      exactQuestion:e.item,recordedChoice:'yea',attribution:choice.method,
      sources:[{url:e.sources.minutes},{url:e.sources.itemPacket}],
      originalRetentionVerified:false,historicalPublicBy:null}];
  });
}

function readSeifert(cutoff: string): MinnesotaProjectedResearchRecord[] {
  if (!before(seifert.ownerReview.reviewedOn,cutoff) || !before(seifert.source.publicationDate,cutoff)
    || !seifert.researchOnly || seifert.productionAdmissionVerified || seifert.servingEligible
    || seifert.canonicalWriteAllowed || seifert.modelWeight !== 0 || seifert.independentSemanticVerification
    || seifert.originalRetentionVerified || seifert.ownerReview.candidateWordsVerified
    || seifert.ownerReview.transcriptAvailable || seifert.ownerReview.exactQuote !== null) return [];
  return [{key:seifert.recordKey,family:'candidate_statement',category:'owner_reviewed_report',
    date:seifert.source.publicationDate,verifiedBy:seifert.ownerReview.reviewedOn,topics:[seifert.interpretation.topic],
    scope:seifert.interpretation.scope,recordedChoice:null,attribution:'Owner-reported viewing; no independently checked exact words or transcript.',
    sources:[{url:seifert.source.url},{url:seifert.source.dateEvidenceUrl}],originalRetentionVerified:false,historicalPublicBy:null}];
}

/** Bounded stable-person access for a future input builder; does not run any model. */
export function readMinnesotaProjectedResearchContext(input: { lrlId: string; cutoff: string }) {
  if (!/^[1-9][0-9]{0,8}$/.test(input.lrlId)) throw new Error('Exact Minnesota LRL ID required');
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(input.cutoff)
    || !Number.isFinite(Date.parse(input.cutoff))
    || new Date(input.cutoff).toISOString().slice(0,19) !== input.cutoff.slice(0,19)) throw new Error('Exact UTC cutoff required');
  const known = replay.members.some(m => m.id === input.lrlId);
  const records = known ? [
    ...(input.lrlId === blaine.member.lrlId ? readBlaine(input.cutoff) : []),
    ...readHastings(input.lrlId,input.cutoff),
    ...(input.lrlId === seifert.member.lrlId ? readSeifert(input.cutoff) : []),
  ] : [];
  return {
    boundary:'bounded_minnesota_projected_research_context_v1' as const,
    status:!known?'person_not_in_pinned_roster' as const:records.length?'context_available' as const:'no_context_in_bounded_slice' as const,
    historicalEvaluationEligible:false as const,servingEligible:false as const,
    presentPosition:'unknown' as const,missingMeans:'unknown' as const,
    records:records.sort((a,b)=>a.date.localeCompare(b.date)||a.key.localeCompare(b.key)),
  };
}
