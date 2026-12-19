import type {PoolClient} from 'pg';
import receipts from './data/minnesota-hf2000-hf5274-committee-rolls.json';
import type {MinnesotaInputObservation} from './minnesota-input-preview';

const firstVerified=Date.parse('2026-12-19T03:29:00Z');
const laterVerified=Date.parse('2026-12-19T03:44:00Z');
const parentSql=`
SELECT b.id::text AS "parentId",m.id::text AS "historicalMemberId",
 GREATEST(b.created_at,m.created_at)::text AS "knownAt"
FROM jurisdictions j JOIN legislative_sessions s ON s.jurisdiction_id=j.id AND s.slug='2023-2024'
JOIN chambers h ON h.jurisdiction_id=j.id AND h.slug=$5
JOIN bills b ON b.session_id=s.id AND b.originating_chamber_id=h.id AND b.identifier=$1
JOIN legislators l ON l.jurisdiction_id=j.id AND l.id=$3::uuid AND l.external_key='lrl:'||$4
JOIN memberships m ON m.legislator_id=l.id AND m.session_id=s.id AND m.chamber_id=h.id
 AND m.starts_on<=$2::date AND (m.ends_on IS NULL OR m.ends_on>=$2::date)
WHERE j.slug='us-mn' LIMIT 2`;
const collisionSql=`
SELECT v.bill_id::text AS "parentId",v.motion_text AS motion,v.vote_kind AS kind,
 sd.source_url AS url,v.is_passage AS passage,
 GREATEST(v.created_at,sd.fetched_at,
  (SELECT max(mv.created_at) FROM member_votes mv WHERE mv.vote_event_id=v.id))::text AS "knownAt",
 (SELECT array_agg(jsonb_build_object('id',mv.id::text,'memberId',mv.membership_id::text,'name',mv.source_member_name,'choice',mv.choice))
  FROM member_votes mv WHERE mv.vote_event_id=v.id AND mv.choice IN ('yea','nay')) AS choices
FROM jurisdictions j JOIN legislative_sessions s ON s.jurisdiction_id=j.id AND s.slug='2023-2024'
JOIN chambers h ON h.jurisdiction_id=j.id AND h.slug=$6
JOIN vote_events v ON v.session_id=s.id AND v.chamber_id=h.id
JOIN source_documents sd ON sd.id=v.source_document_id AND sd.jurisdiction_id=j.id
WHERE j.slug='us-mn' AND v.occurred_on=$2::date
 AND v.yea_count=$3::int AND v.nay_count=$4::int
 AND (v.bill_id=$1::uuid OR lower(split_part(sd.source_url,'?',1)) LIKE ANY($5::text[]))
LIMIT 2`;
type Parent={parentId:string;historicalMemberId:string;knownAt:string};
type Named={id:string;memberId:string|null;name:string;choice:string};
type Candidate={parentId:string|null;motion:string;kind:string;url:string;passage:boolean;knownAt:string;choices:Named[]|null};
const cleanName=(s:string)=>{
 const [surname,given]=s.replace(/^Senator\s+/i,'').split(',');
 const initial=given&&/^\s*(?:[A-Za-z]\.\s*)+$/.test(given)?given:'';
 return (surname+initial).normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g,'');
};
const proofKey=(src:string)=>{
 try{
  const u=new URL(src);
  const host=u.hostname==='www.house.leg.state.mn.us'?'www.house.mn.gov':u.hostname;
  if(u.protocol!=='https:'||!['www.house.mn.gov','www.senate.mn','www.lrl.mn.gov'].includes(host)||
    u.username||u.password||u.port||u.hash)return null;
  u.searchParams.sort();
  return host+u.pathname.toLowerCase()+u.search;
 }catch{return null;}
};
/** Source-only legislative committee records fill gaps only if no competing ballot
 * exists. If the exact retained roll is present, reuse its existing vote key.
 * A tally alone is never taken as proof of the question or a named choice. */
