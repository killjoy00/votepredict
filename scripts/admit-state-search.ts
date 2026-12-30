import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { PoolClient } from 'pg';
import roster from '../data/texas/90r-elected-roster-20261225.json';
import prior from '../data/texas/source-review-20261229.json';
import index from '../data/texas/platform-search-20261229.json';
import cases from '../data/evidence/mn-projected-policy-checks-20261229.json';
import { isIncoming, previewRoster } from '../src/legislators/preseason-preview';
import { filterUnifiedMinnesotaEvidence, loadProjectedMinnesotaReceipts } from '../src/evidence/minnesota-unified-evidence';
import {
  filterUnifiedTexasEvidence, loadTexasUnifiedMemberEvidence, loadTexasProjectionRecords, readVerifiedTexasMemberEvidence,
  PLATFORM_PREFIX, PUBLICATION_PREFIX, TEXAS_SEARCH_AT, type UnifiedTexasEvidenceRecord,
} from '../src/sources/texas/unified-evidence';

import { loadQuickRuntimeUnifiedEvidencePage } from '../src/forecasting/runtime';
import { loadQuickShadowUnifiedEvidencePage } from '../src/forecasting/quick-evidence-shadow';
import { loadDeepRuntimeUnifiedEvidencePage } from '../src/forecasting/deep-runtime';

const vintage = '20261229-search';
const asOf = '2026-12-30T00:55:25Z';
const isNew = (r: UnifiedTexasEvidenceRecord) =>
  r.key.startsWith(PLATFORM_PREFIX) || r.key.startsWith(PUBLICATION_PREFIX);
const digest = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex');

function plan(){
  assert.equal(digest('data/texas/platform-search-20261229.json'),
    'c72a9a48e72b358846806c59dd9a0a8550ab04ba8a0162bfce31b71fa92ab566');
  assert.equal(digest('data/texas/source-review-20261229.json'),
    'dc5ae1e6389eacf40ea6dc00c4697f99d3250f536adc354aa50f965f45440931');
  const rows = [];
  const owners = new Set<string>();
  let websites = 0;
  for (const seat of roster.seats) {
    if (seat.vacant) continue;
    const key = seat.seatId;
    const dossier = readVerifiedTexasMemberEvidence(key,{asOf})!;
    if (dossier.records.some(r=>r.family==='website')) websites++;
    for (const receipt of dossier.records.filter(isNew)) {
      assert.equal(receipt.seatId,key);
      assert.equal(receipt.usableAfter,TEXAS_SEARCH_AT);
      assert(receipt.documentTerms?.length && !receipt.stance && !receipt.choice);
      assert(receipt.sourceUrl.startsWith('https://') && receipt.sourceSha256?.match(/^[a-f0-9]{64}$/));
      const existing = receipt.key.startsWith(PUBLICATION_PREFIX);
      if (existing) {
        const old=prior.publications.find(r=>PUBLICATION_PREFIX+r.ordinal===receipt.key)!;
        assert(old.seatId===key && old.owner===seat.electedMemberName && old.sourceSha256===receipt.sourceSha256);
        assert.equal(old.sourceUrl,receipt.sourceUrl);
      } else {
        const item=index.sources.find(r=>PLATFORM_PREFIX+key+':'+r.sha===receipt.key)!;
        assert(item.seatId===key && item.owner===seat.electedMemberName && item.bytes>0);
        assert(item.observed<TEXAS_SEARCH_AT && item.url===receipt.sourceUrl);
      }
      owners.add(key);
      rows.push({key, owner:seat.electedMemberName, receipt, existing});
    }
  }
  assert.deepEqual([websites,owners.size,rows.length,rows.filter(r=>r.existing).length],[177,78,124,106]);
  return JSON.stringify(rows);
}

