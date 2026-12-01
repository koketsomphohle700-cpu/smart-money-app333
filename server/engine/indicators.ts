import type { Candle } from './types.js';

export function trueRange(prev: Candle | undefined, current: Candle): number {
  const highLow = current.high - current.low;
  if (!prev) return highLow;
  return Math.max(highLow, Math.abs(current.high - prev.close), Math.abs(current.low - prev.close));
}

/** Wilder-smoothed ATR series. Entries before the first full period are null. */
export function atrSeries(candles: Candle[], period = 14): (number | null)[] {
  const out: (number | null)[] = [];
  if (candles.length === 0) return out;
  const ranges: number[] = [];
  for (let i = 0; i < candles.length; i += 1) {
    ranges.push(trueRange(candles[i - 1], candles[i]!));
  }
  if (candles.length < period) {
    const avg = ranges.reduce((a, b) => a + b, 0) / ranges.length;
    return candles.map(() => avg);
  }
  let sum = 0;
  for (let i = 0; i < period; i += 1) sum += ranges[i]!;
  let prevAtr = sum / period;
  for (let i = 0; i < candles.length; i += 1) {
    if (i < period - 1) {
      out.push(null);
      continue;
    }
    if (i === period - 1) {
      out.push(prevAtr);
      continue;
    }
    prevAtr = (prevAtr * (period - 1) + ranges[i]!) / period;
    out.push(prevAtr);
  }
  return out;
}

export function lastNumber(values: (number | null)[]): number | null {
  for (let i = values.length - 1; i >= 0; i -= 1) {
    const value = values[i];
    if (typeof value === 'number' && Number.isFinite(value)) return value;
  }
  return null;
}

export function meanRange(candles: Candle[]): number {
  if (candles.length === 0) return 0;
  const total = candles.reduce((sum, c) => sum + Math.abs(c.high - c.low), 0);
  return total / candles.length;
}

export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1]! + sorted[mid]!) / 2 : sorted[mid]!;
}

export function clamp(value: number, min = 0, max = 1): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function round(value: number, decimals = 2): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/** Number of decimals that suits the instrument's price magnitude. */
export function priceDecimals(price: number | null | undefined): number {
  if (!price || !Number.isFinite(price)) return 2;
  if (price >= 100) return 2;
  if (price >= 1) return 4;
  return 5;
}

export interface SwingPoint {
  index: number;
  price: number;
}

/** Fractal swing points: a candle whose high/low is the extreme of its neighbourhood. */
export function swingPoints(candles: Candle[], kind: 'high' | 'low', lookback = 2): SwingPoint[] {
  const points: SwingPoint[] = [];
  for (let i = lookback; i < candles.length - lookback; i += 1) {
    const value = kind === 'high' ? candles[i]!.high : candles[i]!.low;
    let isSwing = true;
    for (let j = i - lookback; j <= i + lookback; j += 1) {
      if (j === i) continue;
      const compare = kind === 'high' ? candles[j]!.high : candles[j]!.low;
      if (kind === 'high' ? compare >= value : compare <= value) {
        isSwing = false;
        break;
      }
    }
    if (isSwing) points.push({ index: i, price: value });
  }
  return points;
}
