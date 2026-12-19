import assert from 'node:assert/strict';
import test from 'node:test';
import {previewRetainedMinnesotaInput} from '../src/forecasting/minnesota-input-corpus';
import receipts from '../src/forecasting/data/minnesota-sf1524-2003-house-rolls.json';

const verified='2026-12-19T03:34:00.000Z', after='2026-12-19T03:45:00.000Z';
const detail='https://www.house.mn.gov/votes/Details?BillNumber=SF1524&SessionKey=223';
function replay(lrlId:string,options:{cutoff?:string;wrongParent?:boolean;fromSource?:boolean;wrongBallot?:boolean}={}){
 const historical=receipts.map(r=>({
  id:r.code,kind:'other_legislative_vote',subtype:null,proposalKey:'historic-sf1524',question:'SECOND READING OF SENATE FILES',
  excerpt:null,choice:r.named.find(x=>x.lrlId===lrlId)?.choice,url:detail,sha:'1'.repeat(64),
  fetched:'2026-12-15T00:00:00Z',admitted:'2026-12-18T00:00:00Z',published:null,event_day:'2003-05-01',
 }));
 const query=async(sql:string,args?:unknown[])=>{
  if(sql.includes('SELECT l.id::text AS "legislatorId"'))return {rows:[
   {lrlId,legislatorId:'projection',identifier:'NEWBILL',sessionId:'later',sessionSlug:'2027-2028'}]};
  if(sql.includes('FROM member_votes mv JOIN memberships old'))return {rows:options.fromSource?[]:historical};
  if(sql.includes('SELECT b.id::text AS "billId",m.id::text AS "memberId"')&&args?.[3]==='SF1524'){
   assert.deepEqual(args,['projection',lrlId,'2003-2004','SF1524','senate','2003-05-01']);
   return {rows:options.wrongParent?[]:[{billId:'historic-sf1524',memberId:'historic-house',boundAt:'2026-12-18T00:00:00Z'}]};
  }
  if(sql.includes('v.external_key=$2 OR (')&&String(args?.[1]).includes('SF1524')){
   const r=receipts.find(x=>x.eventKey===args?.[1])!;
   const choices=r.named.map((c,i)=>({id:c.lrlId===lrlId?r.code:String(i),memberId:c.lrlId===lrlId?'historic-house':'o-'+i,
    name:c.printedName,choice:c.choice}));
   return {rows:options.fromSource?[]:[{eventKey:options.wrongBallot?receipts[1].eventKey:r.eventKey,billId:'historic-sf1524',
    day:'2003-05-01',page:r.page,amendment:r.code.toLowerCase(),kind:'other',passage:false,
    yeas:r.count[0],nays:r.count[1],url:detail,sourceKind:'house_vote_detail',knownAt:'2026-12-18T00:00:00Z',choices}]};
  }
  return {rows:[]};
 };
 return previewRetainedMinnesotaInput({query} as never,{membershipId:'m',billId:'later-subject',cutoff:options.cutoff??after});
}
test('distinct 2003 casino and lottery harm-warning roll sources and choices reach the shared forecast input',async()=>{
 const a=await replay('10123'), b=await replay('10709');
 for(const [res,ads] of [[a,'yea'],[b,'nay']] as const){
  const m=res.modelInput.observations.filter(x=>x.proposalKey==='historic-sf1524');
  assert.equal(m.length,2);
  assert.match(m.find(x=>x.key==='vote:A03-0660')!.question??'',/Haas casino/);
  assert.equal(m.find(x=>x.key==='vote:A03-0660')?.choice,'nay');
  assert.match(m.find(x=>x.key==='vote:HDA-294')!.question??'',/at least half.*warn/);
  assert.equal(m.find(x=>x.key==='vote:HDA-294')?.choice,ads);
  assert.ok(m.every(x=>x.family==='other_legislative_vote'&&x.source.url.endsWith('J0501047.htm')&&x.source.supportingOriginals?.length===3));
 }
});
test('an unbound parent, pre-proof clock or mismatched adjacent ballot cannot create an enriched choice',async()=>{
 for(const options of [{cutoff:verified},{wrongParent:true}]){
  const r=await replay('10123',options);
  assert.equal(r.modelInput.observations.some(o=>o.question?.includes('Haas casino')),false);
 }
 const r=await replay('10709',{wrongBallot:true});
 assert.equal(r.modelInput.observations.some(o=>o.question?.includes('Haas casino')),false);
 const s=await replay('10123',{fromSource:true});
 assert.equal(s.modelInput.observations.filter(o=>o.key.startsWith('mn-house-official-amendment:223:SF1524')).length,2);
});
