import test from 'node:test';
import assert from 'node:assert/strict';
import {exactScope,fetchExact,splitInlineHeading,assessExact} from '../scripts/probe-2027-minnesota-approved-two-pdfs.mjs';
const url='https://www.house.mn.gov/cco/journals/2021-22/J0422045.pdf',n=3027360;
const pdf=Buffer.alloc(n);pdf.write('%PDF-');
const budget=()=>({bytes:0,requests:0});
function response({body=pdf,headers={},status=200,actualUrl=url,redirected=false}={}){
 const r=new Response(body,{status,headers:{'content-type':'application/pdf','content-length':String(n),...headers}});
 Object.defineProperty(r,'url',{value:actualUrl});
 Object.defineProperty(r,'redirected',{value:redirected});
 return r;
}
test('exact frozen 22-key scope, two routes and seven detail bodies',()=>{
 const q=exactScope();assert.deepEqual(q.map(x=>x.targets.length),[13,9]);
 assert.equal(new Set(q.flatMap(x=>x.targets.map(t=>t.key))).size,22);
 assert.equal(new Set(q.flatMap(x=>x.targets.map(t=>t.detail.url))).size,7);
 assert.deepEqual(q.map(x=>x.spec.cap),[3027360,2129843]);
 assert.equal(q.reduce((a,x)=>a+x.spec.cap,0),5157203);
});
test('only approved PDF URL and exact identity response accepted',async()=>{
 let b=budget();const got=await fetchExact(url,b,async(u,opt)=>{assert.equal(u,url);assert.equal(opt.redirect,'error');assert.equal(opt.credentials,'omit');assert.equal(opt.headers['accept-encoding'],'identity');return response()});
 assert.equal(got.bytes,n);assert.equal(b.bytes,n);assert.equal(b.requests,1);assert.match(got.sha256,/^[a-f0-9]{64}$/);
 for(const u of [url+'?x=1',url.replace('.pdf','.htm'),url.replace('www.house','house'),url.replace('0422045','0423046')]){
  await assert.rejects(fetchExact(u,budget(),()=>{throw Error('unexpected fetch')}),/SOURCE_OR_BUDGET_SCOPE/);
 }
 for(const opts of [{actualUrl:url+'?x=1'},{redirected:true},{status:206},{headers:{'content-encoding':'gzip'}},{headers:{'content-type':'text/html'}},{headers:{'content-length':String(n+1)}},{headers:{'content-length':''}}]){
  await assert.rejects(fetchExact(url,budget(),async()=>response(opts)),/HTTP_IDENTITY_LENGTH_DRIFT/);
 }
 await assert.rejects(fetchExact(url,{bytes:5988457-n+1,requests:0},()=>{throw Error('unexpected fetch')}),/SOURCE_OR_BUDGET_SCOPE/);
 await assert.rejects(fetchExact(url,{bytes:0,requests:9},()=>{throw Error('unexpected fetch')}),/SOURCE_OR_BUDGET_SCOPE/);
});
test('actual body drift, stream overrun and non-PDF bytes fail closed',async()=>{
 await assert.rejects(fetchExact(url,budget(),async()=>response({body:pdf.subarray(0,n-1)})),/BODY_LENGTH_DRIFT/);
 await assert.rejects(fetchExact(url,budget(),async()=>response({body:Buffer.concat([pdf,Buffer.of(0)])})),/STREAM_CAP/);
 const wrong=Buffer.alloc(n);await assert.rejects(fetchExact(url,budget(),async()=>response({body:wrong})),/PDF_MAGIC/);
 const detail='https://www.house.mn.gov/Votes/Details?SessionKey=257&BillNumber=SF0970';
 await assert.rejects(fetchExact(detail,budget(),async()=>response({body:Buffer.alloc(200022),actualUrl:detail,headers:{'content-type':'text/html','content-length':'200022'}})),/DETAIL_HASH_DRIFT/);
});
test('scope-local layout split is exact, not a generic parser relaxation',()=>{
 const b={page:44,s:'The question was taken on the Green amendment and the roll was called. There were 62 yeas and 69 nays as follows: Those who voted in the affirmative were:'};
 assert.equal(splitInlineHeading(b).length,2);assert.equal(splitInlineHeading({...b,s:b.s+' Green'}),null);assert.equal(splitInlineHeading({...b,s:b.s.replace('62','100')}),null);
});
test('exact full roster, page, bill, choice, semantic kind and competitors all gate review',()=>{
 const t={lrlId:'15496',eventKey:'257:HF1952:2021-04-16:5348:1',bill:'HF1952',detailPage:'5348',yeas:70,nays:64,choice:'nay'};
 const panel={description:'H.F. NO. 1952 CALENDAR FOR THE DAY Passage',amendment:'',canonicalRosterSha256:'roster'};
 const x={bill:t.bill,firstPrintedPage:5348,lastPrintedPage:5348,question:'The question was taken on the passage of the bill and the roll was called.',outcome:'The bill was passed and its title agreed to.',yeas:70,nays:64,choices:{15496:'nay'},canonicalRosterSha256:'roster'};
 assert.equal(assessExact(t,panel,[x],[]).status,'EXACT_ROSTER_CONTEXT_REVIEW_CANDIDATE');
 for(const bad of [{bill:'HF1953'},{canonicalRosterSha256:'other'},{firstPrintedPage:5347,lastPrintedPage:5347},{choices:{15496:'yea'}},{question:'The question was taken on the Green amendment and the roll was called.'}])assert.notEqual(assessExact(t,panel,[{...x,...bad}],[]).status,'EXACT_ROSTER_CONTEXT_REVIEW_CANDIDATE');
 assert.notEqual(assessExact(t,panel,[x,x],[]).status,'EXACT_ROSTER_CONTEXT_REVIEW_CANDIDATE');
 assert.notEqual(assessExact(t,panel,[x],[{...t,eventKey:'other',journalPage:'5348'}]).status,'EXACT_ROSTER_CONTEXT_REVIEW_CANDIDATE');
});
