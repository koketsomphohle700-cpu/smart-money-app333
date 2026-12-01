import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api, copyText, formatDate, money, ApiError, type PaymentInstructions } from '../api';
import { useSession } from '../session';
import { Shell, SectionHeading } from '../components/Layout';
import type { Payment } from '../types';

export default function Pay() {
  const { user, refresh } = useSession();
  const [instructions, setInstructions] = useState<PaymentInstructions | null>(null);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [waLink, setWaLink] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [info, mine] = await Promise.all([api.paymentInstructions(), api.myPayments()]);
        if (!alive) return;
        setInstructions(info);
        setPayments(mine.payments);
        setReference(mine.payments[0]?.reference ?? '');
      } catch (err) {
        if (alive) setError(err instanceof ApiError ? err.message : 'Could not load the payment details.');
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  async function copyDetails() {
    if (!instructions) return;
    const b = instructions.bank;
    await copyText(
      `BANK: ${b.name}\nACCOUNT NUMBER: ${b.accountNumber}\nAMOUNT: ${money(instructions.priceCents)}\nPAYMENT TYPE: ${b.accountType}\nREFERENCE: ${reference || user?.fullName || 'Your full name'}`,
    );
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2200);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (!file) {
      setError('Attach a screenshot or PDF of your proof of payment.');
      return;
    }
    setBusy(true);
    try {
      const form = new FormData();
      form.append('proof', file);
      form.append('reference', reference || user?.fullName || '');
      if (note) form.append('note', note);
      const result = await api.submitProof(form);
      setWaLink(result.whatsappUrl);
      setPayments((prev) => [result.payment as unknown as Payment, ...prev]);
      setFile(null);
      if (fileRef.current) fileRef.current.value = '';
      await refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'The proof could not be uploaded. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  const bank = instructions?.bank;

  return (
    <Shell>
      <section className="section">
        <div className="container">
          <SectionHeading
            eyebrow="Step 2 of 3"
            title="Pay R100 once. Lifetime access."
            subtitle="One payment, one permanent licence. No subscription and no renewal — your licence never expires once it is activated."
          />

          <div className="grid grid-2" style={{ alignItems: 'start', marginTop: '2rem' }}>
            <div className="stack">
              <div className="pay-card">
                <div className="pay-card-head">
                  <span className="eyebrow">Capitec Bank · Immediate payment / EFT</span>
                  <span className="pill pill-gold">{instructions ? money(instructions.priceCents) : 'R100'}</span>
                </div>
                <dl className="pay-rows">
                  <div>
                    <dt>Bank</dt>
                    <dd>{bank?.name ?? 'CAPITEC BANK'}</dd>
                  </div>
                  <div>
                    <dt>Account number</dt>
                    <dd className="mono gold">{bank?.accountNumber ?? '1735470412'}</dd>
                  </div>
                  <div>
                    <dt>Amount</dt>
                    <dd>{instructions ? money(instructions.priceCents) : 'R100'}</dd>
                  </div>
                  <div>
                    <dt>Payment type</dt>
                    <dd>{bank?.accountType ?? 'Immediate payment / EFT'}</dd>
                  </div>
                  <div>
                    <dt>Reference</dt>
                    <dd className="mono">{reference || user?.fullName || 'Your full name'}</dd>
                  </div>
                </dl>
                <button className="btn btn-ghost btn-block" onClick={copyDetails} type="button">
                  {copied ? 'Bank details copied' : 'Copy bank details'}
                </button>
                <p className="tiny muted" style={{ marginTop: '0.75rem' }}>
                  Use your full name or the reference shown above so the administrator can match your payment.
                </p>
              </div>

              <div className="card card-quiet stack-sm">
                <strong className="small gold">Security</strong>
                <p className="tiny muted">
                  {instructions?.securityNote ??
                    'Never share your banking PIN, password or OTP with anyone. Only a proof-of-payment image or PDF is required.'}
                </p>
                <p className="tiny muted">
                  A licence is never activated by uploading a receipt alone — an administrator verifies every payment first.
                </p>
              </div>
            </div>

            <div className="stack">
              <form className="card stack" onSubmit={submit}>
                <h2 className="h3">I have paid — submit proof</h2>
                <div className="field">
                  <label htmlFor="reference">Payment reference used</label>
                  <input
                    id="reference"
                    className="input"
                    value={reference}
                    onChange={(event) => setReference(event.target.value)}
                    maxLength={80}
                    placeholder={user?.fullName ?? 'Your full name'}
                  />
                </div>
                <div className="field">
                  <label htmlFor="proof">Proof of payment (PNG, JPG, WebP or PDF)</label>
                  <input
                    id="proof"
                    ref={fileRef}
                    className="input file-input"
                    type="file"
                    accept="image/png,image/jpeg,image/webp,application/pdf"
                    onChange={(event) => setFile(event.target.files?.[0] ?? null)}
                    required
                  />
                  <span className="hint">Screenshot the confirmation from your banking app.</span>
                </div>
                <div className="field">
                  <label htmlFor="note">Note for the administrator (optional)</label>
                  <textarea
                    id="note"
                    className="input"
                    rows={3}
                    maxLength={300}
                    value={note}
                    onChange={(event) => setNote(event.target.value)}
                    placeholder="Paid at 09:12 from Capitec, reference Sipho M."
                  />
                </div>
                {error && <p className="error-text">{error}</p>}
                <button className="btn btn-gold btn-block" disabled={busy}>
                  {busy ? 'Uploading proof…' : 'Submit proof of payment'}
                </button>
              </form>

              <a
                className="btn btn-whatsapp btn-block"
                href={waLink ?? `https://wa.me/27661218299`}
                target="_blank"
                rel="noreferrer"
              >
                Send WhatsApp confirmation
              </a>
              <p className="tiny muted">
                The WhatsApp message includes your name, email, reference and payment date so verification is quick.
              </p>

              {payments.length > 0 && (
                <div className="card card-quiet stack-sm">
                  <strong className="small gold">Your payment submissions</strong>
                  {payments.map((payment) => (
                    <div key={payment.id} className="row-between small">
                      <span className="mono">{payment.reference}</span>
                      <span className={`pill ${statusClass(payment.status)}`}>{payment.status}</span>
                      <span className="muted tiny">{formatDate(payment.submittedAt ?? payment.createdAt)}</span>
                    </div>
                  ))}
                  {payments.some((p) => p.rejectionReason) && (
                    <p className="tiny error-text">
                      {payments.find((p) => p.rejectionReason)?.rejectionReason}
                    </p>
                  )}
                </div>
              )}

              {user?.licenseActive && (
                <div className="card card-gold stack-sm">
                  <strong className="gold">Licence active</strong>
                  <p className="small muted">Your lifetime licence is active. Head to the scanner.</p>
                  <Link className="btn btn-gold" to="/app/scan">
                    Start scanning
                  </Link>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>
    </Shell>
  );
}

function statusClass(status: string): string {
  if (status === 'VERIFIED') return 'pill-green';
  if (status === 'REJECTED') return 'pill-red';
  return 'pill-gold';
}
