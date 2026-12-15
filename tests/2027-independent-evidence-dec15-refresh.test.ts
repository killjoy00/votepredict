import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const root='docs/evaluation/source-proof/';
const load=(name:string)=>JSON.parse(readFileSync(root+name,'utf8'));
const matrix=load('2027-independent-evidence-reconciled-matrix-20261215.json');
const fresh=load('2027-independent-evidence-primary-refresh-20261215.json');
const prior=load('2027-independent-evidence-coverage-20261207.json');
const roster=load('2027-preseason-roster-20261126.json');
const replay=load('2027-gambling-research-replay-20261214.json');
const ford=load('2027-gambling-blaine-ford-candidate-20261214.json');
const owner=load('2027-gambling-seifert-owner-reviewed-video-20261215.json');
type Row=typeof matrix.rows[number];
const gitBlob=(path:string)=>{const b=readFileSync(path);return createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');};
test('December 15 audit retains exact source pins and reconciles all 201 projected rows',()=>{
 for(const key of ['prior','fresh','roster','replay','ford','owner']){const p=matrix.pins[key];assert.equal(gitBlob(p.path),p.blob,key);}
 assert.equal(matrix.decision,'BLOCKED');assert.equal(matrix.rows.length,201);assert.equal(new Set(matrix.rows.map((x:Row)=>x.id)).size,201);assert.equal(new Set(matrix.rows.map((x:Row)=>x.seat)).size,201);
 assert.equal(fresh.snapshot.read_only,'on');assert.equal(fresh.snapshot.isolation,'repeatable read');assert.equal(fresh.snapshot.replica,false);assert.equal(fresh.mismatchCount,0);
 const byId=(list:any[],key:string)=>new Map(list.map(x=>[String(x[key]),x]));
 const p=byId(prior.rows,'id'),f=byId(fresh.rows,'id'),r=byId(roster.members,'lrlId'),g=byId(replay.members,'id');
 assert.equal(p.size,201);assert.equal(f.size,201);assert.equal(r.size,201);assert.equal(g.size,201);
 for(const row of matrix.rows){const old=p.get(row.id),actual=f.get(row.id),seat=r.get(row.id),gambling=g.get(row.id);assert.ok(old&&actual&&seat&&gambling);
  for(const x of [old,actual,seat,gambling]){assert.equal(row.seat,x.seat);assert.equal(row.party,x.party);}
  assert.equal(actual.finance_integrity,true);assert.equal(actual.finance_lineage_hash,true);assert.equal(actual.finance_arithmetic,true);assert.equal(actual.finance_timing,true);
  assert.equal(row.finance.original,old.original);assert.equal(row.finance.review,old.review);assert.equal(row.finance.v2,old.v2);
  assert.equal(row.policy.boundReviews,actual.policy_bound);assert.equal(row.priorVoteRows,actual.prior_votes);assert.equal(row.priorVoteRows,old.prior_votes);
  assert.equal(actual.vote_rows,actual.prior_votes);assert.equal(actual.missing_vote_source_rows,0);assert.equal(actual.out_of_term_vote_rows,0);
  const ft=new Set(ford.records.filter((x:any)=>x.category==='direct').flatMap((x:any)=>x.topics));
  const codes=Object.fromEntries(replay.topics.map((topic:string,i:number)=>[topic,row.id===ford.member.lrlId&&ft.has(topic)?'R':gambling.cells[i]]));
  assert.deepEqual(row.gambling.topicCodes,codes);assert.equal(Object.keys(codes).length,13);assert.equal(row.gambling.presentPosition,'unknown');assert.equal(row.gambling.productionAdmissionVerified,false);assert.equal(row.servingChange,false);
  assert.equal(row.gambling.direct,Object.values(codes).filter(c=>c==='R'||c==='D').length);
  assert.equal(row.gambling.ownerReviewedAdditionalTopic,row.id===owner.member.lrlId?'charitable':null);
 }
 assert.equal(matrix.rows.filter((x:Row)=>x.governmentInventory?.screened).length,51);assert.equal(matrix.rows.filter((x:Row)=>x.cohort==='returning'&&x.priorVoteRows>0).length,150);
 assert.equal(matrix.rows.reduce((n:number,x:Row)=>n+x.policy.boundReviews,0),81);
 assert.equal(matrix.rows.reduce((n:number,x:Row)=>n+x.gambling.direct,0),797);
 assert.equal(matrix.rows.filter((x:Row)=>x.gambling.direct>0).length,164);
 assert.equal(matrix.rows.filter((x:Row)=>x.gambling.ownerReviewedAdditionalTopic).length,1);
 assert.equal(matrix.archiveReadback.sources,21);assert.equal(matrix.archiveReadback.bytes,71149167);
});
