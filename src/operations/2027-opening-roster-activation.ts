import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { assertGreenMainRelease } from './release-ci';
import type { HistoricalMembershipRecord } from '@/sources/minnesota/lrl-members';
import { minnesotaLocalDate, MINNESOTA_2027_TERM_START } from '@/sources/minnesota/sessions';
import { assert2027OpeningRosterIntegrity } from './2027-opening-roster-audit';

// This is an independently reviewed public-source ledger, not a second
// roster loader, legal certification engine or authorization by itself.
export const OPENING_ROSTER_LEDGER_PATH = 'docs/evaluation/source-proof/2027-opening-roster-activation.json';
export const OPENING_ROSTER_LEDGER_TYPE = 'application/vnd.votepredict.2027-opening-roster-activation+json';
export type OpeningRosterApproval = { body: Buffer; expectedSha256: string; reviewReference: string };
type Proof = { sourceUrl: string; sha256: string; locator: string; recordOn: string; observedOn: string };
type Seat = { seat: string; lrlId: string; party: string; startsOn: string; endsOn: string; qualifiedOn: string; certification: Proof; qualification: Proof };
export type ReviewedOpeningRoster = { schemaVersion: '2027-opening-roster-activation-v1'; session: '2027-2028'; observedOn: string; seats: Seat[] };
const digest=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex');
const sha=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v)&&!/^0+$/.test(v);
const date=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
const seats=new Set(Array.from({length:67},(_,i)=>i+1).flatMap(i=>['house:'+i+'A','house:'+i+'B','senate:'+i]));
const reviewRef=(v:unknown)=>typeof v==='string'&&/^https:\/\/github\.com\/killjoy00\/votepredict\/issues\/1698#issuecomment-[1-9]\d{0,19}$/.test(v);
function officialUrl(value:unknown,kind:'certification'|'qualification',seat:string):boolean{
  if(typeof value!=='string'||value.length>2000)return false;
  try{
    const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password||u.port)return false;
    const host=u.hostname.toLowerCase();
    if(kind==='certification')return host==='sos.mn.gov'||host.endsWith('.sos.mn.gov')||host==='www.sos.mn.gov';
    const chamberHost=seat.startsWith('house:')?['house.mn.gov','www.house.mn.gov']:['senate.mn','www.senate.mn','senate.mn.gov','www.senate.mn.gov'];
    return chamberHost.includes(host)||['leg.mn.gov','www.leg.mn.gov'].includes(host);
  }catch{return false;}
}
function proofValid(p:Proof,kind:'certification'|'qualification',seat:string,asOf:string):boolean{
  return Boolean(p&&officialUrl(p.sourceUrl,kind,seat)&&sha(p.sha256)&&typeof p.locator==='string'&&p.locator.trim().length>0&&p.locator.length<=500&&
    date(p.recordOn)&&date(p.observedOn)&&p.recordOn<=p.observedOn&&p.observedOn<=asOf);
}
export function readReviewedOpeningRoster(input:OpeningRosterApproval,checkedAt:Date):ReviewedOpeningRoster{
  const today=minnesotaLocalDate(checkedAt);
  if(today<MINNESOTA_2027_TERM_START||today>'2028-12-31')throw Error('Opening roster activation outside legal term');
  if(!input||!Buffer.isBuffer(input.body)||input.body.length===0||input.body.length>1024*1024||
    !sha(input.expectedSha256)||digest(input.body)!==input.expectedSha256||!reviewRef(input.reviewReference))
    throw Error('Approved opening roster digest/review binding required');
  const ledger=JSON.parse(input.body.toString('utf8')) as ReviewedOpeningRoster;
  if(!ledger||ledger.schemaVersion!=='2027-opening-roster-activation-v1'||ledger.session!=='2027-2028'||
    !date(ledger.observedOn)||ledger.observedOn<MINNESOTA_2027_TERM_START||ledger.observedOn>today||
    !Array.isArray(ledger.seats)||ledger.seats.length!==201)throw Error('Opening roster ledger scope/date/201-seat coverage invalid');
  const remaining=new Set(seats),ids=new Set<string>();
  for(const row of ledger.seats){
    if(!row||!remaining.delete(row.seat)||typeof row.lrlId!=='string'||!/^[1-9]\d{0,8}$/.test(row.lrlId)||ids.has(row.lrlId)||
      typeof row.party!=='string'||!row.party.trim()||row.party.length>40||
      !date(row.startsOn)||!date(row.endsOn)||row.startsOn>MINNESOTA_2027_TERM_START||row.endsOn<today||
      !date(row.qualifiedOn)||row.qualifiedOn<MINNESOTA_2027_TERM_START||row.qualifiedOn>ledger.observedOn||
      !proofValid(row.certification,'certification',row.seat,ledger.observedOn)||
      !proofValid(row.qualification,'qualification',row.seat,ledger.observedOn)||
      row.certification.recordOn>row.qualifiedOn||row.qualification.recordOn!==row.qualifiedOn)
      throw Error('Opening roster ledger has unqualified, unresolved or conflicting seat proof');
    ids.add(row.lrlId);
  }
  if(remaining.size)throw Error('Opening roster ledger has unresolved seats');
  // A genuine authoritative vacancy needs a separately reviewed transaction;
  // do not invent a person or treat an absent row as a vacancy.
  return ledger;
}
export function openingSeat(chamber:string,district:string){return chamber+':'+district.trim().toUpperCase().replace(/^0+(?=\d)/,'');}
export function assertReviewedOpeningRosterMatches(records:readonly HistoricalMembershipRecord[],input:OpeningRosterApproval,checkedAt:Date){
  assert2027OpeningRosterIntegrity(records,minnesotaLocalDate(checkedAt));
  const ledger=readReviewedOpeningRoster(input,checkedAt);
  const bySeat=new Map(ledger.seats.map(row=>[row.seat,row]));
  for(const record of records){
    const row=bySeat.get(openingSeat(record.chamber,record.district));
    if(!row||row.lrlId!==record.lrlId||row.party!==record.party||row.startsOn!==record.startsOn||row.endsOn!==record.endsOn||row.qualifiedOn!==record.oathOn)
      throw Error('Opening roster LRL record differs from independently reviewed seat/identity/party/term/qualification');
  }
  return ledger;
}

