import { NextResponse } from 'next/server';
import { requireOwner } from '@/lib/auth/guard';
import {
  parseTexasCutoffInstant,
  readVerifiedTexasBillReceipts,
  searchTexasStage1BillIndex,
  UNIFIED_TX_EVIDENCE_CONTRACT_VERSION,
} from '@/sources/texas/unified-evidence';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  await requireOwner();
  const url = new URL(request.url);
  const asOf = url.searchParams.get('asOf')?.trim() || undefined;
  if (asOf && !parseTexasCutoffInstant(asOf).valid) {
    return NextResponse.json({ error: 'Invalid asOf cutoff timestamp' }, { status: 400 });
  }
  const q = url.searchParams.get('q')?.trim() ?? '';
  const session = url.searchParams.get('session')?.trim() ?? '';
  const chamber = url.searchParams.get('chamber')?.trim() ?? '';
  const gamblingOnly = url.searchParams.get('gamblingOnly') === 'true' || url.searchParams.get('gamblingOnly') === '1';
  const page = Number(url.searchParams.get('page') ?? '1');
  const pageSize = Math.min(25, Math.max(1, Number(url.searchParams.get('pageSize') ?? '12') || 12));

  if (q.length < 2 && !gamblingOnly && !session) {
    return NextResponse.json({
      contractVersion: UNIFIED_TX_EVIDENCE_CONTRACT_VERSION,
      jurisdiction: 'us-tx',
      total: 0,
      page: 1,
      pages: 1,
      bills: [],
    });
  }

  const result = searchTexasStage1BillIndex({
    asOf,
    q,
    session,
    chamber,
    gamblingOnly,
    page: Number.isFinite(page) ? page : 1,
    pageSize,
  });

  const bills = result.rows.map((row) => {
    const receipts = readVerifiedTexasBillReceipts(row.billIdentifier, row.session, { asOf });
    return {
      ...row,
      verifiedReceipts: {
        gamblingVoteCount: receipts.gamblingVotes.length,
        analysisAndFiscalNoteCount: receipts.analysesAndFiscalNotes.length,
        gamblingWitnessHearingCount: receipts.witnessHearings.length,
        parsedWitnessHearingCount: receipts.witnessHearings.length,
        witnessListCatalogCount: receipts.witnessCatalogCount,
      },
    };
  });

  return NextResponse.json({
    contractVersion: UNIFIED_TX_EVIDENCE_CONTRACT_VERSION,
    jurisdiction: 'us-tx',
    total: result.total,
    page: result.page,
    pages: result.pages,
    bills,
  });
}
