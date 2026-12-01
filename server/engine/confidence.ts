import { clamp, round } from './indicators.js';
import type {
  ConfidenceBreakdown,
  Direction,
  FusedZone,
  ScoreFactor,
  SmcAnalysis,
  Timeframe,
} from './types.js';
import { TF_WEIGHT } from './types.js';

export interface ConfidenceInput {
  bias: Direction;
  trendStrength: number;
  supportZone: FusedZone | null;
  resistanceZone: FusedZone | null;
  confluence: { timeframes: Timeframe[]; alignment: number };
  smc: SmcAnalysis;
  currentPrice: number | null;
  hasTarget: boolean;
  evidenceScope: 'OHLC' | 'SCREENSHOT';
}

const DISCLAIMER =
  'This score measures how much technical evidence supports the setup in the data you supplied. It is not a statistically verified probability of winning and it does not guarantee any trading outcome.';

function sum(factors: ScoreFactor[]): number {
  return Math.round(clamp(factors.reduce((total, factor) => total + factor.points, 0), 0, 100));
}

/**
 * Transparent 0-100 confidence scoring with the contributing factors spelled out
 * for every component. Weighting: trend 22%, S/R 24%, alignment 20%, SMC 19%, liquidity 15%.
 */
export function scoreConfidence(input: ConfidenceInput): ConfidenceBreakdown {
  const { bias, trendStrength, supportZone, resistanceZone, confluence, smc } = input;
  const workingZone = bias === 'BEARISH' ? resistanceZone : supportZone;

  const trend: ScoreFactor[] = [
    {
      label: 'Structure alignment',
      points: smc.structure.bias === bias && bias !== 'NEUTRAL' ? 40 : smc.structure.bias === 'NEUTRAL' ? 16 : 6,
      detail:
        smc.structure.bias === bias && bias !== 'NEUTRAL'
          ? `Swing structure is ${smc.structure.bias.toLowerCase()} and matches the proposed direction.`
          : smc.structure.bias === 'NEUTRAL'
            ? 'Swing structure is mixed, so the trend component is limited.'
            : `Swing structure is ${smc.structure.bias.toLowerCase()} against the proposed direction.`,
    },
    {
      label: 'Trend strength reading',
      points: Math.round(30 * clamp(trendStrength / 100)),
      detail: `Measured trend strength ${Math.round(trendStrength)}/100 from swing progression and displacement.`,
    },
    {
      label: 'Displacement participation',
      points: smc.displacement.length > 0 ? 18 : 4,
      detail:
        smc.displacement.length > 0
          ? `${smc.displacement.length} displacement move(s) confirm aggressive participation.`
          : 'No displacement candle was found in the supplied data.',
    },
    {
      label: 'Range position',
      points: smc.premiumDiscount
        ? (bias === 'BULLISH' && smc.premiumDiscount.position === 'DISCOUNT') ||
          (bias === 'BEARISH' && smc.premiumDiscount.position === 'PREMIUM')
          ? 12
          : 5
        : 6,
      detail: smc.premiumDiscount?.note ?? 'Dealing range position could not be established.',
    },
  ];

  const supportResistance: ScoreFactor[] = [
    {
      label: 'Working zone strength',
      points: workingZone ? Math.round(50 * clamp(workingZone.strength / 100)) : 0,
      detail: workingZone
        ? `${workingZone.label} scores ${workingZone.strength}/100 with status ${workingZone.status}.`
        : 'No aligned zone of the required kind was available.',
    },
    {
      label: 'Timeframe confluence on the zone',
      points: workingZone ? Math.round(25 * clamp(workingZone.timeframes.length / 4)) : 0,
      detail: workingZone
        ? `${workingZone.timeframes.length} timeframe(s) overlap this price area: ${workingZone.timeframes.join(', ')}.`
        : 'No overlapping timeframes to fuse.',
    },
    {
      label: 'Zone freshness',
      points: workingZone ? Math.round(15 * clamp(workingZone.freshness / 100)) : 0,
      detail: workingZone
        ? `Freshness ${workingZone.freshness}/100 after ${workingZone.touches} touch episode(s).`
        : 'Zone freshness unavailable.',
    },
    {
      label: 'Reaction history',
      points: workingZone ? Math.round(10 * clamp(workingZone.reactions / 6)) : 0,
      detail: workingZone
        ? `${workingZone.reactions} historical reaction(s) recorded inside the consolidated zone.`
        : 'No reaction history available.',
    },
  ];

  const highestTf = confluence.timeframes.reduce<Timeframe | null>(
    (best, tf) => (best === null || TF_WEIGHT[tf] > TF_WEIGHT[best] ? tf : best),
    null,
  );
  const timeframeAlignment: ScoreFactor[] = [
    {
      label: 'Distinct timeframes in agreement',
      points: Math.round(40 * clamp(confluence.timeframes.length / 4)),
      detail: `${confluence.timeframes.length} timeframe(s) contribute to the confluence read.`,
    },
    {
      label: 'Timeframe spread',
      points: Math.round(
        30 *
          clamp(
            (confluence.timeframes.length > 1
              ? Math.max(...confluence.timeframes.map((tf) => TF_WEIGHT[tf])) -
                Math.min(...confluence.timeframes.map((tf) => TF_WEIGHT[tf]))
              : 0.1) / 0.8,
          ),
      ),
      detail:
        confluence.timeframes.length > 1
          ? `Confluence spans ${confluence.timeframes[0]} to ${confluence.timeframes[confluence.timeframes.length - 1]}.`
          : 'Only one timeframe is represented, so multi-timeframe confirmation cannot be claimed.',
    },
    {
      label: 'Higher timeframe bias',
      points: highestTf && TF_WEIGHT[highestTf] >= 0.68 ? 30 : 12,
      detail: highestTf
        ? `Highest timeframe in the read is ${highestTf}${TF_WEIGHT[highestTf] >= 0.68 ? ', which carries structural authority.' : ', which is still a lower timeframe view.'}`
        : 'No higher timeframe data was supplied.',
    },
  ];

  const alignedConfirmations = smc.confirmations.filter((event) => event.direction === bias).length;
  const smcFactors: ScoreFactor[] = [
    {
      label: 'Aligned confirmations',
      points: Math.round(45 * clamp(alignedConfirmations / 3)),
      detail:
        alignedConfirmations > 0
          ? `${alignedConfirmations} smart money confirmation(s) support the direction: ${smc.confirmations
              .filter((event) => event.direction === bias)
              .map((event) => event.type)
              .join(', ')}.`
          : 'No smart money confirmation aligned with the direction, nothing is claimed.',
    },
    {
      label: 'Order block context',
      points: smc.orderBlocks.length > 0 ? 25 : 5,
      detail:
        smc.orderBlocks.length > 0
          ? `${smc.orderBlocks.length} order block(s) mapped (${smc.orderBlocks.map((block) => block.kind.toLowerCase()).join(', ')}).`
          : 'No order block was mapped in the supplied data.',
    },
    {
      label: 'Fair value gaps / imbalances',
      points: smc.fairValueGaps.length + smc.imbalances.length > 0 ? 15 : 4,
      detail:
        smc.fairValueGaps.length + smc.imbalances.length > 0
          ? `${smc.fairValueGaps.length} fair value gap(s) and ${smc.imbalances.length} imbalance(s) detected.`
          : 'No fair value gap or imbalance detected.',
    },
    {
      label: 'Structure events',
      points: smc.events.some((event) => ['BOS', 'CHOCH', 'MSS'].includes(event.type)) ? 15 : 4,
      detail: smc.events.some((event) => ['BOS', 'CHOCH', 'MSS'].includes(event.type))
        ? 'Break of structure or change of character evidence is present.'
        : 'No break of structure or change of character in the supplied data.',
    },
  ];

  const sweepAligned = smc.liquidity.sweeps.some((event) => event.direction === bias);
  const liquidity: ScoreFactor[] = [
    {
      label: 'Liquidity levels mapped',
      points: smc.liquidity.buySide.length + smc.liquidity.sellSide.length > 0 ? 40 : 8,
      detail: `${smc.liquidity.buySide.length} buy-side and ${smc.liquidity.sellSide.length} sell-side liquidity level(s) mapped.`,
    },
    {
      label: 'Liquidity sweep confirmation',
      points: sweepAligned ? 30 : smc.liquidity.sweeps.length > 0 ? 12 : 6,
      detail: sweepAligned
        ? 'A sweep in the direction of the setup was detected, indicating trapped opposing traders.'
        : 'No aligned liquidity sweep was detected.',
    },
    {
      label: 'Objective structure',
      points: input.hasTarget ? 30 : 0,
      detail: input.hasTarget
        ? `Internal (${smc.liquidity.internalCount}) and external (${smc.liquidity.externalCount}) liquidity give measurable objectives.`
        : 'No opposing zone was available to define a target, which caps this component.',
    },
  ];

  const trendScore = sum(trend);
  const srScore = sum(supportResistance);
  const tfScore = sum(timeframeAlignment);
  const smcScore = sum(smcFactors);
  const liquidityScore = sum(liquidity);

  let overall =
    0.22 * trendScore + 0.24 * srScore + 0.2 * tfScore + 0.19 * smcScore + 0.15 * liquidityScore;

  // Evidence-scope honesty: a screenshot-only read carries less verified data.
  if (input.evidenceScope === 'SCREENSHOT') overall *= 0.92;
  if (!input.hasTarget) overall *= 0.9;
  if (bias === 'NEUTRAL') overall = Math.min(overall, 45);

  return {
    trend: trendScore,
    supportResistance: srScore,
    timeframeAlignment: tfScore,
    smc: smcScore,
    liquidity: liquidityScore,
    overall: Math.round(clamp(overall, 0, 100)),
    factors: {
      trend,
      supportResistance,
      timeframeAlignment,
      smc: smcFactors,
      liquidity,
    },
    disclaimer: DISCLAIMER,
  };
}

