import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import type { Candle } from '../server/engine/types.js';

// The server reads its configuration at import time, so the isolated data
// directory and admin credentials must exist before the modules are loaded.
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sri-journey-'));
process.env.DATA_DIR = dataDir;
process.env.SESSION_SECRET = 'journey-test-session-secret-0123456789';
process.env.ADMIN_EMAIL = 'owner@srintelligence.test';
process.env.ADMIN_PASSWORD = 'OwnerPassw0rd!2026';
process.env.GEMINI_API_KEY = '';

const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==',
  'base64',
);

const START = Date.UTC(2026, 0, 1);

function candles(support: number, resistance: number, count = 160): Candle[] {
  const out: Candle[] = [];
  const mid = (support + resistance) / 2;
  for (let i = 0; i < count; i += 1) {
    const phase = i % 20;
    let open = mid + Math.sin(i / 3) * 6;
    let high = open + 4;
    let low = open - 4;
    let close = open + Math.sin(i / 2) * 3;
    if (phase === 2) {
      low = support;
      open = support + 12;
      close = support + 15;
      high = support + 19;
    } else if (phase === 12) {
      high = resistance;
      open = resistance - 12;
      close = resistance - 15;
      low = resistance - 19;
    }
    out.push({ time: START + i * 3_600_000, open, high, low, close, volume: 1200 });
  }
  return out;
}

const OHLC = {
  H1: candles(2300, 2340),
  H4: candles(2300.5, 2339.5),
  M30: candles(2299.6, 2340.4),
};

let app: Express;
let customer: ReturnType<typeof request.agent>;
let admin: ReturnType<typeof request.agent>;
let scanId = '';

