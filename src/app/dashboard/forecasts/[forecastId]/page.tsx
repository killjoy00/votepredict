import { notFound } from 'next/navigation';
import { readVerifiedMinnesotaBillReceipts } from '@/evidence/minnesota-unified-evidence';
import { ForecastWorkflowError, getForecastDetail } from '@/forecasting/workflows';
import { requireOwner } from '@/lib/auth/guard';
import { ForecastWorkflowDesk } from './forecast-workflow-desk';

export const dynamic = 'force-dynamic';

type PageProps = { params: Promise<{ forecastId: string }> };

function probability(value: number | undefined) {
  return value === undefined ? '—' : `${Math.round(value * 100)}%`;
}

export default async function ForecastWorkflowPage({ params }: PageProps) {
  const user = await requireOwner();
  const { forecastId } = await params;
  let detail;
  try {
    detail = await getForecastDetail(forecastId, user.id);
  } catch (error) {
    if (error instanceof ForecastWorkflowError && error.code === 'NOT_FOUND') notFound();
    throw error;
  }
  const latest = detail.revisions[0];
  const billCodeMatch = detail.targetType === 'bill' ? detail.targetLabel.match(/\b([HS]F\s*\d+)\b/i) : null;
  const billReceipts = billCodeMatch
    ? readVerifiedMinnesotaBillReceipts(billCodeMatch[1], {
        sessionSlug: detail.sessionSlug,
        asOf: latest?.generatedAt ?? undefined,
      })
    : null;
  const hasBillReceipts = Boolean(
    billReceipts &&
      (billReceipts.rolls.length > 0 ||
        billReceipts.authoredSessions.length > 0 ||
        billReceipts.hearingStatementCount > 0 ||
        billReceipts.recoveredMinuteDocuments.length > 0),
  );

  return (
    <main className="forecast-shell">
      <header className="forecast-header">
        <a href="/dashboard/forecasts">← Forecast history</a>
        <div className="forecast-heading">
          <span className="kicker">{detail.targetType === 'bill' ? 'Official bill forecast' : 'Proposal forecast'}</span>
          <h1>{detail.targetLabel}</h1>
          <p>{detail.chamberName} · {detail.revisions.length} saved revision{detail.revisions.length === 1 ? '' : 's'}</p>
        </div>
        <div className="latest-call"><span>Floor estimate</span><strong>{probability(latest?.passageProbability)}</strong><small>{latest ? `uncalibrated · r${latest.revisionNumber} · ${latest.researchMode === 'deep' ? 'Deep' : 'Quick'}` : 'No revision'}</small></div>
      </header>

      {hasBillReceipts && billReceipts ? (
        <section className="stage2-bill-receipts" aria-label="Stage 2 verified bill receipts">
          <div className="stage2-head">
            <span>Stage 2 verified bill receipts · {billReceipts.billIdentifier}</span>
            <small>
              {billReceipts.rolls.length} verified roll{billReceipts.rolls.length === 1 ? '' : 's'}
              {billReceipts.authoredSessions.length ? ` · authored in ${billReceipts.authoredSessions.join(', ')}` : ''}
              {billReceipts.hearingStatementCount ? ` · ${billReceipts.hearingStatementCount} hearing statement` : ''}
              {billReceipts.recoveredMinuteDocuments.length ? ` · ${billReceipts.recoveredMinuteDocuments.length} recovered committee minute PDF` : ''}
            </small>
          </div>
          <div className="stage2-links">
            {billReceipts.rolls.slice(0, 4).map((r) => (
              <a key={r.key} href={r.sourceUrl} target="_blank" rel="noreferrer">
                {r.date} · {r.kind === 'floor_vote' ? 'Floor' : 'Committee'} ({r.tally}) ↗
              </a>
            ))}
            {billReceipts.recoveredMinuteDocuments.slice(0, 2).map((doc) => (
              <a key={doc.contentSha256} href={doc.sourceUrl} target="_blank" rel="noreferrer">
                {doc.hearingDate} · {doc.committeeName} minutes ↗
              </a>
            ))}
          </div>
        </section>
      ) : null}

      <ForecastWorkflowDesk detail={detail} />

      <style>{`
        :global(body) { background: #f5f6f2; }
        .forecast-shell { width: min(1120px, calc(100% - 28px)); margin: 0 auto; padding: 24px 0 60px; color: #17201b; }
        .forecast-header { display: grid; grid-template-columns: 130px minmax(0, 1fr) 130px; gap: 26px; align-items: start; margin-bottom: 20px; }
        .forecast-header > a { color: #506559; font-size: 9.5px; font-weight: 760; text-decoration: none; }
        .forecast-heading .kicker { color: #7c867f; font-size: 8px; font-weight: 820; letter-spacing: .08em; text-transform: uppercase; }
        .forecast-heading h1 { margin: 5px 0 6px; font-size: clamp(22px, 4vw, 34px); line-height: 1.08; letter-spacing: -.04em; }
        .forecast-heading p { margin: 0; color: #737d76; font-size: 10px; }
        .latest-call { text-align: right; }
        .latest-call span, .latest-call small { display: block; color: #7d8780; font-size: 8px; }
        .latest-call strong { display: block; margin: 4px 0; font-size: 32px; line-height: 1; letter-spacing: -.04em; }
        .stage2-bill-receipts { background: #ffffff; border: 1px solid #dfe4dc; border-radius: 10px; padding: 12px 14px; margin-bottom: 16px; }
        .stage2-head { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px; align-items: baseline; margin-bottom: 8px; }
        .stage2-head span { font-size: 10px; font-weight: 760; letter-spacing: .05em; text-transform: uppercase; color: #365043; }
        .stage2-head small { font-size: 11px; color: #5a665f; }
        .stage2-links { display: flex; flex-wrap: wrap; gap: 8px; }
        .stage2-links a { font-size: 11px; color: #1f4f3c; background: #eef3ed; padding: 4px 9px; border-radius: 999px; text-decoration: none; }
        @media (max-width: 680px) {
          .forecast-shell { width: min(100% - 18px, 1120px); padding-top: 14px; }
          .forecast-header { grid-template-columns: 1fr auto; gap: 16px; }
          .forecast-header > a { grid-column: 1 / -1; }
          .latest-call { align-self: end; }
        }
      `}</style>
    </main>
  );
}
