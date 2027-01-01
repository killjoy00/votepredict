import type { PoolClient } from 'pg';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import members from '../../data/evidence/closeout/members.json';
import pack from '../../data/evidence/closeout/bills.json';

type Reader = Pick<PoolClient, 'query'>;
type State = 'us-mn' | 'us-tx';
type Proof = { sourceUrl: string; sourceSha256: string; fetchedAtUtc: string };
export type Followup = Proof & {
  subject: string;
  key: string;
  label: string;
  excerpt: string;
  locator: string;
  sessionSlug: string | null;
  family:
    | 'house_summary'
    | 'house_testimony'
    | 'fiscal_note'
    | 'questionnaire_scorecard'
    | 'statement'
    | 'scorecard_questionnaire';
  billIdentifier?: string;
  owner?: string;
  rosterSeat?: string;
  identity?: Proof[];
  index?: Proof;
};
export type ContextRow = Followup & {
  publishedOn: null;
  usableAfter: string;
  stance: null;
  choice: null;
  modelWeight: 0;
  contextSource: 'db' | 'bundle';
};

export const FOLLOWUP_VINTAGE = '20270101';
export const series = (state: State) => 'followup:' + FOLLOWUP_VINTAGE + ':' + state;
export function isFollowup(key: string) {
  return key.startsWith('receipt:mn-followup:') || key.startsWith('tx:followup:');
}

function subjectMatches(state: State, r: Followup) {
  if (state === 'us-mn') {
    if (r.family === 'questionnaire_scorecard') {
      return (
        /^lrl:[1-9]\d*$/.test(r.subject) &&
        r.key.startsWith('receipt:mn-followup:') &&
        r.identity?.length === 2 &&
        !r.billIdentifier &&
        !r.sessionSlug &&
        r.identity[0].sourceUrl === 'https://www.lrl.mn.gov/legdb/fulldetail?ID=' + r.subject.slice(4)
      );
    }
    return (
      ['house_summary', 'house_testimony', 'fiscal_note'].includes(r.family) &&
      /^mn-bill:(2021-2022|2023-2024|2025-2026):[HS]F[1-9]\d*$/.test(r.subject) &&
      r.subject === 'mn-bill:' + r.sessionSlug + ':' + r.billIdentifier &&
      r.key.startsWith('mn-context:' + r.family + ':' + r.subject + ':') &&
      (r.sourceUrl.startsWith('https://www.house.mn.gov/') ||
        (r.family === 'fiscal_note' &&
          ['www.mnsenate.gov', 'assets.mnsenate.gov', 'mnsenate.gov'].some((host) =>
            r.sourceUrl.startsWith('https://' + host + '/committees/' + r.sessionSlug + '/'),
          )))
    );
  }
  return (
    /^(tx-lrl:[1-9]\d*|tx-90r:TX-(H-\d{3}|S-\d{2}))$/.test(r.subject) &&
    (!r.subject.startsWith('tx-90r:') || r.subject === 'tx-90r:' + r.rosterSeat) &&
    r.key.startsWith('tx:followup:' + r.rosterSeat + ':') &&
    !!r.owner &&
    !r.billIdentifier &&
    (r.family === 'statement' || r.family === 'scorecard_questionnaire')
  );
}

function normalize(state: State, r: Followup, contextSource: ContextRow['contextSource']): ContextRow {
  const proofs = [r, ...(r.identity ?? []), ...(r.index ? [r.index] : [])];
  if (
    !subjectMatches(state, r) ||
    proofs.some(
      (p) =>
        !/^https:\/\//.test(p.sourceUrl) ||
        !/^[a-f0-9]{64}$/.test(p.sourceSha256) ||
        !/(Z|[+-]\d\d:\d\d)$/.test(p.fetchedAtUtc) ||
        !Number.isFinite(Date.parse(p.fetchedAtUtc)),
    )
  )
    throw Error('Invalid follow-up provenance');
  const usableAfter = new Date(Math.max(...proofs.map((p) => Date.parse(p.fetchedAtUtc)))).toISOString();
  return { ...r, usableAfter, publishedOn: null, choice: null, stance: null, modelWeight: 0, contextSource };
}

const people = (members as Followup[]).map((r) =>
  normalize(r.subject.startsWith('tx-') ? 'us-tx' : 'us-mn', r, 'bundle'),
);
let documents: ContextRow[] | undefined;
const perBill = new Map<string, ContextRow[]>();
function billDocuments() {
  if (!documents) {
    const body = gunzipSync(Buffer.from(pack.gzipBase64, 'base64'));
    if (createHash('sha256').update(body).digest('hex') !== pack.sha256) throw Error('Minnesota document drift');
    documents = (JSON.parse(body.toString('utf8')) as Followup[]).map((r) => normalize('us-mn', r, 'bundle'));
    for (const row of documents) {
      const list = perBill.get(row.subject) ?? [];
      list.push(row);
      perBill.set(row.subject, list);
    }
  }
  return documents;
}

export function followupSnapshot(state: State) {
  const records = people.filter((r) => subjectMatches(state, r));
  if (state === 'us-mn') records.push(...billDocuments());
  return records;
}

function eligible(r: ContextRow, cutoff: number | null) {
  return cutoff === null || (Number.isFinite(cutoff) && Date.parse(r.usableAfter) < cutoff);
}