export async function enrichMinnesotaNamedGamblingCommitteeInput(client:Pick<PoolClient,'query'>,input:{
 lrlId:string;legislatorId:string;cutoff:string;
},observations:MinnesotaInputObservation[]):Promise<MinnesotaInputObservation[]>{
 const cutoff=Date.parse(input.cutoff);
 if(!Number.isFinite(cutoff)||cutoff<=firstVerified)return observations;
 const existing=[...observations];
 for(const r of receipts){
  const verified=['h1938a3','sf1949a110'].includes(r.ref)?laterVerified:firstVerified;
  const voter=r.choices.find(x=>x.historicalLrlId===input.lrlId);
  if(!voter||cutoff<=verified)continue;
  const yea=r.choices.filter(x=>x.choice==='yea').length,nay=r.choices.filter(x=>x.choice==='nay').length;
  const substantive=r.substantive;
  const names=r.choices.map(x=>cleanName(x.printedName));
  const aliases=r.aliases.map(a=>proofKey(a.url));
  const paths=[...new Set(r.aliases.map(a=>'%'+new URL(a.url).pathname.toLowerCase()))];
  if(aliases.some(a=>!a)||!yea||!nay||yea+nay!==r.choices.length||new Set(names).size!==r.choices.length||
    ![r.minutes,...r.supportingOriginals,...r.aliases].every(x=>x.bytes>0&&/^[a-f0-9]{64}$/.test(x.sha256)))
   throw new Error('Invalid gambling committee original record');
  const p=(await client.query<Parent>(parentSql,[r.bill,r.day,input.legislatorId,input.lrlId,r.chamber])).rows;
  if(p.length!==1)continue;
  const bound=p[0];
  const found=(await client.query<Candidate>(collisionSql,[bound.parentId,r.day,yea,nay,paths,r.chamber])).rows;
  if(found.length>1)continue;
  const clocks=[verified,Date.parse(bound.knownAt)];
  let stored:MinnesotaInputObservation|undefined;
  if(found.length){
   const c=found[0];
   const sameQuestion=new RegExp(r.match,'i').test(c.motion);
   if(!sameQuestion||!aliases.includes(proofKey(c.url))||c.passage||
      !(substantive?['amendment','other']:['motion','procedural','other']).includes(c.kind)||
      (c.parentId!==null&&c.parentId!==bound.parentId)||!c.choices)continue;
   clocks.push(Date.parse(c.knownAt));
   const roster=(n:{name:string;choice:string}[])=>n.map(v=>cleanName(v.name)+':'+v.choice).sort().join('\n');
   if(roster(c.choices)!==roster(r.choices.map(v=>({name:v.printedName,choice:v.choice}))))continue;
   const match=c.choices.find(x=>cleanName(x.name)===cleanName(voter.printedName));
   if(!match||match.choice!==voter.choice||match.memberId!==null&&match.memberId!==bound.historicalMemberId||
      c.choices.some(x=>x.memberId===bound.historicalMemberId&&x.id!==match.id))continue;
   if(match.memberId!==null){
    const equivalent=existing.filter(x=>x.key==='vote:'+match.id);
    if(equivalent.length!==1||equivalent[0].choice!==voter.choice||!equivalent[0].usableAfter||
      (equivalent[0].proposalKey!==null&&equivalent[0].proposalKey!==bound.parentId))continue;
    stored=equivalent[0];clocks.push(Date.parse(stored.usableAfter!));
   }
  }
  if(!clocks.every(Number.isFinite)||Math.max(...clocks)>=cutoff)continue;
  const row:MinnesotaInputObservation={
   key:stored?.key??['mn-'+r.chamber+'-official-committee','2023-2024',r.bill,r.day,r.ref,input.lrlId].join(':'),
   family:'committee_original',lrlId:input.lrlId,proposalKey:bound.parentId,
   source:{url:r.minutes.url,sha256:r.minutes.sha256,
    recordRef:'Official '+(r.chamber==='senate'?'Senate':'House')+' committee minutes '+r.day+'; '+r.ref+'; '+r.outcome,
    supportingOriginals:r.supportingOriginals.map(({url,sha256,pages})=>({url,sha256,pages}))},
   question:r.question,excerpt:null,attribution:voter.printedName+' as named in committee minutes.',
   scope:r.outcome+' '+r.scope,
   choice:voter.choice==='yea'?'yea':'nay',usableAfter:new Date(Math.max(...clocks)).toISOString(),
  };
  if(stored)existing[existing.indexOf(stored)]=row;else existing.push(row);
 }
 return existing;
}
