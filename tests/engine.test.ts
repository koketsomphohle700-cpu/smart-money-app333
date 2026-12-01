import { describe, expect, it } from 'vitest';
import { analyzeMarket } from '../server/engine/index.js';
import type { Candle, Timeframe } from '../server/engine/types.js';

const START = Date.UTC(2026, 0, 1);
const STEP = 15 * 60 * 1000;

/**
 * Builds a deterministic candle series that repeatedly rejects from one support
 * level and one resistance level, which is exactly the evidence the zone engine
 * is supposed to detect and fuse.
 */
function series(options: {
  support: number;
  resistance: number;
  drift?: number;
  deepSupport?: number;
  count?: number;
}): Candle[] {
  const { support, resistance, drift = 0, deepSupport, count = 200 } = options;
  const candles: Candle[] = [];
  const mid = (support + resistance) / 2;

  for (let i = 0; i < count; i += 1) {
    const phase = i % 20;
    let open = mid + Math.sin(i / 3) * (resistance - mid) * 0.25 + drift;
    let high = open + 4;
    let low = open - 4;
    let close = open + Math.sin(i / 2) * 3;

    if (phase === 2) {
      // Support rejection: wick into the support zone and close back above it.
      low = support;
      open = support + 12;
      close = support + 15;
      high = support + 19;
    } else if (phase === 12) {
      // Resistance rejection: wick into the resistance zone and close below it.
      high = resistance;
      open = resistance - 12;
      close = resistance - 15;
      low = resistance - 19;
    } else if (deepSupport != null && phase === 7) {
      // A materially different, much deeper support area.
      low = deepSupport;
      open = deepSupport + 10;
      close = deepSupport + 13;
      high = deepSupport + 17;
    }

    candles.push({
      time: START + i * STEP,
      open,
      high,
      low,
      close,
      volume: 1000 + (i % 7) * 50,
    });
  }
  return candles;
}

const FOUR_TF: Partial<Record<Timeframe, Candle[]>> = {
  M15: series({ support: 2300, resistance: 2340 }),
  M30: series({ support: 2300.6, resistance: 2339.4 }),
  H1: series({ support: 2299.5, resistance: 2340.7 }),
  H4: series({ support: 2300.9, resistance: 2339.1 }),
};

describe('multi-timeframe zone engine', () => {
  const { report } = analyzeMarket({ instrument: 'XAUUSD', ohlc: FOUR_TF });

  it('fuses overlapping support from several timeframes into one consolidated zone', () => {
    expect(report.fusedSupport.length).toBeGreaterThan(0);
    const fused = report.fusedSupport.find((zone) => zone.timeframes.length >= 2);
    expect(fused, 'expected at least one support zone contributed by 2+ timeframes').toBeTruthy();
    // The consolidated zone must genuinely combine the contributing timeframes.
    expect(new Set(fused!.timeframes).size).toBe(fused!.timeframes.length);
    for (const tf of fused!.timeframes) {
      expect(['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1', 'W1']).toContain(tf);
    }
  });

  it('keeps every consolidated zone structurally valid', () => {
    for (const zone of [...report.fusedSupport, ...report.fusedResistance]) {
      expect(zone.upper).toBeGreaterThan(zone.lower);
      expect(zone.mid).toBeGreaterThanOrEqual(zone.lower);
      expect(zone.mid).toBeLessThanOrEqual(zone.upper);
      expect(zone.strength).toBeGreaterThanOrEqual(0);
      expect(zone.strength).toBeLessThanOrEqual(100);
      expect(['FRESH', 'TESTED', 'WEAKENED', 'BROKEN']).toContain(zone.status);
      expect(zone.kind === 'SUPPORT' || zone.kind === 'RESISTANCE').toBe(true);
    }
  });

  it('never merges opposing support and resistance into one zone', () => {
    for (const support of report.fusedSupport) {
      expect(support.kind).toBe('SUPPORT');
      for (const resistance of report.fusedResistance) {
        expect(resistance.kind).toBe('RESISTANCE');
        // Support sits below resistance here, so the two areas cannot overlap.
        expect(support.upper).toBeLessThanOrEqual(resistance.lower);
      }
    }
  });

  it('reports confluence only for the timeframes that were supplied', () => {
    expect(report.confluence.timeframes).toEqual(['M15', 'M30', 'H1', 'H4']);
    expect(report.warnings.join(' ')).not.toContain('Only one timeframe was supplied');
  });

  it('produces a coherent trade setup or an explicit no-trade result', () => {
    const setup = report.setup;
    if (setup.direction === 'NONE') {
      expect(setup.signal).toBe('NEUTRAL / WAIT');
      expect(setup.reason.length).toBeGreaterThan(0);
      return;
    }
    expect(setup.entry).not.toBeNull();
    expect(setup.stopLoss).not.toBeNull();
    expect(setup.confidence.overall).toBeGreaterThan(0);
    expect(setup.confidence.overall).toBeLessThanOrEqual(100);

    if (setup.direction === 'BUY') {
      expect(setup.stopLoss!).toBeLessThan(setup.entry!);
      if (setup.tp1 != null) {
        expect(setup.tp1).toBeGreaterThan(setup.entry!);
        expect(setup.riskReward!).toBeGreaterThan(0);
      }
    } else {
      expect(setup.stopLoss!).toBeGreaterThan(setup.entry!);
      if (setup.tp1 != null) {
        expect(setup.tp1).toBeLessThan(setup.entry!);
        expect(setup.riskReward!).toBeGreaterThan(0);
      }
    }
    expect(setup.invalidation.length).toBeGreaterThan(0);
  });

  it('keeps confidence transparent and explicitly non-probabilistic', () => {
    const c = report.setup.confidence;
    for (const value of [c.trend, c.supportResistance, c.timeframeAlignment, c.smc, c.liquidity, c.overall]) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(100);
    }
    expect(c.factors.trend.length).toBeGreaterThan(0);
    expect(c.disclaimer.toLowerCase()).toContain('not');
    expect(report.disclaimer.toLowerCase()).toContain('not financial advice');
  });

  it('does not merge materially different price areas', () => {
    const separated = analyzeMarket({
      instrument: 'XAUUSD',
      ohlc: { H1: series({ support: 2300, resistance: 2340, deepSupport: 2240, count: 240 }) },
    }).report;

    expect(separated.fusedSupport.length).toBeGreaterThanOrEqual(2);
    for (const zone of separated.fusedSupport) {
      // No single zone may span both the shallow and the deep support area.
      expect(zone.upper - zone.lower).toBeLessThan(40);
    }
  });
});

describe('evidence honesty', () => {
  it('warns when only one timeframe is available instead of claiming confluence', () => {
    const { report } = analyzeMarket({ instrument: 'EURUSD', ohlc: { M15: series({ support: 1.08, resistance: 1.09 }) } });
    expect(report.confluence.timeframes).toEqual(['M15']);
    expect(report.warnings.join(' ')).toContain('Only one timeframe was supplied');
  });

  it('returns no forced trade and clear warnings when no evidence exists', () => {
    const { report } = analyzeMarket({ instrument: 'XAUUSD' });
    expect(report.fusedSupport).toHaveLength(0);
    expect(report.fusedResistance).toHaveLength(0);
    expect(report.setup.signal).toBe('NEUTRAL / WAIT');
    expect(report.setup.direction).toBe('NONE');
    expect(report.warnings.length).toBeGreaterThan(0);
    expect(report.priceSource).toBe('UNKNOWN');
  });
});
