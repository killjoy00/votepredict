/** Read-only research presentation. No acquisition, model or scheduler imports. */
import {pool} from '@/lib/db';
import {readMinnesotaPairedVotes} from '@/legislators/preseason-minnesota-paired-reader';
import {selectMinnesotaHistoricalGamblingDecisions,type MinnesotaGamblingDecision} from '@/legislators/preseason-minnesota-gambling-evidence';
import type {QueryResultRow} from 'pg';
import {governmentOriginalParams,reviewGovernmentOriginals} from '@/legislators/preseason-government-originals';
import {OLSON_RETAINED_ORIGINALS_SQL,reviewRetainedOlsonProfile,type OlsonOriginalRow} from '@/legislators/preseason-olson-retained';
import {OLSON_STATE_ORIGINALS_SQL,olsonStateOriginalParams,type OlsonStateOriginalRow} from '@/legislators/preseason-olson-state-retained';
import {OLSON_GAMBLING_ORIGINALS_SQL,olsonGamblingOriginalParams,type OlsonGamblingOriginalRow} from '@/legislators/preseason-olson-gambling-retained';
import {selectOlsonHistoricalGamblingDecisions,type OlsonHistoricalGamblingDecision} from '@/legislators/preseason-olson-gambling-evidence';
import {GAMBLING_POLICY_PINS} from '@/evidence/2027-gambling-policy-pins';
import {previewRoster,PREVIEW_ARCHIVE_SQL,archiveParams,reviewPreviewArchive,type ArchiveRow,type PolicyItem} from '@/legislators/preseason-preview';
import {loadGamblingDashboard,type GamblingBillRecord} from './intelligence';
import {GAMBLING_NAMED_CHOICE_HOLDS_JSON} from './evidence-display';
import {DIRECTORY_SQL,type DirectoryMembership} from '@/legislators/directory';
import {classifyGamblingBill} from './policy';
import {gamingFinanceLead,inSection,type BillLeadFlags,type Section} from './workspace-filters';
import {campaignFinanceContextFromStoredEvidence,type StoredCampaignFinanceEvidenceRow} from '@/evidence/campaign-finance-store';
import {readVerifiedMinnesotaGamblingReceipts} from '@/evidence/minnesota-unified-evidence';

type BillDetails=BillLeadFlags & {bill_id:string;status:string|null;introduced_on:string|null;latest_action_on:string|null;version_count:number;source_seen_on:string|null};
export type ResearchBill=GamblingBillRecord & BillDetails;
export type Stage={id:string;bill_id:string;occurred_on:string;kind:string;outcome:boolean|null;source_url:string;detail:string|null};
export type Roll={id:string;bill_id:string;occurred_on:string;chamber:string;kind:string;motion:string;committee:string|null;source_kind:string;amendment:string|null;yeas:number;nays:number;others:number;passed:boolean|null;is_passage:boolean;source_url:string};
export type Version={id:string;bill_id:string;version_key:string;published_on:string|null;source_url:string|null;has_text:boolean;extracts:Record<string,string|null>};
export type Author={bill_id:string;name:string;role:string;source_url:string|null;membership_id:string};
export type Evidence={id:string;bill_id:string|null;membership_id:string|null;name:string|null;session_slug:string|null;kind:string;stance:string|null;claim:string;excerpt:string|null;quality:string;relevance:string;topic:string|null;published_on:string|null;observed_on:string;source_url:string};
export type Member=DirectoryMembership & {votes:number;yeas:number;nays:number;conflicts:number;held:number;records:number;supports:number;opposes:number;committees:string[]};
export type Forecast={id:string;bill_id:string|null;label:string;target_kind:string;status:string;updated_on:string;probability:number|null;generated_on:string|null;calibration:string|null};
type FinanceRow=StoredCampaignFinanceEvidenceRow & {membership_id:string;legislator_id:string;name:string;session_slug:string};
export type FinanceLead={membership_id:string;legislator_id:string;member:string;session:string;name:string;kind:string;amount:number;count:number;source_url:string;cycle:string;direction?:string;employer?:string};
export type ExactFinance={id:string;name:string;legislator_id:string;session_slug:string;counterparty:string;amount_cents:string;transaction_date:string;report_year:number;source_url:string;page_number:number;report_version_id:string};

