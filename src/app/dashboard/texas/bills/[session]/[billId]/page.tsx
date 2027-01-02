import Link from 'next/link';
import { notFound } from 'next/navigation';
import { compareBillText, MAX_DOCUMENT_CHARS } from '@/bills/compare';
import { safeSource } from '@/bills/compare-selection';
import { TEXAS_DASHBOARD_ROUTES as routes, texasBillHref } from '@/dashboard/navigation';
import { requireOwner } from '@/lib/auth/guard';
import { pool } from '@/lib/db';
import { TEXAS_COMPLETED_SESSION_SINE_DIE, type TexasDocumentAvailabilityBasis } from '@/sources/texas/bill-documents-stage2';
import { loadTexasBillDetail } from '@/sources/texas/stored-research';
import { parseTexasCutoffInstant } from '@/sources/texas/unified-evidence';
import { ComparisonViewer } from '../../../../bills/compare/viewer';
import styles from '../../../../bills/compare/compare.module.css';

export const dynamic = 'force-dynamic';

const BASIS: Record<TexasDocumentAvailabilityBasis, string> = {
  session_sine_die_conservative_upper_bound: 'held to the end of session',
  printed_document_date: 'held to its printed date',
  collection_timestamp: 'held to our capture time',
};
const MODES = [['testified', 'Testified'], ['registered_not_testifying', 'Registered, did not testify'],
  ['written_testimony', 'Written testimony']] as const;

function scalar(v: string | string[] | undefined): string {
  return typeof v === 'string' ? v.trim() : '';
}

