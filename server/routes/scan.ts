import { Router } from 'express';
import multer from 'multer';
import { config } from '../config.js';
import { analyzeMarket } from '../engine/index.js';
import { isTimeframe, type Candle, type Timeframe } from '../engine/types.js';
import { GeminiError, analyzeScreenshots, geminiConfigured, type ScreenshotInput } from '../gemini.js';
import { requireLicence, requireUser } from '../auth.js';
import {
  addAudit,
  countScans,
  getScanRecord,
  getScanReport,
  listScans,
  saveScan,
  type ScanSource,
} from '../db.js';
import { cleanText, clientIp, newId } from '../security.js';
import { scanIpLimiter, scanUserLimiter } from '../limits.js';
import { buildReportPdf } from '../pdf.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.limits.maxImageBytes, files: config.limits.maxImagesPerScan },
  fileFilter: (_req, file, cb) => {
    if (!(config.acceptedImageTypes as readonly string[]).includes(file.mimetype)) {
      cb(new Error('Screenshots must be PNG, JPG, JPEG or WebP images.'));
      return;
    }
    cb(null, true);
  },
});

function parseOhlc(raw: unknown): Partial<Record<Timeframe, Candle[]>> | undefined {
  if (!raw) return undefined;
  let value: unknown = raw;
  if (typeof raw === 'string') {
    if (raw.trim().length === 0) return undefined;
    try {
      value = JSON.parse(raw);
    } catch {
      throw new Error('The OHLC payload is not valid JSON.');
    }
  }
  if (typeof value !== 'object' || value === null) throw new Error('The OHLC payload must be an object keyed by timeframe.');
  const out: Partial<Record<Timeframe, Candle[]>> = {};
  for (const [key, candles] of Object.entries(value as Record<string, unknown>)) {
    if (!isTimeframe(key)) continue;
    if (!Array.isArray(candles)) continue;
    const cleaned: Candle[] = [];
    for (const item of candles.slice(0, 2000)) {
      if (typeof item !== 'object' || item === null) continue;
      const c = item as Record<string, unknown>;
      const nums = [c.open, c.high, c.low, c.close].map(Number);
      if (nums.some((n) => !Number.isFinite(n) || n <= 0)) continue;
      const [open, high, low, close] = nums as [number, number, number, number];
      if (high < low) continue;
      cleaned.push({ time: Number(c.time) || cleaned.length, open, high, low, close, volume: Number(c.volume) || undefined });
    }
    if (cleaned.length > 0) out[key] = cleaned;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function parseTimeframeList(raw: unknown): Timeframe[] {
  if (!raw) return [];
  const values = Array.isArray(raw) ? raw : String(raw).split(',');
  return values.map((v) => String(v).trim()).filter(isTimeframe);
}

function parseScreenshotTimeframes(raw: unknown): (Timeframe | null)[] {
  if (typeof raw !== 'string' || raw.trim() === '') return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((v) => (isTimeframe(v) ? v : null));
  } catch {
    return [];
  }
}

export function scanRouter(): Router {
  const router = Router();

  router.post('/', requireUser, requireLicence, (req, res, next) => {
    upload.array('screenshots', config.limits.maxImagesPerScan)(req, res, (err: unknown) => {
      if (err) {
        const message =
          err instanceof multer.MulterError
            ? err.code === 'LIMIT_FILE_SIZE'
              ? `Each screenshot must be smaller than ${Math.round(config.limits.maxImageBytes / (1024 * 1024))} MB.`
              : `You can upload up to ${config.limits.maxImagesPerScan} screenshots per scan.`
            : err instanceof Error
              ? err.message
              : 'The screenshot upload failed.';
        res.status(400).json({ error: message, code: 'UPLOAD_INVALID' });
        return;
      }
      next();
    });
  }, async (req, res) => {
    const user = req.auth!.user;
    const ip = clientIp(req);
    if (!scanUserLimiter.take(`scan:${user.id}`) || !scanIpLimiter.take(`scan-ip:${ip}`)) {
      res.status(429).json({
        error: 'Scanning is temporarily rate limited to prevent abuse. Please try again shortly.',
        code: 'RATE_LIMITED',
      });
      return;
    }

    const files = (req.files as Express.Multer.File[] | undefined) ?? [];
    const instrument = cleanText(req.body?.instrument, 40).toUpperCase();
    if (!instrument) {
      res.status(400).json({ error: 'Select or enter an instrument before scanning.', code: 'INSTRUMENT_REQUIRED' });
      return;
    }
    const broker = cleanText(req.body?.broker, 60) || null;
    const currentPriceRaw = req.body?.currentPrice;
    const currentPrice =
      currentPriceRaw != null && String(currentPriceRaw).trim() !== '' ? Number(currentPriceRaw) : null;
    if (currentPrice != null && (!Number.isFinite(currentPrice) || currentPrice <= 0)) {
      res.status(400).json({ error: 'The current price must be a positive number.', code: 'INVALID_PRICE' });
      return;
    }

    let ohlc;
    try {
      ohlc = parseOhlc(req.body?.ohlc);
    } catch (error) {
      res.status(400).json({ error: (error as Error).message, code: 'INVALID_OHLC' });
      return;
    }

    if (files.length === 0 && !ohlc) {
      res.status(400).json({
        error: 'Upload at least one chart screenshot or supply candle data to analyse.',
        code: 'EVIDENCE_REQUIRED',
      });
      return;
    }

    const declaredTimeframes = parseTimeframeList(req.body?.timeframes);
    const perShot = parseScreenshotTimeframes(req.body?.screenshotTimeframes);

    let vision = null;
    if (files.length > 0) {
      if (!geminiConfigured()) {
        res.status(503).json({
          error:
            'Screenshot scanning needs the Gemini vision key to be configured on the server. Add GEMINI_API_KEY in the environment settings, then try again.',
          code: 'GEMINI_NOT_CONFIGURED',
        });
        return;
      }
      const screenshots: ScreenshotInput[] = files.map((file, index) => ({
        label: cleanText(file.originalname, 120) || `Screenshot ${index + 1}`,
        timeframe: perShot[index] ?? declaredTimeframes[index] ?? null,
        mimeType: file.mimetype,
        base64: file.buffer.toString('base64'),
      }));
      try {
        vision = await analyzeScreenshots({
          instrument,
          broker,
          currentPrice,
          timeframes: declaredTimeframes.length > 0 ? declaredTimeframes : screenshots.map((s) => s.timeframe).filter((t): t is Timeframe => Boolean(t)),
          screenshots,
        });
      } catch (error) {
        if (error instanceof GeminiError) {
          res.status(error.status).json({ error: error.message, code: error.code });
          return;
        }
        console.error('[scan] vision failure', error);
        res.status(502).json({
          error: 'The vision service could not analyse these screenshots. Please retry with clearer images.',
          code: 'VISION_FAILED',
        });
        return;
      }
    }

    const { report } = analyzeMarket({
      instrument,
      broker,
      currentPrice,
      ohlc,
      vision,
    });

    const id = newId('scan');
    report.id = id;
    const source: ScanSource = files.length > 0 && ohlc ? 'MIXED' : files.length > 0 ? 'SCREENSHOT' : 'OHLC';

    const record = saveScan(
      {
        id,
        userId: user.id,
        instrument,
        broker,
        createdAt: report.generatedAt,
        signal: report.setup.signal,
        bias: report.setup.bias,
        confidence: report.setup.confidence.overall,
        source,
        timeframes: report.confluence.timeframes,
      },
      report,
    );

    addAudit({
      actorId: user.id,
      actorEmail: user.email,
      action: 'scan.created',
      target: id,
      detail: `${instrument} scan (${source}) → ${report.setup.signal} @ ${report.setup.confidence.overall}/100`,
      ip,
    });

    res.status(201).json({ scan: record, report });
  });

  router.get('/', requireUser, (req, res) => {
    const limit = Math.min(Number(req.query.limit) || 20, config.limits.maxHistoryPage);
    const offset = Math.max(Number(req.query.offset) || 0, 0);
    res.json({
      scans: listScans({ userId: req.auth!.user.id, limit, offset }),
      total: countScans({ userId: req.auth!.user.id }),
      limit,
      offset,
    });
  });

  router.get('/:id', requireUser, (req, res) => {
    const record = getScanRecord(String(req.params.id));
    if (!record) {
      res.status(404).json({ error: 'That analysis could not be found.', code: 'NOT_FOUND' });
      return;
    }
    const isOwner = record.userId === req.auth!.user.id;
    const isAdmin = req.auth!.user.role === 'ADMIN';
    if (!isOwner && !isAdmin) {
      res.status(404).json({ error: 'That analysis could not be found.', code: 'NOT_FOUND' });
      return;
    }
    const report = getScanReport(record.id);
    if (!report) {
      res.status(410).json({ error: 'The stored report for this analysis is no longer available.', code: 'GONE' });
      return;
    }
    res.json({ scan: record, report });
  });

  router.get('/:id/pdf', requireUser, async (req, res) => {
    const record = getScanRecord(String(req.params.id));
    const isOwner = record?.userId === req.auth!.user.id;
    const isAdmin = req.auth!.user.role === 'ADMIN';
    if (!record || (!isOwner && !isAdmin)) {
      res.status(404).json({ error: 'That analysis could not be found.', code: 'NOT_FOUND' });
      return;
    }
    const report = getScanReport(record.id);
    if (!report) {
      res.status(410).json({ error: 'The stored report for this analysis is no longer available.', code: 'GONE' });
      return;
    }
    const pdf = await buildReportPdf(report);
    addAudit({
      actorId: req.auth!.user.id,
      actorEmail: req.auth!.user.email,
      action: 'scan.pdf_downloaded',
      target: record.id,
      detail: `PDF report downloaded for ${record.instrument}`,
      ip: clientIp(req),
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="SR-Intelligence-${record.instrument.replace(/[^A-Za-z0-9]/g, '')}-${record.id}.pdf"`,
    );
    res.send(pdf);
  });

  return router;
}
