/** Read-only descriptive activity inventory. Not a forecast feature or tenure reconstruction. */
export interface ActivityTerm {
  membership_id: string;
  session_name: string;
  chamber: string;
  district: string;
  party: string;
}

export interface AuthorReceipt {
  membership_id: string;
  bill_id: string;
  identifier: string;
  title: string;
  introduced_at: string | null;
  recorded_source_passage: boolean;
  bill_source_url: string | null;
  family: string;
  role: string;
  record_type: string;
  raw_name: string;
  match_method: string | null;
  added_on: string | null;
  removed_on: string | null;
  action_on: string | null;
  source_url: string | null;
  description: string | null;
  receipt_key: string;
}

export interface RoleObservation {
  membership_id: string;
  role: string;
  committee: string | null;
  senator_name: string;
  starts_on: string | null;
  ends_on: string | null;
  source_date: string | null;
  source_url: string;
  first_fetched_on: string;
  last_fetched_on: string;
  receipt_count: number;
}

export const ACTIVITY_TERMS_SQL = `
  SELECT m.id AS membership_id, s.name AS session_name, c.slug AS chamber,
         m.district, m.party
    FROM memberships m
    JOIN legislative_sessions s ON s.id = m.session_id
    JOIN chambers c ON c.id = m.chamber_id
   WHERE m.legislator_id = $1
   ORDER BY s.starts_on DESC NULLS LAST, s.slug DESC, c.slug, m.id
`;

// Use already resolved identity links only; never join by surname or use a
// matching bill identifier across legislative sessions. Keep source families
// and author additions/strikes distinct rather than inventing continuous tenure.
export const AUTHOR_RECEIPTS_SQL = `
  WITH target AS (
    SELECT m.*, c.slug AS chamber
      FROM memberships m JOIN chambers c ON c.id = m.chamber_id
     WHERE m.legislator_id = $1
  ), revisor_bills AS (
    SELECT t.id AS membership_id, t.legislator_id, b.id AS bill_id,
           b.metadata->'revisorAuthorship' AS a
      FROM target t
      JOIN bills b ON b.session_id = t.session_id AND b.originating_chamber_id = t.chamber_id
     WHERE b.metadata #>> '{revisorAuthorship,parserVersion}' = 'revisor-authorship-v3'
       AND b.metadata #>> '{revisorAuthorship,chamber}' = t.chamber
  ), receipts AS (
    SELECT t.id AS membership_id, sa.bill_id, 'Senate authorship inventory'::text AS family,
           sa.role, 'Stored authorship receipt'::text AS record_type, sa.name_raw AS raw_name,
           sa.match_method, sa.added_on::text, sa.removed_on::text,
           NULL::text AS action_on, sa.source_url,
           sa.source AS description, 'senate:' || sa.id::text AS receipt_key
      FROM target t
      JOIN senate_bill_authors sa ON sa.membership_id = t.id
        AND sa.session_id = t.session_id AND sa.chamber = t.chamber
      JOIN bills b ON b.id = sa.bill_id AND b.session_id = t.session_id
      WHERE t.chamber = 'senate' AND b.originating_chamber_id = t.chamber_id
    UNION ALL
    SELECT rb.membership_id, rb.bill_id, 'Revisor authorship snapshot', 'Author (role unspecified)',
           'Listed at source snapshot', ar.item->>'rawName', ar.item->>'method',
           NULL, NULL, NULL, rb.a->>'sourceUrl',
           CASE WHEN rb.a->>'fetchedAt' IS NOT NULL THEN 'Retrieved ' || (rb.a->>'fetchedAt') END,
           'revisor-list:' || ar.ordinality::text
      FROM revisor_bills rb
      CROSS JOIN LATERAL jsonb_array_elements(
        CASE WHEN jsonb_typeof(rb.a->'currentAuthors') = 'array'
             THEN rb.a->'currentAuthors' ELSE '[]'::jsonb END
      ) WITH ORDINALITY AS ar(item, ordinality)
     WHERE ar.item->>'status' = 'resolved'
       AND ar.item->>'membershipId' = rb.membership_id::text
       AND ar.item->>'legislatorId' = rb.legislator_id::text
    UNION ALL
    SELECT rb.membership_id, rb.bill_id, 'Revisor authorship snapshot',
           CASE WHEN ac.item->>'chiefAuthor' = 'true' THEN 'chief' ELSE 'Author (role unspecified)' END,
           CASE WHEN ac.item->>'operation' = 'add' THEN 'Added as author' ELSE 'Struck as author' END,
           ar.item->>'rawName', ar.item->>'method', NULL, NULL,
           ac.item->>'occurredOn', rb.a->>'sourceUrl', ac.item->>'description',
           'revisor-action:' || ac.ordinality::text || ':' || ar.ordinality::text
      FROM revisor_bills rb
      CROSS JOIN LATERAL jsonb_array_elements(
        CASE WHEN jsonb_typeof(rb.a->'actions') = 'array'
             THEN rb.a->'actions' ELSE '[]'::jsonb END
      ) WITH ORDINALITY AS ac(item, ordinality)
      CROSS JOIN LATERAL jsonb_array_elements(
        CASE WHEN jsonb_typeof(ac.item->'authors') = 'array'
             THEN ac.item->'authors' ELSE '[]'::jsonb END
      ) WITH ORDINALITY AS ar(item, ordinality)
     WHERE ac.item->>'operation' IN ('add','strike')
       AND ar.item->>'status' = 'resolved'
       AND ar.item->>'membershipId' = rb.membership_id::text
       AND ar.item->>'legislatorId' = rb.legislator_id::text
  )
  SELECT r.*, b.identifier, b.title, b.introduced_at::date::text AS introduced_at,
         b.source_url AS bill_source_url,
         EXISTS (
           SELECT 1 FROM vote_events v
            WHERE v.bill_id = b.id AND v.session_id = b.session_id
              AND v.chamber_id = b.originating_chamber_id
              AND v.is_passage AND v.passed IS TRUE
         ) AS recorded_source_passage
    FROM receipts r JOIN bills b ON b.id = r.bill_id
   ORDER BY b.introduced_at DESC NULLS LAST, b.identifier, r.membership_id, r.family, r.receipt_key
`;

