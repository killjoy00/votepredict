import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { resolveTexasHistoricalServiceWindow } from './profile-finance-admission';
import { texasOriginalReceipt, type TexasOriginalKind, type TexasOriginalReceipt } from './original-receipts';

type Chamber = 'house' | 'senate';
type Session = '87R' | '88R' | '89R';
type Member = {
  lrlMemberId: number; fullName: string; yearsRaw?: string;
  sessionSeats: Record<string, { chamber: Chamber; district: number }>;
  sessionServiceWindows?: Record<string, Parameters<typeof resolveTexasHistoricalServiceWindow>[2]>;
};
type Seat = { seatId: string; electedMemberName: string | null; lrlMemberId: number | null; chamber: Chamber; district: number };
type Site = { name: string; chamber: Chamber; district: number; active: boolean; officialPageUrl: string;
  officialPageSha256: string; fetchedAtUtc: string };
type Document = TexasOriginalReceipt & { kind: TexasOriginalKind; url: string; lrlId?: number; seatId?: string; owners: string[] };
type Owned = {
  key: string; kind: TexasOriginalKind | 'official'; lrlId: number | null; seatId: string | null;
  chamber: Chamber; district: number; session: string; title: string; sourceUrl: string;
  sourceSha256: string; usableAfter: string; fetchedAtUtc: string;
  discoveryUrl?: string | null; discoverySha256?: string | null; publishedOn?: string | null;
  family: 'statement' | 'website' | 'scorecard_questionnaire' | 'context'; sourceKind: string;
};
function read<T>(file: string): T {
  return JSON.parse(readFileSync(join(process.cwd(), 'data/texas', file), 'utf8'));
}
const members = read<{ members: Member[] }>('identity-crosswalk-20261225.json').members;
const byId = new Map(members.map(m => [m.lrlMemberId, m]));
const seats = read<{ seats: Seat[] }>('90r-elected-roster-20261225.json').seats;
const bySeat = new Map(seats.map(s => [s.seatId, s]));

function tokens(name: string) {
  return name.normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f]/g, '')
    .replace(/j\.\s*m\./g, 'jm').replace(/[^a-z ]/g, ' ').split(/ +/)
    .filter(t => t.length > 1 && !['jr','sr','ii','iii','iv'].includes(t));
}
// Published name variants independently checked against the member's term and district.
const variants: Record<string, string> = {
  'Claudia Perez': 'Claudia Ordaz', 'Joseph Moody': 'Joe Moody', 'Walter Price': 'Four Price',
  'Ben Bumgarner': 'Benjamin Bumgarner', 'Vince Perez': 'Vincent M. Perez',
  'Maria Luisa Flores': 'Lulu Flores', 'Phillip S. King': 'Phil King', 'Peter Flores': 'Pete Flores',
  'Jeffrey Barry': 'Jeff Barry', '“Mando” Martinez': 'Armando Martinez', 'Tery Meza': 'Terry Meza',
};
function matches(printed: string, member: Member) {
  if (printed === member.fullName || (printed === 'R.D. Guerra' && member.fullName === "R.D. 'Bobby' Guerra") ||
      (printed === 'A.J. Louderback' && member.fullName === 'AJ Louderback')) return true;
  const parts = tokens(member.fullName);
  const printedParts = tokens(variants[printed] ?? printed);
  return new Set(printedParts.filter(t => parts.includes(t))).size >= 2;
}
function service(member: Member, session: Session) {
  return resolveTexasHistoricalServiceWindow(session, member.yearsRaw, member.sessionServiceWindows?.[session]);
}

export function verifiedTexasScorecard(entry: { memberName: string; session: string; chamber: string;
  district: number | null; lrlMemberId: number | null }) {
  const member = entry.lrlMemberId && byId.get(entry.lrlMemberId);
  if (!member || !matches(entry.memberName, member)) return false;
  const term = member.sessionSeats[entry.session];
  return term?.chamber === entry.chamber && (!entry.district || entry.district === term.district)
    && !!service(member, entry.session as Session);
}

type Committee = { committeeCode: string; committeeName: string; chamber: Chamber;
  members: { name: string; role: string }[] };
