import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {Pool} from 'pg';
import {educationReviewTargets,readEducationOriginal} from '../src/legislators/preseason-education-original.js';
import {ROSTER_SHA} from '../src/legislators/preseason-preview.js';
const url=process.env.VOTEPREDICT_INTEGRATION_DATABASE_URL;
test('education original reader handles actual PostgreSQL bytea and refuses ambiguous receipt',{skip:!url},async()=>{
  if(!['localhost','127.0.0.1'].includes(new URL(url!).hostname))throw Error('Requires disposable local PostgreSQL');
  const pool=new Pool({connectionString:url,max:1});
  const client=await pool.connect();
  try{
    // A session-local table shadows the public table for the complete test.
    // No permanent fixtures, no database cleanup or backend termination.
    await client.query('CREATE TEMP TABLE evidence_content_blobs (sha256 text PRIMARY KEY, body bytea NOT NULL, media_type text NOT NULL)');
    const hash=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
    const store=async(body:Buffer,media:string)=>{const sha=hash(body);await client.query('INSERT INTO evidence_content_blobs VALUES ($1,$2,$3)',[sha,body,media]);return sha;};
    const json=(value:unknown,media:string)=>store(Buffer.from(JSON.stringify(value)),media);
    const [target,missing]=educationReviewTargets();
    const raw=Buffer.concat([Buffer.from('%PDF-1.7\n'),Buffer.alloc(400,255)]);
    const bodySha=await store(raw,'application/pdf');
    await store(Buffer.from([255,254,0,128,15]),'application/octet-stream');
    const receipt={schemaVersion:'2027-preseason-source-review-v1',session:'2027-2028',runId:'12345:1',rosterSha256:ROSTER_SHA,lrlId:target.lrlId,seat:target.seat,sourceUrl:target.sourceUrl,sourceKind:'published_education_questionnaire_pdf',publisher:'Education Minnesota',observedAt:'2026-11-30T15:14:00.000Z',bodySha256:bodySha,bodyBytes:raw.length,claimedPublicationAt:null,identityNameMentioned:true,rawBodyRetained:true,reviewRequired:true,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0};
    const receiptType='application/vnd.votepredict.2027-preseason-source-review+json';
    const eventType='application/vnd.votepredict.2027-preseason-archive-event+json';
    const start={schemaVersion:'2027-preseason-archive-event-v1',runId:receipt.runId,day:'2026-11-30',batch:target.batch,state:'started',auth:'existing-protected-neon-role-switch'};
    const receiptSha=await json(receipt,receiptType);
    await json(start,eventType);
    // Reuse the same checked-out session for the read-only transaction.
    const reader={connect:async()=>({query:client.query.bind(client),release:()=>{}})} as unknown as Parameters<typeof readEducationOriginal>[0];
    assert.equal(await readEducationOriginal(reader,target.lrlId),undefined);
    await json({schemaVersion:start.schemaVersion,runId:start.runId,day:start.day,batch:start.batch,state:'completed',summary:{batch:target.batch,targets:16,attempted:16,membersObserved:16,rawBodiesRetained:16,previouslyArchived:0,failed:0,servingEvidenceCreated:0}},eventType);
    const result=await readEducationOriginal(reader,target.lrlId);
    assert.deepEqual(result?.pdf,raw);
    assert.equal(result?.sourceSha,bodySha);
    assert.equal(result?.receiptSha,receiptSha);
    assert.equal(await readEducationOriginal(reader,missing.lrlId),undefined);
    await json({...receipt,observedAt:'2026-11-30T15:15:00.000Z'},receiptType);
    assert.equal(await readEducationOriginal(reader,target.lrlId),undefined);
  }finally{client.release();await pool.end();}
});
