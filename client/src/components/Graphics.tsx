/** Hand-drawn SVG illustrations that explain the actual product mechanics. */

const GOLD = '#d9b25f';
const GOLD_SOFT = '#f0d79b';
const GREEN = '#17b978';
const RED = '#ef4d5a';
const PURPLE = '#8b6cf7';
const BLUE = '#3f8cff';

/** Deterministic cinematic XAUUSD candle series with S/R zones. */
const CANDLES: { o: number; h: number; l: number; c: number }[] = [
  { o: 2321, h: 2327, l: 2317, c: 2325 },
  { o: 2325, h: 2331, l: 2322, c: 2329 },
  { o: 2329, h: 2334, l: 2326, c: 2327 },
  { o: 2327, h: 2330, l: 2316, c: 2318 },
  { o: 2318, h: 2321, l: 2309, c: 2311 },
  { o: 2311, h: 2316, l: 2307, c: 2314 },
  { o: 2314, h: 2324, l: 2312, c: 2322 },
  { o: 2322, h: 2336, l: 2320, c: 2334 },
  { o: 2334, h: 2344, l: 2331, c: 2342 },
  { o: 2342, h: 2347, l: 2338, c: 2340 },
  { o: 2340, h: 2343, l: 2330, c: 2332 },
  { o: 2332, h: 2336, l: 2328, c: 2334 },
  { o: 2334, h: 2349, l: 2333, c: 2347 },
  { o: 2347, h: 2358, l: 2345, c: 2356 },
  { o: 2356, h: 2361, l: 2350, c: 2352 },
  { o: 2352, h: 2355, l: 2341, c: 2343 },
  { o: 2343, h: 2347, l: 2338, c: 2345 },
  { o: 2345, h: 2352, l: 2344, c: 2350 },
  { o: 2350, h: 2360, l: 2349, c: 2358 },
  { o: 2358, h: 2364, l: 2354, c: 2361 },
  { o: 2361, h: 2363, l: 2352, c: 2354 },
  { o: 2354, h: 2359, l: 2351, c: 2357 },
  { o: 2357, h: 2368, l: 2356, c: 2366 },
  { o: 2366, h: 2372, l: 2362, c: 2369 },
];

