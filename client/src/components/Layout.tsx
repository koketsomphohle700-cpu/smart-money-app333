import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useEffect, useState, type ReactNode } from 'react';
import { useSession } from '../session';

export function BrandMark({ size = 34 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <linearGradient id="brandGold" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#f6e2ad" />
          <stop offset="55%" stopColor="#d9b25f" />
          <stop offset="100%" stopColor="#8f6f2a" />
        </linearGradient>
      </defs>
      <rect x="1" y="1" width="62" height="62" rx="15" fill="#0a0a0e" stroke="rgba(217,178,95,0.35)" />
      <path d="M14 45h36M20 32h24M27 20h10" stroke="url(#brandGold)" strokeWidth="4.4" strokeLinecap="round" />
      <circle cx="46" cy="45" r="3.4" fill="#17b978" />
      <circle cx="18" cy="32" r="2.6" fill="#ef4d5a" />
    </svg>
  );
}

export function BrandName() {
  return (
    <Link to="/" className="brand" aria-label="S&R Intelligence AI home">
      <BrandMark />
      <span>
        <span className="brand-name">
          S&amp;R <span>INTELLIGENCE</span> AI
        </span>
        <span className="brand-sub">MULTI-TIMEFRAME PRECISION</span>
      </span>
    </Link>
  );
}

function Nav() {
  const { user, logout } = useSession();
  const [open, setOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => setOpen(false), [location.pathname]);

  const links = (
    <>
      <a href="/#engine">Engine</a>
      <a href="/#smc">Smart Money</a>
      <a href="/#scanner">Scanner</a>
      <a href="/#pricing">Pricing</a>
      {user && <NavLink to="/app">Dashboard</NavLink>}
      {user?.role === 'ADMIN' && <NavLink to="/admin">Admin</NavLink>}
    </>
  );

  return (
    <header className="nav">
      <div className="container nav-inner">
        <BrandName />
        <nav className="nav-links" aria-label="Primary">{links}</nav>
        <div className="nav-actions">
          {user ? (
            <>
              <span className="badge badge-gold small">{user.licenseActive ? 'LIFETIME ACTIVE' : 'LICENCE PENDING'}</span>
              <button
                className="btn btn-plain btn-sm"
                onClick={async () => {
                  await logout();
                  navigate('/');
                }}
              >
                Sign out
              </button>
            </>
          ) : (
            <>
              <Link to="/login" className="btn btn-plain btn-sm">Sign in</Link>
              <Link to="/register" className="btn btn-gold btn-sm">Start scanning</Link>
            </>
          )}
          <button className="nav-toggle" aria-expanded={open} aria-label="Toggle menu" onClick={() => setOpen((v) => !v)}>
            ☰
          </button>
        </div>
      </div>
      {open && (
        <div className="container mobile-menu">
          {links}
          {!user && <Link to="/register">Create account</Link>}
        </div>
      )}
    </header>
  );
}

function Footer() {
  const { config } = useSession();
  const brand = config?.brand;
  return (
    <footer className="footer">
      <div className="container footer-grid">
        <div className="stack-sm">
          <BrandName />
          <p className="small muted">
            Institutional-grade multi-timeframe support, resistance and smart money analysis for discretionary traders.
          </p>
          <p className="tiny muted">
            © {new Date().getFullYear()} S&amp;R Intelligence AI. All rights reserved.
          </p>
        </div>
        <div className="stack-sm">
          <strong className="small">Platform</strong>
          <a href="/#engine">Zone fusion engine</a>
          <a href="/#smc">Smart money concepts</a>
          <a href="/#scanner">Screenshot scanner</a>
          <Link to="/pay">R100 lifetime licence</Link>
        </div>
        <div className="stack-sm">
          <strong className="small">Support</strong>
          <a href={`https://wa.me/${brand?.whatsappNumber ?? '27661218299'}`} target="_blank" rel="noreferrer">
            WhatsApp {brand?.whatsappDisplay ?? '+27 66 121 8299'}
          </a>
          <a href="mailto:support@sr-intelligence.ai">support@sr-intelligence.ai</a>
          <Link to="/login">Customer sign in</Link>
        </div>
      </div>
      <div className="container" style={{ marginTop: '1.75rem' }}>
        <div className="disclaimer-box">
          <strong className="gold">Risk disclaimer.</strong> S&amp;R Intelligence AI provides technical analysis of chart
          imagery and is not financial advice, an investment recommendation or a guarantee of profit. Trading leveraged
          instruments carries substantial risk of loss. Confidence scores are transparent analytical scores, not
          statistically verified win probabilities. You remain solely responsible for your trading decisions.
        </div>
      </div>
    </footer>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="shell">
      <Nav />
      <main>{children}</main>
      <Footer />
    </div>
  );
}

export function PageShell() {
  return (
    <Shell>
      <Outlet />
    </Shell>
  );
}

export function SectionHeading({
  eyebrow,
  title,
  lead,
  center,
}: {
  eyebrow?: string;
  title: ReactNode;
  lead?: string;
  center?: boolean;
}) {
  return (
    <div className={`stack-sm ${center ? 'center' : ''}`} style={{ marginBottom: '2rem', justifyItems: center ? 'center' : 'start' }}>
      {eyebrow && <span className="eyebrow">{eyebrow}</span>}
      <h2 className="h2">{title}</h2>
      {lead && <p className="lead">{lead}</p>}
    </div>
  );
}
