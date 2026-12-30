import test from 'node:test';
import assert from 'node:assert/strict';
import mn from '../data/evidence/mn-roll-publication-20261229.json';
import journals from '../data/evidence/mn-daily-journal-availability.json';
import tx from '../data/texas/source-review-20261229.json';
import txSupplement from '../data/texas/source-review-supplement-20261230.json';
import search from '../data/texas/platform-search-20261229.json';
import {
  filterUnifiedTexasEvidence,
  PLATFORM_PREFIX,
  PUBLICATION_PREFIX,
  PUBLICATION_SUPPLEMENT_PREFIX,
  readVerifiedTexasMemberEvidence,
  TEXAS_REVIEW_SUPPLEMENT_AT,
  TEXAS_REVIEWED_AT,
  TEXAS_SEARCH_AT,
} from '../src/sources/texas/unified-evidence';

test('Minnesota historical proofs keep exact journal authorities and archive capture clocks',()=>{
  assert.equal(new Set(mn.map(r=>r.key)).size,240);
  for (const r of mn){
    const p=r.proof;
    assert(r.day<p.publicBy.slice(0,10));
    assert.match(p.sha,/^[a-f0-9]{64}$/);
    if (p.type==='house_journal'){
      const doc=journals.documents.find(d=>d.url===p.url)!;
      assert.equal(doc.day,p.day);
      assert.equal(doc.chamber,r.chamber);
      assert.equal(doc.session,r.session);
      assert.equal(doc.sha,p.sha);
      assert(doc.publicBy<=p.publicBy);
      assert((doc.rolls as readonly string[]).includes(p.page+':'+r.y+':'+r.n));
      continue;
    }
    assert.equal(p.url.replace('/journals//','/journals/'),
      'https://web.archive.org/web/'+p.publicBy.replace(/\D/g,'')+'id_/'+(p.originalUrl??r.url));
    if (p.type==='archived_minutes') {
      assert.equal(p.sha,r.sha);
      assert.match(r.source,/^senate_committee_minutes/);
    } else {
      const doc=journals.documents.find(d=>d.url===p.originalUrl)!;
      assert.equal(doc.sha,p.currentSha);
      assert.equal(doc.day,r.day);
      assert(p.publicBy<doc.publicBy);
      assert.match(p.blockHash!,/^[a-f0-9]{64}$/);
    }
  }
});

test('Texas reviewed publications respect person, seat, observation and non-inference boundaries',()=>{
  assert.equal(tx.decisions.length,634);
  const seats=new Set(tx.publications.map(x=>x.seatId));
  assert.equal(seats.size,69);
  for(const seat of seats){
    const read=(asOf:string)=>readVerifiedTexasMemberEvidence(seat,{asOf})!.records.filter(x=>x.key.startsWith(PUBLICATION_PREFIX));
    assert.equal(read(TEXAS_REVIEWED_AT).length,0);
    const records=read('2026-12-29T20:00:00Z');
    const own=tx.publications.filter(p=>p.seatId===seat);
    assert.equal(records.length,own.length);
    for(const r of records){
      const source=own.find(p=>r.key===PUBLICATION_PREFIX+p.ordinal)!;
      assert.equal(r.seatId,seat);
      assert.equal(r.sourceSha256,source.sourceSha256);
      assert.equal(r.sourceUrl,source.sourceUrl);
      assert(r.usableAfter!>=source.observed);
      assert.equal(r.stance,null);
      assert.equal(r.choice,null);
      assert.equal(r.sessionSlug,null);
    }
  }
});

