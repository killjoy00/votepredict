import { createHash } from 'node:crypto';
import { simulateChamber, type PassageRule } from '@/forecasting/chamber';
import { brierScore, logLoss, binaryAccuracy, expectedCalibrationError } from './metrics';

export const PARTY_ONLY_PROSPECTIVE_VERSION='party-only-prospective-v1' as const;
type Counts={yes:number;total:number};
type ManifestInput={membershipId:string;serving:{party:string;global:Counts;partyHistory?:Counts|null}};
type Manifest={schemaVersion:string;asOf:string;passageRule:PassageRule;modelConfig:{modelVersion:string};modelInputs:ManifestInput[]};
const digest=(s:string)=>createHash('sha256').update(s).digest('hex');
function rate(counts:Counts|undefined|null):number|undefined {
  if(counts==null)return undefined;
  if(!Number.isSafeInteger(counts.yes)||!Number.isSafeInteger(counts.total)||counts.yes<0||counts.total<counts.yes)throw Error('Invalid sealed party counts');
  return counts.total===0?undefined:counts.yes/counts.total;
}

export function capturePartyOnlyComparator(input:{revisionId:string;manifestJson:string;manifestSha256:string;membershipIds:readonly string[];capturedAt:string}) {
  if(digest(input.manifestJson)!==input.manifestSha256)throw Error('Manifest digest mismatch');
  const manifest=JSON.parse(input.manifestJson) as Manifest;
  if(manifest.schemaVersion!=='forecast-input-manifest-v1'||manifest.modelConfig?.modelVersion!=='member-eb-v1.2-decay180')throw Error('Wrong sealed manifest scope');
  if(!Number.isFinite(Date.parse(input.capturedAt))||!Number.isFinite(Date.parse(manifest.asOf))||Date.parse(input.capturedAt)<Date.parse(manifest.asOf))throw Error('Invalid capture clock');
  const ids=new Set(input.membershipIds);
  if(!input.revisionId||ids.size===0||ids.size!==input.membershipIds.length||manifest.modelInputs.length!==ids.size)throw Error('Membership denominator mismatch');
  const partyRates=new Map<string,number>();
  let global:Counts|undefined;
  const members=manifest.modelInputs.map(({membershipId,serving})=>{
    if(!ids.delete(membershipId)||!serving.party.trim())throw Error('Duplicate or unexpected membership');
    const fallback=rate(serving.global)??0.5;
    if(global&&(global.yes!==serving.global.yes||global.total!==serving.global.total))throw Error('Inconsistent chamber support');
    global=serving.global;
    const probability=rate(serving.partyHistory)??fallback;
    if(partyRates.has(serving.party)&&partyRates.get(serving.party)!==probability)throw Error('Inconsistent party support');
    partyRates.set(serving.party,probability);
    return {membershipId,party:serving.party,probability,partyHistory:serving.partyHistory??null,global:serving.global};
  }).sort((a,b)=>a.membershipId.localeCompare(b.membershipId));
  if(ids.size)throw Error('Membership denominator mismatch');
  const simulation=simulateChamber(members.map(m=>m.probability),manifest.passageRule);
  const payload={schemaVersion:PARTY_ONLY_PROSPECTIVE_VERSION,revisionId:input.revisionId,manifestSha256:input.manifestSha256,
    forecastAsOf:manifest.asOf,capturedAt:input.capturedAt,outcomeUseAtCapture:'none' as const,servesTraffic:false as const,
    passageRule:manifest.passageRule,members,expectedYes:simulation.expectedYes,passageProbability:simulation.passageProbability};
  return {...payload,sha256:digest(JSON.stringify(payload))};
}
export type PartyOnlyComparatorReceipt=ReturnType<typeof capturePartyOnlyComparator>;

// Caller supplies the already selected Quick/Evidence paired member rows for
// this same revision and official roll call; never expand or repair that cohort.
export function scorePartyOnlyComparator(receipt:PartyOnlyComparatorReceipt,input:{revisionId:string;occurredOn:string;actualPassed:boolean;actualYes:number;pairs:readonly {membershipId:string;outcome:0|1}[]}) {
  const {sha256,...payload}=receipt;
  if(digest(JSON.stringify(payload))!==sha256||receipt.schemaVersion!==PARTY_ONLY_PROSPECTIVE_VERSION||receipt.revisionId!==input.revisionId)throw Error('Comparator receipt lineage mismatch');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(input.occurredOn)||new Date(receipt.capturedAt).toISOString().slice(0,10)>=input.occurredOn||new Date(receipt.forecastAsOf).toISOString().slice(0,10)>=input.occurredOn)throw Error('Comparator was not captured strictly before vote date');
  const byId=new Map(receipt.members.map(m=>[m.membershipId,m]));
  const seen=new Set<string>();
  const byParty=new Map<string,{probability:number;outcome:0|1}[]>();
  const pairs=input.pairs.map(pair=>{
    const member=byId.get(pair.membershipId);
    if(!member||seen.has(pair.membershipId)||![0,1].includes(pair.outcome))throw Error('Invalid paired outcome identity');
    seen.add(pair.membershipId);
    const scored={probability:member.probability,outcome:pair.outcome};
    const party=byParty.get(member.party)??[];party.push(scored);byParty.set(member.party,party);
    return scored;
  });
  if(!pairs.length)throw Error('No paired outcomes');
  return {memberOutcomes:pairs.length,brier:brierScore(pairs),logLoss:logLoss(pairs),accuracy:binaryAccuracy(pairs),expectedCalibrationError:expectedCalibrationError(pairs),
    byParty:[...byParty.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([party,rows])=>({party,memberOutcomes:rows.length,brier:brierScore(rows),logLoss:logLoss(rows),accuracy:binaryAccuracy(rows),expectedCalibrationError:expectedCalibrationError(rows)})),
    passageBrier:(receipt.passageProbability-Number(input.actualPassed))**2,
    passageAccuracy:Number((receipt.passageProbability>=0.5)===input.actualPassed),
    yesAbsoluteError:Math.abs(receipt.expectedYes-input.actualYes)};
}
