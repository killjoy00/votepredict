/**
 * Texas source metadata only. Not a live jurisdiction registration, a current
 * roster determination, or permission to ingest data or serve predictions.
 * Session dates: https://lrl.texas.gov/sessions/sessionYears.cfm
 * Bulk format: https://capitol.texas.gov/billlookup/filedownloads.aspx
 */
export const TEXAS_JURISDICTION_SLUG = 'us-tx' as const;
export const TEXAS_CHAMBER_SEATS = { house: 150, senate: 31 } as const;
export const TEXAS_REGULAR_SESSION_SOURCE_CODES = ['87R', '88R', '89R', '90R'] as const;
export type TexasRegularSessionCode = typeof TEXAS_REGULAR_SESSION_SOURCE_CODES[number];

export interface TexasRegularSession {
  readonly sourceCode: TexasRegularSessionCode;
  readonly slug: string;
  readonly legislature: number;
  readonly convenesOn: string;
  readonly adjournsOn: string;
}

export const TEXAS_REGULAR_SESSIONS: readonly TexasRegularSession[] = [
  { sourceCode: '87R', slug: '87r', legislature: 87, convenesOn: '2021-01-12', adjournsOn: '2021-05-31' },
  { sourceCode: '88R', slug: '88r', legislature: 88, convenesOn: '2023-01-10', adjournsOn: '2023-05-29' },
  { sourceCode: '89R', slug: '89r', legislature: 89, convenesOn: '2025-01-14', adjournsOn: '2025-06-02' },
  { sourceCode: '90R', slug: '90r', legislature: 90, convenesOn: '2027-01-12', adjournsOn: '2027-05-31' },
] as const;

/** Completed-session candidates for source acquisition, not verified training corpora. */
export const TEXAS_HISTORICAL_SOURCE_CODES = ['87R', '88R', '89R'] as const;
export const TEXAS_2027_SOURCE_CODE = '90R' as const;

export const TEXAS_PUBLIC_SOURCE_LEADS = {
  legislativeBulkPolicy: 'https://capitol.texas.gov/billlookup/filedownloads.aspx',
  legislativeBulkRoot: 'ftp://ftp.legis.state.tx.us',
  sessionCalendar: 'https://lrl.texas.gov/sessions/sessionYears.cfm',
  legislativeReferenceLibrary: 'https://lrl.texas.gov/',
  electionAuthority: 'https://www.sos.texas.gov/elections/',
  campaignFinanceBulk: 'https://www.ethics.texas.gov/data-reports/campaign-finance/downloadable-database/',
  ethicsReports: 'https://www.ethics.texas.gov/data-reports/',
} as const;

/** Reject called sessions and ambiguous biennium aliases until explicitly supported. */
export function getTexasRegularSession(sourceCodeOrSlug: string): TexasRegularSession {
  const code = sourceCodeOrSlug.toUpperCase();
  const session = TEXAS_REGULAR_SESSIONS.find((candidate) => candidate.sourceCode === code);
  if (!session) throw new Error(`Unsupported Texas regular session: ${sourceCodeOrSlug}`);
  return session;
}