test('Texas search version respects equality, prior publications, seat and document identity',()=>{
  const keys=new Set([...search.sources,...tx.publications].map(p=>p.seatId));
  const snapshots=['2026-12-29T22:28:49.999Z',TEXAS_SEARCH_AT,'2026-12-29T22:28:50.001Z'];
  let existing=0, platforms=0;
  const targets=new Set<string>();
  for(const key of keys){
    const [before,at,after]=snapshots.map(asOf=>readVerifiedTexasMemberEvidence(key,{asOf})!.records
      .filter(r=>r.key.startsWith(PUBLICATION_PREFIX)||r.key.startsWith(PLATFORM_PREFIX)));
    assert.deepEqual(before,at);
    assert(at.every(r=>r.key.startsWith(PUBLICATION_PREFIX) && !r.documentTerms));
    assert.equal(new Set(after.map(r=>r.key)).size,after.length);
    for(const r of after){
      assert.equal(r.seatId,key);
      assert.equal(r.stance,null);
      assert.equal(r.choice,null);
      assert.equal(r.usableAfter,TEXAS_SEARCH_AT);
      assert(r.documentTerms?.length);
      if(r.key.startsWith(PLATFORM_PREFIX)){
        const original=search.sources.find(p=>p.sha===r.sourceSha256)!;
        assert.equal(original.seatId,key);
        assert.equal(r.sourceUrl,original.url);
        assert.equal(r.family,original.kind==='Campaign website'?'website':'scorecard_questionnaire');
        assert.equal(r.excerpt,original.summary);
        targets.add(key);
        platforms++;
      }else{
        const old=at.find(v=>v.key===r.key)!;
        assert.equal(old.sourceSha256,r.sourceSha256);
        assert.equal(old.sourceUrl,r.sourceUrl);
        existing++;
      }
      for(const query of r.documentTerms)assert(filterUnifiedTexasEvidence(after,{query,pageSize:100}).rows.includes(r));
    }
  }
  assert.deepEqual([existing,platforms,targets.size],[106,18,17]);
  const current=readVerifiedTexasMemberEvidence('TX-H-150')!.records.filter(r=>r.key.startsWith(PLATFORM_PREFIX));
  assert.equal(current.length,1);
  assert.equal(current[0].family,'scorecard_questionnaire');
  assert.equal(filterUnifiedTexasEvidence(current,{query:'single-payer'}).total,1);
});

test('Texas additive review-queue supplement respects strict cutoff gating, searchability, and vacant-seat isolation', () => {
  assert.equal(txSupplement.publications.length, 3);
  assert.equal(txSupplement.auditSummary.totalQueueItemsProbed, 215);
  assert.equal(txSupplement.auditSummary.paywallOrCaptchaBypasses, 0);

  const preCutoffs = ['2026-12-30T00:55:25Z', TEXAS_REVIEW_SUPPLEMENT_AT];
  const postCutoff = '2026-12-30T05:00:01Z';

  for (const [target, expectedOrdinal, expectedTerm] of [
    ['TX-H-001', 247, 'education savings accounts'],
    ['TX-H-070', 417, 'school choice'],
    ['tx-lrl:5895', 467, 'election integrity'],
  ] as const) {
    for (const asOf of preCutoffs) {
      const before = readVerifiedTexasMemberEvidence(target, { asOf })!.records.filter((r) =>
        r.key.startsWith(PUBLICATION_SUPPLEMENT_PREFIX),
      );
      assert.equal(before.length, 0, `${target} leaked supplement before ${TEXAS_REVIEW_SUPPLEMENT_AT}`);
    }
    const after = readVerifiedTexasMemberEvidence(target, { asOf: postCutoff })!.records.filter((r) =>
      r.key.startsWith(PUBLICATION_SUPPLEMENT_PREFIX),
    );
    assert.equal(after.length, 1);
    const rec = after[0];
    const src = txSupplement.publications.find((p) => p.ordinal === expectedOrdinal)!;
    assert.equal(rec.key, PUBLICATION_SUPPLEMENT_PREFIX + expectedOrdinal);
    assert.equal(rec.sourceSha256, src.sourceSha256);
    assert.equal(rec.sourceUrl, src.sourceUrl);
    assert.equal(rec.usableAfter, TEXAS_REVIEW_SUPPLEMENT_AT);
    assert.equal(rec.stance, null);
    assert.equal(rec.choice, null);
    assert.equal(rec.sessionSlug, null);
    assert.equal(filterUnifiedTexasEvidence(after, { query: expectedTerm }).total, 1);
  }

  // Former HD-93 member Nate Schatzline's recovered article (#467) must NEVER leak onto vacant TX-H-093
  const vacantHd93 = readVerifiedTexasMemberEvidence('TX-H-093', { asOf: postCutoff })!.records.filter((r) =>
    r.key.startsWith(PUBLICATION_SUPPLEMENT_PREFIX),
  );
  assert.equal(vacantHd93.length, 0);
});
