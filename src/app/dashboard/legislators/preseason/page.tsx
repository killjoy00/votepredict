import Link from 'next/link';
import { requireOwner } from '@/lib/auth/guard';
import { readVerifiedMinnesotaReceiptBridge, summarizeUnifiedMinnesotaEvidence } from '@/evidence/minnesota-unified-evidence';
import { filterPreview, isIncoming, PREVIEW_DATE, PREVIEW_TARGET, type Params } from '@/legislators/preseason-preview';
import styles from '../legislators.module.css';
import preview from './preview.module.css';

export const dynamic='force-dynamic';
export default async function PreseasonPage({searchParams}:{searchParams:Promise<Params>}) {
  await requireOwner();
  const {filters,rows}=filterPreview(await searchParams);
  const coverageByLrl = new Map(
    rows.map((member) => {
      const summary = summarizeUnifiedMinnesotaEvidence(
        readVerifiedMinnesotaReceiptBridge(member.lrlId, { memberName: member.name }),
        0,
      );
      const activeFamilies = Object.values(summary.countsByFamily).filter((n) => n > 0).length;
      return [member.lrlId, { total: summary.total, activeFamilies }] as const;
    }),
  );
  const coveredMembers = [...coverageByLrl.values()].filter((c) => c.total > 0).length;
  return (
    <main className={styles.shell}>
      <header className={styles.topbar}>
        <Link href="/dashboard/legislators" className={styles.brandLink}>← Legislator directory</Link>

      </header>
      <section className={preview.hero}>
        <span className={styles.kicker}>2027–28 · projected roster</span>
        <h1>2027 projected legislature</h1>
        <p>All 201 projected seats as of {PREVIEW_DATE}, for the term beginning {PREVIEW_TARGET}. This is not the official seated roster.</p>
        <p><Link href="/dashboard/legislators/preseason/education-review">Review education questionnaires →</Link></p>
        <div className={preview.metrics}>
          <div><span>Projected seats</span><strong>201</strong><small>134 House · 67 Senate</small></div>
          <div><span>Not on prior 2025–26 roster</span><strong>51</strong><small>Incoming members</small></div>
          <div><span>On prior 2025–26 roster</span><strong>150</strong><small>Returning members</small></div>
          <div><span>Stage 2 receipt coverage</span><strong>{coveredMembers}/{rows.length}</strong><small>Matching seats with verified Stage 2 receipts</small></div>
        </div>
      </section>
      <form method="get" action="/dashboard/legislators/preseason" className={preview.filters}>
        <label>Find a projected member<input name="q" type="search" defaultValue={filters.q} maxLength={120} placeholder="Name, seat, party…" /></label>
        <label>Chamber<select name="chamber" defaultValue={filters.chamber}><option value="all">Both chambers</option><option value="house">House</option><option value="senate">Senate</option></select></label>
        <label>Prior roster<select name="scope" defaultValue={filters.scope}><option value="all">All projected members</option><option value="incoming">Incoming</option><option value="continuing">Returning</option></select></label>
        <button type="submit">Search</button>
      </form>
      <p className={preview.note}>{rows.length} matching projected seats. A member may have served in an older term even if absent from the prior roster.</p>
      <section className={styles.directoryGrid} aria-label="Projected members">
        {rows.map(member=>{
          const cov = coverageByLrl.get(member.lrlId);
          return (
          <Link key={member.seat} href={'/dashboard/legislators/preseason/'+member.lrlId} className={styles.memberCard}>
            <div className={styles.memberCardTopline}><span>{member.seat.replace(':',' · ')}</span><span>{member.party}</span></div>
            <strong>{member.name}</strong>
            <p>{isIncoming(member)?'Incoming member':'Returning member'} · {cov&&cov.total>0?`${cov.total} Stage 2 receipt${cov.total===1?'':'s'} (${cov.activeFamilies} ${cov.activeFamilies===1?'family':'families'})`:'No direct receipt yet'}</p>
            <span className={styles.openProfile}>View profile →</span>
          </Link>
        );})}
      </section>
      {!rows.length?<p className={preview.note}>No projected members match these filters.</p>:null}
    </main>
  );
}
