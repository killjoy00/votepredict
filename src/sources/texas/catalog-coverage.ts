import { pool } from '@/lib/db';
import type { Pool } from 'pg';
import { FILED_PLAN_SHA } from './catalog-admission';

const expected = [
  {session:'87r',year:2021,chamber:'house',filed:4671},
  {session:'87r',year:2021,chamber:'senate',filed:2256},
  {session:'88r',year:2023,chamber:'house',filed:5413},
  {session:'88r',year:2023,chamber:'senate',filed:2633},
  {session:'89r',year:2025,chamber:'house',filed:5644},
  {session:'89r',year:2025,chamber:'senate',filed:3075},
] as const;

export const TEXAS_CATALOG_COVERAGE_SQL = `
SELECT s.slug AS session,c.slug AS chamber,count(*)::int AS admitted
FROM bills b
JOIN legislative_sessions s ON s.id=b.session_id
JOIN jurisdictions j ON j.id=s.jurisdiction_id AND j.slug='us-tx'
JOIN chambers c ON c.id=b.originating_chamber_id AND c.jurisdiction_id=j.id
WHERE s.slug IN('87r','88r','89r') AND c.slug IN('house','senate')
AND b.metadata#>>'{texasFiledCatalog,scope}'='filed_report_metadata_only'
AND b.metadata#>>'{texasFiledCatalog,planSha256}'=$1
GROUP BY s.slug,c.slug`;

export async function loadTexasCatalogCoverage(database:Pick<Pool,'query'>=pool) {
  const result=await database.query<{session:string;chamber:string;admitted:number}>(TEXAS_CATALOG_COVERAGE_SQL,[FILED_PLAN_SHA]);
  const rows=expected.map(x=>({...x,admitted:result.rows.find(r=>r.session===x.session&&r.chamber===x.chamber)?.admitted??0}));
  return {rows,admitted:rows.reduce((n,r)=>n+r.admitted,0),filed:rows.reduce((n,r)=>n+r.filed,0)};
}