function readable(value: string): string {
  const text = value.replaceAll('_', ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function Source({ url }: { url: string | null }) {
  const href = safeSource(url);
  return href ? <a href={href} target="_blank" rel="noreferrer">Official document ↗</a> : <small>No web link</small>;
}

/** One Texas bill: every stored version, analysis, fiscal note, hearing and roll call. */
export default async function TexasBillPage({ params, searchParams }: {
  params: Promise<{ session: string; billId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireOwner();
  const route = await params;
  const session = decodeURIComponent(route.session).trim().toUpperCase();
  const bill = decodeURIComponent(route.billId).toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!/^[HS](?:B|JR|CR|R)[1-9]\d*$/.test(bill) ||
      !(session === '90R' || Object.hasOwn(TEXAS_COMPLETED_SESSION_SINE_DIE, session))) notFound();
  const query = await searchParams;
  const asOf = scalar(query.asOf) || undefined;
  const invalidCutoff = !parseTexasCutoffInstant(asOf).valid;
  const detail = await loadTexasBillDetail(pool, bill, session, asOf);
  const { historicalBillTexts: texts, historicalAnalysesAndFiscalNotes: documents, witnessHearings: hearings } = detail;
  const prefileText = detail.prefile90RText;
  const history = detail.indexedHistories[0];
  const prefile = detail.prefiles90R[0];
  const rolls = [
    ...detail.floorRollCalls.map((r) => ({ key: r.eventKey, date: r.occurredOn, body: `${r.chamber} floor`, text: r.motionText, tally: r.tally, url: r.sourceUrl })),
    ...detail.committeeRollCalls.map((r, i) => ({ key: `c${i}`, date: r.date, body: `${r.chamber} ${r.committeeName}`, text: r.outcome ?? 'Committee vote', tally: r.tally, url: r.sourceUrl })),
  ].sort((a, b) => a.date.localeCompare(b.date));
  if (!asOf && !history && !prefile && !texts.length && !documents.length && !hearings.length && !rolls.length) notFound();

  const from = scalar(query.from).toUpperCase();
  const to = scalar(query.to).toUpperCase();
  const left = texts.find((t) => t.versionCode === from);
  const right = texts.find((t) => t.versionCode === to);
  const tooLong = [left, right].some((t) => (t?.fullText?.length ?? 0) > MAX_DOCUMENT_CHARS);
  const comparison = left?.fullText && right?.fullText && left !== right && !tooLong
    ? compareBillText(left.fullText, right.fullText) : null;
  const self = texasBillHref(session, bill);
  const entries = hearings.reduce((sum, h) => sum + h.witnesses.length, 0);
  const caption = history?.caption ?? prefile?.caption;

  return (
    <main className={styles.shell}>
      <header className={styles.hero}>
        <span className={styles.kicker}>Texas bill · {session}</span>
        <h1>{bill}</h1>
        {caption ? <p>{caption}</p> : null}
        <p className={styles.sourceLinks}>
          <a href={`https://capitol.texas.gov/BillLookup/History.aspx?LegSess=${session}&Bill=${bill}`} target="_blank" rel="noreferrer">Official history ↗</a>
          <Link prefetch={false} href={routes.billComparison}>All Texas bills</Link>
        </p>
      </header>
      {invalidCutoff ? <p className={styles.notice} role="alert">That date is not valid. Use YYYY-MM-DD.</p> : null}
      {detail.stage2Receipts?.source === 'bundle' ? <p className={styles.note}>
        Bill documents below come from the reviewed file bundle. They are not in the database yet.
      </p> : null}

      <section className={styles.panel} aria-labelledby="tx-versions">
        <div className={styles.sectionHeader}><h2 id="tx-versions">Bill versions ({texts.length + Number(!!prefileText)})</h2></div>
        <form action={self} method="get" className={styles.form}>
          <label>Available before (UTC)<input name="asOf" defaultValue={asOf} placeholder="YYYY-MM-DD" /></label>
          {[['from', 'From version', from || texts[0]?.versionCode], ['to', 'To version', to || texts.at(-1)?.versionCode]].map(([name, label, value]) =>
            <label key={name}>{label}<select name={name} defaultValue={value}>
              {texts.map((t) => <option key={t.versionCode} value={t.versionCode}>{readable(t.versionLabel)}</option>)}
            </select></label>)}
          <button type="submit">{texts.length > 1 ? 'Compare versions' : 'Apply date'}</button>
        </form>
        {prefileText ? <details className={styles.inventory}>
          <summary>Introduced · {prefileText.wordCount.toLocaleString('en-US')} words</summary>
          <p className={styles.sourceLinks}><Source url={prefileText.sourceUrl} /></p>
          <p className={styles.preview} style={{ whiteSpace: 'pre-wrap' }}>{prefileText.fullText}</p>
        </details> : texts.length ? texts.map((t) => <details key={t.sourceUrl} className={styles.inventory}>
          <summary>{readable(t.versionLabel)} · {t.wordCount.toLocaleString('en-US')} words</summary>
          <p className={styles.sourceLinks}><Source url={t.sourceUrl} /></p>
          <p className={styles.preview} style={{ whiteSpace: 'pre-wrap' }}>{t.excerpt}{t.charCount > t.excerpt.length ? '…' : ''}</p>
        </details>) : <p className={styles.note}>No stored bill text{asOf ? ' before this date' : ''}.</p>}
      </section>

      {detail.amendmentDocuments.map((r) => <details key={r.key} className={styles.panel}>
        <summary>{r.label}</summary>
        <p className={styles.note}>Check the official PDF for exact wording, line numbers and formatting. Text extraction can omit image pages and misread spacing and symbols.</p>
        <p className={styles.sourceLinks}><Source url={r.sourceUrl} /></p>
        <p className={styles.preview} style={{ whiteSpace: 'pre-wrap' }}>{r.excerpt.slice(0, 4000)}{r.excerpt.length > 4000 ? '…' : ''}</p>
      </details>)}

      {(from || to) && !comparison && !invalidCutoff && texts.length > 1 ? <p className={styles.notice}>
        {tooLong ? 'A selected version is too long to compare here. Open the official document instead.' : 'Choose two different versions that both have text.'}
      </p> : null}
      {comparison && left?.fullText && right?.fullText ? <section className={styles.comparison} aria-label="Version comparison">
        <div className={styles.panel}><h2>{readable(left.versionLabel)} → {readable(right.versionLabel)}</h2></div>
        <ComparisonViewer key={from + to} comparison={comparison} originals={{ before: left.fullText, after: right.fullText }}
          shareHref={`${self}?${new URLSearchParams({ ...(asOf ? { asOf } : {}), from, to })}`} />
      </section> : null}

      {(['bill_analysis', 'fiscal_note'] as const).map((type) => {
        const rows = documents.filter((d) => d.docType === type);
        const title = type === 'bill_analysis' ? 'Bill analyses' : 'Fiscal notes';
        return <section key={type} className={styles.panel} aria-labelledby={`tx-${type}`}>
          <div className={styles.sectionHeader}><h2 id={`tx-${type}`}>{title} ({rows.length})</h2></div>
          {rows.length ? rows.map((d) => <details key={d.sourceUrl} className={styles.inventory}>
            <summary>{readable(d.stageLabel)}{d.printedOn ? ` · dated ${d.printedOn}` : ''}</summary>
            <p className={styles.note}>Usable from {d.usableAfter.slice(0, 10)}, {BASIS[d.availabilityBasis]}.</p>
            <p className={styles.sourceLinks}><Source url={d.sourceUrl} /></p>
            <p className={styles.preview} style={{ whiteSpace: 'pre-wrap' }}>{d.fullText ?? d.excerpt}</p>
          </details>) : <p className={styles.note}>None stored{asOf ? ' before this date' : ''}.</p>}
        </section>;
      })}

      <section className={styles.panel} aria-labelledby="tx-witnesses">
        <div className={styles.sectionHeader}><h2 id="tx-witnesses">Hearing witnesses ({entries.toLocaleString('en-US')})</h2></div>
        <p className={styles.note}>Positions belong to the witnesses, not to any legislator.</p>
        {hearings.length ? hearings.map((h) => <details key={h.key} className={styles.inventory}>
          <summary>{h.hearingDate ?? 'Date unknown'} · {h.chamber} {h.committee} · {h.witnesses.length} entries</summary>
          <p className={styles.sourceLinks}><Source url={h.sourceUrl} /></p>
          {MODES.map(([mode, label]) => {
            const people = h.witnesses.filter((w) => w.mode === mode);
            return people.length ? <div key={mode}><h3>{label} ({people.length})</h3>
              <ul>{people.map((w, i) => <li key={i}><strong>{w.position}</strong> · {w.entry}</li>)}</ul></div> : null;
          })}
        </details>) : <p className={styles.note}>No stored witness list{asOf ? ' before this date' : ''}.</p>}
      </section>

      <section className={styles.panel} aria-labelledby="tx-rolls">
        <div className={styles.sectionHeader}><h2 id="tx-rolls">Recorded votes ({rolls.length})</h2></div>
        {rolls.length ? rolls.map((r) => <article key={r.key} className={styles.versionRow}>
          <div><strong>{r.date} · {r.body} · {r.tally}</strong><small>{r.text}</small></div>
          <span className={styles.sourceLinks}><Source url={r.url} /></span>
        </article>) : <p className={styles.note}>No recorded votes{asOf ? ' before this date' : ''}.</p>}
      </section>
    </main>
  );
}
