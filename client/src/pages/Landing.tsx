import { Link } from 'react-router-dom';
import { useSession } from '../session';
import { SectionHeading } from '../components/Layout';
import { ConfluenceDemo, HeroChart, ScannerDemo, SmcGraphic } from '../components/Graphics';
import { money } from '../api';

const FEATURES = [
  {
    title: 'Eight-timeframe zone engine',
    body: 'Swing highs and lows, rejection wicks, impulsive departures and consolidation boundaries are detected on M1 through W1, then weighted by timeframe significance.',
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
        <path d="M3 17h18M3 11h18M3 5h18" />
      </svg>
    ),
  },
  {
    title: 'Automatic zone fusion',
    body: 'Overlapping support from M15, M30, H1 and H4 is merged into a single consolidated zone — with ATR-normalised proximity so materially different prices never merge.',
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
        <rect x="3" y="4" width="10" height="4" rx="1" />
        <rect x="8" y="10" width="12" height="4" rx="1" />
        <rect x="5" y="16" width="9" height="4" rx="1" />
      </svg>
    ),
  },
  {
    title: 'Full smart money suite',
    body: 'BOS, CHoCH, MSS, order blocks, breaker and mitigation blocks, fair value gaps, displacement, inducement, equal highs and lows, BSL and SSL sweeps.',
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
        <path d="M4 19V9l5 4 4-7 7 5" />
      </svg>
    ),
  },
  {
    title: 'Gemini vision scanning',
    body: 'Upload broker screenshots from several timeframes. The multimodal model reads structure and levels, then the engine validates every number before a setup is produced.',
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
        <rect x="3" y="5" width="18" height="14" rx="2" />
        <circle cx="9" cy="11" r="2" />
        <path d="M3 17l5-4 4 3 3-2 6 4" />
      </svg>
    ),
  },
  {
    title: 'Structured trade setups',
    body: 'Entry zone, volatility-buffered stop beyond structural invalidation, TP1–TP3 at opposing zones or liquidity objectives, and risk-to-reward — or an honest “no target”.',
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
        <path d="M4 4v16M8 8h12M8 16h8" />
      </svg>
    ),
  },
  {
    title: 'Transparent scoring',
    body: 'Every score is itemised: trend, support and resistance strength, timeframe alignment, SMC and liquidity. No hidden black box, and never presented as a win probability.',
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" />
      </svg>
    ),
  },
];

