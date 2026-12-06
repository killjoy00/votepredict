// Type contract for the pure, read-only source diagnostic consumed by keyless TypeScript probes.
export interface ParsedHousePanel {
  eventKey: string; bill: string; date: string; journalPage: string; ordinal: number;
  yeas: number; nays: number; publisherDescription: string[]; publisherAmendment: string[];
  publisherHeading: string; hasBillHeading: boolean; yes: string[]; no: string[];
}
export interface HousePanelHold { panelOrdinal: number; reason: string }
export interface ParsedHousePanels { panels: ParsedHousePanel[]; holds: HousePanelHold[]; totalPanels: number }
export interface LegacyHouseChoice {
  lrlId?: string; eventKey: string; sourceName: string; url: string; date: string;
  journalPage: string; yeas: number; nays: number; choice: 'yea'|'nay'; motion: string;
}
export interface LegacyHouseDocument { url: string; lrlId?: string; votes: LegacyHouseChoice[] }
export interface PanelComparison {
  lrlId: string; eventKey: string; status: 'event_key_unmatched'|'identity_or_vote_mismatch'|'named_choice_and_tally_match';
  mismatchingFields?: string[]; legacyMotionLength?: number; legacySpill?: boolean; motionDisposition?: string;
  publisherHeading?: string; publisherMotion?: string; publisherAmendment?: string[];
  requiresJournal: true; questionAndOutcomeVerified?: false;
}
export function parsePanel(panel: string, ordinal: number, url: string): ParsedHousePanel;
export function parsePanels(html: string, url: string): ParsedHousePanels;
export function compare(doc: LegacyHouseDocument, parsed: ParsedHousePanels): {
  priorChoices: number; matched: number; records: PanelComparison[]; sourcePanelHolds: HousePanelHold[];
  servingEligible: false; canonicalWriteAllowed: false; modelWeight: 0;
};