// The underlying role table is explicitly raw/unverified. Exact duplicate
// observations are compressed, retaining their observed dates and receipt count.
// Never infer that a role lasted the whole term or that it is still current.
export const ROLE_OBSERVATIONS_SQL = `
  SELECT m.id AS membership_id, r.role, r.committee, r.senator_name,
         r.starts_on::text, r.ends_on::text, r.source_date, r.source_url,
         min(r.fetched_at AT TIME ZONE 'UTC')::date::text AS first_fetched_on,
         max(r.fetched_at AT TIME ZONE 'UTC')::date::text AS last_fetched_on,
         count(*)::int AS receipt_count
    FROM memberships m
    JOIN chambers c ON c.id = m.chamber_id AND c.slug = 'senate'
    JOIN senate_role_observations r ON r.membership_id = m.id AND r.session_id = m.session_id
    JOIN senate_role_source_snapshots ss ON ss.id = r.source_snapshot_id AND ss.session_id = m.session_id
   WHERE m.legislator_id = $1
   GROUP BY m.id, r.role, r.committee, r.senator_name, r.starts_on, r.ends_on, r.source_date, r.source_url
   ORDER BY r.source_date DESC NULLS LAST, r.committee NULLS LAST, r.role, m.id, r.source_url
`;

export interface AuthorshipBill {
  key: string;
  membershipId: string;
  billId: string;
  identifier: string;
  title: string;
  introducedAt: string | null;
  recordedSourcePassage: boolean;
  sourceUrl: string | null;
  receipts: AuthorReceipt[];
}

