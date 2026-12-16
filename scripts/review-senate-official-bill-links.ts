/** No network or database access. Replays exact locally supplied original files only. */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  indexSenateOfficialBillLinkReceipt, querySenateOfficialBillLinks, replaySenateOfficialBillLinksFromLayout,
  verifySenateBillLinkSourceBytes, type SenateBillLinkQuery,
} from '../src/operations/senate-official-bill-link-review.js';

const opts = new Map<string,string>();
for (let i=2;i<process.argv.length;i+=2) {
  const k=process.argv[i],v=process.argv[i+1];
  if (!['--bill','--date','--amendment','--disposition','--original-dir'].includes(k) || !v || v.startsWith('--') || opts.has(k)) {
    throw Error('Usage: review-senate-official-bill-links [--bill HF/SF number] [--date YYYY-MM-DD] [--amendment ID] [--disposition adopted/rejected] [--original-dir path]');
  }
  opts.set(k,v);
}
const receipt = JSON.parse(readFileSync(new URL('../data/evaluation/senate-2026-null-bill-official-candidates-20261216.json',import.meta.url),'utf8'));
const index = indexSenateOfficialBillLinkReceipt(receipt);
const query = {
  bill:opts.get('--bill'),date:opts.get('--date'),amendment:opts.get('--amendment'),disposition:opts.get('--disposition'),
} as SenateBillLinkQuery;
const selected=querySenateOfficialBillLinks(index,query);
const originalDir = opts.get('--original-dir');
if (!originalDir) {
  process.stdout.write(JSON.stringify({ observedDate:index.observedDate,coverage:index.coverage,selected:selected.length,records:selected },null,2)+'\n');
} else {
  const receipts = [];
  for (const date of [...new Set(selected.map(r=>r.date))]) {
    const sameOriginal = selected.filter(r=>r.date===date);
    const source = sameOriginal[0].source;
    const path = new URL(source.url).pathname.split('/').at(-1)!;
    const bytes = readFileSync(join(originalDir,path));
    verifySenateBillLinkSourceBytes(source,bytes);
    // Pass those exact checked bytes via stdin, not an independently reopened filesystem path.
    const layout = execFileSync('pdftotext',['-layout','-','-'],{input:bytes,encoding:'utf8',maxBuffer:50_000_000,timeout:30000});
    receipts.push(...replaySenateOfficialBillLinksFromLayout(layout,sameOriginal).map(row=>({ ...row, originalBytesVerified:true })));
  }
  process.stdout.write(JSON.stringify({observedDate:index.observedDate,verified:receipts.length,
    matchedNamedChoices:receipts.reduce((n,r)=>n+r.preservedNamedChoices,0),receipts},null,2)+'\n');
}