export const BILL_DETAILS_SQL = `
 SELECT b.id AS bill_id,b.status,b.introduced_at::date::text AS introduced_on,b.latest_action_at::date::text AS latest_action_on,
  COALESCE(v.version_count,0)::int AS version_count,v.source_seen_on,
  substring(concat(b.title,E'\\n',latest.raw_text) from '(?i)(tribal gaming|tribal nations?|tribal (?:gaming|wagering|sports betting) licenses?|Indian gaming|tribal exclusivity|tribal compact)') AS tribal_phrase,
  substring(concat(b.title,E'\\n',latest.raw_text) from '(?i)(electronic pull[- ]tabs?|electronic pull[- ]tab devices?)') AS pulltab_phrase,
  substring(concat(b.title,E'\\n',latest.raw_text) from '(?i)(racetracks?|race tracks?|Canterbury Park|Running Aces|horse racing)') AS racing_phrase
 FROM bills b
 LEFT JOIN LATERAL (SELECT raw_text FROM bill_versions WHERE bill_id=b.id AND raw_text IS NOT NULL ORDER BY published_at DESC NULLS LAST,created_at DESC LIMIT 1) latest ON true
 LEFT JOIN LATERAL (SELECT count(*)::int AS version_count,max(created_at)::date::text AS source_seen_on FROM bill_versions WHERE bill_id=b.id) v ON true
 WHERE b.id=ANY($1::uuid[])
`;
export const STAGES_SQL=`SELECT id,bill_id,occurred_at::date::text AS occurred_on,stage_kind AS kind,outcome,source_url,
 COALESCE(metadata->>'description',metadata->>'action',metadata->>'text') AS detail
 FROM legislative_stage_events WHERE bill_id=ANY($1::uuid[]) ORDER BY occurred_at DESC,id`;
export const ROLLS_SQL=`SELECT ve.id,ve.bill_id,ve.occurred_on::text,c.name AS chamber,ve.vote_kind AS kind,ve.motion_text AS motion,
 COALESCE(NULLIF(sd.metadata->>'committeeName',''),NULLIF(sd.metadata#>>'{rawPrepassageVotes,hearing,committeeName}',''),NULLIF(sd.metadata#>>'{rawPrepassageVotes,committeeName}','')) AS committee,sd.source_kind,
 ve.amendment_ref AS amendment,ve.yea_count AS yeas,ve.nay_count AS nays,ve.other_count AS others,ve.passed,ve.is_passage,sd.source_url
 FROM vote_events ve JOIN chambers c ON c.id=ve.chamber_id JOIN source_documents sd ON sd.id=ve.source_document_id
 WHERE ve.bill_id=ANY($1::uuid[]) ORDER BY ve.occurred_on DESC,ve.id`;
export const EVIDENCE_SQL=`SELECT ei.id,ei.bill_id,ei.membership_id,l.name,COALESCE(ms.slug,bs.slug,ss.slug) AS session_slug,
 ei.evidence_kind AS kind,ei.stance,ei.claim,ei.excerpt,ei.source_quality AS quality,ei.relevance,
 ei.metadata->>'topic' AS topic,ei.published_at::date::text AS published_on,sd.fetched_at::date::text AS observed_on,sd.source_url
 FROM evidence_items ei JOIN source_documents sd ON sd.id=ei.source_document_id
 LEFT JOIN memberships m ON m.id=ei.membership_id LEFT JOIN legislators l ON l.id=m.legislator_id
 LEFT JOIN legislative_sessions ms ON ms.id=m.session_id LEFT JOIN bills b ON b.id=ei.bill_id
 LEFT JOIN legislative_sessions bs ON bs.id=b.session_id LEFT JOIN legislative_sessions ss ON ss.id=sd.session_id
 JOIN jurisdictions j ON j.id=sd.jurisdiction_id AND j.slug=$3
 WHERE (ei.bill_id=ANY($1::uuid[]) OR ei.metadata->>'topic'=ANY($2::text[]))
 AND (m.id IS NULL OR (l.jurisdiction_id=j.id AND ms.jurisdiction_id=j.id))
 AND (b.id IS NULL OR bs.jurisdiction_id=j.id)
 AND (ei.bill_id IS NULL OR m.id IS NULL OR m.session_id=b.session_id)
 AND NOT EXISTS(SELECT 1 FROM evidence_relationships er WHERE er.to_evidence_id=ei.id AND er.relation_kind='supersedes')
 AND COALESCE(ei.metadata->>'contextType','')<>'campaign_finance'
 ORDER BY ei.published_at DESC NULLS LAST,ei.id`;
