/** Prospective descriptive scoring; not an evaluation of historical replays or a serving change. */
export interface AccuracyRow {
  event_id:string;forecast_id:string;revision_id:string;revision_number:number;research_mode:'quick'|'deep';
  model_version:string|null;generated_at:string;occurred_on:string;session_name:string;chamber_name:string;
  membership_id:string;bill_identifier:string;bill_title:string;source_url:string;
  prediction_present:boolean;yes_probability:number|null;actual_choice:string|null;
}
export const MEMBER_ACCURACY_SQL=`
  WITH candidates AS (
    SELECT v.id AS event_id,f.id AS forecast_id,r.id AS revision_id,r.revision_number,
      r.research_mode,r.model_version,r.generated_at,v.occurred_on,v.session_id,v.chamber_id,v.bill_id,v.source_document_id,
      row_number() OVER(PARTITION BY v.id,r.research_mode
        ORDER BY r.generated_at DESC,r.created_at DESC,r.revision_number DESC,r.id DESC) AS rn
      FROM forecasts f
      JOIN forecast_resolutions fr ON fr.forecast_id=f.id AND fr.resolution_kind='official_passage'
      JOIN vote_events v ON v.id=fr.vote_event_id AND v.bill_id=f.bill_id
        AND v.chamber_id=f.target_chamber_id AND v.session_id=f.session_id AND v.is_passage
      JOIN chambers c ON c.id=v.chamber_id
      JOIN forecast_revisions r ON r.forecast_id=f.id
     WHERE f.owner_user_id=$2 AND f.target_type='bill'
       AND ((c.slug='house' AND f.target_kind='house_floor_passage') OR
            (c.slug='senate' AND f.target_kind='senate_floor_passage'))
       AND r.generated_at IS NOT NULL AND r.research_mode IN ('quick','deep')
       AND (r.generated_at AT TIME ZONE 'UTC')::date<v.occurred_on
       AND (r.created_at AT TIME ZONE 'UTC')::date<v.occurred_on
       AND (f.created_at AT TIME ZONE 'UTC')::date<v.occurred_on
  ), selected AS MATERIALIZED (
    SELECT * FROM candidates WHERE rn=1
  ), target AS (
    SELECT x.event_id,x.research_mode,min(m.id::text)::uuid AS membership_id
      FROM selected x JOIN memberships m ON m.legislator_id=$1
       AND m.session_id=x.session_id AND m.chamber_id=x.chamber_id
     GROUP BY x.event_id,x.research_mode
     HAVING count(*)=1
  )
  SELECT x.event_id,x.forecast_id,x.revision_id,x.revision_number,x.research_mode,x.model_version,
         to_char(x.generated_at AT TIME ZONE 'UTC','YYYY-MM-DD HH24:MI:SS') AS generated_at,
         x.occurred_on::text,s.name AS session_name,c.name AS chamber_name,t.membership_id,
         b.identifier AS bill_identifier,b.title AS bill_title,sd.source_url,
         p.id IS NOT NULL AS prediction_present,p.yes_probability,actual.choice AS actual_choice
    FROM selected x JOIN target t ON t.event_id=x.event_id AND t.research_mode=x.research_mode
    JOIN legislative_sessions s ON s.id=x.session_id
    JOIN chambers c ON c.id=x.chamber_id
    JOIN bills b ON b.id=x.bill_id AND b.session_id=x.session_id
    JOIN source_documents sd ON sd.id=x.source_document_id
    LEFT JOIN forecast_member_predictions p ON p.revision_id=x.revision_id AND p.membership_id=t.membership_id
       AND (p.created_at AT TIME ZONE 'UTC')::date<x.occurred_on
    CROSS JOIN LATERAL (
      SELECT count(*)::int AS n,CASE WHEN count(DISTINCT mv.choice)=1 THEN min(mv.choice) END AS choice
      FROM member_votes mv WHERE mv.vote_event_id=x.event_id AND mv.membership_id=t.membership_id
    ) actual
   WHERE p.id IS NOT NULL OR actual.n>0
   ORDER BY x.occurred_on DESC,x.event_id,x.research_mode
`;

