import type { PoolClient } from 'pg';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import language from '../../data/evidence/closeout/texas-language.json';
import prefilePack from '../../data/evidence/closeout/texas-prefiles.json';
import members from '../../data/evidence/closeout/members.json';
import supplement from '../../data/evidence/closeout/bill-supplement.json';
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
    | 'prefile_text'
    | 'amendment_pdf'
    | 'introduced_text'
    | 'senate_summary'
    | 'house_written_testimony'
    | 'house_summary'
    | 'house_testimony'
    | 'fiscal_note'
    | 'questionnaire_scorecard'
    | 'statement'
    | 'scorecard_questionnaire';
  billIdentifier?: string;
  retrievedFrom?: string;
  coverVerifiedAtUtc?: string;
  coverTitle?: string;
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

function minnesotaBillSource(r: Followup) {
  const session = r.sessionSlug ?? '';
  const bill = r.billIdentifier ?? '';
  const years = session.split('-');
  const legislature = 92 + (Number(years[0]) - 2021) / 2;
  if (bill === 'SR33') {
    return (
      session === '2025-2026' &&
      r.family === 'introduced_text' &&
      r.sourceUrl ===
        'https://www.mnsenate.gov/resolutions/display_resolution.html?ls=94&bill_type=SR&bill_number=0033&ss_number=0&ss_year=2025'
    );
  }
  switch (r.family) {
    case 'introduced_text':
      return years.some(
        (y) =>
          r.sourceUrl ===
          'https://www.revisor.mn.gov/bills/' +
            legislature +
            '/' +
            y +
            '/0/' +
            bill.slice(0, 2) +
            '/' +
            bill.slice(2) +
            '/versions/0/',
      );
    case 'senate_summary':
      return years.some(
        (y) =>
          r.index?.sourceUrl === 'https://www.mnsenate.gov/api/billsummary/bill/' + y + '/0' &&
          r.sourceUrl.startsWith('https://assets.mnsenate.gov/summ/bill/' + y + '/0/' + bill + '/'),
      );
    case 'fiscal_note':
      if (r.sourceUrl.toLowerCase().startsWith('https://www.lbo.mn.gov/fn/revisednotes/')) {
        return r.index?.sourceUrl === 'https://www.lbo.mn.gov/fn/revisedfiscalnotes' + session + '.html';
      }
      return (
        r.sourceUrl.startsWith('https://www.house.mn.gov/') ||
        ['www.mnsenate.gov', 'assets.mnsenate.gov', 'mnsenate.gov'].some((host) =>
          r.sourceUrl.startsWith('https://' + host + '/committees/' + session + '/'),
        )
      );
    case 'house_written_testimony':
      return (
        r.sourceUrl.startsWith('https://www.house.mn.gov/comm/docs/') &&
        r.index?.sourceUrl
          .toLowerCase()
          .startsWith('https://www.house.mn.gov/committees/minutes/' + legislature)
      );
    case 'house_summary':
    case 'house_testimony':
      return r.sourceUrl.startsWith('https://www.house.mn.gov/');
    default:
      return false;
  }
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
      /^mn-bill:(2021-2022|2023-2024|2025-2026):(?:[HS]F[1-9]\d*|SR33)$/.test(r.subject) &&
      r.subject === 'mn-bill:' + r.sessionSlug + ':' + r.billIdentifier &&
      r.key.startsWith('mn-context:' + r.family + ':' + r.subject + ':') &&
      minnesotaBillSource(r)
    );
  }
  if (r.family === 'amendment_pdf') {
    const code = r.billIdentifier ?? '';
    const match = /^(H(?:B|CR|JR))([1-9]\d{0,4})$/.exec(code);
    const filename = match && match[1].slice(0, 2) + match[2].padStart(5, '0') + 'A.pdf';
    return (
      !!filename &&
      /^(?:8[789]R|87[23]|881|892)$/.test(r.sessionSlug ?? '') &&
      r.subject === 'tx-bill:' + r.sessionSlug + ':' + code &&
      r.key === 'tx-document:' + r.subject + ':A' &&
      r.locator === filename &&
      r.sourceUrl === 'https://capitol.texas.gov/tlodocs/' + r.sessionSlug + '/senateamend/pdf/' + filename
    );
  }
  if (r.family === 'prefile_text') {
    const code = r.billIdentifier ?? '';
    const match = /^([HS](?:B|CR|JR|R))([1-9]\d{0,4})$/.exec(code);
    const filename = match && match[1].replace(/([JC])R$/, '$1') + match[2].padStart(5, '0') + 'I.htm';
    return (
      !!filename &&
      r.sessionSlug === '90R' &&
      r.subject === 'tx-bill:90R:' + code &&
      r.key === 'tx-document:' + r.subject + ':I' &&
      r.sourceUrl === 'https://capitol.texas.gov/tlodocs/90R/billtext/html/' + filename &&
      r.index?.sourceUrl ===
        'ftp://ftp.legis.state.tx.us/bills/90R/reports/' +
          (code.startsWith('H') ? 'house' : 'senate') +
          'filed.htm'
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
  if (r.coverVerifiedAtUtc) proofs.push({ ...r, fetchedAtUtc: r.coverVerifiedAtUtc });
  if (
    !subjectMatches(state, r) ||
    (r.retrievedFrom !== undefined &&
      r.retrievedFrom !== r.sourceUrl &&
      (state !== 'us-tx' ||
        !r.retrievedFrom.startsWith('ftp://ftp.legis.state.tx.us/bills/' + r.sessionSlug + '/billtext/') ||
        !r.retrievedFrom.endsWith('/' + r.sourceUrl.split('/').at(-1)))) ||
    proofs.some(
      (p) =>
        (!/^https:\/\//.test(p.sourceUrl) && !(r.family === 'prefile_text' && p === r.index)) ||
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
// The filing report identifies the bill. The introduced text has its own capture
// clock. Neither the filing date nor an author's surname identifies a member.
const prefiles = prefilePack.bills.map(({ filing, text, sourceUrl, sourceSha256, fetchedAtUtc, ftpPath }) => {
  const report = prefilePack.sources.find((r) => r.key === filing.chamber + '_filed')!;
  const subject = 'tx-bill:90R:' + filing.billIdentifier;
  const row = normalize(
    'us-tx',
    {
      family: 'prefile_text',
      sessionSlug: '90R',
      subject,
      billIdentifier: filing.billIdentifier,
      key: 'tx-document:' + subject + ':I',
      locator: 'Introduced',
      label: filing.caption,
      excerpt: text,
      sourceUrl,
      sourceSha256,
      fetchedAtUtc,
      retrievedFrom: 'ftp://ftp.legis.state.tx.us' + ftpPath,
      index: { sourceUrl: report.url, sourceSha256: report.sha256, fetchedAtUtc: report.fetchedAtUtc },
    },
    'bundle',
  );
  if (filing.chamber !== 'house' && filing.chamber !== 'senate') throw Error('Invalid prefile chamber');
  const chamber: 'house' | 'senate' = filing.chamber;
  return { filing: { ...filing, chamber }, row };
});

export function supplementalFilings(cutoff: number | null) {
  return prefiles.filter(({ row }) => eligible(row, cutoff)).map(({ filing }) => filing);
}

export function supplementalText(bill: string, cutoff: number | null) {
  return prefiles.find(({ row }) => row.billIdentifier === bill && eligible(row, cutoff))?.row;
}

export function renderPrefileText(row: ContextRow) {
  return {
    stageCode: 'I',
    wordCount: row.excerpt.trim().split(/\s+/).length,
    excerpt: row.excerpt.slice(0, 1200),
    fullText: row.excerpt,
    sourceUrl: row.sourceUrl,
    sourceSha256: row.sourceSha256,
    contextSource: row.contextSource,
    usableAfter: row.usableAfter,
    publishedOn: row.publishedOn,
  };
}

export async function loadSupplementalText(db: Reader, row: ContextRow, cutoff: number | null) {
  const [match] = await stored(db, 'us-tx', [row.subject], cutoff, [row]);
  return match ? renderPrefileText(match) : null;
}

// PDF-only A documents are amendment packets. Keep them separate from
// introduced, engrossed and enrolled bill language and the frozen SQL series.
const amendments = new Map<string, ContextRow[]>();
type Shard = (typeof language.pdfAmendments)[number];
function readAmendments(shard: Shard) {
  const cached = amendments.get(shard.file);
  if (cached) return cached;
  if (!/^[0-9R-]+\.json\.gz$/.test(shard.file)) throw Error('Invalid amendment filename');
  const data = readFileSync(join(process.cwd(), 'data', 'texas', 'bill-amendments', shard.file));
  if (createHash('sha256').update(data).digest('hex') !== shard.sha256) throw Error('Amendment source drift');
  const rows = (JSON.parse(gunzipSync(data).toString('utf8')) as Followup[]).map((r) =>
    normalize('us-tx', r, 'bundle'),
  );
  if (
    rows.length !== shard.bills.length ||
    rows.some(
      (r, i) =>
        r.sessionSlug !== shard.session ||
        r.family !== 'amendment_pdf' ||
        r.billIdentifier !== shard.bills[i],
    )
  )
    throw Error('Amendment index drift');
  amendments.set(shard.file, rows);
  return rows;
}

export function bundledAmendments(session: string, bill: string, cutoff: number | null) {
  const shard = language.pdfAmendments.find((s) => s.session === session && s.bills.includes(bill));
  if (!shard || (cutoff !== null && !(Date.parse(shard.earliest) < cutoff))) return [];
  return readAmendments(shard)
    .filter((r) => r.billIdentifier === bill && eligible(r, cutoff))
    .map((r) => ({ ...r }));
}

export async function loadAmendments(
  db: Reader,
  sessions: readonly string[],
  bill: string,
  cutoff: number | null,
) {
  const bundle = sessions.flatMap((s) => bundledAmendments(s, bill, cutoff));
  return stored(
    db,
    'us-tx',
    bundle.map((r) => r.subject),
    cutoff,
    bundle,
  );
}

let documents: ContextRow[] | undefined;
const perBill = new Map<string, ContextRow[]>();
function billDocuments() {
  if (!documents) {
    documents = [pack, supplement].flatMap((archive) => {
      const body = gunzipSync(Buffer.from(archive.gzipBase64, 'base64'));
      if (createHash('sha256').update(body).digest('hex') !== archive.sha256)
        throw Error('Minnesota document drift');
      return (JSON.parse(body.toString('utf8')) as Followup[]).map((r) => normalize('us-mn', r, 'bundle'));
    });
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
  else records.push(...prefiles.map(({ row }) => row), ...language.pdfAmendments.flatMap(readAmendments));
  return records;
}

function eligible(r: ContextRow, cutoff: number | null) {
  return cutoff === null || (Number.isFinite(cutoff) && Date.parse(r.usableAfter) < cutoff);
}

export function bundledMemberContext(subject: string, cutoff: number | null) {
  return people.filter((r) => r.subject === subject && eligible(r, cutoff));
}

export function bundledBillContext(session: string, identifier: string, cutoff: number | null) {
  if (
    !['2021-2022', '2023-2024', '2025-2026'].includes(session) ||
    !/^(?:[HS]F[1-9]\d*|SR33)$/.test(identifier)
  )
    return [];
  billDocuments();
  return (perBill.get('mn-bill:' + session + ':' + identifier) ?? [])
    .filter((r) => eligible(r, cutoff))
    .map((r) => ({ ...r }));
}

// Each state is admitted atomically. A missing or withdrawn record in an admitted
// state must never be resurrected from the bundle. Real query errors propagate.
async function stored(
  db: Reader,
  state: State,
  subjects: string[],
  cutoff: number | null,
  bundle: ContextRow[],
) {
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
      allowed.retrievedFrom !== row.retrievedFrom ||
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
