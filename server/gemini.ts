import { config } from './config.js';
import { round } from './engine/indicators.js';
import type {
  Direction,
  FairValueGap,
  LiquidityLevel,
  OrderBlock,
  RawZone,
  SmcAnalysis,
  SmcEvent,
  Timeframe,
  VisionFindings,
} from './engine/types.js';
import { isTimeframe, sortTimeframes } from './engine/types.js';

export class GeminiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status = 502, code = 'GEMINI_ERROR') {
    super(message);
    this.name = 'GeminiError';
    this.status = status;
    this.code = code;
  }
}

export interface ScreenshotInput {
  label: string;
  timeframe: Timeframe | null;
  mimeType: string;
  base64: string;
}

export interface VisionRequest {
  instrument: string;
  broker: string | null;
  currentPrice: number | null;
  timeframes: Timeframe[];
  screenshots: ScreenshotInput[];
}

const PROMPT_VERSION = 'vision-1.0.0';

export function geminiConfigured(): boolean {
  return Boolean(config.geminiApiKey);
}

function systemPrompt(request: VisionRequest): string {
  return [
    'You are the chart-vision analyst of S&R Intelligence AI, a professional trading analysis platform.',
    'Read ONLY what is visible in the supplied trading chart screenshots. Never invent prices, candles or structure.',
    'If a price axis is unreadable, set priceReadable to false for that screenshot and leave numeric prices null.',
    'Support and resistance zones must be price bands (lower <= upper) that you can actually see on the chart.',
    'For every timeframe you must rely on the screenshot that shows it. Never claim a timeframe that was not supplied.',
    'Return strict JSON matching the provided schema. Use these units: prices in the instrument quote currency, strengths 0-100.',
    `Instrument requested by the customer: ${request.instrument}. Broker/platform: ${request.broker ?? 'unspecified'}.`,
    `Timeframes the customer says they supplied: ${request.timeframes.join(', ') || 'unspecified'}.`,
    `Current price supplied by the customer: ${request.currentPrice ?? 'not supplied'}.`,
    'The screenshots are ordered; each has a label describing the timeframe the customer assigned to it.',
    'Do not output trading guarantees, do not output profit claims, and do not fabricate confirmations.',
  ].join('\n');
}

const RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    instrument: { type: 'string', nullable: true },
    currentPrice: { type: 'number', nullable: true },
    priceReadable: { type: 'boolean' },
    trend: {
      type: 'object',
      properties: {
        direction: { type: 'string', enum: ['BULLISH', 'BEARISH', 'NEUTRAL'] },
        strength: { type: 'number' },
        evidence: { type: 'string' },
      },
      required: ['direction', 'strength', 'evidence'],
    },
    screenshots: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          label: { type: 'string' },
          timeframe: { type: 'string', nullable: true },
          priceReadable: { type: 'boolean' },
          currentPrice: { type: 'number', nullable: true },
          notes: { type: 'string' },
        },
        required: ['label', 'priceReadable', 'notes'],
      },
    },
    zones: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          timeframe: { type: 'string' },
          kind: { type: 'string', enum: ['SUPPORT', 'RESISTANCE'] },
          lower: { type: 'number' },
          upper: { type: 'number' },
          reactions: { type: 'number' },
          rejectionStrength: { type: 'number' },
          liquiditySignificance: { type: 'number' },
          evidence: { type: 'string' },
        },
        required: ['timeframe', 'kind', 'lower', 'upper', 'reactions', 'evidence'],
      },
    },
    structure: {
      type: 'object',
      properties: {
        bias: { type: 'string', enum: ['BULLISH', 'BEARISH', 'NEUTRAL'] },
        label: { type: 'string' },
        dealingRangeHigh: { type: 'number', nullable: true },
        dealingRangeLow: { type: 'number', nullable: true },
        swings: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              price: { type: 'number' },
              kind: { type: 'string', enum: ['HIGH', 'LOW'] },
              label: { type: 'string' },
            },
            required: ['price', 'kind', 'label'],
          },
        },
      },
      required: ['bias', 'label'],
    },
    events: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          type: { type: 'string' },
          label: { type: 'string' },
          direction: { type: 'string', enum: ['BULLISH', 'BEARISH', 'NEUTRAL'] },
          price: { type: 'number', nullable: true },
          significance: { type: 'string' },
        },
        required: ['type', 'label', 'direction', 'significance'],
      },
    },
    orderBlocks: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: ['BULLISH', 'BEARISH'] },
          lower: { type: 'number' },
          upper: { type: 'number' },
          label: { type: 'string' },
          significance: { type: 'string' },
          mitigated: { type: 'boolean' },
        },
        required: ['kind', 'lower', 'upper', 'label', 'significance'],
      },
    },
    fairValueGaps: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: ['BULLISH', 'BEARISH'] },
          lower: { type: 'number' },
          upper: { type: 'number' },
          filledPercent: { type: 'number' },
        },
        required: ['kind', 'lower', 'upper'],
      },
    },
    liquidity: {
      type: 'object',
      properties: {
        buySide: {
          type: 'array',
          items: {
            type: 'object',
            properties: { price: { type: 'number' }, label: { type: 'string' } },
            required: ['price', 'label'],
          },
        },
        sellSide: {
          type: 'array',
          items: {
            type: 'object',
            properties: { price: { type: 'number' }, label: { type: 'string' } },
            required: ['price', 'label'],
          },
        },
        sweeps: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              label: { type: 'string' },
              direction: { type: 'string', enum: ['BULLISH', 'BEARISH', 'NEUTRAL'] },
              price: { type: 'number', nullable: true },
            },
            required: ['label', 'direction'],
          },
        },
      },
      required: ['buySide', 'sellSide'],
    },
    premiumDiscount: {
      type: 'object',
      nullable: true,
      properties: {
        equilibrium: { type: 'number' },
        position: { type: 'string', enum: ['PREMIUM', 'DISCOUNT', 'EQUILIBRIUM'] },
        note: { type: 'string' },
      },
      required: ['equilibrium', 'position', 'note'],
    },
    observations: { type: 'array', items: { type: 'string' } },
    assumptions: { type: 'array', items: { type: 'string' } },
    unavailable: { type: 'array', items: { type: 'string' } },
    warnings: { type: 'array', items: { type: 'string' } },
  },
  required: ['priceReadable', 'trend', 'screenshots', 'zones', 'structure', 'observations'],
};

type Json = Record<string, unknown>;

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function strArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function direction(value: unknown): Direction {
  return value === 'BULLISH' || value === 'BEARISH' ? value : 'NEUTRAL';
}

