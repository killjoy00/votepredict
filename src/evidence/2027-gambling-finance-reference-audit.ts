// #1696: exact source-reference audit only. No transaction certification,
// amount aggregation, supersession assumption, serving or production IO.
type Locator = {
  reportVersionId: string; originalSha256: string; page: number;
  transactionLine: number; transactionLineSha256: string; sourceUrl: string;
  amendment: number;
};
export type HistoricalReferenceRow = {
  legacyRowKey: string; filerRegistration: string; counterpartyRegistration: string;
  legacyDate: string; legacyAmountCents: number; receiptType: string;
  locators: Locator[];
};
const sha = (x: string) => /^[0-9a-f]{64}$/.test(x);
const reg = (x: string) => /^\d{4,8}$/.test(x);
const key = (parts: readonly (string|number)[]) => JSON.stringify(parts);
function validDate(d:string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const t = new Date(d + 'T00:00:00Z');
  return Number.isFinite(t.getTime()) && t.toISOString().slice(0,10) === d;
}
function add<K,V>(map: Map<K,Set<V>>, k: K, v: V) {
  const set = map.get(k) ?? new Set<V>(); set.add(v); map.set(k,set);
}
export function auditHistoricalFinanceReferences(rows: readonly HistoricalReferenceRow[]) {
  if (!rows.length || rows.length > 10000) throw Error('FINANCE_REFERENCE_SCOPE');
  const keys = new Set<string>(), tuples = new Map<string,Set<string>>();
  const physical = new Map<string,{rowKey:string;lineSha:string;versions:Set<string>;references:number}>();
  const versions = new Map<string,string>(), families = new Map<string,Set<string>>();
  const repeatedKeys:string[] = [], crossPeriodKeys:string[] = [], crossAmendmentKeys:string[] = [];
  const ambiguousWithinVersionKeys:string[] = [], missingKeys:string[] = [];
  let referenceCount=0;
  for (const row of rows) {
    if (!sha(row.legacyRowKey)||keys.has(row.legacyRowKey)||!reg(row.filerRegistration)||
        !reg(row.counterpartyRegistration)||!validDate(row.legacyDate)||
        !Number.isSafeInteger(row.legacyAmountCents)||row.legacyAmountCents<=0||
        row.receiptType!=='Contribution'||!Array.isArray(row.locators)) throw Error('FINANCE_REFERENCE_KEY');
    keys.add(row.legacyRowKey);
    // The same economics may represent two real payments. Never merge by this tuple.
    add(tuples,key([row.filerRegistration,row.counterpartyRegistration,row.legacyDate,row.legacyAmountCents,row.receiptType]),row.legacyRowKey);
    if (!row.locators.length) { missingKeys.push(row.legacyRowKey); continue; }
    if (row.locators.length > 500 || referenceCount+row.locators.length>50000) throw Error('FINANCE_REFERENCE_CAP');
    if (row.locators.length>1) repeatedKeys.push(row.legacyRowKey);
    const rowFamilies = new Map<string,Set<string>>(), rowVersions = new Map<string,Set<string>>();
    for (const l of row.locators) {
      referenceCount++;
      const m = /^(\d{4,8}):(\d{2}):pcc:(E|C|YE):0:(0|[1-9]\d*)$/.exec(l.reportVersionId);
      if (!m||m[1]!==row.filerRegistration||m[2]!==row.legacyDate.slice(2,4)||
          !Number.isSafeInteger(l.amendment)||l.amendment!==Number(m[4])||
          !sha(l.originalSha256)||!sha(l.transactionLineSha256)||
          !Number.isInteger(l.page)||l.page<1||l.page>200||
          !Number.isInteger(l.transactionLine)||l.transactionLine<1||l.transactionLine>10000) throw Error('FINANCE_REFERENCE_LOCATOR');
      const u = new URL(l.sourceUrl);
      const params = {do:'viewPDF',year:m[2],type:'pcc',period:m[3],se:'0',regnum:m[1],amend:m[4]};
      const allowed = new Set([...Object.keys(params),'downloadpdf']);
      if (u.origin!=='https://cfb.mn.gov'||u.pathname!=='/rptViewer/Main.php'||u.username||u.password||u.hash||
          new Set(u.searchParams.keys()).size!==[...u.searchParams.keys()].length||
          [...u.searchParams.keys()].some(k=>!allowed.has(k))||
          Object.entries(params).some(([k,v])=>u.searchParams.get(k)!==v)||
          (u.searchParams.has('downloadpdf')&&u.searchParams.get('downloadpdf')!=='false')) throw Error('FINANCE_REFERENCE_SOURCE');
      const priorDigest = versions.get(l.reportVersionId);
      if (priorDigest!==undefined&&priorDigest!==l.originalSha256) throw Error('FINANCE_REFERENCE_VERSION_CONFLICT');
      versions.set(l.reportVersionId,l.originalSha256);
      const family = l.reportVersionId.split(':').slice(0,-1).join(':');
      add(families,family,l.reportVersionId);
      add(rowFamilies,family,l.reportVersionId);
      const physicalKey = key([l.originalSha256,l.page,l.transactionLine]);
      add(rowVersions,l.reportVersionId,physicalKey);
      const prior = physical.get(physicalKey);
      if (prior) {
        if (prior.rowKey!==row.legacyRowKey||prior.lineSha!==l.transactionLineSha256) throw Error('FINANCE_REFERENCE_PHYSICAL_CONFLICT');
        prior.versions.add(l.reportVersionId); prior.references++;
      } else {
        physical.set(physicalKey,{rowKey:row.legacyRowKey,lineSha:l.transactionLineSha256,versions:new Set([l.reportVersionId]),references:1});
      }
    }
    if (rowFamilies.size>1) crossPeriodKeys.push(row.legacyRowKey);
    if ([...rowFamilies.values()].some(x=>x.size>1)) crossAmendmentKeys.push(row.legacyRowKey);
    if ([...rowVersions.values()].some(x=>x.size>1)) ambiguousWithinVersionKeys.push(row.legacyRowKey);
  }
  const sameEconomicsKeyGroups = [...tuples.values()].filter(s=>s.size>1).map(s=>[...s].sort());
  const sharedPhysicalGroups = [...physical.entries()].filter(([,v])=>v.references>1).map(([physicalKey,v])=>({
    physicalKey,legacyRowKey:v.rowKey,reportVersionIds:[...v.versions].sort(),references:v.references
  }));
  return {
    historicalKeys:keys.size,locatedKeys:keys.size-missingKeys.length,missingKeys:missingKeys.sort(),
    referenceCount,distinctPhysicalLocations:physical.size,redundantPhysicalReferences:referenceCount-physical.size,
    distinctReportVersions:versions.size,distinctReportFamilies:families.size,
    multiAmendmentFamilies:[...families.values()].filter(s=>s.size>1).length,
    repeatedKeys:repeatedKeys.sort(),crossPeriodKeys:crossPeriodKeys.sort(),crossAmendmentKeys:crossAmendmentKeys.sort(),
    ambiguousWithinVersionKeys:ambiguousWithinVersionKeys.sort(),sameEconomicsKeyGroups,sharedPhysicalGroups,
    // A later amendment not among these refs may remove or correct a row.
    // No version is selected, no repeated economics tuple is collapsed.
    authoritativeAmendmentSelected:false,verifiedTransactions:0,visualCertifications:0,
    servingEligible:false,canonicalWriteAllowed:false,positionInferenceAllowed:false,modelWeight:0
  };
}
