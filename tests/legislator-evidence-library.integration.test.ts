import test from 'node:test';
import assert from 'node:assert/strict';
import { Pool } from 'pg';
import { EVIDENCE_COUNT_SQL, EVIDENCE_FACETS_SQL, EVIDENCE_PAGE_SQL, evidenceSqlParams, libraryFilters, summarizeEvidenceFacets, type EvidenceFacet, type LibraryEvidence } from '../src/legislators/evidence-library.js';

const integrationUrl = process.env.VOTEPREDICT_INTEGRATION_DATABASE_URL;
test('library SQL is member-scoped and distinguishes old records, literal search and source dates', { skip: !integrationUrl }, async () => {
  if (!['localhost', '127.0.0.1'].includes(new URL(integrationUrl!).hostname)) throw new Error('Requires disposable local PostgreSQL');
  const pool = new Pool({ connectionString: integrationUrl, max: 1 });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    async function id(sql: string, args: unknown[]) {
      return (await client.query<{ id: string }>(sql,args)).rows[0].id;
    }
    const jurisdiction = await id("INSERT INTO jurisdictions (slug,name,country_code) VALUES ($1,'Synthetic','US') RETURNING id", ['evidence-library-' + process.pid + '-' + Date.now()]);
    const session = await id("INSERT INTO legislative_sessions (jurisdiction_id,slug,name) VALUES ($1,'test','Synthetic term') RETURNING id",[jurisdiction]);
    const house = await id("INSERT INTO chambers (jurisdiction_id,slug,name,kind) VALUES ($1,'house','House','lower') RETURNING id",[jurisdiction]);
    async function member(n: string) {
      const legislator = await id("INSERT INTO legislators (jurisdiction_id,external_key,name,normalized_name) VALUES ($1,$2,$2,$2) RETURNING id",[jurisdiction,n]);
      const membership = await id("INSERT INTO memberships (session_id,chamber_id,legislator_id,district,party,title) VALUES ($1,$2,$3,$4,'DFL','Member') RETURNING id",[session,house,legislator,n]);
      return { legislator,membership };
    }
    const subject = await member('subject');
    const other = await member('other');
    const source = await id("INSERT INTO source_documents (jurisdiction_id,source_kind,source_url,content_sha256,fetched_at) VALUES ($1,'campaign_website',$2,'synthetic','2025-05-02T01:00:00Z') RETURNING id",[jurisdiction,'https://example.org/' + jurisdiction]);
    async function evidence(membership: string | null, claim: string, published: string | null) {
      return id("INSERT INTO evidence_items (source_document_id,membership_id,evidence_kind,claim,published_at,source_quality,relevance,freshness,extraction_method) VALUES ($1,$2,'related_statement',$3,$4,'member_primary','medium','unknown','synthetic') RETURNING id",[source,membership,claim,published]);
    }
    const old = await evidence(subject.membership,'Old 100%_ claim','2025-04-02T03:00:00Z');
    const current = await evidence(subject.membership,'New 100%_ claim',null);
    await evidence(other.membership,'Another member 100%_ claim',null);
    await evidence(null,'Unlinked 100%_ claim',null);
    await client.query("INSERT INTO evidence_relationships (from_evidence_id,to_evidence_id,relation_kind) VALUES ($1,$2,'supersedes')",[current,old]);
    // A mismatched source must neither appear nor mark a real record as superseded.
    const foreign = await id("INSERT INTO jurisdictions(slug,name,country_code) VALUES ($1,'Foreign','US') RETURNING id", ['other-'+jurisdiction]);
    const invalid = await id("INSERT INTO source_documents (jurisdiction_id,source_kind,source_url,content_sha256,fetched_at) VALUES ($1,'campaign_website',$2,'foreign',now()) RETURNING id",[foreign,'https://example.org/'+foreign]);
    const bad = await evidence(subject.membership,'Foreign 100%_ claim',null);
    await client.query('UPDATE evidence_items SET source_document_id=$1 WHERE id=$2',[invalid,bad]);
    await client.query("INSERT INTO evidence_relationships (from_evidence_id,to_evidence_id,relation_kind) VALUES ($1,$2,'supersedes')",[bad,current]);
    const facets = (await client.query<EvidenceFacet>(EVIDENCE_FACETS_SQL,[subject.legislator])).rows;
    const summary = summarizeEvidenceFacets(facets);
    assert.equal(summary.current,1);
    assert.equal(summary.superseded,1);
    async function search(params: Record<string,string>) {
      const args = evidenceSqlParams(subject.legislator,libraryFilters(params,facets));
      const count = (await client.query<{total:number}>(EVIDENCE_COUNT_SQL,args)).rows[0].total;
      const rows = (await client.query<LibraryEvidence>(EVIDENCE_PAGE_SQL,[...args,24,0])).rows;
      assert.equal(count,rows.length);
      return rows;
    }
    const active = await search({});
    assert.equal(active.length,1);
    assert.equal(active[0].id,current);
    assert.equal(active[0].published_utc,null);
    assert.equal(active[0].fetched_utc,'2025-05-02 01:00:00');
    const history = await search({status:'superseded'});
    assert.equal(history[0].id,old);
    assert.equal(history[0].published_utc,'2025-04-02 03:00:00');
    assert.equal(history[0].superseded,true);
    assert.equal((await search({status:'all',q:'100%_'})).length,2);
    assert.equal((await search({status:'all',q:'100ab'})).length,0);
    assert.equal((await search({kind:'fact'})).length,0);
  } finally {
    await client.query('ROLLBACK');
    client.release();
    await pool.end();
  }
});