function committeeAssignments() {
  const rows = read<{ committees: Committee[] }>('89r-committee-rosters-20261225.json');
  const out = new Map<number, { code: string; name: string; role: string }[]>();
  for (const c of rows.committees) {
    for (const row of c.members) {
      const printed = row.name.replace(/^(Rep|Sen)\. /, '');
      const candidates = members.filter(m => m.sessionSeats['89R']?.chamber === c.chamber &&
        matches(printed, m) && service(m, '89R'));
      if (candidates.length !== 1) throw new Error(`Unverified committee member ${c.committeeCode} ${printed}`);
      const id = candidates[0].lrlMemberId;
      const list = out.get(id) ?? [];
      list.push({ code: c.committeeCode, name: c.committeeName, role: row.role });
      out.set(id, list);
    }
  }
  return out;
}
export const verifiedTexasCommittees = committeeAssignments();

let cached: Owned[] | undefined;
export function ownedTexasSources(): readonly Owned[] {
  if (cached) return cached;
  const owned: Owned[] = [];
  const sites = read<{ members: Site[] }>('official-member-websites-20261225.json');
  for (const site of sites.members) {
    const candidates = members.filter(m => {
      const term = m.sessionSeats['89R'];
      return term?.chamber === site.chamber && term.district === site.district && matches(site.name, m) && service(m, '89R');
    });
    if (!site.active || candidates.length !== 1 || !/^[a-f0-9]{64}$/.test(site.officialPageSha256)) continue;
    const id = candidates[0].lrlMemberId;
    owned.push({ key: `tx:official-site:89R:${id}`, kind: 'official', family: 'website',
      sourceKind: 'texas_official_website', lrlId: id, seatId: null, session: '89R',
      chamber: site.chamber, district: site.district, title: `Official Texas ${site.chamber} page · ${site.name}`,
      sourceUrl: site.officialPageUrl, sourceSha256: site.officialPageSha256,
      fetchedAtUtc: site.fetchedAtUtc, usableAfter: site.fetchedAtUtc });
  }
  const records = read<{ originals: Document[] }>('original-receipts-20261227.json').originals;
  const seen = new Set<string>();
  // Q&A supersedes a generic citation. A capture of the same campaign URL is one receipt.
  const rank = (d: Document) => d.kind === 'questionnaire' ? 0 : d.kind === 'capture' ? 2 : 1;
  for (const d of records.sort((a,b) => rank(a) - rank(b))) {
    if (d.kind === 'prior_office') continue;
    const session = d.historicalSession as Session | null;
    const member = d.lrlId ? byId.get(d.lrlId) : null;
    const seat = d.seatId ? bySeat.get(d.seatId) : null;
    const term = session ? member?.sessionSeats[session] : seat;
    const owner = session ? member?.fullName : seat?.electedMemberName;
    if (!term || !owner || !d.owners.includes(owner) || !texasOriginalReceipt(d.url, owner, d.kind)) continue;
    if (session) {
      const window = member && service(member, session);
      if (!window || term.chamber !== (d.kind === 'senate_press' ? 'senate' : 'house')) continue;
      if (d.publishedOn && (d.publishedOn < window.startsOn || d.publishedOn > window.endsOn)) continue;
    }
    const id = session ? d.lrlId! : seat!.lrlMemberId;
    const key = [session ? id : d.seatId, d.sourceSha256].join(':');
    const location = [session ? id : d.seatId, d.sourceUrl].join(':');
    if (seen.has(key) || seen.has(location)) continue;
    seen.add(location);
    seen.add(key);
    const directory = d.kind === 'capture' && /dlcc\.org|texaspolicyresearch|texasgop|texasdemocrats|gop\.|democrat[s]?\./i.test(d.sourceUrl);
    const family = d.kind === 'questionnaire' ? 'scorecard_questionnaire' : directory ? 'context' :
      d.kind === 'campaign' || d.kind === 'capture' ? 'website' : 'statement';
    const sourceKind = session ? 'texas_member_media' : family === 'website' ? 'texas_campaign_website' :
      directory ? 'texas_directory' : d.kind === 'questionnaire' ? 'texas_questionnaire' : 'texas_press';
    owned.push({ ...d, key: `tx:original:${family}:${key}`, family, sourceKind,
      session: session ?? '90R', lrlId: id, seatId: seat?.seatId ?? null, chamber: term.chamber, district: term.district });
  }
  return cached = owned;
}
