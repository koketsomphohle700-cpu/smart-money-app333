import { atrSeries, clamp, lastNumber, meanRange, median, round, swingPoints } from './indicators.js';
import {
  TF_WEIGHT,
  TF_MINUTES,
  sortTimeframes,
  type Candle,
  type FusedZone,
  type RawZone,
  type Timeframe,
  type ZoneKind,
  type ZoneStatus,
} from './types.js';

export interface DetectOptions {
  atrPeriod?: number;
  swingLookback?: number;
  toleranceAtr?: number;
  maxZonesPerKind?: number;
}

export interface FuseOptions {
  /** Reference ATR used for ATR-normalised proximity and height limits. */
  atrRef: number;
  currentPrice?: number | null;
  overlapRatioMin?: number;
  proximityAtr?: number;
  maxHeightAtr?: number;
  maxPerKind?: number;
}

const DEFAULTS = {
  atrPeriod: 14,
  swingLookback: 2,
  toleranceAtr: 0.35,
  maxZonesPerKind: 6,
  overlapRatioMin: 0.35,
  proximityAtr: 0.45,
  maxHeightAtr: 1,
  maxPerKind: 8,
};

function midOf(zone: { upper: number; lower: number }): number {
  return (zone.upper + zone.lower) / 2;
}

/**
 * Transparent zone strength (0-100).
 * Higher timeframes carry the most weight, confluence across timeframes adds a
 * diminishing-returns bonus, then reaction count, rejection quality and resting
 * liquidity complete the score.
 */
export function scoreZoneStrength(input: {
  timeframes: Timeframe[];
  reactions: number;
  rejectionStrength: number;
  liquiditySignificance: number;
}): number {
  const timeframes = input.timeframes.length > 0 ? input.timeframes : (['M15'] as Timeframe[]);
  const tfMax = Math.max(...timeframes.map((tf) => TF_WEIGHT[tf]));
  const distinct = new Set(timeframes).size;
  const tfComponent = 40 * tfMax;
  const confluenceComponent = 25 * (1 - Math.exp(-distinct / 1.8));
  const reactionComponent = 15 * Math.min(input.reactions / 6, 1);
  const rejectionComponent = 10 * clamp(input.rejectionStrength);
  const liquidityComponent = 10 * clamp(input.liquiditySignificance);
  return Math.round(
    clamp(tfComponent + confluenceComponent + reactionComponent + rejectionComponent + liquidityComponent, 0, 100),
  );
}

function buildRawZone(
  candles: Candle[],
  timeframe: Timeframe,
  kind: ZoneKind,
  cluster: { upper: number; lower: number; indexes: number[]; prices: number[]; firstIndex: number },
  atrValue: number,
  origin: string,
): RawZone {
  const atr = atrValue > 0 ? atrValue : meanRange(candles) || 1;
  let upper = cluster.upper;
  let lower = cluster.lower;
  if (upper - lower > 0.9 * atr) {
    const mid = (upper + lower) / 2;
    upper = mid + 0.45 * atr;
    lower = mid - 0.45 * atr;
  }

  let touches = 0;
  let inEpisode = false;
  let lastTouchIndex: number | null = null;
  const rejectionSamples: number[] = [];

  for (let i = 0; i < candles.length; i += 1) {
    const candle = candles[i]!;
    const intersects = candle.high >= lower && candle.low <= upper;
    if (intersects) {
      if (!inEpisode) {
        touches += 1;
        inEpisode = true;
        const range = candle.high - candle.low;
        if (range > 0) {
          const rejection =
            kind === 'RESISTANCE'
              ? (candle.high - Math.max(candle.open, candle.close)) / range
              : (Math.min(candle.open, candle.close) - candle.low) / range;
          rejectionSamples.push(clamp(rejection));
        }
      }
      lastTouchIndex = i;
    } else {
      inEpisode = false;
    }
  }

  let maxDeparture = 0;
  for (const index of cluster.indexes) {
    const slice = candles.slice(index + 1, index + 6);
    for (const candle of slice) {
      const distance = kind === 'RESISTANCE' ? lower - candle.low : candle.high - upper;
      if (distance > maxDeparture) maxDeparture = distance;
    }
  }
  const departureStrength = clamp(maxDeparture / (2 * atr), 0, 1);

  let equalCount = 0;
  for (let i = 0; i < cluster.prices.length; i += 1) {
    for (let j = i + 1; j < cluster.prices.length; j += 1) {
      if (Math.abs(cluster.prices[i]! - cluster.prices[j]!) <= 0.15 * atr) equalCount += 1;
    }
  }
  const liquiditySignificance = clamp((cluster.prices.length - 1) / 3 + equalCount * 0.15, 0, 1);
  const rejectionStrength =
    rejectionSamples.length > 0
      ? clamp(rejectionSamples.reduce((a, b) => a + b, 0) / rejectionSamples.length)
      : 0;

  return {
    timeframe,
    kind,
    upper: round(upper, 5),
    lower: round(lower, 5),
    reactions: cluster.prices.length,
    touches,
    lastTouchAge: lastTouchIndex === null ? null : candles.length - 1 - lastTouchIndex,
    rejectionStrength: round(rejectionStrength, 3),
    liquiditySignificance: round(liquiditySignificance, 3),
    departureStrength: round(departureStrength, 3),
    origin,
    evidence: `${cluster.prices.length} swing reaction${cluster.prices.length === 1 ? '' : 's'} on ${timeframe}${
      equalCount > 0 ? `, ${equalCount} near-equal level${equalCount === 1 ? '' : 's'} (resting liquidity)` : ''
    }`,
  };
}