export function HeroChart({ compact = false }: { compact?: boolean }) {
  const width = 640;
  const height = compact ? 250 : 340;
  const padL = 8;
  const padR = 62;
  const padT = 18;
  const padB = 20;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const highs = CANDLES.map((c) => c.h);
  const lows = CANDLES.map((c) => c.l);
  const max = Math.max(...highs) + 3;
  const min = Math.min(...lows) - 3;
  const y = (price: number) => padT + ((max - price) / (max - min)) * plotH;
  const step = plotW / CANDLES.length;
  const bodyW = Math.max(step * 0.52, 4);

  const supportUpper = 2331;
  const supportLower = 2325;
  const resistanceUpper = 2369;
  const resistanceLower = 2362;

  return (
    <div className="chart-frame">
      <div className="chart-head">
        <span className="row" style={{ gap: '0.5rem' }}>
          <strong style={{ color: '#fff', letterSpacing: '0.05em' }}>XAUUSD</strong>
          <span className="pill-tf">H1</span>
          <span className="badge badge-green">BULLISH</span>
        </span>
        <span className="mono">2 361.40</span>
      </div>
      <svg className="chart-svg" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="XAUUSD chart with fused support and resistance zones">
        <defs>
          <linearGradient id="supportFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={GREEN} stopOpacity="0.28" />
            <stop offset="100%" stopColor={GREEN} stopOpacity="0.06" />
          </linearGradient>
          <linearGradient id="resistFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={RED} stopOpacity="0.26" />
            <stop offset="100%" stopColor={RED} stopOpacity="0.05" />
          </linearGradient>
          <linearGradient id="scanGrad" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor={GOLD} stopOpacity="0" />
            <stop offset="50%" stopColor={GOLD} stopOpacity="0.85" />
            <stop offset="100%" stopColor={GOLD} stopOpacity="0" />
          </linearGradient>
        </defs>

        {[0, 1, 2, 3, 4].map((i) => (
          <line
            key={`g${i}`}
            x1={padL}
            x2={width - padR}
            y1={padT + (plotH / 4) * i}
            y2={padT + (plotH / 4) * i}
            stroke="rgba(255,255,255,0.05)"
            strokeWidth="1"
          />
        ))}

        {/* resistance zone */}
        <rect x={padL} y={y(resistanceUpper)} width={plotW} height={y(resistanceLower) - y(resistanceUpper)} fill="url(#resistFill)" />
        <line x1={padL} x2={width - padR} y1={y(resistanceUpper)} y2={y(resistanceUpper)} stroke={RED} strokeOpacity="0.6" strokeWidth="1" />
        <line x1={padL} x2={width - padR} y1={y(resistanceLower)} y2={y(resistanceLower)} stroke={RED} strokeOpacity="0.6" strokeWidth="1" strokeDasharray="4 4" />
        <text x={padL + 6} y={y(resistanceUpper) - 5} fill={RED} fontSize="8" letterSpacing="1.4">RESISTANCE · H4 + D1</text>

        {/* support zone */}
        <rect x={padL} y={y(supportUpper)} width={plotW} height={y(supportLower) - y(supportUpper)} fill="url(#supportFill)" />
        <line x1={padL} x2={width - padR} y1={y(supportUpper)} y2={y(supportUpper)} stroke={GREEN} strokeOpacity="0.7" strokeWidth="1" />
        <line x1={padL} x2={width - padR} y1={y(supportLower)} y2={y(supportLower)} stroke={GREEN} strokeOpacity="0.7" strokeWidth="1" strokeDasharray="4 4" />
        <text x={padL + 6} y={y(supportLower) + 11} fill={GREEN} fontSize="8" letterSpacing="1.4">FUSED SUPPORT · M15 + M30 + H1 + H4</text>

        {CANDLES.map((candle, index) => {
          const bull = candle.c >= candle.o;
          const color = bull ? GREEN : RED;
          const cx = padL + step * index + step / 2;
          const top = y(Math.max(candle.o, candle.c));
          const bottom = y(Math.min(candle.o, candle.c));
          return (
            <g key={index}>
              <line x1={cx} x2={cx} y1={y(candle.h)} y2={y(candle.l)} stroke={color} strokeWidth="1.1" strokeOpacity="0.85" />
              <rect x={cx - bodyW / 2} y={top} width={bodyW} height={Math.max(bottom - top, 1.4)} fill={color} fillOpacity={bull ? 0.92 : 0.85} rx="1" />
            </g>
          );
        })}

        {/* liquidity sweep marker */}
        <circle cx={padL + step * 5 + step / 2} cy={y(2307)} r="3.2" fill={PURPLE} />
        <text x={padL + step * 5 + step / 2 + 8} y={y(2307) + 3} fill={PURPLE} fontSize="7.5" letterSpacing="1">SSL SWEEP</text>

        {/* BOS label */}
        <line x1={padL + step * 8} x2={padL + step * 13} y1={y(2344)} y2={y(2344)} stroke={GOLD} strokeWidth="1.2" strokeDasharray="5 4" />
        <text x={padL + step * 8} y={y(2344) - 5} fill={GOLD_SOFT} fontSize="7.5" letterSpacing="1.4">BOS</text>

        {/* scanline */}
        <rect className="scanline" x={padL} y={padT} width="26" height={plotH} fill="url(#scanGrad)" opacity="0.5" />

        {/* price axis */}
        {[0, 1, 2, 3, 4].map((i) => {
          const price = max - ((max - min) / 4) * i;
          return (
            <text key={`p${i}`} x={width - padR + 6} y={padT + (plotH / 4) * i + 3} fill="rgba(255,255,255,0.42)" fontSize="8" className="mono">
              {price.toFixed(1)}
            </text>
          );
        })}

        {/* last price tag */}
        <rect x={width - padR + 2} y={y(2361) - 6} width={54} height={13} rx="3" fill={GOLD} />
        <text x={width - padR + 8} y={y(2361) + 4} fill="#15120a" fontSize="8" fontWeight="700" className="mono">2361.4</text>
      </svg>
      <div className="chart-legend">
        <span><i className="legend-dot" style={{ background: GREEN }} />Support</span>
        <span><i className="legend-dot" style={{ background: RED }} />Resistance</span>
        <span><i className="legend-dot" style={{ background: PURPLE }} />Liquidity</span>
        <span><i className="legend-dot" style={{ background: GOLD }} />Structure</span>
      </div>
    </div>
  );
}

