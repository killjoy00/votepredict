import {createHash} from 'node:crypto';
import type {PoolClient} from 'pg';
import {authorKey,parseSenateBillAuthorXml} from '../operations/senate-bill-author-parser';
import {parseRevisorCurrentAuthors} from '../sources/minnesota/revisor-authorship';
import type {MinnesotaInputObservation} from './minnesota-input-preview';

// Pilot bounds the number and aggregate size of XML bodies returned per member.
// Neither a historical bill date nor a mutable association by itself proves availability.
const pilotVerifiedBy='2026-12-17T21:30:13.000Z';
export const readSenateAuthorshipPilotSql=`
SELECT a.id::text, b.id::text AS "billId", b.identifier, s.slug AS session, a.name_raw AS "printedName",
       a.role,a.author_order AS "authorOrder",a.author_key AS "authorKey",m.id::text AS "membershipId",
       l.external_key AS "externalKey",snap.id::text AS "sourceId",snap.source_url AS url,snap.raw_xml AS body,
       snap.sha256::text AS sha,snap.fetched_at::text AS captured,
       GREATEST(m.created_at,l.created_at,b.created_at,s.created_at)::text AS "identityKnown",
       b.introduced_at::date::text AS "introducedOn",s.ends_on::text AS "sessionEnd",
       m.starts_on::text AS "termStart",m.ends_on::text AS "termEnd",
       (SELECT jsonb_agg(jsonb_build_object('membershipId',rm.id::text,'name',rl.name))
          FROM memberships rm JOIN legislators rl ON rl.id=rm.legislator_id AND rl.jurisdiction_id=j.id
          WHERE rm.session_id=s.id AND rm.chamber_id=c.id
            AND (rm.ends_on IS NULL OR rm.ends_on>=b.introduced_at::date)
            AND (rm.starts_on IS NULL OR rm.starts_on<=s.ends_on)) AS roster
FROM senate_bill_authors a
JOIN legislative_sessions s ON s.id=a.session_id AND s.slug IN('2021-2022','2023-2024','2025-2026')
JOIN jurisdictions j ON j.id=s.jurisdiction_id AND j.slug='us-mn'
JOIN chambers c ON c.jurisdiction_id=j.id AND c.slug='senate'
JOIN memberships m ON m.id=a.membership_id AND m.chamber_id=c.id AND m.session_id=s.id AND m.legislator_id=$1::uuid
JOIN legislators l ON l.id=m.legislator_id AND l.jurisdiction_id=j.id AND l.external_key='lrl:'||$2
JOIN bills b ON b.id=a.bill_id AND b.session_id=s.id AND b.originating_chamber_id=c.id
JOIN senate_bill_author_snapshots snap ON snap.id=a.snapshot_id AND snap.bill_id=b.id AND snap.source_url=a.source_url
WHERE a.chamber='senate' AND a.source='revisor_xml' AND a.author_order IS NOT NULL AND a.removed_on IS NULL
  AND a.role IN('chief','coauthor') AND snap.http_status=200 AND octet_length(snap.raw_xml) BETWEEN 1 AND 150000
  AND b.identifier IN('SF1','SF2219','SF757','SF978')
ORDER BY s.slug,b.identifier,a.id LIMIT 13`;
type Candidate={id:string;billId:string;identifier:string;session:string;printedName:string;role:string;authorOrder:number;
 authorKey:string;membershipId:string;externalKey:string;sourceId:string;url:string;body:string;sha:string;captured:string;
 identityKnown:string;introducedOn:string|null;sessionEnd:string|null;termStart:string|null;termEnd:string|null;
 roster:Array<{membershipId:string;name:string}>|null};
const yearToLeg:Record<string,string>={'2021':'92','2023':'93','2025':'94'};
const dateFormat=/^\d{4}-\d{2}-\d{2}$/;

