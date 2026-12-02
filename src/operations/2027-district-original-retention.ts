import {createHash} from 'node:crypto';
import {parseOpeningElectionRows,SOS_2026_DISTRICT_SOURCES,type Chamber} from './2027-election-roster-reconciliation';
import {buildPreseasonDistrictReview,type ProjectedDistrictMember} from './2027-preseason-district-context';
export const DISTRICT_ORIGINAL_MARKER='VOTEPREDICT_2027_DISTRICT_ORIGINAL_RETENTION_20261202';
export const DISTRICT_ORIGINAL_TYPE='application/vnd.votepredict.2027-preseason-district-original-review+json';
export const DISTRICT_ORIGINAL_BATCH='district-context-originals';
export const DISTRICT_ORIGINAL_ROSTER_SHA='3b062058cbe77d2ff6caad8719a65535ad75849d48e0c627c9b460ef48df17bd';
export const DISTRICT_ORIGINALS=Object.freeze({
  house:{sourceUrl:SOS_2026_DISTRICT_SOURCES.house,sha256:'e0fb3e732e6f223cadac8b6c96a8f37ecf3d716eda65dae8a5b6e817ca2e0a40',byteLength:36156,candidateRows:387},
  senate:{sourceUrl:SOS_2026_DISTRICT_SOURCES.senate,sha256:'f2ad12678a5397fea1ede148ef19c944f376c6f182426d3f7184c9131f0b9208',byteLength:17160,candidateRows:201},
});
const CHAMBERS=['house','senate'] as const;
export const sha256=(v:Buffer|string)=>createHash('sha256').update(v).digest('hex');
export const chicagoDay=(now:Date)=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
type Review=ReturnType<typeof buildPreseasonDistrictReview>;
type Checkpoint={schemaVersion:string;session:string;rosterSha256:string;sourceRun:string;sourceCommit:string;servingEligible:boolean;summary:{expectedSeats:number;reportedTallies:number;held:Array<{seat:string;reason:string}>;originalBodiesRetained:boolean;productionWrites:number;modelChanges:number};sources:Array<{sourceUrl:string;sha256:string;byteLength:number;candidateRows:number;fetchedAt:string}>;rows:Review};
const heldSeats=['house:32A','senate:4','senate:33'].sort();
export function districtOriginalPlan(rosterRaw:string,checkpointRaw:string){
  const roster=JSON.parse(rosterRaw) as {session:string;complete:boolean;authoritativeRosterVerified:boolean;readyForActivation:boolean;members:ProjectedDistrictMember[]};
  const checkpoint=JSON.parse(checkpointRaw) as Checkpoint;
  if(sha256(rosterRaw)!==DISTRICT_ORIGINAL_ROSTER_SHA||roster.session!=='2027-2028'||roster.complete!==true||
    roster.authoritativeRosterVerified!==false||roster.readyForActivation!==false||
    checkpoint.schemaVersion!=='2027-preseason-district-context-probe-v1'||checkpoint.session!==roster.session||
    checkpoint.rosterSha256!==DISTRICT_ORIGINAL_ROSTER_SHA||checkpoint.sourceRun!=='https://github.com/killjoy00/votepredict/actions/runs/46055164929'||
    checkpoint.sourceCommit!=='407489f85f202ed20ccbd2b24a2c5b418602c908'||checkpoint.servingEligible!==false||
    checkpoint.summary?.expectedSeats!==201||checkpoint.summary?.reportedTallies!==198||checkpoint.summary?.originalBodiesRetained!==false||
    checkpoint.summary?.productionWrites!==0||checkpoint.summary?.modelChanges!==0||checkpoint.sources?.length!==2||
    !CHAMBERS.every(c=>checkpoint.sources.filter(s=>s.sourceUrl===DISTRICT_ORIGINALS[c].sourceUrl&&s.sha256===DISTRICT_ORIGINALS[c].sha256&&
      s.byteLength===DISTRICT_ORIGINALS[c].byteLength&&s.candidateRows===DISTRICT_ORIGINALS[c].candidateRows&&s.fetchedAt.startsWith('2026-11-27T')).length===1)||
    roster.members.length!==201||checkpoint.rows?.length!==201||new Set(checkpoint.rows.map(r=>r.seat)).size!==201||
    checkpoint.rows.some(r=>!roster.members.some(m=>m.seat===r.seat&&m.lrlId===r.lrlId)||r.servingEligible!==false||r.modelWeight!==0||
      (r.status==='reported_tally'?r.certifiedTallyProved!==false:r.reason!=='separate_recount_tally_required'))||
    checkpoint.rows.filter(r=>r.status==='reported_tally').length!==198||
    JSON.stringify(checkpoint.rows.filter(r=>r.status==='held').map(r=>r.seat).sort())!==JSON.stringify(heldSeats))throw Error('district_original_checkpoint');
  return {roster,checkpoint,checkpointSha256:sha256(checkpointRaw)};
}
export function verifyDistrictExport(chamber:Chamber,source:{sourceUrl:string;raw:Buffer;fetchedAt:string},now:Date){
  const expected=DISTRICT_ORIGINALS[chamber],age=now.getTime()-Date.parse(source.fetchedAt);
  if(source.sourceUrl!==expected.sourceUrl||!Buffer.isBuffer(source.raw)||source.raw.length!==expected.byteLength||
    sha256(source.raw)!==expected.sha256||!Number.isFinite(age)||age<0||age>300000)throw Error('district_original_bytes_hold');
  let text:string;try{text=new TextDecoder('utf-8',{fatal:true}).decode(source.raw);}catch{text=new TextDecoder('windows-1252').decode(source.raw);}
  const rows=parseOpeningElectionRows(text,chamber);
  if(rows.length!==expected.candidateRows)throw Error('district_original_row_count');
  return {rows,receipt:{chamber,sourceUrl:expected.sourceUrl,bodySha256:expected.sha256,bodyBytes:expected.byteLength,observedAt:source.fetchedAt,candidateRows:rows.length}};
}
export function verifyDistrictReviewParity(plan:ReturnType<typeof districtOriginalPlan>,house:ReturnType<typeof verifyDistrictExport>,senate:ReturnType<typeof verifyDistrictExport>){
  const rows=buildPreseasonDistrictReview(plan.roster.members,house.rows,senate.rows);
  // Row property order is the same existing deterministic parser's output.
  if(JSON.stringify(rows)!==JSON.stringify(plan.checkpoint.rows))throw Error('district_original_review_parity');
  return rows;
}
export function districtOriginalRun(env:Record<string,string|undefined>,event:Record<string,unknown>,now:Date){
  const repo=event.repository as {full_name?:string;default_branch?:string}|undefined;
  const head=event.head_commit as {id?:string;message?:string}|undefined;
  const day=chicagoDay(now);
  if(env.VERCEL||env.GITHUB_REPOSITORY!=='killjoy00/votepredict'||repo?.full_name!==env.GITHUB_REPOSITORY||repo.default_branch!=='main'||
    env.GITHUB_EVENT_NAME!=='push'||env.GITHUB_REF!=='refs/heads/main'||env.GITHUB_WORKFLOW_REF!=='killjoy00/votepredict/.github/workflows/2027-district-original-retention.yml@refs/heads/main'||
    env.DISTRICT_ORIGINAL_CI_VERIFIED!=='true'||env.GITHUB_RUN_ATTEMPT!=='1'||!(/^[a-f0-9]{40}$/.test(env.GITHUB_SHA??''))||
    !(/^\d{1,20}$/.test(env.GITHUB_RUN_ID??''))||event.after!==env.GITHUB_SHA||head?.id!==env.GITHUB_SHA||
    event.forced===true||event.deleted===true||typeof head?.message!=='string'||head.message.split(/\r?\n/).filter(l=>l===DISTRICT_ORIGINAL_MARKER).length!==1||
    day<'2026-12-02'||day>='2027-01-12')throw Error('district_original_run_gate');
  return {day,runId:env.GITHUB_RUN_ID+':1'};
}