export default function Landing() {
  const { config, user } = useSession();
  const price = config?.brand.priceCents ?? 10000;
  const whatsapp = config?.brand.whatsappDisplay ?? '+27 66 121 8299';

  return (
    <>
      <section className="hero">
        <div className="glow-ring" />
        <div className="container hero-grid">
          <div className="hero-copy">
            <span className="eyebrow rise">Multi-timeframe precision</span>
            <h1 className="h1 rise rise-2">
              Institutional chart intelligence,
              <br />
              <span className="hero-title-accent">built for precision entries.</span>
            </h1>
            <p className="lead rise rise-3">
              S&amp;R Intelligence AI reads your chart screenshots, fuses overlapping support and resistance across
              eight timeframes, maps the smart money footprint, and returns a complete trade setup with explicit
              invalidation — in seconds.
            </p>
            <div className="row">
              <Link to={user ? '/app/scan' : '/register'} className="btn btn-gold">
                Start scanning
              </Link>
              <Link to={user ? '/app' : '/login'} className="btn btn-ghost">
                {user ? 'Open dashboard' : 'Customer sign in'}
              </Link>
            </div>
            <div className="hero-stats">
              <div className="hero-stat">
                <strong className="gold">8</strong>
                <span>Timeframes</span>
              </div>
              <div className="hero-stat">
                <strong className="gold">{money(price)}</strong>
                <span>Once-off, lifetime</span>
              </div>
              <div className="hero-stat">
                <strong className="gold">Unlimited</strong>
                <span>Chart scans</span>
              </div>
            </div>
          </div>
          <div className="hero-art floaty">
            <HeroChart />
          </div>
        </div>
      </section>

      <section className="section-tight">
        <div className="container">
          <div className="card card-quiet between" style={{ gap: '1.25rem' }}>
            <p className="small muted" style={{ maxWidth: '62ch' }}>
              <strong className="gold">Honest by design.</strong> A single screenshot cannot prove hidden-timeframe
              confirmation. Every report labels what was visually observed, what you supplied, and what could not be
              determined — no invented prices, no forced trades.
            </p>
            <span className="badge badge-gold">Evidence-labelled analysis</span>
          </div>
        </div>
      </section>

      <section className="section" id="engine">
        <div className="container">
          <SectionHeading
            eyebrow="The engine"
            title="Eight timeframes. One consolidated zone."
            lead="Detect zones on each timeframe independently, then let the fusion layer decide which ones are the same price area."
          />
          <div className="grid grid-2" style={{ alignItems: 'start' }}>
            <div className="card stack">
              <h3 className="h3">Zone fusion, visualised</h3>
              <p className="small muted">
                Each timeframe contributes its own support band. When the bands overlap within an ATR-normalised
                tolerance, they consolidate into one zone whose strength reflects how many timeframes agree, how often
                price reacted, and how fresh the level is.
              </p>
              <ConfluenceDemo />
              <div className="row">
                <span className="pill-tf">M15</span>
                <span className="pill-tf">M30</span>
                <span className="pill-tf">H1</span>
                <span className="pill-tf">H4</span>
                <span className="small muted">= one strong support zone</span>
              </div>
            </div>
            <div className="stack">
              <div className="grid grid-2">
                {[
                  { label: 'Swing structure', detail: 'Confirmed swing highs and lows with lookback filtering.' },
                  { label: 'Reaction memory', detail: 'Touches, rejections and wick strength per level.' },
                  { label: 'Supply & demand', detail: 'Impulsive departure and consolidation boundaries.' },
                  { label: 'Break & retest', detail: 'Former resistance flipped to support, and vice versa.' },
                  { label: 'Liquidity pools', detail: 'Equal highs and lows, BSL and SSL concentrations.' },
                  { label: 'Prior D/W extremes', detail: 'Previous daily and weekly highs and lows.' },
                ].map((item) => (
                  <div className="card card-quiet" key={item.label}>
                    <strong className="small">{item.label}</strong>
                    <p className="tiny muted" style={{ marginTop: '0.3rem' }}>{item.detail}</p>
                  </div>
                ))}
              </div>
              <div className="card">
                <div className="between">
                  <strong className="small">Zone status model</strong>
                  <span className="tiny muted">Freshness weighted</span>
                </div>
                <div className="row" style={{ marginTop: '0.7rem' }}>
                  <span className="badge badge-green">FRESH</span>
                  <span className="badge badge-gold">TESTED</span>
                  <span className="badge badge-purple">WEAKENED</span>
                  <span className="badge badge-red">BROKEN</span>
                </div>
                <p className="tiny muted" style={{ marginTop: '0.7rem' }}>
                  H4, D1 and W1 zones carry higher weight, while a strongly reacted lower-timeframe zone can still
                  influence the final bias.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="section" id="smc">
        <div className="container">
          <SectionHeading
            eyebrow="Smart money intelligence"
            title="Structure, liquidity and imbalance — explained."
            lead="Every detected concept is described in the report with the evidence that produced it, so you can verify the read yourself."
          />
          <div className="grid grid-2" style={{ alignItems: 'center' }}>
            <div className="card">
              <SmcGraphic />
              <p className="tiny muted" style={{ marginTop: '0.6rem' }}>
                Sell-side liquidity swept, bullish CHoCH confirmed, displacement leaving an order block and a fair value
                gap behind.
              </p>
            </div>
            <div className="grid grid-2">
              {[
                ['BOS', 'Break of structure continuing the prevailing direction.'],
                ['CHoCH', 'Change of character — first sign of a structural shift.'],
                ['MSS', 'Market structure shift confirmed by a displaced break.'],
                ['Order blocks', 'Last opposing candle before an impulsive move.'],
                ['Breaker blocks', 'Failed order blocks that now act against their origin.'],
                ['Fair value gaps', 'Single-print imbalance left by displacement.'],
                ['Liquidity sweeps', 'Stop runs through equal highs or lows.'],
                ['Premium / discount', 'Position within the dealing range equilibrium.'],
              ].map(([title, body]) => (
                <div className="card card-quiet" key={title}>
                  <strong className="small gold">{title}</strong>
                  <p className="tiny muted" style={{ marginTop: '0.25rem' }}>{body}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="section" id="scanner">
        <div className="container">
          <SectionHeading
            eyebrow="Screenshot scanner"
            title="Upload your chart. Get a validated setup."
            lead="PNG, JPG and WebP from your phone gallery or camera. Add several timeframes for genuine multi-timeframe confluence."
          />
          <div className="grid grid-2" style={{ alignItems: 'center' }}>
            <div className="card stack">
              <div className="between">
                <span className="badge badge-gold">GEMINI VISION + ENGINE</span>
                <span className="tiny muted">Server-side key only</span>
              </div>
              <ol className="stack-sm small muted" style={{ paddingLeft: '1.1rem', margin: 0 }}>
                <li>Upload one or more screenshots and tag each timeframe.</li>
                <li>Vision extracts structure, levels and SMC observations — or says what it cannot read.</li>
                <li>The deterministic engine validates the levels, fuses the zones and computes the setup.</li>
                <li>You receive a full report with confidence factors, invalidation and PDF export.</li>
              </ol>
              <div className="alert alert-info">
                Multiple screenshots from different timeframes establish real confluence. A single image is analysed as
                exactly that.
              </div>
            </div>
            <ScannerDemo />
          </div>
        </div>
      </section>

      <section className="section">
        <div className="container">
          <SectionHeading eyebrow="What you get" title="A complete analysis workstation" center />
          <div className="grid grid-3">
            {FEATURES.map((feature) => (
              <div className="card feature" key={feature.title}>
                <div className="feature-icon">{feature.icon}</div>
                <h3>{feature.title}</h3>
                <p>{feature.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="section">
        <div className="container">
          <SectionHeading eyebrow="Customer journey" title="From registration to unlimited scanning" center />
          <div className="journey">
            {[
              ['Create your account', 'Name, email, password and WhatsApp number.'],
              ['Pay R100 once', 'Capitec EFT or immediate payment with your reference.'],
              ['Upload proof', 'Send the receipt for administrator verification.'],
              ['Scan without limits', 'Your lifetime licence activates and never expires.'],
            ].map(([title, body]) => (
              <div className="journey-step" key={title}>
                <h4>{title}</h4>
                <p>{body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="section" id="pricing">
        <div className="container">
          <SectionHeading eyebrow="Pricing" title="One price. Lifetime access." center />
          <div className="pricing-card rise">
            <div className="between">
              <span className="badge badge-gold">LIFETIME LICENCE</span>
              <span className="tiny muted">No subscription</span>
            </div>
            <h3 className="h2" style={{ marginTop: '0.9rem' }}>S&amp;R Intelligence AI</h3>
            <p className="small muted">Multi-timeframe precision. Smart money intelligence.</p>
            <div className="price-tag" style={{ margin: '1.1rem 0 0.4rem' }}>
              <span className="amount">{money(price)}</span>
              <span className="muted small">once-off</span>
            </div>
            <p className="tiny muted" style={{ marginBottom: '1.1rem' }}>
              Pay once. Your licence never expires, never renews and never bills again.
            </p>
            <ul className="price-list">
              {[
                'Unlimited AI chart scans',
                'Unlimited screenshot analysis, subject to abuse protection',
                'Unlimited SMC and multi-timeframe zone analysis',
                'Entry, stop-loss and TP1–TP3 calculations',
                'Market bias, trend strength and confidence scores',
                'Full analysis history with PDF export',
                'Lifetime licence — permanent once activated',
                'Mobile and desktop access',
              ].map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
            <div className="stack-sm" style={{ marginTop: '1.4rem' }}>
              <Link to={user ? '/pay' : '/register'} className="btn btn-gold btn-block">
                Get lifetime access
              </Link>
              <span className="tiny muted center">Payment verified by the administrator before activation.</span>
            </div>
          </div>
        </div>
      </section>

      <section className="section-tight">
        <div className="container">
          <div className="card card-gold between" style={{ gap: '1.25rem' }}>
            <div className="stack-sm">
              <h2 className="h2">Ready to scan your next setup?</h2>
              <p className="small muted">Register, pay once, and unlock the full multi-timeframe engine.</p>
            </div>
            <div className="row">
              <Link to={user ? '/app/scan' : '/register'} className="btn btn-gold">
                Start scanning
              </Link>
              <a className="btn btn-plain" href={`https://wa.me/${config?.brand.whatsappNumber ?? '27661218299'}`} target="_blank" rel="noreferrer">
                WhatsApp {whatsapp}
              </a>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