export const AUTHORS_SQL=`SELECT sa.bill_id,sa.name_raw AS name,sa.role,sa.source_url,sa.membership_id
 FROM senate_bill_authors sa JOIN memberships m ON m.id=sa.membership_id
 JOIN bills b ON b.id=sa.bill_id AND b.session_id=m.session_id AND b.originating_chamber_id=m.chamber_id
 WHERE b.id=ANY($1::uuid[]) AND sa.session_id=m.session_id
 UNION
 SELECT b.id,a.item->>'rawName','Listed author (role unspecified)',b.metadata#>>'{revisorAuthorship,sourceUrl}',m.id
 FROM bills b CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(b.metadata#>'{revisorAuthorship,currentAuthors}')='array'
 THEN b.metadata#>'{revisorAuthorship,currentAuthors}' ELSE '[]'::jsonb END) a(item)
 JOIN memberships m ON m.id::text=a.item->>'membershipId' AND m.legislator_id::text=a.item->>'legislatorId'
 AND m.session_id=b.session_id AND m.chamber_id=b.originating_chamber_id
 WHERE b.id=ANY($1::uuid[]) AND b.metadata#>>'{revisorAuthorship,parserVersion}'='revisor-authorship-v3'
 AND a.item->>'status'='resolved' ORDER BY bill_id,role,name`;
export const VERSIONS_SQL=`SELECT v.id,v.bill_id,v.version_key,v.published_at::date::text AS published_on,COALESCE(v.text_url,v.source_url) AS source_url,
 (v.raw_text IS NOT NULL AND length(trim(v.raw_text))>0) AS has_text,
 jsonb_build_object(
 'Tax / rates',substring(v.raw_text from '(?i)(?:tax|rate)[^.;\\n]{0,120}'),
 'Licensing',substring(v.raw_text from '(?i)licens[^.;\\n]{0,160}'),
 'Tribal participation',substring(v.raw_text from '(?i)trib(?:al|es?)[^.;\\n]{0,160}'),
 'Racetracks',substring(v.raw_text from '(?i)(?:racetrack|race track|horse racing)[^.;\\n]{0,160}'),
 'Revenue',substring(v.raw_text from '(?i)(?:revenue|appropriation|distribution)[^.;\\n]{0,160}'),
 'Regulation',substring(v.raw_text from '(?i)(?:regulatory|commission|regulat)[^.;\\n]{0,160}'),
 'Responsible gambling',substring(v.raw_text from '(?i)(?:problem gambling|responsible gambl|compulsive gambling)[^.;\\n]{0,160}'),
 'Effective date',substring(v.raw_text from '(?i)effective date[^.;\\n]{0,160}')) AS extracts
 FROM bill_versions v WHERE v.bill_id=ANY($1::uuid[]) ORDER BY v.published_at DESC NULLS LAST,v.version_key`;
export const FORECASTS_SQL=`SELECT f.id,f.bill_id,CASE WHEN f.bill_id IS NOT NULL THEN concat(b.identifier,' · ',b.title) ELSE p.title END AS label,
 f.target_kind,f.status,f.updated_at::date::text AS updated_on,r.passage_probability AS probability,r.generated_at::date::text AS generated_on,r.calibration_status AS calibration
 FROM forecasts f JOIN chambers fc ON fc.id=f.target_chamber_id JOIN jurisdictions j ON j.id=fc.jurisdiction_id AND j.slug='us-mn' LEFT JOIN bills b ON b.id=f.bill_id LEFT JOIN proposals p ON p.id=f.proposal_id
 LEFT JOIN LATERAL (SELECT passage_probability,generated_at,calibration_status FROM forecast_revisions WHERE forecast_id=f.id ORDER BY revision_number DESC LIMIT 1) r ON true
 WHERE f.owner_user_id=$1 AND f.archived_at IS NULL ORDER BY f.updated_at DESC`;
