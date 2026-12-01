import Link from 'next/link';
import {requireOwner} from '@/lib/auth/guard';
import {educationReviewTargets} from '@/legislators/preseason-education-original';
import styles from '../../legislators.module.css';
import preview from '../preview.module.css';

export const dynamic='force-dynamic';
export default async function EducationOriginalReview(){
  await requireOwner();
  const targets=educationReviewTargets();
  return <main className={styles.shell}>
    <nav className={preview.nav}><Link href="/dashboard/legislators/preseason">← 2027 preview</Link></nav>
    <section className={preview.hero}>
      <span className={styles.kicker}>Owner-only · exact originals · review required</span>
      <h1>Education questionnaire review</h1>
      <p>Open retained originals in your device's PDF viewer. Verify question and answer placement visually; the source receipt alone is not a reviewed policy observation. These are 32 frozen document targets, not a claim that all have been collected.</p>
      <p>The download endpoint checks identity, receipt and collection ledger, file type, size and SHA-256. An unavailable original remains on hold. Do not distribute original files or record personal contact information.</p>
    </section>
    {(['education-1','education-2'] as const).map(batch=><section key={batch} className={preview.panel}>
      <h2>{batch==='education-1'?'First acquisition tranche':'Second acquisition tranche'}</h2>
      <div className={preview.records}>
        {targets.filter(t=>t.batch===batch).map(t=><article className={preview.record} key={t.lrlId}>
          <h3>{t.name} · {t.seat}</h3>
          <p><Link href={'/dashboard/legislators/preseason/'+t.lrlId}>Compare reviewed prior observations</Link></p>
          <a href={'/api/legislators/preseason/'+t.lrlId+'/education-original'}>Open verified original PDF (if retained)</a>
        </article>)}
      </div>
    </section>)}
  </main>;
}