describe('commercial customer journey', () => {
  beforeAll(async () => {
    const mod = await import('../server/index.js');
    app = mod.createApp();
    customer = request.agent(app);
    admin = request.agent(app);
  });

  afterAll(() => {
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  it('registers a customer without granting a licence', async () => {
    const res = await customer.post('/api/auth/register').send({
      fullName: 'Thabo Mokoena',
      email: 'thabo@example.com',
      password: 'StrongPassw0rd!',
      whatsapp: '+27821234567',
    });
    expect([200, 201]).toContain(res.status);
    expect(res.body.user.email).toBe('thabo@example.com');
    expect(res.body.license.status).toBe('NONE');
    expect(res.body.license.key).toBeNull();

    const me = await customer.get('/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.user.role).toBe('CUSTOMER');
    expect(me.body.licenseActive).toBe(false);
    expect(me.body.priceCents).toBe(10000);
    expect(me.body.bank.accountNumber).toBe('1745470412');
  });

  it('blocks scanning until a lifetime licence is active', async () => {
    const res = await customer
      .post('/api/scan')
      .field('instrument', 'XAUUSD')
      .field('ohlc', JSON.stringify(OHLC));
    expect(res.status).toBe(403);
    expect(String(res.body.error).toLowerCase()).toContain('licen');
  });

  it('accepts proof of payment but does not activate anything by itself', async () => {
    const res = await customer
      .post('/api/payments/proof')
      .field('note', 'Paid from Capitec app, reference THABO')
      .attach('proof', PNG_1PX, { filename: 'receipt.png', contentType: 'image/png' });
    expect([200, 201]).toContain(res.status);
    expect(res.body.payment.status).toBe('SUBMITTED');

    const me = await customer.get('/api/auth/me');
    expect(me.body.payments[0].status).toBe('SUBMITTED');
    expect(me.body.licenseActive).toBe(false);
    expect(me.body.license.status).toBe('NONE');
  });

  it('refuses administrator access to a customer', async () => {
    const res = await customer.get('/api/admin/metrics');
    expect(res.status).toBe(403);
  });

  it('lets the administrator verify the payment and activate a lifetime licence', async () => {
    const login = await admin.post('/api/auth/login').send({
      email: 'owner@srintelligence.test',
      password: 'OwnerPassw0rd!2026',
    });
    expect(login.status).toBe(200);
    expect(login.body.user.role).toBe('ADMIN');

    const pending = await admin.get('/api/admin/payments');
    expect(pending.status).toBe(200);
    const payment = pending.body.payments.find((p: { status: string }) => p.status === 'SUBMITTED');
    expect(payment).toBeTruthy();

    const verify = await admin.post(`/api/admin/payments/${payment.id}/verify`).send({ note: 'Matched bank statement' });
    expect(verify.status).toBe(200);

    const me = await customer.get('/api/auth/me');
    expect(me.body.payments[0].status).toBe('VERIFIED');
    expect(me.body.licenseActive).toBe(true);
    expect(me.body.license.status).toBe('ACTIVE');
    expect(me.body.license.lifetime).toBe(true);
    expect(me.body.license.key).toMatch(/[A-Z0-9-]{8,}/);
    expect(me.body.license.activatedAt).toBeTruthy();
    // A lifetime licence must never carry an expiry date.
    expect(me.body.license.expiresAt).toBeUndefined();
  });

  it('scans with real candle data and stores a complete report', async () => {
    const res = await customer
      .post('/api/scan')
      .field('instrument', 'XAUUSD')
      .field('broker', 'Deriv')
      .field('currentPrice', '2320')
      .field('timeframes', 'M30,H1,H4')
      .field('ohlc', JSON.stringify(OHLC));

    expect(res.status).toBe(201);
    expect(res.body.scan.instrument).toBe('XAUUSD');
    expect(res.body.scan.source).toBe('OHLC');
    const report = res.body.report;
    expect(report.instrument).toBe('XAUUSD');
    expect(report.confluence.timeframes).toEqual(['M30', 'H1', 'H4']);
    expect(report.fusedSupport.length).toBeGreaterThan(0);
    expect(report.setup.signal).toBeTruthy();
    expect(report.disclaimer.toLowerCase()).toContain('not financial advice');
    expect(report.engineVersion).toBeTruthy();
    scanId = res.body.scan.id;
  });

  it('returns the saved report, its history entry and a downloadable PDF', async () => {
    const one = await customer.get(`/api/scans/${scanId}`);
    expect(one.status).toBe(200);
    expect(one.body.report.instrument).toBe('XAUUSD');

    const list = await customer.get('/api/scans?limit=10&offset=0');
    expect(list.status).toBe(200);
    expect(list.body.total).toBe(1);
    expect(list.body.scans[0].id).toBe(scanId);

    const pdf = await customer.get(`/api/scans/${scanId}/pdf`);
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toContain('application/pdf');
    expect(pdf.body.subarray(0, 4).toString()).toBe('%PDF');
  });

  it('records revenue and licence state in the administrator metrics', async () => {
    const res = await admin.get('/api/admin/metrics');
    expect(res.status).toBe(200);
    expect(res.body.metrics.verifiedPayments).toBe(1);
    expect(res.body.metrics.revenueCents).toBe(10000);
    expect(res.body.metrics.activeLicenses).toBe(1);
    expect(res.body.metrics.totalCustomers).toBeGreaterThanOrEqual(1);

    const audits = await admin.get('/api/admin/audits');
    expect(audits.status).toBe(200);
    const actions = audits.body.audits.map((entry: { action: string }) => entry.action).join(' ');
    expect(actions).toContain('payment.verified');
  });

  it('never activates a licence from a rejected proof', async () => {
    const second = request.agent(app);
    const registered = await second.post('/api/auth/register').send({
      fullName: 'Naledi Dlamini',
      email: 'naledi@example.com',
      password: 'StrongPassw0rd!',
      whatsapp: '+27839876543',
    });
    expect([200, 201]).toContain(registered.status);

    await second
      .post('/api/payments/proof')
      .field('note', 'Screenshot of transfer')
      .attach('proof', PNG_1PX, { filename: 'blurry.png', contentType: 'image/png' });

    const pending = await admin.get('/api/admin/payments');
    const payment = pending.body.payments.find(
      (p: { status: string; customer?: { email: string } }) =>
        p.status === 'SUBMITTED' && p.customer?.email === 'naledi@example.com',
    );
    expect(payment).toBeTruthy();

    const rejected = await admin
      .post(`/api/admin/payments/${payment.id}/reject`)
      .send({ reason: 'Reference not visible on the receipt' });
    expect(rejected.status).toBe(200);

    const me = await second.get('/api/auth/me');
    expect(me.body.payments[0].status).toBe('REJECTED');
    expect(me.body.licenseActive).toBe(false);

    const scan = await second
      .post('/api/scan')
      .field('instrument', 'EURUSD')
      .field('ohlc', JSON.stringify(OHLC));
    expect(scan.status).toBe(403);
  });

  it('suspends a lifetime licence and blocks scanning immediately', async () => {
    const customers = await admin.get('/api/admin/customers');
    const target = customers.body.customers.find((c: { email: string }) => c.email === 'thabo@example.com');
    expect(target).toBeTruthy();

    const suspend = await admin
      .post(`/api/admin/licenses/${target.id}/suspend`)
      .send({ reason: 'Chargeback investigation' });
    expect(suspend.status).toBe(200);

    const me = await customer.get('/api/auth/me');
    expect(me.body.licenseActive).toBe(false);
    expect(me.body.license.status).toBe('SUSPENDED');

    const scan = await customer
      .post('/api/scan')
      .field('instrument', 'XAUUSD')
      .field('ohlc', JSON.stringify(OHLC));
    expect(scan.status).toBe(403);
  });

  // Pins the intended contract for the session bootstrap endpoint. The SPA loads
  // api.me() and api.config() together on mount, so an anonymous /me must answer
  // 200 with a null user; a 401 here would break the public config bootstrap and
  // leave the pay page without bank details or price. Privileged surfaces are the
  // ones that must reject anonymous callers.
  it('serves /api/auth/me anonymously but keeps privileged routes closed', async () => {
    const anonymous = request.agent(app);

    const me = await anonymous.get('/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.user).toBeNull();
    expect(me.body.licenseActive).toBe(false);

    const adminMetrics = await anonymous.get('/api/admin/metrics');
    expect(adminMetrics.status).toBe(401);

    const scan = await anonymous.post('/api/scan').field('instrument', 'XAUUSD');
    expect(scan.status).toBe(401);

    const history = await anonymous.get('/api/scans');
    expect(history.status).toBe(401);
  });
});
