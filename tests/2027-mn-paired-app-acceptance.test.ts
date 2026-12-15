import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {projectMinnesotaPairedVotes,isMinnesotaPairedReceipt} from '../src/legislators/preseason-minnesota-paired-reader';
import {minnesotaPairedView} from '../src/legislators/preseason-minnesota-paired-view';
import {serveGovernmentOriginal} from '../src/legislators/preseason-government-original-response';
import {verifiedGovernmentBody} from '../src/legislators/preseason-government-original-access';

type Input=Parameters<typeof projectMinnesotaPairedVotes>[1];
const snapshot=JSON.parse(readFileSync('docs/evaluation/source-proof/2027-mn-retained-acceptance-batch9-actual-20261214.json','utf8')) as {results:{rows:Input}[]};
const votes=(id:string)=>projectMinnesotaPairedVotes(id,snapshot.results[6].rows.filter(r=>'key' in r&&typeof r.key==='string'&&r.key.startsWith(id+':')) as unknown as Input).votes;
test('paired profile search, named-choice filter and pagination cover the exact accepted rows without duplicates',()=>{
 for(const [id,total] of [['15393',845],['15496',1015],['15524',437]] as const){
  const rows=votes(id),first=minnesotaPairedView(rows,'','all',1);
  assert.equal(first.matchedCount,total);assert.equal(first.rows.length,25);assert.equal(first.first,1);assert.equal(first.last,25);
  assert.equal(first.pages,Math.ceil(total/25));
  const all=Array.from({length:first.pages},(_,i)=>minnesotaPairedView(rows,'','all',i+1).rows).flat();
  assert.deepEqual(all.map(x=>x.key),rows.map(x=>x.key));assert.equal(new Set(all.map(x=>x.key)).size,total);
  const last=minnesotaPairedView(rows,'','all',9999);assert.equal(last.current,first.pages);assert.equal(last.last,total);assert.equal(last.rows.length,total-(first.pages-1)*25);
  for(const choice of ['yea','nay'] as const){
   const expected=rows.filter(x=>x.choice===choice);
   const filter=minnesotaPairedView(rows,'',choice,1);assert.equal(filter.matchedCount,expected.length);assert.deepEqual(filter.rows,expected.slice(0,25));
  }
  const needle=rows[0].bill;
  const result=minnesotaPairedView(rows,'  '+needle.toLowerCase()+'  ','all',1);
  assert.ok(result.rows.some(x=>x.key===rows[0].key));assert.ok(result.matchedCount>0);
  assert.deepEqual(minnesotaPairedView(rows,' impossible question 123456789 ','all',5),{matchedCount:0,pages:1,current:1,first:0,last:0,rows:[]});
  assert.equal(minnesotaPairedView(rows,'','all',-4).current,1);
 }
});
test('all existing paired download references are member-bound and the unique source denominator is 1051',()=>{
 const byMember=new Map(['15393','15496','15524'].map(id=>[id,new Set(votes(id).flatMap(v=>[v.detail.receiptSha,v.journal.receiptSha]))]));
 const all=new Set([...byMember.values()].flatMap(x=>[...x]));assert.equal(all.size,1051);
 assert.deepEqual([...byMember].map(([id,receipts])=>[id,receipts.size]),[['15393',412],['15496',634],['15524',283]]);
 for(const [id,receipts] of byMember){
  for(const receipt of all)assert.equal(isMinnesotaPairedReceipt(id,receipt),receipts.has(receipt));
  assert.equal(isMinnesotaPairedReceipt(id,'0'.repeat(64)),false);
 }
 assert.equal(isMinnesotaPairedReceipt('15701',[...all][0]),false);
});
const digest=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
const receiptSha='a'.repeat(64),params=()=>Promise.resolve({lrlId:'15393',receiptSha});
test('download response authorizes before params or database and propagates signed-out and non-owner denial',async()=>{
 for(const kind of ['signed-out','non-owner']){
  const denied=new Error(kind);let reads=0,paramsRead=0;
  const lazy={then(){paramsRead++;throw Error('params should not be read');}} as unknown as ReturnType<typeof params>;
  await assert.rejects(serveGovernmentOriginal(lazy,async()=>{throw denied},async()=>{reads++;return undefined}),e=>e===denied);
  assert.equal(reads,0);assert.equal(paramsRead,0);
 }
 const guard=readFileSync('src/lib/auth/guard.ts','utf8'),route=readFileSync('src/app/api/legislators/preseason/[lrlId]/government-original/[receiptSha]/route.ts','utf8');
 assert.match(guard,/if \(!user\) redirect\('\/auth\/sign-in'\)/);
 assert.match(guard,/userMatchesOwner\(user\)/);
 assert.match(guard,/redirect\('\/unauthorized'\)/);
 assert.match(route,/serveGovernmentOriginal\(params,requireOwner,/);
});
test('owner download returns unchanged verified bytes, inert attachment headers, and closed missing/error responses',async()=>{
 for(const [body,mediaType,extension] of [[Buffer.from('<html>synthetic fixture</html>'),'application/octet-stream','.html.txt'],[Buffer.from('%PDF-1.7\n'+'x'.repeat(350)),'application/pdf','.pdf']] as const){
  const selection={bodySha:digest(body),receiptSha,bytes:body.length,mediaType};
  const verified=verifiedGovernmentBody(selection,[{sha256:selection.bodySha,body,media_type:mediaType}]);assert.ok(verified);
  let authorized=false;
  const res=await serveGovernmentOriginal(params(),async()=>{authorized=true},async(id,sha)=>{assert.ok(authorized);assert.equal(id,'15393');assert.equal(sha,receiptSha);return {...selection,body:verified}});
  assert.equal(res.status,200);assert.deepEqual(Buffer.from(await res.arrayBuffer()),body);
  assert.equal(res.headers.get('content-type'),mediaType);assert.equal(res.headers.get('content-length'),String(body.length));assert.equal(res.headers.get('x-source-sha256'),selection.bodySha);assert.equal(res.headers.get('x-receipt-sha256'),receiptSha);
  assert.ok(res.headers.get('content-disposition')?.endsWith(extension+'"'));assert.equal(res.headers.get('cache-control'),'private, no-store, max-age=0');assert.equal(res.headers.get('x-content-type-options'),'nosniff');assert.equal(res.headers.get('content-security-policy'),"sandbox; default-src 'none'");
  assert.equal(verifiedGovernmentBody(selection,[{sha256:selection.bodySha,body:Buffer.alloc(body.length),media_type:mediaType}]),undefined);
 }
 for(const [expected,reader] of [[404,async()=>undefined],[503,async()=>{throw Error('private db detail')}]] as const){
  const res=await serveGovernmentOriginal(params(),async()=>{},reader);assert.equal(res.status,expected);assert.equal(res.headers.get('cache-control'),'private, no-store, max-age=0');assert.equal(res.headers.get('x-source-sha256'),null);assert.equal(res.headers.get('x-receipt-sha256'),null);assert.doesNotMatch(await res.text(),/private db detail/);
 }
});
