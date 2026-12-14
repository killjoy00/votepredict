'use client';
import {useMemo,useState} from 'react';
import type {MinnesotaPairedVote} from '@/legislators/preseason-minnesota-paired-reader';
import {governmentOriginalHref} from '@/legislators/preseason-original-link';
import preview from './preview.module.css';

import {minnesotaPairedView,type MinnesotaChoiceFilter} from '@/legislators/preseason-minnesota-paired-view';

export default function MinnesotaPairedBrowser({records,memberId}:{records:readonly MinnesotaPairedVote[];memberId:string}){
 const [search,setSearch]=useState(''),[choice,setChoice]=useState<MinnesotaChoiceFilter>('all'),[page,setPage]=useState(1);
 const {matchedCount,pages,current,first,last,rows}=useMemo(()=>minnesotaPairedView(records,search,choice,page),[records,search,choice,page]);
 return <section aria-label="Paired Minnesota House votes">
  <div className={preview.olsonControls}>
   <label>Search reviewed votes<input type="search" value={search} placeholder="Bill, date, question or outcome" onChange={e=>{setSearch(e.target.value);setPage(1);}}/></label>
   <label>Named choice<select value={choice} onChange={e=>{setChoice(e.target.value as MinnesotaChoiceFilter);setPage(1);}}><option value="all">All named choices</option><option value="yea">Yes</option><option value="nay">No</option></select></label>
  </div>
  <div className={preview.olsonPager}>
   <p role="status" aria-live="polite">{matchedCount?first+'–'+last+' of '+matchedCount:'No matching votes'}</p>
   <button type="button" onClick={()=>{setSearch('');setChoice('all');setPage(1);}}>Clear filters</button>
  </div>
  <div className={preview.records}>{rows.map(v=><details className={preview.record} key={v.key}>
   <summary><strong>{v.bill} · {v.choice==='yea'?'Yes':'No'}</strong> · {v.publisherDate}</summary>
   <p>Publisher vote date {v.publisherDate} · House session key {v.sessionKey} · Printed journal pages {v.printedPages.join('–')}</p>
   <p><strong>Recorded question:</strong> {v.question}</p><p><strong>Recorded outcome:</strong> {v.outcome}</p>
   <p>Printed tally: {v.yeas} Yes / {v.nays} No · Member choice: {v.choice==='yea'?'Yes':'No'}</p>
   <p className={preview.note}>{v.priorSemantic==='prior-strong'?'Prior strong review':'Previously reviewed staged record'}{v.sharedSource?' · Shared source, separately mapped choice':''}{v.aliasReview?' · Exact legacy alias retained':''}{v.layoutBlock!==null?' · Literal journal layout':''}. Historical reference only.</p>
   <p><a href={v.detail.sourceUrl} target="_blank" rel="noreferrer">Official roll call ↗</a> · <a href={v.journal.sourceUrl} target="_blank" rel="noreferrer">Official journal ↗</a></p>
   <p><a href={governmentOriginalHref(memberId,v.detail.receiptSha)}>Download retained roll-call original</a> · <a href={governmentOriginalHref(memberId,v.journal.receiptSha)}>Download retained journal original</a></p>
   <details className={preview.note}><summary>Receipt and identity details</summary>
    <p>Canonical key: <code>{v.key}</code> · Publisher panel: <code>{v.publisherPanel}</code></p>
    <p>Roll-call original: <code>{v.detail.bodySha}</code> · Receipt: <code>{v.detail.receiptSha}</code></p>
    <p>Journal original: <code>{v.journal.bodySha}</code> · Receipt: <code>{v.journal.receiptSha}</code></p>
   </details>
  </details>)}</div>
  {pages>1?<nav aria-label="Paired vote pages" className={preview.olsonPager}><button type="button" disabled={current===1} onClick={()=>setPage(current-1)}>Previous</button><span>Page {current} of {pages}</span><button type="button" disabled={current===pages} onClick={()=>setPage(current+1)}>Next</button></nav>:null}
 </section>;
}