/**
 * Detect support/resistance zones for one timeframe from OHLC candles.
 * Zones are swing clusters widened by an ATR tolerance, then scored on
 * reactions, rejection quality, departure strength and resting liquidity.
 */
export function detectZones(candles: Candle[], timeframe: Timeframe, options: DetectOptions = {}): RawZone[] {
  if (candles.length < 5) return [];
  const atrPeriod = options.atrPeriod ?? DEFAULTS.atrPeriod;
  const lookback = options.swingLookback ?? DEFAULTS.swingLookback;
  const toleranceAtr = options.toleranceAtr ?? DEFAULTS.toleranceAtr;
  const maxPerKind = options.maxZonesPerKind ?? DEFAULTS.maxZonesPerKind;

  const atrValue = lastNumber(atrSeries(candles, atrPeriod)) ?? meanRange(candles);
  if (!Number.isFinite(atrValue) || atrValue <= 0) return [];
  const tolerance = toleranceAtr * atrValue;

  const zones: RawZone[] = [];

  for (const kind of ['RESISTANCE', 'SUPPORT'] as ZoneKind[]) {
    const points = swingPoints(candles, kind === 'RESISTANCE' ? 'high' : 'low', lookback);
    if (points.length === 0) continue;

    const candidates = points.map((point) => ({
      index: point.index,
      price: point.price,
      upper: kind === 'RESISTANCE' ? point.price + 0.05 * atrValue : point.price + 0.25 * atrValue,
      lower: kind === 'RESISTANCE' ? point.price - 0.25 * atrValue : point.price - 0.05 * atrValue,
    }));

    const clusters: { upper: number; lower: number; indexes: number[]; prices: number[]; firstIndex: number }[] = [];
    for (const candidate of candidates) {
      const candidateMid = midOf(candidate);
      const existing = clusters.find((cluster) => Math.abs(midOf(cluster) - candidateMid) <= tolerance);
      if (existing) {
        existing.upper = Math.max(existing.upper, candidate.upper);
        existing.lower = Math.min(existing.lower, candidate.lower);
        existing.indexes.push(candidate.index);
        existing.prices.push(candidate.price);
      } else {
        clusters.push({
          upper: candidate.upper,
          lower: candidate.lower,
          indexes: [candidate.index],
          prices: [candidate.price],
          firstIndex: candidate.index,
        });
      }
    }

    for (const cluster of clusters) {
      zones.push(buildRawZone(candles, timeframe, kind, cluster, atrValue, 'SWING_CLUSTER'));
    }
  }

  // Previous completed day/week extremes are structural references traders watch closely.
  if (timeframe === 'D1' || timeframe === 'W1') {
    const previous = candles[candles.length - 2];
    if (previous) {
      const label = timeframe === 'D1' ? 'PREVIOUS_DAY' : 'PREVIOUS_WEEK';
      const name = timeframe === 'D1' ? 'previous day' : 'previous week';
      zones.push({
        timeframe,
        kind: 'RESISTANCE',
        upper: round(previous.high + 0.05 * atrValue, 5),
        lower: round(previous.high - 0.25 * atrValue, 5),
        reactions: 1,
        touches: 1,
        lastTouchAge: 1,
        rejectionStrength: 0.4,
        liquiditySignificance: 0.8,
        departureStrength: 0.3,
        origin: `${label}_HIGH`,
        evidence: `Previous ${name} high at ${round(previous.high, 5)}`,
      });
      zones.push({
        timeframe,
        kind: 'SUPPORT',
        upper: round(previous.low + 0.25 * atrValue, 5),
        lower: round(previous.low - 0.05 * atrValue, 5),
        reactions: 1,
        touches: 1,
        lastTouchAge: 1,
        rejectionStrength: 0.4,
        liquiditySignificance: 0.8,
        departureStrength: 0.3,
        origin: `${label}_LOW`,
        evidence: `Previous ${name} low at ${round(previous.low, 5)}`,
      });
    }
  }

  const kept: RawZone[] = [];
  for (const kind of ['RESISTANCE', 'SUPPORT'] as ZoneKind[]) {
    const ofKind = zones.filter((zone) => zone.kind === kind);
    const structural = ofKind.filter((zone) => zone.origin !== 'SWING_CLUSTER');
    const clustered = ofKind
      .filter((zone) => zone.origin === 'SWING_CLUSTER')
      .sort(
        (a, b) =>
          scoreZoneStrength({ timeframes: [b.timeframe], reactions: b.reactions, rejectionStrength: b.rejectionStrength, liquiditySignificance: b.liquiditySignificance }) -
          scoreZoneStrength({ timeframes: [a.timeframe], reactions: a.reactions, rejectionStrength: a.rejectionStrength, liquiditySignificance: a.liquiditySignificance }),
      )
      .slice(0, maxPerKind);
    kept.push(...structural, ...clustered);
  }

  return kept;
}

