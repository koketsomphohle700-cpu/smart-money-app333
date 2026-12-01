/** Client-side mirrors of the server analysis contracts. */

export type Timeframe = 'M1' | 'M5' | 'M15' | 'M30' | 'H1' | 'H4' | 'D1' | 'W1';
export type Direction = 'BULLISH' | 'BEARISH' | 'NEUTRAL';
export type Signal = 'STRONG BUY' | 'BUY' | 'NEUTRAL / WAIT' | 'SELL' | 'STRONG SELL';
export type ZoneKind = 'SUPPORT' | 'RESISTANCE';
export type ZoneStatus = 'FRESH' | 'TESTED' | 'WEAKENED' | 'BROKEN';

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
}

export interface SmcEvent {
  type: string;
  label: string;
  direction: Direction;
  price: number | null;
  index: number;
  significance: string;
  observed: boolean;
}

export interface OrderBlock {
  kind: 'BULLISH' | 'BEARISH';
  upper: number;
  lower: number;
  index: number;
  mitigated: boolean;
  strength: number;
  note: string;
}

export interface FairValueGap {
  kind: 'BULLISH' | 'BEARISH';
  upper: number;
  lower: number;
  index: number;
  filled: boolean;
  note: string;
}

export interface LiquidityLevel {
  kind: 'BSL' | 'SSL';
  price: number;
  index: number;
  swept: boolean;
  note: string;
}

export interface SmcAnalysis {
  timeframe: Timeframe | null;
  structure: Direction;
  events: SmcEvent[];
  confirmations: SmcEvent[];
  orderBlocks: OrderBlock[];
  fairValueGaps: FairValueGap[];
  liquidity: LiquidityLevel[];
  premiumDiscount: { equilibrium: number | null; zone: 'PREMIUM' | 'DISCOUNT' | 'EQUILIBRIUM' | 'UNKNOWN'; note: string };
  notes: string[];
  source: 'ENGINE' | 'VISION';
  evidenceCount: number;
}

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

export interface User {
  id: string;
  fullName: string;
  email: string;
  whatsapp: string;
  role: 'CUSTOMER' | 'ADMIN';
  createdAt: string;
  license: {
    id?: string;
    key: string | null;
    status: 'NONE' | 'ACTIVE' | 'SUSPENDED' | 'REVOKED';
    lifetime: boolean;
    source?: 'MANUAL' | 'PORTAL';
    issuedAt: string | null;
    activatedAt: string | null;
    suspendedAt?: string | null;
    revokedAt?: string | null;
    notes?: string;
  } | null;
  licenseActive: boolean;
  paymentStatus: 'NONE' | 'SUBMITTED' | 'VERIFIED' | 'REJECTED';
  scans: number;
}

export interface Payment {
  id: string;
  reference: string;
  amountCents: number;
  status: 'SUBMITTED' | 'VERIFIED' | 'REJECTED';
  submittedAt?: string;
  createdAt?: string;
  reviewedAt: string | null;
  reviewedBy?: string | null;
  rejectionReason: string | null;
  note?: string | null;
  hasProof?: boolean;
  proofName?: string | null;
  proofDigest?: string | null;
  customer?: { id: string; fullName: string; email: string; whatsapp: string } | null;
}

export interface ScanRecord {
  id: string;
  userId: string;
  instrument: string;
  broker: string | null;
  createdAt: string;
  signal: Signal;
  bias: Direction;
  confidence: number;
  source: 'SCREENSHOT' | 'OHLC' | 'MIXED';
  timeframes: Timeframe[];
  customerEmail?: string;
}

export interface BrandConfig {
  name: string;
  tagline: string;
  priceCents: number;
  priceLabel: string;
  currency: string;
  whatsappNumber: string;
  whatsappDisplay: string;
  bank: {
    name: string;
    accountNumber: string;
    accountType: string;
    amountLabel: string;
    referenceHint: string;
  };
}

export interface AppConfig {
  brand: BrandConfig;
  geminiConfigured: boolean;
  licensePortalConfigured: boolean;
  limits: { maxImagesPerScan: number; maxImageMb: number; scansPerHour: number };
  acceptedImageTypes: string[];
  timeframes: Timeframe[];
}

export interface AdminMetrics {
  totalCustomers: number;
  activeLicenses: number;
  pendingPayments: number;
  verifiedPayments: number;
  rejectedPayments: number;
  revenueCents: number;
  scans: number;
  suspendedLicenses: number;
  revokedLicenses: number;
}

export interface AuditEntry {
  id: string;
  actorEmail: string | null;
  action: string;
  target: string | null;
  detail: string;
  ip: string | null;
  createdAt: string;
}
