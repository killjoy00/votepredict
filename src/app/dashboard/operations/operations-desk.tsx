'use client';

import { useEffect, useState } from 'react';
import { ReleaseSmokePanel } from './release-smoke-panel';

type QueueRow = {
  forecastId: string;
  targetLabel: string;
  chamberName: string;
  latestRevisionNumber?: number;
  latestPassageProbability?: number;
  createdAt: string;
  candidateVotes: number;
  prospectiveSystem?: boolean;
};

type Candidate = {
  id: string;
  occurredOn: string;
  yeaCount: number;
  nayCount: number;
  passed: boolean | null;
  motionText: string;
  externalKey: string;
};

type ShadowStatus = {
  scopeRevisions: number;
  eligibleRevisions: number;
  capturedRevisions: number;
  excludedRevisions: number;
  failedRevisions: number;
};

type ProductionEvidenceStatus = {
  session: string;
  forecasts: number;
  enabledSchedules: number;
  dueSchedules: number;
  revisions: number;
  resolvedForecasts: number;
  latestRevisionAt?: string;
};

type QuickAccrualAlert = {
  severity: 'warning' | 'error';
  code: string;
  message: string;
  family?: string;
};

type ShadowHealth = {
  captureIntegrity?: {incomplete:number;failed:number;unsealed:number};
  failureGraceHours: number;
  productionEvidence: ProductionEvidenceStatus;
  quickEvidence: ShadowStatus & {
    session: string;
    servingMemberModelVersion: string;
    state: 'armed' | 'active' | 'attention';
    memberShadows: number;
    movedMemberShadows: number;
    distinctMembersWithDirectionalEvidence: number;
    schemaMissingMemberShadows: number;
    alerts: QuickAccrualAlert[];
  };
  cap20: ShadowStatus & { session: string; frozenBaselineModelVersion: string };
  passageFragility: ShadowStatus & { session: string; servingMemberModelVersion: string };
};

type QuickScorecardGate = {
  status: 'awaiting_resolved_forecasts' | 'accruing' | 'ready_for_primary_scoring';
  primaryScoringAllowed: boolean;
  minimums: {
    resolvedForecasts: { observed: number; required: number; met: boolean };
    memberOutcomes: { observed: number; required: number; met: boolean };
    membersWithAppliedDirectionalEvidence: { observed: number; required: number; met: boolean };
  };
  metrics: unknown | null;
};

function percent(value: number | undefined) {
  return value === undefined ? '—' : `${Math.round(value * 100)}%`;
}

