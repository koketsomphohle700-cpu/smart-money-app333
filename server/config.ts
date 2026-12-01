import path from 'node:path';

const dataDir = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.resolve(process.cwd(), 'data');

function int(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : fallback;
}

export const config = {
  port: int(process.env.PORT, 3000),
  dataDir,
  uploadsDir: path.join(dataDir, 'uploads'),
  dbFile: path.join(dataDir, 'db.json'),
  clientDir: path.resolve(process.cwd(), 'dist/client'),
  sessionCookie: 'sri_session',
  sessionTtlDays: 30,
  geminiApiKey: (process.env.GEMINI_API_KEY ?? '').trim(),
  geminiModel: (process.env.GEMINI_MODEL ?? 'gemini-2.5-flash').trim(),
  geminiTimeoutMs: int(process.env.GEMINI_TIMEOUT_MS, 45_000),
  adminEmail: (process.env.ADMIN_EMAIL ?? '').trim().toLowerCase(),
  adminPassword: process.env.ADMIN_PASSWORD ?? '',
  // Secret for the administrator sign-in portal. Falls back to ADMIN_PASSWORD so
  // a single configured secret still unlocks the portal. Never sent to the client.
  adminPortalPassword: (process.env.ADMIN_PORTAL_PASSWORD ?? process.env.ADMIN_PASSWORD ?? '').trim(),
  brand: {
    name: 'S&R Intelligence AI',
    tagline: 'Multi-timeframe precision. Smart money intelligence.',
    priceCents: 10_000,
    priceLabel: 'R100',
    currency: 'ZAR',
    whatsappNumber: '27661218299',
    whatsappDisplay: '+27 66 121 8299',
    bank: {
      name: 'CAPITEC BANK',
      accountNumber: '1735470412',
      accountType: 'Immediate payment / EFT',
      amountLabel: 'R100.00',
      referenceHint: 'Your full name or your unique payment reference',
    },
  },
  limits: {
    maxImagesPerScan: 5,
    maxImageBytes: 8 * 1024 * 1024,
    maxProofBytes: 8 * 1024 * 1024,
    scansPerHourPerUser: 30,
    scansPerHourPerIp: 90,
    authAttemptsPer15Min: 12,
    maxHistoryPage: 50,
  },
  acceptedImageTypes: ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'],
} as const;

export type AppConfig = typeof config;
