/** Shared analysis domain types for the S&R Intelligence AI engine. */

export const TIMEFRAMES = ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1', 'W1'] as const;
export type Timeframe = (typeof TIMEFRAMES)[number];

export const TF_MINUTES: Record<Timeframe, number> = {
  M1: 1,
  M5: 5,
  M15: 15,
  M30: 30,
  H1: 60,
  H4: 240,
  D1: 1440,
  W1: 10080,
};

/** Structural weight per timeframe: higher timeframes dominate, lower ones still contribute. */
export const TF_WEIGHT: Record<Timeframe, number> = {
  M1: 0.22,
  M5: 0.32,
  M15: 0.45,
  M30: 0.55,
  H1: 0.68,
  H4: 0.86,
  D1: 0.95,
  W1: 1,
};

export function isTimeframe(value: unknown): value is Timeframe {
  return typeof value === 'string' && (TIMEFRAMES as readonly string[]).includes(value);
}

export function sortTimeframes(list: Timeframe[]): Timeframe[] {
  return [...list].sort((a, b) => TF_MINUTES[a] - TF_MINUTES[b]);
}

export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export type ZoneKind = 'SUPPORT' | 'RESISTANCE';
export type ZoneStatus = 'FRESH' | 'TESTED' | 'WEAKENED' | 'BROKEN';

export interface RawZone {
  timeframe: Timeframe;
  kind: ZoneKind;
  upper: number;
  lower: number;
  /** Number of distinct price reactions observed inside the zone. */
  reactions: number;
  /** Number of distinct touch episodes. */
  touches: number;
  /** Candles since the most recent touch (null when never retested). */
  lastTouchAge: number | null;
  /** 0..1 average wick rejection strength. */
  rejectionStrength: number;
  /** 0..1 significance of resting liquidity around the zone. */
  liquiditySignificance: number;
  /** 0..1 strength of the impulsive departure away from the zone. */
  departureStrength: number;
  origin: string;
  evidence: string;
}

export interface FusedZone {
  id: string;
  kind: ZoneKind;
  upper: number;
  lower: number;
  mid: number;
  height: number;
  timeframes: Timeframe[];
  reactions: number;
  touches: number;
  strength: number;
  freshness: number;
  rejectionStrength: number;
  liquiditySignificance: number;
  status: ZoneStatus;
  statusNote: string;
  label: string;
  components: RawZone[];
}

export type Direction = 'BULLISH' | 'BEARISH' | 'NEUTRAL';

export type SmcEventType =
  | 'BOS'
  | 'CHOCH'
  | 'MSS'
  | 'HH'
  | 'HL'
  | 'LH'
  | 'LL'
  | 'EQUAL_HIGHS'
  | 'EQUAL_LOWS'
  | 'LIQUIDITY_SWEEP'
  | 'INTERNAL_LIQUIDITY'
  | 'EXTERNAL_LIQUIDITY'
  | 'ORDER_BLOCK'
  | 'BREAKER_BLOCK'
  | 'MITIGATION_BLOCK'
  | 'FVG'
  | 'IMBALANCE'
  | 'DISPLACEMENT'
  | 'INDUCEMENT'
  | 'PREMIUM'
  | 'DISCOUNT';

export interface SmcEvent {
  type: SmcEventType;
  label: string;
  direction: Direction;
  price: number | null;
  index: number;
  significance: string;
  /** True when the concept was directly observed rather than inferred. */
  observed: boolean;
}

export interface OrderBlock {
  kind: 'BULLISH' | 'BEARISH';
  upper: number;
  lower: number;
  index: number;
  mitigated: boolean;
  breaker: boolean;
  label: string;
  significance: string;
}

export interface FairValueGap {
  kind: 'BULLISH' | 'BEARISH';
  upper: number;
  lower: number;
  index: number;
  filledPercent: number;
  sizeAtr: number;
  label: string;
}

export interface LiquidityLevel {
  kind: 'BSL' | 'SSL';
  price: number;
  index: number;
  equalCount: number;
  label: string;
}

export interface SmcAnalysis {
  timeframe: Timeframe | null;
  structure: {
    bias: Direction;
    label: string;
    swings: { index: number; price: number; kind: 'HIGH' | 'LOW'; label: string }[];
    dealingRange: { high: number; low: number; equilibrium: number } | null;
  };
  events: SmcEvent[];
  orderBlocks: OrderBlock[];
  fairValueGaps: FairValueGap[];
  imbalances: FairValueGap[];
  liquidity: {
    buySide: LiquidityLevel[];
    sellSide: LiquidityLevel[];
    sweeps: SmcEvent[];
    internalCount: number;
    externalCount: number;
  };
  displacement: SmcEvent[];
  inducement: SmcEvent[];
  premiumDiscount: { equilibrium: number; position: 'PREMIUM' | 'DISCOUNT' | 'EQUILIBRIUM'; note: string } | null;
  confirmations: SmcEvent[];
  evidenceCount: number;
  source: 'ENGINE' | 'VISION';
  notes: string[];
}

export interface ScoreFactor {
  label: string;
  points: number;
  detail: string;
}

export interface ConfidenceBreakdown {
  trend: number;
  supportResistance: number;
  timeframeAlignment: number;
  smc: number;
  liquidity: number;
  overall: number;
  factors: {
    trend: ScoreFactor[];
    supportResistance: ScoreFactor[];
    timeframeAlignment: ScoreFactor[];
    smc: ScoreFactor[];
    liquidity: ScoreFactor[];
  };
  disclaimer: string;
}

export type Signal = 'STRONG BUY' | 'BUY' | 'NEUTRAL / WAIT' | 'SELL' | 'STRONG SELL';

export interface TradeSetup {
  instrument: string;
  direction: 'BUY' | 'SELL' | 'NONE';
  signal: Signal;
  bias: Direction;
  trendStrength: number;
  entry: number | null;
  entryZone: { upper: number; lower: number } | null;
  stopLoss: number | null;
  tp1: number | null;
  tp2: number | null;
  tp3: number | null;
  riskReward: number | null;
  targetAvailable: boolean;
  targetNote: string;
  confidence: ConfidenceBreakdown;
  supportingTimeframes: Timeframe[];
  zoneStrength: number;
  smcConfirmations: string[];
  invalidation: string[];
  reason: string;
  factors: string[];
  entryNote: string;
}

export interface VisionFindings {
  model: string;
  instrument: string | null;
  currentPrice: number | null;
  priceReadable: boolean;
  timeframes: Timeframe[];
  screenshots: { label: string; timeframe: Timeframe | null; priceReadable: boolean; currentPrice: number | null; notes: string }[];
  zones: RawZone[];
  smc: SmcAnalysis;
  trend: { direction: Direction; strength: number; evidence: string };
  observations: string[];
  assumptions: string[];
  unavailable: string[];
  warnings: string[];
  promptVersion: string;
}

export interface AnalysisReport {
  id: string;
  instrument: string;
  broker: string | null;
  generatedAt: string;
  currentPrice: number | null;
  priceSource: 'USER' | 'SCREENSHOT' | 'OHLC' | 'UNKNOWN';
  atrReference: number | null;
  dataSources: { label: string; kind: 'SCREENSHOT' | 'OHLC' | 'USER' }[];
  fusedSupport: FusedZone[];
  fusedResistance: FusedZone[];
  smc: SmcAnalysis;
  setup: TradeSetup;
  confluence: { timeframes: Timeframe[]; alignment: number; note: string };
  observations: string[];
  assumptions: string[];
  unavailable: string[];
  warnings: string[];
  disclaimer: string;
  engineVersion: string;
}
