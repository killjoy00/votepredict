import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import { FOLLOWUP_VINTAGE, followupSnapshot, series } from './stage2-followup';

/**
 * Caller owns the transaction. Use canonical source documents and context items.
 * A roster projection is not a membership. The session/bill key survives an empty
 * database or a committee bill with no row in the historical floor-vote catalog.
 * This path does not change the protected 20261230 admission.
 */
export async function admitFollowup(db: PoolClient, state: 'us-mn' | 'us-tx') {
  const snapshot = followupSnapshot(state);
  const tag = series(state);
  let inserted = 0;
  const input = 'jsonb_to_recordset($2) AS x(id uuid, receipt jsonb, quality text, metadata jsonb)';
  // Texas amendment packets contain extracted PDF text and can span hundreds of pages.
  const batchSize = state === 'us-tx' ? 24 : 300;
  for (let i = 0; i < snapshot.length; i += batchSize) {
    const batch = snapshot.slice(i, i + batchSize).map((row) => {
      const hash = createHash('sha256')
        .update(tag + '|' + row.key)
        .digest('hex');
      const receipt = { ...row, contextSource: 'db' };
      const quality =
        row.family === 'questionnaire_scorecard' || row.family === 'scorecard_questionnaire'
          ? 'reputable_secondary'
          : state === 'us-tx' && !row.sessionSlug
            ? 'member_primary'
            : 'official';
      return {
        id: hash.slice(0, 32),
        receipt,
        quality,
        metadata: {
          evidenceSeriesKey: tag,
          ingestionKey: hash,
          subject: row.subject,
          contextOnly: true,
          modelWeight: 0,
          mechanicallyActionable: false,
          receipt,
        },
      };
    });
    const params = [state, JSON.stringify(batch)];
    await db.query(
      `INSERT INTO source_documents(jurisdiction_id,source_kind,source_url,content_sha256,fetched_at,http_status)
      SELECT j.id, 'stage2_' || (x.receipt->>'family'), x.receipt->>'sourceUrl', x.receipt->>'sourceSha256',
             (x.receipt->>'fetchedAtUtc')::timestamptz,
             CASE WHEN x.receipt->>'retrievedFrom' LIKE 'ftp://%' THEN NULL ELSE 200 END
        FROM ${input} JOIN jurisdictions j ON j.slug=$1
      ON CONFLICT (source_url,content_sha256) DO NOTHING`,
      params,
    );
    const write = await db.query(
      `INSERT INTO evidence_items
        (id, source_document_id, evidence_kind, claim, excerpt, source_quality, relevance, freshness,
         extraction_method, extraction_version, metadata)
      SELECT x.id,d.id,'context',x.receipt->>'label',x.receipt->>'excerpt',x.quality,'direct','unknown',
             'reviewed_source',$3,x.metadata
        FROM ${input} JOIN jurisdictions j ON j.slug=$1
        JOIN source_documents d ON d.jurisdiction_id=j.id AND d.source_url=x.receipt->>'sourceUrl'
          AND d.content_sha256=x.receipt->>'sourceSha256'
      ON CONFLICT (id) DO NOTHING`,
      [...params, FOLLOWUP_VINTAGE],
    );
    inserted += write.rowCount ?? 0;
    const verified = await db.query(
      `SELECT count(*)::int n FROM ${input}
      JOIN evidence_items e ON e.id=x.id AND e.metadata=x.metadata
      JOIN source_documents d ON d.id=e.source_document_id
      JOIN jurisdictions j ON j.id=d.jurisdiction_id AND j.slug=$1
      WHERE e.stance IS NULL AND e.membership_id IS NULL AND e.bill_id IS NULL
        AND e.published_at IS NULL AND e.evidence_kind='context' AND e.source_quality=x.quality
        AND e.claim=x.receipt->>'label' AND e.excerpt=x.receipt->>'excerpt'
        AND d.source_url=x.receipt->>'sourceUrl' AND d.content_sha256=x.receipt->>'sourceSha256'`,
      params,
    );
    if (verified.rows[0].n !== batch.length) throw Error('Conflicting follow-up evidence');
  }
  const count = await db.query(
    `SELECT count(*)::int n FROM evidence_items
    WHERE metadata ? 'evidenceSeriesKey' AND metadata->>'evidenceSeriesKey'=$1`,
    [tag],
  );
  if (!snapshot.length || count.rows[0].n !== snapshot.length) throw Error('Follow-up count drift');
  return { inserted, checked: snapshot.length };
}
