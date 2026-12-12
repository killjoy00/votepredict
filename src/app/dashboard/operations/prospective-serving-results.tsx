import React from 'react';
import type { ScorecardRevision } from '@/operations/scorecard';

export function ProspectiveServingResults({rows}:{rows:readonly ScorecardRevision[]}) {
  return (
    <section className="panel" aria-label="Prospective Quick serving results">
      <div className="panel-heading"><div><span className="kicker">2027–28 prospective validation</span><h2>Individual serving forecast results</h2></div><span>{rows.length} resolved forecast{rows.length===1?'':'s'}</span></div>
      <p className="panel-copy">Latest strictly pre-vote Quick revision per resolved system forecast. These are individual serving results, not the sealed primary experimental comparison.</p>
      {rows.length===0 ? <p>No eligible linked official floor outcomes yet.</p> : rows.map(row=>
        <div key={row.revisionId} className="revision-score">
          <div><strong>{row.targetLabel}</strong><small>{row.chamberName} · official {row.actualYes} Yes on {row.actualOccurredOn}</small></div>
          <span>r{row.revisionNumber} · Quick</span><span>{row.actualPassed===null?'—':row.actualPassed?'Passed':'Failed'}</span>
          <span>Passage Brier {row.passageBrier?.toFixed(3)??'—'}</span>
          <span>Member Brier {row.memberBrier?.toFixed(3)??'—'}</span><span>{row.memberResolved} scored</span>
        </div>)}
    </section>
  );
}
