import { atrSeries, clamp, lastNumber, meanRange, round, swingPoints } from './indicators.js';
import type {
  Candle,
  Direction,
  FairValueGap,
  LiquidityLevel,
  OrderBlock,
  SmcAnalysis,
  SmcEvent,
  Timeframe,
} from './types.js';

export interface SmcOptions {
  atrPeriod?: number;
  swingLookback?: number;
  maxOrderBlocks?: number;
  maxFvgs?: number;
  maxEvents?: number;
}

function emptySmc(timeframe: Timeframe | null, note: string): SmcAnalysis {
  return {
    timeframe,
    structure: { bias: 'NEUTRAL', label: 'Structure unavailable', swings: [], dealingRange: null },
    events: [],
    orderBlocks: [],
    fairValueGaps: [],
    imbalances: [],
    liquidity: { buySide: [], sellSide: [], sweeps: [], internalCount: 0, externalCount: 0 },
    displacement: [],
    inducement: [],
    premiumDiscount: null,
    confirmations: [],
    evidenceCount: 0,
    source: 'ENGINE',
    notes: [note],
  };
}

const SIGNIFICANCE: Record<string, string> = {
  BOS: 'A close beyond the prior swing confirms the existing structure direction and continuation intent.',
  CHOCH: 'The first close against the prior structure direction, warning that the trend may be turning.',
  MSS: 'A change of character delivered with displacement, the strongest sign of a genuine structure shift.',
  HH: 'Higher high: buyers extended the range, bullish continuation evidence.',
  HL: 'Higher low: the pullback held above the previous low, bullish structure intact.',
  LH: 'Lower high: sellers capped the bounce, bearish continuation evidence.',
  LL: 'Lower low: sellers extended the range, bearish continuation evidence.',
  EQUAL_HIGHS: 'Equal highs leave resting buy-side liquidity that price often sweeps before reversing.',
  EQUAL_LOWS: 'Equal lows leave resting sell-side liquidity that price often sweeps before reversing.',
  LIQUIDITY_SWEEP: 'Price traded beyond a known level and closed back inside, trapping breakout traders.',
  INTERNAL_LIQUIDITY: 'Liquidity resting inside the current dealing range, the usual first target.',
  EXTERNAL_LIQUIDITY: 'Liquidity at the range extremes, the usual expansion objective.',
  ORDER_BLOCK: 'The last opposing candle before displacement; the origin of the impulsive move.',
  BREAKER_BLOCK: 'A violated order block that price now trades back into, flipping its role.',
  MITIGATION_BLOCK: 'An order block price has returned to, allowing the originators to be filled.',
  FVG: 'A price inefficiency left by displacement that the market often revisits.',
  IMBALANCE: 'A smaller price inefficiency that can still attract price on the retrace.',
  DISPLACEMENT: 'An energetic, wide-bodied move showing aggressive participation.',
  INDUCEMENT: 'Minor liquidity placed before the real level to bait early entries.',
  PREMIUM: 'Price is in the upper half of the dealing range, favourable for selling.',
  DISCOUNT: 'Price is in the lower half of the dealing range, favourable for buying.',
};

/**
 * Full Smart Money Concepts read of one candle series.
 * Every concept carries an explanation and only claims what the data actually shows:
 * a BOS requires a candle close beyond the swing, wick-only breaks are not counted.
 */