// Only the existing manual main workflow may bind the reviewed artifact to
// its exact checkout. The reviewer must actually verify cited original bytes
// and locators; a syntactically valid reference does not certify the facts.
export function readOpeningRosterWorkflowApproval(env:Record<string,string|undefined>=process.env,checkedAt=new Date()):OpeningRosterApproval{
  if(env.GITHUB_REPOSITORY!=='killjoy00/votepredict'||env.GITHUB_REF!=='refs/heads/main'||
    env.GITHUB_EVENT_NAME!=='workflow_dispatch'||
    env.GITHUB_WORKFLOW_REF!=='killjoy00/votepredict/.github/workflows/opening-day-readiness.yml@refs/heads/main'||
    !/^[a-f0-9]{40}$/.test(env.GITHUB_SHA??'')||env.GITHUB_SHA!==env.VOTEPREDICT_OPENING_MAIN_SHA||
    env.VOTEPREDICT_OPENING_AUTHORIZED!=='true')throw Error('Exact authorized manual Opening Day workflow required');
  const input={body:readFileSync(OPENING_ROSTER_LEDGER_PATH),expectedSha256:env.VOTEPREDICT_OPENING_ROSTER_SHA256??'',reviewReference:env.VOTEPREDICT_OPENING_REVIEW??''};
  readReviewedOpeningRoster(input,checkedAt);
  return input;
}


/** Read-only GitHub freshness and exact-CI gate; operator serialization
 * remains required, because a freshness check is not a distributed lock. */
export async function verifyOpeningRosterMain(
  expectedSha:string,checkoutSha:string,token:string|undefined,fetcher:typeof fetch=fetch,
):Promise<void>{
  if(!/^[a-f0-9]{40}$/.test(expectedSha)||checkoutSha!==expectedSha||!token)
    throw Error('Exact opening roster checkout and GitHub credential required');
  const headers={Authorization:'Bearer '+token,Accept:'application/vnd.github+json'};
  const read=async(path:string):Promise<unknown>=>{
    const response=await fetcher('https://api.github.com/repos/killjoy00/votepredict/'+path,
      {method:'GET',headers,redirect:'error',signal:AbortSignal.timeout(15000)});
    if(!response.ok)throw Error('Opening roster GitHub freshness/CI lookup failed ('+response.status+')');
    return response.json();
  };
  const current=async()=>{
    const value=await read('git/ref/heads/main') as {ref?:string;object?:{type?:string;sha?:string}}|null;
    if(!value||value.ref!=='refs/heads/main'||value.object?.type!=='commit'||value.object.sha!==expectedSha)
      throw Error('Opening roster main advanced or could not be resolved');
  };
  await current();
  const runs=await read('actions/workflows/ci.yml/runs?head_sha='+expectedSha+'&event=push&per_page=10') as {workflow_runs?:unknown[]}|null;
  assertGreenMainRelease(expectedSha,Array.isArray(runs?.workflow_runs)?runs.workflow_runs:[]);
  await current();
}
