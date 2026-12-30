import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import path from 'node:path';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const SHA256_RE = /^[a-f0-9]{64}$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

test('Texas Stage 1 2021-2026 TEC outside spending manifest & gzipped shard pass provenance, identity, and non-double-counting invariants', () => {
  const manifest = JSON.parse(
    readFileSync(path.join(REPO_ROOT, 'data/texas/tec-outside-spending-manifest-20261230.json'), 'utf8'),
  ) as {
    schemaVersion: string;
    jurisdiction: string;
    cycles: string[];
    source: { url: string; archiveSha256: string; archiveBytes: number; supersededReportsExcluded: boolean };
    shard: { file: string; sha256: string; bytes: number };
    summary: {
      targetLegislatorsChecked: number;
      targetLegislatorsWithAnyOutsideActivity: number;
      seats90RWithAnyOutsideActivity: number;
      spacLinksMatched: number;
      singleCandidateSpacLinks: number;
      opposingSpacLinks: number;
      candidateNoticesMatched: number;
      pacPurposeDeclarationsMatched: number;
      pacPurposeOpposeMatched: number;
      directExpendituresMatched: number;
      directExpendituresMatchedDollars: number;
      directExpendituresOpposeDollars: number;
    };
  };

  assert.equal(manifest.schemaVersion, 'texas-stage1-tec-outside-spending-manifest-v1');
  assert.equal(manifest.jurisdiction, 'us-tx');
  assert.deepEqual(manifest.cycles, ['2021-2022', '2023-2024', '2025-2026']);
  assert.match(manifest.source.archiveSha256, SHA256_RE);
  assert.equal(manifest.source.supersededReportsExcluded, true);
  assert.ok(manifest.summary.targetLegislatorsChecked >= 290);
  assert.ok(manifest.summary.targetLegislatorsWithAnyOutsideActivity >= 270);
  assert.ok(manifest.summary.seats90RWithAnyOutsideActivity >= 160);
  assert.ok(manifest.summary.spacLinksMatched >= 25);
  assert.ok(manifest.summary.opposingSpacLinks >= 1);
  assert.ok(manifest.summary.candidateNoticesMatched >= 1800);
  assert.ok(manifest.summary.pacPurposeDeclarationsMatched >= 40000);
  assert.ok(manifest.summary.pacPurposeOpposeMatched >= 200);
  assert.ok(manifest.summary.directExpendituresMatched >= 400);
  assert.ok(manifest.summary.directExpendituresOpposeDollars > 5_000_000);

  const rawGz = readFileSync(path.join(REPO_ROOT, manifest.shard.file));
  assert.equal(rawGz.length, manifest.shard.bytes);
  assert.equal(createHash('sha256').update(rawGz).digest('hex'), manifest.shard.sha256);

  const doc = JSON.parse(gunzipSync(rawGz).toString('utf8')) as {
    evidenceSemantics: string;
    memberSummaries: Array<{ memberKey: string; evidenceSemantics: string }>;
    spacLinks: Array<{ spacFilerIdent: string; memberKey: string; position: string; singleCandidateSpac: boolean }>;
    candidateNotices: Array<{ recordKey: string; receivedOn: string | null; memberKey: string; position: string }>;
    pacPurposeDeclarations: Array<{ recordKey: string; receivedOn: string | null; memberKey: string; position: string }>;
    directExpenditures: Array<{
      recordKey: string;
      receivedOn: string | null;
      memberKey: string;
      position: string;
      amount: number;
      isDirectContribution: boolean;
    }>;
  };

  assert.equal(doc.evidenceSemantics, 'campaign_finance_context_never_legislator_stance');
  assert.equal(doc.memberSummaries.length, manifest.summary.targetLegislatorsChecked);
  assert.equal(doc.spacLinks.length, manifest.summary.spacLinksMatched);
  assert.equal(doc.candidateNotices.length, manifest.summary.candidateNoticesMatched);
  assert.equal(doc.pacPurposeDeclarations.length, manifest.summary.pacPurposeDeclarationsMatched);
  assert.equal(doc.directExpenditures.length, manifest.summary.directExpendituresMatched);

  // Every record key unique and dated inside 2021-2026
  const validPos = new Set(['SUPPORT', 'OPPOSE', 'ASSIST', 'UNSPECIFIED', 'UNKNOWN']);
  for (const list of [doc.candidateNotices, doc.pacPurposeDeclarations, doc.directExpenditures]) {
    const seen = new Set<string>();
    for (const r of list) {
      assert.ok(!seen.has(r.recordKey), `Duplicate recordKey ${r.recordKey}`);
      seen.add(r.recordKey);
      assert.ok(r.memberKey.length > 0);
      assert.ok(validPos.has(r.position), `Unexpected position ${r.position}`);
      if (r.receivedOn) {
        assert.match(r.receivedOn, ISO_DATE_RE);
        assert.ok(r.receivedOn >= '2021-01-01' && r.receivedOn <= '2026-12-31', `Out-of-window date ${r.receivedOn}`);
      }
    }
  }

  // Verify direct expenditure sum reconciles to manifest
  const sumDirect = Math.round(doc.directExpenditures.reduce((a, r) => a + r.amount, 0) * 100) / 100;
  assert.equal(sumDirect, manifest.summary.directExpendituresMatchedDollars);
});
