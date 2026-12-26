import { and, asc, eq, ilike, or } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { requireOwner } from '@/lib/auth/guard';
import { db } from '@/lib/db';
import { bills, legislativeSessions, jurisdictions } from '@/lib/db/schema';
import { readVerifiedMinnesotaBillReceipts } from '@/evidence/minnesota-unified-evidence';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  await requireOwner();

  const url = new URL(request.url);
  const query = url.searchParams.get('q')?.trim() ?? '';

  if (query.length < 2) {
    return NextResponse.json({ bills: [] });
  }

  const [currentSession] = await db
    .select({ id: legislativeSessions.id, slug: legislativeSessions.slug })
    .from(legislativeSessions)
    .innerJoin(jurisdictions, eq(jurisdictions.id, legislativeSessions.jurisdictionId))
    .where(and(eq(legislativeSessions.isCurrent, true), eq(jurisdictions.slug, 'us-mn')))
    .limit(1);

  if (!currentSession) {
    return NextResponse.json({ bills: [] });
  }

  const pattern = `%${query}%`;
  const matches = await db
    .select({
      id: bills.id,
      identifier: bills.identifier,
      title: bills.title,
      status: bills.status,
      sourceUrl: bills.sourceUrl,
    })
    .from(bills)
    .where(and(
      eq(bills.sessionId, currentSession.id),
      or(ilike(bills.identifier, pattern), ilike(bills.title, pattern)),
    ))
    .orderBy(asc(bills.identifier))
    .limit(8);

  const enriched = matches.map((bill) => {
    const receipts = readVerifiedMinnesotaBillReceipts(bill.identifier, { sessionSlug: currentSession.slug });
    return {
      ...bill,
      verifiedReceipts: {
        rollCount: receipts.rolls.length,
        journalProofCount: receipts.journalProofs.length,
        authoredSessionCount: receipts.authoredSessions.length,
        recoveredMinuteCount: receipts.recoveredMinuteDocuments.length,
      },
    };
  });

  return NextResponse.json({ bills: enriched });
}
