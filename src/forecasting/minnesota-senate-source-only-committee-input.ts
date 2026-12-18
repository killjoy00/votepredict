import type {PoolClient} from 'pg';
import receipts from './data/minnesota-senate-source-only-committee-receipts.json';
import type {MinnesotaInputObservation} from './minnesota-input-preview';

const initialVerifiedAt='2026-12-18T02:35:00.000Z';
const findParentAndMembers=`
SELECT b.id::text AS "billId",b.created_at::text AS "billKnownAt",a.members,
 a.target::int AS target,a.known_at::text AS "membershipKnownAt"
FROM jurisdictions j JOIN legislative_sessions s ON s.jurisdiction_id=j.id AND s.slug=$1
JOIN chambers ch ON ch.jurisdiction_id=j.id AND ch.slug='senate'
JOIN bills b ON b.session_id=s.id AND b.originating_chamber_id=ch.id AND b.identifier=$2
CROSS JOIN LATERAL (
 SELECT array_agg(l.external_key ORDER BY l.external_key COLLATE "C") AS members,
  count(*) FILTER (WHERE l.id::text=$4 AND l.external_key=$5) AS target,
  max(m.created_at) AS known_at
 FROM memberships m JOIN legislators l ON l.id=m.legislator_id AND l.jurisdiction_id=j.id
 WHERE m.session_id=s.id AND m.chamber_id=ch.id AND m.starts_on<=$3::date
  AND (m.ends_on IS NULL OR m.ends_on>=$3::date) AND l.external_key=ANY($6::text[])
) a
WHERE j.slug='us-mn' LIMIT 2`;

const storedVotes=`
SELECT encode(sha256(convert_to(v.motion_text,'UTF8')),'hex')||':'||
 (SELECT count(*) FROM member_votes mv WHERE mv.vote_event_id=v.id AND mv.choice IN ('yea','nay'))::text AS receipt
FROM jurisdictions j JOIN legislative_sessions s ON s.jurisdiction_id=j.id AND s.slug=$1
JOIN chambers ch ON ch.jurisdiction_id=j.id AND ch.slug='senate'
JOIN vote_events v ON v.session_id=s.id AND v.chamber_id=ch.id AND v.occurred_on=$2::date
WHERE j.slug='us-mn' AND v.is_passage IS DISTINCT FROM true
 AND v.yea_count=$3::int AND v.nay_count=$4::int
LIMIT 16`;

type Parent={billId:string;billKnownAt:string;members:string[]|null;target:number;membershipKnownAt:string|null};
const sameSet=(a:readonly string[],b:readonly string[])=>a.length===b.length&&[...a].sort().every((x,i)=>x===[...b].sort()[i]);

/** Named choices read directly from full official committee minutes. This
 * supplies the preview only, with no claim that a member vote was stored.
 * Recheck the historical roster and exact same-day tally collision census so
 * a later ingestion cannot silently double count or replace a source roll. */
export async function readMinnesotaSenateSourceOnlyCommitteeInput(client:Pick<PoolClient,'query'>,input:{
 lrlId:string;legislatorId:string;
}):Promise<MinnesotaInputObservation[]>{
 const out:MinnesotaInputObservation[]=[];
 const candidates=receipts.filter(p=>p.yea.includes(input.lrlId)||p.nay.includes(input.lrlId)||p.recordedPass===input.lrlId);
 if(!candidates.length)return out;
 const parents=new Map<string,Parent[]>();
 const seen=new Map<string,string[]>();
 for(const r of candidates){
  const members=[...r.yea,...r.nay,...(r.recordedPass?[r.recordedPass]:[]),...(r.absent?[r.absent]:[])].map(x=>'lrl:'+x);
  if(new Set(members).size!==members.length)throw Error('Duplicate member in original committee roll');
  const parentKey=JSON.stringify([r.session,r.bill,r.day,[...members].sort()]);
  if(!parents.has(parentKey))parents.set(parentKey,(await client.query<Parent>(findParentAndMembers,
    [r.session,r.bill,r.day,input.legislatorId,'lrl:'+input.lrlId,members])).rows);
  const collisionKey=JSON.stringify([r.session,r.day,r.yea.length,r.nay.length]);
  if(!seen.has(collisionKey))seen.set(collisionKey,(await client.query<{receipt:string}>(storedVotes,
    [r.session,r.day,r.yea.length,r.nay.length])).rows.map(x=>x.receipt));
  const p=parents.get(parentKey)!;
  const attribution=!r.verifiedAt?`${r.mover} ${r.ref}`:r.requestedBy?`${r.requestedBy} requested the roll for amendment ${r.ref}`:`${r.mover} offered amendment ${r.ref}`;
  const notedPass=r.recordedPass===input.lrlId;
  const outcome=r.recordedPass?', one pass and one absent':'';
  const row:MinnesotaInputObservation={
   key:['mn-senate-official-committee',r.session,r.bill,r.day,r.ref,input.lrlId].join(':'),
   family:'other_legislative_vote',lrlId:input.lrlId,proposalKey:null,
   source:{url:r.url,sha256:r.sha,pages:r.pages,recordRef:`Official Senate minutes, PDF pp. ${r.pages.join('–')}, ${attribution}, failed ${r.yea.length}–${r.nay.length}${outcome}`},
   question:r.verifiedAt?`Adopt amendment ${r.ref} on ${r.bill}`:`Adopt the ${r.ref} amendment on ${r.bill}`,excerpt:null,
   scope:`Named Senate committee amendment vote. The motion failed ${r.yea.length}–${r.nay.length}${outcome}; not chamber passage.`,
   attribution:notedPass?'Official minutes: expressly recorded PASS (not yea or nay).':undefined,
   choice:null,usableAfter:null,hold:'source_conflict',
  };
  if(p.length!==1||!p[0].billId||!p[0].members||p[0].target!==1||
     !sameSet(p[0].members,members)||!sameSet(r.distinctStoredMotions,seen.get(collisionKey)!)){
   out.push(row);continue;
  }
  const at=[p[0].billKnownAt,p[0].membershipKnownAt??'',r.verifiedAt??initialVerifiedAt].map(Date.parse);
  if(!at.every(Number.isFinite)){out.push({...row,hold:'public_timing_unproved'});continue;}
  out.push({...row,proposalKey:p[0].billId,choice:notedPass?null:r.yea.includes(input.lrlId)?'yea':'nay',
    usableAfter:new Date(Math.max(...at)).toISOString(),hold:undefined});
 }
 return out;
}
