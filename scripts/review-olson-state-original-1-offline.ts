// Independent offline check for #1767. No archive connection, SQL, application
// imports or display rows. Only the fixed mapping can enter the batch review.
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import type mapping from '../docs/evaluation/source-proof/2027-olson-state-original-1-review-20261212.json';

type Pin = (typeof mapping.additionalPins)[number];
type Blob = {mediaType:string; bytes:Buffer};
type Pair = {receipt:Blob; original:Blob};
const hash = (b:Buffer) => createHash('sha256').update(b).digest('hex');
const runId = '49050494583:1', day = '2026-12-12', batch = 'state-original-1';
const ledgerType = 'application/vnd.votepredict.2027-preseason-archive-event+json';
const receiptType = 'application/vnd.votepredict.2027-preseason-state-original-review+json';
const rosterSha256 = '3b062058cbe77d2ff6caad8719a65535ad75849d48e0c627c9b460ef48df17bd';

function exactBlob(blob:Blob, type:string, sha:string, max:number) {
  return blob?.mediaType === type && Buffer.isBuffer(blob.bytes) &&
    blob.bytes.length > 0 && blob.bytes.length <= max && hash(blob.bytes) === sha;
}

// A byte checker for a supplied pin, including synthetic tests. It cannot
// grant approval. Batch review below retrieves every pin from the fixed proof.
export function matchesStatePair(pin:Pin, pair:Pair):boolean {
  try {
    if (!exactBlob(pair.receipt, receiptType, pin.receipt, 131072) ||
        !exactBlob(pair.original, 'application/pdf', pin.bodySha256, 2097152) ||
        pair.original.bytes.length !== pin.bodyBytes ||
        !pair.original.bytes.subarray(0,5).equals(Buffer.from('%PDF-'))) return false;
    const value = JSON.parse(pair.receipt.bytes.toString('utf8'));
    const observedAt = value.observedAt;
    if (typeof observedAt !== 'string' || new Date(observedAt).toISOString() !== observedAt ||
        observedAt < '2026-12-12T06:00:00.000Z' || observedAt >= '2026-12-13T06:00:00.000Z') return false;
    return isDeepStrictEqual(value, {
      schemaVersion:'2027-state-original-review-v1', ownerIssue:1697, rosterSha256,
      sourceUrl:pin.target.sourceUrl, sourceKind:'michigan_house_journal_pdf',
      target:pin.target, batch, runId, observedAt, bodySha256:pin.bodySha256, bodyBytes:pin.bodyBytes,
      discoveryRunId:'47573315938', locatedNamedChoiceCandidates:pin.floor.length,
      unresolvedChoicesOrRolls:0, rawBodyRetained:true, reviewRequired:true,
      servingEligible:false, canonicalWriteAllowed:false, modelWeight:0
    });
  } catch { return false; }
}

export function matchesStateLedger(events:readonly Blob[]) {
  return events.length === 2 &&
    exactBlob(events[0], ledgerType, '70c30eeaf0de42ef0173f3eb3d8a56cab5c1131576f35fbc296adb0368bfd6fc', 131072) &&
    exactBlob(events[1], ledgerType, '7220c0b665511c9f11ab92e9c170cb201d3e3c5cd1a293b11e90b02600c7dfbb', 131072);
}

export function reviewOfflineOlsonStateBatch(proof:Buffer, events:readonly Blob[], pairs:readonly Pair[]) {
  const held = {state:'held', floor:0, committeeReportOnly:0, displayApproved:false} as const;
  try {
    if (!Buffer.isBuffer(proof) || proof.length > 131072 ||
        createHash('sha1').update('blob '+proof.length+'\0').update(proof).digest('hex') !==
        '6cdfc9036fbc146fad01f5c99b26be4038c19b36') return held;
    const m:typeof mapping = JSON.parse(proof.toString('utf8'));
    if (m.lrlId !== '15701' || m.runId !== runId || m.batch !== batch || m.asOfChicago !== day ||
        m.activationAllowed !== false || m.displayApproved !== false || m.offlineReviewOnly !== true ||
        m.servingEligible !== false || m.canonicalWriteAllowed !== false || m.modelWeight !== 0 ||
        !matchesStateLedger(events)) return held;
    // The exact content hashes bind the entire two events, including the
    // 29-target batch summary. Partial failure or a prior run cannot qualify.
    const pins = m.additionalPins;
    if (pins.length !== 14 || pairs.length !== pins.length) return held;
    const byReceipt = new Map(pins.map(pin => [pin.receipt, pin]));
    const keys = new Set<string>();
    let floor = 0, committeeReportOnly = 0;
    for (const pair of pairs) {
      if (!Buffer.isBuffer(pair.receipt.bytes) || pair.receipt.bytes.length > 131072) return held;
      const id = hash(pair.receipt.bytes), pin = byReceipt.get(id);
      if (!pin || pin.target.kind !== 'mi' || pin.sourceRunId !== '47573315938' ||
          pin.candidates !== pin.floor.length || pin.held !== 0 || pin.nonchoice.length !== 0 ||
          !matchesStatePair(pin,pair)) return held;
      byReceipt.delete(id);
      for (const key of [...pin.floor,...pin.committee]) keys.add(key);
      floor += pin.floor.length;
      committeeReportOnly += pin.committee.length;
    }
    if (byReceipt.size || keys.size !== 474 || floor !== 463 || committeeReportOnly !== 11) return held;
    return {state:'offline-only', floor, committeeReportOnly, displayApproved:false} as const;
  } catch { return held; }
}
