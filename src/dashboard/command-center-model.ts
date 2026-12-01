export interface StoredSession {
  id: string;
  slug: string;
  name: string;
  starts_on: string | null;
  ends_on: string | null;
  as_of: string;
}

export type SessionState = 'current-range' | 'future' | 'ended' | 'unknown';

export function storedSessionState(session: StoredSession): SessionState {
  if (session.starts_on && session.starts_on > session.as_of) return 'future';
  if (session.ends_on && session.ends_on < session.as_of) return 'ended';
  if (!session.starts_on || !session.ends_on || session.starts_on > session.ends_on) return 'unknown';
  return 'current-range';
}

export const SESSION_STATE_LABELS: Record<SessionState, string> = {
  'current-range': 'Within stored biennium dates',
  future: 'Future-dated session record',
  ended: 'Stored biennium has ended',
  unknown: 'Session dates incomplete or inconsistent',
};

export interface ChamberPartyCount {
  chamber_slug: string;
  chamber_name: string;
  party: string | null;
  members: number;
}

export function chamberComposition(rows: ChamberPartyCount[]) {
  return ['house', 'senate'].map(slug => {
    const matching = rows.filter(row => row.chamber_slug === slug);
    const counts = new Map<string, number>();
    for (const row of matching) {
      if (row.members <= 0) continue;
      const party = row.party?.trim() || 'Party not recorded';
      counts.set(party, (counts.get(party) ?? 0) + row.members);
    }
    const parties = [...counts].map(([party, count]) => ({ party, count }))
      .sort((a, b) => b.count - a.count || a.party.localeCompare(b.party));
    return { slug, name: slug === 'house' ? 'House' : 'Senate', total: parties.reduce((n, p) => n + p.count, 0), parties };
  });
}

export function formatRecordDate(value: string | null | undefined, dateOnly = false): string {
  if (!value) return 'Not recorded';
  const parsed = new Date(dateOnly ? value.slice(0, 10) + 'T12:00:00Z' : value);
  if (Number.isNaN(parsed.getTime())) return 'Date unavailable';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short', day: 'numeric', year: 'numeric',
    ...(dateOnly ? {} : { hour: 'numeric', minute: '2-digit' }),
    timeZone: dateOnly ? 'UTC' : 'America/Chicago',
  }).format(parsed);
}

/** Stored URLs are display-only; never fetch them when rendering the dashboard. */
export function safeSourceHref(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password ? url.href : undefined;
  } catch { return undefined; }
}
