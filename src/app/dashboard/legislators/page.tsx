import Link from 'next/link';
import { requireOwner } from '@/lib/auth/guard';
import { pool } from '@/lib/db';
import { DIRECTORY_SQL, type DirectoryMembership, type DirectoryParams } from '@/legislators/directory';
import { LegislatorDirectory } from './legislator-directory';
import styles from './legislators.module.css';

export const dynamic = 'force-dynamic';

export default async function LegislatorsPage({searchParams}:{searchParams:Promise<DirectoryParams>}) {
  await requireOwner();
  const {rows:members}=await pool.query<DirectoryMembership>(DIRECTORY_SQL);
  return (
    <main className={styles.shell}>
      <header className={styles.topbar}>
        <Link href="/dashboard" className={styles.brandLink}>
          <span className={styles.brandMark}>VP</span>
          <span>VotePredict</span>
        </Link>
        <nav className={styles.topLinks} aria-label="Workspace navigation">
          <Link href="/dashboard" className={styles.backLink}>Forecast desk</Link>
          <Link href="/dashboard/forecasts" className={styles.backLink}>Forecast history</Link>
          <Link href="/dashboard/legislators/preseason" className={styles.backLink}>2027 preseason preview</Link>
          <Link href="/dashboard/legislators/compare" className={styles.backLink}>Compare legislators</Link>
        </nav>
      </header>
      <section className={styles.directoryHeading}>
        <span className={styles.kicker}>Legislator intelligence</span>
        <h1>Know the chamber.</h1>
        <p>Browse current and historical Minnesota legislative memberships, then open each person’s source-backed profile. Future-dated membership records, when present, are shown separately from the current roster.</p>
      </section>
      <section className={styles.directoryWorkspaces} aria-label="Research workspaces">
        <Link href="/dashboard/legislators/preseason" className={styles.exploreCard}>
          <div><span className={styles.kicker}>2027–28 · projected roster</span><strong>Preseason dossiers</strong><p>District context, reviewed candidate positions and verified finance reports. Separate from the sworn-in roster.</p></div><span aria-hidden="true">→</span>
        </Link>
        <Link href="/dashboard/legislators/compare" className={styles.exploreCard}>
          <div><span className={styles.kicker}>Matched voting history</span><strong>Compare two legislators</strong><p>See agreement and differences on the same recorded events, with the underlying sources.</p></div><span aria-hidden="true">→</span>
        </Link>
      </section>
      <LegislatorDirectory members={members} input={await searchParams} />
    </main>
  );
}
