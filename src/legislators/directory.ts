/** Read-only navigation through the stored roster corpus, not roster activation. */
export type DirectoryStatus = 'current' | 'historical' | 'future' | 'non-current';
export interface DirectoryMembership {
  legislator_id: string;
  membership_id: string;
  name: string;
  party: string;
  district: string;
  title: string;
  chamber_slug: string;
  chamber_name: string;
  session_slug: string;
  session_name: string;
  starts_on: string | null;
  ends_on: string | null;
  status: DirectoryStatus;
}

export const DIRECTORY_SQL = `
  SELECT l.id AS legislator_id, m.id AS membership_id, l.name, m.party, m.district,
         m.title, c.slug AS chamber_slug, c.name AS chamber_name,
         s.slug AS session_slug, s.name AS session_name,
         m.starts_on::text, m.ends_on::text,
         CASE WHEN (m.starts_on > current_date OR s.starts_on > current_date) THEN 'future'
              WHEN (m.ends_on < current_date OR s.ends_on < current_date) THEN 'historical'
              WHEN s.is_current
                AND (m.starts_on IS NULL OR m.starts_on <= current_date)
                AND (m.ends_on IS NULL OR m.ends_on >= current_date) THEN 'current'
              ELSE 'non-current' END AS status
    FROM memberships m
    JOIN legislators l ON l.id = m.legislator_id
    JOIN legislative_sessions s ON s.id = m.session_id
    JOIN chambers c ON c.id = m.chamber_id
    JOIN jurisdictions j ON j.id = s.jurisdiction_id AND j.id = l.jurisdiction_id AND j.id = c.jurisdiction_id
   WHERE j.slug = 'us-mn'
   ORDER BY s.starts_on DESC NULLS LAST, s.slug DESC, c.slug, l.name, m.id
`;

export type DirectoryParams = Record<string, string | string[] | undefined>;
export const STATUS_LABELS: Record<DirectoryStatus,string> = {
  current: 'Current roster',
  historical: 'Past membership',
  future: 'Future-dated membership',
  'non-current': 'Non-current / dates uncertain',
};

export function parseDirectoryFilters(input: DirectoryParams, rows: DirectoryMembership[]) {
  function single(key: string) { return typeof input[key] === 'string' ? input[key] : ''; }
  const scope=single('scope'), term=single('term'), chamber=single('chamber'), party=single('party'), page=single('page');
  return {
    scope: ['current','historical','future','non-current','all'].includes(scope) ? scope : 'current',
    term: rows.some(r=>r.session_slug===term) ? term : 'all',
    chamber: rows.some(r=>r.chamber_slug===chamber) ? chamber : 'all',
    party: rows.some(r=>r.party===party) ? party : 'all',
    q: single('q').trim().slice(0,120),
    page: /^\d{1,6}$/.test(page) ? Math.max(1,Number(page)) : 1,
  };
}
export type DirectoryFilters = ReturnType<typeof parseDirectoryFilters>;

export function filterDirectory(rows: DirectoryMembership[], filters: DirectoryFilters) {
  const needle=filters.q.toLowerCase().replace(/\s+/g,' ');
  return rows.filter(r=>{
    if(filters.scope!=='all'&&r.status!==filters.scope)return false;
    if(filters.term!=='all'&&r.session_slug!==filters.term)return false;
    if(filters.chamber!=='all'&&r.chamber_slug!==filters.chamber)return false;
    if(filters.party!=='all'&&r.party!==filters.party)return false;
    return !needle || [r.name,r.district,r.party,r.chamber_name,r.session_name,r.session_slug].join(' ').toLowerCase().replace(/\s+/g,' ').includes(needle);
  });
}
export const DIRECTORY_PAGE_SIZE=48;
export function directoryPage(rows: DirectoryMembership[], requested: number) {
  const pages=Math.max(1,Math.ceil(rows.length/DIRECTORY_PAGE_SIZE)),page=Math.min(pages,Math.max(1,requested));
  const offset=(page-1)*DIRECTORY_PAGE_SIZE;
  return {page,pages,offset,total:rows.length,people:new Set(rows.map(r=>r.legislator_id)).size,rows:rows.slice(offset,offset+DIRECTORY_PAGE_SIZE)};
}
export function directoryQuery(filters: DirectoryFilters, page: number) {
  const params=new URLSearchParams();
  if(filters.scope!=='current')params.set('scope',filters.scope);
  for(const key of ['term','chamber','party','q'] as const) if(filters[key]&&filters[key]!=='all')params.set(key,filters[key]);
  if(page>1)params.set('page',String(page));
  return params.toString()?'?'+params.toString():'';
}
export function countDirectoryScopes(rows: DirectoryMembership[]) {
  const counts:Record<DirectoryStatus,number>={current:0,historical:0,future:0,'non-current':0};
  for(const row of rows) counts[row.status]++;
  return counts;
}
