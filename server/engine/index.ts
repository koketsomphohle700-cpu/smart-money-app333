import crypto from 'node:crypto';
import { atrSeries, lastNumber, median, priceDecimals, round } from './indicators.js';
import { detectZones, fuseZones } from './zones.js';
import { analyzeSmc } from './smc.js';
import { buildTradeSetup, confluenceSummary } from './setup.js';
import { trendStrengthFrom } from './confidence.js';
import {
  TIMEFRAMES,
  type AnalysisReport,
  type Candle,
  type Direction,
  type FusedZone,
  type RawZone,
  type SmcAnalysis,
  type Timeframe,
  type VisionFindings,
} from './types.js';

export const ENGINE_VERSION = '1.0.0';

export const RISK_DISCLAIMER =
  'S&R Intelligence AI is an analytical tool, not financial advice. No result guarantees profit, and trading carries a risk of loss. Every setup is based only on the data supplied for that scan.';

export interface AnalyzeInput {
  instrument: string;
  broker?: string | null;
  currentPrice?: number | null;
  ohlc?: Partial<Record<Timeframe, Candle[]>>;
  vision?: VisionFindings | null;
  screenshotLabels?: string[];
}

export interface AnalyzeResult {
  report: AnalysisReport;
}

function suppliedOhlc(ohlc: AnalyzeInput['ohlc']): { timeframe: Timeframe; candles: Candle[] }[] {
  if (!ohlc) return [];
  return TIMEFRAMES.map((timeframe) => ({ timeframe, candles: ohlc[timeframe] ?? [] })).filter(
    (entry) => entry.candles.length >= 5,
  );
}

/**
 * Single entry point used by the scanner route: turns candles and/or vision findings
 * into consolidated zones, an SMC read, a trade setup and a full report.
 */
