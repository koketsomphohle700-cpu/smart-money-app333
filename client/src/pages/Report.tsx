import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, ApiError, copyText, formatDate } from '../api';
import { Shell } from '../components/Layout';
import { ZoneChart } from '../components/ZoneChart';
import type { AnalysisReport, ConfidenceBreakdown, FusedZone, ScanRecord } from '../types';

export default function Report() {
  const { id = '' } = useParams();
  const [report, setReport] = useState<AnalysisReport | null>(null);
  const [scan, setScan] = useState<ScanRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const data = await api.scanById(id);
        if (!alive) return;
        setReport(data.report);
        setScan(data.scan);
      } catch (err) {
        if (alive) setError(err instanceof ApiError ? err.message : 'The analysis could not be loaded.');
      }
    })();
    return () => {
      alive = false;
    };
  }, [id]);

  if (error) {
    return (
      <Shell>
        <section className="section">
          <div className="container" style={{ maxWidth: 620 }}>
            <div className="card stack-sm">
              <h1 className="h2">Analysis unavailable</h1>
              <p className="small muted">{error}</p>
              <Link className="btn btn-gold" to="/app/history">Back to history</Link>
            </div>
          </div>
        </section>
      </Shell>
    );
  }

  if (!report || !scan) {
    return (
      <Shell>
        <section className="section">
          <div className="container">
            <div className="card stack-sm">
              <div className="skeleton" style={{ height: 28, width: '40%' }} />
              <div className="skeleton" style={{ height: 240 }} />
            </div>
          </div>
        </section>
      </Shell>
    );
  }

  const setup = report.setup;
  const signalClass =
    setup.direction === 'BUY' ? 'pill-green' : setup.direction === 'SELL' ? 'pill-red' : 'pill-gold';

  async function copyAnalysis() {
    if (!report) return;
    await copyText(buildPlainText(report));
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }

  return (
    <Shell>
      <section className="section">
        <div className="container stack" style={{ gap: '1.5rem' }}>
          <div className="report-head">
            <div className="stack-sm">
              <span className="eyebrow">Analysis report · {formatDate(report.generatedAt)}</span>
              <h1 className="h1 mono">{report.instrument}</h1>
              <div className="row gap-sm wrap">
                <span className={`pill ${signalClass}`}>{setup.signal}</span>
                <span className="pill pill-quiet">BIAS {report.setup.bias}</span>
                <span className="pill pill-quiet">TREND {setup.trendStrength}/100</span>
                <span className="pill pill-quiet">
                  {report.confluence.timeframes.length > 0 ? report.confluence.timeframes.join(' + ') : 'No confluence'}
                </span>
                {report.broker && <span className="pill pill-quiet">{report.broker}</span>}
              </div>
            </div>
            <div className="row gap-sm wrap report-actions">
              <button className="btn btn-ghost btn-sm" onClick={copyAnalysis} type="button">
                {copied ? 'Copied' : 'Copy analysis'}
              </button>
              <a className="btn btn-ghost btn-sm" href={`/api/scans/${encodeURIComponent(report.id)}/pdf`} target="_blank" rel="noreferrer">
                Download PDF
              </a>
              <Link className="btn btn-gold btn-sm" to="/app/scan">New scan</Link>
            </div>
          </div>

          <div className="grid grid-2" style={{ alignItems: 'start' }}>
            <div className="stack">
              <ZoneChart report={report} />
              <div className="card stack-sm">
                <h2 className="h3">Trade setup</h2>
                <div className="levels">
                  <Level label="Entry" value={setup.entry ?? setup.entryZone?.upper ?? null} note={setup.entryNote} />
                  <Level label="Stop loss" value={setup.stopLoss} tone="red" />
                  <Level label="TP1" value={setup.tp1} tone="green" />
                  <Level label="TP2" value={setup.tp2} tone="green" />
                  <Level label="TP3" value={setup.tp3} tone="green" />
                  <Level label="Risk : reward" value={setup.riskReward} suffix="R" plain />
                </div>
                {!setup.targetAvailable && <p className="tiny muted">{setup.targetNote}</p>}
                <p className="small muted">{setup.reason}</p>
                {setup.smcConfirmations.length > 0 && (
                  <div className="stack-sm">
                    <strong className="small gold">SMC confirmations</strong>
                    <ul className="ticks">
                      {setup.smcConfirmations.map((c) => (
                        <li key={c}>{c}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {setup.invalidation.length > 0 && (
                  <div className="stack-sm">
                    <strong className="small">Invalidation</strong>
                    <ul className="ticks ticks-red">
                      {setup.invalidation.map((c) => (
                        <li key={c}>{c}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              <div className="card stack-sm">
                <h2 className="h3">AI confidence</h2>
                <ConfidenceBlock confidence={setup.confidence} />
              </div>
            </div>

            <div className="stack">
              <ZonesPanel title="Strong support" zones={report.fusedSupport} tone="green" />
              <ZonesPanel title="Strong resistance" zones={report.fusedResistance} tone="red" />

              <div className="card stack-sm">
                <h2 className="h3">Smart money analysis</h2>
                <div className="row gap-sm wrap">
                  <span className="pill pill-quiet">STRUCTURE {report.smc.structure}</span>
                  <span className="pill pill-quiet">{report.smc.source === 'VISION' ? 'VISION READ' : 'ENGINE READ'}</span>
                  <span className="pill pill-quiet">{report.smc.evidenceCount} evidences</span>
                </div>
                <p className="tiny muted">{report.smc.premiumDiscount.note}</p>
                <ul className="events">
                  {report.smc.events.length === 0 && <li className="muted small">No confirmed structure events in the available data.</li>}
                  {report.smc.events.slice(0, 14).map((event, index) => (
                    <li key={`${event.type}-${index}`}>
                      <span className={`dot ${event.direction === 'BEARISH' ? 'dot-red' : event.direction === 'BULLISH' ? 'dot-green' : 'dot-gold'}`} />
                      <div>
                        <strong className="small">{event.label}</strong>
                        {event.price !== null && <span className="mono tiny muted"> {event.price}</span>}
                        <p className="tiny muted">{event.significance}</p>
                      </div>
                    </li>
                  ))}
                </ul>
                {report.smc.orderBlocks.length > 0 && (
                  <div className="stack-sm">
                    <strong className="small gold">Order blocks</strong>
                    {report.smc.orderBlocks.slice(0, 6).map((ob, i) => (
                      <div key={i} className="row-between tiny">
                        <span className={ob.kind === 'BULLISH' ? 'green' : 'red'}>{ob.kind}</span>
                        <span className="mono">{ob.lower} – {ob.upper}</span>
                        <span className="muted">{ob.mitigated ? 'mitigated' : 'fresh'}</span>
                      </div>
                    ))}
                  </div>
                )}
                {report.smc.fairValueGaps.length > 0 && (
                  <div className="stack-sm">
                    <strong className="small gold">Fair value gaps</strong>
                    {report.smc.fairValueGaps.slice(0, 6).map((gap, i) => (
                      <div key={i} className="row-between tiny">
                        <span className="blue">{gap.kind}</span>
                        <span className="mono">{gap.lower} – {gap.upper}</span>
                        <span className="muted">{gap.filled ? 'filled' : 'open'}</span>
                      </div>
                    ))}
                  </div>
                )}
                {report.smc.liquidity.length > 0 && (
                  <div className="stack-sm">
                    <strong className="small gold">Liquidity</strong>
                    {report.smc.liquidity.slice(0, 8).map((level, i) => (
                      <div key={i} className="row-between tiny">
                        <span className="purple">{level.kind}</span>
                        <span className="mono">{level.price}</span>
                        <span className="muted">{level.swept ? 'swept' : 'resting'}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="card card-quiet stack-sm">
                <h2 className="h3">Evidence &amp; limits</h2>
                <EvidenceList title="Observed" items={report.observations} />
                <EvidenceList title="Assumptions" items={report.assumptions} />
                <EvidenceList title="Not available" items={report.unavailable} />
                {report.warnings.length > 0 && <EvidenceList title="Warnings" items={report.warnings} tone="red" />}
                <p className="tiny muted">{report.disclaimer}</p>
              </div>
            </div>
          </div>
        </div>
      </section>
    </Shell>
  );
}

function Level({
  label,
  value,
  tone,
  note,
  suffix,
  plain,
}: {
  label: string;
  value: number | null;
  tone?: 'green' | 'red';
  note?: string;
  suffix?: string;
  plain?: boolean;
}) {
  return (
    <div className="level">
      <span className="tiny muted">{label}</span>
      <strong className={`mono ${plain ? '' : tone ?? 'gold'}`}>
        {value === null ? '—' : plain ? `${value.toFixed(2)}${suffix ? ` ${suffix}` : ''}` : value}
      </strong>
      {note && <span className="tiny muted">{note}</span>}
    </div>
  );
}

function ConfidenceBlock({ confidence }: { confidence: ConfidenceBreakdown }) {
  const rows: { label: string; value: number; factors: { label: string; points: number; detail: string }[] }[] = [
    { label: 'Market trend', value: confidence.trend, factors: confidence.factors.trend },
    { label: 'Support / resistance', value: confidence.supportResistance, factors: confidence.factors.supportResistance },
    { label: 'Timeframe alignment', value: confidence.timeframeAlignment, factors: confidence.factors.timeframeAlignment },
    { label: 'SMC confirmation', value: confidence.smc, factors: confidence.factors.smc },
    { label: 'Liquidity confirmation', value: confidence.liquidity, factors: confidence.factors.liquidity },
  ];
  return (
    <div className="stack-sm">
      <div className="confidence-hero">
        <span className="mono" style={{ fontSize: '2.4rem', lineHeight: 1 }}>{confidence.overall}</span>
        <span className="tiny muted">/ 100 overall setup confidence</span>
      </div>
      {rows.map((row) => (
        <details key={row.label} className="conf-row">
          <summary>
            <span className="small">{row.label}</span>
            <span className="conf-bar">
              <span style={{ width: `${Math.max(2, Math.min(100, row.value))}%` }} />
            </span>
            <span className="mono tiny">{row.value}</span>
          </summary>
          <ul className="ticks tiny">
            {row.factors.map((factor) => (
              <li key={factor.label}>
                <strong>{factor.label}</strong> +{factor.points} — {factor.detail}
              </li>
            ))}
          </ul>
        </details>
      ))}
      <p className="tiny muted">{confidence.disclaimer}</p>
    </div>
  );
}

function ZonesPanel({ title, zones, tone }: { title: string; zones: FusedZone[]; tone: 'green' | 'red' }) {
  return (
    <div className="card stack-sm">
      <h2 className="h3">{title}</h2>
      {zones.length === 0 && <p className="small muted">No consolidated zone met the evidence threshold.</p>}
      {zones.slice(0, 4).map((zone) => (
        <div key={zone.id} className={`zone-card ${tone}`}>
          <div className="row-between">
            <span className={`pill ${tone === 'green' ? 'pill-green' : 'pill-red'}`}>{zone.status}</span>
            <span className="mono tiny">{zone.lower} – {zone.upper}</span>
            <strong className="mono tiny">{zone.strength}/100</strong>
          </div>
          <div className="row gap-sm wrap tiny muted">
            <span>{zone.timeframes.join(' + ')}</span>
            <span>· mid <span className="mono">{zone.mid}</span></span>
            <span>· {zone.reactions} reactions</span>
            <span>· freshness {Math.round(zone.freshness * 100)}%</span>
          </div>
          <p className="tiny muted">{zone.statusNote}</p>
        </div>
      ))}
    </div>
  );
}

function EvidenceList({ title, items, tone }: { title: string; items: string[]; tone?: 'red' }) {
  if (items.length === 0) return null;
  return (
    <div className="stack-sm">
      <strong className="small">{title}</strong>
      <ul className={`ticks tiny ${tone === 'red' ? 'ticks-red' : ''}`}>
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </div>
  );
}

function buildPlainText(report: AnalysisReport): string {
  const s = report.setup;
  const lines = [
    `S&R INTELLIGENCE AI — ANALYSIS REPORT`,
    `INSTRUMENT: ${report.instrument}`,
    `GENERATED: ${report.generatedAt}`,
    `MARKET BIAS: ${s.bias}`,
    `TREND STRENGTH: ${s.trendStrength}/100`,
    `TIMEFRAME CONFLUENCE: ${report.confluence.timeframes.join(' + ') || 'none established'}`,
    '',
    'STRONG SUPPORT:',
    ...report.fusedSupport.slice(0, 3).map((z) => `  ${z.lower}–${z.upper} (mid ${z.mid}) ${z.timeframes.join('+')} strength ${z.strength}`),
    'STRONG RESISTANCE:',
    ...report.fusedResistance.slice(0, 3).map((z) => `  ${z.lower}–${z.upper} (mid ${z.mid}) ${z.timeframes.join('+')} strength ${z.strength}`),
    '',
    'SMART MONEY:',
    ...report.smc.events.slice(0, 8).map((e) => `  ${e.label}`),
    '',
    `TRADE DIRECTION: ${s.direction}`,
    `SIGNAL: ${s.signal}`,
    `ENTRY: ${s.entry ?? '—'}`,
    `STOP LOSS: ${s.stopLoss ?? '—'}`,
    `TP1: ${s.tp1 ?? 'unavailable'}`,
    `TP2: ${s.tp2 ?? 'unavailable'}`,
    `TP3: ${s.tp3 ?? 'unavailable'}`,
    `RISK-TO-REWARD: ${s.riskReward ?? '—'}`,
    `AI CONFIDENCE: ${s.confidence.overall}/100`,
    '',
    `REASON: ${s.reason}`,
    `INVALIDATION: ${s.invalidation.join('; ')}`,
    '',
    report.disclaimer,
  ];
  return lines.join('\n');
}
