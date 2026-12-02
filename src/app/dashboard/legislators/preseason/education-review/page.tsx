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
      <span className={styles.kicker}>Questionnaire source review</span>
      <h1>Education questionnaire review</h1>
      <p>Open the original PDFs and verify which answers correspond to each question. Some of the 32 documents may be unavailable.</p>
      <p>Only verified originals can be downloaded. Do not distribute files or record personal contact details.</p>
    </section>
    {(['education-1','education-2'] as const).map(batch=><section key={batch} className={preview.panel}>
      <h2>{batch==='education-1'?'First group':'Second group'}</h2>
      <div className={preview.records}>
        {targets.filter(t=>t.batch===batch).map(t=><article className={preview.record} key={t.lrlId}>
          <h3>{t.name} · {t.seat}</h3>
          <p><Link href={'/dashboard/legislators/preseason/'+t.lrlId}>View reviewed responses</Link></p>
          <a href={'/api/legislators/preseason/'+t.lrlId+'/education-original'}>Open original PDF</a>
        </article>)}
      </div>
    </section>)}
  </main>;
}
