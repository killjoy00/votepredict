/** Source-specific canonical replay hold: the legacy ingester deletes/reinserts
 * member rows and infers a prior bill for SR33. Keep raw reads available.
 * Only the protected exact-source correction may change these accepted rows. */
const reviewedPaths=new Set(['/journals/2023-2024/20240519119.pdf','/journals/2025-2026/20250423023.pdf']);
export function assertHistoricalJournalPersistenceAllowed(sourceUrl:string){
 const u=new URL(sourceUrl);
 if(u.protocol==='https:'&&['www.senate.mn','www.mnsenate.gov'].includes(u.hostname)&&reviewedPaths.has(u.pathname))throw Error('Reviewed gambling journal requires exact-source correction; legacy canonical replay held');
}
/** Do not regenerate the specific incorrectly attributed paper in legacy scans. */
export function isMisboundSr33Paper(sourceUrl:string,a:{billIdentifier:string;questionText:string;yeas:number|null;nays:number|null}){
 const u=new URL(sourceUrl);
 return u.protocol==='https:'&&['www.senate.mn','www.mnsenate.gov'].includes(u.hostname)&&u.pathname==='/journals/2025-2026/20250423023.pdf'&&a.billIdentifier==='SF3414'&&a.yeas===52&&a.nays===13&&/^The question was taken on the adoption of the resolution\./i.test(a.questionText);
}
