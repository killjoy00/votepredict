import type { EvidenceDraft } from './types';
import type { VerifiedImpactProof } from './verified-impact-proof';

export interface DeepResearchSubject {
  identifier?: string;
  title: string;
  summary?: string;
  sourceUrl?: string;
}

export interface DeepResearchSourceReference {
  id: string;
  url: string;
  title?: string;
}

export interface DeepResearchRequest {
  forecastId: string;
  billId?: string;
  proposalId?: string;
  chamberId: string;
  asOf: string;
  subject?: DeepResearchSubject;
  targets: readonly {
    membershipId: string;
    memberName?: string;
    party?: string;
    district?: string;
    yesProbability?: number;
    rationale: string;
    /**
     * Stored Stage 2 records on this bill at the request cutoff. Context only: providers
     * must not turn these into evidence drafts or prompt text while Stage 3 is held.
     */
    storedEvidence?: StoredMemberEvidence;
  }[];
}

export interface StoredMemberEvidence {
  /** Bill-level context is never a member position. Excluded from the prompt. */
  billContext?: readonly import('./stage2-followup').ContextRow[];
  servesProbabilityWeights: false;
  asOf: string;
  /** Digest of the member's complete eligible record set, for parity with the profile. */
  coverageDigestSha256: string | null;
  total: number;
  records: readonly { key: string; family: string; billIdentifier: string | null; choice: string | null;
    sourceUrl: string; sourceSha256: string | null; usableAfter: string | null }[];
}

export interface DeepResearchProviderResult {
  provider: string;
  providerVersion?: string;
  evidence: EvidenceDraft[];
  sourceReferences?: DeepResearchSourceReference[];
  diagnostics?: Record<string, unknown>;
  /** Trusted verifier output; the gateway's model schema cannot supply these receipts. */
  verifiedImpactProofs?: readonly VerifiedImpactProof[];
}

export interface DeepResearchProvider {
  readonly name: string;
  readonly version?: string;
  research(request: DeepResearchRequest): Promise<DeepResearchProviderResult>;
}