/** Shows separate timeframe zones collapsing into one consolidated zone. */
export function ConfluenceDemo() {
  const rows = [
    { tf: 'M15', upper: 2334, lower: 2328, color: '#6fd3ff' },
    { tf: 'M30', upper: 2333, lower: 2327, color: BLUE },
    { tf: 'H1', upper: 2331, lower: 2324, color: GOLD },
    { tf: 'H4', upper: 2330, lower: 2323, color: GOLD_SOFT },
  ];
  const scale = (price: number) => 150 - (price - 2318) * 18;

  return (
    <svg viewBox="0 0 460 210" className="chart-svg" role="img" aria-label="Four timeframe support zones merging into one fused zone">
      <text x="4" y="12" fill="rgba(255,255,255,0.4)" fontSize="8" letterSpacing="2">SEPARATE TIMEFRAME ZONES</text>
      <text x="330" y="12" fill={GOLD} fontSize="8" letterSpacing="2">FUSED</text>

      {rows.map((row, index) => {
        const top = scale(row.upper);
        const height = scale(row.lower) - top;
        return (
          <g key={row.tf}>
            <rect x="4" y={top} width="150" height={height} rx="3" fill={row.color} fillOpacity="0.16" stroke={row.color} strokeOpacity="0.55" />
            <text x="10" y={top + height / 2 + 3} fill={row.color} fontSize="8" fontWeight="700">{row.tf}</text>
            <path
              className="dash-flow"
              d={`M156 ${top + height / 2} C 230 ${top + height / 2}, 250 ${86 + index * 2}, 318 92`}
              stroke={row.color}
              strokeOpacity="0.5"
              strokeWidth="1.2"
              fill="none"
            />
          </g>
        );
      })}

      <rect x="320" y={scale(2334)} width="132" height={scale(2323) - scale(2334)} rx="4" fill={GREEN} fillOpacity="0.2" stroke={GREEN} strokeOpacity="0.85" />
      <text x="326" y={scale(2334) + 14} fill="#7ce8bf" fontSize="8" fontWeight="700" letterSpacing="0.6">STRONG SUPPORT</text>
      <text x="326" y={scale(2334) + 27} fill="rgba(255,255,255,0.62)" fontSize="7.5">M15 + M30 + H1 + H4</text>
      <text x="326" y={scale(2334) + 39} fill={GOLD_SOFT} fontSize="7.5">Strength 87 / 100</text>
      <circle cx="326" cy={scale(2334) + 52} r="2.6" fill={GREEN} className="pulse" />
      <text x="332" y={scale(2334) + 55} fill="rgba(255,255,255,0.55)" fontSize="7.5">Status FRESH</text>
    </svg>
  );
}

