import type { PoolClient } from 'pg';
import { storedReceipts } from '../../evidence/stage2-receipts';
import { getTexasOutsidePacPurposeDeclarationsByLrl, getTexasOutsideSpendingAtCutoff } from './stage1-wave-20261230';
import { parseTexasCutoffInstant, readVerifiedTexasBillDetail } from './unified-evidence';
import { readTexasBillResearchPacketForForecast } from './bill-documents-stage2';

type Reader = Pick<PoolClient, 'query'>;

export function texasPacReceipts(lrlId: number, cutoff: number | null) {
  const source = getTexasOutsideSpendingAtCutoff(lrlId, cutoff);
  if (!source) return [];
  return getTexasOutsidePacPurposeDeclarationsByLrl(lrlId, cutoff).map(row => ({
    ...row, key: 'tx:tec-outside-purpose:' + row.recordKey, family: 'pac_purpose',
    lrlId, stance: null, sourceUrl: source.sourceUrl, sourceSha256: source.sourceSha256,
  }));
}

export async function loadTexasPacReceipts(db: Reader, lrlId: number, asOf?: string) {
  const cutoff = parseTexasCutoffInstant(asOf);
  if (!cutoff.valid) return [];
  return storedReceipts(db, 'us-tx', 'tx-lrl:' + lrlId, cutoff.ms, texasPacReceipts(lrlId, cutoff.ms), r => r.key);
}

export async function loadTexasBillDetail(db: Reader, bill: string, session?: string, asOf?: string) {
  const detail = readVerifiedTexasBillDetail(bill, session, { asOf });
  const cutoff = parseTexasCutoffInstant(asOf);
  if (!cutoff.valid) return detail;
  const lookup = async <T extends {session: string; sourceUrl: string}>(docs: T[]) => {
    const results: T[] = [];
    for (const code of new Set(docs.map(d => d.session))) {
      results.push(...await storedReceipts(db, 'us-tx', 'tx-bill:' + code + ':' + detail.billIdentifier,
        cutoff.ms, docs.filter(d => d.session === code), r => r.sourceUrl));
    }
    return results;
  };
  return { ...detail, historicalBillTexts: await lookup(detail.historicalBillTexts),
    historicalAnalysesAndFiscalNotes: await lookup(detail.historicalAnalysesAndFiscalNotes) };
}

export async function loadTexasBillResearch(db: Reader, session: string, bill: string, asOf: string) {
  const packet = readTexasBillResearchPacketForForecast(session, bill, { asOf });
  if (!packet) return null;
  const subject = 'tx-bill:' + packet.session + ':' + packet.billIdentifier;
  const lookup = <T extends {sourceUrl: string}>(docs: T[]) =>
    storedReceipts(db, 'us-tx', subject, Date.parse(packet.asOf), docs, r => r.sourceUrl);
  return { ...packet, billTextVersions: await lookup(packet.billTextVersions),
    billAnalyses: await lookup(packet.billAnalyses), fiscalNotes: await lookup(packet.fiscalNotes) };
}