export function analyzeSmc(candles: Candle[], timeframe: Timeframe | null, options: SmcOptions = {}): SmcAnalysis {
  const atrPeriod = options.atrPeriod ?? 14;
  const lookback = options.swingLookback ?? 2;
  const maxOrderBlocks = options.maxOrderBlocks ?? 4;
  const maxFvgs = options.maxFvgs ?? 5;
  const maxEvents = options.maxEvents ?? 6;

  if (candles.length < 6) {
    return emptySmc(
      timeframe,
      'Fewer than six candles were available, so market structure, order blocks and fair value gaps cannot be read reliably.',
    );
  }

  const atrRaw = lastNumber(atrSeries(candles, atrPeriod));
  const atrValue = atrRaw && atrRaw > 0 ? atrRaw : meanRange(candles) || 1e-6;
  const lastClose = candles[candles.length - 1]!.close;
  const notes: string[] = [
    `Market structure read from ${candles.length} ${timeframe ?? 'supplied'} candles.`,
    'A break of structure requires a candle close beyond the swing; wick-only breaks are not counted as confirmation.',
  ];

  const highPoints = swingPoints(candles, 'high', lookback);
  const lowPoints = swingPoints(candles, 'low', lookback);

  // ---- swing labelling (HH / HL / LH / LL) -------------------------------
  const combined = [
    ...highPoints.map((point) => ({ ...point, kind: 'HIGH' as const })),
    ...lowPoints.map((point) => ({ ...point, kind: 'LOW' as const })),
  ].sort((a, b) => a.index - b.index);

  let previousHigh: number | null = null;
  let previousLow: number | null = null;
  const events: SmcEvent[] = [];

  const swings = combined.map((swing) => {
    let label: string;
    if (swing.kind === 'HIGH') {
      label = previousHigh === null ? 'HIGH' : swing.price > previousHigh ? 'HH' : 'LH';
      previousHigh = swing.price;
    } else {
      label = previousLow === null ? 'LOW' : swing.price < previousLow ? 'LL' : 'HL';
      previousLow = swing.price;
    }
    if (['HH', 'HL', 'LH', 'LL'].includes(label)) {
      events.push({
        type: label as SmcEvent['type'],
        label: `${label} at ${round(swing.price, 5)}`,
        direction: label === 'HH' || label === 'HL' ? 'BULLISH' : 'BEARISH',
        price: round(swing.price, 5),
        index: swing.index,
        significance: SIGNIFICANCE[label] ?? '',
        observed: true,
      });
    }
    return { index: swing.index, price: round(swing.price, 5), kind: swing.kind, label };
  });

  const highs = swings.filter((swing) => swing.kind === 'HIGH');
  const lows = swings.filter((swing) => swing.kind === 'LOW');
  const lastHigh = highs.at(-1);
  const previousHighSwing = highs.at(-2);
  const lastLow = lows.at(-1);
  const previousLowSwing = lows.at(-2);

  let structureScore = 0;
  if (lastHigh && previousHighSwing) structureScore += lastHigh.price > previousHighSwing.price ? 1 : -1;
  if (lastLow && previousLowSwing) structureScore += lastLow.price < previousLowSwing.price ? -1 : 1;
  const bias: Direction = structureScore >= 1 ? 'BULLISH' : structureScore <= -1 ? 'BEARISH' : 'NEUTRAL';

  // ---- dealing range and premium / discount ------------------------------
  const recentHighs = highs.slice(-2).map((swing) => swing.price);
  const recentLows = lows.slice(-2).map((swing) => swing.price);
  const dealingRange =
    recentHighs.length > 0 && recentLows.length > 0
      ? {
          high: round(Math.max(...recentHighs), 5),
          low: round(Math.min(...recentLows), 5),
          equilibrium: round((Math.max(...recentHighs) + Math.min(...recentLows)) / 2, 5),
        }
      : null;

  let premiumDiscount: SmcAnalysis['premiumDiscount'] = null;
  if (dealingRange) {
    const position =
      lastClose > dealingRange.equilibrium ? 'PREMIUM' : lastClose < dealingRange.equilibrium ? 'DISCOUNT' : 'EQUILIBRIUM';
    premiumDiscount = {
      equilibrium: dealingRange.equilibrium,
      position,
      note:
        position === 'PREMIUM'
          ? `Price at ${round(lastClose, 5)} is above the ${dealingRange.equilibrium} equilibrium: premium half of the range, better for selling into resistance.`
          : position === 'DISCOUNT'
            ? `Price at ${round(lastClose, 5)} is below the ${dealingRange.equilibrium} equilibrium: discount half of the range, better for buying into support.`
            : `Price is sitting at the ${dealingRange.equilibrium} equilibrium, no directional edge from range position.`,
    };
    events.push({
      type: position === 'PREMIUM' ? 'PREMIUM' : position === 'DISCOUNT' ? 'DISCOUNT' : 'PREMIUM',
      label: `${position} range position`,
      direction: position === 'PREMIUM' ? 'BEARISH' : position === 'DISCOUNT' ? 'BULLISH' : 'NEUTRAL',
      price: round(lastClose, 5),
      index: candles.length - 1,
      significance: SIGNIFICANCE[position === 'EQUILIBRIUM' ? 'PREMIUM' : position] ?? '',
      observed: true,
    });
  }

  // ---- BOS / CHoCH / MSS ------------------------------------------------
  let structureDir: Direction = 'NEUTRAL';
  let lastBrokenHigh = -1;
  let lastBrokenLow = -1;
  const breaks: { index: number; type: 'BOS' | 'CHOCH' | 'MSS'; direction: Direction; price: number; range: number }[] = [];

  for (let i = 1; i < candles.length; i += 1) {
    const candle = candles[i]!;
    const priorHigh = highPoints.filter((point) => point.index < i - 1 && point.index > lastBrokenHigh).at(-1);
    if (priorHigh && candle.close > priorHigh.price) {
      const type = structureDir === 'BEARISH' ? 'CHOCH' : 'BOS';
      const range = candle.high - candle.low;
      breaks.push({
        index: i,
        type: type === 'CHOCH' && range >= 1.2 * atrValue ? 'MSS' : type,
        direction: 'BULLISH',
        price: priorHigh.price,
        range,
      });
      lastBrokenHigh = priorHigh.index;
      structureDir = 'BULLISH';
    }
    const priorLow = lowPoints.filter((point) => point.index < i - 1 && point.index > lastBrokenLow).at(-1);
    if (priorLow && candle.close < priorLow.price) {
      const type = structureDir === 'BULLISH' ? 'CHOCH' : 'BOS';
      const range = candle.high - candle.low;
      breaks.push({
        index: i,
        type: type === 'CHOCH' && range >= 1.2 * atrValue ? 'MSS' : type,
        direction: 'BEARISH',
        price: priorLow.price,
        range,
      });
      lastBrokenLow = priorLow.index;
      structureDir = 'BEARISH';
    }
  }

  for (const item of breaks.slice(-4)) {
    events.push({
      type: item.type,
      label: `${item.type} ${item.direction === 'BULLISH' ? 'bullish' : 'bearish'} through ${round(item.price, 5)}`,
      direction: item.direction,
      price: round(item.price, 5),
      index: item.index,
      significance: SIGNIFICANCE[item.type] ?? '',
      observed: true,
    });
  }

  // ---- liquidity sweeps, equal highs/lows -------------------------------
  const sweeps: SmcEvent[] = [];
  for (let i = 1; i < candles.length; i += 1) {
    const candle = candles[i]!;
    const priorHigh = highPoints.filter((point) => point.index < i).at(-1);
    if (priorHigh && candle.high > priorHigh.price && candle.close < priorHigh.price) {
      sweeps.push({
        type: 'LIQUIDITY_SWEEP',
        label: `Buy-side sweep above ${round(priorHigh.price, 5)} then rejection`,
        direction: 'BEARISH',
        price: round(priorHigh.price, 5),
        index: i,
        significance: SIGNIFICANCE.LIQUIDITY_SWEEP ?? '',
        observed: true,
      });
    }
    const priorLow = lowPoints.filter((point) => point.index < i).at(-1);
    if (priorLow && candle.low < priorLow.price && candle.close > priorLow.price) {
      sweeps.push({
        type: 'LIQUIDITY_SWEEP',
        label: `Sell-side sweep below ${round(priorLow.price, 5)} then rejection`,
        direction: 'BULLISH',
        price: round(priorLow.price, 5),
        index: i,
        significance: SIGNIFICANCE.LIQUIDITY_SWEEP ?? '',
        observed: true,
      });
    }
  }

  const equalHighGroups: { price: number; index: number; count: number }[] = [];
  for (let i = 1; i < highPoints.length; i += 1) {
    const a = highPoints[i - 1]!;
    const b = highPoints[i]!;
    if (Math.abs(a.price - b.price) <= 0.1 * atrValue) {
      const existing = equalHighGroups.find((group) => Math.abs(group.price - b.price) <= 0.1 * atrValue);
      if (existing) {
        existing.count += 1;
        existing.price = (existing.price * (existing.count - 1) + b.price) / existing.count;
        existing.index = b.index;
      } else {
        equalHighGroups.push({ price: (a.price + b.price) / 2, index: b.index, count: 2 });
      }
    }
  }
  const equalLowGroups: { price: number; index: number; count: number }[] = [];
  for (let i = 1; i < lowPoints.length; i += 1) {
    const a = lowPoints[i - 1]!;
    const b = lowPoints[i]!;
    if (Math.abs(a.price - b.price) <= 0.1 * atrValue) {
      const existing = equalLowGroups.find((group) => Math.abs(group.price - b.price) <= 0.1 * atrValue);
      if (existing) {
        existing.count += 1;
        existing.price = (existing.price * (existing.count - 1) + b.price) / existing.count;
        existing.index = b.index;
      } else {
        equalLowGroups.push({ price: (a.price + b.price) / 2, index: b.index, count: 2 });
      }
    }
  }

  for (const group of equalHighGroups.slice(-2)) {
    events.push({
      type: 'EQUAL_HIGHS',
      label: `${group.count} equal highs near ${round(group.price, 5)}`,
      direction: 'BEARISH',
      price: round(group.price, 5),
      index: group.index,
      significance: SIGNIFICANCE.EQUAL_HIGHS ?? '',
      observed: true,
    });
  }
  for (const group of equalLowGroups.slice(-2)) {
    events.push({
      type: 'EQUAL_LOWS',
      label: `${group.count} equal lows near ${round(group.price, 5)}`,
      direction: 'BULLISH',
      price: round(group.price, 5),
      index: group.index,
      significance: SIGNIFICANCE.EQUAL_LOWS ?? '',
      observed: true,
    });
  }

  // ---- liquidity map ----------------------------------------------------
  const buySide: LiquidityLevel[] = [];
  const sellSide: LiquidityLevel[] = [];
  for (const group of equalHighGroups) {
    buySide.push({
      kind: 'BSL',
      price: round(group.price, 5),
      index: group.index,
      equalCount: group.count,
      label: `BSL above ${group.count} equal highs at ${round(group.price, 5)}`,
    });
  }
  for (const group of equalLowGroups) {
    sellSide.push({
      kind: 'SSL',
      price: round(group.price, 5),
      index: group.index,
      equalCount: group.count,
      label: `SSL below ${group.count} equal lows at ${round(group.price, 5)}`,
    });
  }
  for (const swing of highs.slice(-4)) {
    if (swing.price > lastClose && !buySide.some((level) => Math.abs(level.price - swing.price) <= 0.1 * atrValue)) {
      buySide.push({
        kind: 'BSL',
        price: swing.price,
        index: swing.index,
        equalCount: 1,
        label: `BSL above swing high at ${swing.price}`,
      });
    }
  }
  for (const swing of lows.slice(-4)) {
    if (swing.price < lastClose && !sellSide.some((level) => Math.abs(level.price - swing.price) <= 0.1 * atrValue)) {
      sellSide.push({
        kind: 'SSL',
        price: swing.price,
        index: swing.index,
        equalCount: 1,
        label: `SSL below swing low at ${swing.price}`,
      });
    }
  }

  let internalCount = 0;
  let externalCount = 0;
  if (dealingRange) {
    for (const level of [...buySide, ...sellSide]) {
      if (level.price > dealingRange.low && level.price < dealingRange.high) internalCount += 1;
      else externalCount += 1;
    }
  } else {
    internalCount = buySide.length + sellSide.length;
  }

  // ---- displacement -----------------------------------------------------
  const displacement: SmcEvent[] = [];
  for (let i = 1; i < candles.length; i += 1) {
    const candle = candles[i]!;
    const range = candle.high - candle.low;
    const body = Math.abs(candle.close - candle.open);
    if (range >= 1.5 * atrValue && range > 0 && body / range >= 0.6) {
      displacement.push({
        type: 'DISPLACEMENT',
        label: `${candle.close > candle.open ? 'Bullish' : 'Bearish'} displacement (${round(range / atrValue, 2)}x ATR)`,
        direction: candle.close > candle.open ? 'BULLISH' : 'BEARISH',
        price: round(candle.close, 5),
        index: i,
        significance: SIGNIFICANCE.DISPLACEMENT ?? '',
        observed: true,
      });
    }
  }

  // ---- order blocks from displacement -----------------------------------
  const orderBlocks: OrderBlock[] = [];
  for (const move of displacement.slice(-6)) {
    const bullish = move.direction === 'BULLISH';
    let originIndex: number | null = null;
    for (let j = move.index - 1; j >= Math.max(0, move.index - 6); j -= 1) {
      const candle = candles[j]!;
      const isOpposing = bullish ? candle.close < candle.open : candle.close > candle.open;
      if (isOpposing) {
        originIndex = j;
        break;
      }
    }
    if (originIndex === null) continue;
    const origin = candles[originIndex]!;
    const upper = round(Math.max(origin.open, origin.close, bullish ? origin.high : origin.close), 5);
    const lower = round(Math.min(origin.open, origin.close, bullish ? origin.close : origin.low), 5);
    if (upper <= lower) continue;
    if (
      orderBlocks.some(
        (block) => block.kind === (bullish ? 'BULLISH' : 'BEARISH') && Math.abs((block.upper + block.lower) / 2 - (upper + lower) / 2) <= 0.15 * atrValue,
      )
    ) {
      continue;
    }
    let mitigated = false;
    let breaker = false;
    for (let k = move.index + 1; k < candles.length; k += 1) {
      const candle = candles[k]!;
      if (candle.low <= upper && candle.high >= lower) mitigated = true;
      if (bullish && candle.close < lower) breaker = true;
      if (!bullish && candle.close > upper) breaker = true;
    }
    orderBlocks.push({
      kind: bullish ? 'BULLISH' : 'BEARISH',
      upper,
      lower,
      index: originIndex,
      mitigated,
      breaker,
      label: `${bullish ? 'Bullish' : 'Bearish'} ${breaker ? 'breaker' : mitigated ? 'mitigation' : 'order'} block ${lower} - ${upper}`,
      significance: breaker
        ? SIGNIFICANCE.BREAKER_BLOCK ?? ''
        : mitigated
          ? SIGNIFICANCE.MITIGATION_BLOCK ?? ''
          : SIGNIFICANCE.ORDER_BLOCK ?? '',
    });
    if (orderBlocks.length >= maxOrderBlocks) break;
  }

  // ---- fair value gaps and imbalances -----------------------------------
  const fairValueGaps: FairValueGap[] = [];
  const imbalances: FairValueGap[] = [];
  for (let i = 2; i < candles.length; i += 1) {
    const first = candles[i - 2]!;
    const third = candles[i]!;
    const build = (kind: 'BULLISH' | 'BEARISH', lower: number, upper: number): FairValueGap | null => {
      const size = upper - lower;
      if (size <= 0) return null;
      let filledPercent = 0;
      if (kind === 'BULLISH') {
        let lowest = third.low;
        for (let k = i + 1; k < candles.length; k += 1) lowest = Math.min(lowest, candles[k]!.low);
        filledPercent = clamp((upper - lowest) / size);
      } else {
        let highest = third.high;
        for (let k = i + 1; k < candles.length; k += 1) highest = Math.max(highest, candles[k]!.high);
        filledPercent = clamp((highest - lower) / size);
      }
      return {
        kind,
        upper: round(upper, 5),
        lower: round(lower, 5),
        index: i,
        filledPercent: round(filledPercent, 2),
        sizeAtr: round(size / atrValue, 2),
        label: `${kind === 'BULLISH' ? 'Bullish' : 'Bearish'} FVG ${round(lower, 5)} - ${round(upper, 5)}`,
      };
    };
    if (third.low > first.high) {
      const gap = build('BULLISH', first.high, third.low);
      if (gap) (gap.sizeAtr >= 0.25 ? fairValueGaps : imbalances).push(gap);
    } else if (third.high < first.low) {
      const gap = build('BEARISH', third.high, first.low);
      if (gap) (gap.sizeAtr >= 0.25 ? fairValueGaps : imbalances).push(gap);
    }
  }

  const recentFvgs = fairValueGaps.slice(-maxFvgs);
  const recentImbalances = imbalances.slice(-maxFvgs);
  for (const gap of recentFvgs) {
    events.push({
      type: 'FVG',
      label: gap.label,
      direction: gap.kind,
      price: round((gap.upper + gap.lower) / 2, 5),
      index: gap.index,
      significance: SIGNIFICANCE.FVG ?? '',
      observed: true,
    });
  }

  // ---- inducement -------------------------------------------------------
  const inducement: SmcEvent[] = [];
  for (const block of orderBlocks.slice(0, 3)) {
    const bullish = block.kind === 'BULLISH';
    const candidate = bullish
      ? lows.filter((swing) => swing.index < block.index).at(-1)
      : highs.filter((swing) => swing.index < block.index).at(-1);
    if (!candidate) continue;
    const distance = bullish ? block.lower - candidate.price : candidate.price - block.upper;
    if (distance > 0 && distance <= 0.6 * atrValue) {
      inducement.push({
        type: 'INDUCEMENT',
        label: `Minor ${bullish ? 'sell-side' : 'buy-side'} liquidity at ${candidate.price} ahead of the ${block.kind.toLowerCase()} order block`,
        direction: bullish ? 'BULLISH' : 'BEARISH',
        price: candidate.price,
        index: candidate.index,
        significance: SIGNIFICANCE.INDUCEMENT ?? '',
        observed: true,
      });
    }
  }

  // ---- confirmations ----------------------------------------------------
  const confirmTypes = new Set(['BOS', 'CHOCH', 'MSS', 'LIQUIDITY_SWEEP', 'DISPLACEMENT', 'ORDER_BLOCK', 'FVG', 'BREAKER_BLOCK']);
  const confirmations = events
    .filter((event) => confirmTypes.has(event.type) && event.direction === bias)
    .slice(-6);
  if (confirmations.length === 0) {
    notes.push('No smart money confirmation aligned with the current structure bias, so no confirmation is claimed.');
  }

  const allEvents = [...events, ...sweeps, ...displacement, ...inducement];
  const evidenceCount = new Set(allEvents.map((event) => event.type)).size;

  return {
    timeframe,
    structure: {
      bias,
      label:
        bias === 'BULLISH'
          ? 'Bullish structure: higher highs and higher lows are holding.'
          : bias === 'BEARISH'
            ? 'Bearish structure: lower highs and lower lows are holding.'
            : 'Range / transition: swing structure is mixed, no clear direction.',
      swings: swings.slice(-14),
      dealingRange,
    },
    events: allEvents.slice(-maxEvents * 3),
    orderBlocks,
    fairValueGaps: recentFvgs,
    imbalances: recentImbalances,
    liquidity: {
      buySide: buySide.slice(0, 4),
      sellSide: sellSide.slice(0, 4),
      sweeps: sweeps.slice(-3),
      internalCount,
      externalCount,
    },
    displacement: displacement.slice(-4),
    inducement,
    premiumDiscount,
    confirmations,
    evidenceCount,
    source: 'ENGINE',
    notes,
  };
}
