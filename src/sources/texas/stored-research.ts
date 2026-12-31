import { isDeepStrictEqual } from 'node:util';
import type { PoolClient } from 'pg';
import { storedReceipts } from '../../evidence/stage2-receipts';
import { getTexasOutsidePacPurposeDeclarationsByLrl, getTexasOutsideSpendingAtCutoff } from './stage1-wave-20261230';
import { parseTexasCutoffInstant, readVerifiedTexasBillDetail, readVerifiedTexasBillReceipts } from './unified-evidence';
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

type Hearings = ReturnType<typeof readVerifiedTexasBillReceipts>['witnessHearings'];

// The caller already applied the hearing-date cutoff. Check exact bill, session,
// chamber and original before accepting published testimony or registration.
async function storedHearings(db: Reader, approved: Hearings) {
  if (!approved.length) return approved;
  const result = await db.query<{ source_url: string; sha: string; witnesses: Hearings[number]['witnesses'] }>(
    `SELECT sd.source_url, sd.content_sha256 AS sha, ei.metadata->'witnesses' AS witnesses
       FROM evidence_items ei JOIN source_documents sd ON sd.id = ei.source_document_id
       JOIN jurisdictions j ON j.id = sd.jurisdiction_id AND j.slug = 'us-tx'
       JOIN bills b ON b.id = ei.bill_id
       JOIN legislative_sessions s ON s.id = b.session_id AND s.jurisdiction_id = j.id AND sd.session_id = s.id
       JOIN jsonb_to_recordset($1) x(url text, session text, bill text, chamber text, day text)
         ON sd.source_url = x.url AND upper(s.slug) = x.session AND replace(b.identifier,' ','') = x.bill
        AND ei.metadata->>'hearingChamber' = x.chamber AND ei.metadata->>'hearingDate' = x.day
      WHERE sd.source_kind = 'texas_witness_list' AND ei.membership_id IS NULL
        AND ei.stance IS NULL AND ei.evidence_kind = 'context'`,
    [JSON.stringify(approved.map(h => ({ url: h.sourceUrl, session: h.session,
      bill: h.billIdentifier, chamber: h.chamber, day: h.hearingDate })))],
  ).catch(() => null);
  if (!result || result.rows.length !== approved.length) return approved;
  const byUrl = new Map(result.rows.map(r => [r.source_url, r]));
  const matched: Hearings = [];
  for (const h of approved) {
    const row = byUrl.get(h.sourceUrl);
    if (!row || row.sha !== h.sourceSha256 || !isDeepStrictEqual(row.witnesses, h.witnesses)) return approved;
    matched.push({ ...h, witnesses: row.witnesses });
  }
  return matched;
}

export async function loadTexasBillDetail(db: Reader, bill: string, session?: string, asOf?: string) {
  const detail = readVerifiedTexasBillDetail(bill, session, { asOf });
  const cutoff = parseTexasCutoffInstant(asOf);
  if (!cutoff.valid) return detail;
  const lookup = async <T extends {session: string; sourceUrl: string; usableAfter: string}>(docs: T[]) => {
    const results: T[] = [];
    for (const code of new Set(docs.map(d => d.session))) {
      results.push(...await storedReceipts(db, 'us-tx', 'tx-bill:' + code + ':' + detail.billIdentifier,
        cutoff.ms, docs.filter(d => d.session === code), r => r.sourceUrl));
    }
    return results;
  };
  return { ...detail, witnessHearings: await storedHearings(db, detail.witnessHearings),
    historicalBillTexts: await lookup(detail.historicalBillTexts),
    historicalAnalysesAndFiscalNotes: await lookup(detail.historicalAnalysesAndFiscalNotes) };
}

export async function loadTexasBillResearch(db: Reader, session: string, bill: string, asOf: string) {
  const packet = readTexasBillResearchPacketForForecast(session, bill, { asOf });
  if (!packet) return null;
  const subject = 'tx-bill:' + packet.session + ':' + packet.billIdentifier;
  const lookup = <T extends {sourceUrl: string; usableAfter: string}>(docs: T[]) =>
    storedReceipts(db, 'us-tx', subject, Date.parse(packet.asOf), docs, r => r.sourceUrl);
  const receipts = readVerifiedTexasBillReceipts(packet.billIdentifier, packet.session, { asOf: packet.asOf });
  return { ...packet, witnessHearings: await storedHearings(db, receipts.witnessHearings),
    billTextVersions: await lookup(packet.billTextVersions),
    billAnalyses: await lookup(packet.billAnalyses), fiscalNotes: await lookup(packet.fiscalNotes) };
}