async function put(db: PoolClient, records: string) {
  const seats=await db.query(`INSERT INTO projected_seats
    SELECT DISTINCT s.jurisdiction,$1,s.projected_key,s.seat,s.member_name,s.status,$3::timestamptz,s.roster_record
    FROM projected_seats s JOIN jsonb_to_recordset($2) r(key text,owner text)
    ON s.projected_key=r.key AND s.member_name=r.owner
    WHERE s.jurisdiction='us-tx' AND s.snapshot='20261228' AND s.status<>'vacant' AND s.observed_by<$3
    ON CONFLICT DO NOTHING`,[vintage,records,TEXAS_SEARCH_AT]);
  const items=await db.query(`INSERT INTO projected_receipts(jurisdiction,snapshot,projected_key,receipt,usable_after)
    SELECT 'us-tx',$1,key,r.receipt,(r.receipt->>'usableAfter')::timestamptz
    FROM jsonb_to_recordset($2) r(key text,receipt jsonb,existing boolean)
    WHERE NOT existing OR EXISTS (SELECT FROM projected_receipts old
      WHERE old.jurisdiction='us-tx' AND old.snapshot='20261229-publications' AND old.projected_key=r.key
        AND old.receipt_key=r.receipt->>'key' AND old.usable_after<(r.receipt->>'usableAfter')::timestamptz
        AND (old.receipt - 'usableAfter' - 'gamblingRelated')=
            (r.receipt - 'documentTerms' - 'usableAfter' - 'gamblingRelated'))
    ON CONFLICT DO NOTHING`,[vintage,records]);
  return [seats.rowCount,items.rowCount];
}

async function seed(db:PoolClient) {
  // Recreate the exact previous Texas readers only in the local rehearsal.
  await db.query("INSERT INTO jurisdictions(slug,name,country_code) VALUES ('us-tx','Texas','US'),('us-mn','Minnesota','US') ON CONFLICT DO NOTHING");
  await db.query(`INSERT INTO projected_seats SELECT 'us-tx',v,r->>'seatId',r->>'seatId',r->>'electedMemberName',
    'pending','2026-12-28',r FROM jsonb_array_elements($1::jsonb) r
    CROSS JOIN unnest(ARRAY['20261228','20261229-publications']) v WHERE r->>'electedMemberName' IS NOT NULL`,
    [JSON.stringify(roster.seats)]);
  for(const key of new Set(prior.publications.map(r=>r.seatId))){
    const before=readVerifiedTexasMemberEvidence(key,{asOf:TEXAS_SEARCH_AT})!.records.filter(isNew);
    await db.query(`INSERT INTO projected_receipts(jurisdiction,snapshot,projected_key,receipt,usable_after)
      SELECT 'us-tx','20261229-publications',$1,r,(r->>'usableAfter')::timestamptz FROM jsonb_array_elements($2) r`,
      [key,JSON.stringify(before)]);
  }
}

export async function verifySearch(db:PoolClient, rehearsal:boolean, log:(message:string)=>void) {
  const counts=await db.query(`SELECT count(*)::int n,count(distinct projected_key)::int seats,
    count(*) filter (where usable_after <> $2)::int wrong_clock FROM projected_receipts
    WHERE snapshot=$1 AND jurisdiction='us-tx'`,[vintage,TEXAS_SEARCH_AT]);
  assert.deepEqual(counts.rows[0],{n:124,seats:78,wrong_clock:0});
  const seen=new WeakSet<object>();
  const reader={query:async(sql:string,params:unknown[])=>{
    const result=await db.query(sql,params);
    for(const row of result.rows) if (row.receipt) seen.add(row.receipt);
    return result;
  }} as unknown as PoolClient;
  let verified=0, tx=0, mn=0, core=0, observations=0;
  for(const seat of roster.seats){
    if(seat.vacant)continue;
    const dossier=readVerifiedTexasMemberEvidence(seat.seatId,{asOf})!;
    const rows=await loadTexasProjectionRecords(reader,dossier,Date.parse(asOf));
    assert(rows.length);
    tx++;
    for(const r of rows) {
      if(!rehearsal || isNew(r))assert(seen.has(r));
      if(!isNew(r))continue;
      const match=filterUnifiedTexasEvidence(rows,{query:r.documentTerms![0],family:r.family,pageSize:100});
      assert(match.rows.some(i=>i.key===r.key));
      verified++;
    }
  }
  assert.deepEqual([tx,verified],[178,124]);
  log('texas_178_profiles_124_verified_search_results');
  if(rehearsal)return;
  const reviews=new Set<string>();
  const targets=new Map(cases.map(c=>[c.review,0]));
  for(const member of previewRoster()){
    const preview=await loadProjectedMinnesotaReceipts(reader,'lrl:'+member.lrlId,asOf);
    assert(preview && !('archiveUnavailable' in preview && preview.archiveUnavailable));
    const rows=preview.summary.recentRecords;
    assert(rows.length);
    mn++;
    for(const r of rows){
      if(!r.policyReview){assert(seen.has(r));core++;continue;}
      const p=r.policyReview;
      assert(!p.servingEligible && !p.canonicalWriteAllowed && p.modelWeight===0 && !r.choice && !r.stance);
      assert(r.lrlId===member.lrlId && Date.parse(r.usableAfter!)<Date.parse(asOf));
      assert(filterUnifiedMinnesotaEvidence(rows,{query:r.label.slice(0,95),pageSize:100}).rows.some(v=>v.key===r.key));
      const work=cases.find(c=>c.review===p.reviewSha);
      if(work){
        assert(work.lrlId===member.lrlId && work.body===r.sourceSha256);
        targets.set(work.review,targets.get(work.review)!+1);
      }
      reviews.add(p.reviewSha);
      observations++;
    }
  }
  const covered=cases.filter(c=>targets.get(c.review)===c.entries);
  log('minnesota_'+mn+'_members_'+core+'_core_'+reviews.size+'_reviews_'+observations+'_entries_'+covered.length+'_worklist_reviews');
  assert.deepEqual([mn,core,reviews.size,observations,covered.length],[201,5907,81,384,26]);
}

