import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiError, formatDate } from '../api';
import { Shell, SectionHeading } from '../components/Layout';
import type { ScanRecord } from '../types';

const PAGE = 10;

export default function History() {
  const [scans, setScans] = useState<ScanRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (nextOffset: number) => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.scans(PAGE, nextOffset);
      setScans(data.scans);
      setTotal(data.total);
      setOffset(nextOffset);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Your history could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(0);
  }, [load]);

  return (
    <Shell>
      <section className="section">
        <div className="container stack" style={{ gap: '1.5rem' }}>
          <SectionHeading
            eyebrow="Analysis history"
            title="Your saved reports"
            subtitle="Every scan is stored with its full report so you can revisit the setup, confidence breakdown and evidence."
          />

          {error && <p className="error-text">{error}</p>}

          {loading ? (
            <div className="stack-sm">
              <div className="skeleton" style={{ height: 64 }} />
              <div className="skeleton" style={{ height: 64 }} />
              <div className="skeleton" style={{ height: 64 }} />
            </div>
          ) : scans.length === 0 ? (
            <div className="card stack-sm">
              <h2 className="h3">No analyses yet</h2>
              <p className="small muted">Run your first chart scan and it will be saved here automatically.</p>
              <Link className="btn btn-gold" to="/app/scan">Open the scanner</Link>
            </div>
          ) : (
            <>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Instrument</th>
                      <th>Signal</th>
                      <th>Bias</th>
                      <th>Timeframes</th>
                      <th>Confidence</th>
                      <th>Source</th>
                      <th>Date</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {scans.map((scan) => (
                      <tr key={scan.id}>
                        <td className="mono">{scan.instrument}</td>
                        <td>
                          <span className={`pill ${scan.bias === 'BULLISH' ? 'pill-green' : scan.bias === 'BEARISH' ? 'pill-red' : 'pill-gold'}`}>
                            {scan.signal}
                          </span>
                        </td>
                        <td className="tiny">{scan.bias}</td>
                        <td className="tiny muted">{scan.timeframes.join(' + ') || '—'}</td>
                        <td className="mono tiny">{scan.confidence}</td>
                        <td className="tiny muted">{scan.source}</td>
                        <td className="tiny muted">{formatDate(scan.createdAt)}</td>
                        <td>
                          <Link className="small gold" to={`/app/reports/${scan.id}`}>Open</Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="row-between">
                <span className="tiny muted">
                  Showing {offset + 1}–{Math.min(offset + PAGE, total)} of {total}
                </span>
                <div className="row gap-sm">
                  <button className="btn btn-ghost btn-sm" disabled={offset === 0 || loading} onClick={() => void load(Math.max(0, offset - PAGE))}>
                    Previous
                  </button>
                  <button className="btn btn-ghost btn-sm" disabled={offset + PAGE >= total || loading} onClick={() => void load(offset + PAGE)}>
                    Next
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </section>
    </Shell>
  );
}