function asObject(value: unknown): Json {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** Convert the model's JSON into the domain types, dropping anything malformed. */
export function mapVisionPayload(payload: Json, model: string, request: VisionRequest): VisionFindings {
  const warnings: string[] = strArray(payload.warnings);
  const zones: RawZone[] = [];

  for (const item of asArray(payload.zones)) {
    const zone = asObject(item);
    const timeframe = str(zone.timeframe).toUpperCase();
    if (!isTimeframe(timeframe)) continue;
    if (!request.timeframes.includes(timeframe)) {
      warnings.push(`Ignored a ${timeframe} zone because that timeframe was not part of the upload.`);
      continue;
    }
    const lower = num(zone.lower);
    const upper = num(zone.upper);
    if (lower == null || upper == null || lower <= 0 || upper <= lower) continue;
    const kind = zone.kind === 'SUPPORT' || zone.kind === 'RESISTANCE' ? zone.kind : null;
    if (!kind) continue;
    const reactions = Math.max(1, Math.round(num(zone.reactions) ?? 1));
    zones.push({
      timeframe,
      kind,
      upper: round(upper, 5),
      lower: round(lower, 5),
      reactions,
      touches: reactions,
      lastTouchAge: null,
      rejectionStrength: Math.min(1, Math.max(0, num(zone.rejectionStrength) ?? 0.4)),
      liquiditySignificance: Math.min(1, Math.max(0, num(zone.liquiditySignificance) ?? 0.4)),
      departureStrength: 0.4,
      origin: 'VISION',
      evidence: str(zone.evidence) || `Observed ${kind.toLowerCase()} band on ${timeframe} in the screenshot.`,
    });
  }

  const structureRaw = asObject(payload.structure);
  const high = num(structureRaw.dealingRangeHigh);
  const low = num(structureRaw.dealingRangeLow);
  const dealingRange =
    high != null && low != null && high > low
      ? { high: round(high, 5), low: round(low, 5), equilibrium: round((high + low) / 2, 5) }
      : null;

  const swings = asArray(structureRaw.swings)
    .map((item, index) => {
      const swing = asObject(item);
      const price = num(swing.price);
      if (price == null) return null;
      return {
        index,
        price: round(price, 5),
        kind: swing.kind === 'LOW' ? ('LOW' as const) : ('HIGH' as const),
        label: str(swing.label) || (swing.kind === 'LOW' ? 'LOW' : 'HIGH'),
      };
    })
    .filter((swing): swing is { index: number; price: number; kind: 'HIGH' | 'LOW'; label: string } => swing !== null);

  const events: SmcEvent[] = asArray(payload.events)
    .map((item, index) => {
      const event = asObject(item);
      const type = str(event.type).toUpperCase().replace(/\s+/g, '_');
      const allowed: SmcEvent['type'][] = [
        'BOS', 'CHOCH', 'MSS', 'HH', 'HL', 'LH', 'LL', 'EQUAL_HIGHS', 'EQUAL_LOWS', 'LIQUIDITY_SWEEP',
        'INTERNAL_LIQUIDITY', 'EXTERNAL_LIQUIDITY', 'ORDER_BLOCK', 'BREAKER_BLOCK', 'MITIGATION_BLOCK',
        'FVG', 'IMBALANCE', 'DISPLACEMENT', 'INDUCEMENT', 'PREMIUM', 'DISCOUNT',
      ];
      const normalised = type === 'CHOCH' || type === 'CHoCH'.toUpperCase() ? 'CHOCH' : type;
      if (!allowed.includes(normalised as SmcEvent['type'])) return null;
      return {
        type: normalised as SmcEvent['type'],
        label: str(event.label) || normalised,
        direction: direction(event.direction),
        price: num(event.price) != null ? round(num(event.price)!, 5) : null,
        index,
        significance: str(event.significance) || 'Observed in the supplied screenshot.',
        observed: true,
      };
    })
    .filter((event): event is SmcEvent => event !== null);

  const orderBlocks: OrderBlock[] = asArray(payload.orderBlocks)
    .map((item, index) => {
      const block = asObject(item);
      const lower = num(block.lower);
      const upper = num(block.upper);
      if (lower == null || upper == null || upper <= lower) return null;
      const kind = block.kind === 'BEARISH' ? ('BEARISH' as const) : ('BULLISH' as const);
      return {
        kind,
        upper: round(upper, 5),
        lower: round(lower, 5),
        index,
        mitigated: block.mitigated === true,
        breaker: false,
        label: str(block.label) || `${kind} order block ${round(lower, 5)} - ${round(upper, 5)}`,
        significance: str(block.significance) || 'Order block observed on the screenshot.',
      };
    })
    .filter((block): block is OrderBlock => block !== null);

  const fairValueGaps: FairValueGap[] = asArray(payload.fairValueGaps)
    .map((item, index) => {
      const gap = asObject(item);
      const lower = num(gap.lower);
      const upper = num(gap.upper);
      if (lower == null || upper == null || upper <= lower) return null;
      const kind = gap.kind === 'BEARISH' ? ('BEARISH' as const) : ('BULLISH' as const);
      return {
        kind,
        upper: round(upper, 5),
        lower: round(lower, 5),
        index,
        filledPercent: Math.min(1, Math.max(0, num(gap.filledPercent) ?? 0)),
        sizeAtr: 0,
        label: `${kind === 'BULLISH' ? 'Bullish' : 'Bearish'} FVG ${round(lower, 5)} - ${round(upper, 5)}`,
      };
    })
    .filter((gap): gap is FairValueGap => gap !== null);

  const liquidityRaw = asObject(payload.liquidity);
  const toLevels = (value: unknown, kind: 'BSL' | 'SSL'): LiquidityLevel[] =>
    asArray(value)
      .map((item, index) => {
        const level = asObject(item);
        const price = num(level.price);
        if (price == null) return null;
        return {
          kind,
          price: round(price, 5),
          index,
          equalCount: 1,
          label: str(level.label) || `${kind} at ${round(price, 5)}`,
        };
      })
      .filter((level): level is LiquidityLevel => level !== null);

  const buySide = toLevels(liquidityRaw.buySide, 'BSL');
  const sellSide = toLevels(liquidityRaw.sellSide, 'SSL');
  const sweeps: SmcEvent[] = asArray(liquidityRaw.sweeps).map((item, index) => {
    const sweep = asObject(item);
    return {
      type: 'LIQUIDITY_SWEEP',
      label: str(sweep.label) || 'Liquidity sweep observed',
      direction: direction(sweep.direction),
      price: num(sweep.price) != null ? round(num(sweep.price)!, 5) : null,
      index,
      significance: 'Price swept a liquidity level visible on the screenshot.',
      observed: true,
    };
  });

  const premiumRaw = payload.premiumDiscount ? asObject(payload.premiumDiscount) : null;
  const premiumDiscount =
    premiumRaw && num(premiumRaw.equilibrium) != null
      ? {
          equilibrium: round(num(premiumRaw.equilibrium)!, 5),
          position:
            premiumRaw.position === 'PREMIUM' || premiumRaw.position === 'DISCOUNT'
              ? (premiumRaw.position as 'PREMIUM' | 'DISCOUNT')
              : ('EQUILIBRIUM' as const),
          note: str(premiumRaw.note) || 'Range position read from the screenshot.',
        }
      : null;

  const confirmations = events.filter((event) =>
    ['BOS', 'CHOCH', 'MSS', 'LIQUIDITY_SWEEP', 'DISPLACEMENT', 'ORDER_BLOCK', 'FVG'].includes(event.type),
  );

  const smc: SmcAnalysis = {
    timeframe: request.timeframes.length === 1 ? request.timeframes[0]! : null,
    structure: {
      bias: direction(structureRaw.bias),
      label: str(structureRaw.label) || 'Structure read from the supplied screenshot.',
      swings,
      dealingRange,
    },
    events,
    orderBlocks,
    fairValueGaps,
    imbalances: [],
    liquidity: {
      buySide,
      sellSide,
      sweeps,
      internalCount: 0,
      externalCount: buySide.length + sellSide.length,
    },
    displacement: events.filter((event) => event.type === 'DISPLACEMENT'),
    inducement: events.filter((event) => event.type === 'INDUCEMENT'),
    premiumDiscount,
    confirmations,
    evidenceCount: new Set(events.map((event) => event.type)).size,
    source: 'VISION',
    notes: [
      'These findings come from screenshot vision only. Anything not visible in the image is reported as unavailable.',
    ],
  };

  const trendRaw = asObject(payload.trend);
  const screenshots = asArray(payload.screenshots).map((item, index) => {
    const shot = asObject(item);
    const timeframe = str(shot.timeframe).toUpperCase();
    return {
      label: str(shot.label) || request.screenshots[index]?.label || `Screenshot ${index + 1}`,
      timeframe: isTimeframe(timeframe) ? timeframe : (request.screenshots[index]?.timeframe ?? null),
      priceReadable: shot.priceReadable !== false,
      currentPrice: num(shot.currentPrice),
      notes: str(shot.notes),
    };
  });

  return {
    model,
    instrument: str(payload.instrument) || request.instrument,
    currentPrice: num(payload.currentPrice),
    priceReadable: payload.priceReadable !== false,
    timeframes: sortTimeframes([
      ...new Set<Timeframe>([
        ...zones.map((zone) => zone.timeframe),
        ...request.timeframes,
      ]),
    ]),
    screenshots:
      screenshots.length > 0
        ? screenshots
        : request.screenshots.map((shot) => ({
            label: shot.label,
            timeframe: shot.timeframe,
            priceReadable: payload.priceReadable !== false,
            currentPrice: num(payload.currentPrice),
            notes: '',
          })),
    zones,
    smc,
    trend: {
      direction: direction(trendRaw.direction),
      strength: Math.min(100, Math.max(0, Math.round(num(trendRaw.strength) ?? 0))),
      evidence: str(trendRaw.evidence) || 'Trend read from the supplied screenshot.',
    },
    observations: strArray(payload.observations),
    assumptions: strArray(payload.assumptions),
    unavailable: strArray(payload.unavailable),
    warnings,
    promptVersion: PROMPT_VERSION,
  };
}

async function callGemini(request: VisionRequest, attempt: number): Promise<Json> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    config.geminiModel,
  )}:generateContent`;

  const parts: Json[] = [{ text: systemPrompt(request) }];
  for (const shot of request.screenshots) {
    parts.push({ text: `Screenshot label: ${shot.label} (timeframe ${shot.timeframe ?? 'unspecified'})` });
    parts.push({ inline_data: { mime_type: shot.mimeType, data: shot.base64 } });
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-goog-api-key': config.geminiApiKey,
      },
      body: JSON.stringify({
        contents: [{ role: 'user', parts }],
        generationConfig: {
          temperature: 0.15,
          responseMimeType: 'application/json',
          responseSchema: RESPONSE_SCHEMA,
        },
      }),
      signal: AbortSignal.timeout(config.geminiTimeoutMs),
    });
  } catch (error) {
    if (attempt < 2) {
      await new Promise((resolve) => setTimeout(resolve, 600 * (attempt + 1)));
      return callGemini(request, attempt + 1);
    }
    throw new GeminiError(
      `The chart vision service could not be reached (${(error as Error).message}). Please retry the scan.`,
      503,
      'GEMINI_UNREACHABLE',
    );
  }

  if (response.status === 429 || response.status >= 500) {
    if (attempt < 2) {
      await new Promise((resolve) => setTimeout(resolve, 800 * (attempt + 1)));
      return callGemini(request, attempt + 1);
    }
  }

  if (!response.ok) {
    const detail = (await response.text()).slice(0, 400);
    if (response.status === 400 || response.status === 403) {
      throw new GeminiError(
        'The chart vision service rejected the request. Check that GEMINI_API_KEY is valid and has access to the configured model.',
        502,
        'GEMINI_REJECTED',
      );
    }
    throw new GeminiError(
      `The chart vision service returned ${response.status}. ${detail ? 'Provider detail was logged for the administrator.' : ''}`.trim(),
      502,
      'GEMINI_HTTP_ERROR',
    );
  }

  const body = (await response.json()) as Json;
  const candidates = asArray(body.candidates);
  const first = asObject(candidates[0]);
  const content = asObject(first.content);
  const text = asArray(content.parts)
    .map((part) => str(asObject(part).text))
    .join('');
  if (!text) {
    throw new GeminiError('The chart vision service returned an empty response. Please retry the scan.', 502, 'GEMINI_EMPTY');
  }
  try {
    return JSON.parse(text) as Json;
  } catch {
    throw new GeminiError('The chart vision service returned malformed JSON, so the scan was rejected rather than guessed.', 502, 'GEMINI_INVALID_JSON');
  }
}

/** Analyse uploaded screenshots with Gemini multimodal vision and structured JSON output. */
export async function analyzeScreenshots(request: VisionRequest): Promise<VisionFindings> {
  if (!geminiConfigured()) {
    throw new GeminiError(
      'Screenshot scanning needs a Gemini API key. Add GEMINI_API_KEY in Settings, then retry the scan.',
      503,
      'GEMINI_NOT_CONFIGURED',
    );
  }
  if (request.screenshots.length === 0) {
    throw new GeminiError('At least one screenshot is required for a vision scan.', 400, 'NO_SCREENSHOTS');
  }

  const payload = await callGemini(request, 0);
  const findings = mapVisionPayload(payload, config.geminiModel, request);

  if (!findings.priceReadable || findings.zones.length === 0) {
    findings.warnings.push(
      'The screenshot could not be read with enough price detail. Upload a clearer chart with a visible price axis and re-scan.',
    );
  }

  return findings;
}
