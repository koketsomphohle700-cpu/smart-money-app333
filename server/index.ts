import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { config } from './config.js';
import { addAudit, createUser, findUserByEmail, initDb, updateUser } from './db.js';
import { attachSession } from './auth.js';
import { hashPassword, newId } from './security.js';
import { authRouter } from './routes/auth.js';
import { paymentRouter } from './routes/payment.js';
import { scanRouter } from './routes/scan.js';
import { adminRouter } from './routes/admin.js';
import { licenseRouter } from './routes/license.js';

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

/** Creates an administrator from ADMIN_EMAIL / ADMIN_PASSWORD when configured. */
export function bootstrapAdmin(): void {
  if (!config.adminEmail || !config.adminPassword) return;
  if (config.adminPassword.length < 10) {
    console.warn('[bootstrap] ADMIN_PASSWORD must be at least 10 characters; administrator not created.');
    return;
  }
  const existing = findUserByEmail(config.adminEmail);
  if (existing) {
    if (existing.role !== 'ADMIN') updateUser(existing.id, { role: 'ADMIN' });
    return;
  }
  const now = new Date().toISOString();
  const user = createUser({
    id: newId('usr'),
    fullName: 'Platform Owner',
    email: config.adminEmail,
    whatsapp: '',
    passwordHash: hashPassword(config.adminPassword),
    role: 'ADMIN',
    createdAt: now,
    updatedAt: now,
  });
  addAudit({
    actorId: null,
    actorEmail: user.email,
    action: 'admin.bootstrapped',
    target: user.id,
    detail: 'Administrator account created from environment configuration',
    ip: null,
  });
  console.log(`[bootstrap] administrator ready: ${user.email}`);
}

export function createApp(): express.Express {
  initDb();
  bootstrapAdmin();

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use((_req, res, next) => {
    res.setHeader('Content-Security-Policy', CSP);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=(self)');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    if (process.env.NODE_ENV === 'production') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  app.use(express.json({ limit: '12mb' }));
  app.use(express.urlencoded({ extended: false, limit: '2mb' }));
  app.use(attachSession);

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', app: config.brand.name, time: new Date().toISOString() });
  });

  app.get('/api/config', (_req, res) => {
    res.json({
      brand: config.brand,
      geminiConfigured: Boolean(config.geminiApiKey),
      licensePortalConfigured: Boolean(process.env.LICENSE_PORTAL_SECRET),
      limits: {
        maxImagesPerScan: config.limits.maxImagesPerScan,
        maxImageMb: Math.round(config.limits.maxImageBytes / (1024 * 1024)),
        scansPerHour: config.limits.scansPerHourPerUser,
      },
      acceptedImageTypes: config.acceptedImageTypes,
      timeframes: ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1', 'W1'],
    });
  });

  app.use('/api/auth', authRouter());
  app.use('/api/payments', paymentRouter());
  app.use('/api/scan', scanRouter());
  app.use('/api/scans', scanRouter());
  app.use('/api/license', licenseRouter());
  app.use('/api/admin', adminRouter());

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Unknown API endpoint.', code: 'NOT_FOUND' });
  });

  const clientDir = config.clientDir;
  if (fs.existsSync(clientDir)) {
    app.use(
      express.static(clientDir, {
        index: false,
        maxAge: '1h',
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
        },
      }),
    );
    // Express 5 route patterns do not match the bare root path, so serve the
    // app shell explicitly for "/" and every other non-API GET request.
    app.use((req: Request, res: Response, next: NextFunction) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return next();
      if (req.path.startsWith('/api/')) return next();
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(clientDir, 'index.html'));
    });
  }

  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const status = typeof error === 'object' && error && 'status' in error ? Number((error as { status: unknown }).status) : 500;
    const message =
      error instanceof SyntaxError
        ? 'The request body could not be read.'
        : status >= 500
          ? 'Something went wrong on our side. Please retry.'
          : (error as Error).message;
    if (status >= 500) console.error('[server] unhandled error', error);
    res.status(Number.isFinite(status) ? status : 500).json({ error: message, code: 'SERVER_ERROR' });
  });

  return app;
}

const isDirectRun = process.argv[1] && import.meta.url === `file://${path.resolve(process.argv[1])}`;
if (isDirectRun) {
  const app = createApp();
  app.listen(config.port, '0.0.0.0', () => {
    console.log(`[server] ${config.brand.name} listening on 0.0.0.0:${config.port}`);
  });
}