// Verify the same pages that feed the profile search and API. Only the
// read-only evidence accessors are called, never any forecast executor.
async function comparePages(db:PoolClient, rehearsal:boolean, log:(message:string)=>void) {
  const readPages=[loadQuickRuntimeUnifiedEvidencePage,loadQuickShadowUnifiedEvidencePage,loadDeepRuntimeUnifiedEvidencePage];
  let mn=0,tx=0;
  if (!rehearsal) {
    for(const m of previewRoster().filter(isIncoming)){
      const projectedKey='lrl:'+m.lrlId;
      const profile=await loadProjectedMinnesotaReceipts(db,projectedKey,asOf);
      const rows=profile!.summary.recentRecords;
      assert(rows.some(r=>r.policyReview));
      const api=filterUnifiedMinnesotaEvidence(rows,{pageSize:100});
      for(const read of readPages) {
        const page=await read({jurisdiction:'us-mn',projectedKey,asOf,limit:100},db);
        assert.equal(page.servesProbabilityWeights,false);
        assert.equal(page.total,api.total);
        assert.deepEqual(page.items,api.rows);
      }
      mn++;
    }
    assert.equal(mn,51);
  }
  for(const projectedKey of new Set(index.sources.map(x=>x.seatId))){
    const profile=await loadTexasUnifiedMemberEvidence(db,{identifier:projectedKey,asOf});
    const api=filterUnifiedTexasEvidence(profile!.records,{pageSize:100});
    assert(api.rows.some(r=>r.key.startsWith(PLATFORM_PREFIX)));
    for(const read of readPages){
      const page=await read({jurisdiction:'us-tx',projectedKey,asOf,limit:100},db);
      assert.equal(page.servesProbabilityWeights,false);
      assert.equal(page.total,api.total);
      assert.deepEqual(page.items,api.rows);
    }
    tx++;
  }
  assert.equal(tx,17);
  log('parity_'+tx+'_tx_'+mn+'_mn_profiles_api_quick_shadow_deep');
}

export async function admitSearch(db:PoolClient,rehearsal:boolean,head:()=>Promise<void>,ledger:()=>Promise<void>,
  baseline:()=>Promise<unknown>,log:(message:string)=>void){
  const records=plan();
  await db.query("BEGIN; SET LOCAL lock_timeout='3s'; SET LOCAL statement_timeout='120s'; SET LOCAL TIME ZONE 'UTC'");
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended('stage12-20261229-search',0))");
  assert.equal((await db.query("SELECT current_database() db")).rows[0].db,'votepredict');
  await ledger();
  if(rehearsal)await seed(db);
  const before=await baseline();
  log('check_previous_sources');
  const inserted=await put(db,records);
  assert.deepEqual(inserted,inserted[0]?[78,124]:[0,0]);
  assert.deepEqual(await put(db,records),[0,0]);
  const verify=async()=>{
    await ledger();
    await verifySearch(db,rehearsal,log);
    assert.deepEqual(await baseline(),before);
  };
  log('verify_projection_readers');
  await verify();
  if(rehearsal){
    await comparePages(db,true,log);
    await db.query('ROLLBACK');
    assert.equal((await db.query('SELECT FROM projected_receipts WHERE snapshot=$1',[vintage])).rowCount,0);
    log('rehearsal_rollback_verified');
    return;
  }
  await head();
  await db.query('COMMIT');
  log('committed');
  await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; SET LOCAL statement_timeout='120s'; SET LOCAL TIME ZONE 'UTC'");
  await verify();
  await comparePages(db,false,log);
  await db.query('ROLLBACK');
  log('verified_search_readback');
}
