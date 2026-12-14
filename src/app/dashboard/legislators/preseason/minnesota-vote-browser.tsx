'use client';
import {useMemo,useState} from 'react';
import {DEFAULT_MINNESOTA_FILTERS,MINNESOTA_PAGE_SIZE,filterMinnesotaDisplay,hasDisputedTally,type MinnesotaDisplayVote,type MinnesotaFilters} from '@/legislators/preseason-minnesota-display';
import preview from './preview.module.css';
import {governmentOriginalHref} from '@/legislators/preseason-original-link';

export default function MinnesotaVoteBrowser({records,evidenceKind,originalMemberId}:{records:readonly MinnesotaDisplayVote[];evidenceKind:MinnesotaDisplayVote['kind'];originalMemberId?:string}){
 const [filters,setFilters]=useState< MinnesotaFilters >(DEFAULT_MINNESOTA_FILTERS);
 const [page,setPage]=useState(1);
 const result=useMemo(()=>filterMinnesotaDisplay(records,evidenceKind,filters,page),[records,evidenceKind,filters,page]);
 const change=<K extends keyof MinnesotaFilters,>(key:K,value:MinnesotaFilters[K])=>{
  setFilters(previous=>({...previous,[key]:value}));setPage(1);
 };
 const name=evidenceKind==='sampled'?'Sampled Minnesota House votes':'Original-replayed Minnesota House votes';
 if(!result.available)return null;
 return <section aria-label={name}>
  <div className={preview.olsonControls}>
   <label>Search votes<input type="search" value={filters.query} placeholder="Bill, date, district or page" onChange={e=>change('query',e.target.value)}/></label>
   <label>Prior session<select value={filters.session} onChange={e=>change('session',e.target.value)}><option value="all">All sessions</option>{result.sessions.map(s=><option key={s} value={s}>{s}</option>)}</select></label>
   <label>Named choice<select value={filters.choice} onChange={e=>change('choice',e.target.value as MinnesotaFilters['choice'])}><option value="all">All named choices</option><option value="yea">Yes</option><option value="nay">No</option></select></label>
  </div>
  <div className={preview.olsonPager}>
   <p role="status" aria-live="polite">{result.total?((result.current-1)*MINNESOTA_PAGE_SIZE+1)+'–'+Math.min(result.current*MINNESOTA_PAGE_SIZE,result.total)+' of '+result.total:'No matching votes'}{result.total!==result.available?' ('+result.available+' available)':''}</p>
   <button type="button" onClick={()=>{setFilters(DEFAULT_MINNESOTA_FILTERS);setPage(1);}}>Clear filters</button>
  </div>
  <div className={preview.records}>{result.records.map(v=><details key={v.key} className={preview.record}>
   <summary><strong>{v.bill} · {v.choice==='yea'?'Yes':'No'}</strong> · {v.date} · {v.session}</summary>
   <p>{v.session} · Minnesota House {v.district} · Journal page {v.page} · {v.kind==='recovered'&&hasDisputedTally(originalMemberId,v.key)?'Tally withheld. The House roll call and journal disagree.':<>Printed tally {v.yeas} Yes / {v.nays} No</>}</p>
   {v.kind==='sampled'?<>
    <p className={preview.note}>Printed name {v.sourceName}. Question, action type and outcome not independently verified. Do not infer passage or a policy position from this named choice.</p>
    <p><a href={v.sourceUrl} target="_blank" rel="noreferrer">Open official historical roll call ↗</a> · <a href={v.identityUrl} target="_blank" rel="noreferrer">LRL prior-service identity ↗</a></p>
    <details className={preview.note}><summary>Source verification details</summary>
     <p>Earlier observed source checksum: <code>{v.bodySha}</code></p><p>Observed {v.observedAt}</p>
     <p>Document checksum: <code>{v.documentSha}</code></p><p>Review checksum: <code>{v.reviewSha}</code></p><p>Collection checksum: <code>{v.manifestSha}</code></p>
    </details>
   </>:<>
    <p>Historical party {v.party}. Exact motion, topic and outcome require further review.</p>
    <p><a href={v.sourceUrl} target="_blank" rel="noreferrer">Official roll call ↗</a> · {v.exactByteMatch?'Original matches earlier checksum':'Publisher response changed; named choice replay matched'}</p>
    {originalMemberId?<p><a href={governmentOriginalHref(originalMemberId,v.receiptSha)}>Download retained roll-call HTML as text (owner only)</a></p>:null}
    <p className={preview.note}>Original SHA-256: <code>{v.bodySha}</code> · Receipt SHA-256: <code>{v.receiptSha}</code></p>
   </>}
  </details>)}</div>
  {result.pages>1?<nav className={preview.olsonPager} aria-label={name+' pages'}><button type="button" disabled={result.current===1} onClick={()=>setPage(result.current-1)}>Previous</button><span>Page {result.current} of {result.pages}</span><button type="button" disabled={result.current===result.pages} onClick={()=>setPage(result.current+1)}>Next</button></nav>:null}
 </section>;
}
