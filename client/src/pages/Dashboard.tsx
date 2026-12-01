import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, formatDate, money } from '../api';
import { useSession } from '../session';
import { Shell, SectionHeading } from '../components/Layout';
import type { ScanRecord } from '../types';

export default function Dashboard() {
  const { user, config } = useSession();
  const [scans, setScans] = useState<ScanRecord[]>([]);
  const [total, setTotal] = useState(0);

  useEffect(() => {
    let alive = true;
    api
      .scans(5, 0)
      .then((data) => {
        if (!alive) return;
        setScans(data.scans);
        setTotal(data.total);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  if (!user) return null;

  const license = user.license;
  const price = config?.brand.priceCents ?? 10000;

  return (
    <Shell>
      <section className="section">
        <div className="container stack" style={{ gap: '1.75rem' }}>
          <SectionHeading
            eyebrow="Client dashboard"
            title={`Welcome, ${user.fullName.split(' ')[0]}.`}
            lead={
              user.licenseActive
                ? 'Your lifetime licence is active. Unlimited chart scans are unlocked.'
                : 'Your account is ready. Complete the R100 payment to unlock unlimited scanning.'
            }
          />

          <div className="grid grid-3">
            <div className={`stat ${user.licenseActive ? 'stat-gold' : ''}`}>
              <span className="tiny muted">Licence status</span>
              <strong className="h3">{license ? license.status : 'NOT ISSUED'}</strong>
              <span className="tiny muted">{license?.lifetime ? 'Lifetime · no expiry' : 'Awaiting activation'}</span>
            </div>
            <div className="stat">
              <span className="tiny muted">Payment</span>
              <strong className="h3">{labelForPayment(user.paymentStatus)}</strong>
              <span className="tiny muted">{user.paymentStatus === 'VERIFIED' ? 'Verified by admin' : `Once-off ${money(price)}`}</span>
            </div>
            <div className="stat">
              <span className="tiny muted">Scans</span>
              <strong className="h3">{total}</strong>
              <span className="tiny muted">Analyses stored on your account</span>
            </div>
          </div>

          <div className="grid grid-2" style={{ alignItems: 'start' }}>
            <div className="card stack">
              <h2 className="h3">Lifetime licence</h2>
              {license ? (
                <div className="stack-sm">
                  <div className="licence-key">
                    <span className="tiny muted">Licence key</span>
                    <code className="mono">{license.key}</code>
                  </div>
                  <div className="row-between small">
                    <span className="muted">Activated</span>
                    <span>{formatDate(license.activatedAt)}</span>
                  </div>
                  <div className="row-between small">
                    <span className="muted">Issued</span>
                    <span>{formatDate(license.issuedAt)}</span>
                  </div>
                  <div className="row-between small">
                    <span className="muted">Source</span>
                    <span>{license.source === 'PORTAL' ? 'Owner licence portal' : 'Issued by administrator'}</span>
                  </div>
                  {license.notes && <p className="tiny muted">{license.notes}</p>}
                </div>
              ) : (
                <div className="stack-sm">
                  <p className="small muted">
                    No licence has been issued yet. Pay {money(price)} once, upload your proof of payment and the
                    administrator will activate a permanent licence.
                  </p>
                  <Link className="btn btn-gold" to="/pay">Pay {money(price)} / upload proof</Link>
                  <Link className="btn btn-ghost" to="/app/activate">I already have a licence key</Link>
                </div>
              )}
              {user.paymentStatus === 'SUBMITTED' && (
                <p className="tiny gold">Your proof is awaiting administrator verification.</p>
              )}
              {user.paymentStatus === 'REJECTED' && (
                <p className="tiny error-text">Your last proof was rejected. Re-upload a clearer receipt on the payment page.</p>
              )}
            </div>

            <div className="card stack">
              <h2 className="h3">Start a scan</h2>
              <p className="small muted">
                Upload screenshots from several timeframes so the engine can fuse overlapping zones into one strong level.
              </p>
              <div className="row gap-sm wrap">
                <Link className={`btn btn-gold ${user.licenseActive ? '' : 'btn-disabled'}`} to={user.licenseActive ? '/app/scan' : '/pay'}>
                  {user.licenseActive ? 'Open the scanner' : 'Unlock scanning'}
                </Link>
                <Link className="btn btn-ghost" to="/app/history">Analysis history</Link>
              </div>
              <div className="divider" />
              <strong className="small gold">Account</strong>
              <div className="row-between small"><span className="muted">Email</span><span>{user.email}</span></div>
              <div className="row-between small"><span className="muted">WhatsApp</span><span>{user.whatsapp}</span></div>
              <div className="row-between small"><span className="muted">Registered</span><span>{formatDate(user.createdAt)}</span></div>
              {user.role === 'ADMIN' && (
                <Link className="btn btn-ghost btn-sm" to="/admin">Open administrator dashboard</Link>
              )}
            </div>
          </div>

          <div className="card stack-sm">
            <div className="row-between">
              <h2 className="h3">Recent analyses</h2>
              <Link className="small gold" to="/app/history">View all</Link>
            </div>
            {scans.length === 0 && <p className="small muted">No scans yet. Your first analysis will appear here.</p>}
            <div className="stack-sm">
              {scans.map((scan) => (
                <Link key={scan.id} to={`/app/reports/${scan.id}`} className="scan-row">
                  <span className="mono small">{scan.instrument}</span>
                  <span className={`pill ${scan.bias === 'BULLISH' ? 'pill-green' : scan.bias === 'BEARISH' ? 'pill-red' : 'pill-gold'}`}>
                    {scan.signal}
                  </span>
                  <span className="tiny muted">{scan.timeframes.join('+') || '—'}</span>
                  <span className="tiny muted">{scan.confidence}/100</span>
                  <span className="tiny muted">{formatDate(scan.createdAt)}</span>
                </Link>
              ))}
            </div>
          </div>
        </div>
      </section>
    </Shell>
  );
}

function labelForPayment(status: string): string {
  if (status === 'VERIFIED') return 'VERIFIED';
  if (status === 'SUBMITTED') return 'AWAITING REVIEW';
  if (status === 'REJECTED') return 'REJECTED';
  return 'NOT SUBMITTED';
}
