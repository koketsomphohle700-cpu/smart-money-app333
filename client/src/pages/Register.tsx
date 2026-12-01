import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, ApiError } from '../api';
import { useSession } from '../session';
import { Shell } from '../components/Layout';

export default function Register() {
  const { setUser } = useSession();
  const navigate = useNavigate();
  const [form, setForm] = useState({ fullName: '', email: '', password: '', whatsapp: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const update = (key: keyof typeof form) => (event: { target: { value: string } }) =>
    setForm((prev) => ({ ...prev, [key]: event.target.value }));

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const { user } = await api.register(form);
      setUser(user);
      navigate('/pay');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Registration failed. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Shell>
      <section className="section">
        <div className="container" style={{ maxWidth: 760 }}>
          <div className="grid grid-2" style={{ alignItems: 'start' }}>
            <div className="stack">
              <span className="eyebrow">Create your account</span>
              <h1 className="h2">Your licence starts here.</h1>
              <p className="small muted">
                Register once, pay R100, upload your proof of payment and the owner activates your permanent lifetime
                licence. No subscription, no renewal.
              </p>
              <div className="card card-quiet stack-sm">
                <strong className="small gold">What happens next</strong>
                <ol className="small muted" style={{ paddingLeft: '1.1rem', margin: 0 }}>
                  <li>Account created with a pending licence.</li>
                  <li>You pay R100 to Capitec 1745470412.</li>
                  <li>Upload the receipt and send the WhatsApp confirmation.</li>
                  <li>Administrator verifies and your licence activates.</li>
                </ol>
              </div>
              <p className="tiny muted">
                Never share your banking PIN, password or OTP. We only ever need a proof-of-payment image.
              </p>
            </div>

            <form className="card stack" onSubmit={submit}>
              <h2 className="h3">Registration</h2>
              <div className="field">
                <label htmlFor="fullName">Full name</label>
                <input id="fullName" className="input" value={form.fullName} onChange={update('fullName')} required minLength={2} maxLength={80} autoComplete="name" />
              </div>
              <div className="field">
                <label htmlFor="email">Email</label>
                <input id="email" className="input" type="email" value={form.email} onChange={update('email')} required autoComplete="email" />
              </div>
              <div className="field">
                <label htmlFor="whatsapp">WhatsApp number</label>
                <input id="whatsapp" className="input" value={form.whatsapp} onChange={update('whatsapp')} required placeholder="+27 66 121 8299" autoComplete="tel" />
                <span className="hint">Used for payment confirmation and licence support.</span>
              </div>
              <div className="field">
                <label htmlFor="password">Password</label>
                <input id="password" className="input" type="password" value={form.password} onChange={update('password')} required minLength={8} autoComplete="new-password" />
                <span className="hint">At least 8 characters.</span>
              </div>
              {error && <p className="error-text">{error}</p>}
              <button className="btn btn-gold btn-block" disabled={busy}>
                {busy ? 'Creating account…' : 'Create account and continue'}
              </button>
              <p className="tiny muted">
                Already registered? <Link to="/login" className="gold">Sign in</Link>
              </p>
            </form>
          </div>
        </div>
      </section>
    </Shell>
  );
}
