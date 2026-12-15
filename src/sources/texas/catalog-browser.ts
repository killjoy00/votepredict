import { pool } from '@/lib/db';
import type { Pool } from 'pg';
import { FILED_PLAN_SHA } from './catalog-admission';

export const TEXAS_CATALOG_PAGE_SIZE=30;
export type TexasCatalogParams=Record<string,string|string[]|undefined>;
type CatalogFilters={q:string;session:string;chamber:string;page:number};
type CatalogBill={id:string;session:string;chamber:string;identifier:string;title:string;source_url:string;
  displayed_authors:string|null;displayed_sponsors:string|null;reported_last_action:string|null;report_date:string;version_count:number;text_count:number};
export type TexasCatalogResult={filters:CatalogFilters;rows:CatalogBill[];total:number;pages:number;error?:string};

const one=(v:string|string[]|undefined)=>typeof v==='string'?v.trim():'';
export function texasCatalogFilters(params:TexasCatalogParams):CatalogFilters {
  const session=one(params.session).toLowerCase(),chamber=one(params.chamber).toLowerCase(),rawPage=one(params.page);
  const page=/^[1-9][0-9]{0,3}$/.test(rawPage)?Math.min(790,Number(rawPage)):1;
  return {q:one(params.q).slice(0,160),session:['87r','88r','89r'].includes(session)?session:'',
    chamber:['house','senate'].includes(chamber)?chamber:'',page};
}

export function texasCatalogHref(filters:CatalogFilters,page=filters.page):string{
  const p=new URLSearchParams();
  if(filters.q)p.set('q',filters.q);
  if(filters.session)p.set('session',filters.session);
  if(filters.chamber)p.set('chamber',filters.chamber);
  if(page>1)p.set('page',String(page));
  return '/dashboard/texas/bills/compare'+(p.size?'?'+p.toString():'');
}

// Bind jurisdiction and originating chamber, and restrict to verified tranche.
const FILTER_SQL=[
 "FROM bills b",
 "JOIN legislative_sessions s ON s.id=b.session_id",
 "JOIN jurisdictions j ON j.id=s.jurisdiction_id AND j.slug='us-tx'",
 "JOIN chambers c ON c.id=b.originating_chamber_id AND c.jurisdiction_id=j.id",
 "WHERE s.slug IN('87r','88r','89r') AND c.slug IN('house','senate')",
 "AND b.metadata#>>'{texasFiledCatalog,planSha256}'=$1",
 "AND b.metadata#>>'{texasFiledCatalog,scope}'='filed_report_metadata_only'",
 "AND ($2='' OR s.slug=$2)",
 "AND ($3='' OR c.slug=$3)",
 "AND ($4='' OR b.identifier ILIKE $5 OR b.title ILIKE $5 OR replace(b.identifier,' ','') ILIKE $6)"
].join('\n');

export async function loadTexasBillCatalog(params:TexasCatalogParams,database:Pick<Pool,'connect'>=pool):Promise<TexasCatalogResult>{
  const filters=texasCatalogFilters(params);
  const escaped=filters.q.replace(/[\\%_]/g,m=>'\\'+m);
  const args=[FILED_PLAN_SHA,filters.session,filters.chamber,filters.q,'%'+escaped+'%','%'+escaped.replace(/\s/g,'')+'%'];
  const client=await database.connect();
  try{
    await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await client.query("SET LOCAL statement_timeout='8s'");
    const total=(await client.query<{n:number}>('SELECT count(*)::int AS n '+FILTER_SQL,args)).rows[0].n;
    const pages=Math.max(1,Math.ceil(total/TEXAS_CATALOG_PAGE_SIZE));
    filters.page=Math.min(filters.page,pages);
    const rows=(await client.query<CatalogBill>([
        "WITH matched AS (",
        "SELECT b.id,s.slug AS session,c.slug AS chamber,b.identifier,b.title,b.source_url,s.starts_on,b.metadata->'texasFiledCatalog' AS catalog",
        FILTER_SQL,
        "ORDER BY (lower(replace(b.identifier,' ',''))=lower(replace($4,' ',''))) DESC,s.starts_on DESC,c.slug,length(b.identifier),b.identifier,b.id LIMIT $7 OFFSET $8)",
        "SELECT m.id,m.session,m.chamber,m.identifier,m.title,m.source_url,m.catalog->>'displayedAuthors' AS displayed_authors,m.catalog->>'displayedSponsors' AS displayed_sponsors,m.catalog->>'reportedLastAction' AS reported_last_action,m.catalog->>'reportDate' AS report_date,v.version_count,v.text_count",
        "FROM matched m CROSS JOIN LATERAL(SELECT count(*)::int AS version_count,count(*) FILTER(WHERE raw_text ~ '[^[:space:]]')::int AS text_count FROM bill_versions WHERE bill_id=m.id) v",
        "ORDER BY (lower(replace(m.identifier,' ',''))=lower(replace($4,' ',''))) DESC,m.starts_on DESC,m.chamber,length(m.identifier),m.identifier,m.id"
      ].join('\n'),[...args,TEXAS_CATALOG_PAGE_SIZE,(filters.page-1)*TEXAS_CATALOG_PAGE_SIZE])).rows;
    return {filters,rows,total,pages};
  }finally{
    try{await client.query('ROLLBACK');}finally{client.release();}
  }
}
