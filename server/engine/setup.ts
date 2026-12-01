import { clamp, priceDecimals, round } from './indicators.js';
import { scoreConfidence, trendStrengthFrom } from './confidence.js';
import { sortTimeframes } from './types.js';
import type {
  ConfidenceBreakdown,
  Direction,
  FusedZone,
  Signal,
  SmcAnalysis,
  Timeframe,
  TradeSetup,
} from './types.js';

export interface SetupInput {
  instrument: string;
  bias: Direction;
  currentPrice: number | null;
  support: FusedZone[];
  resistance: FusedZone[];
  smc: SmcAnalysis;
  atrRef: number;
  confluence: { timeframes: Timeframe[]; alignment: number };
  evidenceScope: 'OHLC' | 'SCREENSHOT';
  maxTargets?: number;
}

const MIN_ZONE_STRENGTH = 38;
const MIN_RR = 1;

function pickZone(zones: FusedZone[], predicate: (zone: FusedZone) => boolean): FusedZone | null {
  return zones.find(predicate) ?? null;
}

function nearestAbove(zones: FusedZone[], price: number): FusedZone | null {
  const candidates = zones.filter((zone) => zone.upper > price).sort((a, b) => a.lower - b.lower);
  return candidates[0] ?? null;
}

function nearestBelow(zones: FusedZone[], price: number): FusedZone | null {
  const candidates = zones.filter((zone) => zone.lower < price).sort((a, b) => b.upper - a.upper);
  return candidates[0] ?? null;
}

/**
 * Build a structured trade setup from the consolidated zones and the SMC read.
 * A setup is only published when the evidence supports it; otherwise the signal
 * is NEUTRAL / WAIT and missing levels stay null instead of being invented.
 */