function compatible(a: RawZone, b: RawZone, atrRef: number, overlapRatioMin: number, proximityAtr: number): boolean {
  if (a.kind !== b.kind) return false;
  const midDistance = Math.abs(midOf(a) - midOf(b));
  // Hard guard: materially different price areas are never merged.
  if (midDistance > 0.75 * atrRef) return false;
  const heightA = a.upper - a.lower;
  const heightB = b.upper - b.lower;
  const overlap = Math.max(0, Math.min(a.upper, b.upper) - Math.max(a.lower, b.lower));
  const overlapRatio = overlap / Math.max(1e-9, Math.min(heightA, heightB));
  const withinProximity = midDistance <= proximityAtr * atrRef;
  return withinProximity && (overlapRatio >= overlapRatioMin || midDistance <= 0.25 * atrRef);
}

function statusFor(
  kind: ZoneKind,
  upper: number,
  lower: number,
  touches: number,
  strength: number,
  currentPrice: number | null | undefined,
  atrRef: number,
): { status: ZoneStatus; note: string } {
  const buffer = 0.15 * atrRef;
  if (currentPrice != null && Number.isFinite(currentPrice)) {
    if (kind === 'SUPPORT' && currentPrice < lower - buffer) {
      return { status: 'BROKEN', note: `Price is trading below the zone (${round(lower, 5)}), support has failed.` };
    }
    if (kind === 'RESISTANCE' && currentPrice > upper + buffer) {
      return { status: 'BROKEN', note: `Price is trading above the zone (${round(upper, 5)}), resistance has failed.` };
    }
    if (currentPrice >= lower && currentPrice <= upper) {
      return { status: touches <= 2 ? 'TESTED' : 'WEAKENED', note: 'Price is currently inside the zone, reaction is developing.' };
    }
  }
  if (touches === 0) return { status: 'FRESH', note: 'Untested since it formed, no price reaction recorded yet.' };
  if (touches <= 2 && strength >= 45) {
    return { status: 'TESTED', note: `Tested ${touches} time${touches === 1 ? '' : 's'} with the structure still intact.` };
  }
  return { status: 'WEAKENED', note: `Tested ${touches} times, the level is losing reaction strength.` };
}

/**
 * Fuse overlapping zones of the same kind across timeframes into consolidated zones.
 * Support and resistance are never merged together, and materially different price
 * areas stay separate.
 */
