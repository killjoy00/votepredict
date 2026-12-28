import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';

function read<T>(file: string): T {
  const raw = readFileSync(join(process.cwd(), 'data/texas', file));
  return JSON.parse((file.endsWith('.gz') ? gunzipSync(raw) : raw).toString('utf8'));
}

type Chamber = 'house' | 'senate';
const bindings = read<{
  aliases: Record<string, number | string>;
  members86R: Record<string, { name: string; chamber: Chamber; district: number; party: string }>;
}>('bill-role-bindings.json');
export const members86R = bindings.members86R;

export function texasPrefileSeat(chamber: string, token: string) {
  const seat = bindings.aliases[`90R:${chamber}:${token}`];
  return typeof seat === 'string' ? seat : null;
}

type Lists = Partial<Record<'authors' | 'coauthors' | 'sponsors' | 'cosponsors', string[]>>;
type Bill = Lists & { caption?: string; session: string; chamber: Chamber; billCode: string; xmlSha256?: string };
type Recovery = Lists & { caption?: string; session: string; bill: string; sourceUrl: string; sourceSha256: string; fetchedAtUtc: string };
type Source = { url: string; sha256: string; fetchedAtUtc: string };
export type TexasBillRole = {
  session: string; billIdentifier: string; chamber: Chamber; printedName: string;
  role: 'author' | 'joint_author' | 'coauthor' | 'sponsor' | 'joint_sponsor' | 'cosponsor';
  lrlId: number | null; seatId: string | null;
  sourceUrl: string; sourceSha256: string; usableAfter: string;
};

// Official FTP hierarchy. The web History.aspx page is a different document.
function xmlUrl(session: string, bill: string, chamber: Chamber) {
  const prefix = bill.slice(0, 2);
  const n = Number(bill.slice(2));
  const base = n - n % 100;
  const code = (v: number) => prefix + String(v).padStart(5, '0');
  return `ftp://ftp.legis.state.tx.us/bills/${session.toLowerCase()}/billhistory/${chamber}_bills/${code(base)}_${code(base+99)}/${prefix}%20${n}.xml`;
}

function indexRoles() {
  const byBill = new Map<string, TexasBillRole[]>();
  const captions = new Map<string, string>();
  const byPerson = new Map<number, TexasBillRole[]>();
  const index = read<{ bills: Bill[] }>('bill-histories-index-86r-89r-20261225.json.gz');
  const supplement = read<Record<string, Lists & { usableAfter: string; caption?: string }>>('bill-role-supplement.json.gz');
  const recovery = read<{ bills: Recovery[] }>('bill-histories-recovery-20261225.json.gz');
  const recovered = new Map(recovery.bills.map(r => [r.session + r.bill, r]));
  const reports = read<{ collectedAtUtc: string; sourceFiles: (Source & { session: string; report: string })[] }>(
    'bill-histories-index-manifest-86r-89r-20261225.json');
  const filed = new Map(reports.sourceFiles.map(r => [r.session + r.report, r]));
  const pre = read<{ sources: (Source & { key: string })[]; bills: {
    chamber: Chamber; authors: string[]; billIdentifier: string; filedDate: string;
  }[] }>('90r-prefiles-20261225.json');

  function register(b: Bill, lists: Lists, sourceUrl: string, sourceSha256: string, usableAfter: string) {
    if (!/^[a-f0-9]{64}$/.test(sourceSha256) || !Number.isFinite(Date.parse(usableAfter))) {
      throw new Error(`Missing role receipt for ${b.session} ${b.billCode}`);
    }
    const session = b.session;
    for (const field of ['authors', 'coauthors', 'sponsors', 'cosponsors'] as const) {
      const chamber = field.includes('author') ? b.chamber : (b.chamber === 'house' ? 'senate' : 'house');
      for (const [i, printedName] of (lists[field] ?? []).entries()) {
        // Collective abbreviations and the presiding officer are never legislators.
        if (printedName === 'et al.' || (session === '871' && b.billCode === 'SR3' && printedName === 'Patrick')) continue;
        const id = bindings.aliases[`${session.slice(0, 2)}R:${chamber}:${printedName}`];
        if (!id) throw new Error(`Unreviewed author ${session} ${chamber} ${printedName}`);
        // TLO Authors and Sponsors screen distinguishes House joint roles from Senate primary roles.
        const joint = chamber === 'house' && i > 0;
        const role = field === 'authors' ? (joint ? 'joint_author' : 'author') :
          field === 'coauthors' ? 'coauthor' : field === 'sponsors' ? (joint ? 'joint_sponsor' : 'sponsor') : 'cosponsor';
        const row: TexasBillRole = { session, billIdentifier: b.billCode, chamber, printedName, role,
          lrlId: typeof id === 'number' ? id : null, seatId: typeof id === 'string' ? id : null,
          sourceUrl, sourceSha256, usableAfter };
        if (!byBill.has(b.billCode)) byBill.set(b.billCode, []);
        byBill.get(b.billCode)!.push(row);
        if (typeof id === 'number') {
          if (!byPerson.has(id)) byPerson.set(id, []);
          byPerson.get(id)!.push(row);
        }
      }
    }
  }

  for (const b of index.bills) {
    const key = b.session + b.billCode;
    const extra = supplement[key];
    const restored = recovered.get(key);
    // Classify each relationship using only the caption in the cited version.
    const caption = extra && b.xmlSha256 ? extra.caption ?? b.caption : restored ? restored.caption : b.caption;
    if (caption) captions.set(key, caption);
    if (extra && b.xmlSha256) {
      register(b, { ...b, ...extra }, xmlUrl(b.session, b.billCode, b.chamber), b.xmlSha256, extra.usableAfter);
    } else if (restored) {
      register(b, restored, restored.sourceUrl, restored.sourceSha256, restored.fetchedAtUtc);
    } else {
      const report = filed.get(b.session + b.chamber + 'filed.htm')!;
      register(b, b, report.url, report.sha256, reports.collectedAtUtc);
    }
  }
  for (const b of pre.bills) {
    const report = pre.sources.find(r => r.key === b.chamber + '_filed')!;
    register({ ...b, session: '90R', billCode: b.billIdentifier }, b, report.url, report.sha256,
      b.filedDate ? b.filedDate + 'T23:59:59.999Z' : report.fetchedAtUtc);
  }
  return { byBill, byPerson, captions };
}

let cache: ReturnType<typeof indexRoles> | undefined;
export function texasBillRoles(identifier: string, session?: string | null) {
  const roles = (cache ??= indexRoles()).byBill.get(identifier.replace(/\s/g, '').toUpperCase()) ?? [];
  return roles.filter(r => !session || r.session === session.toUpperCase());
}
export function texasHistoricalRoles(lrlId: number) {
  return (cache ??= indexRoles()).byPerson.get(lrlId) ?? [];
}

export function texasRoleCaption(role: TexasBillRole): string | null {
  return (cache ??= indexRoles()).captions.get(role.session + role.billIdentifier) ?? null;
}
