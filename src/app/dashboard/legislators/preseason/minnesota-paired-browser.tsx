'use client';
import {useMemo,useState} from 'react';
import type {MinnesotaPairedVote} from '@/legislators/preseason-minnesota-paired-reader';
import {governmentOriginalHref} from '@/legislators/preseason-original-link';
import preview from './preview.module.css';

const PAGE_SIZE=25;
export default function MinnesotaPairedBrowser({records,memberId}:{records:readonly MinnesotaPairedVote[];memberId:string}){
 const [search,setSearch]=useState(''),[choice,setChoice]=useState('all'),[page,setPage]=useState(1);
 const matched=useMemo(()=>records.filter(v=>(choice==='all'||v.choice===choice)&&(!search.trim()||[v.bill,v.publisherDate,v.sessionKey,v.page,v.question,v.outcome].some(x=>x.toLowerCase().includes(search.trim().toLowerCase())))),[records,search,choice]);
 const pages=Math.max(1,Math.ceil(matched.length/PAGE_SIZE)),current=Math.min(page,pages);
 return <section aria-label="Paired Minnesota House votes">
  <div className={preview.olsonControls}>
   <label>Search reviewed votes<input type="search" value={search} placeholder="Bill, date, question or outcome" onChange={e=>{setSearch(e.target.value);setPage(1);}}/></label>
   <label>Named choice<select value={choice} onChange={e=>{setChoice(e.target.value);setPage(1);}}><option value="all">All named choices</option><option value="yea">Yes</option><option value="nay">No</option></select></label>
  </div>
  <div className={preview.olsonPager}>
   <p role="status" aria-live="polite">{matched.length?((current-1)*PAGE_SIZE+1)+'–'+Math.min(current*PAGE_SIZE,matched.length)+' of '+matched.length:'No matching votes'}</p>
   <button type="button" onClick={()=>{setSearch('');setChoice('all');setPage(1);}}>Clear filters</button>
  </div>
  <div className={preview.records}>{matched.slice((current-1)*PAGE_SIZE,current*PAGE_SIZE).map(v=><details className={preview.record} key={v.key}>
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
