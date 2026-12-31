import { pool } from '@/lib/db';
import { loadTexasBillDetail } from '@/sources/texas/stored-research';
import { NextResponse } from 'next/server';
import { requireOwner } from '@/lib/auth/guard';
import {
  parseTexasCutoffInstant,
  UNIFIED_TX_EVIDENCE_CONTRACT_VERSION,
} from '@/sources/texas/unified-evidence';

export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  context: { params: Promise<{ billId: string }> },
) {
  await requireOwner();
  const { billId } = await context.params;
  const decoded = decodeURIComponent(billId).trim();
  const url = new URL(request.url);
  const session = url.searchParams.get('session')?.trim() || undefined;
  const asOf = url.searchParams.get('asOf')?.trim() || undefined;
  if (asOf && !parseTexasCutoffInstant(asOf).valid) {
    return NextResponse.json({ error: 'Invalid asOf cutoff timestamp' }, { status: 400 });
  }

  const detail = await loadTexasBillDetail(pool, decoded, session, asOf);
  if (
    !detail.billIdentifier ||
    (detail.prefiles90R.length === 0 &&
      detail.indexedHistories.length === 0 &&
      detail.gamblingVotes.length === 0 &&
      detail.witnessHearings.length === 0 &&
      detail.authorRelationships.length === 0 &&
      detail.recoveredHistories.length === 0 &&
      detail.senateFloorSupplementRolls.length === 0 &&
      detail.floorRollCalls.length === 0 &&
      detail.committeeRollCalls.length === 0 &&
      detail.historicalBillTexts.length === 0 &&
      detail.historicalAnalysesAndFiscalNotes.length === 0)
  ) {
    return NextResponse.json({ error: 'Texas bill not found' }, { status: 404 });
  }

  return NextResponse.json({
    contractVersion: UNIFIED_TX_EVIDENCE_CONTRACT_VERSION,
    jurisdiction: 'us-tx',
    stage3ForecastingStatus: 'held',
    bill: detail,
  });
}
