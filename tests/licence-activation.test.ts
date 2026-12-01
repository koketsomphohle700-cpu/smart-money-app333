import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Express } from 'express';

// The data directory must be isolated before the server modules read config.
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sri-licence-activation-'));
process.env.DATA_DIR = dataDir;
process.env.ADMIN_EMAIL = 'owner@srintelligence.test';
process.env.ADMIN_PASSWORD = 'OwnerPassw0rd!2026';
process.env.ADMIN_PORTAL_PASSWORD = 'admin123';
process.env.GEMINI_API_KEY = '';

let app: Express;

function fromIp(value: string) {
  return { 'X-Forwarded-For': value };
}

async function registerCustomer(ip: string, email: string) {
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/register').set(fromIp(ip)).send({
    fullName: 'Licence Customer',
    email,
    password: 'CustomerPass123',
    whatsapp: '0721234567',
  });
  expect(res.status).toBe(201);
  return agent;
}

beforeAll(async () => {
  const mod = await import('../server/index.js');
  app = mod.createApp();
});

afterAll(() => {
  fs.rmSync(dataDir, { recursive: true, force: true });
});

describe('customer licence key activation', () => {
  it('starts with no licence access and a key generated in admin unlocks it', async () => {
    const admin = request.agent(app);
    const signIn = await admin.post('/api/admin/session').set(fromIp('10.20.0.1')).send({ password: 'admin123' });
    expect(signIn.status).toBe(200);

    const customer = await registerCustomer('10.20.0.2', 'activation@srintelligence.test');
    const before = await customer.get('/api/auth/me').set(fromIp('10.20.0.2'));
    expect(before.body.licenseActive).toBe(false);

    const created = await admin.post('/api/admin/keys').send({ count: 1 });
    expect(created.status).toBe(201);
    expect(created.body.keys).toHaveLength(1);
    expect(created.body.keys[0].status).toBe('UNUSED');
    const key = created.body.keys[0].key as string;
    expect(key).toMatch(/^SRI-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/);

    // Lower-case input is accepted: customers paste keys in any case.
    const activated = await customer
      .post('/api/license/activate')
      .set(fromIp('10.20.0.2'))
      .send({ key: key.toLowerCase() });
    expect(activated.status).toBe(200);
    expect(activated.body.license.status).toBe('ACTIVE');
    expect(activated.body.license.lifetime).toBe(true);
    expect(activated.body.license.key).toBe(key);
    expect(activated.body.license.revokedAt).toBeNull();

    const after = await customer.get('/api/auth/me').set(fromIp('10.20.0.2'));
    expect(after.body.licenseActive).toBe(true);
    expect(after.body.license.key).toBe(key);
  });

  it('refuses a key already activated on another account', async () => {
    const admin = request.agent(app);
    await admin.post('/api/admin/session').set(fromIp('10.21.0.1')).send({ password: 'admin123' });
    const created = await admin.post('/api/admin/keys').send({ count: 1 });
    const key = created.body.keys[0].key as string;

    const first = await registerCustomer('10.21.0.2', 'first-claim@srintelligence.test');
    const ok = await first.post('/api/license/activate').set(fromIp('10.21.0.2')).send({ key });
    expect(ok.status).toBe(200);

    const second = await registerCustomer('10.21.0.3', 'second-claim@srintelligence.test');
    const taken = await second.post('/api/license/activate').set(fromIp('10.21.0.3')).send({ key });
    expect(taken.status).toBe(409);
    expect(taken.body.code).toBe('KEY_TAKEN');

    const me = await second.get('/api/auth/me').set(fromIp('10.21.0.3'));
    expect(me.body.licenseActive).toBe(false);
  });

  it('rejects unknown, cancelled and malformed keys without granting access', async () => {
    const customer = await registerCustomer('10.22.0.2', 'invalid-keys@srintelligence.test');

    const unknown = await customer
      .post('/api/license/activate')
      .set(fromIp('10.22.0.2'))
      .send({ key: 'SRI-0000-0000-0000' });
    expect(unknown.status).toBe(404);
    expect(unknown.body.code).toBe('KEY_NOT_FOUND');

    const malformed = await customer.post('/api/license/activate').set(fromIp('10.22.0.2')).send({ key: '!!' });
    expect(malformed.status).toBe(400);

    const admin = request.agent(app);
    await admin.post('/api/admin/session').set(fromIp('10.22.0.1')).send({ password: 'admin123' });
    const created = await admin.post('/api/admin/keys').send({ count: 1 });
    const record = created.body.keys[0];
    const cancelled = await admin.delete(`/api/admin/keys/${record.id}`);
    expect(cancelled.status).toBe(200);

    const useCancelled = await customer
      .post('/api/license/activate')
      .set(fromIp('10.22.0.2'))
      .send({ key: record.key });
    expect(useCancelled.status).toBe(410);
    expect(useCancelled.body.code).toBe('KEY_REVOKED');

    const me = await customer.get('/api/auth/me').set(fromIp('10.22.0.2'));
    expect(me.body.licenseActive).toBe(false);
  });

  it('requires a signed-in customer', async () => {
    const anonymous = request(app);
    const res = await anonymous
      .post('/api/license/activate')
      .set(fromIp('10.23.0.2'))
      .send({ key: 'SRI-1111-2222-3333' });
    expect(res.status).toBe(401);
  });
});
