import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const exact = Object.freeze([
  'https://www.house.mn.gov/cco/journals/2021-22/J0422045.htm',
  'https://www.house.mn.gov/cco/journals/2021-22/J0422045.pdf',
  'https://www.house.mn.gov/cco/journals/2021-22/J0504102.htm',
  'https://www.house.mn.gov/cco/journals/2021-22/J0504102.pdf',
]);
const packetPath='docs/evaluation/source-proof/2027-minnesota-residual-baseline-priority-handoff-20261211.json';
const safe={originalRetained:false,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0,activationAllowed:false,newStrongPromotion:false};
export function scope(packet){
  const p=packet.metadataOnlyProposal;
  assert.equal(packet.ownerIssue,1697);
  assert.equal(packet.summary.firstMetadataBatchKeys,22);
  assert.equal(packet.summary.firstMetadataBatchRoutes,2);
  assert.equal(p.state,'PROPOSED_NOT_EXECUTED');
  assert.equal(p.method,'HEAD only');
  assert.equal(p.maxRequests,4);
  assert.equal(p.bodyFetchAllowed,false);
  assert.equal(p.noRedirects,true);
  assert.equal(p.identityEncodingOnly,true);
  assert.deepEqual(p.exactUrls,exact);
  for(const [k,v] of Object.entries(safe))assert.equal(packet[k],v);
  const routes=packet.routes.slice(0,2);
  assert.deepEqual(routes.flatMap(x=>[x.journalHtmlUrl,...x.priorAttempts.map(y=>y.sourceUrl)]),exact);
  assert.deepEqual(routes.map(x=>x.rows.length),[13,9]);
  assert.equal(new Set(routes.flatMap(x=>x.rows.map(y=>y.key))).size,22);
  return [...exact];
}
export function validateHeaders(url,response){
  assert.ok(exact.includes(url),'ALLOWLIST');
  assert.equal(response.status,200,'STATUS');
  assert.equal(response.url,url,'IDENTITY');
  const type=response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  assert.equal(type,url.endsWith('.pdf')?'application/pdf':'text/html','MEDIA');
  const encoding=response.headers.get('content-encoding');
  assert.ok(encoding===null||encoding.toLowerCase()==='identity','ENCODING');
  const len=response.headers.get('content-length');
  assert.match(len??'',/^[1-9][0-9]*$/,'LENGTH');
  const n=Number(len);
  assert.ok(Number.isSafeInteger(n),'LENGTH');
  return {url,status:200,responseUrl:response.url,contentLength:n,contentType:type,contentEncoding:encoding,qualification:'HEAD metadata only; neither exact body fingerprint nor roster proof.',...safe};
}
export async function probe(packet,fetcher=fetch){
  const urls=scope(packet),rows=[];
  for(const u of urls){
    let response;
    try{
      response=await fetcher(u,{method:'HEAD',redirect:'manual',credentials:'omit',cache:'no-store',headers:{'user-agent':'VotePredict/2.0 bounded public metadata research','accept-encoding':'identity'},signal:AbortSignal.timeout(10000)});
      rows.push(validateHeaders(u,response));
    }catch(error){
      rows.push({url:u,status:'HOLD',reason:String(error?.message??error).slice(0,180),...safe});
    }finally{
      await response?.body?.cancel();
    }
  }
  return rows;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  assert.equal(process.env.GITHUB_REPOSITORY,'killjoy00/votepredict');
  assert.equal(process.env.GITHUB_EVENT_NAME,'push');
  assert.equal(process.env.GITHUB_REF,'refs/heads/evidence/1697-mn-source-verification-checkpoint');
  assert.equal(process.env.GITHUB_RUN_ATTEMPT,'1');
  assert.match(process.env.GITHUB_RUN_ID??'',/^\d+$/);
  for(const key of ['NEON_API_KEY','DATABASE_URL','NEON_DATABASE_URL','DATABASE_URL_UNPOOLED','VERCEL_TOKEN','GH_TOKEN'])assert.ok(!process.env[key],'KEYLESS_GATE');
  const packet=JSON.parse(readFileSync(packetPath,'utf8'));
  const rows=await probe(packet);
  for(const row of rows)console.log('MN_NEXT_HEAD '+JSON.stringify(row));
  console.log('MN_NEXT_HEAD_SUMMARY '+JSON.stringify({targets:22,requests:4,valid:rows.filter(x=>x.status===200).length,holds:rows.filter(x=>x.status!==200).length,bodyRequests:0,bodyBytes:0,...safe}));
  assert.equal(rows.length,4);
}
