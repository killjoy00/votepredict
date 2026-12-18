import test from 'node:test';
import assert from 'node:assert/strict';
import type {PoolClient} from 'pg';
import {bindMinnesotaSenateCommitteeParentInput} from '../src/forecasting/minnesota-senate-committee-parent-input';
import {prepareMinnesotaForecastInput,type MinnesotaInputObservation} from '../src/forecasting/minnesota-input-preview';

// Exact archived extraction snippets; bulletin context and printed motions were checked against original PDFs.
const fixture=[{"motion_text": "o assumed the role of Chair. Senator Abeler moved and explained the A3 Amendment. Senator Abeler withdrew the A3 Amendment. Committee members\u2019 questions and discussion continued. Senator Wiklund moved that Senate File 1402, as amended, be recommended to pass and be re-referred to the Committee on Taxes. -- 1 of 4 -- Senator Utke requested a roll call be taken on the final passage of Senate File 1402, as amended. The results of the roll call were as follows: AYES: Senator Wiklund, Senator Mann, Senator Boldon, Senator Kupec, Senator Port NAYS: Senator Utke, Senator Abeler, Senator Koran, Senator Lieske Absent: Senator Hoffman On a vote of 5 AYES, 4 NAYS, AND 1 ABSENT THE MOTION PREVAILED AND SENATE FILE 1402, AS AMENDED, WAS PASSED AND REFERRED TO THE COMMITTEE ON TAXES. Chair Boldon passed the gavel back to Senator Wiklund who assumed the role of Chair. AGENDA ITEM #2: Senate File 477 (B", "occurred_on": "2025-02-26", "source_url": "https://www.lrl.mn.gov/archive/minutes/senate/2025/health/20250226/Health_20250226_MINUTES.pdf", "content_sha256": "a186ce95ccbab5a997772aa2d1e390c71c32b23fda2d60e777d26513b6340c69"}, {"motion_text": "E MOTION PREVAILED AND THE A17 AMENDMENT WAS ADOPTED. Senator Abeler moved and explained the A43 Amendment. -- 2 of 5 -- Committee members\u2019 questions and discussion on the A43 amendment followed. Senator Abeler withdrew the A43 Amendment. Senator Utke moved and explained the A36 Amendment. Committee members\u2019 questions and discussion on the A36 amendment followed. Senator Utke requested a roll call on the A36 Amendment. The results of the roll call were as follows: AYES: Senator Utke, Senator Abeler, Senator Hoffman, Senator Koran, Senator Kupec, Senator Lieske NAYS: Senator Wiklund, Senator Mann, Senator Boldon, Senator Port On a vote of 6 AYES AND 4 NAYS, THE MOTION PREVAILED AND THE A36 AMENDMENT WAS ADOPTED. Senator Mann moved and explained the A32 Amendment. On a voice vote, THE MOTION PREVAILED AND THE A32 AMENDMENT WAS ADOPTED. Senator Mann moved and explained the A35 Amendment. On", "occurred_on": "2025-04-10", "source_url": "https://www.lrl.mn.gov/archive/minutes/senate/2025/health/20250410/Health_20250410_MINUTES.pdf", "content_sha256": "d8ccf2df9737f102e7ad3fe7869eff5f1dce266c05c5cd6628b267d1033a25db"}];
const target='15525';
const make=(i:number,choice:'yea'|'nay'):MinnesotaInputObservation=>({key:'vote:'+i,family:'other_legislative_vote',lrlId:target,proposalKey:null,
 source:{url:fixture[i].source_url,sha256:fixture[i].content_sha256,recordRef:'legacy-'+i},question:fixture[i].motion_text,
 excerpt:null,choice,usableAfter:'2026-12-18T00:56:00Z',hold:'identity_or_question_unproved'});
const input=fixture.map(r=>({event_day:r.occurred_on,question:r.motion_text}));
const client=(duplicated=false)=>({query:async()=>({rows:[
 {session:'2025-2026',bill:'SF1402',id:'bill-1402',createdAt:'2026-12-18T00:55:00Z'},
 {session:'2025-2026',bill:'SF2669',id:'bill-2669',createdAt:'2026-12-18T00:55:00Z'},
 ...(duplicated?[{session:'2025-2026',bill:'SF1402',id:'dup',createdAt:'2026-12-18T00:55:00Z'}]:[])
]})} as unknown as Pick<PoolClient,'query'>);

test('binds exact existing committee referral and amendment votes to different historical parents',async()=>{
 const rows=await bindMinnesotaSenateCommitteeParentInput(client(),target,[make(0,'yea'),make(1,'nay')],input);
 assert.deepEqual(rows.map(r=>r.key),['vote:0','vote:1']);
 assert.deepEqual(rows.map(r=>r.proposalKey),['bill-1402','bill-2669']);
 assert.match(rows[0].question??'',/re-refer/);
 assert.match(rows[1].question??'',/A36 amendment/);
 const request={billId:'unrelated',membershipId:'m',cutoff:'2026-12-18T00:57:00Z'};
 assert.equal((await prepareMinnesotaForecastInput(request,async()=>rows)).modelInput.observations.length,0);
 assert.equal((await prepareMinnesotaForecastInput({...request,cutoff:'2026-12-18T00:57:00.001Z'},async()=>rows)).modelInput.observations.length,2);
});
test('choice, PDF fingerprint, extracted motion or duplicate proposal cannot be used to relabel an event',async()=>{
 const bad=[make(0,'nay'),{...make(1,'nay'),source:{...make(1,'nay').source,sha256:'0'.repeat(64)}}];
 assert.deepEqual(await bindMinnesotaSenateCommitteeParentInput(client(),target,bad,input),bad);
 const good=[make(0,'yea'),make(1,'nay')];
 assert.deepEqual(await bindMinnesotaSenateCommitteeParentInput(client(true),target,good,input),good);
 assert.equal((await bindMinnesotaSenateCommitteeParentInput(client(),target,good,[{...input[0],question:input[0].question+' '},input[1]]))[0].proposalKey,null);
});