export function bundledMemberContext(subject: string, cutoff: number | null) {
  return people.filter((r) => r.subject === subject && eligible(r, cutoff));
}

export function bundledBillContext(session: string, identifier: string, cutoff: number | null) {
  if (!['2021-2022', '2023-2024', '2025-2026'].includes(session) || !/^[HS]F[1-9]\d*$/.test(identifier)) return [];
  billDocuments();
  return (perBill.get('mn-bill:' + session + ':' + identifier) ?? [])
    .filter((r) => eligible(r, cutoff))
    .map((r) => ({ ...r }));
}

// Each state is admitted atomically. A missing or withdrawn record in an admitted
// state must never be resurrected from the bundle. Real query errors propagate.
async function stored(db: Reader, state: State, subjects: string[], cutoff: number | null, bundle: ContextRow[]) {
  if (!bundle.length) return [];
  const tag = series(state);
  const schema = await db.query(
    "SELECT to_regclass('public.evidence_items') IS NOT NULL AND to_regclass('public.source_documents') IS NOT NULL AS present",
  );
  if (!schema.rows[0]?.present) return bundle;
  const { rows } = await db.query<{
    item: ContextRow;
    source_url: string;
    content_sha256: string;
    subject: string;
  }>(
    `SELECT e.metadata->'receipt' item, e.metadata->>'subject' subject, d.source_url, d.content_sha256
       FROM evidence_items e JOIN source_documents d ON d.id=e.source_document_id
       JOIN jurisdictions j ON j.id=d.jurisdiction_id
      WHERE j.slug=$1 AND e.metadata ? 'evidenceSeriesKey' AND e.metadata->>'evidenceSeriesKey'=$2
        AND e.metadata->>'subject'=ANY($3::text[])
        AND (e.metadata->'receipt'->>'usableAfter')::timestamptz < $4::timestamptz
        AND e.stance IS NULL AND e.membership_id IS NULL AND e.evidence_kind='context'
      ORDER BY e.metadata->'receipt'->>'key'`,
    [state, tag, subjects, cutoff === null ? 'infinity' : new Date(cutoff).toISOString()],
  );
  if (!rows.length) {
    const result = await db.query(
      `SELECT 1 FROM evidence_items e JOIN source_documents d ON d.id=e.source_document_id
      JOIN jurisdictions j ON j.id=d.jurisdiction_id WHERE j.slug=$1 AND e.metadata ? 'evidenceSeriesKey'
        AND e.metadata->>'evidenceSeriesKey'=$2 LIMIT 1`,
      [state, tag],
    );
    return result.rows.length ? [] : bundle;
  }
  return rows.map(({ item, source_url, content_sha256, subject }) => {
    const row = normalize(state, item, 'db');
    const allowed = bundle.find((r) => r.key === item.key);
    if (
      !allowed ||
      allowed.subject !== row.subject ||
      allowed.family !== row.family ||
      allowed.sourceUrl !== row.sourceUrl ||
      allowed.sourceSha256 !== row.sourceSha256 ||
      allowed.usableAfter !== row.usableAfter ||
      item.publishedOn !== null ||
      'lrlId' in item ||
      'seatId' in item ||
      'ballotProvenance' in item ||
      'eventKey' in item
    )
      throw Error('Unreviewed follow-up identity or source');
    if (
      row.subject !== subject ||
      !subjects.includes(subject) ||
      row.sourceUrl !== source_url ||
      row.sourceSha256 !== content_sha256 ||
      row.usableAfter !== item.usableAfter ||
      item.stance !== null ||
      item.choice !== null ||
      item.modelWeight !== 0 ||
      !eligible(row, cutoff)
    )
      throw Error('Invalid stored follow-up');
    return { ...allowed, label: row.label, excerpt: row.excerpt, contextSource: row.contextSource };
  });
}

export function loadBillContext(db: Reader, session: string, identifier: string, cutoff: number | null) {
  return stored(
    db,
    'us-mn',
    ['mn-bill:' + session + ':' + identifier],
    cutoff,
    bundledBillContext(session, identifier, cutoff),
  );
}

// Only replace rows selected by the state reader after its identity, term and
// roster checks. This also works for a projected winner without an LRL id.
export async function loadMemberContext<T extends { key: string }>(
  db: Reader,
  state: State,
  records: T[],
  cutoff: number | null,
): Promise<T[]> {
  const keys = new Set(records.filter((r) => isFollowup(r.key)).map((r) => r.key));
  if (!keys.size) return records;
  const bundle = people.filter((r) => keys.has(r.key) && subjectMatches(state, r) && eligible(r, cutoff));
  const items = await stored(
    db,
    state,
    bundle.map((r) => r.subject),
    cutoff,
    bundle,
  );
  const map = new Map(items.map((r) => [r.key, r]));
  return records.flatMap((r) => {
    if (!isFollowup(r.key)) return [r];
    const row = map.get(r.key);
    const original = bundle.find((b) => b.key === r.key);
    if (
      !row ||
      !original ||
      original.subject !== row.subject ||
      original.owner !== row.owner ||
      original.family !== row.family
    )
      return [];
    return [{ ...r, ...row }];
  });
}
