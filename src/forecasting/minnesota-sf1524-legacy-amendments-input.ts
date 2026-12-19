import type {PoolClient} from 'pg';
import {readMinnesotaNamedHouseFloorInput} from './minnesota-named-house-floor-input';
import type {MinnesotaInputObservation} from './minnesota-input-preview';
import receipts from './data/minnesota-sf1524-2003-house-rolls.json';

const readers=receipts.map(r=>{
 const casino=r.code==='A03-0660';
 if(!casino&&r.code!=='HDA-294')throw new Error('Unexpected SF1524 House amendment code');
 return readMinnesotaNamedHouseFloorInput({
  bill:'SF1524',origin:'senate',session:'2003-2004',nativeKey:'223',eventKey:r.eventKey,
  kind:'other_legislative_vote',day:'2003-05-01',page:r.page,amendment:r.code,count:[r.count[0],r.count[1]],
  verified:'2026-12-19T03:34:00.000Z',named:r.named,
  source:{url:'https://www.house.mn.gov/cco/journals/2003-04/J0501047.htm',
   sha256:'612fe5792b3aebfadb48e55e8a68f02734aa61a9c04e8b2dae70879d1c5d45a5',
   recordRef:'Official House Journal, printed pp. '+r.printedPages.join('–')+'; House Voting System '+r.code,
   supportingOriginals:[
    {url:'https://www.house.mn.gov/votes/Details?BillNumber=SF1524&SessionKey=223',
     sha256:'199241efe8d6d61ed8bc14ff690fa89cbf700dbe4229d68377755177f58db56f',pages:[]},
    {url:'https://www.lrl.mn.gov/legdb/results?body=Both&gender=&q=&search=session&sess=83',
     sha256:'a1b8ed95efe41eb63b6d36f50ad3ac001b4207d39d55dc3d551f657dfba56b5e',pages:[]},
    {url:'https://www.revisor.mn.gov/bills/83/2003/0/SF/1524/',
     sha256:'bf19bd85d7919608070d5d8dfa25eefd4076af9495aa19b1fde794f9a86c9541',pages:[]},
   ]},
  question:casino?'Adopt the Haas casino-gaming amendment A03-0660, providing for a metropolitan lottery-operated gaming facility under a tribal-government contract':
   'Adopt the Kelliher, Larson and Olson lottery advertising amendment HDA-294, requiring at least half of lottery ad spending to warn of gambling harms',
  scope:casino?'Separate House casino-gaming amendment to SF1524, failed 19–112. Not the later Haas–Solberg personnel motion, final bill passage, or a position on all tribal gaming.':
   'Separate House lottery harm-warning expenditure amendment to SF1524, failed 51–77. Not the casino amendment, final passage, or a general position on lottery or all gambling advertising.',
 });
});

export async function enrichMinnesotaSf1524LegacyAmendments(client:Pick<PoolClient,'query'>,input:{
 lrlId:string;legislatorId:string;cutoff:string;
},observations:MinnesotaInputObservation[]){
 let rows=observations;
 for(const read of readers)rows=await read(client,input,rows);
 return rows;
}
