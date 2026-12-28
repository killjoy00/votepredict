/** Read-only descriptive library for already stored member-linked evidence. */
export interface EvidenceFacet {
  membership_id: string;
  session_name: string;
  chamber_name: string;
  district: string;
  source_kind: string;
  superseded: boolean;
  item_count: number;
}

export interface LibraryEvidence {
  id: string;
  membership_id: string;
  session_name: string;
  chamber_name: string;
  district: string;
  party: string;
  source_kind: string;
  source_url: string;
  source_quality: string;
  evidence_kind: string;
  stance: string | null;
  claim: string;
  excerpt: string | null;
  published_utc: string | null;
  fetched_utc: string;
  added_utc: string;
  bill_identifier: string | null;
  bill_session: string | null;
  superseded: boolean;
}

// No staged research, raw archive documents or unlinked people enter this
// view. Stored dates and source-quality labels are NOT independent proof.
const MEMBER_ITEMS = `
  SELECT ei.id, m.id AS membership_id, s.name AS session_name,
         c.name AS chamber_name, m.district, m.party,
         sd.source_kind, sd.source_url, ei.source_quality, ei.evidence_kind,
         ei.stance, ei.claim, ei.excerpt,
         to_char(ei.published_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS') AS published_utc,
         to_char(sd.fetched_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS') AS fetched_utc,
         to_char(ei.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS') AS added_utc,
         b.identifier AS bill_identifier, bs.name AS bill_session,
         COALESCE(ei.published_at, ei.created_at) AS sort_at,
         EXISTS (
           SELECT 1 FROM evidence_relationships er
             JOIN evidence_items newer ON newer.id=er.from_evidence_id AND newer.membership_id=m.id
             JOIN source_documents ns ON ns.id=newer.source_document_id AND ns.jurisdiction_id=s.jurisdiction_id
               AND (ns.session_id IS NULL OR ns.session_id=s.id)
               AND (ns.chamber_id IS NULL OR ns.chamber_id=c.id)
            WHERE er.to_evidence_id = ei.id AND er.relation_kind = 'supersedes'
         ) AS superseded
    FROM evidence_items ei
    JOIN memberships m ON m.id = ei.membership_id
    JOIN legislative_sessions s ON s.id = m.session_id
    JOIN legislators actor ON actor.id = m.legislator_id AND actor.jurisdiction_id = s.jurisdiction_id
    JOIN chambers c ON c.id = m.chamber_id AND c.jurisdiction_id = s.jurisdiction_id
    JOIN source_documents sd ON sd.id = ei.source_document_id AND sd.jurisdiction_id = s.jurisdiction_id
      AND (sd.session_id IS NULL OR sd.session_id = s.id)
      AND (sd.chamber_id IS NULL OR sd.chamber_id = c.id)
    LEFT JOIN bills b ON b.id = ei.bill_id
    LEFT JOIN legislative_sessions bs ON bs.id = b.session_id
   WHERE m.legislator_id = $1
     AND (b.id IS NULL OR (b.session_id = s.id AND EXISTS (
       SELECT 1 FROM chambers origin
        WHERE origin.id = b.originating_chamber_id AND origin.jurisdiction_id = s.jurisdiction_id
     )))
`;

export const EVIDENCE_FACETS_SQL = `
  WITH items AS (${MEMBER_ITEMS})
  SELECT membership_id, session_name, chamber_name, district, source_kind, superseded,
         count(*)::int AS item_count
    FROM items
   GROUP BY membership_id, session_name, chamber_name, district, source_kind, superseded
   ORDER BY session_name DESC, chamber_name, district, source_kind, superseded
`;