export function buildTradeSetup(input: SetupInput): TradeSetup {
  const { instrument, bias, currentPrice, support, resistance, smc, atrRef, confluence } = input;
  const decimals = priceDecimals(currentPrice);
  const maxTargets = input.maxTargets ?? 3;

  const trendStrength = trendStrengthFrom(smc, confluence, bias);

  // Choose the working zone that faces price in the proposed direction.
  const referencePrice = currentPrice;
  let workingZone: FusedZone | null = null;
  if (bias === 'BULLISH') {
    workingZone =
      (referencePrice != null ? nearestBelow(support, referencePrice) : null) ??
      pickZone(support, (zone) => zone.status !== 'BROKEN') ??
      support[0] ??
      null;
  } else if (bias === 'BEARISH') {
    workingZone =
      (referencePrice != null ? nearestAbove(resistance, referencePrice) : null) ??
      pickZone(resistance, (zone) => zone.status !== 'BROKEN') ??
      resistance[0] ??
      null;
  }

  const alignedConfirmations = smc.confirmations.filter((event) => event.direction === bias);
  const zoneUsable =
    workingZone !== null &&
    workingZone.status !== 'BROKEN' &&
    workingZone.strength >= MIN_ZONE_STRENGTH;

  const evidenceEnough = zoneUsable && (alignedConfirmations.length > 0 || (workingZone?.strength ?? 0) >= 70);
  const direction: 'BUY' | 'SELL' | 'NONE' =
    bias === 'BULLISH' && evidenceEnough ? 'BUY' : bias === 'BEARISH' && evidenceEnough ? 'SELL' : 'NONE';

  let entry: number | null = null;
  let entryZone: { upper: number; lower: number } | null = null;
  let stopLoss: number | null = null;
  const targets: (number | null)[] = [null, null, null];
  let targetNote = '';
  let entryNote = '';

  const notes: string[] = [];

  if (direction !== 'NONE' && workingZone) {
    const zone = workingZone;
    entryZone = { upper: round(zone.upper, decimals), lower: round(zone.lower, decimals) };
    const priceInside = referencePrice != null && referencePrice >= zone.lower && referencePrice <= zone.upper;

    if (direction === 'BUY') {
      entry = round(priceInside && referencePrice != null ? referencePrice : zone.mid, decimals);
      const structuralLow = smc.structure.swings
        .filter((swing) => swing.kind === 'LOW' && swing.price < entry!)
        .map((swing) => swing.price)
        .sort((a, b) => b - a)[0];
      const invalidationBase =
        structuralLow != null && structuralLow > zone.lower - 1.5 * atrRef
          ? Math.min(zone.lower, structuralLow)
          : zone.lower;
      stopLoss = round(invalidationBase - 0.5 * atrRef, decimals);

      const risk = entry - stopLoss;
      const opposing = resistance
        .filter((candidate) => candidate.lower > entry! + 0.2 * risk)
        .sort((a, b) => a.lower - b.lower);
      let index = 0;
      for (const candidate of opposing) {
        if (index >= maxTargets) break;
        const level = round(candidate.lower, decimals);
        if (targets.some((existing) => existing != null && Math.abs(existing - level) < 0.25 * atrRef)) continue;
        targets[index] = level;
        index += 1;
      }
      entryNote = priceInside
        ? 'Price is already trading inside the zone, so the current price is used as the entry with the zone as the tolerance band.'
        : `Entry is placed at the zone midpoint; a retracement into ${entryZone.lower} - ${entryZone.upper} is required.`;
    } else {
      entry = round(priceInside && referencePrice != null ? referencePrice : zone.mid, decimals);
      const structuralHigh = smc.structure.swings
        .filter((swing) => swing.kind === 'HIGH' && swing.price > entry!)
        .map((swing) => swing.price)
        .sort((a, b) => a - b)[0];
      const invalidationBase =
        structuralHigh != null && structuralHigh < zone.upper + 1.5 * atrRef
          ? Math.max(zone.upper, structuralHigh)
          : zone.upper;
      stopLoss = round(invalidationBase + 0.5 * atrRef, decimals);

      const risk = stopLoss - entry;
      const opposing = support
        .filter((candidate) => candidate.upper < entry! - 0.2 * risk)
        .sort((a, b) => b.upper - a.upper);
      let index = 0;
      for (const candidate of opposing) {
        if (index >= maxTargets) break;
        const level = round(candidate.upper, decimals);
        if (targets.some((existing) => existing != null && Math.abs(existing - level) < 0.25 * atrRef)) continue;
        targets[index] = level;
        index += 1;
      }
      entryNote = priceInside
        ? 'Price is already trading inside the zone, so the current price is used as the entry with the zone as the tolerance band.'
        : `Entry is placed at the zone midpoint; a retracement into ${entryZone.lower} - ${entryZone.upper} is required.`;
    }

    if (targets[0] == null) {
      targetNote =
        direction === 'BUY'
          ? 'No opposing resistance zone was available above entry, so no take-profit target is published for this setup.'
          : 'No opposing support zone was available below entry, so no take-profit target is published for this setup.';
    }
  } else if (bias === 'NEUTRAL') {
    notes.push('Structure and zones do not agree on a direction, so no trade is forced.');
    targetNote = 'No setup: the market structure is in transition and no directional bias is confirmed.';
  } else {
    notes.push(
      workingZone
        ? `The ${bias.toLowerCase()} case is not confirmed: the aligned zone scores ${workingZone.strength}/100 (minimum ${MIN_ZONE_STRENGTH}) or has no aligned smart money confirmation.`
        : `No usable ${bias === 'BULLISH' ? 'support' : 'resistance'} zone was available for a ${bias.toLowerCase()} setup.`,
    );
    targetNote = 'No valid target: there is no confirmed directional setup in the supplied data.';
  }

  const riskReward =
    entry != null && stopLoss != null && targets[0] != null
      ? round(Math.abs(targets[0] - entry) / Math.abs(entry - stopLoss), 2)
      : null;

  const hasTarget = targets[0] != null;

  const confidence: ConfidenceBreakdown = scoreConfidence({
    bias,
    trendStrength,
    supportZone: bias === 'BEARISH' ? null : workingZone,
    resistanceZone: bias === 'BULLISH' ? null : workingZone,
    confluence,
    smc,
    currentPrice,
    hasTarget,
    evidenceScope: input.evidenceScope,
  });

  // Re-run the confidence with both zone sides available for a fair S/R component.
  const balanced = scoreConfidence({
    bias,
    trendStrength,
    supportZone: bias === 'BEARISH' ? null : workingZone ?? support[0] ?? null,
    resistanceZone: bias === 'BULLISH' ? null : workingZone ?? resistance[0] ?? null,
    confluence,
    smc,
    currentPrice,
    hasTarget,
    evidenceScope: input.evidenceScope,
  });
  const finalConfidence: ConfidenceBreakdown = {
    ...balanced,
    overall: round((balanced.overall + confidence.overall) / 2, 0),
  };

  const rrAcceptable = riskReward == null || riskReward >= MIN_RR;
  let signal: Signal = 'NEUTRAL / WAIT';
  if (direction !== 'NONE') {
    const strong =
      finalConfidence.overall >= 78 &&
      (workingZone?.strength ?? 0) >= 65 &&
      alignedConfirmations.length >= 2 &&
      rrAcceptable;
    const valid = finalConfidence.overall >= 55 && (workingZone?.strength ?? 0) >= MIN_ZONE_STRENGTH && rrAcceptable;
    if (strong) signal = direction === 'BUY' ? 'STRONG BUY' : 'STRONG SELL';
    else if (valid) signal = direction === 'BUY' ? 'BUY' : 'SELL';
    else {
      signal = 'NEUTRAL / WAIT';
      notes.push(
        `Evidence is not strong enough to publish a ${direction} signal: overall confidence ${finalConfidence.overall}/100${
          riskReward != null ? `, reward-to-risk ${riskReward}` : ''
        }.`,
      );
    }
  }

  const invalidation: string[] = [];
  if (direction === 'BUY' && stopLoss != null) {
    invalidation.push(`A candle close below ${stopLoss} invalidates the bullish structure and cancels the setup.`);
    if (workingZone) {
      invalidation.push(
        `A decisive close below the ${workingZone.label} zone (${workingZone.lower}) removes the support the setup is built on.`,
      );
    }
    invalidation.push('A bearish change of character on the entry timeframe, or loss of the higher timeframe bullish structure, cancels the idea.');
  } else if (direction === 'SELL' && stopLoss != null) {
    invalidation.push(`A candle close above ${stopLoss} invalidates the bearish structure and cancels the setup.`);
    if (workingZone) {
      invalidation.push(
        `A decisive close above the ${workingZone.label} zone (${workingZone.upper}) removes the resistance the setup is built on.`,
      );
    }
    invalidation.push('A bullish change of character on the entry timeframe, or loss of the higher timeframe bearish structure, cancels the idea.');
  } else {
    invalidation.push('No setup is active, so there is nothing to invalidate. Re-scan when structure and zones align.');
  }

  const factors: string[] = [];
  if (workingZone) {
    factors.push(
      `${workingZone.label} is a consolidated zone built from ${workingZone.timeframes.join(' + ')} with strength ${workingZone.strength}/100 and status ${workingZone.status}.`,
    );
  }
  factors.push(`Structure bias is ${bias.toLowerCase()}: ${smc.structure.label}`);
  if (alignedConfirmations.length > 0) {
    factors.push(
      `Aligned smart money confirmations: ${alignedConfirmations.map((event) => event.label).join('; ')}.`,
    );
  } else {
    factors.push('No aligned smart money confirmation was found, so none is claimed.');
  }
  if (smc.premiumDiscount) factors.push(smc.premiumDiscount.note);
  if (riskReward != null) factors.push(`Reward-to-risk to TP1 is ${riskReward}:1.`);
  factors.push(`Timeframe confluence: ${confluence.timeframes.join(' + ') || 'single timeframe'} (alignment ${confluence.alignment}/100).`);

  const reason =
    direction === 'NONE'
      ? `${notes.join(' ')} The analysis therefore returns NEUTRAL / WAIT rather than a forced trade.`
      : `${direction === 'BUY' ? 'Buy' : 'Sell'} case: ${smc.structure.label} ${
          workingZone
            ? `Price is reacting at the ${workingZone.label} zone (${workingZone.lower} - ${workingZone.upper}, strength ${workingZone.strength}/100) built from ${workingZone.timeframes.join(' + ')}. `
            : ''
        }${alignedConfirmations.length > 0 ? `Confirmations: ${alignedConfirmations.map((event) => event.type).join(', ')}. ` : ''}${
          entry != null && stopLoss != null
            ? `Entry ${entry} with invalidation at ${stopLoss}${targets[0] != null ? ` and first objective ${targets[0]}` : ''}. `
            : ''
        }Overall confidence ${finalConfidence.overall}/100.`;

  return {
    instrument,
    direction,
    signal,
    bias,
    trendStrength,
    entry,
    entryZone,
    stopLoss,
    tp1: targets[0] ?? null,
    tp2: targets[1] ?? null,
    tp3: targets[2] ?? null,
    riskReward,
    targetAvailable: hasTarget,
    targetNote:
      targetNote ||
      (hasTarget
        ? `Targets are the near edges of the next opposing consolidated zones${targets.filter(Boolean).length < 3 ? '; only the available objectives are published' : ''}.`
        : 'No valid target is available in the supplied data.'),
    confidence: finalConfidence,
    supportingTimeframes: confluence.timeframes,
    zoneStrength: workingZone ? Math.round(workingZone.strength) : 0,
    smcConfirmations: alignedConfirmations.map((event) => `${event.type}: ${event.label}`),
    invalidation,
    reason,
    factors,
    entryNote:
      entryNote ||
      (direction === 'NONE'
        ? 'No entry is published because the setup is not confirmed.'
        : 'Entry is derived from the consolidated zone.'),
  };
}

/** Confluence summary across the timeframes that actually contributed data. */
export function confluenceSummary(
  timeframes: Timeframe[],
  bias: Direction,
  zones: FusedZone[],
): { timeframes: Timeframe[]; alignment: number; note: string } {
  const distinct = sortTimeframes([...new Set(timeframes)]);
  if (distinct.length === 0) {
    return { timeframes: [], alignment: 0, note: 'No timeframe data was supplied, so no confluence is claimed.' };
  }
  const alignedZones = zones.filter((zone) => zone.timeframes.length > 1);
  const alignment = Math.round(
    clamp(
      (distinct.length / 4) * 55 + (alignedZones.length > 0 ? 25 : 0) + (bias !== 'NEUTRAL' ? 20 : 0),
      0,
      100,
    ),
  );
  const note =
    distinct.length === 1
      ? `Only ${distinct[0]} data was supplied. A single timeframe cannot establish genuine multi-timeframe confirmation.`
      : `${distinct.length} timeframes supplied (${distinct.join(', ')}); ${alignedZones.length} consolidated zone(s) are shared by two or more timeframes.`;
  return { timeframes: distinct, alignment, note };
}
