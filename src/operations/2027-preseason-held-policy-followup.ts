import {createHash} from 'node:crypto';
import type {PoolClient} from 'pg';
import type {PreseasonTarget,PreseasonReceipt} from './2027-preseason-evidence-archive';
import {PRESEASON_EVENT_TYPE,PRESEASON_RECEIPT_TYPE} from './2027-preseason-evidence-archive';
import {ARCHIVE_MARKER} from './2027-preseason-existing-neon-archive';
export const HELD_POLICY_BATCH='policy-holds-1' as const;
export const HELD_POLICY_DAY='2026-12-03';
export const HELD_POLICY_ROSTER_SHA='3b062058cbe77d2ff6caad8719a65535ad75849d48e0c627c9b460ef48df17bd';
const pinned=[
  {lrlId:'15679',seat:'house:41A',name:'Cole Birkeland',electionName:'Cole Birkeland',url:'https://www.colebirkeland.com/priorities',classification:'single_reviewed_size_hold_retry'},
  {lrlId:'15697',seat:'senate:51',name:'Simon Trautmann Cordova',electionName:'Simon Trautmann Cordova',url:'https://www.simonfor51.com/',classification:'new_identity_binding_source'},
  {lrlId:'15697',seat:'senate:51',name:'Simon Trautmann Cordova',electionName:'Simon Trautmann Cordova',url:'https://www.simonfor51.com/platform',classification:'new_alternate_policy_source'},
] as const;
type Member={lrlId:string;seat:string;name:string;electionName:string};
type Plan={schemaVersion:string;session:string;rosterSha256:string;observedOn:string;batch:string;earliestChicagoDay:string;requiredPreviousBatch:string;baseInventorySize:number;newSourceTargets:number;retryTargets:number;sourceRequests:number;newObservations:number;targets:Array<Member&{url:string;classification:string;rawBodyRetained:boolean;priorReviewSha256:string}>;rawBodyRetained:boolean;reviewOnly:boolean;servingEligible:boolean;canonicalWriteAllowed:boolean;modelWeight:number};
const hash=(b:Buffer|string)=>createHash('sha256').update(b).digest('hex');
export const heldPolicyChicagoDay=(d:Date)=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'}).format(d);
export function buildHeldPolicyTargets(rosterRaw:string,cohort:{summary:{rosterSha256:string};targets:Member[]},base:readonly PreseasonTarget[],m:Plan):PreseasonTarget[]{
  const roster=JSON.parse(rosterRaw) as {session:string;members:Member[]};
  if(hash(rosterRaw)!==HELD_POLICY_ROSTER_SHA||roster.session!=='2027-2028'||roster.members.length!==201||cohort.summary.rosterSha256!==HELD_POLICY_ROSTER_SHA||cohort.targets.length!==51||
    base.length!==148||new Set(base.map(x=>x.url)).size!==148||base.some(x=>x.rosterSha256!==HELD_POLICY_ROSTER_SHA)||
    m.schemaVersion!=='2027-preseason-held-policy-followup-v1'||m.session!==roster.session||m.rosterSha256!==HELD_POLICY_ROSTER_SHA||m.observedOn!=='2026-11-30'||
    m.batch!==HELD_POLICY_BATCH||m.earliestChicagoDay!==HELD_POLICY_DAY||m.requiredPreviousBatch!=='district-context-originals'||
    m.baseInventorySize!==148||m.newSourceTargets!==2||m.retryTargets!==1||m.sourceRequests!==3||m.newObservations!==0||
    m.rawBodyRetained!==false||m.reviewOnly!==true||m.servingEligible!==false||m.canonicalWriteAllowed!==false||m.modelWeight!==0||m.targets.length!==3)throw Error('held_policy_plan');
  return pinned.map((p,i)=>{
    const expectedPrior=i===0?'07582766acd70f15d413d8a992d69a8218441b30757d88932718eb18e49e665e':'c7f93ecfdc875b59320c9011c21b2d9377315ca1f8de97a7f70ce96a7e2b57cc';
    const r=m.targets[i],same=(x:Member)=>x.lrlId===p.lrlId&&x.seat===p.seat&&x.name===p.name&&x.electionName===p.electionName;
    const overlaps=base.filter(x=>x.url===p.url);
    if(!r||!same(r)||r.url!==p.url||r.classification!==p.classification||r.rawBodyRetained!==false||r.priorReviewSha256!==expectedPrior||
      !roster.members.some(same)||!cohort.targets.some(same)||(i===0?overlaps.length!==1||!same(overlaps[0]):overlaps.length!==0))throw Error('held_policy_target');
    return {lrlId:p.lrlId,seat:p.seat,name:p.name,electionName:p.electionName,url:p.url,kind:'candidate_campaign_page',publisher:'Candidate campaign',rosterSha256:HELD_POLICY_ROSTER_SHA};
  });
}
export function assertHeldPolicyRun(eventName:string|undefined,event:Record<string,unknown>,day:string){
  const message=(event.head_commit as {message?:unknown}|undefined)?.message;
  if(eventName!=='push'||day<HELD_POLICY_DAY||day>='2027-01-12'||typeof message!=='string'||
    message.split(/\r?\n/).filter(l=>l===ARCHIVE_MARKER).length!==1||
    message.split(/\r?\n/).filter(l=>l==='VOTEPREDICT_PRESEASON_BATCH='+HELD_POLICY_BATCH).length!==1)throw Error('held_policy_run_gate');
}
type LedgerRow={sha256:string;body:Buffer;accepted_day:string};
export function heldPolicyLedgerFingerprint(rows:readonly LedgerRow[],day:string){
  if(rows.length>=101||rows.some(r=>r.body.length>131072||hash(r.body)!==r.sha256))throw Error('held_policy_ledger_integrity');
  const events=rows.map(r=>({j:JSON.parse(r.body.toString('utf8')),accepted:r.accepted_day}));
  if(events.some(e=>e.j.schemaVersion!=='2027-preseason-archive-event-v1'||e.j.day!==e.accepted)||
    events.some(e=>e.j.day===day||e.j.batch===HELD_POLICY_BATCH))throw Error('held_policy_daily_or_prior_attempt');
  for(const batch of ['education-2','district-context-originals']){
    const starts=events.filter(e=>e.j.batch===batch&&e.j.state==='started');
    if(starts.length!==1||starts[0].j.day>=day||events.filter(e=>e.j.batch===batch&&e.j.day===starts[0].j.day&&e.j.runId===starts[0].j.runId&&['completed','partial_failure'].includes(e.j.state)).length!==1)
      throw Error('held_policy_previous_batch');
  }
  return hash(rows.map(r=>r.sha256).sort().join('\n'));
}
export async function heldPolicyPreflight(client:Pick<PoolClient,'query'>,day:string,targets:readonly PreseasonTarget[]){
  const rows=(await client.query<LedgerRow>("SELECT sha256,body,to_char(accepted_at AT TIME ZONE 'America/Chicago','YYYY-MM-DD') AS accepted_day FROM evidence_content_blobs WHERE media_type=$1 ORDER BY sha256 LIMIT 101",[PRESEASON_EVENT_TYPE])).rows;
  const fingerprint=heldPolicyLedgerFingerprint(rows,day);
  const seen=(await client.query<{url:string}>("WITH metadata AS MATERIALIZED (SELECT body FROM evidence_content_blobs WHERE media_type=$1 AND octet_length(body)<=131072) SELECT convert_from(body,'UTF8')::jsonb->>'sourceUrl' AS url FROM metadata WHERE convert_from(body,'UTF8')::jsonb->>'sourceUrl'=ANY($2::text[]) LIMIT 4",[PRESEASON_RECEIPT_TYPE,targets.map(t=>t.url)])).rows;
  if(seen.length)throw Error('held_policy_source_already_retained');
  return fingerprint;
}
/** Paired source identity is a capture condition, not a claim that the platform
 * itself contains a full name, and never a substitute for semantic review. */
export function heldPolicyHomeLinksPlatform(home:{receipt:PreseasonReceipt;raw:Buffer}|undefined){
  if(!home||home.receipt.lrlId!=='15697'||home.receipt.seat!=='senate:51'||home.receipt.sourceUrl!==pinned[1].url||
    home.receipt.identityNameMentioned!==true||hash(home.raw)!==home.receipt.bodySha256||home.raw.length!==home.receipt.bodyBytes)return false;
  const html=home.raw.toString('utf8').replace(/<!--[\s\S]*?-->|<(script|style|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ');
  return /<a\b[^>]*\s+href\s*=\s*(?:"(?:\/platform|https:\/\/www\.simonfor51\.com\/platform)"|'(?:\/platform|https:\/\/www\.simonfor51\.com\/platform)')(?=\s|\/?>)/i.test(html);
}
