'use client';
import {useMemo,useState} from 'react';
import {DEFAULT_OLSON_FILTERS,filterOlsonDecisions,OLSON_PAGE_SIZE,type OlsonDecision,type OlsonFilters} from '@/legislators/preseason-olson-decisions';
import preview from './preview.module.css';
import {governmentOriginalHref} from '@/legislators/preseason-original-link';

export default function OlsonDecisionBrowser({records,originalMemberId}:{records:readonly OlsonDecision[];originalMemberId?:string}){
 const [filters,setFilters]=useState<OlsonFilters>(DEFAULT_OLSON_FILTERS);
 const [page,setPage]=useState(1);
 const result=useMemo(()=>filterOlsonDecisions(records,filters,page),[records,filters,page]);
 const change=<K extends keyof OlsonFilters,>(key:K,value:OlsonFilters[K])=>{
  setFilters(previous=>({...previous,[key]:value}));setPage(1);
 };
 if(!records.length)return null;
 return <section aria-label="Historical Michigan House decisions">
  <div className={preview.olsonControls}>
   <label>Search decisions<input type="search" value={filters.query} placeholder="Bill, question, committee…" onChange={e=>change('query',e.target.value)}/></label>
   <label>Record type<select value={filters.kind} onChange={e=>change('kind',e.target.value as OlsonFilters['kind'])}><option value="all">All decisions</option><option value="floor">Floor votes</option><option value="committee">Committee decisions</option></select></label>
   <label>Year<select value={filters.year} onChange={e=>change('year',e.target.value as OlsonFilters['year'])}><option value="all">Both years</option><option>2011</option><option>2012</option></select></label>
   <label>Named choice<select value={filters.choice} onChange={e=>change('choice',e.target.value as OlsonFilters['choice'])}><option value="all">All named choices</option><option value="yea">Yes</option><option value="nay">No</option></select></label>
  </div>
  <div className={preview.olsonPager}>
   <p role="status" aria-live="polite">{result.total?((result.current-1)*OLSON_PAGE_SIZE+1)+'–'+Math.min(result.current*OLSON_PAGE_SIZE,result.total)+' of '+result.total:'No matching decisions'}{result.total!==records.length?' ('+records.length+' available)':''}</p>
   <button type="button" onClick={()=>{setFilters(DEFAULT_OLSON_FILTERS);setPage(1);}}>Clear filters</button>
  </div>
  <div className={preview.records}>{result.records.map(v=><details className={preview.record} key={v.key}>
   <summary><strong>{v.bill??'Non-bill question'} · {v.choice==='yea'?'Yes':'No'}</strong> · {v.date} · {v.kind==='committee'?'Committee: ':''}{v.action}</summary>
   <p>{v.question}{v.topic?' · '+v.topic:''}</p>
   {v.kind==='floor'?<p>Floor roll {v.roll} · Printed tally {v.yeas} Yes / {v.nays} No · {v.outcome}</p>:<><p>{v.committee} · Named-list tally {v.yeas} Yes / {v.nays} No · {v.outcome}</p><p className={preview.note}>Journal report date {v.date}; individual committee action date not separately stated.{v.adjacentMeetingDate?' Adjacent meeting context: '+v.adjacentMeetingDate+' (not an independently verified action date).':''}</p></>}
   <p>Journal {v.journalNumber}, printed pages {v.firstPrintedPage}–{v.lastPrintedPage}</p>
   <p><a href={v.sourceUrl+'#page='+v.firstPdfPage} target="_blank" rel="noreferrer">Official {v.kind==='floor'?'named roll call':'committee report'} ↗</a></p>
   {originalMemberId?<p><a href={governmentOriginalHref(originalMemberId,v.receiptSha)}>Download verified retained journal PDF (owner only)</a></p>:null}
   <p className={preview.note}>{v.method}. Exact retained original SHA-256: <code>{v.bodySha256}</code> · Receipt SHA-256: <code>{v.receiptSha}</code>. Question and topic are reviewed descriptions; not a vote on every provision or a current position. No forecasting use.</p>
  </details>)}</div>
  {result.pages>1?<nav className={preview.olsonPager} aria-label="Historical decision pages"><button type="button" disabled={result.current===1} onClick={()=>setPage(result.current-1)}>Previous</button><span>Page {result.current} of {result.pages}</span><button type="button" disabled={result.current===result.pages} onClick={()=>setPage(result.current+1)}>Next</button></nav>:null}
 </section>;
}
