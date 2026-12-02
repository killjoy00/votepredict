import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {districtOriginalPlan,districtOriginalRun,verifyDistrictExport,verifyDistrictReviewParity,DISTRICT_ORIGINALS,DISTRICT_ORIGINAL_MARKER} from '../src/operations/2027-district-original-retention.js';
const read=(p:string)=>readFileSync('docs/evaluation/source-proof/'+p,'utf8');
const raw=read('2027-preseason-roster-20261126.json'),cp=read('2027-preseason-district-context-20261127.json');
test('retention plan pins two exact official exports, 198 reviewed tallies and three recount holds',()=>{
  const p=districtOriginalPlan(raw,cp);
  assert.equal(p.checkpoint.rows.length,201);
  assert.equal(p.checkpoint.rows.filter(x=>x.status==='reported_tally').length,198);
  assert.equal(p.checkpoint.sources.length,2);
  assert.throws(()=>districtOriginalPlan(raw+' ',cp));
  const bad=JSON.parse(cp);bad.sources[0].sha256='f'.repeat(64);
  assert.throws(()=>districtOriginalPlan(raw,JSON.stringify(bad)));
  const changed=JSON.parse(cp);changed.rows.find((x:any)=>x.status==='held').reason='accepted';
  assert.throws(()=>districtOriginalPlan(raw,JSON.stringify(changed)));
  assert.throws(()=>verifyDistrictReviewParity(p,{rows:[],receipt:{} as any},{rows:[],receipt:{} as any}));
});
test('same-size substituted source and nonofficial source both fail the byte gate',()=>{
  const now=new Date('2026-12-02T15:00:00Z');
  const fake={sourceUrl:DISTRICT_ORIGINALS.house.sourceUrl,raw:Buffer.alloc(DISTRICT_ORIGINALS.house.byteLength,32),fetchedAt:now.toISOString()};
  assert.throws(()=>verifyDistrictExport('house',fake,now),/bytes_hold/);
  assert.throws(()=>verifyDistrictExport('house',{...fake,sourceUrl:'https://example.org/file'},now),/bytes_hold/);
});
test('district original gate cannot run before Dec2, on PR, retry, or unmarked main',()=>{
  const sha='a'.repeat(40);
  const env={GITHUB_REPOSITORY:'killjoy00/votepredict',GITHUB_EVENT_NAME:'push',GITHUB_REF:'refs/heads/main',GITHUB_WORKFLOW_REF:'killjoy00/votepredict/.github/workflows/2027-district-original-retention.yml@refs/heads/main',DISTRICT_ORIGINAL_CI_VERIFIED:'true',GITHUB_RUN_ATTEMPT:'1',GITHUB_SHA:sha,GITHUB_RUN_ID:'123'};
  const event={repository:{full_name:env.GITHUB_REPOSITORY,default_branch:'main'},head_commit:{id:sha,message:'Reviewed retention\n\n'+DISTRICT_ORIGINAL_MARKER},after:sha};
  const good=new Date('2026-12-02T06:00:00Z');
  assert.equal(districtOriginalRun(env,event,good).day,'2026-12-02');
  assert.throws(()=>districtOriginalRun(env,event,new Date('2026-12-02T05:59:59Z')));
  assert.throws(()=>districtOriginalRun({...env,GITHUB_EVENT_NAME:'pull_request'},event,good));
  assert.throws(()=>districtOriginalRun({...env,GITHUB_RUN_ATTEMPT:'2'},event,good));
  assert.throws(()=>districtOriginalRun(env,{...event,head_commit:{id:sha,message:'No marker'}},good));
  assert.throws(()=>districtOriginalRun(env,{...event,head_commit:{id:sha,message:DISTRICT_ORIGINAL_MARKER+'\n'+DISTRICT_ORIGINAL_MARKER}},good));
});
