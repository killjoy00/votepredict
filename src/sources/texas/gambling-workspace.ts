import { pool } from '@/lib/db';
import type { Pool } from 'pg';
import publicEvidence from '../../../research/texas-public-source-evidence-20261216.json';

type Queryable = Pick<Pool, 'query'>;

export type TexasGamblingTopic =
  | 'sports_betting'
  | 'casino_destination_resorts'
  | 'online_gaming_poker'
  | 'fantasy_sports'
  | 'lottery_charitable'
  | 'sweepstakes_skill_machines'
  | 'general_gambling';

export interface TexasGamblingBillRow {
  id: string;
  identifier: string;
  session_slug: string;
  chamber_slug: string;
  title: string;
  source_url: string | null;
  topic: TexasGamblingTopic;
  vote_events: number;
}

export interface TexasGamblingWorkspaceData {
  snapshotDate: string;
  admittedBills: TexasGamblingBillRow[];
  admittedEvidenceCount: number;
  prefiles90R: Array<{
    key: string;
    measureKey: string;
    caption: string;
    filedOn: string;
    actionStatus: string;
    topic: TexasGamblingTopic;
    exactProposal: string;
  }>;
  verifiedHistoricalEvents: Array<{
    key: string;
    measureKey: string;
    date: string;
    eventType: string;
    exactProposalAtEvent: string;
    sourceUrl: string;
    namedChoicesCount: number;
  }>;
  priorOfficeCount: number;
  topicCounts: Record<TexasGamblingTopic, number>;
}

const TOPIC_PATTERNS: Array<[TexasGamblingTopic, RegExp]> = [
  ['sports_betting', /\b(sports\s+wager|sports\s+bett|mobile\s+sports|interactive\s+sports)\b/i],
  ['casino_destination_resorts', /\b(casino|destination\s+resort|gaming\s+resort)\b/i],
  ['online_gaming_poker', /\b(online\s+gaming|igaming|internet\s+gambl|poker)\b/i],
  ['fantasy_sports', /\b(fantasy\s+sport|paid\s+fantasy)\b/i],
  ['lottery_charitable', /\b(lottery|bingo|charitable\s+raffle|raffle)\b/i],
  ['sweepstakes_skill_machines', /\b(sweepstakes|eight-?liner|gambling\s+device|skill\s+machine)\b/i],
];

const GENERAL_GAMBLING_RE = /\b(gambl|wager|betting|casino|lottery|bingo|raffle|horse\s+rac|pari-?mutuel|fantasy\s+sport|eight-?liner|sweepstakes)\b/i;

export function classifyTexasGamblingTopic(text: string): TexasGamblingTopic | null {
  for (const [topic, regex] of TOPIC_PATTERNS) {
    if (regex.test(text)) return topic;
  }
  return GENERAL_GAMBLING_RE.test(text) ? 'general_gambling' : null;
}

export const TEXAS_GAMBLING_BILLS_SQL = `
  SELECT b.id::text,
         b.identifier,
         s.slug AS session_slug,
         COALESCE(c.slug, 'house') AS chamber_slug,
         b.title,
         b.source_url,
         (SELECT count(*)::int FROM vote_events ve WHERE ve.bill_id = b.id) AS vote_events
    FROM bills b
    JOIN legislative_sessions s ON s.id = b.session_id
    JOIN jurisdictions j ON j.id = s.jurisdiction_id AND j.slug = 'us-tx'
    LEFT JOIN chambers c ON c.id = b.originating_chamber_id
   WHERE b.title ~* '(gambl|wager|betting|casino|destination resort|lottery|bingo|raffle|fantasy sport|eight-?liner|sweepstakes|pari-?mutuel)'
   ORDER BY s.slug DESC, b.identifier ASC
   LIMIT 200
`;

export const TEXAS_GAMBLING_EVIDENCE_COUNT_SQL = `
  SELECT count(*)::int AS total
    FROM evidence_items ei
    JOIN source_documents sd ON sd.id = ei.source_document_id
    JOIN jurisdictions j ON j.id = sd.jurisdiction_id AND j.slug = 'us-tx'
   WHERE (
     sd.source_kind = 'texas_gambling_position'
     OR ei.metadata->>'topic' IN ('sports_betting','casino_destination_resorts','online_gaming_poker','fantasy_sports','lottery_charitable','sweepstakes_skill_machines','general_gambling')
     OR ei.claim ~* '(gambl|wager|betting|casino|lottery|fantasy sport|sweepstakes)'
   )
`;

export async function loadTexasGamblingWorkspace(db: Queryable = pool): Promise<TexasGamblingWorkspaceData> {
  const prefiles90R = publicEvidence.prefileVersions.map((p) => {
    const policy = p.policy as { exactProposal?: string } | undefined;
    const text = `${p.caption} ${policy?.exactProposal ?? ''}`;
    return {
      key: p.key,
      measureKey: p.measureKey,
      caption: p.caption,
      filedOn: p.filedOn,
      actionStatus: p.actionStatus,
      topic: classifyTexasGamblingTopic(text) ?? 'general_gambling',
      exactProposal: policy?.exactProposal ?? p.caption,
    };
  });

  const verifiedHistoricalEvents = publicEvidence.historicalEvents.map((e) => {
    const src = e.source as { url?: string; sourceUrl?: string } | undefined;
    const choices = (e as { namedChoices?: unknown[]; memberChoices?: unknown[] }).namedChoices
      ?? (e as { memberChoices?: unknown[] }).memberChoices
      ?? [];
    return {
      key: e.key,
      measureKey: e.measureKey,
      date: e.date,
      eventType: e.eventType,
      exactProposalAtEvent: e.exactProposalAtEvent,
      sourceUrl: src?.url ?? src?.sourceUrl ?? '',
      namedChoicesCount: Array.isArray(choices) ? choices.length : 0,
    };
  });

  let admittedBills: TexasGamblingBillRow[] = [];
  let admittedEvidenceCount = 0;

  try {
    const [billsRes, evRes] = await Promise.all([
      db.query<{
        id: string;
        identifier: string;
        session_slug: string;
        chamber_slug: string;
        title: string;
        source_url: string | null;
        vote_events: number;
      }>(TEXAS_GAMBLING_BILLS_SQL),
      db.query<{ total: number }>(TEXAS_GAMBLING_EVIDENCE_COUNT_SQL),
    ]);
    admittedBills = billsRes.rows.map((r) => ({
      ...r,
      topic: classifyTexasGamblingTopic(r.title) ?? 'general_gambling',
    }));
    admittedEvidenceCount = evRes.rows[0]?.total ?? 0;
  } catch {
    admittedBills = [];
    admittedEvidenceCount = 0;
  }

  const topicCounts: Record<TexasGamblingTopic, number> = {
    sports_betting: 0,
    casino_destination_resorts: 0,
    online_gaming_poker: 0,
    fantasy_sports: 0,
    lottery_charitable: 0,
    sweepstakes_skill_machines: 0,
    general_gambling: 0,
  };
  for (const p of prefiles90R) topicCounts[p.topic] += 1;
  for (const b of admittedBills) topicCounts[b.topic] += 1;

  return {
    snapshotDate: publicEvidence.sourceSnapshotDate,
    admittedBills,
    admittedEvidenceCount,
    prefiles90R,
    verifiedHistoricalEvents,
    priorOfficeCount: publicEvidence.priorOfficeEvidence.length,
    topicCounts,
  };
}