export const MEMBER_VOTES_SQL=`WITH holds AS (
 SELECT * FROM jsonb_to_recordset($2::jsonb) AS h(identifier text,session_slug text,occurred_on date)
 ), distinct_choices AS (
 SELECT mv.membership_id,ve.id AS event_id,h.identifier IS NOT NULL AS held,
 CASE WHEN count(DISTINCT mv.choice)=1 THEN min(mv.choice) END AS choice
 FROM member_votes mv JOIN vote_events ve ON ve.id=mv.vote_event_id JOIN memberships m ON m.id=mv.membership_id
 JOIN bills b ON b.id=ve.bill_id AND b.session_id=ve.session_id JOIN legislative_sessions s ON s.id=ve.session_id
 LEFT JOIN holds h ON h.identifier=b.identifier AND h.session_slug=s.slug AND h.occurred_on=ve.occurred_on::date
 WHERE ve.bill_id=ANY($1::uuid[]) AND m.session_id=ve.session_id AND m.chamber_id=ve.chamber_id
 GROUP BY mv.membership_id,ve.id,h.identifier
 ) SELECT membership_id,count(*)::int AS votes,
 count(*) FILTER(WHERE NOT held AND choice='yea')::int AS yeas,count(*) FILTER(WHERE NOT held AND choice='nay')::int AS nays,
 count(*) FILTER(WHERE NOT held AND choice IS NULL)::int AS conflicts,
 count(*) FILTER(WHERE held)::int AS held
 FROM distinct_choices GROUP BY membership_id`;
export type SharedGamblingVote={id:string;bill_id:string;occurred_on:string;motion:string;source_url:string;yeas:number;nays:number;left_choice:string|null;right_choice:string|null};
export const SHARED_GAMBLING_SQL=`WITH choices AS (
 SELECT mv.membership_id,ve.id AS event_id,CASE WHEN count(DISTINCT mv.choice)=1 THEN min(mv.choice) END AS choice
 FROM member_votes mv JOIN vote_events ve ON ve.id=mv.vote_event_id
 JOIN memberships m ON m.id=mv.membership_id AND m.session_id=ve.session_id AND m.chamber_id=ve.chamber_id
 JOIN bills b ON b.id=ve.bill_id AND b.session_id=ve.session_id
 WHERE mv.membership_id IN ($2::uuid,$3::uuid) AND $2::uuid<>$3::uuid AND ve.bill_id=ANY($1::uuid[])
 GROUP BY mv.membership_id,ve.id
 ) SELECT ve.id,ve.bill_id,ve.occurred_on::text,ve.motion_text AS motion,sd.source_url,ve.yea_count AS yeas,ve.nay_count AS nays,a.choice AS left_choice,z.choice AS right_choice
 FROM choices a JOIN choices z ON z.event_id=a.event_id AND z.membership_id=$3
 JOIN vote_events ve ON ve.id=a.event_id JOIN source_documents sd ON sd.id=ve.source_document_id
 WHERE a.membership_id=$2 ORDER BY ve.occurred_on DESC,ve.id`;
export const LRL_IDENTITIES_SQL=`SELECT l.external_key,l.id AS legislator_id FROM legislators l JOIN jurisdictions j ON j.id=l.jurisdiction_id WHERE j.slug='us-mn' AND l.external_key LIKE 'lrl:%'`;
export const ROLES_SQL=`SELECT m.id AS membership_id,array_agg(DISTINCT r.committee ORDER BY r.committee) AS committees
 FROM memberships m JOIN senate_role_observations r ON r.membership_id=m.id AND r.session_id=m.session_id
 JOIN senate_role_source_snapshots ss ON ss.id=r.source_snapshot_id AND ss.session_id=m.session_id
 WHERE r.committee IS NOT NULL AND trim(r.committee)<>'' GROUP BY m.id`;
export const FINANCE_SQL=`SELECT ei.membership_id,m.legislator_id,l.name,s.slug AS session_slug,sd.source_url,ei.created_at::text,ei.metadata
 FROM evidence_items ei JOIN source_documents sd ON sd.id=ei.source_document_id JOIN memberships m ON m.id=ei.membership_id
 JOIN legislators l ON l.id=m.legislator_id JOIN legislative_sessions s ON s.id=m.session_id
 JOIN jurisdictions j ON j.id=s.jurisdiction_id AND j.id=l.jurisdiction_id AND j.id=sd.jurisdiction_id AND j.slug='us-mn'
 WHERE ei.metadata->>'contextType'='campaign_finance'
 AND ei.metadata->>'subtype' IN ('candidate_contributions','independent_expenditures')
 AND NOT EXISTS(SELECT 1 FROM evidence_relationships er WHERE er.to_evidence_id=ei.id AND er.relation_kind='supersedes')`;
