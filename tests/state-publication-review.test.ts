import test from 'node:test';
import assert from 'node:assert/strict';
import mn from '../data/evidence/mn-roll-publication-20261229.json';
import journals from '../data/evidence/mn-daily-journal-availability.json';
import tx from '../data/texas/source-review-20261229.json';
import { PUBLICATION_PREFIX, readVerifiedTexasMemberEvidence, TEXAS_REVIEWED_AT } from '../src/sources/texas/unified-evidence';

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