const FILTERED = `
  WITH items AS (${MEMBER_ITEMS})
  SELECT * FROM items
   WHERE ($2::uuid IS NULL OR membership_id = $2::uuid)
     AND ($3::text IS NULL OR source_kind = $3)
     AND ($4::text = 'all' OR ($4 = 'current' AND NOT superseded) OR ($4 = 'superseded' AND superseded))
     AND ($5::text IS NULL OR evidence_kind = $5)
     AND ($6::text = '' OR strpos(lower(concat_ws(' ', claim, excerpt, bill_identifier, bill_session)), lower($6)) > 0)
`;
export const EVIDENCE_COUNT_SQL = 'SELECT count(*)::int AS total FROM (' + FILTERED + ') matching';
export const EVIDENCE_PAGE_SQL = FILTERED + ' ORDER BY sort_at DESC, id DESC LIMIT $7 OFFSET $8';

export const EVIDENCE_PAGE_SIZE = 24;
export const EVIDENCE_KINDS = ['direct_statement', 'related_statement', 'fact', 'context', 'inference'] as const;
export type LibraryParams = Record<string, string | string[] | undefined>;
export type LibraryFilters = {
  term: string;
  family: string;
  status: 'current' | 'superseded' | 'all';
  kind: string;
  q: string;
  page: number;
};

function single(value: string | string[] | undefined): string {
  return typeof value === 'string' ? value : '';
}
export function libraryFilters(input: LibraryParams, facets: EvidenceFacet[]): LibraryFilters {
  const term = single(input.term);
  const family = single(input.family);
  const status = single(input.status);
  const kind = single(input.kind);
  const p = single(input.page);
  return {
    term: facets.some((row) => row.membership_id === term) ? term : 'all',
    family: facets.some((row) => row.source_kind === family) ? family : 'all',
    status: status === 'all' || status === 'superseded' ? status : 'current',
    kind: (EVIDENCE_KINDS as readonly string[]).includes(kind) ? kind : 'all',
    q: single(input.q).trim().slice(0, 160),
    page: /^\d{1,6}$/.test(p) ? Math.max(1, Number(p)) : 1,
  };
}

export function evidenceSqlParams(legislatorId: string, filters: LibraryFilters) {
  return [legislatorId, filters.term === 'all' ? null : filters.term,
    filters.family === 'all' ? null : filters.family, filters.status,
    filters.kind === 'all' ? null : filters.kind, filters.q];
}

export function evidencePage(total: number, requestedPage: number) {
  const pageCount = Math.max(1, Math.ceil(total / EVIDENCE_PAGE_SIZE));
  const page = Math.min(pageCount, Math.max(1, requestedPage));
  return { page, pageCount, offset: (page - 1) * EVIDENCE_PAGE_SIZE };
}

export function libraryQuery(filters: LibraryFilters, page: number): string {
  const params = new URLSearchParams();
  for (const key of ['term', 'family', 'kind', 'q'] as const) {
    if (filters[key] && filters[key] !== 'all') params.set(key, filters[key]);
  }
  if (filters.status !== 'current') params.set('status', filters.status);
  if (page > 1) params.set('page', String(page));
  return params.toString() ? '?' + params.toString() : '';
}

export function summarizeEvidenceFacets(facets: EvidenceFacet[]) {
  const families = new Map<string, { family: string; current: number; superseded: number }>();
  const terms = new Map<string, { id: string; label: string }>();
  let current = 0, superseded = 0;
  for (const row of facets) {
    const family = families.get(row.source_kind) ?? { family: row.source_kind, current: 0, superseded: 0 };
    if (row.superseded) { family.superseded += row.item_count; superseded += row.item_count; }
    else { family.current += row.item_count; current += row.item_count; }
    families.set(row.source_kind, family);
    terms.set(row.membership_id, { id: row.membership_id, label: row.session_name + ' · ' + row.chamber_name + ' · District ' + row.district });
  }
  return {
    current, superseded,
    families: [...families.values()].sort((a, b) => (b.current + b.superseded) - (a.current + a.superseded) || a.family.localeCompare(b.family)),
    terms: [...terms.values()],
  };
}

export function evidenceSourceLink(source: string): string | undefined {
  try {
    const url = new URL(source);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return undefined;
    return url.href;
  } catch { return undefined; }
}
