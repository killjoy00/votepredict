import {isDeepStrictEqual} from 'node:util';
import audit from '../../docs/evaluation/source-proof/2027-gambling-standalone-closeout-20261207.json';
import hf3 from '../../docs/evaluation/source-proof/2027-mn-hf3-package-bridge-20261213.json';
import type {MinnesotaPairedVote} from './preseason-minnesota-paired-reader';

// Reuse the existing #1696 crosswalk, never infer topic or action from bill
// number alone. It is reference-only and not a second evidence store.
const pins=[...audit.crossAgentReconciliation.minnesota.crosswalk,...hf3.pins];
export type MinnesotaGamblingDecision={decision:MinnesotaPairedVote;reference:string|null;classification:'direct'|'package'|'sportsShared'|'procedure_only';topics:string[];qualification:string};
export function selectMinnesotaHistoricalGamblingDecisions(id:string,votes:readonly MinnesotaPairedVote[]):MinnesotaGamblingDecision[]{
 const byKey=new Map<string,MinnesotaPairedVote>(),duplicates=new Set<string>();
 for(const v of votes){if(byKey.has(v.key))duplicates.add(v.key);byKey.set(v.key,v);}
 return pins.flatMap(p=>{
  if(p.lrlId!==id||duplicates.has(p.key))return [];
  const v=byKey.get(p.key);
  const literal='layoutSequenceSha256' in p;
  if(literal&&(!v||v.layoutBlock!==p.layoutBlock||v.priorSemantic!==p.priorSemantic))return [];
  const contextDigest=literal?p.layoutSequenceSha256:p.journalContextSha256;
  if(!v||v.publisherDate!==p.date||v.choice!==p.choice||v.yeas!==p.tally[0]||v.nays!==p.tally[1]||v.question!==p.question||v.outcome!==p.outcome||v.namedDigest!==p.namedListSha256||v.contextDigest!==contextDigest||!isDeepStrictEqual(v.printedPages,[p.locator.firstPrintedPage,p.locator.lastPrintedPage])||v.page!==p.locator.detailPage||v.detail.bodySha!==p.detailSource.sha256||v.detail.sourceUrl!==p.detailSource.url||v.detail.bytes!==p.detailSource.bytes||v.journal.bodySha!==p.journalSource.sha256||v.journal.sourceUrl!==p.journalSource.url||v.journal.bytes!==p.journalSource.bytes)return [];
  const classification=p.disposition;
  if(classification!=='direct'&&classification!=='package'&&classification!=='sportsShared'&&classification!=='procedure_only')return [];
  return [{decision:v,reference:p.reference,classification,topics:p.topics,qualification:p.qualification}];
 });
}
