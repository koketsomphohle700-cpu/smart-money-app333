import type { AnalysisReport, FusedZone } from '../types';

const GREEN = '#17b978';
const RED = '#ef4d5a';
const GOLD = '#d9b25f';
const GOLD_SOFT = '#f0d79b';
const PURPLE = '#8b6cf7';
const BLUE = '#3f8cff';

/**
 * Zone map for a completed analysis. Renders the consolidated zones, the trade
 * levels and the SMC overlays that the engine actually produced. It never draws
 * invented candles: the report carries no OHLC series.
 */
export function ZoneChart({ report }: { report: AnalysisReport }) {
  const width = 640;
  const height = 380;
  const padL = 8;
  const padR = 74;
  const padT = 14;
  const padB = 22;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const setup = report.setup;
  const smc = report.smc;

  const prices: number[] = [];
  const push = (value: number | null | undefined) => {
    if (typeof value === 'number' && Number.isFinite(value)) prices.push(value);
  };

  [...report.fusedSupport, ...report.fusedResistance].forEach((zone) => {
    push(zone.upper);
    push(zone.lower);
  });
  smc.orderBlocks.forEach((block) => {
    push(block.upper);
    push(block.lower);
  });
  smc.fairValueGaps.forEach((gap) => {
    push(gap.upper);
    push(gap.lower);
  });
  smc.liquidity.forEach((level) => push(level.price));
  [setup.entry, setup.stopLoss, setup.tp1, setup.tp2, setup.tp3, report.currentPrice].forEach(push);

  if (prices.length === 0) {
    return (
      <div className="chart-frame">
        <div className="chart-head">
          <strong>{report.instrument}</strong>
          <span className="tiny muted">Zone map unavailable</span>
        </div>
        <div className="loading-block" style={{ padding: '2rem 1rem', textAlign: 'center' }}>
          This analysis did not resolve usable price levels, so no zone map can be drawn.
        </div>
      </div>
    );
  }

  const rawMax = Math.max(...prices);
  const rawMin = Math.min(...prices);
  const span = rawMax - rawMin || Math.max(rawMax * 0.002, 1);
  const max = rawMax + span * 0.1;
  const min = rawMin - span * 0.1;
  const y = (price: number) => padT + ((max - price) / (max - min)) * plotH;

  const zoneBand = (zone: FusedZone, color: string, opacity: number) => {
    const top = y(zone.upper);
    const bottom = y(zone.lower);
    return (
      <g key={zone.id}>
        <rect
          x={padL}
          y={top}
          width={plotW}
          height={Math.max(bottom - top, 2)}
          fill={color}
          fillOpacity={opacity}
          stroke={color}
          strokeOpacity="0.5"
          strokeWidth="0.9"
        />
        <line x1={padL} x2={width - padR} y1={y(zone.mid)} y2={y(zone.mid)} stroke={color} strokeOpacity="0.55" strokeDasharray="3 4" strokeWidth="0.8" />
        <text x={padL + 6} y={top - 3} fill={color} fontSize="7.6" letterSpacing="1">
          {zone.kind === 'SUPPORT' ? 'SUPPORT' : 'RESISTANCE'} {zone.timeframes.join('+')} · {zone.strength}/100 · {zone.status}
        </text>
      </g>
    );
  };

  const levelLine = (price: number | null, label: string, color: string, dashed = true) => {
    if (price === null) return null;
    return (
      <g key={label}>
        <line
          x1={padL}
          x2={width - padR}
          y1={y(price)}
          y2={y(price)}
          stroke={color}
          strokeWidth="1.1"
          strokeDasharray={dashed ? '6 4' : undefined}
          strokeOpacity="0.9"
        />
        <rect x={width - padR + 2} y={y(price) - 6.5} width={64} height={13} rx="3" fill={color} fillOpacity="0.16" stroke={color} strokeOpacity="0.5" />
        <text x={width - padR + 6} y={y(price) + 3.4} fill={color} fontSize="7.6" className="mono">
          {label} {price.toFixed(2)}
        </text>
      </g>
    );
  };

  const gridPrices = [0, 1, 2, 3, 4, 5].map((i) => max - ((max - min) / 5) * i);

  return (
    <div className="chart-frame">
      <div className="chart-head">
        <span className="row" style={{ gap: '0.5rem' }}>
          <strong style={{ color: '#fff', letterSpacing: '0.05em' }}>{report.instrument}</strong>
          <span className={`badge ${setup.direction === 'BUY' ? 'badge-green' : setup.direction === 'SELL' ? 'badge-red' : 'badge-neutral'}`}>
            {setup.signal}
          </span>
        </span>
        <span className="tiny muted">Consolidated zone map · not a live feed</span>
      </div>
      <svg className="chart-svg" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${report.instrument} consolidated zone map with trade levels`}>
        {gridPrices.map((price, i) => (
          <g key={`grid${i}`}>
            <line x1={padL} x2={width - padR} y1={y(price)} y2={y(price)} stroke="rgba(255,255,255,0.05)" strokeWidth="1" />
            <text x={width - padR + 6} y={y(price) + 3} fill="rgba(255,255,255,0.35)" fontSize="7.6" className="mono">
              {price.toFixed(1)}
            </text>
          </g>
        ))}

        {/* fair value gaps */}
        {smc.fairValueGaps.map((gap, index) => {
          const top = y(gap.upper);
          const bottom = y(gap.lower);
          return (
            <g key={`fvg${index}`}>
              <rect
                x={padL + plotW * 0.34}
                y={top}
                width={plotW * 0.3}
                height={Math.max(bottom - top, 2)}
                fill={BLUE}
                fillOpacity="0.2"
                stroke={BLUE}
                strokeOpacity="0.5"
                strokeDasharray="3 3"
              />
              <text x={padL + plotW * 0.34 + 4} y={top - 3} fill="#8fbaff" fontSize="7" letterSpacing="0.8">
                FVG {gap.kind === 'BULLISH' ? '▲' : '▼'}
              </text>
            </g>
          );
        })}

        {/* order blocks */}
        {smc.orderBlocks.map((block, index) => {
          const top = y(block.upper);
          const bottom = y(block.lower);
          const color = block.kind === 'BULLISH' ? GREEN : RED;
          return (
            <g key={`ob${index}`}>
              <rect
                x={padL + plotW * 0.06}
                y={top}
                width={plotW * 0.22}
                height={Math.max(bottom - top, 2)}
                fill={color}
                fillOpacity="0.16"
                stroke={color}
                strokeOpacity="0.45"
              />
              <text x={padL + plotW * 0.06 + 4} y={top - 3} fill={color} fontSize="7" letterSpacing="0.8">
                {block.kind === 'BULLISH' ? 'BULL OB' : 'BEAR OB'}
              </text>
            </g>
          );
        })}

        {/* consolidated zones */}
        {report.fusedResistance.map((zone) => zoneBand(zone, RED, 0.14))}
        {report.fusedSupport.map((zone) => zoneBand(zone, GREEN, 0.16))}

        {/* liquidity */}
        {smc.liquidity.map((level, index) => (
          <g key={`liq${index}`}>
            <line
              x1={padL + plotW * 0.6}
              x2={width - padR}
              y1={y(level.price)}
              y2={y(level.price)}
              stroke={PURPLE}
              strokeOpacity="0.6"
              strokeDasharray="2 4"
              strokeWidth="1"
            />
            <text x={padL + plotW * 0.6 + 2} y={y(level.price) - 3} fill={PURPLE} fontSize="6.8" letterSpacing="0.8">
              {level.kind}
              {level.swept ? ' swept' : ''}
            </text>
          </g>
        ))}

        {/* structure labels */}
        {smc.events
          .filter((event) => event.price !== null && ['BOS', 'CHOCH', 'MSS'].includes(event.type))
          .slice(0, 4)
          .map((event, index) => (
            <text key={`ev${index}`} x={padL + plotW * 0.42} y={y(event.price as number) - 4} fill={GOLD_SOFT} fontSize="7.2" letterSpacing="1">
              {event.label}
            </text>
          ))}

        {/* trade levels */}
        {levelLine(setup.tp3, 'TP3', GREEN)}
        {levelLine(setup.tp2, 'TP2', GREEN)}
        {levelLine(setup.tp1, 'TP1', GREEN)}
        {levelLine(setup.entry, 'ENTRY', GOLD, false)}
        {levelLine(setup.stopLoss, 'STOP', RED)}

        {report.currentPrice !== null && (
          <g>
            <circle cx={padL + plotW * 0.82} cy={y(report.currentPrice)} r="3.2" fill={GOLD} className="pulse" />
            <text x={padL + plotW * 0.82 - 34} y={y(report.currentPrice) + 3} fill={GOLD} fontSize="7.4" letterSpacing="0.8">
              PRICE
            </text>
          </g>
        )}
      </svg>
      <div className="chart-legend">
        <span><i className="legend-dot" style={{ background: GREEN }} />Support / bullish OB</span>
        <span><i className="legend-dot" style={{ background: RED }} />Resistance / bearish OB</span>
        <span><i className="legend-dot" style={{ background: BLUE }} />Fair value gap</span>
        <span><i className="legend-dot" style={{ background: PURPLE }} />Liquidity</span>
        <span><i className="legend-dot" style={{ background: GOLD }} />Entry / price</span>
      </div>
    </div>
  );
}
