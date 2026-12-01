import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, ApiError } from '../api';
import { useSession } from '../session';
import { Shell, SectionHeading } from '../components/Layout';

/**
 * Customer-side licence activation. The owner generates the key in the admin
 * dashboard and sends it to the customer, who redeems it here.
 */
export default function Activate() {
  const { user, refresh } = useSession();
  const navigate = useNavigate();
  const [key, setKey] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const active = Boolean(user?.licenseActive);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    const value = key.trim().toUpperCase();
    if (value.length < 4) {
      setError('Enter the licence key the owner sent you.');
      return;
    }
    setBusy(true);
    try {
      await api.activateLicense(value);
      await refresh();
      navigate('/app/scan');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'We could not activate that key. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function pasteFromClipboard() {
    try {
      const text = await navigator.clipboard.readText();
      if (text) setKey(text.trim().toUpperCase());
    } catch {
      setError('Your browser blocked clipboard access. Long-press the field and paste the key instead.');
    }
  }

  return (
    <Shell>
      <section className="section">
        <div className="container stack" style={{ maxWidth: 620 }}>
          <SectionHeading
            eyebrow="Licence activation"
            title="Unlock your lifetime access."
            lead="Enter the licence key the owner issued to you. Activation is permanent — no subscription, no renewal, no expiry."
          />

          {active ? (
            <div className="card stack-sm">
              <span className="eyebrow">LICENCE ACTIVE</span>
              <p className="small muted">
                Your lifetime licence is already active, so every scan and analysis is unlocked on this account.
              </p>
              <Link className="btn btn-gold" to="/app/scan">
                Start scanning
              </Link>
            </div>
          ) : (
            <form className="card stack" onSubmit={submit}>
              <div className="field">
                <label htmlFor="licenceKey">Licence key</label>
                <input
                  id="licenceKey"
                  className="input mono"
                  value={key}
                  onChange={(e) => setKey(e.target.value.toUpperCase())}
                  placeholder="SRI-XXXX-XXXX-XXXX"
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                />
                <span className="hint">Not case sensitive. The key activates once on your account and never expires.</span>
              </div>

              {error && <p className="error-text">{error}</p>}

              <div className="row gap-sm wrap">
                <button type="button" className="btn btn-ghost" onClick={pasteFromClipboard}>
                  Paste key
                </button>
                <button className="btn btn-gold" disabled={busy}>
                  {busy ? 'Activating…' : 'Activate lifetime licence'}
                </button>
              </div>
            </form>
          )}

          <p className="tiny muted">
            No key yet? <Link to="/pay">Pay R100 once</Link> and the owner activates your licence after verifying the
            payment, or message <a href="https://wa.me/27661218299">+27 66 121 8299</a> on WhatsApp.
          </p>
        </div>
      </section>
    </Shell>
  );
}
