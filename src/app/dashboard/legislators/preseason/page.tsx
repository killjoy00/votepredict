import Link from 'next/link';
import { requireOwner } from '@/lib/auth/guard';
import { filterPreview, isIncoming, PREVIEW_DATE, PREVIEW_TARGET, type Params } from '@/legislators/preseason-preview';
import styles from '../legislators.module.css';
import preview from './preview.module.css';

export const dynamic='force-dynamic';
export default async function PreseasonPage({searchParams}:{searchParams:Promise<Params>}) {
  await requireOwner();
  const {filters,rows}=filterPreview(await searchParams);
  return (
    <main className={styles.shell}>
      <header className={styles.topbar}>
        <Link href="/dashboard/legislators" className={styles.brandLink}>← Legislator directory</Link>
        <Link href="/dashboard" className={styles.backLink}>Forecast desk</Link>
      </header>
      <section className={preview.hero}>
        <span className={styles.kicker}>2027–28 planning preview · not active roster</span>
        <h1>Meet the projected legislature.</h1>
        <p>All 201 seats in the pinned preseason roster, observed {PREVIEW_DATE} for the {PREVIEW_TARGET} term checkpoint. This is an election/LRL planning projection, not proof of certification, oath or eligibility to serve.</p>
        <p><Link href="/dashboard/legislators/preseason/education-review">Review exact retained education questionnaires →</Link></p>
        <div className={preview.metrics}>
          <div><span>Projected seats</span><strong>201</strong><small>134 House · 67 Senate</small></div>
          <div><span>Not on prior 2025–26 roster</span><strong>51</strong><small>Incoming research cohort</small></div>
          <div><span>On prior 2025–26 roster</span><strong>150</strong><small>Continuing research cohort</small></div>
        </div>
      </section>
      <form method="get" action="/dashboard/legislators/preseason" className={preview.filters}>
        <label>Find a projected member<input name="q" type="search" defaultValue={filters.q} maxLength={120} placeholder="Name, seat, party…" /></label>
        <label>Chamber<select name="chamber" defaultValue={filters.chamber}><option value="all">Both chambers</option><option value="house">House</option><option value="senate">Senate</option></select></label>
        <label>Prior roster<select name="scope" defaultValue={filters.scope}><option value="all">All projected members</option><option value="incoming">Incoming cohort</option><option value="continuing">Continuing cohort</option></select></label>
        <button type="submit">Search</button>
      </form>
      <p className={preview.note}>{rows.length} matching projected seats. A member may have served in an older term even if absent from the prior roster.</p>
      <section className={styles.directoryGrid} aria-label="Projected members">
        {rows.map(member=>(
          <Link key={member.seat} href={'/dashboard/legislators/preseason/'+member.lrlId} className={styles.memberCard}>
            <div className={styles.memberCardTopline}><span>{member.seat.replace(':',' · ')}</span><span>{member.party}</span></div>
            <strong>{member.name}</strong>
            <p>{isIncoming(member)?'Incoming research cohort':'Continuing research cohort'}</p>
            <span className={styles.openProfile}>Open preseason dossier →</span>
          </Link>
        ))}
      </section>
      {!rows.length?<p className={preview.note}>No projected members match these filters.</p>:null}
    </main>
  );
}
