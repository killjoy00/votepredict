'use client';
import {useMemo,useState} from 'react';
import type {ComparedBlock,Comparison,TextRun} from '@/bills/compare';
import styles from './compare.module.css';

function TextRuns({runs,side}:{runs:TextRun[];side:'before'|'after'|'inline'}){
  return <>{runs.filter(r=>side==='before'?r.kind!=='add':side==='after'?r.kind!=='remove':true).map((r,i)=>r.kind==='equal'?<span key={i}>{r.text}</span>:r.kind==='add'?<ins key={i} className={styles.add}>{r.text}</ins>:<del key={i} className={styles.remove}>{r.text}</del>)}</>;
}
function BlockView({block,mode,expanded,onToggle}:{block:ComparedBlock;mode:'side'|'inline';expanded:boolean;onToggle:()=>void}){
  return <article id={block.id} className={styles.block} tabIndex={-1}>
    <header><div><span className={styles.kicker}>{block.label}</span><strong className={styles[block.kind]}>{block.kind==='added'?'+ Added':block.kind==='removed'?'− Removed':block.kind==='modified'?'± Modified':'= Unchanged'}</strong></div><div className={styles.cues}>{block.cues.map(c=><span key={c}>{c}</span>)}{block.possibleMove?<span>Matching text elsewhere; possible move</span>:null}{block.coarse?<span>Broad diff window</span>:null}</div><button className={styles.secondary} onClick={onToggle} aria-expanded={expanded}>{expanded?'Collapse':'Expand context'}</button></header>
    {expanded?<>{mode==='side'?<div className={styles.sideBySide}><div aria-label="Baseline text">{block.before?<TextRuns runs={block.runs} side="before"/>:<em>No corresponding baseline text</em>}</div><div aria-label="Comparison text">{block.after?<TextRuns runs={block.runs} side="after"/>:<em>No corresponding comparison text</em>}</div></div>:null}<div className={mode==='side'?styles.mobileInline:styles.inline}><TextRuns runs={block.runs} side="inline"/></div></>:<p className={styles.preview}>{(block.after||block.before).slice(0,180)}{Math.max(block.after.length,block.before.length)>180?'…':''}</p>}
  </article>;
}
export function ComparisonViewer({comparison,originals,shareHref}:{comparison:Comparison;originals:{before:string;after:string};shareHref:string}){
  const [mode,setMode]=useState<'side'|'inline'>('side');
  const [raw,setRaw]=useState(false);
  const [showAll,setShowAll]=useState(false);
  const [query,setQuery]=useState('');
  const [open,setOpen]=useState<Record<string,boolean>>({});
  const [active,setActive]=useState('');
  const [status,setStatus]=useState('');
  const [cue,setCue]=useState('');
  const changed=useMemo(()=>comparison.blocks.filter(b=>b.kind!=='unchanged'),[comparison]);
  const visible=useMemo(()=>comparison.blocks.filter(b=>(showAll||b.kind!=='unchanged'||!!query.trim())&&(!cue||b.cues.includes(cue as ComparedBlock['cues'][number]))&&(!query.trim()||(b.before+' '+b.after+' '+b.label).toLowerCase().includes(query.trim().toLowerCase()))),[comparison,showAll,query,cue]);
  const count=(kind:ComparedBlock['kind'])=>changed.filter(b=>b.kind===kind&&b.structural).length;
  const cues=[...new Set(changed.flatMap(b=>b.cues))];
  const navigate=(id:string)=>{
    setActive(id);setOpen(x=>({...x,[id]:true}));
    const node=document.getElementById(id);
    node?.scrollIntoView({block:'start',behavior:'auto'});node?.focus({preventScroll:true});
  };
  const next=(step:number)=>{
    const i=visible.findIndex(b=>b.id===active);
    if(visible.length)navigate(visible[(i<0?(step>0?0:visible.length-1):(i+step+visible.length)%visible.length)].id);
  };
  async function copy(value:string){
    try{await navigator.clipboard.writeText(value);setStatus('Copied.');}
    catch{setStatus('Clipboard unavailable. Select the displayed text and use your device’s copy command.');}
  }
  const changesText=()=>visible.filter(b=>b.kind!=='unchanged').map(b=>b.label+' — '+b.kind+'\n'+b.runs.filter(r=>r.kind!=='equal').map(r=>(r.kind==='add'?'+ ':'− ')+r.text).join('\n')).join('\n\n');
  return <>
    <section className={styles.panel} aria-label="Deterministic change summary">
      <div className={styles.sectionHeader}><div><span className={styles.kicker}>Textual change overview</span><h2>{changed.length===0?'No normalized textual differences':changed.length+' changed text block'+(changed.length===1?'':'s')}</h2></div><button className={styles.secondary} onClick={()=>copy(new URL(shareHref,window.location.origin).href)}>Copy comparison link</button></div>
      <div className={styles.metrics}>{comparison.structured?<><div><span>Sections added</span><strong>{count('added')}</strong></div><div><span>Sections removed</span><strong>{count('removed')}</strong></div><div><span>Sections modified</span><strong>{count('modified')}</strong></div><div><span>Matched subdivisions modified</span><strong>{changed.reduce((sum,b)=>sum+b.subdivisionsModified,0)}</strong></div></>:<div><span>Structure</span><strong>Full text</strong><small>Reliable section alignment unavailable</small></div>}</div>
      {comparison.formattingOnly?<p className={styles.note}>Originals differ only after supported layout normalization. Inspect original text to see the exact formatting.</p>:null}
      {comparison.coarse?<p className={styles.notice}>Large or repetitive text required a bounded broad comparison window. All text is retained; highlighting may be less granular.</p>:null}
      {cues.length?<div className={styles.filterCues}><span>Textual cues (not legal findings):</span><button className={styles.secondary} aria-pressed={!cue} onClick={()=>setCue('')}>All</button>{cues.map(c=><button key={c} className={styles.secondary} aria-pressed={cue===c} onClick={()=>setCue(cue===c?'':c)}>{c} · {changed.filter(b=>b.cues.includes(c)).length}</button>)}</div>:null}
      <p className={styles.note}>Section counts depend on parsed headings. Reordering may appear as removal and addition; same-day or undated editions have no inferred publication order. Cues flag nearby wording, not significance or intent.</p>
    </section>
    <section className={styles.panel} aria-label="Comparison reading workspace">
      <div className={styles.toolbar}>
        <div className={styles.tabs}><button aria-pressed={!raw&&mode==='side'} onClick={()=>{setMode('side');setRaw(false);}}>Aligned view</button><button aria-pressed={!raw&&mode==='inline'} onClick={()=>{setMode('inline');setRaw(false);}}>Inline view</button><button aria-pressed={raw} onClick={()=>setRaw(true)}>Original text</button></div>
        {!raw?<><label className={styles.search}>Find text or section<input type="search" value={query} maxLength={160} placeholder="Search within both versions" onChange={e=>{setQuery(e.target.value);setActive('');}}/></label><label className={styles.check}><input type="checkbox" checked={showAll} onChange={e=>setShowAll(e.target.checked)}/> Include unchanged sections</label><div className={styles.controls}><button className={styles.secondary} disabled={!visible.length} onClick={()=>next(-1)}>↑ Previous</button><button className={styles.secondary} disabled={!visible.length} onClick={()=>next(1)}>↓ Next</button><button className={styles.secondary} onClick={()=>copy(changesText())} disabled={!visible.some(b=>b.kind!=='unchanged')}>Copy visible changes</button></div></>:null}
        <span role="status" className={styles.note}>{status}</span>
      </div>
      {raw?<div className={styles.originals}>{(['before','after'] as const).map(side=><details key={side}><summary>{side==='before'?'From / original stored baseline':'To / original stored comparison'}</summary><button className={styles.secondary} onClick={()=>copy(originals[side])}>Copy original</button><pre>{originals[side]}</pre></details>)}</div>:<>
        <div className={styles.legend}><span className={styles.remove}>− Removed (struck through)</span><span className={styles.add}>+ Added (underlined)</span><span>Unmarked = unchanged</span></div>
        <div className={styles.reader}><aside className={styles.index}><h3>Change navigator</h3><p>{visible.length} matching block{visible.length===1?'':'s'}{active?' · '+(visible.findIndex(b=>b.id===active)+1)+' selected':''}</p><div>{visible.map(b=><button key={b.id} aria-current={active===b.id?'location':undefined} onClick={()=>navigate(b.id)}><span>{b.kind==='added'?'+':b.kind==='removed'?'−':b.kind==='modified'?'±':'='}</span>{b.label}</button>)}</div></aside><div className={styles.document}>
          {mode==='side'?<div className={styles.columnLabels}><span>From / baseline</span><span>To / comparison</span></div>:null}
          {visible.length===0?<p className={styles.notice}>{changed.length===0&&!query&&!cue?'No changes to display. Include unchanged sections or inspect original text.':'No text blocks match the current filters.'}</p>:null}
          {visible.map(b=><BlockView key={b.id} block={b} mode={mode} expanded={open[b.id]??(b.kind!=='unchanged'&&Math.max(b.before.length,b.after.length)<16000)} onToggle={()=>setOpen(x=>({...x,[b.id]:!(x[b.id]??(b.kind!=='unchanged'&&Math.max(b.before.length,b.after.length)<16000))}))}/>)}
        </div></div></>}
    </section>
  </>;
}
