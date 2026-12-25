import Link from 'next/link';
import { requireOwner } from '@/lib/auth/guard';
import { pool } from '@/lib/db';
import { DIRECTORY_SQL, type DirectoryMembership, type DirectoryParams } from '@/legislators/directory';
import { readMinnesotaStage2ReadinessSummary } from '@/evidence/minnesota-unified-evidence';
import { LegislatorDirectory } from './legislator-directory';
import styles from './legislators.module.css';

export const dynamic = 'force-dynamic';

export default async function LegislatorsPage({searchParams}:{searchParams:Promise<DirectoryParams>}) {
  await requireOwner();
  const {rows:members}=await pool.query<DirectoryMembership>(DIRECTORY_SQL);
  const stage2 = readMinnesotaStage2ReadinessSummary();
  return (
    <main className={styles.shell}>
      
      <section className={styles.directoryHeading}>
        <span className={styles.kicker}>Legislators</span>
        <h1>Minnesota legislators</h1>
        <p>Browse current and former legislators, voting records, public statements and campaign finance.</p>
      </section>
      <section className={styles.directoryWorkspaces} aria-label="Research tools">
        <Link href="/dashboard/legislators/preseason" className={styles.exploreCard}>
          <div>
            <span className={styles.kicker}>2027–28 · {stage2.projectedSeatsWithBridgedEvidence}/{stage2.projectedSeatsTotal} seats bridged</span>
            <strong>2027 legislator profiles</strong>
            <p>{stage2.totalBridgedRecordsAcross201.toLocaleString('en-US')} verified receipts · {stage2.cfb20252026Committees} live 2025–26 CFB committees · {stage2.incomingMembersCovered}/51 incoming covered · {stage2.corpusJournalProofsCount} journal proofs.</p>
          </div>
          <span aria-hidden="true">→</span>
        </Link>
        <Link href="/dashboard/legislators/compare" className={styles.exploreCard}>
          <div><span className={styles.kicker}>Voting history</span><strong>Compare two legislators</strong><p>Compare votes on the same roll calls.</p></div><span aria-hidden="true">→</span>
        </Link>
      </section>
      <LegislatorDirectory members={members} input={await searchParams} />
    </main>
  );
}