export function groupAuthorship(rows: AuthorReceipt[]): AuthorshipBill[] {
  const grouped = new Map<string, AuthorshipBill>();
  for (const row of rows) {
    const key = row.membership_id + ':' + row.bill_id;
    const bill = grouped.get(key) ?? {
      key, membershipId: row.membership_id, billId: row.bill_id, identifier: row.identifier,
      title: row.title, introducedAt: row.introduced_at, recordedSourcePassage: row.recorded_source_passage,
      sourceUrl: row.bill_source_url, receipts: [],
    };
    bill.receipts.push(row);
    grouped.set(key, bill);
  }
  return [...grouped.values()];
}

export function summarizeActivity(terms: ActivityTerm[], bills: AuthorshipBill[], roles: RoleObservation[]) {
  return terms.map((term) => {
    const termBills = bills.filter((bill) => bill.membershipId === term.membership_id);
    const termRoles = roles.filter((role) => role.membership_id === term.membership_id);
    return {
      term, bills: termBills.length,
      recordedPassage: termBills.filter((bill) => bill.recordedSourcePassage).length,
      chiefLabels: termBills.filter((bill) => bill.receipts.some((r) => r.role === 'chief')).length,
      committees: new Set(termRoles.flatMap((role) => role.committee?.trim() ? [role.committee.trim().toLowerCase()] : [])).size,
      roleObservations: termRoles.length,
    };
  });
}

export type ActivityParams = Record<string, string | string[] | undefined>;
function single(value: string | string[] | undefined): string {
  return typeof value === 'string' ? value : '';
}
export function activityFilters(input: ActivityParams, terms: ActivityTerm[]) {
  const term = single(input.term), q = single(input.q).trim().slice(0,160), type = single(input.type);
  const page = single(input.page);
  return {
    term: terms.some((row) => row.membership_id === term) ? term : 'all',
    q,
    type: ['chief','coauthor','passage','change'].includes(type) ? type : 'all',
    page: /^\d{1,6}$/.test(page) ? Math.max(1, Number(page)) : 1,
  };
}
export type ActivityFilters = ReturnType<typeof activityFilters>;
export function filterAuthorship(bills: AuthorshipBill[], filters: ActivityFilters) {
  const needle = filters.q.toLowerCase().replace(/\s+/g, ' ');
  return bills.filter((bill) => {
    if (filters.term !== 'all' && bill.membershipId !== filters.term) return false;
    if (filters.type === 'passage' && !bill.recordedSourcePassage) return false;
    if (['chief','coauthor'].includes(filters.type) && !bill.receipts.some((r) => r.role === filters.type)) return false;
    if (filters.type === 'change' && !bill.receipts.some((r) => r.action_on || r.added_on || r.removed_on)) return false;
    return !needle || (bill.identifier + ' ' + bill.title).toLowerCase().replace(/\s+/g,' ').includes(needle)
      || bill.identifier.toLowerCase().replace(/\s+/g,'') === needle.replace(/\s+/g,'');
  });
}
export const ACTIVITY_PAGE_SIZE = 30;
export function activityPage<T>(rows: T[], requestedPage: number) {
  const pages = Math.max(1,Math.ceil(rows.length / ACTIVITY_PAGE_SIZE));
  const page = Math.min(pages,Math.max(1,requestedPage));
  return { page, pages, total: rows.length, offset: (page - 1) * ACTIVITY_PAGE_SIZE,
    rows: rows.slice((page - 1) * ACTIVITY_PAGE_SIZE, page * ACTIVITY_PAGE_SIZE) };
}
export function activityQuery(filters: ActivityFilters, page: number) {
  const params = new URLSearchParams();
  for (const k of ['term','type','q'] as const) {
    if (filters[k] && filters[k] !== 'all') params.set(k,filters[k]);
  }
  if (page > 1) params.set('page',String(page));
  return params.toString() ? '?' + params.toString() : '';
}