/** Smart money anatomy of a bullish reversal. */
export function SmcGraphic() {
  const candles = [
    { o: 96, c: 90, h: 99, l: 88 },
    { o: 90, c: 82, h: 91, l: 79 },
    { o: 82, c: 86, h: 88, l: 74 },
    { o: 86, c: 78, h: 87, l: 70 },
    { o: 78, c: 88, h: 90, l: 76 },
    { o: 88, c: 98, h: 100, l: 86 },
    { o: 98, c: 108, h: 111, l: 96 },
    { o: 108, c: 104, h: 110, l: 101 },
    { o: 104, c: 116, h: 119, l: 103 },
  ];
  const x = (i: number) => 24 + i * 42;
  const y = (v: number) => 150 - v;

  return (
    <svg viewBox="0 0 420 190" className="chart-svg" role="img" aria-label="Smart money concepts: liquidity sweep, CHoCH, order block and fair value gap">
      {/* fair value gap */}
      <rect x={x(5) + 4} y={y(102)} width={x(8) - x(5)} height={y(96) - y(102)} fill={BLUE} fillOpacity="0.22" stroke={BLUE} strokeOpacity="0.5" strokeDasharray="3 3" />
      <text x={x(5) + 10} y={y(102) - 4} fill="#8fbaff" fontSize="7.5" letterSpacing="1">FVG</text>

      {/* bullish order block */}
      <rect x={x(3) - 6} y={y(87)} width={42} height={y(70) - y(87)} fill={GREEN} fillOpacity="0.16" stroke={GREEN} strokeOpacity="0.5" />
      <text x={x(3) - 4} y={y(70) + 10} fill="#7ce8bf" fontSize="7" letterSpacing="0.8">OB</text>

      {/* liquidity sweep */}
      <line x1={x(0)} x2={x(8) + 14} y1={y(70)} y2={y(70)} stroke={PURPLE} strokeOpacity="0.55" strokeDasharray="4 4" />
      <text x={x(0)} y={y(70) - 4} fill={PURPLE} fontSize="7" letterSpacing="1">SSL</text>
      <circle cx={x(3)} cy={y(70)} r="3" fill={PURPLE} className="pulse" />

      {/* CHoCH */}
      <line x1={x(1)} x2={x(6) + 12} y1={y(91)} y2={y(91)} stroke={GOLD} strokeOpacity="0.7" strokeDasharray="5 3" />
      <text x={x(4)} y={y(91) - 5} fill={GOLD_SOFT} fontSize="7.5" letterSpacing="1.2">CHoCH</text>

      {candles.map((candle, index) => {
        const bull = candle.c >= candle.o;
        const color = bull ? GREEN : RED;
        const top = y(Math.max(candle.o, candle.c));
        const height = Math.max(Math.abs(y(candle.o) - y(candle.c)), 2);
        return (
          <g key={index}>
            <line x1={x(index)} x2={x(index)} y1={y(candle.h)} y2={y(candle.l)} stroke={color} strokeOpacity="0.8" strokeWidth="1.1" />
            <rect x={x(index) - 7} y={top} width="14" height={height} fill={color} fillOpacity="0.9" rx="1.5" />
          </g>
        );
      })}

      <text x={x(6)} y={y(119) - 6} fill="#7ce8bf" fontSize="7.5" letterSpacing="1">DISPLACEMENT</text>
    </svg>
  );
}

/** Scanner demonstration with honest confidence meters. */
export function ScannerDemo() {
  const bars = [
    { label: 'Trend', value: 82, tone: 'green' },
    { label: 'S/R strength', value: 88, tone: '' },
    { label: 'TF alignment', value: 79, tone: 'blue' },
    { label: 'SMC', value: 74, tone: 'purple' },
    { label: 'Liquidity', value: 71, tone: 'purple' },
  ];
  return (
    <div className="card card-gold stack" style={{ padding: '1.25rem' }}>
      <div className="between">
        <span className="badge badge-gold">SCAN COMPLETE</span>
        <span className="tiny muted">XAUUSD · H1 + H4</span>
      </div>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div>
          <div className="tiny muted">SIGNAL</div>
          <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#7ce8bf' }}>BUY</div>
        </div>
        <ConfidenceRing value={83} />
      </div>
      <div className="stack-sm">
        {bars.map((bar) => (
          <div key={bar.label}>
            <div className="between tiny muted" style={{ marginBottom: '0.2rem' }}>
              <span>{bar.label}</span>
              <span className="mono">{bar.value}</span>
            </div>
            <div className={`meter ${bar.tone}`}>
              <i style={{ width: `${bar.value}%` }} />
            </div>
          </div>
        ))}
      </div>
      <div className="level-grid">
        <div className="level-chip"><span>Entry</span><strong className="mono">2 344.80</strong></div>
        <div className="level-chip"><span>Stop</span><strong className="mono red">2 331.20</strong></div>
        <div className="level-chip"><span>TP1</span><strong className="mono green">2 361.00</strong></div>
      </div>
      <p className="tiny muted">Scores are analytical factors, not win probabilities.</p>
    </div>
  );
}

export function ConfidenceRing({ value, size = 74 }: { value: number; size?: number }) {
  const radius = (size - 8) / 2;
  const circumference = 2 * Math.PI * radius;
  const dash = (Math.max(0, Math.min(100, value)) / 100) * circumference;
  return (
    <div className="confidence-ring" style={{ width: size, height: size }}>
      <svg width={size} height={size}>
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth="5" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={GOLD}
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray={`${dash} ${circumference}`}
        />
      </svg>
      <div className="ring-value">
        <strong>{value}</strong>
        <span>/100</span>
      </div>
    </div>
  );
}
