import { useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, ApiError } from '../api';
import { useSession } from '../session';
import { Shell, SectionHeading } from '../components/Layout';
import type { Timeframe } from '../types';

const TIMEFRAMES: Timeframe[] = ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1', 'W1'];
const BROKERS = ['MetaTrader 4', 'MetaTrader 5', 'TradingView', 'cTrader', 'Other'];
const INSTRUMENTS = ['XAUUSD', 'EURUSD', 'GBPUSD', 'USDJPY', 'US30', 'NAS100', 'BTCUSD', 'GBPJPY', 'USDZAR'];

interface Shot {
  file: File;
  preview: string;
  timeframe: Timeframe | '';
}

export default function Scanner() {
  const { user } = useSession();
  const navigate = useNavigate();
  const [instrument, setInstrument] = useState('XAUUSD');
  const [broker, setBroker] = useState('MetaTrader 5');
  const [currentPrice, setCurrentPrice] = useState('');
  const [declared, setDeclared] = useState<Timeframe[]>([]);
  const [shots, setShots] = useState<Shot[]>([]);
  const [ohlc, setOhlc] = useState('');
  const [showOhlc, setShowOhlc] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);

  const licenceBlocked = !user?.licenseActive;

  const maxImages = 6;
  const priceLabel = useMemo(() => (currentPrice ? Number(currentPrice) : null), [currentPrice]);

  function addFiles(files: FileList | null) {
    if (!files) return;
    const accepted = Array.from(files)
      .filter((f) => /^image\/(png|jpe?g|webp)$/i.test(f.type))
      .slice(0, maxImages - shots.length)
      .map((file) => ({ file, preview: URL.createObjectURL(file), timeframe: '' as const }));
    if (accepted.length === 0) {
      setError('Only PNG, JPG, JPEG or WebP chart screenshots are accepted.');
      return;
    }
    setError(null);
    setShots((prev) => [...prev, ...accepted]);
  }

  function onDrop(event: React.DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    addFiles(event.dataTransfer.files);
  }

  function toggleTimeframe(tf: Timeframe) {
    setDeclared((prev) => (prev.includes(tf) ? prev.filter((t) => t !== tf) : [...prev, tf]));
  }

  function setShotTimeframe(index: number, tf: Timeframe | '') {
    setShots((prev) => prev.map((shot, i) => (i === index ? { ...shot, timeframe: tf } : shot)));
  }

  function removeShot(index: number) {
    setShots((prev) => prev.filter((_, i) => i !== index));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);

    let parsedOhlc: string | null = null;
    if (ohlc.trim()) {
      try {
        const value = JSON.parse(ohlc);
        if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('bad');
        parsedOhlc = JSON.stringify(value);
      } catch {
        setError('The OHLC JSON must be an object keyed by timeframe, e.g. {"H1":[{"open":1,"high":2,"low":0.5,"close":1.5}]}.');
        return;
      }
    }
    if (shots.length === 0 && !parsedOhlc) {
      setError('Upload at least one chart screenshot, or paste OHLC data for a data-only scan.');
      return;
    }

    setBusy(true);
    try {
      const form = new FormData();
      form.append('instrument', instrument.trim().toUpperCase());
      form.append('broker', broker);
      if (priceLabel && Number.isFinite(priceLabel) && priceLabel > 0) form.append('currentPrice', String(priceLabel));
      if (declared.length > 0) form.append('timeframes', declared.join(','));
      if (parsedOhlc) form.append('ohlc', parsedOhlc);
      if (shots.length > 0) {
        for (const shot of shots) form.append('screenshots', shot.file);
        form.append('screenshotTimeframes', JSON.stringify(shots.map((s) => s.timeframe || null)));
      }
      const { scan } = await api.scan(form);
      navigate(`/app/reports/${scan.id}`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        setError(err.message);
      } else {
        setError(err instanceof ApiError ? err.message : 'The scan failed. Please retry with clearer screenshots.');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Shell>
      <section className="section">
        <div className="container">
          <SectionHeading
            eyebrow="AI chart scanner"
            title="Scan your charts"
            lead="Upload screenshots from multiple timeframes for genuine confluence. A single screenshot cannot establish hidden timeframe confirmation, and the report will say so."
          />

          {licenceBlocked && (
            <div className="card card-gold stack-sm" style={{ marginBottom: '1.5rem' }}>
              <strong className="gold">Licence required</strong>
              <p className="small muted">
                Scanning is unlocked once your R100 lifetime licence is active. Submit your proof of payment and the
                administrator will verify it.
              </p>
              <div className="row gap-sm">
                <Link className="btn btn-gold btn-sm" to="/pay">Pay R100 / submit proof</Link>
                <Link className="btn btn-ghost btn-sm" to="/app">Dashboard</Link>
              </div>
            </div>
          )}

          <form className="grid grid-2" style={{ alignItems: 'start' }} onSubmit={submit}>
            <div className="stack">
              <div className="card stack">
                <h2 className="h3">Market context</h2>
                <div className="field">
                  <label htmlFor="instrument">Instrument</label>
                  <input
                    id="instrument"
                    className="input mono"
                    list="instruments"
                    value={instrument}
                    onChange={(e) => setInstrument(e.target.value)}
                    maxLength={40}
                    required
                  />
                  <datalist id="instruments">
                    {INSTRUMENTS.map((i) => (
                      <option key={i} value={i} />
                    ))}
                  </datalist>
                </div>
                <div className="grid grid-2" style={{ gap: '0.75rem' }}>
                  <div className="field">
                    <label htmlFor="broker">Broker / platform</label>
                    <select id="broker" className="input" value={broker} onChange={(e) => setBroker(e.target.value)}>
                      {BROKERS.map((b) => (
                        <option key={b} value={b}>{b}</option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="price">Current price (optional)</label>
                    <input
                      id="price"
                      className="input mono"
                      inputMode="decimal"
                      placeholder="2341.50"
                      value={currentPrice}
                      onChange={(e) => setCurrentPrice(e.target.value)}
                    />
                    <span className="hint">Readable from your chart if you have it.</span>
                  </div>
                </div>

                <div className="field">
                  <label>Timeframes shown in your uploads</label>
                  <div className="chips">
                    {TIMEFRAMES.map((tf) => (
                      <button
                        key={tf}
                        type="button"
                        className={`chip ${declared.includes(tf) ? 'chip-on' : ''}`}
                        onClick={() => toggleTimeframe(tf)}
                        aria-pressed={declared.includes(tf)}
                      >
                        {tf}
                      </button>
                    ))}
                  </div>
                  <span className="hint">Select only the timeframes you actually uploaded.</span>
                </div>
              </div>

              <div className="card card-quiet stack-sm">
                <button type="button" className="link-button" onClick={() => setShowOhlc((v) => !v)}>
                  {showOhlc ? '− Hide' : '+ Add'} OHLC data (optional, for exact zone detection)
                </button>
                {showOhlc && (
                  <div className="field">
                    <label htmlFor="ohlc">OHLC JSON keyed by timeframe</label>
                    <textarea
                      id="ohlc"
                      className="input mono tiny"
                      rows={6}
                      value={ohlc}
                      onChange={(e) => setOhlc(e.target.value)}
                      placeholder={'{"H4":[{"open":2330,"high":2348,"low":2325,"close":2344}]}'}
                    />
                    <span className="hint">
                      When supplied, zones and structure are computed from real price data instead of vision estimates.
                    </span>
                  </div>
                )}
              </div>
            </div>

            <div className="stack">
              <div
                className={`dropzone ${dragging ? 'dropzone-on' : ''}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={onDrop}
                onClick={() => inputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => e.key === 'Enter' && inputRef.current?.click()}
              >
                <svg width="40" height="40" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5" stroke="#d9b25f" strokeWidth="1.6" strokeLinecap="round" />
                  <path d="M4 15v3a2 2 0 002 2h12a2 2 0 002-2v-3" stroke="#9b9baa" strokeWidth="1.6" strokeLinecap="round" />
                </svg>
                <strong className="small">Tap to choose screenshots from your gallery</strong>
                <span className="tiny muted">
                  Opens your phone gallery for images you already captured · drag and drop on desktop · PNG, JPG, WebP · up
                  to {maxImages}
                </span>
                <input
                  ref={inputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  multiple
                  hidden
                  onChange={(e: ChangeEvent<HTMLInputElement>) => {
                    addFiles(e.target.files);
                    e.target.value = '';
                  }}
                />
                <input
                  ref={cameraRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  hidden
                  onChange={(e: ChangeEvent<HTMLInputElement>) => {
                    addFiles(e.target.files);
                    e.target.value = '';
                  }}
                />
                <div className="row gap-sm wrap" style={{ justifyContent: 'center' }}>
                  <button
                    type="button"
                    className="btn btn-gold btn-sm"
                    onClick={(e) => {
                      e.stopPropagation();
                      inputRef.current?.click();
                    }}
                  >
                    Choose from gallery
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={(e) => {
                      e.stopPropagation();
                      cameraRef.current?.click();
                    }}
                  >
                    Take a photo
                  </button>
                </div>
              </div>

              {shots.length > 0 && (
                <div className="stack-sm">
                  {shots.map((shot, index) => (
                    <div key={`${shot.file.name}-${index}`} className="shot-row">
                      <img src={shot.preview} alt={`Screenshot ${index + 1} preview`} className="shot-thumb" />
                      <div className="stack-sm" style={{ flex: 1, minWidth: 0 }}>
                        <span className="small ellipsis">{shot.file.name}</span>
                        <select
                          className="input input-sm"
                          value={shot.timeframe}
                          onChange={(e) => setShotTimeframe(index, e.target.value as Timeframe | '')}
                          aria-label={`Timeframe for screenshot ${index + 1}`}
                        >
                          <option value="">Timeframe not readable</option>
                          {TIMEFRAMES.map((tf) => (
                            <option key={tf} value={tf}>{tf}</option>
                          ))}
                        </select>
                      </div>
                      <button type="button" className="btn btn-plain btn-sm" onClick={() => removeShot(index)}>
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {error && <p className="error-text">{error}</p>}

              <button className="btn btn-gold btn-block btn-lg" disabled={busy || licenceBlocked}>
                {busy ? 'Scanning charts…' : 'Run AI analysis'}
              </button>
              {busy && <p className="tiny muted center">Reading structure, zones, liquidity and building the setup…</p>}
            </div>
          </form>
        </div>
      </section>
    </Shell>
  );
}