export function trendStrengthFrom(
  smc: SmcAnalysis,
  confluence: { timeframes: Timeframe[]; alignment: number },
  bias: Direction,
): number {
  const aligned = smc.confirmations.filter((event) => event.direction === bias).length;
  const displacement = smc.displacement.filter((event) => event.direction === bias).length;
  const base =
    (bias === 'NEUTRAL' ? 25 : 45) +
    aligned * 8 +
    displacement * 4 +
    confluence.alignment * 0.2 +
    smc.structure.swings.length * 0.5;
  return Math.round(clamp(base, 0, 100));
}

export function zoneStrengthOf(zone: FusedZone | null): number {
  return zone ? Math.round(zone.strength) : 0;
}

export function describeScore(value: number): string {
  if (value >= 80) return 'strong';
  if (value >= 60) return 'constructive';
  if (value >= 40) return 'mixed';
  return 'weak';
}

export function scoreSummary(breakdown: ConfidenceBreakdown): string {
  return `Trend ${breakdown.trend}, S/R ${breakdown.supportResistance}, alignment ${breakdown.timeframeAlignment}, SMC ${breakdown.smc}, liquidity ${breakdown.liquidity}, overall ${breakdown.overall} (${describeScore(breakdown.overall)}).`;
}

export function percent(value: number): number {
  return round(clamp(value, 0, 100), 0);
}