function ProspectiveShadowCapturePanel() {
  const [health, setHealth] = useState<ShadowHealth | null>(null);
  const [scorecard, setScorecard] = useState<QuickScorecardGate | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void Promise.all([
      fetch('/api/operations/prospective-shadow-health'),
      fetch('/api/operations/quick-evidence-prospective-scorecard'),
    ])
      .then(async ([healthResponse, scoreResponse]) => {
        const healthPayload = await healthResponse.json() as ShadowHealth & { error?: string };
        const scorePayload = await scoreResponse.json() as QuickScorecardGate & { error?: string };
        if (!healthResponse.ok) throw new Error(healthPayload.error || 'Could not load evaluation progress.');
        if (!scoreResponse.ok) throw new Error(scorePayload.error || 'Could not load Quick Evidence scorecard.');
        if (active) {
          setHealth(healthPayload);
          setScorecard(scorePayload);
        }
      })
      .catch((reason) => {
        if (active) setError(reason instanceof Error ? reason.message : 'Could not load evaluation progress.');
      });
    return () => { active = false; };
  }, []);

  return (
    <section className={`shadow-health ${error ? 'shadow-health-error' : ''}`} aria-label="2027 model evaluation">
      <div className="shadow-health-heading">
        <div><span>2027–28 prospective validation</span><strong>Evaluation progress</strong></div>
        <small>{health ? `Failure threshold: ${health.failureGraceHours}h` : error ? 'unavailable' : 'loading…'}</small>
      </div>
      {error ? <p>{error}</p> : health ? (
        <>
          {health.captureIntegrity && (
            <p role={health.captureIntegrity.failed || health.captureIntegrity.unsealed ? 'alert' : 'status'}>
              Capture integrity: {health.captureIntegrity.failed} failed, {health.captureIntegrity.incomplete} unfinished,
              {' '}{health.captureIntegrity.unsealed} without sealed inputs.
            </p>
          )}
          <div className="shadow-health-grid">
            <div className="shadow-experiment">
              <div><strong>Live model evaluation</strong><small>{health.productionEvidence.session} · New bills only</small></div>
              <div className="shadow-counts">
                <span>Forecasts<strong>{health.productionEvidence.forecasts}</strong></span>
                <span>Revisions<strong>{health.productionEvidence.revisions}</strong></span>
                <span>Resolved<strong>{health.productionEvidence.resolvedForecasts}</strong></span>
                <span>Due now<strong>{health.productionEvidence.dueSchedules}</strong></span>
              </div>
              <small>{health.productionEvidence.enabledSchedules} active schedules. When scheduling is enabled, eligible bills are checked hourly and Quick forecasts are saved daily.</small>
            </div>
            <div className="shadow-experiment">
              <div>
                <strong>Quick Evidence · {health.quickEvidence.state}</strong>
                <small>{health.quickEvidence.session} · House + Senate · {health.quickEvidence.scopeRevisions} in scope</small>
              </div>
              <div className="shadow-counts">
                <span>Eligible<strong>{health.quickEvidence.eligibleRevisions}</strong></span>
                <span>Captured<strong>{health.quickEvidence.capturedRevisions}</strong></span>
                <span>Comparison predictions<strong>{health.quickEvidence.memberShadows}</strong></span>
                <span>Changed<strong>{health.quickEvidence.movedMemberShadows}</strong></span>
              </div>
              <small>
                Members with directional evidence: <strong>{health.quickEvidence.distinctMembersWithDirectionalEvidence}</strong>.
                {' '}Missing prediction fields: <strong className={health.quickEvidence.schemaMissingMemberShadows ? 'bad' : ''}>{health.quickEvidence.schemaMissingMemberShadows}</strong>.
                {' '}Failed &gt;{health.failureGraceHours}h: <strong className={health.quickEvidence.failedRevisions ? 'bad' : ''}>{health.quickEvidence.failedRevisions}</strong>.
              </small>
              {scorecard ? (
                <small>
                  Minimums for scoring: forecasts {scorecard.minimums.resolvedForecasts.observed}/{scorecard.minimums.resolvedForecasts.required}
                  {' '}· member outcomes {scorecard.minimums.memberOutcomes.observed}/{scorecard.minimums.memberOutcomes.required}
                  {' '}· directional members {scorecard.minimums.membersWithAppliedDirectionalEvidence.observed}/{scorecard.minimums.membersWithAppliedDirectionalEvidence.required}
                  {' '}· {scorecard.primaryScoringAllowed ? 'READY' : 'Waiting for more outcomes'}.
                </small>
              ) : null}
              {health.quickEvidence.alerts.length > 0 ? (
                <div className="shadow-alerts">
                  {health.quickEvidence.alerts.map((alert, index) => (
                    <small className={alert.severity === 'error' ? 'bad' : ''} key={alert.code + index}>
                      {alert.message}
                    </small>
                  ))}
                </div>
              ) : (
                <small>No Quick Evidence alerts.</small>
              )}
              <small>Quick still uses {health.quickEvidence.servingMemberModelVersion}. The experimental model is not live; results remain hidden until the minimum sample is reached.</small>
            </div>
            <div className="shadow-experiment">
              <div><strong>Member-history cap 20</strong><small>{health.cap20.session} · House + Senate · {health.cap20.scopeRevisions} in scope</small></div>
              <div className="shadow-counts">
                <span>Eligible<strong>{health.cap20.eligibleRevisions}</strong></span>
                <span>Captured<strong>{health.cap20.capturedRevisions}</strong></span>
                <span>Excluded<strong>{health.cap20.excludedRevisions}</strong></span>
                <span>Failed &gt;{health.failureGraceHours}h<strong className={health.cap20.failedRevisions ? 'bad' : ''}>{health.cap20.failedRevisions}</strong></span>
              </div>
              <small>Baseline: {health.cap20.frozenBaselineModelVersion}. Revisions from newer models are excluded.</small>
            </div>
            <div className="shadow-experiment">
              <div><strong>Passage fragility</strong><small>{health.passageFragility.session} · House · {health.passageFragility.scopeRevisions} in scope</small></div>
              <div className="shadow-counts">
                <span>Eligible<strong>{health.passageFragility.eligibleRevisions}</strong></span>
                <span>Captured<strong>{health.passageFragility.capturedRevisions}</strong></span>
                <span>Excluded<strong>{health.passageFragility.excludedRevisions}</strong></span>
                <span>Failed &gt;{health.failureGraceHours}h<strong className={health.passageFragility.failedRevisions ? 'bad' : ''}>{health.passageFragility.failedRevisions}</strong></span>
              </div>
              <small>Uses model {health.passageFragility.servingMemberModelVersion}. Experimental predictions are recorded before outcomes.</small>
            </div>
          </div>
          <p>Evaluations use forecasts saved before outcomes. Experimental models are not live, and prior-session outcomes are excluded.</p>
        </>
      ) : <p>Loading evaluation progress…</p>}
    </section>
  );
}