export type AccuracyParams=Record<string,string|string[]|undefined>;
export type AccuracyFilters={mode:'quick'|'deep';model:string;term:string;page:number};
function scalar(v:string|string[]|undefined){return typeof v==='string'?v:'';}
export function accuracyFilters(p:AccuracyParams,rows:AccuracyRow[]):AccuracyFilters{
  const mode=scalar(p.mode)==='deep'?'deep':'quick',model=scalar(p.model),term=scalar(p.term),page=scalar(p.page);
  const scoped=rows.filter(r=>r.research_mode===mode);
  return {mode,model:scoped.some(r=>r.model_version===model)?model:'all',
    term:scoped.some(r=>r.membership_id===term)?term:'all',page:/^\d{1,6}$/.test(page)?Math.max(1,Number(page)):1};
}
export function accuracyRows(rows:AccuracyRow[],f:AccuracyFilters){
  return rows.filter(r=>r.research_mode===f.mode&&(f.model==='all'||r.model_version===f.model)&&(f.term==='all'||r.membership_id===f.term));
}
export function validProbability(value:unknown):value is number{
  return typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=1;
}
export function accuracyStatus(r:AccuracyRow):'scored'|'missing_prediction'|'cannot_predict'|'unknown_outcome'{
  if(!r.prediction_present)return 'missing_prediction';
  if(!validProbability(r.yes_probability))return 'cannot_predict';
  if(r.actual_choice!=='yea'&&r.actual_choice!=='nay')return 'unknown_outcome';
  return 'scored';
}
export function accuracySummary(rows:AccuracyRow[]){
  const bins=Array.from({length:5},(_,i)=>({low:i/5,high:(i+1)/5,n:0,pSum:0,yes:0}));
  let n=0,correct=0,brier=0,logloss=0,missing=0,cannot=0,unknown=0;
  for(const r of rows){
    const status=accuracyStatus(r);
    if(status==='missing_prediction'){missing++;continue;}
    if(status==='cannot_predict'){cannot++;continue;}
    if(status==='unknown_outcome'){unknown++;continue;}
    const p=r.yes_probability!,y=r.actual_choice==='yea'?1:0;
    n++;correct+=Number((p>=0.5?1:0)===y);brier+=(p-y)**2;
    const clipped=Math.max(1e-9,Math.min(1-1e-9,p));logloss-=y*Math.log(clipped)+(1-y)*Math.log(1-clipped);
    const bin=bins[Math.min(4,Math.floor(p*5))];bin.n++;bin.pSum+=p;bin.yes+=y;
  }
  return {records:rows.length,n,correct,accuracy:n?correct/n:undefined,brier:n?brier/n:undefined,logloss:n?logloss/n:undefined,missing,cannot,unknown,
    bins:bins.map(b=>({low:b.low,high:b.high,n:b.n,meanPrediction:b.n?b.pSum/b.n:undefined,observedYes:b.n?b.yes/b.n:undefined}))};
}
export function accuracyPage(rows:AccuracyRow[],request:number){
  const size=30,pages=Math.max(1,Math.ceil(rows.length/size)),page=Math.max(1,Math.min(pages,request)),offset=(page-1)*size;
  return {rows:rows.slice(offset,offset+size),total:rows.length,pages,page,offset};
}
export function accuracyQuery(f:AccuracyFilters,page:number){
  const p=new URLSearchParams();
  if(f.mode==='deep')p.set('mode','deep');
  if(f.model!=='all')p.set('model',f.model);
  if(f.term!=='all')p.set('term',f.term);
  if(page>1)p.set('page',String(page));
  return p.toString()?'?'+p.toString():'';
}
