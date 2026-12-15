// #1696: explicit publisher schedule-label routing, not an extracted
// transaction or a legal conclusion. Unknown/mixed headings remain held.
export type ScheduleKind = 'contribution_received'|'contribution_made'|'campaign_expenditure'|
  'noncampaign_disbursement'|'approved_expenditure'|'independent_expenditure'|
  'refund_received'|'refund_paid'|'transfer_received'|'transfer_made';
export type ScheduleHint = {kind:ScheduleKind;direction:'incoming'|'outgoing';requiresBeneficiaryProof:boolean;reviewRequired:true};
export function classifyFinanceScheduleHeading(raw:string): ScheduleHint|null {
  const line = raw.trim().toLowerCase().replace(/[\u2013\u2014]/g,'-').replace(/\s+/g,' ');
  // Explicit supported titles only. Bare codes, instructions, combined
  // headings, totals, and generic "contributions" do not establish type.
  if (!line || line.length>300 || /^instructions?\b/.test(line)) return null;
  const title = line.replace(/^schedule [ab]\d[a-z]?(?:\s*-\s*[a-z]{2,5}(?=\s*[-:]))?\s*[-:]\s*/,'');
  const map: ReadonlyArray<[RegExp,ScheduleKind,ScheduleHint['direction']]> = [
    [/^contributions? (?:received|from political committees(?: and (?:political )?funds)?|from political funds|from party units|from political committees and funds)$/,'contribution_received','incoming'],
    [/^contributions? made(?: to (?:state candidates|political committees(?: and (?:political )?funds)?|party units))?$/,'contribution_made','outgoing'],
    [/^campaign expenditures?$/,'campaign_expenditure','outgoing'],
    [/^noncampaign disbursements?$/,'noncampaign_disbursement','outgoing'],
    [/^approved expenditures?$/,'approved_expenditure','outgoing'],
    [/^independent expenditures?$/,'independent_expenditure','outgoing'],
    [/^(?:contribution )?refunds? received$/,'refund_received','incoming'],
    [/^(?:contribution )?refunds? (?:paid|made|returned to contributors)$/,'refund_paid','outgoing'],
    [/^transfers? received$/,'transfer_received','incoming'],
    [/^transfers? (?:made|paid)$/,'transfer_made','outgoing']
  ];
  const matched=map.find(([pattern])=>pattern.test(title));
  if (!matched) return null;
  const [,kind,direction]=matched;
  // Contradictory source schedule family is a hold. Not every A/B form
  // carries a recognizable code; the printed title is still required.
  if ((/^schedule a\d/.test(line)&&direction==='outgoing')||
      (/^schedule b\d/.test(line)&&direction==='incoming')) return null;
  return {kind,direction,requiresBeneficiaryProof:kind==='independent_expenditure'||kind==='approved_expenditure',reviewRequired:true};
}