export function OutcomeResolutionQueue({ rows, releaseSmokeEnabled = false }: { rows: QueueRow[]; releaseSmokeEnabled?: boolean }) {
  const [openForecastId, setOpenForecastId] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  async function review(forecastId: string) {
    if (openForecastId === forecastId) {
      setOpenForecastId(null);
      setCandidates([]);
      return;
    }
    setLoading(true);
    setNotice(null);
    try {
      const response = await fetch(`/api/operations/forecasts/${forecastId}/outcome`);
      const payload = await response.json() as { candidates?: Candidate[]; error?: string };
      if (!response.ok) throw new Error(payload.error || 'Could not load official passage votes.');
      setOpenForecastId(forecastId);
      setCandidates(payload.candidates ?? []);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not load official passage votes.');
    } finally {
      setLoading(false);
    }
  }

  async function resolve(forecastId: string, voteEventId: string) {
    setLoading(true);
    setNotice(null);
    try {
      const response = await fetch(`/api/operations/forecasts/${forecastId}/outcome`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ voteEventId }),
      });
      const payload = await response.json() as { resolved?: boolean; error?: string };
      if (!response.ok || !payload.resolved) throw new Error(payload.error || 'Could not reconcile forecast.');
      setNotice('Official vote linked. Earlier forecasts are included in the scorecard.');
      window.setTimeout(() => window.location.reload(), 300);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not reconcile forecast.');
      setLoading(false);
    }
  }

  return (
    <div>
      {releaseSmokeEnabled ? <ReleaseSmokePanel /> : <p role="status">Live release smoke is paused. Verify the signed-in interface and read-only evidence without creating fixtures or running Quick or Deep.</p>}
      <ProspectiveShadowCapturePanel />
      {rows.length === 0 ? (
        <div className="resolution-empty"><strong>No forecasts awaiting an official outcome.</strong><span>Link official passage votes here when available.</span></div>
      ) : (
        <div className="resolution-queue">
          {rows.map((row) => (
            <div className="resolution-row" key={row.forecastId}>
              <div className="resolution-summary">
                <div><strong>{row.targetLabel}</strong><small>{row.chamberName} · latest r{row.latestRevisionNumber ?? '—'}{row.prospectiveSystem ? ' · Prospective Quick' : ''}</small></div>
                <span>{percent(row.latestPassageProbability)}</span>
                <small>{row.candidateVotes} candidate passage vote{row.candidateVotes === 1 ? '' : 's'}</small>
                <button type="button" onClick={() => review(row.forecastId)} disabled={loading}>{openForecastId === row.forecastId ? 'Close' : 'Review outcome'}</button>
              </div>
              {openForecastId === row.forecastId ? (
                <div className="candidate-list">
                  {row.prospectiveSystem && candidates.length > 1 ? <p role="alert">Multiple passage candidates. Independent reconciliation is required; no vote has been linked.</p> : null}
                  {candidates.length === 0 ? <p>No official passage votes are available for this bill/chamber yet.</p> : candidates.map((candidate) => (
                    <div key={candidate.id} className="candidate-row">
                      <div><strong>{candidate.occurredOn} · {candidate.yeaCount}–{candidate.nayCount}</strong><small>{candidate.passed === null ? 'Outcome unresolved' : candidate.passed ? 'Passed' : 'Failed'} · {candidate.motionText}</small></div>
                      <button type="button" onClick={() => resolve(row.forecastId, candidate.id)} disabled={loading || (row.prospectiveSystem && candidates.length !== 1)}>Use this vote</button>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ))}
          {notice ? <div className="resolution-notice" role="status">{notice}</div> : null}
        </div>
      )}
      <style>{`
        .shadow-health { margin: 0 0 12px; border: 1px solid #d9e0da; border-radius: 10px; padding: 11px; background: #f8faf8; }
        .shadow-health-error { border-color: #dfb6b0; background: #fff9f8; }
        .shadow-health-heading { display: flex; justify-content: space-between; gap: 12px; align-items: start; }
        .shadow-health-heading > div { display: grid; gap: 2px; }
        .shadow-health-heading span { color: #7d8780; font-size: 7px; font-weight: 800; letter-spacing: .06em; text-transform: uppercase; }
        .shadow-health-heading strong { font-size: 10px; }
        .shadow-health-heading small, .shadow-health p { color: #77827a; font-size: 7.5px; }
        .shadow-health p { margin: 8px 0 0; line-height: 1.4; }
        .shadow-health-grid { display: grid; grid-template-columns: repeat(3, minmax(0,1fr)); gap: 8px; margin-top: 9px; }
        .shadow-experiment { min-width: 0; border: 1px solid #e2e6e2; border-radius: 8px; padding: 9px; background: #fff; }
        .shadow-experiment > div:first-child { display: grid; gap: 2px; }
        .shadow-experiment > div:first-child strong { font-size: 9px; }
        .shadow-experiment small { display: block; margin-top: 4px; color: #7b857e; font-size: 7px; line-height: 1.4; }
        .shadow-experiment small strong { color: #34473b; }
        .shadow-experiment .bad { color: #9a4138; }
        .shadow-alerts { display: grid; gap: 2px; margin-top: 6px; }
        .shadow-counts { display: grid; grid-template-columns: repeat(4, 1fr); gap: 1px; overflow: hidden; margin: 8px 0; border: 1px solid #e5e9e5; border-radius: 7px; background: #e5e9e5; }
        .shadow-counts span { padding: 6px; color: #818b84; background: #fafbf9; font-size: 6.5px; }
        .shadow-counts strong { display: block; margin-top: 2px; color: #25372c; font-size: 10px; }
        .shadow-counts strong.bad { color: #9a4138; }
        .resolution-queue { display: grid; gap: 8px; }
        .resolution-row { overflow: hidden; border: 1px solid #e0e5e0; border-radius: 10px; background: #fff; }
        .resolution-summary { display: grid; grid-template-columns: minmax(220px,1fr) 58px 130px auto; gap: 12px; align-items: center; padding: 10px 12px; }
        .resolution-summary > div { display: grid; gap: 2px; min-width: 0; }
        .resolution-summary strong { overflow: hidden; font-size: 10px; text-overflow: ellipsis; white-space: nowrap; }
        .resolution-summary small { color: #7d8780; font-size: 8px; }
        .resolution-summary > span { justify-self: end; font-size: 12px; font-weight: 800; }
        button { min-height: 30px; border: 1px solid #cbd4ce; border-radius: 7px; padding: 5px 8px; color: #2b4e3b; background: #fff; font-size: 8.5px; font-weight: 760; cursor: pointer; }
        button:hover:not(:disabled) { background: #f2f6f3; }
        button:disabled { opacity: .55; cursor: wait; }
        .candidate-list { border-top: 1px solid #e8ebe8; background: #fafbf9; }
        .candidate-row { display: grid; grid-template-columns: 1fr auto; gap: 12px; align-items: center; padding: 9px 12px; border-bottom: 1px solid #ecefec; }
        .candidate-row:last-child { border-bottom: 0; }
        .candidate-row > div { display: grid; gap: 2px; }
        .candidate-row strong { font-size: 9px; }
        .candidate-row small, .candidate-list p { color: #758078; font-size: 8px; line-height: 1.4; }
        .candidate-list p { margin: 0; padding: 12px; }
        .resolution-notice { border-radius: 8px; padding: 9px 10px; color: #315541; background: #edf5ef; font-size: 9px; }
        .resolution-empty { display: grid; gap: 3px; padding: 14px; border: 1px dashed #d8ddd8; border-radius: 9px; color: #68736c; }
        .resolution-empty strong { color: #34473b; font-size: 10px; }
        .resolution-empty span { font-size: 8.5px; }
        @media (max-width: 900px) {
          .shadow-health-grid { grid-template-columns: 1fr; }
        }
        @media (max-width: 650px) {
          .shadow-counts { grid-template-columns: repeat(2, 1fr); }
          .resolution-summary { grid-template-columns: minmax(0,1fr) 45px auto; gap: 8px; }
          .resolution-summary > small { display: none; }
          .candidate-row { grid-template-columns: 1fr; }
          .candidate-row button { justify-self: start; }
        }
      `}</style>
    </div>
  );
}
