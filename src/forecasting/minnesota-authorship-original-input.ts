import type {PoolClient} from 'pg';
import source from '../../data/evidence/mn-authorship-input-originals-20261216.json';
import roster from '../../docs/evaluation/source-proof/2027-gambling-research-replay-20261214.json';
import {prepareMinnesotaForecastInput,type MinnesotaInputObservation} from './minnesota-input-preview';

const binding = `
SELECT DISTINCT b.id::text AS "billId", m.created_at::text AS "identityKnownAt"
FROM bills b JOIN legislative_sessions s ON s.id=b.session_id AND s.slug=$1
JOIN jurisdictions j ON j.id=s.jurisdiction_id AND j.slug='us-mn'
JOIN chambers c ON c.jurisdiction_id=j.id AND c.slug='house' AND c.id=b.originating_chamber_id
JOIN legislators l ON l.id=$4::uuid AND l.jurisdiction_id=j.id AND l.external_key='lrl:'||$5
JOIN memberships m ON m.legislator_id=l.id AND m.session_id=s.id AND m.chamber_id=c.id
WHERE b.identifier=$2 AND (m.starts_on IS NULL OR m.starts_on<=$3::date)
 AND (m.ends_on IS NULL OR m.ends_on>=$3::date)
LIMIT 2`;

function rows(lrlId:string){
  if(source.schema!=='mn-authorship-input-originals-v1'||source.historicalPublicBy!==null||
     !Number.isFinite(Date.parse(source.verifiedBy))) throw new Error('Invalid Minnesota authorship proof');
  return source.events.flatMap(e=>e.people.filter(p=>p.lrlId===lrlId).map(p=>{
    const key=`authorship:mn:house:${source.session}:${e.bill}:${e.date}:${e.action}:lrl:${lrlId}`;
    const proposalKey=`mn-history:${source.session}:house:${e.bill}`;
    const observation:MinnesotaInputObservation={key,family:'bill_authorship',lrlId,proposalKey,
      source:{url:e.original.url,sha256:e.original.sha256,pages:e.original.pages,
        recordRef:`House Journal printed page ${e.printedPage}; ${e.bill} ${e.action} ${e.date}`,
        supportingOriginals:e.support.map(({url,sha256,pages})=>({url,sha256,pages}))},
      question:`${e.bill}: ${e.action==='introduced'?'introduction authorship':e.action==='added'?'author added by motion':'author removed by motion'}`,
      excerpt:null,choice:null,attribution:`${p.recordedName} (named in House Journal)`,
      scope:e.edition==='introduced'
        ?'Authorship at introduction, linked to introduced text only. Not a vote or a claim about any later edition.'
        :'Dated authorship change on the bill only. Not a named vote or a position on a particular edition.',
      usableAfter:source.verifiedBy};
    return {e,observation};
  }));
}

export async function readMinnesotaAuthorshipOriginalInput(client:Pick<PoolClient,'query'>,target:{lrlId:string;legislatorId:string}){
  const output:MinnesotaInputObservation[]=[];
  for(const {e,observation} of rows(target.lrlId)){
    const result=await client.query<{billId:string;identityKnownAt:string}>(binding,
      [source.session,e.bill,e.date,target.legislatorId,target.lrlId]);
    const at=result.rows.length===1?Date.parse(result.rows[0].identityKnownAt):NaN;
    if(!Number.isFinite(at)){
      output.push({...observation,proposalKey:null,hold:'identity_or_question_unproved'});
    }else{
      output.push({...observation,proposalKey:result.rows[0].billId,
        usableAfter:new Date(Math.max(at,Date.parse(source.verifiedBy))).toISOString()});
    }
  }
  return output;
}

export function previewProjectedMinnesotaAuthorshipInput(args:{lrlId:string;subjectKey:string;cutoff:string}){
  if(!roster.members.some(m=>m.id===args.lrlId)||!/^[A-Za-z0-9][A-Za-z0-9:_-]{0,100}$/.test(args.subjectKey))
    throw new Error('Exact pinned projected Minnesota LRL identity and a preview subject key required');
  return prepareMinnesotaForecastInput({membershipId:'mn-projected:lrl:'+args.lrlId,
    billId:'mn-preview-subject:'+args.subjectKey,cutoff:args.cutoff},async()=>rows(args.lrlId).map(x=>x.observation));
}