export const EXACT_FINANCE_SQL=`SELECT ei.id,l.name,m.legislator_id,s.slug AS session_slug,e.printed_counterparty AS counterparty,
 e.printed_amount_cents::text AS amount_cents,e.printed_transaction_date::text AS transaction_date,p.report_year,p.official_viewer_url AS source_url,e.page_number,p.report_version_id
 FROM evidence_items ei JOIN memberships m ON m.id=ei.membership_id JOIN legislators l ON l.id=m.legislator_id JOIN legislative_sessions s ON s.id=m.session_id
 JOIN source_documents sd ON sd.id=ei.source_document_id
 JOIN jurisdictions j ON j.id=s.jurisdiction_id AND j.id=l.jurisdiction_id AND j.id=sd.jurisdiction_id AND j.slug='us-mn'
 JOIN cfb_finance_report_transaction_links t ON t.canonical_row_key=ei.metadata->>'rowKey' AND t.family='candidate_contribution' AND t.match_status='exact'
 JOIN cfb_finance_report_schedule_entries e ON e.report_version_id=t.report_version_id AND e.id=t.entry_id AND e.schedule_family='candidate_contribution'
 JOIN cfb_official_senate_pdf_versions p ON p.report_version_id=t.report_version_id AND p.committee_registration=t.committee_registration
 WHERE e.printed_counterparty IS NOT NULL AND e.printed_amount_cents IS NOT NULL AND e.printed_transaction_date IS NOT NULL
 AND e.printed_counterparty ~* '(gaming|casino|canterbury|running aces|tribal|tribe|mdewakanton|shakopee|miga|draftkings|fanduel|betmgm|sportsbook|wagering|gambling|racetrack)'
 AND NOT EXISTS(SELECT 1 FROM evidence_relationships er WHERE er.to_evidence_id=ei.id AND er.relation_kind='supersedes')
 ORDER BY e.printed_transaction_date DESC,ei.id,p.report_version_id`;