export function qualifySenateAuthorshipPilot(row:Candidate,lrlId:string):MinnesotaInputObservation|null {
  const match=/^SF([1-9]\d*)$/.exec(row.identifier);
  const y=row.session.slice(0,4), leg=yearToLeg[y];
  const introducedYear=row.introducedOn?.slice(0,4);
  if(!match||!leg||row.session!==y+'-'+(Number(y)+1)||row.externalKey!=='lrl:'+lrlId||
    (introducedYear!==y&&introducedYear!==String(Number(y)+1))||
    row.url!==`https://api.revisor.mn.gov/bills/v1/${leg}/${introducedYear}/0/SF/${match[1]}/`||
    row.sha!==createHash('sha256').update(row.body,'utf8').digest('hex'))return null;
  if(!/^\s*(?:<\?xml[^>]*>\s*)?<BILL(?:\s|>)/i.test(row.body)||
    !/<FILE_TYPE>\s*SF\s*<\/FILE_TYPE>/i.test(row.body)||
    !new RegExp('<FILE_NUMBER>\\s*'+match[1]+'\\s*</FILE_NUMBER>','i').test(row.body))return null;
  const named=authorKey(row.printedName);
  if(!named||row.authorKey!==named)return null;
  const sections=[...row.body.matchAll(/<AUTHORS\b[^>]*>([\s\S]*?)<\/AUTHORS>/gi)];
  if(sections.length!==1)return null;
  const senate=[...sections[0][1].matchAll(/<SENATE\b[^>]*>([\s\S]*?)<\/SENATE>/gi)];
  if(senate.length>1||(!senate.length&&/<HOUSE\b/i.test(sections[0][1])))return null;
  const declared=[...(senate[0]?.[1]??sections[0][1]).matchAll(/<AUTHOR\b[^>]*>/gi)].length;
  let parsed;
  try{
    const listed=parseRevisorCurrentAuthors({xml:row.body,identifier:row.identifier}).filter(x=>x.chamber==='senate');
    if(!declared||listed.length!==declared||new Set(listed.map(x=>authorKey(x.name))).size!==declared||
      listed[row.authorOrder-1]?.name!==row.printedName)return null;
    parsed=parseSenateBillAuthorXml(row.body,row.identifier).filter(x=>authorKey(x.nameRaw)===named);
  }
  catch{return null;}
  const [author]=parsed;
  if(parsed.length!==1||author.nameRaw!==row.printedName||author.authorOrder!==row.authorOrder||
     author.role!==row.role||author.removedOn)return null;
  const peers=(row.roster??[]).filter(p=>{const key=authorKey(p.name);return key===named||key.endsWith(' '+named);});
  if(peers.length!==1||peers[0].membershipId!==row.membershipId)return null;
  // If a date is absent, the term must cover the entire possible session interval after introduction.
  // If a date is explicit in XML, it must fall inside this member's term and the bill/session interval.
  const start=row.introducedOn, end=row.sessionEnd;
  const from=author.addedOn??start, through=author.addedOn??end;
  if(!start||!end||!from||!through||!row.termStart||!row.termEnd||
    ![start,end,from,through,row.termStart,row.termEnd].every(v=>dateFormat.test(v))||
    start>from||through>end||row.termStart>from||row.termEnd<through)return null;
  const dates=[row.captured,row.identityKnown,pilotVerifiedBy].map(Date.parse);
  if(dates.some(x=>!Number.isFinite(x))||dates[0]<Date.parse(from))return null;
  return {key:'author:'+row.id,family:'bill_authorship',lrlId,proposalKey:row.billId,
    source:{url:row.url,sha256:row.sha,recordRef:'Revisor XML snapshot '+row.sourceId+'; Senate author order '+row.authorOrder},
    question:row.identifier+': '+(row.role==='chief'?'chief-author listing':'coauthor listing'),
    excerpt:null,choice:null,attribution:row.printedName+' (Revisor Senate author list)',
    scope:'Exactly as listed in retained Revisor XML. Chief/coauthor may reflect official list order; no introduction-date role, vote, policy position, or bill edition inferred.',
    usableAfter:new Date(Math.max(...dates)).toISOString()};
}

export async function readMinnesotaSenateAuthorshipPilot(client:Pick<PoolClient,'query'>,target:{lrlId:string;legislatorId:string}){
  const {rows}=await client.query<Candidate>(readSenateAuthorshipPilotSql,[target.legislatorId,target.lrlId]);
  if(rows.length>12)throw new Error('Minnesota Senate authorship pilot exceeded its exact bound');
  return rows.map(row=>qualifySenateAuthorshipPilot(row,target.lrlId)).filter((x):x is MinnesotaInputObservation=>x!==null);
}
