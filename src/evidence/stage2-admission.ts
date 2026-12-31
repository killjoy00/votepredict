import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import type { PoolClient } from 'pg';
import { getMnStage1Wave20261230Index } from './minnesota-stage1-wave-20261230';
import { readVerifiedMinnesotaReceiptBridge } from './minnesota-unified-evidence';
import { isWaveReceipt, STAGE2_VINTAGE } from './stage2-receipts';
import { offlineTexasRecords, readVerifiedTexasMemberEvidence } from '../sources/texas/unified-evidence';
import { texasWaveMemberIds } from '../sources/texas/stage1-wave-20261230';
import {
  TEXAS_BILL_DOCUMENT_SHARD_FILES, texasHistoricalDocument,
  type RawBillTextRecord, type RawAnalysisOrFiscalNoteRecord,
} from '../sources/texas/bill-documents-stage2';
import { texasPacReceipts } from '../sources/texas/stored-research';

type State = 'us-mn' | 'us-tx';
type Entry = { subject: string; key: string; family: string; receipt: object };

function* memberRows(state: State): Generator<Entry> {
  if (state === 'us-mn') {
    const index = getMnStage1Wave20261230Index();
    const people = new Set([...index.committeeBallotsByLrl.keys(), ...index.committeeRolesByLrl.keys(),
      ...index.scorecardsByLrl.keys()]);
    for (const id of people) {
      for (const receipt of readVerifiedMinnesotaReceiptBridge(id)) {
        if (isWaveReceipt(receipt.key)) yield { subject: 'lrl:' + id, key: receipt.key, family: receipt.family, receipt };
      }
    }
    return;
  }
  for (const id of texasWaveMemberIds()) {
    const subject = 'tx-lrl:' + id;
    const dossier = readVerifiedTexasMemberEvidence(subject);
    if (!dossier || dossier.target.lrlId !== id) throw new Error('Unverified Texas person ' + subject);
    // Printed floor ledger already has its own admission. Keep supplements separately keyed.
    const rows = offlineTexasRecords(dossier, new Set(['floor_vote']), null, undefined, { includeDerivedUnanimous: true });
    for (const r of rows) {
      if (isWaveReceipt(r.key)) yield { subject, key: r.key, family: r.family, receipt: { ...r, seatId: null } };
    }
    for (const receipt of texasPacReceipts(id, null)) {
      yield { subject, key: receipt.key, family: receipt.family, receipt };
    }
  }
}

// Process one verified shard at a time without warming the application caches.
function* billRows(): Generator<Entry> {
  for (const file of TEXAS_BILL_DOCUMENT_SHARD_FILES.filter(s => s.endsWith('.json'))) {
    const manifest = JSON.parse(readFileSync('data/texas/' + file, 'utf8')) as {
      jurisdiction: string; shards: { path: string; sha256: string; sessions: string[] }[];
    };
    for (const shard of manifest.shards) {
      if (manifest.jurisdiction !== 'us-tx' ||
          !TEXAS_BILL_DOCUMENT_SHARD_FILES.some(s => 'data/texas/' + s === shard.path)) throw new Error('Unknown Texas shard');
      const bytes = readFileSync(shard.path);
      if (createHash('sha256').update(bytes).digest('hex') !== shard.sha256) throw new Error('Shard drift ' + shard.path);
      const { records } = JSON.parse(gunzipSync(bytes).toString('utf8')) as {
        records: (RawBillTextRecord | RawAnalysisOrFiscalNoteRecord)[];
      };
      for (const raw of records) {
        if (!shard.sessions.includes(raw.session)) throw new Error('Texas session mismatch');
        const receipt = texasHistoricalDocument(raw);
        yield { subject: 'tx-bill:' + raw.session + ':' + raw.billIdentifier,
          key: raw.sourceUrl, family: 'docType' in raw ? raw.docType : 'bill_text', receipt };
      }
    }
  }
}

// Caller owns the transaction. Immutable, state-specific snapshot. Replays must agree
// with every existing payload, even when insertion would otherwise be a no-op.
export async function admitStage2Receipts(db: PoolClient, state: State, scope: 'members' | 'bills') {
  if (!((state === 'us-mn' || state === 'us-tx') && scope === 'members') &&
      !(state === 'us-tx' && scope === 'bills')) throw new RangeError('Invalid state or scope');
  let inserted = 0;
  let checked = 0;
  let batch: Entry[] = [];
  async function flush() {
    const args = [state, STAGE2_VINTAGE, JSON.stringify(batch)];
    const incoming = 'jsonb_to_recordset($3) AS x(subject text, key text, family text, receipt jsonb)';
    const write = await db.query(
      `INSERT INTO public.stage2_receipts(jurisdiction,vintage,subject,receipt_key,family,usable_after,receipt)
       SELECT $1,$2,subject,key,family,(receipt->>'usableAfter')::timestamptz,receipt FROM ${incoming}
       ON CONFLICT DO NOTHING`, args);
    if (write.rowCount !== batch.length) {
      // Look up each primary key before comparing potentially large bill texts.
      // Avoid hashing every stored document as part of a many-column join.
      const conflict = await db.query(
        `SELECT 1 FROM ${incoming}
          WHERE (SELECT s.family = x.family AND s.receipt = x.receipt
                   FROM public.stage2_receipts s
                  WHERE s.jurisdiction=$1 AND s.vintage=$2
                    AND s.subject=x.subject AND s.receipt_key=x.key) IS NOT TRUE
          LIMIT 1`, args);
      if (conflict.rowCount) throw new Error('Conflicting Stage 2 receipt');
    }
    checked += batch.length;
    inserted += write.rowCount ?? 0;
    batch = [];
  }
  for (const row of scope === 'members' ? memberRows(state) : billRows()) {
    batch.push(row);
    if (batch.length >= (scope === 'members' ? 1000 : 200)) await flush();
  }
  if (batch.length) await flush();
  const result = await db.query(
    `SELECT count(*)::int AS n FROM public.stage2_receipts WHERE jurisdiction=$1 AND vintage=$2
      AND (subject LIKE 'tx-bill:%') = $3`, [state, STAGE2_VINTAGE, scope === 'bills']);
  const expected = scope === 'bills' ? 132337 : state === 'us-mn' ? 34422 : 175556;
  if (result.rows[0].n !== checked || checked !== expected) {
    throw new Error(`${state} ${scope} expected ${expected}, read ${checked}, persisted ${result.rows[0].n}`);
  }
  return { checked, inserted };
}
