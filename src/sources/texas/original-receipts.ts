import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export type TexasOriginalKind =
  | 'house_media' | 'house_newsletter' | 'senate_press'
  | 'campaign' | 'press' | 'questionnaire' | 'prior_office' | 'capture';

export interface TexasOriginalReceipt {
  sourceUrl: string;
  sourceSha256: string;
  sourceBytes: number;
  fetchedAtUtc: string;
  usableAfter: string;
  publishedOn: string | null;
  historicalSession: string | null;
  title: string;
  discoveryUrl: string | null;
  discoverySha256: string | null;
}

export interface TexasProvisionalIdentity {
  seatId: string;
  name: string;
  lrlId: number | null;
  candidateLrlIds: number[];
  status: 'provisional' | 'ambiguous' | 'held';
  sourceUrl: string;
  sourceSha256: string;
  swornServiceVerified: false;
  winnerVotes: number;
  ballotName: string;
  party: string;
  fetchedAtUtc: string;
  electionSourceUrl: string;
  electionSourceSha256: string;
}

type Original = TexasOriginalReceipt & {
  kind: TexasOriginalKind;
  url: string;
  owners: string[];
  recordKey?: string;
  lrlId?: number;
  seatId?: string;
  status: 'verified';
};
type Document = {
  originals: Original[];
  provisional: TexasProvisionalIdentity[];
  election: { sourceUrl: string; sourceSha256: string; fetchedAtUtc: string };
  profiles: Array<{
    lrlId: number; seatId: string; sourceUrl: string; sourceSha256: string;
    fetchedAtUtc: string; serviceRows: unknown[];
  }>;
};

const identity = (name: string) => name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

let index: {
  receipts: Map<string, Original>;
  provisional: Map<string, TexasProvisionalIdentity>;
  offices: Map<string, Original>;
} | undefined;

function verifiedIndex() {
  if (index) return index;
  const doc = JSON.parse(readFileSync(join(process.cwd(), 'data/texas/original-receipts-20261227.json'), 'utf8')) as Document;
  const receipts = new Map<string, Original>();
  const offices = new Map<string, Original>();
  const provisional = new Map<string, TexasProvisionalIdentity>();
  const profiles = new Map(doc.profiles.map(p => [p.lrlId, p]));
  for (const association of doc.provisional) {
    const ids = association.candidateLrlIds;
    const available = Date.parse(association.fetchedAtUtc);
    const matched = ids.map(id => profiles.get(id));
    const ambiguous = ids.length > 1;
    const origin = ambiguous ? doc.election : matched[0];
    if (!origin || !Number.isFinite(available) || provisional.has(association.seatId) ||
        association.swornServiceVerified !== false || ids.length !== new Set(ids).size ||
        association.status !== (ambiguous ? 'ambiguous' : 'provisional') ||
        association.lrlId !== (ambiguous ? null : ids[0]) ||
        association.sourceUrl !== origin.sourceUrl || association.sourceSha256 !== origin.sourceSha256 ||
        association.electionSourceUrl !== doc.election.sourceUrl ||
        association.electionSourceSha256 !== doc.election.sourceSha256 || !(Date.parse(doc.election.fetchedAtUtc) <= available) ||
        matched.some(p => !p || p.seatId !== association.seatId || p.serviceRows.length ||
          !/^[a-f0-9]{64}$/.test(p.sourceSha256) || !(Date.parse(p.fetchedAtUtc) <= available))) {
      throw new Error(`Invalid Texas provisional identity for ${association.seatId}`);
    }
    provisional.set(association.seatId, association);
  }
  for (const row of doc.originals) {
    if (row.status !== 'verified' || !/^[a-f0-9]{64}$/.test(row.sourceSha256) || row.sourceBytes <= 0 ||
        !(Date.parse(row.usableAfter) <= Date.parse(row.fetchedAtUtc)) || row.sourceSha256 === row.discoverySha256 ||
        (!row.publishedOn && row.usableAfter !== row.fetchedAtUtc) || !/^https?:\/\//.test(row.sourceUrl) ||
        !row.owners.length || (row.kind === 'campaign' && /election[-_/]?results|wikipedia\.org/i.test(row.sourceUrl))) {
      throw new Error('Invalid Texas original receipt');
    }
    if (row.kind === 'prior_office') {
      if (!row.recordKey || !row.lrlId || offices.has(row.recordKey)) throw new Error('Invalid prior-office receipt');
      offices.set(row.recordKey, row);
      continue;
    }
    for (const owner of new Set(row.owners.map(identity))) {
      const key = JSON.stringify([row.kind, row.url, owner]);
      if (receipts.has(key)) throw new Error('Duplicate original identity');
      receipts.set(key, row);
    }
  }
  index = { receipts, offices, provisional };
  return index;
}

export function texasOriginalReceipt(url: string, ownerName: string, kind: TexasOriginalKind): TexasOriginalReceipt | null {
  return verifiedIndex().receipts.get(JSON.stringify([kind, url, identity(ownerName)])) ?? null;
}

export function texasProvisionalIdentity(seatId: string): TexasProvisionalIdentity | null {
  return verifiedIndex().provisional.get(seatId) ?? null;
}

export function texasPriorOfficeReceipt(recordKey: string): Original | null {
  return verifiedIndex().offices.get(recordKey) ?? null;
}
