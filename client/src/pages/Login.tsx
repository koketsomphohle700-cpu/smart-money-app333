import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, ApiError } from '../api';
import { useSession } from '../session';
import { Shell } from '../components/Layout';

export default function Login() {
  const { setUser } = useSession();
  const navigate = useNavigate();
  const [form, setForm] = useState({ email: '', password: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const { user } = await api.login(form);
      setUser(user);
      navigate(user?.role === 'ADMIN' ? '/admin' : '/app');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Sign-in failed. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Shell>
      <section className="section">
        <div className="container" style={{ maxWidth: 460 }}>
          <form className="card card-gold stack" onSubmit={submit}>
            <div className="stack-sm">
              <span className="eyebrow">Customer access</span>
              <h1 className="h2">Welcome back.</h1>
              <p className="small muted">Sign in to scan charts and review your analysis history.</p>
            </div>
            <div className="field">
              <label htmlFor="email">Email</label>
              <input
                id="email"
                className="input"
                type="email"
                autoComplete="email"
                value={form.email}
                onChange={(event) => setForm((prev) => ({ ...prev, email: event.target.value }))}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="password">Password</label>
              <input
                id="password"
                className="input"
                type="password"
                autoComplete="current-password"
                value={form.password}
                onChange={(event) => setForm((prev) => ({ ...prev, password: event.target.value }))}
                required
              />
            </div>
            {error && <p className="error-text">{error}</p>}
            <button className="btn btn-gold btn-block" disabled={busy}>
              {busy ? 'Signing in…' : 'Sign in'}
            </button>
            <p className="tiny muted">
              No account yet? <Link to="/register" className="gold">Create one for R100 lifetime access</Link>
            </p>
            <p className="tiny muted">
              Administrator? <Link to="/admin/login" className="gold">Open the admin portal</Link>
            </p>
          </form>
        </div>
      </section>
    </Shell>
  );
}
