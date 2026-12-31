import type { PoolClient } from 'pg';
import { loadStage2Receipts } from '../../evidence/stage2-receipts';
import { getTexasOutsidePacPurposeDeclarationsByLrl, getTexasOutsideSpendingAtCutoff } from './stage1-wave-20261230';
import { parseTexasCutoffInstant, readVerifiedTexasBillDetail, readVerifiedTexasBillReceipts } from './unified-evidence';
import {
  compareTexasDocuments, readTexasBillResearchPacketForForecast, TEXAS_COMPLETED_SESSION_SINE_DIE,
  type TexasHistoricalAnalysisOrFiscalNote, type TexasHistoricalBillTextVersion,
} from './bill-documents-stage2';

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
  const subject = 'tx-lrl:' + lrlId;
  const { bySubject } = await loadStage2Receipts(db, 'us-tx', 'pac', [subject], cutoff.ms,
    () => texasPacReceipts(lrlId, cutoff.ms));
  return bySubject.get(subject)!;
}

type Hearings = ReturnType<typeof readVerifiedTexasBillReceipts>['witnessHearings'];

// The caller already applied the hearing-date cutoff. An admitted original for the exact
// bill, session, chamber and day replaces the bundled witnesses. Query errors propagate.
async function storedHearings(db: Reader, bundled: Hearings): Promise<Hearings> {
  if (!bundled.length) return bundled;
  const { rows } = await db.query<{ source_url: string; sha: string; witnesses: Hearings[number]['witnesses'] | null }>(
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
    [JSON.stringify(bundled.map(h => ({ url: h.sourceUrl, session: h.session,
      bill: h.billIdentifier, chamber: h.chamber, day: h.hearingDate })))],
  );
  const byUrl = new Map(rows.map(r => [r.source_url, r]));
  return bundled.map(h => {
    const row = byUrl.get(h.sourceUrl);
    return row?.witnesses ? { ...h, sourceSha256: row.sha, witnesses: row.witnesses, totalWitnesses: row.witnesses.length } : h;
  });
}

type Text = TexasHistoricalBillTextVersion;
type Analysis = TexasHistoricalAnalysisOrFiscalNote;

async function storedDocuments(db: Reader, sessions: readonly string[], bill: string, cutoff: number | null,
  bundled: readonly (Text | Analysis)[]) {
  const subject = (session: string) => 'tx-bill:' + session + ':' + bill;
  const { bySubject, origin } = await loadStage2Receipts<Text | Analysis>(db, 'us-tx', 'bills',
    sessions.map(subject), cutoff, key => bundled.filter(d => subject(d.session) === key));
  const documents = sessions.flatMap(s => (bySubject.get(subject(s)) ?? []).sort(compareTexasDocuments));
  return { origin,
    texts: documents.filter((d): d is Text => !('docType' in d)),
    analyses: documents.filter((d): d is Analysis => 'docType' in d) };
}

export async function loadTexasBillDetail(db: Reader, bill: string, session?: string, asOf?: string) {
  const detail = readVerifiedTexasBillDetail(bill, session, { asOf });
  const cutoff = parseTexasCutoffInstant(asOf);
  const known = Object.keys(TEXAS_COMPLETED_SESSION_SINE_DIE);
  const wanted = session?.trim().toUpperCase();
  const bundled = [...detail.historicalBillTexts, ...detail.historicalAnalysesAndFiscalNotes];
  // Keep the reader's session order, then sessions that only the database holds.
  const sessions = wanted ? known.filter(s => s === wanted) : [...new Set([...bundled.map(d => d.session), ...known])];
  if (!cutoff.valid || !detail.billIdentifier) return { ...detail, stage2Receipts: undefined };
  const witnessHearings = await storedHearings(db, detail.witnessHearings);
  if (!sessions.length || !/^[A-Z]+\d+$/.test(detail.billIdentifier)) return { ...detail, witnessHearings, stage2Receipts: undefined };
  const { texts, analyses, origin } = await storedDocuments(db, sessions, detail.billIdentifier, cutoff.ms, bundled);
  return { ...detail, witnessHearings, stage2Receipts: origin,
    historicalBillTexts: texts, historicalAnalysesAndFiscalNotes: analyses };
}

export async function loadTexasBillResearch(db: Reader, session: string, bill: string, asOf: string) {
  const packet = readTexasBillResearchPacketForForecast(session, bill, { asOf });
  if (!packet) return null;
  const receipts = readVerifiedTexasBillReceipts(packet.billIdentifier, packet.session, { asOf: packet.asOf });
  const { texts, analyses, origin } = await storedDocuments(db, [packet.session], packet.billIdentifier,
    Date.parse(packet.asOf), [...packet.billTextVersions, ...packet.billAnalyses, ...packet.fiscalNotes]);
  return { ...packet, stage2Receipts: origin, witnessHearings: await storedHearings(db, receipts.witnessHearings),
    billTextVersions: texts, billAnalyses: analyses.filter(d => d.docType === 'bill_analysis'),
    fiscalNotes: analyses.filter(d => d.docType === 'fiscal_note') };
}