export function analyzeMarket(input: AnalyzeInput): AnalyzeResult {
  const entries = suppliedOhlc(input.ohlc);
  const vision = input.vision ?? null;
  const warnings: string[] = [...(vision?.warnings ?? [])];
  const observations: string[] = [];
  const assumptions: string[] = [...(vision?.assumptions ?? [])];
  const unavailable: string[] = [...(vision?.unavailable ?? [])];
  const dataSources: AnalysisReport['dataSources'] = [];

  const rawZones: RawZone[] = [];
  const perTimeframeAtr: number[] = [];

  for (const entry of entries) {
    const detected = detectZones(entry.candles, entry.timeframe);
    rawZones.push(...detected);
    const atr = lastNumber(atrSeries(entry.candles, 14));
    if (atr && atr > 0) perTimeframeAtr.push(atr);
    dataSources.push({ label: `${entry.timeframe} candles (${entry.candles.length} bars)`, kind: 'OHLC' });
    observations.push(
      `${entry.timeframe}: ${detected.length} raw zones detected from ${entry.candles.length} candles.`,
    );
  }

  if (vision) {
    rawZones.push(...vision.zones);
    dataSources.push({ label: `${vision.model} screenshot read (${vision.screenshots.length} image${vision.screenshots.length === 1 ? '' : 's'})`, kind: 'SCREENSHOT' });
    observations.push(...vision.observations);
  }

  const ohlcPrice = (() => {
    for (const entry of [...entries].reverse()) {
      const last = entry.candles[entry.candles.length - 1];
      if (last) return last.close;
    }
    return null;
  })();

  const currentPrice =
    input.currentPrice ?? vision?.currentPrice ?? ohlcPrice ?? null;

  if (input.currentPrice != null) dataSources.push({ label: 'Current price supplied by the customer', kind: 'USER' });

  const priceSource: AnalysisReport['priceSource'] =
    input.currentPrice != null ? 'USER' : ohlcPrice != null ? 'OHLC' : vision?.currentPrice != null ? 'SCREENSHOT' : 'UNKNOWN';

  if (currentPrice == null) {
    unavailable.push('No current market price was available, so levels are reported without a live reference price.');
    warnings.push('Without a reference price, zone status (fresh/tested/broken) is inferred from the zone data only.');
  }

  const atrRef =
    perTimeframeAtr.length > 0
      ? median(perTimeframeAtr)
      : rawZones.length > 0
        ? median(rawZones.map((zone) => zone.upper - zone.lower)) * 1.6
        : (currentPrice ?? 1) * 0.004;

  if (atrRef > 0) {
    assumptions.push(
      `ATR reference ${round(atrRef, 5)} used for ATR-normalised zone proximity; derived from ${
        perTimeframeAtr.length > 0 ? 'the supplied candle ATRs' : rawZones.length > 0 ? 'detected zone heights' : 'a percentage of price'
      }.`,
    );
  }

  const fused = fuseZones(rawZones, { atrRef, currentPrice });
  const fusedSupport = fused.filter((zone) => zone.kind === 'SUPPORT');
  const fusedResistance = fused.filter((zone) => zone.kind === 'RESISTANCE');

  // Structure read: prefer real candles, fall back to the vision structure read.
  let smc: SmcAnalysis;
  if (entries.length > 0) {
    const highest = entries[entries.length - 1]!;
    smc = analyzeSmc(highest.candles, highest.timeframe);
    if (vision && vision.smc.structure.bias !== 'NEUTRAL' && vision.smc.structure.bias !== smc.structure.bias) {
      warnings.push(
        `Screenshot structure read is ${vision.smc.structure.bias.toLowerCase()} while the ${highest.timeframe} candle structure is ${smc.structure.bias.toLowerCase()}; the candle-based read is used for the setup.`,
      );
    }
  } else if (vision) {
    smc = vision.smc;
  } else {
    smc = analyzeSmc([], null);
    warnings.push('No candle data and no screenshot analysis were available, so no market structure could be read.');
  }

  const confluenceTimeframes = [
    ...new Set<Timeframe>([
      ...entries.map((entry) => entry.timeframe),
      ...(vision?.timeframes ?? []),
    ]),
  ].sort((a, b) => TIMEFRAMES.indexOf(a) - TIMEFRAMES.indexOf(b));

  const bias: Direction =
    smc.structure.bias !== 'NEUTRAL' ? smc.structure.bias : (vision?.trend.direction ?? 'NEUTRAL');

  const confluence = confluenceSummary(confluenceTimeframes, bias, fused);

  if (confluenceTimeframes.length === 1) {
    warnings.push(
      'Only one timeframe was supplied, so genuine multi-timeframe confirmation cannot be established for this scan.',
    );
  }
  if (confluenceTimeframes.length === 0) {
    warnings.push('No timeframe information was supplied; the report cannot claim multi-timeframe confluence.');
  }

  const setup = buildTradeSetup({
    instrument: input.instrument,
    bias,
    currentPrice,
    support: fusedSupport,
    resistance: fusedResistance,
    smc,
    atrRef,
    confluence,
    evidenceScope: entries.length > 0 ? 'OHLC' : 'SCREENSHOT',
  });

  const trendStrength = Math.round(
    (trendStrengthFrom(smc, confluence, bias) + setup.trendStrength) / 2,
  );

  if (fusedSupport.length > 0) {
    const strongest = fusedSupport[0]!;
    observations.push(
      `Strongest consolidated support: ${strongest.label} at ${strongest.lower} - ${strongest.upper} (strength ${strongest.strength}/100, ${strongest.status}).`,
    );
  }
  if (fusedResistance.length > 0) {
    const strongest = fusedResistance[0]!;
    observations.push(
      `Strongest consolidated resistance: ${strongest.label} at ${strongest.lower} - ${strongest.upper} (strength ${strongest.strength}/100, ${strongest.status}).`,
    );
  }
  if (vision && vision.screenshots.length > 0 && vision.timeframes.length <= 1) {
    observations.push(
      'Screenshot analysis reflects only what is visible in the uploaded image; hidden timeframe confirmation is not claimed.',
    );
  }

  const report: AnalysisReport = {
    id: crypto.randomUUID(),
    instrument: input.instrument,
    broker: input.broker ?? null,
    generatedAt: new Date().toISOString(),
    currentPrice: currentPrice != null ? round(currentPrice, priceDecimals(currentPrice)) : null,
    priceSource,
    atrReference: atrRef > 0 ? round(atrRef, 5) : null,
    dataSources,
    fusedSupport,
    fusedResistance,
    smc: { ...smc, timeframe: smc.timeframe ?? entries.at(-1)?.timeframe ?? null },
    setup: { ...setup, trendStrength },
    confluence,
    observations,
    assumptions,
    unavailable,
    warnings: [...new Set(warnings)],
    disclaimer: RISK_DISCLAIMER,
    engineVersion: ENGINE_VERSION,
  };

  return { report };
}

export function zoneLabel(zone: FusedZone): string {
  return `${zone.label} ${zone.lower} - ${zone.upper}`;
}
