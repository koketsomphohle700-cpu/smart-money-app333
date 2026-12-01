import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, ApiError } from '../api';
import { useSession } from '../session';
import { Shell } from '../components/Layout';

export default function AdminLogin() {
  const { setUser } = useSession();
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [reveal, setReveal] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const { user } = await api.adminSignIn(password);
      setUser(user);
      setPassword('');
      navigate('/admin', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Administrator sign-in failed. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Shell>
      <section className="section">
        <div className="container" style={{ maxWidth: 460 }}>
          <form className="card card-gold stack" onSubmit={submit} aria-labelledby="admin-portal-title">
            <div className="stack-sm center">
              <svg width="52" height="52" viewBox="0 0 64 64" aria-hidden="true">
                <defs>
                  <linearGradient id="adminLock" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#f6e2ad" />
                    <stop offset="55%" stopColor="#d9b25f" />
                    <stop offset="100%" stopColor="#8f6f2a" />
                  </linearGradient>
                </defs>
                <rect x="1" y="1" width="62" height="62" rx="16" fill="#0a0a0e" stroke="rgba(217,178,95,0.35)" />
                <path
                  d="M23 28v-5a9 9 0 0 1 18 0v5"
                  fill="none"
                  stroke="url(#adminLock)"
                  strokeWidth="3.6"
                  strokeLinecap="round"
                />
                <rect x="19" y="28" width="26" height="20" rx="5" fill="none" stroke="url(#adminLock)" strokeWidth="3.6" />
                <circle cx="32" cy="37" r="2.6" fill="#d9b25f" />
              </svg>
              <span className="eyebrow">Administrator portal</span>
              <h1 className="h2" id="admin-portal-title">
                Restricted access.
              </h1>
              <p className="small muted">
                Enter the administrator secret to verify payments, issue lifetime licences and review audit logs.
              </p>
            </div>

            <div className="field">
              <label htmlFor="adminPassword">Administrator password</label>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  id="adminPassword"
                  className="input"
                  type={reveal ? 'text' : 'password'}
                  autoComplete="current-password"
                  autoFocus
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  required
                />
                <button
                  type="button"
                  className="btn btn-plain btn-sm"
                  onClick={() => setReveal((prev) => !prev)}
                  aria-pressed={reveal}
                >
                  {reveal ? 'Hide' : 'Show'}
                </button>
              </div>
            </div>

            {error && (
              <p className="error-text" role="alert">
                {error}
              </p>
            )}

            <button className="btn btn-gold btn-block" disabled={busy || password.length === 0}>
              {busy ? 'Verifying…' : 'Unlock admin portal'}
            </button>

            <p className="tiny muted center">
              The secret is checked on the server and is never stored in the browser.
            </p>
            <p className="tiny muted center">
              Customer instead? <Link to="/login" className="gold">Customer sign-in</Link>
            </p>
          </form>
        </div>
      </section>
    </Shell>
  );
}