export function fuseZones(zones: RawZone[], options: FuseOptions): FusedZone[] {
  if (zones.length === 0) return [];
  const heights = zones.map((zone) => Math.max(1e-9, zone.upper - zone.lower));
  const atrRef =
    options.atrRef > 0 ? options.atrRef : Math.max(median(heights) * 1.5, 1e-6);
  const overlapRatioMin = options.overlapRatioMin ?? DEFAULTS.overlapRatioMin;
  const proximityAtr = options.proximityAtr ?? DEFAULTS.proximityAtr;
  const maxHeightAtr = options.maxHeightAtr ?? DEFAULTS.maxHeightAtr;
  const maxPerKind = options.maxPerKind ?? DEFAULTS.maxPerKind;
  const currentPrice = options.currentPrice ?? null;

  const fused: FusedZone[] = [];

  for (const kind of ['SUPPORT', 'RESISTANCE'] as ZoneKind[]) {
    const ofKind = zones
      .filter((zone) => zone.kind === kind)
      .sort((a, b) => TF_WEIGHT[b.timeframe] - TF_WEIGHT[a.timeframe] || b.reactions - a.reactions);

    const clusters: RawZone[][] = [];
    for (const zone of ofKind) {
      const target = clusters.find((cluster) =>
        cluster.every((member) => compatible(member, zone, atrRef, overlapRatioMin, proximityAtr)),
      );
      if (target) target.push(zone);
      else clusters.push([zone]);
    }

    for (const members of clusters) {
      const weights = members.map((member) => TF_WEIGHT[member.timeframe]);
      const weightSum = weights.reduce((a, b) => a + b, 0);
      const weightedMid = members.reduce((sum, member, i) => sum + midOf(member) * weights[i]!, 0) / weightSum;
      const weightedHeight = members.reduce((sum, member, i) => sum + (member.upper - member.lower) * weights[i]!, 0) / weightSum;
      const memberHeights = members.map((member) => member.upper - member.lower);
      let height = Math.max(weightedHeight, median(memberHeights));
      height = Math.min(height, maxHeightAtr * atrRef);
      height = Math.max(height, 0.02 * atrRef);

      const upper = round(weightedMid + height / 2, 5);
      const lower = round(weightedMid - height / 2, 5);
      const mid = round(weightedMid, 5);

      const timeframes = sortTimeframes([...new Set(members.map((member) => member.timeframe))]);
      const reactions = Math.max(...members.map((member) => member.reactions)) + (timeframes.length - 1);
      const touches = members.reduce((sum, member) => sum + member.touches, 0);
      const rejectionStrength = clamp(
        members.reduce((sum, member, i) => sum + member.rejectionStrength * weights[i]!, 0) / weightSum,
      );
      const liquiditySignificance = clamp(
        Math.max(...members.map((member) => member.liquiditySignificance)) + 0.1 * (timeframes.length - 1),
      );
      const strength = scoreZoneStrength({ timeframes, reactions, rejectionStrength, liquiditySignificance });
      const ages = members.map((member) => member.lastTouchAge).filter((age): age is number => age !== null);
      const minAge = ages.length > 0 ? Math.min(...ages) : null;
      const freshness = Math.round(clamp(100 - touches * 9 - (minAge === null ? 0 : Math.min(35, minAge * 1.5)), 5, 100));
      const { status, note } = statusFor(kind, upper, lower, touches, strength, currentPrice, atrRef);

      fused.push({
        id: `${kind.toLowerCase()}-${lower.toFixed(5)}-${upper.toFixed(5)}`,
        kind,
        upper,
        lower,
        mid,
        height: round(height, 5),
        timeframes,
        reactions,
        touches,
        strength,
        freshness,
        rejectionStrength: round(rejectionStrength, 3),
        liquiditySignificance: round(liquiditySignificance, 3),
        status,
        statusNote: note,
        label: `${timeframes.join(' + ')} ${kind}`,
        components: members,
      });
    }
  }

  return fused
    .sort((a, b) => b.strength - a.strength)
    .filter((zone, index, all) => {
      // Keep the list focused per kind but never hide a stronger higher-timeframe zone.
      const sameKindBefore = all.slice(0, index).filter((other) => other.kind === zone.kind).length;
      return sameKindBefore < maxPerKind;
    });
}

/** Nearest zone of a kind relative to a reference price. */
export function nearestZone(zones: FusedZone[], price: number | null | undefined): FusedZone | null {
  if (!zones.length) return null;
  if (price == null || !Number.isFinite(price)) return zones[0] ?? null;
  return [...zones].sort(
    (a, b) => Math.abs(a.mid - price) - Math.abs(b.mid - price) || b.strength - a.strength,
  )[0]!;
}

export function zoneIsAbove(zone: FusedZone, price: number): boolean {
  return zone.lower > price;
}

export function zoneIsBelow(zone: FusedZone, price: number): boolean {
  return zone.upper < price;
}

export function timeframeSpan(timeframes: Timeframe[]): number {
  if (!timeframes.length) return 0;
  return Math.max(...timeframes.map((tf) => TF_MINUTES[tf])) - Math.min(...timeframes.map((tf) => TF_MINUTES[tf]));
}
