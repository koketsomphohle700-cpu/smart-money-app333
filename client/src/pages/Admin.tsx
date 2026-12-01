import { useCallback, useEffect, useState } from 'react';
import { api, ApiError, formatDate, money } from '../api';
import { Shell } from '../components/Layout';
import type { AdminMetrics, AuditEntry, Payment, ScanRecord } from '../types';

type Tab = 'overview' | 'payments' | 'customers' | 'licences' | 'activity' | 'settings';

interface CustomerRow {
  id: string;
  fullName: string;
  email: string;
  whatsapp: string;
  role: 'CUSTOMER' | 'ADMIN';
  createdAt: string;
  license: { key: string | null; status: string; lifetime: boolean; activatedAt: string | null } | null;
  payments: number;
  latestPaymentStatus: string | null;
  scans: number;
}

const TABS: { id: Tab; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'payments', label: 'Payments' },
  { id: 'customers', label: 'Customers' },
  { id: 'licences', label: 'Licences' },
  { id: 'activity', label: 'Activity' },
  { id: 'settings', label: 'Settings' },
];

export default function Admin() {
  const [tab, setTab] = useState<Tab>('overview');
  const [metrics, setMetrics] = useState<AdminMetrics | null>(null);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [keys, setKeys] = useState<
    { id: string; key: string; status: 'UNUSED' | 'USED' | 'REVOKED'; createdAt: string; usedBy: string | null; usedAt: string | null; note: string }[]
  >([]);
  const [scans, setScans] = useState<ScanRecord[]>([]);
  const [audits, setAudits] = useState<AuditEntry[]>([]);
  const [geminiConfigured, setGeminiConfigured] = useState(false);
  const [portalUrl, setPortalUrl] = useState('');
  const [portalSecret, setPortalSecret] = useState(false);
  const [portalInstructions, setPortalInstructions] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [m, p, c, s, a, settings, k] = await Promise.all([
        api.adminMetrics(),
        api.adminPayments(),
        api.adminCustomers(),
        api.adminScans(),
        api.adminAudits(),
        api.adminSettings(),
        api.adminKeys(),
      ]);
      setMetrics(m.metrics);
      setGeminiConfigured(m.geminiConfigured);
      setPayments(p.payments);
      setCustomers(c.customers);
      setKeys(k.keys);
      setScans(s.scans);
      setAudits(a.audits);
      setPortalUrl(settings.settings.licensePortalUrl);
      setPortalSecret(settings.licensePortalSecretConfigured);
      setPortalInstructions(settings.instructions);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'The administrator data could not be loaded.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function run(action: () => Promise<unknown>, success: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await action();
      setNotice(success);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'That action could not be completed.');
    } finally {
      setBusy(false);
    }
  }

  const pending = payments.filter((p) => p.status === 'SUBMITTED');

  return (
    <Shell>
      <section className="section">
        <div className="container stack" style={{ gap: '1.5rem' }}>
          <div className="row-between wrap">
            <div className="stack-sm">
              <span className="eyebrow">Administrator</span>
              <h1 className="h2">Operations dashboard</h1>
            </div>
            <div className="row gap-sm wrap">
              <span className={`pill ${geminiConfigured ? 'pill-green' : 'pill-red'}`}>
                Gemini {geminiConfigured ? 'connected' : 'key missing'}
              </span>
              <button className="btn btn-ghost btn-sm" onClick={() => void load()} disabled={busy}>Refresh</button>
            </div>
          </div>

          {error && <p className="error-text">{error}</p>}
          {notice && <p className="tiny gold">{notice}</p>}

          <div className="tabs">
            {TABS.map((item) => (
              <button
                key={item.id}
                className={`tab ${tab === item.id ? 'tab-on' : ''}`}
                onClick={() => setTab(item.id)}
                type="button"
              >
                {item.label}
                {item.id === 'payments' && pending.length > 0 && <span className="tab-badge">{pending.length}</span>}
              </button>
            ))}
          </div>

          {tab === 'overview' && metrics && (
            <div className="stack">
              <div className="grid grid-4">
                <Metric label="Customers" value={metrics.totalCustomers} />
                <Metric label="Active lifetime licences" value={metrics.activeLicenses} tone="green" />
                <Metric label="Pending payments" value={metrics.pendingPayments} tone={metrics.pendingPayments > 0 ? 'gold' : undefined} />
                <Metric label="Recorded revenue" value={money(metrics.revenueCents)} tone="gold" />
                <Metric label="Verified payments" value={metrics.verifiedPayments} />
                <Metric label="Rejected payments" value={metrics.rejectedPayments} />
                <Metric label="Total scans" value={metrics.scans} />
                <Metric label="Suspended / revoked" value={`${metrics.suspendedLicenses} / ${metrics.revokedLicenses}`} />
              </div>
              <div className="card stack-sm">
                <h2 className="h3">Awaiting verification</h2>
                {pending.length === 0 && <p className="small muted">No payments are waiting. Everything is reviewed.</p>}
                {pending.map((payment) => (
                  <div key={payment.id} className="row-between wrap small">
                    <span className="mono">{payment.reference}</span>
                    <span>{payment.customer?.fullName ?? 'Unknown customer'}</span>
                    <span className="muted tiny">{formatDate(payment.submittedAt ?? payment.createdAt)}</span>
                    <button className="btn btn-gold btn-sm" onClick={() => setTab('payments')}>Review</button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'payments' && (
            <div className="stack">
              {payments.length === 0 && <p className="small muted">No payment submissions yet.</p>}
              {payments.map((payment) => (
                <div key={payment.id} className="card stack-sm">
                  <div className="row-between wrap">
                    <div className="stack-sm">
                      <strong className="mono small">{payment.reference}</strong>
                      <span className="tiny muted">
                        {payment.customer?.fullName ?? 'Unknown'} · {payment.customer?.email ?? '—'} ·{' '}
                        {payment.customer?.whatsapp ?? '—'}
                      </span>
                    </div>
                    <div className="row gap-sm">
                      <span className={`pill ${payment.status === 'VERIFIED' ? 'pill-green' : payment.status === 'REJECTED' ? 'pill-red' : 'pill-gold'}`}>
                        {payment.status}
                      </span>
                      <span className="mono small">{money(payment.amountCents)}</span>
                    </div>
                  </div>
                  <div className="tiny muted">
                    Submitted {formatDate(payment.submittedAt ?? payment.createdAt)}
                    {payment.reviewedAt ? ` · reviewed ${formatDate(payment.reviewedAt)}` : ''}
                    {payment.rejectionReason ? ` · reason: ${payment.rejectionReason}` : ''}
                  </div>
                  {payment.note && <p className="tiny muted">Customer note: {payment.note}</p>}
                  <div className="row gap-sm wrap">
                    {payment.hasProof && (
                      <a
                        className="btn btn-ghost btn-sm"
                        href={`/api/admin/payments/${encodeURIComponent(payment.id)}/proof`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        View proof
                      </a>
                    )}
                    {payment.status !== 'VERIFIED' && (
                      <>
                        <button
                          className="btn btn-gold btn-sm"
                          disabled={busy}
                          onClick={() =>
                            run(
                              () => api.verifyPayment(payment.id, { note: 'Verified against bank statement' }),
                              `Payment ${payment.reference} verified and a lifetime licence activated.`,
                            )
                          }
                        >
                          Verify &amp; activate lifetime licence
                        </button>
                        <RejectInline
                          disabled={busy}
                          onSubmit={(reason) =>
                            run(() => api.rejectPayment(payment.id, reason), `Payment ${payment.reference} rejected.`)
                          }
                        />
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {tab === 'customers' && (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Customer</th>
                    <th>WhatsApp</th>
                    <th>Licence</th>
                    <th>Payment</th>
                    <th>Scans</th>
                    <th>Joined</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {customers.map((customer) => (
                    <tr key={customer.id}>
                      <td>
                        <div className="stack-sm">
                          <strong className="small">{customer.fullName}</strong>
                          <span className="tiny muted">{customer.email}</span>
                        </div>
                      </td>
                      <td className="tiny">{customer.whatsapp}</td>
                      <td className="tiny">
                        {customer.license ? (
                          <div className="stack-sm">
                            <span className={`pill ${customer.license.status === 'ACTIVE' ? 'pill-green' : 'pill-red'}`}>
                              {customer.license.status}
                            </span>
                            <span className="mono tiny muted">{customer.license.key}</span>
                          </div>
                        ) : (
                          <span className="muted">none</span>
                        )}
                      </td>
                      <td className="tiny muted">{customer.latestPaymentStatus ?? '—'}</td>
                      <td className="mono tiny">{customer.scans}</td>
                      <td className="tiny muted">{formatDate(customer.createdAt)}</td>
                      <td>
                        <CustomerActions
                          customer={customer}
                          disabled={busy}
                          onGenerate={() =>
                            run(
                              () => api.generateLicense(customer.id),
                              `Lifetime licence generated for ${customer.email}.`,
                            )
                          }
                          onAssign={(key) =>
                            run(() => api.assignLicense(customer.id, key), `Portal key assigned to ${customer.email}.`)
                          }
                          onSuspend={(reason) =>
                            run(() => api.suspendLicense(customer.id, reason), `Licence suspended for ${customer.email}.`)
                          }
                          onRevoke={(reason) =>
                            run(() => api.revokeLicense(customer.id, reason), `Licence revoked for ${customer.email}.`)
                          }
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'licences' && (
            <div className="stack">
              <p className="small muted">
                Lifetime licences are issued without an expiry date. Verification of a payment activates a permanent
                licence automatically; you can also generate or assign a key from your own portal below.
              </p>
              <div className="card stack-sm">
                <div className="row-between wrap">
                  <div className="stack-sm">
                    <strong className="small">Handout licence keys</strong>
                    <span className="tiny muted">
                      Generate a key, send it to your customer, and they redeem it on their own Activate page. Each key
                      activates once and grants permanent lifetime access with no expiry.
                    </span>
                  </div>
                  <button
                    className="btn btn-gold btn-sm"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        await api.generateKeys(1);
                        await load();
                      }, 'Licence key generated — send it to your customer.')
                    }
                  >
                    Generate key
                  </button>
                </div>
                {keys.length === 0 ? (
                  <p className="tiny muted">No handout keys yet. Generate one to give a customer access.</p>
                ) : (
                  <div className="stack-sm">
                    {keys.map((k) => (
                      <div key={k.id} className="row-between wrap">
                        <span className="mono small gold">{k.key}</span>
                        <span className="tiny muted">
                          {k.status === 'USED' ? `redeemed ${formatDate(k.usedAt)}` : k.status.toLowerCase()}
                        </span>
                        <div className="row gap-sm">
                          <button
                            className="btn btn-ghost btn-sm"
                            onClick={() =>
                              void run(async () => {
                                await navigator.clipboard.writeText(k.key);
                              }, 'Licence key copied.')
                            }
                          >
                            Copy
                          </button>
                          {k.status === 'UNUSED' && (
                            <button
                              className="btn btn-ghost btn-sm"
                              disabled={busy}
                              onClick={() => void run(() => api.revokeKey(k.id), 'Licence key cancelled.')}
                            >
                              Cancel
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {customers
                .filter((c) => c.license)
                .map((customer) => (
                  <div key={customer.id} className="card row-between wrap">
                    <div className="stack-sm">
                      <strong className="small">{customer.fullName}</strong>
                      <span className="tiny muted">{customer.email}</span>
                    </div>
                    <span className="mono small gold">{customer.license?.key}</span>
                    <span className="tiny muted">activated {formatDate(customer.license?.activatedAt)}</span>
                    <span className={`pill ${customer.license?.status === 'ACTIVE' ? 'pill-green' : 'pill-red'}`}>
                      {customer.license?.status}
                    </span>
                  </div>
                ))}
            </div>
          )}

          {tab === 'activity' && (
            <div className="stack">
              <div className="card stack-sm">
                <h2 className="h3">Recent scans</h2>
                {scans.length === 0 && <p className="small muted">No scans recorded yet.</p>}
                {scans.slice(0, 20).map((scan) => (
                  <div key={scan.id} className="row-between wrap tiny">
                    <span className="mono">{scan.instrument}</span>
                    <span className="muted">{scan.customerEmail}</span>
                    <span>{scan.signal}</span>
                    <span className="mono">{scan.confidence}/100</span>
                    <span className="muted">{formatDate(scan.createdAt)}</span>
                  </div>
                ))}
              </div>
              <div className="card stack-sm">
                <h2 className="h3">Audit log</h2>
                {audits.length === 0 && <p className="small muted">No audit entries yet.</p>}
                {audits.slice(0, 40).map((entry) => (
                  <div key={entry.id} className="row-between wrap tiny">
                    <span className="gold">{entry.action}</span>
                    <span className="muted">{entry.actorEmail ?? 'system'}</span>
                    <span className="muted" style={{ maxWidth: 420 }}>{entry.detail}</span>
                    <span className="muted">{formatDate(entry.createdAt)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'settings' && (
            <div className="stack">
              <div className="card stack-sm">
                <h2 className="h3">Licence portal integration</h2>
                <p className="small muted">
                  Your existing portal stays authoritative. Automatic generation is intentionally disabled until the real
                  API documentation is supplied — no endpoints are invented.
                </p>
                <div className="field">
                  <label htmlFor="portalUrl">Licence API URL</label>
                  <input
                    id="portalUrl"
                    className="input mono"
                    value={portalUrl}
                    onChange={(e) => setPortalUrl(e.target.value)}
                    placeholder="https://your-portal.example.com/api"
                  />
                  <span className="hint">
                    The server secret is read from LICENSE_PORTAL_SECRET in the server environment and is never sent to the browser.
                  </span>
                </div>
                <div className="row gap-sm wrap">
                  <span className={`pill ${portalSecret ? 'pill-green' : 'pill-gold'}`}>
                    Secret {portalSecret ? 'configured' : 'not configured'}
                  </span>
                  <button
                    className="btn btn-gold btn-sm"
                    disabled={busy}
                    onClick={() => run(() => api.saveSettings(portalUrl.trim()), 'Licence portal URL saved.')}
                  >
                    Save URL
                  </button>
                </div>
                <ul className="ticks tiny">
                  {portalInstructions.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              </div>
              <div className="card card-quiet stack-sm">
                <h2 className="h3">Manual licence workflow</h2>
                <p className="small muted">
                  Generate a key in your own portal, then use “Assign portal key” on the customer row so the lifetime
                  licence is recorded against their account.
                </p>
                <p className="tiny muted">
                  Verifying a payment is the only action that activates a licence from a receipt. Uploading proof alone
                  never activates anything.
                </p>
              </div>
            </div>
          )}
        </div>
      </section>
    </Shell>
  );
}

function Metric({ label, value, tone }: { label: string; value: string | number; tone?: 'green' | 'gold' }) {
  return (
    <div className={`stat ${tone ? `stat-${tone}` : ''}`}>
      <span className="tiny muted">{label}</span>
      <strong className="h3 mono">{value}</strong>
    </div>
  );
}

function RejectInline({ onSubmit, disabled }: { onSubmit: (reason: string) => void; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  if (!open) {
    return (
      <button className="btn btn-ghost btn-sm" type="button" onClick={() => setOpen(true)}>
        Reject
      </button>
    );
  }
  return (
    <div className="row gap-sm wrap">
      <input
        className="input input-sm"
        placeholder="Reason shown to the customer"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        maxLength={300}
      />
      <button
        className="btn btn-danger btn-sm"
        type="button"
        disabled={disabled || reason.trim().length === 0}
        onClick={() => onSubmit(reason.trim())}
      >
        Confirm rejection
      </button>
      <button className="btn btn-plain btn-sm" type="button" onClick={() => setOpen(false)}>Cancel</button>
    </div>
  );
}

function CustomerActions({
  customer,
  disabled,
  onGenerate,
  onAssign,
  onSuspend,
  onRevoke,
}: {
  customer: CustomerRow;
  disabled: boolean;
  onGenerate: () => void;
  onAssign: (key: string) => void;
  onSuspend: (reason: string) => void;
  onRevoke: (reason: string) => void;
}) {
  const [mode, setMode] = useState<'none' | 'assign' | 'suspend' | 'revoke'>('none');
  const [value, setValue] = useState('');

  if (mode === 'assign') {
    return (
      <div className="row gap-sm wrap">
        <input
          className="input input-sm mono"
          placeholder="PORTAL-KEY-123"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          maxLength={60}
        />
        <button className="btn btn-gold btn-sm" disabled={disabled || !value.trim()} onClick={() => onAssign(value.trim().toUpperCase())}>
          Assign
        </button>
        <button className="btn btn-plain btn-sm" onClick={() => setMode('none')}>Cancel</button>
      </div>
    );
  }

  if (mode === 'suspend' || mode === 'revoke') {
    return (
      <div className="row gap-sm wrap">
        <input
          className="input input-sm"
          placeholder={`Reason to ${mode}`}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          maxLength={300}
        />
        <button
          className="btn btn-danger btn-sm"
          disabled={disabled || !value.trim()}
          onClick={() => (mode === 'suspend' ? onSuspend(value.trim()) : onRevoke(value.trim()))}
        >
          Confirm
        </button>
        <button className="btn btn-plain btn-sm" onClick={() => setMode('none')}>Cancel</button>
      </div>
    );
  }

  return (
    <div className="row gap-sm wrap">
      {!customer.license && (
        <button className="btn btn-gold btn-sm" disabled={disabled} onClick={onGenerate}>Generate</button>
      )}
      <button className="btn btn-ghost btn-sm" onClick={() => { setMode('assign'); setValue(''); }}>Assign portal key</button>
      {customer.license && (
        <>
          <button className="btn btn-ghost btn-sm" onClick={() => { setMode('suspend'); setValue(''); }}>Suspend</button>
          <button className="btn btn-danger btn-sm" onClick={() => { setMode('revoke'); setValue(''); }}>Revoke</button>
        </>
      )}
    </div>
  );
}