function financeLeads(rows:FinanceRow[]):FinanceLead[]{
 const grouped=new Map<string,FinanceRow[]>();
 for(const r of rows){const group=grouped.get(r.membership_id)??[];group.push(r);grouped.set(r.membership_id,group);}
 return [...grouped.values()].flatMap(group=>{
   const first=group[0];const context=campaignFinanceContextFromStoredEvidence({membershipId:first.membership_id,memberName:first.name},group);
   const cycles=(url:string)=>[...new Set(group.filter(r=>r.source_url===url).flatMap(r=>{
     const metadata=r.metadata as {cycleYears?:unknown}|null;return Array.isArray(metadata?.cycleYears)?metadata.cycleYears.filter(y=>typeof y==='number').map(String):[];
   }))].sort().join(', ')||'Not recorded';
   const base={membership_id:first.membership_id,legislator_id:first.legislator_id,member:first.name,session:first.session_slug};
   const out:FinanceLead[]=[];
   if(context?.contributions)for(const item of context.contributions.topContributors){
     if(gamingFinanceLead(item.name,item.employer))out.push({...base,name:item.name,kind:'Contributor aggregate',amount:item.amount,count:item.count,employer:item.employer,source_url:context.contributions.sourceUrl,cycle:cycles(context.contributions.sourceUrl)});
   }
   if(context?.independentExpenditures)for(const item of context.independentExpenditures.topSpenders){
     if(gamingFinanceLead(item.name))out.push({...base,name:item.name,kind:'Independent spending aggregate',amount:item.amount,count:item.count,direction:item.direction,source_url:context.independentExpenditures.sourceUrl,cycle:cycles(context.independentExpenditures.sourceUrl)});
   }
   return out;
 }).sort((a,b)=>b.amount-a.amount);
}
const knownTopics=['sports_betting','horse_racing','lottery','charitable_gambling','sweepstakes','prediction_markets','election_betting','casino_gaming','fantasy_sports','other_gambling'];
export async function loadResearchWorkspace(ownerId:string,view:Section,session:string,selectedBill:string,topicScope:Section='overview',left='',right=''){
 const existing=await loadGamblingDashboard();
 // Separate bounded read-only reference lookups; no added canonical counts.
 const projectedMinnesotaGambling:Record<string,MinnesotaGamblingDecision[]|null>={};
 if(view==='members'&&session==='2027-2028-projected'){
  for(const id of ['15393','15496','15524']){
   try{const r=await readMinnesotaPairedVotes(pool,id);projectedMinnesotaGambling[id]=r?selectMinnesotaHistoricalGamblingDecisions(id,r.votes):null;}
   catch{projectedMinnesotaGambling[id]=null;}
  }
 }
 const client=await pool.connect();
 try{
  await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const details=(await client.query<BillDetails>(BILL_DETAILS_SQL,[existing.bills.map(b=>b.billId)])).rows;
  const byId=new Map(details.map(r=>[r.bill_id,r]));
  const bills:ResearchBill[]=existing.bills.flatMap(b=>{const d=byId.get(b.billId);return d?[{...b,...d}]:[];});
  const sessions=[...new Set(bills.map(b=>b.sessionSlug))].sort().reverse();
  const scope=bills.filter(b=>(session==='all'||b.sessionSlug===session)&&inSection(b,view==='timeline'?topicScope:view));
  const substantive=scope.filter(b=>b.scope!=='mention');
  const ids=[...new Set([...substantive.map(b=>b.billId),...scope.filter(b=>b.billId===selectedBill).map(b=>b.billId)])];
  const allIds=bills.filter(b=>b.scope!=='mention').map(b=>b.billId);
  const needHistory=['overview','sports','tribal','charitable','pull-tabs','racing','other','timeline'].includes(view);
  const needMembers=view==='members';
  const needEvidence=needMembers||needHistory||view==='sources';
  const evidence=needEvidence?(await client.query<Evidence>(EVIDENCE_SQL,[[...new Set([...allIds,...ids])],knownTopics,'us-mn'])).rows:[];
  const stages=needHistory?(await client.query<Stage>(STAGES_SQL,[ids])).rows:[];
  const rolls=needHistory?(await client.query<Roll>(ROLLS_SQL,[ids])).rows:[];
  const focus=scope.find(b=>b.billId===selectedBill);
  const versions=focus?(await client.query<Version>(VERSIONS_SQL,[[focus.billId]])).rows:[];
  const authors=focus?(await client.query<Author>(AUTHORS_SQL,[[focus.billId]])).rows:[];
  const memberRows=needMembers?(await client.query<DirectoryMembership>(DIRECTORY_SQL)).rows:[];
  const lrlIdentities=needMembers&&session==='2027-2028-projected'?(await client.query<{external_key:string;legislator_id:string}>(LRL_IDENTITIES_SQL)).rows:[];
  // Use the exact same accepted, archived policy review as the legislator
  // profile. No fixture-derived positions, raw-HTML interpretation or scoring.
  const projectedPolicies:Record<string,PolicyItem[]>={};
  let projectedOlsonGambling:OlsonHistoricalGamblingDecision[]=[];
  if(needMembers&&session==='2027-2028-projected'){
    const roster=previewRoster();
    for(const pin of GAMBLING_POLICY_PINS){
      const member=roster.find(m=>m.lrlId===pin.lrlId&&m.seat===pin.seat&&m.name===pin.memberName);
      if(!member)continue;
      const result=await client.query<ArchiveRow>(PREVIEW_ARCHIVE_SQL,archiveParams(member.lrlId));
      projectedPolicies[member.lrlId]=reviewPreviewArchive(member,result.rows).policies.filter(p=>p.topic===pin.statement.topic&&p.source===pin.sourceUrl&&p.bodySha===pin.sourceBodySha256&&p.exactQuote===pin.statement.exactQuote);
    }
    // Separately display retained Michigan history for the projected member.
    // Do not put these noncanonical decisions into member totals, filters,
    // statements, benchmarking, position classifications or forecasts.
    const olson=roster.find(m=>m.lrlId==='15701');
    if(olson){
      // Preserve the read-only workspace transaction and prior valid batches
      // if one of the three bounded proof reads fails.
      const boundedRead=async <T extends QueryResultRow>(sql:string,params:unknown[]):Promise<T[]>=>{
        await client.query('SAVEPOINT olson_gambling_read');
        try{
          const result=await client.query<T>(sql,params);
          await client.query('RELEASE SAVEPOINT olson_gambling_read');
          return result.rows;
        }catch{
          await client.query('ROLLBACK TO SAVEPOINT olson_gambling_read');
          await client.query('RELEASE SAVEPOINT olson_gambling_read');
          return [];
        }
      };
      const old=await boundedRead<OlsonOriginalRow>(OLSON_RETAINED_ORIGINALS_SQL,governmentOriginalParams(olson.lrlId));
      const state=await boundedRead<OlsonStateOriginalRow>(OLSON_STATE_ORIGINALS_SQL,olsonStateOriginalParams());
      const gambling=await boundedRead<OlsonGamblingOriginalRow>(OLSON_GAMBLING_ORIGINALS_SQL,olsonGamblingOriginalParams());
      const reviewed=reviewRetainedOlsonProfile(olson,old,reviewGovernmentOriginals(olson,old).documents,state,gambling);
      if(reviewed?.state==='ready')projectedOlsonGambling=selectOlsonHistoricalGamblingDecisions(olson.lrlId,reviewed.decisions);
    }
  }
  const voteCounts=needMembers?(await client.query<{membership_id:string;votes:number;yeas:number;nays:number;conflicts:number;held:number}>(MEMBER_VOTES_SQL,[allIds,GAMBLING_NAMED_CHOICE_HOLDS_JSON])).rows:[];
  const roles=needMembers?(await client.query<{membership_id:string;committees:string[]}>(ROLES_SQL)).rows:[];
  const voteBy=new Map(voteCounts.map(r=>[r.membership_id,r]));
  const roleBy=new Map(roles.map(r=>[r.membership_id,r.committees]));
  const byMember=new Map<string,Evidence[]>();
  for(const e of evidence)if(e.membership_id){const list=byMember.get(e.membership_id)??[];list.push(e);byMember.set(e.membership_id,list);}
  const members:Member[]=memberRows.map(m=>{
    const records=byMember.get(m.membership_id)??[];
    // Preserve stored explicit statement directions, never derive them from votes, money or party.
    const statements=records.filter(e=>['related_statement','direct_statement','member_statement'].includes(e.kind)&&['official','member_primary'].includes(e.quality)&&(e.topic!==null&&knownTopics.includes(e.topic)||e.bill_id!==null&&bills.some(b=>b.billId===e.bill_id&&b.scope==='direct')));
    const v=voteBy.get(m.membership_id);
    return {...m,votes:v?.votes??0,yeas:v?.yeas??0,nays:v?.nays??0,conflicts:v?.conflicts??0,held:v?.held??0,records:records.length,supports:statements.filter(e=>e.stance==='supports').length,opposes:statements.filter(e=>e.stance==='opposes').length,committees:roleBy.get(m.membership_id)??[]};
  });
  const validSelection=(id:string)=>members.some(m=>m.membership_id===id&&(session==='all'||m.session_slug===session));
  const shared=needMembers&&left!==right&&validSelection(left)&&validSelection(right)?(await client.query<SharedGamblingVote>(SHARED_GAMBLING_SQL,[allIds,left,right])).rows:[];
  const forecasts=(view==='forecasts'||view==='overview'||view==='sports')?(await client.query<Forecast>(FORECASTS_SQL,[ownerId])).rows.filter(f=>f.bill_id?allIds.includes(f.bill_id):Boolean(classifyGamblingBill(f.label??'')?.scope==='direct')):[];
  const finance=view==='finance'?financeLeads((await client.query<FinanceRow>(FINANCE_SQL)).rows):[];
  const exactFinance=view==='finance'?(await client.query<ExactFinance>(EXACT_FINANCE_SQL)).rows.filter(r=>gamingFinanceLead(r.counterparty)):[];
  const unifiedGamblingReceipts=readVerifiedMinnesotaGamblingReceipts({limit:25});
  return {existing,bills,scope,sessions,stages,rolls,focus,versions,authors,evidence,members,forecasts,finance,exactFinance,shared,lrlIdentities,projectedPolicies,projectedOlsonGambling,projectedMinnesotaGambling,unifiedGamblingReceipts};
 }finally{try{await client.query('ROLLBACK');}finally{client.release();}}
}
