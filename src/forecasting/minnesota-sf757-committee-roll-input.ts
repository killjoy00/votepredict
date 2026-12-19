import type {PoolClient} from 'pg';
import type {MinnesotaInputObservation} from './minnesota-input-preview';

const pdf='https://www.lrl.mn.gov/archive/minutes/senate/2025/finstlocalgov/20250213/finstlocalgov_20250213_Minutes.pdf';
const clerk='https://www.senate.mn/schedule/hearing_minutes.html?always_show_minutes=Y&hearing_id=19000&ls=94&type=minutes';
const pdfSha='f358a8d0bd6b536fc9e649a2fd2745d98bae53bf89dc1a8a0ce486bc7c02e0a1';
const clerkSha='b69897d78e0a0f384daec3c8b79a7f2150499d0881756a8f9d9d832e544ffc7a';
const day='2025-02-13', verified='2026-12-19T02:56:45.000Z';
const yea=['15520','15582','15489','15245','15478','15555'];
const nay=['15473','15455','15286','15480','15559','15487'];
const roster=[...yea,...nay].map(id=>'lrl:'+id);
const motion='Senator Xiong requested a roll call vote on the motion that SF 757, as amended, be recommended to pass and re-referred to the';
const full=motion+' Judiciary and Public Safety';
const sql=`
SELECT b.id::text AS "billId", b.created_at::text AS "billKnownAt",
 m.members, m.target::int AS target, m.last_known::text AS "membershipKnownAt"
FROM jurisdictions j
JOIN legislative_sessions s ON s.jurisdiction_id=j.id AND s.slug='2025-2026'
JOIN chambers c ON c.jurisdiction_id=j.id AND c.slug='senate'
JOIN bills b ON b.session_id=s.id AND b.originating_chamber_id=c.id AND b.identifier='SF757'
CROSS JOIN LATERAL (
 SELECT array_agg(l.external_key) AS members, max(mem.created_at) AS last_known,
 count(*) FILTER (WHERE l.id::text=$2 AND l.external_key=$3) AS target
 FROM memberships mem JOIN legislators l ON l.id=mem.legislator_id AND l.jurisdiction_id=j.id
 WHERE mem.session_id=s.id AND mem.chamber_id=c.id AND mem.starts_on<=$1::date
  AND (mem.ends_on IS NULL OR mem.ends_on>=$1::date) AND l.external_key=ANY($4::text[])
) m
WHERE j.slug='us-mn' LIMIT 2`;
type Parent={billId:string;billKnownAt:string;members:string[]|null;target:number;membershipKnownAt:string|null};
const sameRoster=(m:string[]|null)=>m?.length===roster.length&&new Set(m).size===roster.length&&roster.every(x=>m.includes(x));
type Raw={event_day:string|null;question:string|null};
const compact=(s:string|null)=>(s??'').replace(/\s+/g,' ').trim().replace(/[.]$/,'');
const knownSource=(o:MinnesotaInputObservation)=>
 (o.source.url===pdf&&o.source.sha256===pdfSha)||(o.source.url===clerk&&o.source.sha256===clerkSha);
const recognized=(q:string)=>q===motion||q===full;
const plausible=(q:string)=>/\bSF\s*757\b/i.test(q)&&/refer.*judiciary|recommended to pass.*re-referred/i.test(q);

/** Replace only proved aliases of the single named roll. Preserve A13, SF978 and
 * unrelated same-day motions. Until verification the previous historical bytes
 * are left intact. Source-only fill is permitted only with the full official roster. */
export async function enrichMinnesotaSf757CommitteeRoll(client:Pick<PoolClient,'query'>,input:{
  lrlId:string;legislatorId:string;cutoff:string;
},observations:MinnesotaInputObservation[],raw:Raw[]){
 if(observations.length!==raw.length)throw Error('SF757 vote rows and source rows must align');
 const choice=yea.includes(input.lrlId)?'yea':nay.includes(input.lrlId)?'nay':null;
 if(!choice||Date.parse(input.cutoff)<=Date.parse(verified))return observations;
 const {rows}=await client.query<Parent>(sql,[day,input.legislatorId,'lrl:'+input.lrlId,roster]);
 const p=rows[0];
 const bound=rows.length===1&&p.billId&&p.target===1&&sameRoster(p.members);
 if(!bound)return observations;
 const aliases:number[]=[];
 let conflict=false;
 for(let i=0;i<raw.length;i++){
  const o=observations[i],q=compact(raw[i].question);
  if(raw[i].event_day!==day||o.family!=='other_legislative_vote'||(!recognized(q)&&!plausible(q)))continue;
  if(!knownSource(o)&&!recognized(q)&&o.proposalKey!==p.billId)continue;
  if(knownSource(o)&&recognized(q)&&o.choice===choice&&(!o.proposalKey||o.proposalKey===p.billId))aliases.push(i);
  else conflict=true;
 }
 if(conflict)return observations;
 const clocks=[verified,p.billKnownAt,p.membershipKnownAt??'',...aliases.map(i=>observations[i].usableAfter??'')].map(Date.parse);
 if(!clocks.every(Number.isFinite))return observations;
 const available=Math.max(...clocks);
 if(available>=Date.parse(input.cutoff))return observations;
 return [...observations.filter((_,i)=>!aliases.includes(i)),{
  family:'other_legislative_vote',key:'mn-senate-official-committee:2025-2026:SF757:2025-02-13:recommendation:'+input.lrlId,
  lrlId:input.lrlId,proposalKey:p.billId,
  source:{url:pdf,sha256:pdfSha,pages:[1],recordRef:'Official State and Local Government minutes, PDF p. 1, named 6–6 recommendation and referral failed.',
   supportingOriginals:[{url:clerk,sha256:clerkSha,pages:[]}]},
  question:'Recommend passage of SF757 as amended and re-refer it to Judiciary and Public Safety',
  scope:'Failed 6–6 committee recommendation and re-referral after A13 adoption. Neither a chamber passage vote, a named A13 vote, nor a standalone policy position.',
  excerpt:null,choice,usableAfter:new Date(available).toISOString(),
 } satisfies MinnesotaInputObservation];
}
